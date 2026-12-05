// 3D鉄道車両 屋上機器作成ツール コントローラ（状態管理・Undo・3D出力連携）
import { hexToRgb } from './color-utils.js';
import { loadImageAsync } from './project-io.js';
import { renderRoofEquipmentModalUI } from './ui-roof-equipment-modal.js';
import {
  PANTOGRAPH_TYPES,
  PANTOGRAPH_COLOR_PRESETS,
  ROOF_EQUIPMENT_STAMPS
} from './roof-pantograph-templates.js';
import { renderRoofEquipment8Dirs, compositeRoofOnBaseCanvas } from './roof-equipment-renderer.js';
import { drawRoofGridCanvas, drawRoofPreviewCanvas } from './roof-equipment-io.js';
import { bindRoofModalEvents } from './roof-equipment-events.js';

export class RoofEquipmentController {
  constructor(app, pickFileFn = null) {
    this.app = app;
    this.pickFileFn = pickFileFn;
    this.initialized = false;

    this.length = 8;
    this.gridW = 20;
    this.gridH = 80;
    this.heightMap = new Uint8Array(20 * 80);
    this.colorMap = new Uint8ClampedArray(20 * 80 * 4);
    this.undoStack = [];

    this.tool = 'brush'; // 'brush' | 'rect' | 'erase' | 'eyedrop' | 'stamp'
    this.brushHeightPx = 2.0;
    this.brushHeight = 128;
    this.brushColor = '#D0D6DC';
    this.mirrorX = false;
    this.cellSize = 11;
    this.isDrawing = false;
    this.drawButton = 0;
    this.rectStart = null;
    this.rectPreview = null;

    this.pantoSeq = 1;
    this.pantographs = [this._createDefaultPanto('diamond', true, 0.25)];
    this.selectedPantoId = this.pantographs[0].id;

    this.previewZoom = 3.0;
    this.generatedCanvas = null;
    this.underlayCache = new Map();
  }

  _createDefaultPanto(type = 'diamond', raised = true, vNorm = 0.25) {
    return {
      id: `panto_${this.pantoSeq++}`,
      type,
      raised,
      uNorm: 0,
      vNorm,
      facing: 1,
      scale: 1.0,
      presetId: 'dark_steel',
      colors: { ...PANTOGRAPH_COLOR_PRESETS[0].colors }
    };
  }

  _ensureInitialized() {
    if (this.initialized) return;
    renderRoofEquipmentModalUI();
    bindRoofModalEvents(this);
    this.initialized = true;
  }

  async open() {
    this._ensureInitialized();
    const curVehLen = parseInt(document.getElementById('inp-vehicle-length')?.value, 10);
    if (Number.isFinite(curVehLen) && curVehLen >= 4 && curVehLen <= 12 && curVehLen !== this.length) {
      this._resizeLength(curVehLen);
      const selLen = document.getElementById('sel-re-length');
      if (selLen) selLen.value = String(curVehLen);
    }

    const modal = document.getElementById('modal-roof-equipment');
    if (!modal) return;
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');

    this._syncPantoControls();
    this._redrawAll();
    await this._ensureUnderlayLoaded();
    this._redrawPreview();
  }

  _pushUndo() {
    this.undoStack.push({
      length: this.length,
      heightMap: new Uint8Array(this.heightMap),
      colorMap: new Uint8ClampedArray(this.colorMap)
    });
    if (this.undoStack.length > 25) this.undoStack.shift();
  }

  _undo() {
    const snap = this.undoStack.pop();
    if (!snap) return;
    if (snap.length !== this.length) {
      this.length = snap.length;
      this.gridH = 10 * this.length;
      const selLen = document.getElementById('sel-re-length');
      if (selLen) selLen.value = String(this.length);
    }
    this.heightMap = snap.heightMap;
    this.colorMap = snap.colorMap;
    this._redrawAll();
  }

  _resizeLength(nextLen) {
    const len = Math.max(4, Math.min(12, parseInt(nextLen, 10) || 8));
    if (len === this.length && this.heightMap.length === 20 * 10 * len) return;
    this._pushUndo();
    const nextH = 10 * len;
    const nh = new Uint8Array(20 * nextH);
    const nc = new Uint8ClampedArray(20 * nextH * 4);
    const copyRows = Math.min(this.gridH, nextH);
    for (let y = 0; y < copyRows; y++) {
      for (let x = 0; x < 20; x++) {
        const idx = y * 20 + x;
        nh[idx] = this.heightMap[idx];
        nc[idx * 4] = this.colorMap[idx * 4];
        nc[idx * 4 + 1] = this.colorMap[idx * 4 + 1];
        nc[idx * 4 + 2] = this.colorMap[idx * 4 + 2];
        nc[idx * 4 + 3] = this.colorMap[idx * 4 + 3];
      }
    }
    this.length = len;
    this.gridH = nextH;
    this.heightMap = nh;
    this.colorMap = nc;
    this._redrawAll();
    this._ensureUnderlayLoaded().then(() => this._redrawPreview());
  }

  _getRenderOpts() {
    const maxH = parseFloat(document.getElementById('inp-re-max-h')?.value);
    const oy = parseFloat(document.getElementById('inp-re-roof-oy')?.value);
    return {
      length: this.length,
      maxHeightPx: Number.isFinite(maxH) ? Math.max(0.1, Math.min(4.0, maxH)) : 4.0,
      roofOffsetY: Number.isFinite(oy) ? oy : 0,
      smooth: Boolean(document.getElementById('chk-re-smooth')?.checked),
      shading: document.getElementById('chk-re-shading')?.checked !== false,
      layoutMode: document.getElementById('sel-re-layout')?.value || 'standard',
      bgMode: document.getElementById('sel-re-bg')?.value || 'transparent'
    };
  }

  async _ensureUnderlayLoaded() {
    const key = String(this.length);
    if (this.underlayCache.has(key)) return this.underlayCache.get(key);
    const urlMap = {
      '4': './templates/body/loco_len40_0nowin_c4def.png',
      '5': './templates/body/zairai_len50_0nowin_c5def.png',
      '6': './templates/body/zairai_len60_0nowin_c6def.png',
      '7': './templates/body/zairai_len70_0nowin_c7def.png',
      '8': './templates/body/zairai_len80_0nowin_c8def.png',
      '10': './templates/body/bullet_lenA0_0nowin_cAdef.png'
    };
    const url = urlMap[key] || urlMap['8'];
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

  _redrawGrid() {
    const lbl = document.getElementById('lbl-re-grid-size');
    if (lbl) lbl.textContent = `マップ: ${this.gridW}×${this.gridH}px`;
    drawRoofGridCanvas(document.getElementById('re-grid-canvas'), this, this.cellSize);
  }

  _redrawPreview() {
    const opts = this._getRenderOpts();
    const showUnderlay = Boolean(document.getElementById('chk-re-underlay')?.checked);
    const underlayImg = this.underlayCache.get(String(this.length)) || this.app?.baseImage || null;
    this.generatedCanvas = drawRoofPreviewCanvas({
      state: this,
      renderOpts: opts,
      previewZoom: this.previewZoom,
      underlayImg,
      showUnderlay
    });
  }

  _redrawAll() {
    this._renderPantoList();
    this._redrawGrid();
    this._redrawPreview();
  }

  _getSelectedPanto() {
    return this.pantographs.find(p => p.id === this.selectedPantoId) || null;
  }

  _renderPantoList() {
    const listEl = document.getElementById('re-panto-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    if (this.pantographs.length === 0) {
      listEl.innerHTML = '<div class="info-text">パンタグラフ未配置（「＋ パンタグラフ追加」で追加可能）</div>';
      return;
    }
    this.pantographs.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = `re-panto-row${p.id === this.selectedPantoId ? ' active' : ''}`;
      const typeLabel = PANTOGRAPH_TYPES.find(t => t.id === p.type)?.label || p.type;
      row.innerHTML = `<span><b>P${idx + 1}</b> ${typeLabel} / ${p.raised ? '上げ▲' : '下げ▼'} / 位置:${Math.round(p.vNorm * 100)}%</span>`;
      row.onclick = () => {
        this.selectedPantoId = p.id;
        this._syncPantoControls();
        this._redrawGrid();
      };
      listEl.appendChild(row);
    });
  }

  _syncPantoControls() {
    const p = this._getSelectedPanto();
    const props = document.getElementById('re-panto-props');
    if (!props) return;
    props.style.opacity = p ? '1' : '0.45';
    props.style.pointerEvents = p ? 'auto' : 'none';
    if (!p) return;

    const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
    setV('sel-re-panto-type', p.type);
    setV('rng-re-panto-v', Math.round((Number(p.vNorm) || 0) * 100));
    setV('sel-re-panto-facing', p.facing);
    setV('sel-re-panto-preset', p.presetId || 'dark_steel');
    setV('inp-re-pc-frame', p.colors.frame);
    setV('inp-re-pc-shoe', p.colors.shoe);
    setV('inp-re-pc-ins', p.colors.insulator);
    setV('inp-re-panto-scale', p.scale);
    document.querySelectorAll('input[name="re-panto-state"]').forEach(r => {
      r.checked = (r.value === 'up') === Boolean(p.raised);
    });
  }

  _applyToBaseMerge() {
    const app = this.app;
    if (!app?.baseImage) {
      alert('合成先のベース画像が読み込まれていません。');
      return;
    }
    const opts = this._getRenderOpts();
    const roof = renderRoofEquipment8Dirs(this, { ...opts, bgMode: 'transparent' });
    const merged = compositeRoofOnBaseCanvas(app.baseImage, roof, {
      targetRow: -1,
      length: this.length,
      layoutMode: opts.layoutMode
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
