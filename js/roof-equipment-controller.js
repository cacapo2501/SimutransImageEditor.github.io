// 3D鉄道車両 屋上機器作成ツール コントローラ（行別構成管理・Undo・3D出力連携）
import { hexToRgb } from './color-utils.js';
import { loadImageAsync } from './project-io.js';
import { renderRoofEquipmentModalUI } from './ui-roof-equipment-modal.js';
import {
  PANTOGRAPH_COLOR_PRESETS, ROOF_EQUIPMENT_STAMPS
} from './roof-pantograph-templates.js';
import { resolveRoofOffsetY, getMaxRoofEquipHeight } from './roof-equipment-projection.js';
import { getRoofUnderlayUrl, syncRoofModalPakUI } from './roof-equipment-pak128.js';
import {
  renderMultiRowRoofEquipment8Dirs, compositeRoofOnBaseCanvas
} from './roof-equipment-renderer.js';
import { drawRoofGridCanvas, drawRoofPreviewCanvas } from './roof-equipment-io.js';
import { bindRoofModalEvents } from './roof-equipment-events.js';
import {
  createEmptyRowConfig, cloneRowConfig, resizeRowConfigLength, detectBaseImageRowSpec,
  computeFitPreviewZoom, resolveTargetLayoutForBase, renderRoofRowBarDOM, renderPantoListDOM, syncPantoControlsDOM
} from './roof-row-manager.js';
import { syncRoofRowsWithSpec } from './roof-mixed-layout.js';
import { syncSelectionUIDOM } from './roof-selection-manager.js';
import { RoofPaletteController } from './roof-palette-controller.js';

export class RoofEquipmentController {
  constructor(app, pickFileFn = null) {
    this.app = app;
    this.pickFileFn = pickFileFn;
    this.initialized = false;

    this.pakSize = 'pak64';
    this.length = 8;
    this.gridW = 12;
    this.gridH = 32;
    this.pantoSeq = 1;
    this.rowConfigs = [
      createEmptyRowConfig(this.length, [])
    ];
    this.activeRowIdx = 0;
    this._bindActiveRowRefs();

    this.tool = 'brush'; // 'brush' | 'rect' | 'erase' | 'eyedrop' | 'stamp'
    this.brushHeightPx = 2.0;
    this.brushHeight = 128;
    this.brushColor = '#D0D6DC';
    this.mirrorX = false;
    this.cellSize = 14;
    this.isDrawing = false;
    this.drawButton = 0;
    this.rectStart = null;
    this.rectPreview = null;
    this.selection = null;
    this.floatingDrag = null;
    this.clipboard = null;

    this.previewZoom = 1.5;
    this._lastBaseKey = '';
    this.generatedCanvas = null;
    this.underlayCache = new Map();
    this.paletteCtrl = new RoofPaletteController(this);
  }

  _allocPantoId() {
    return `panto_${this.pantoSeq++}`;
  }

  _createDefaultPanto(type = 'diamond', raised = true, vNorm = 0.25) {
    const baseType = this.pakSize === 'pak128' ? 'standard' : 'none';
    return { id: this._allocPantoId(), type, raised, uNorm: 0, vNorm, facing: 1, scale: 1.0, baseType, groundZ: null, presetId: 'dark_steel', colors: { ...PANTOGRAPH_COLOR_PRESETS[0].colors } };
  }

  // アクティブ行の参照をコントローラ直下プロパティへ同期
  _bindActiveRowRefs() {
    const cur = this.rowConfigs[this.activeRowIdx] || this.rowConfigs[0];
    if (!cur) return;
    this.length = cur.length;
    this.gridW = cur.gridW;
    this.gridH = cur.gridH;
    this.roofOffsetY = resolveRoofOffsetY(cur.roofOffsetY);
    this.heightMap = cur.heightMap;
    this.colorMap = cur.colorMap;
    this.pantographs = cur.pantographs;
    this.selectedPantoId = cur.selectedPantoId;
    this.undoStack = cur.undoStack;
    const oyInp = document.getElementById('inp-re-roof-oy');
    if (oyInp) oyInp.value = this.roofOffsetY.toFixed(1);
  }

  // コントローラ直下プロパティの変更を行配列へ書き戻す
  _commitActiveRowMeta() {
    const cur = this.rowConfigs[this.activeRowIdx];
    if (!cur) return;
    cur.length = this.length;
    cur.gridH = this.gridH;
    cur.roofOffsetY = resolveRoofOffsetY(this.roofOffsetY);
    cur.heightMap = this.heightMap;
    cur.colorMap = this.colorMap;
    cur.pantographs = this.pantographs;
    cur.selectedPantoId = this.selectedPantoId;
    cur.undoStack = this.undoStack;
  }

  _ensureInitialized() {
    if (this.initialized) return;
    renderRoofEquipmentModalUI();
    bindRoofModalEvents(this);
    this.initialized = true;
  }

  _fitPreviewZoom(layoutMode, pakSize = this.pakSize) {
    const vp = document.getElementById('re-preview-viewport');
    this.previewZoom = computeFitPreviewZoom(layoutMode, vp?.clientWidth || 0, pakSize);
  }

  _setPakSize(nextPak, resetMaxH = false) {
    this.pakSize = nextPak === 'pak128' ? 'pak128' : 'pak64';
    syncRoofModalPakUI(this.pakSize, resetMaxH);
    this._fitPreviewZoom(document.getElementById('sel-re-layout')?.value || 'standard', this.pakSize);
    this._redrawPreview();
    this._ensureUnderlayLoaded().then(() => this._redrawPreview());
  }

  async open() {
    this._ensureInitialized();
    const curVehLen = parseInt(document.getElementById('inp-vehicle-length')?.value, 10);
    const preferredLen = (Number.isFinite(curVehLen) && curVehLen >= 3 && curVehLen <= 12) ? curVehLen : this.length;
    const selLayout = document.getElementById('sel-re-layout');
    let nextLayout = selLayout?.value || 'standard';
    let shouldFitZoom = !this._lastBaseKey;

    if (this.app?.baseImage) {
      const bw = this.app.baseImage.naturalWidth || this.app.baseImage.width || 0;
      const bh = this.app.baseImage.naturalHeight || this.app.baseImage.height || 0;
      const spec = detectBaseImageRowSpec(this.app.baseImage, preferredLen, this.app.baseName || '');
      const baseKey = `${this.app.baseName || ''}|${bw}x${bh}|${spec.pakSize || 'pak64'}`;
      const isNewBase = baseKey !== this._lastBaseKey;
      const pakChanged = isNewBase && spec.recognized && spec.pakSize !== this.pakSize;
      if (spec.recognized) this.pakSize = spec.pakSize || 'pak64';
      syncRoofModalPakUI(this.pakSize, pakChanged);
      nextLayout = spec.layoutMode;
      if (selLayout) selLayout.value = spec.layoutMode;
      if (isNewBase) {
        syncRoofRowsWithSpec(this, spec, createEmptyRowConfig, resizeRowConfigLength);
        this._lastBaseKey = baseKey;
        shouldFitZoom = true;
      } else if (spec.rows > this.rowConfigs.length) {
        while (this.rowConfigs.length < spec.rows) {
          this.rowConfigs.push(createEmptyRowConfig(spec.rowLengths?.[this.rowConfigs.length] || this.length, []));
        }
      }
    } else {
      const domPak = document.getElementById('sel-vehicle-pak')?.value;
      if (domPak === 'pak128' || domPak === 'pak64') this.pakSize = domPak;
      syncRoofModalPakUI(this.pakSize, false);
      if (preferredLen !== this.length) this._resizeLength(preferredLen, true);
    }

    const selLen = document.getElementById('sel-re-length');
    if (selLen) selLen.value = String(this.length);
    const modal = document.getElementById('modal-roof-equipment');
    if (!modal) return;
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');
    if (shouldFitZoom) this._fitPreviewZoom(nextLayout, this.pakSize);
    this._syncPantoControls();
    this._redrawAll();
    await this._ensureUnderlayLoaded();
    this._redrawPreview();
  }

  switchRow(nextIdx) {
    if (nextIdx < 0 || nextIdx >= this.rowConfigs.length || nextIdx === this.activeRowIdx) return;
    this._commitActiveRowMeta();
    this.selection = null;
    this.floatingDrag = null;
    this.activeRowIdx = nextIdx;
    this._bindActiveRowRefs();
    const selLen = document.getElementById('sel-re-length');
    if (selLen) selLen.value = String(this.length);
    this._syncPantoControls();
    this._redrawAll();
    this._ensureUnderlayLoaded().then(() => this._redrawPreview());
  }

  addRow(copyFromActive = false) {
    this._commitActiveRowMeta();
    const src = this.rowConfigs[this.activeRowIdx];
    const nextCfg = copyFromActive && src
      ? cloneRowConfig(src, () => this._allocPantoId())
      : createEmptyRowConfig(this.length, []);
    this.rowConfigs.push(nextCfg);
    this.activeRowIdx = this.rowConfigs.length - 1;
    this._bindActiveRowRefs();
    this._syncPantoControls();
    this._redrawAll();
  }

  copyFromRow(srcIdx) {
    if (srcIdx < 0 || srcIdx >= this.rowConfigs.length || srcIdx === this.activeRowIdx) return;
    this._commitActiveRowMeta();
    const cloned = cloneRowConfig(this.rowConfigs[srcIdx], () => this._allocPantoId());
    this.rowConfigs[this.activeRowIdx] = cloned;
    this._bindActiveRowRefs();
    this._syncPantoControls();
    this._redrawAll();
  }

  deleteActiveRow() {
    if (this.rowConfigs.length <= 1) return;
    this.rowConfigs.splice(this.activeRowIdx, 1);
    this.activeRowIdx = Math.min(this.activeRowIdx, this.rowConfigs.length - 1);
    this._bindActiveRowRefs();
    this._syncPantoControls();
    this._redrawAll();
  }

  setRowCount(count) {
    const n = Math.max(1, Math.min(16, parseInt(count, 10) || 1));
    this._commitActiveRowMeta();
    while (this.rowConfigs.length < n) {
      this.rowConfigs.push(createEmptyRowConfig(this.length, []));
    }
    if (this.rowConfigs.length > n) {
      this.rowConfigs.length = n;
    }
    this.activeRowIdx = Math.min(this.activeRowIdx, this.rowConfigs.length - 1);
    this._bindActiveRowRefs();
    this._syncPantoControls();
    this._redrawAll();
  }

  getRowConfigsForExport() {
    this._commitActiveRowMeta();
    return this.rowConfigs;
  }

  _pushUndo() {
    this.undoStack.push({ length: this.length, heightMap: new Uint8Array(this.heightMap), colorMap: new Uint8ClampedArray(this.colorMap) });
    if (this.undoStack.length > 25) this.undoStack.shift();
  }

  _undo() {
    const snap = this.undoStack.pop();
    if (!snap) return;
    if (snap.length !== this.length) {
      this.length = snap.length;
      this.gridH = 4 * this.length;
      const selLen = document.getElementById('sel-re-length');
      if (selLen) selLen.value = String(this.length);
    }
    this.heightMap = snap.heightMap;
    this.colorMap = snap.colorMap;
    this._commitActiveRowMeta();
    this._redrawAll();
  }

  // 現在のアクティブ行のみ車体長(length)を変更し、他行の車体長を保持する
  _resizeLength(nextLen, silent = false) {
    const len = Math.max(3, Math.min(12, parseInt(nextLen, 10) || 8));
    this._commitActiveRowMeta();
    const cur = this.rowConfigs[this.activeRowIdx];
    if (!cur || cur.length === len) return;
    if (!silent) this._pushUndo();
    resizeRowConfigLength(cur, len);
    this._bindActiveRowRefs();
    if (silent) return;
    this._redrawAll();
    this._ensureUnderlayLoaded().then(() => this._redrawPreview());
  }

  _getRenderOpts() {
    const pakSize = this.pakSize === 'pak128' ? 'pak128' : 'pak64';
    const maxAllowed = getMaxRoofEquipHeight(pakSize);
    const maxH = parseFloat(document.getElementById('inp-re-max-h')?.value);
    const rawOy = document.getElementById('inp-re-roof-oy')?.value;
    const oy = (rawOy !== undefined && rawOy !== '') ? resolveRoofOffsetY(rawOy) : resolveRoofOffsetY(this.roofOffsetY);
    return {
      pakSize,
      length: this.length,
      maxHeightPx: Number.isFinite(maxH) ? Math.max(0.1, Math.min(maxAllowed, maxH)) : maxAllowed,
      roofOffsetY: oy,
      smooth: Boolean(document.getElementById('chk-re-smooth')?.checked),
      shading: document.getElementById('chk-re-shading')?.checked !== false,
      shadeStrength: parseFloat(document.getElementById('rng-re-shade-str')?.value) || 1.0,
      layoutMode: document.getElementById('sel-re-layout')?.value || 'standard',
      aaMode: document.getElementById('sel-re-aa')?.value || 'weak',
      bgMode: document.getElementById('sel-re-bg')?.value || 'transparent'
    };
  }

  async _ensureUnderlayLoaded() {
    const key = `${this.pakSize}:${this.length}`;
    if (this.underlayCache.has(key)) return this.underlayCache.get(key);
    const url = getRoofUnderlayUrl(this.length, this.pakSize);
    try {
      const img = await loadImageAsync(url);
      this.underlayCache.set(key, img);
      return img;
    } catch (e) {
      return null;
    }
  }

  _setCell(ix, iy, h, rgb) {
    if (ix < 0 || ix >= this.gridW || iy < 0 || iy >= this.gridH) return;
    const write = (tx) => {
      const idx = iy * this.gridW + tx;
      this.heightMap[idx] = h;
      if (h <= 0 || !rgb) {
        this.colorMap[idx * 4 + 3] = 0;
      } else {
        this.colorMap[idx * 4] = rgb[0];
        this.colorMap[idx * 4 + 1] = rgb[1];
        this.colorMap[idx * 4 + 2] = rgb[2];
        this.colorMap[idx * 4 + 3] = 255;
      }
    };
    write(ix);
    if (this.mirrorX) write(this.gridW - 1 - ix);
  }

  _applyStampAt(cx, cy) {
    const stampId = document.getElementById('sel-re-stamp')?.value || 'cooler_central';
    const stamp = ROOF_EQUIPMENT_STAMPS.find(s => s.id === stampId);
    if (!stamp) return;
    this._pushUndo();
    for (const c of stamp.buildCells()) {
      this._setCell(cx + c.dx, cy + c.dy, c.h, hexToRgb(c.color));
    }
    this._redrawAll();
  }

  _renderRowBar() { renderRoofRowBarDOM(this); }

  _redrawGrid() {
    const lbl = document.getElementById('lbl-re-grid-size');
    if (lbl) lbl.textContent = `マップ: ${this.gridW}×${this.gridH}px (行${this.activeRowIdx + 1}/${this.rowConfigs.length})`;
    syncSelectionUIDOM(this);
    drawRoofGridCanvas(document.getElementById('re-grid-canvas'), this, this.cellSize);
  }

  _redrawPreview() {
    this._commitActiveRowMeta();
    const opts = this._getRenderOpts();
    const showUnderlay = Boolean(document.getElementById('chk-re-underlay')?.checked);
    const previewAllRows = Boolean(document.getElementById('chk-re-preview-all')?.checked);
    const fallbackImg = this.underlayCache.get(`${this.pakSize}:${this.length}`) || null;
    const baseImg = this.app?.baseImage || null;
    this.generatedCanvas = drawRoofPreviewCanvas({
      state: this,
      rowConfigs: this.rowConfigs,
      activeRowIdx: this.activeRowIdx,
      previewAllRows,
      renderOpts: opts,
      previewZoom: this.previewZoom,
      baseImg,
      underlayImg: fallbackImg,
      showUnderlay
    });
  }

  _redrawAll() {
    this._renderRowBar();
    this._renderPantoList();
    this._redrawGrid();
    this._redrawPreview();
  }

  _getSelectedPanto() {
    return this.pantographs.find(p => p.id === this.selectedPantoId) || null;
  }

  _renderPantoList() { renderPantoListDOM(this); }
  _syncPantoControls() { syncPantoControlsDOM(this); }
  _syncSelectionUI() { syncSelectionUIDOM(this); }

  _applyToBaseMerge() {
    const app = this.app;
    if (!app?.baseImage) {
      alert('合成先のベース画像が読み込まれていません。');
      return;
    }
    const opts = this._getRenderOpts();
    const rows = this.getRowConfigsForExport();
    // ベース画像が車両フォーマットの場合、UI上の配置選択と異なっていてもベース配置に合わせて合成する
    const target = resolveTargetLayoutForBase(app.baseImage, opts.layoutMode, this.length, app.baseName || '', opts.pakSize);
    const roof = renderMultiRowRoofEquipment8Dirs(rows, { ...opts, pakSize: target.pakSize, layoutMode: target.layoutMode, bgMode: 'transparent' });
    const merged = compositeRoofOnBaseCanvas(app.baseImage, roof, {
      targetRow: -1, length: this.length, layoutMode: target.layoutMode, pakSize: target.pakSize
    });
    if (!merged) return;
    const reset = !document.getElementById('chk-keep-state-on-base-load')?.checked;
    app.applyBaseImage(merged, app.baseName || 'base_roof.png', {
      resetMask: reset,
      resetDat: false,
      isTransform: true
    });
    app.markDirty();
    app.zoomFit();
    app.render();
    document.getElementById('modal-roof-equipment')?.close();
  }
}
