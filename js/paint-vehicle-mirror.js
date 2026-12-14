// ペイントエディタの車両方向対称・2面/4面同時編集＆面ガイド制御マネージャ
import {
  VEHICLE_MIRROR_GROUPS,
  detectVehicleSheetLayout,
  classifyVehicleRegion,
  computeMirrorTargets,
  computeMirroredPixelColor,
  resolveSourceRegionColor,
  drawVehicleRegionGuideOverlay
} from './paint-vehicle-mirror-math.js';
import { analyzeAllRegionsForRow } from './paint-vehicle-region-solver.js';
import { parseHexColor, rgbaToHex } from './color-utils.js';
import { syncPaintToolbarToggleUI } from './paint-toolbar-layout.js';
import { syncVehicleRowUi } from './paint-vehicle-clipboard.js';

function writePixelToCtx(ctx, x, y, [r, g, b, a]) {
  if (a < 255) ctx.clearRect(x, y, 1, 1);
  if (a > 0) {
    ctx.fillStyle = `rgba(${r},${g},${b},${(a / 255).toFixed(4)})`;
    ctx.fillRect(x, y, 1, 1);
  }
}

function readRgbaAt(data, width, height, x, y) {
  if (!data || x < 0 || x >= width || y < 0 || y >= height) return null;
  const idx = (y * width + x) * 4;
  return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
}

export class PaintVehicleMirrorManager {
  constructor(editor) {
    this.editor = editor;
    this.mode = 'off'; // 'off' | '2way' | 'S-E-N-W' (互換: 'S-E' | 'N-W' | 'SW-NE' | 'SE-NW')
    this.showGuide = false;
    this.shadowMode = 'wall_diff'; // 'wall_diff' | 'direct'
    this.shadowStrengthPct = 100;
    this.windowMode = 'swap'; // 'swap' | 'region_force' | 'none'
    this.overrideLen = 'auto';
    this.seNwFlip = false;
    this.sameColorByTarget = { base: false, mask: true };
    this.strokeBaseline = null;
    this._baseCache = { img: null, w: 0, h: 0, data: null };
    this._rowMapCache = { dataRef: null, len: 0, maps: null };
  }

  _targetKey() {
    return (this.editor.targetType === 'mask' || this.editor.targetType === 'roofMask') ? 'mask' : 'base';
  }

  isSameColorMode() {
    return Boolean(this.sameColorByTarget[this._targetKey()]);
  }

  // 編集対象(ベース/マスク)切替時に「描画中の同色(位置取り/マスク用)」UIを同期する
  syncForTargetType() {
    this.strokeBaseline = null;
    const same = this.isSameColorMode();
    const chk = document.getElementById('chk-paint-mirror-same-color');
    if (chk) chk.checked = same;
    ['sel-paint-mirror-shadow', 'inp-paint-mirror-shadow-pct', 'sel-paint-mirror-window'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = same;
    });
    syncVehicleRowUi(this.editor);
  }

  getLayoutInfo() {
    const ed = this.editor;
    return detectVehicleSheetLayout(ed.width, ed.height, ed.app?.baseName || '', this.overrideLen);
  }

  isActive() {
    return this.mode !== 'off' && Boolean(this.getLayoutInfo());
  }

  getEffectiveShadowMode() {
    // マスク画像(塗分け)編集時は壁色差分ではなく同色コピーを既定にする
    if (this._targetKey() === 'mask') return 'direct';
    return this.shadowMode;
  }

  beginStroke() {
    if (!this.isActive()) {
      this.strokeBaseline = null;
      return null;
    }
    const ed = this.editor;
    this.strokeBaseline = new Uint8ClampedArray(ed.ctx.getImageData(0, 0, ed.width, ed.height).data);
    this._rowMapCache = { dataRef: null, len: 0, maps: null };
    return this.strokeBaseline;
  }

  endStroke() {
    this.strokeBaseline = null;
    this._baseCache = { img: null, w: 0, h: 0, data: null };
    this._rowMapCache = { dataRef: null, len: 0, maps: null };
  }

  // 編集中のベース画像または現在キャンバスのRGBA配列を取得する
  _getBaseRgbaData(fallbackData) {
    const ed = this.editor;
    if (ed.targetType === 'base') {
      if (this.strokeBaseline) return this.strokeBaseline;
      if (fallbackData) return fallbackData;
      return ed.ctx?.getImageData(0, 0, ed.width, ed.height)?.data || null;
    }
    const baseImg = ed.app?.baseImage;
    if (baseImg && ed.app?.baseW === ed.width && ed.app?.baseH >= ed.height) {
      if (this._baseCache.img !== baseImg || this._baseCache.w !== ed.width || this._baseCache.h !== ed.height) {
        const c = document.createElement('canvas');
        c.width = ed.width; c.height = ed.height;
        c.getContext('2d').drawImage(baseImg, 0, 0, ed.width, ed.height, 0, 0, ed.width, ed.height);
        this._baseCache = { img: baseImg, w: ed.width, h: ed.height, data: c.getContext('2d').getImageData(0, 0, ed.width, ed.height).data };
      }
      return this._baseCache.data;
    }
    return fallbackData || null;
  }

  _resolveRegion(rowMaps, layout, dir, rowIdx, lx, ly, slot) {
    const rowMap = rowMaps?.get(rowIdx);
    const gridVal = rowMap?.get(dir)?.regionGrid?.[ly]?.[lx];
    if (gridVal && gridVal !== 'none') return gridVal;
    return classifyVehicleRegion(dir, lx, ly, slot, layout.len);
  }

  _getRowMaps(layout, rgbaData) {
    if (!rgbaData || !layout) return new Map();
    if (this._rowMapCache.dataRef === rgbaData && this._rowMapCache.len === layout.len && this._rowMapCache.maps) {
      return this._rowMapCache.maps;
    }
    const maps = new Map();
    for (let r = 0; r < layout.rows; r++) {
      maps.set(r, analyzeAllRegionsForRow(rgbaData, this.editor.width, this.editor.height, layout, r));
    }
    this._rowMapCache = { dataRef: rgbaData, len: layout.len, maps };
    return maps;
  }

  snapshotBefore() {
    if (!this.isActive()) return null;
    const ed = this.editor;
    return new Uint8ClampedArray(ed.ctx.getImageData(0, 0, ed.width, ed.height).data);
  }

  // 単一ピクセル描画をソース＋ミラー先へ同時適用する
  drawPixelWithMirror(x, y, rawRgba = null) {
    const ed = this.editor;
    if (x < 0 || x >= ed.width || y < 0 || y >= ed.height) return false;
    if (ed.selectionMask && !ed.selectionMask[y * ed.width + x]) return false;

    const rgba = rawRgba || parseHexColor(ed.currentColor);
    const layout = this.getLayoutInfo();
    if (!layout || this.mode === 'off') {
      writePixelToCtx(ed.ctx, x, y, rgba);
      return true;
    }

    const baseline = this.strokeBaseline || ed.ctx.getImageData(0, 0, ed.width, ed.height).data;
    const rowMaps = this._getRowMaps(layout, this._getBaseRgbaData(baseline));
    const mapped = computeMirrorTargets(layout, x, y, this.mode, {
      width: ed.width,
      height: ed.height,
      seNwFlip: this.seNwFlip,
      rowMaps
    });
    if (!mapped) {
      writePixelToCtx(ed.ctx, x, y, rgba);
      return true;
    }

    const rowIdx = Math.min(layout.rows - 1, Math.floor(y / layout.rowStep));
    const sameColor = this.isSameColorMode();
    const srcRegion = this._resolveRegion(rowMaps, layout, mapped.srcDir, rowIdx, mapped.lx, mapped.ly, mapped.srcSlot);
    const srcOut = resolveSourceRegionColor(rgba, mapped.srcDir, srcRegion, this.windowMode, sameColor);
    writePixelToCtx(ed.ctx, x, y, srcOut);

    const srcBase = readRgbaAt(baseline, ed.width, ed.height, x, y);
    const effShadow = this.getEffectiveShadowMode();

    mapped.targets.forEach((t) => {
      const dstBase = readRgbaAt(baseline, ed.width, ed.height, t.x, t.y);
      const tRowIdx = Math.min(layout.rows - 1, Math.floor(t.y / layout.rowStep));
      const dstRegion = this._resolveRegion(rowMaps, layout, t.dir, tRowIdx, t.lx, t.ly, t.dstSlot);
      const outRgba = computeMirroredPixelColor({
        drawRgba: rgba,
        srcBaseRgba: srcBase,
        dstBaseRgba: dstBase,
        srcDir: mapped.srcDir,
        dstDir: t.dir,
        srcRegion,
        dstRegion,
        swapWindowColors: t.swapWindowColors,
        windowMode: this.windowMode,
        shadowMode: effShadow,
        shadowStrengthPct: this.shadowStrengthPct,
        avoidSpecial: this._targetKey() === 'base',
        specialColors: ed.app?.specialColors,
        sameColor
      });
      writePixelToCtx(ed.ctx, t.x, t.y, outRgba);
    });
    return true;
  }

  // 一括操作（塗りつぶし・色置換・貼付確定・矩形塗潰）の差分をミラー先へ転写する
  applyDiff(beforeData) {
    if (!beforeData || !this.isActive()) return false;
    const ed = this.editor;
    const layout = this.getLayoutInfo();
    if (!layout) return false;

    const w = ed.width;
    const h = ed.height;
    const imgData = ed.ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const changedPixels = [];
    const changedSet = new Set();

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const pos = y * w + x;
        const idx = pos * 4;
        if (
          d[idx] !== beforeData[idx] ||
          d[idx + 1] !== beforeData[idx + 1] ||
          d[idx + 2] !== beforeData[idx + 2] ||
          d[idx + 3] !== beforeData[idx + 3]
        ) {
          changedPixels.push({ x, y, rgba: [d[idx], d[idx + 1], d[idx + 2], d[idx + 3]] });
          changedSet.add(pos);
        }
      }
    }
    if (changedPixels.length === 0) return false;

    const effShadow = this.getEffectiveShadowMode();
    const sameColor = this.isSameColorMode();
    const rowMaps = this._getRowMaps(layout, this._getBaseRgbaData(beforeData));
    let modified = false;

    for (const cp of changedPixels) {
      const mapped = computeMirrorTargets(layout, cp.x, cp.y, this.mode, {
        width: w,
        height: h,
        seNwFlip: this.seNwFlip,
        rowMaps
      });
      if (!mapped) continue;

      const rowIdx = Math.min(layout.rows - 1, Math.floor(cp.y / layout.rowStep));
      const srcRegion = this._resolveRegion(rowMaps, layout, mapped.srcDir, rowIdx, mapped.lx, mapped.ly, mapped.srcSlot);
      const fixedSrc = resolveSourceRegionColor(cp.rgba, mapped.srcDir, srcRegion, this.windowMode, sameColor);
      const sIdx = (cp.y * w + cp.x) * 4;
      if (fixedSrc[0] !== d[sIdx] || fixedSrc[1] !== d[sIdx + 1] || fixedSrc[2] !== d[sIdx + 2]) {
        d[sIdx] = fixedSrc[0]; d[sIdx + 1] = fixedSrc[1]; d[sIdx + 2] = fixedSrc[2]; d[sIdx + 3] = fixedSrc[3];
        modified = true;
      }

      const srcBase = readRgbaAt(beforeData, w, h, cp.x, cp.y);
      for (const t of mapped.targets) {
        const tPos = t.y * w + t.x;
        if (changedSet.has(tPos)) continue;
        const dstBase = readRgbaAt(beforeData, w, h, t.x, t.y);
        const tRowIdx = Math.min(layout.rows - 1, Math.floor(t.y / layout.rowStep));
        const dstRegion = this._resolveRegion(rowMaps, layout, t.dir, tRowIdx, t.lx, t.ly, t.dstSlot);
        const out = computeMirroredPixelColor({
          drawRgba: cp.rgba,
          srcBaseRgba: srcBase,
          dstBaseRgba: dstBase,
          srcDir: mapped.srcDir,
          dstDir: t.dir,
          srcRegion,
          dstRegion,
          swapWindowColors: t.swapWindowColors,
          windowMode: this.windowMode,
          shadowMode: effShadow,
          shadowStrengthPct: this.shadowStrengthPct,
          avoidSpecial: this._targetKey() === 'base',
          specialColors: ed.app?.specialColors,
          sameColor
        });
        const tIdx = tPos * 4;
        d[tIdx] = out[0]; d[tIdx + 1] = out[1]; d[tIdx + 2] = out[2]; d[tIdx + 3] = out[3];
        modified = true;
      }
    }

    if (modified) ed.ctx.putImageData(imgData, 0, 0);
    return modified;
  }

  // オーバーレイに車両面ガイド(赤/青/緑)および同時編集対象方向枠を描画する
  drawOverlay(oCtx) {
    const layout = this.getLayoutInfo();
    if (!layout) return;
    const activeGroup = this.mode !== 'off' ? VEHICLE_MIRROR_GROUPS[this.mode] : null;

    if (this.showGuide) {
      const baseData = this._getBaseRgbaData(null);
      const rowMaps = baseData ? this._getRowMaps(layout, baseData) : null;
      drawVehicleRegionGuideOverlay(oCtx, layout, { activeGroup, rowMaps });
      return;
    }
    if (!activeGroup) return;

    oCtx.save();
    oCtx.strokeStyle = 'rgba(255, 220, 40, 0.78)';
    oCtx.lineWidth = 0.5;
    for (let row = 0; row < layout.rows; row++) {
      const rowTop = row * layout.rowStep;
      for (const slot of layout.rects) {
        if (!activeGroup.includes(slot.dir)) continue;
        const baseY = layout.layout === 'compressed' ? rowTop : (rowTop + slot.y);
        const h = layout.layout === 'compressed' ? layout.rowHeight : slot.h;
        oCtx.strokeRect(slot.x + 0.25, baseY + 0.25, slot.w - 0.5, h - 0.5);
      }
    }
    oCtx.restore();
  }

  // 座標表示用の方向名・面名ラベルを返す
  describePoint(px, py) {
    const layout = this.getLayoutInfo();
    if (!layout) return '';
    const mapped = computeMirrorTargets(layout, px, py, 'ALL', {
      width: this.editor.width,
      height: this.editor.height
    });
    if (!mapped) return '';
    const rowMaps = this._getRowMaps(layout, this._getBaseRgbaData(null));
    const rowIdx = Math.min(layout.rows - 1, Math.floor(py / layout.rowStep));
    const region = this._resolveRegion(rowMaps, layout, mapped.srcDir, rowIdx, mapped.lx, mapped.ly, mapped.srcSlot);
    const regionLabel = region === 'front' ? '正面' : (region === 'side' ? '側面' : (region === 'roof' ? '屋根' : ''));
    return regionLabel ? `${mapped.srcDir}:${regionLabel}` : mapped.srcDir;
  }

  bindEvents() {
    const modeRadios = document.querySelectorAll('input[name="paint-vehicle-mirror-mode"]');
    const chkSameColor = document.getElementById('chk-paint-mirror-same-color');
    const chkGuide = document.getElementById('chk-paint-vehicle-guide');
    const selShadow = document.getElementById('sel-paint-mirror-shadow');
    const inpPct = document.getElementById('inp-paint-mirror-shadow-pct');
    const selWin = document.getElementById('sel-paint-mirror-window');
    const selLen = document.getElementById('sel-paint-mirror-len');
    const chkSeNwFlip = document.getElementById('chk-paint-mirror-senw-flip');
    const btnOpts = document.getElementById('btn-paint-mirror-opts');

    modeRadios.forEach((radio) => {
      radio.onchange = (e) => {
        if (!e.target.checked) return;
        this.mode = e.target.value;
        if (this.mode !== 'off' && !this.getLayoutInfo()) {
          this.editor._showHint('⚠️ 現在の画像幅は標準(512px)/圧縮車両フォーマットと一致しないため同時編集は無効です');
        }
        this.editor._drawOverlay();
        this.editor._updateStatus();
      };
    });
    if (chkSameColor) {
      chkSameColor.onchange = (e) => {
        this.sameColorByTarget[this._targetKey()] = e.target.checked;
        this.syncForTargetType();
        this.editor._updateStatus();
      };
    }
    if (chkGuide) {
      chkGuide.onchange = (e) => {
        this.showGuide = e.target.checked;
        this.editor._drawOverlay();
      };
    }
    if (selShadow) selShadow.onchange = (e) => { this.shadowMode = e.target.value; };
    if (inpPct) inpPct.oninput = (e) => {
      const v = parseInt(e.target.value, 10);
      this.shadowStrengthPct = Number.isFinite(v) ? Math.max(0, Math.min(250, v)) : 100;
    };
    if (selWin) selWin.onchange = (e) => { this.windowMode = e.target.value; };
    if (selLen) selLen.onchange = (e) => { this.overrideLen = e.target.value; syncVehicleRowUi(this.editor); this.editor._drawOverlay(); };
    if (chkSeNwFlip) chkSeNwFlip.onchange = (e) => { this.seNwFlip = e.target.checked; };
    if (btnOpts) {
      btnOpts.onclick = () => {
        const extraRow = document.getElementById('paint-toolbar-extra');
        if (extraRow) {
          extraRow.classList.remove('collapsed');
          syncPaintToolbarToggleUI(this.editor);
        }
      };
    }
  }
}
