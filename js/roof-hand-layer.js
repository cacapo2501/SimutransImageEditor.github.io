/**
 * 屋根上機器 手書き別レイヤー管理モジュール
 * ベース画像・マスク画像ともに「1車両分 × 8方向」の独立レイヤーとして保持・編集し、
 * 対象車両行への結合および個別/結合PNG保存を行う。
 */
import { hexToRgb } from './color-utils.js';
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { canvasToDataUrl, loadImageAsync } from './project-io.js';
import { detectBaseImageRowSpec, convertRoofCanvasLayout } from './roof-row-manager.js';
import {
  createBlankCanvas,
  isRoofTransparentOrKey,
  downloadCanvasPng,
  buildCombinedBaseCanvasHelper,
  buildCombinedMaskCanvasHelper,
  buildRenderInputOverrideHelper,
  exportCombinedCompositeHelper
} from './roof-hand-layer-composite.js';

const isTransparentOrKey = isRoofTransparentOrKey;

export class RoofHandLayerManager {
  constructor(app, pickFileFn = null) {
    this.app = app;
    this.pickFileFn = pickFileFn;
    this.visible = true;
    this.width = 0;
    this.height = 0;
    this.baseCanvas = null;
    this.maskCanvas = null;
    this.targetRows = new Set([0]);
    this.offsetY = 0;
    this.onChanged = null;
  }

  /** ベース画像から「1車両分・8方向」の寸法と行情報を算出する */
  detectOneRowSpec() {
    const app = this.app;
    const w = app.baseW || 153;
    const h = app.baseH || 22;
    const layout = (app.baseW && app.baseH)
      ? detectVehicleSheetLayout(app.baseW, app.baseH, app.baseName || '', 'auto')
      : null;
    if (layout) {
      return {
        width: app.baseW,
        height: layout.rowHeight,
        rows: layout.rows,
        rowStep: layout.rowStep,
        layout
      };
    }
    const fallbackH = Math.min(h, 64);
    return { width: w, height: fallbackH, rows: 1, rowStep: fallbackH, layout: null };
  }

  /** レイヤーキャンバスが未作成またはベース寸法変化時に1車両分サイズへ初期化する */
  ensureInitialized({ resizeToBase = false } = {}) {
    const spec = this.detectOneRowSpec();
    if (!this.baseCanvas || !this.maskCanvas) {
      this.width = spec.width;
      this.height = spec.height;
      this.baseCanvas = createBlankCanvas(this.width, this.height);
      this.maskCanvas = createBlankCanvas(this.width, this.height);
    } else if (resizeToBase && (this.width !== spec.width || this.height !== spec.height)) {
      const nextBase = createBlankCanvas(spec.width, spec.height);
      const nextMask = createBlankCanvas(spec.width, spec.height);
      const targetLayout = spec.layout?.layout || null;
      const targetLen = spec.layout?.len || 8;
      const convertOne = (src) => {
        if (!src) return null;
        const srcSpec = detectBaseImageRowSpec(src, targetLen);
        if (targetLayout && srcSpec.recognized && srcSpec.layoutMode !== targetLayout) {
          return convertRoofCanvasLayout(src, targetLayout, targetLen);
        }
        return src;
      };
      const convBase = convertOne(this.baseCanvas);
      const convMask = convertOne(this.maskCanvas);
      if (convBase) nextBase.getContext('2d').drawImage(convBase, 0, 0);
      if (convMask) nextMask.getContext('2d').drawImage(convMask, 0, 0);
      this.baseCanvas = nextBase;
      this.maskCanvas = nextMask;
      this.width = spec.width;
      this.height = spec.height;
    }

    const validRows = new Set();
    for (const r of this.targetRows) {
      if (r >= 0 && r < spec.rows) validRows.add(r);
    }
    if (validRows.size === 0) validRows.add(0);
    this.targetRows = validRows;
    return spec;
  }

  reset() {
    this.visible = true;
    this.width = 0;
    this.height = 0;
    this.baseCanvas = null;
    this.maskCanvas = null;
    this.targetRows = new Set([0]);
    this.offsetY = 0;
    this.onChanged?.();
  }

  clearLayer(kind = 'both') {
    this.ensureInitialized();
    if (kind === 'base' || kind === 'both') {
      this.baseCanvas.getContext('2d').clearRect(0, 0, this.width, this.height);
    }
    if (kind === 'mask' || kind === 'both') {
      this.maskCanvas.getContext('2d').clearRect(0, 0, this.width, this.height);
    }
    this.onChanged?.();
  }

  /** 描画ピクセル（非透明かつ非#E7FFFF）が存在するか確認 */
  hasDrawnPixels(kind = 'any') {
    const check = (canvas) => {
      if (!canvas) return false;
      const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < d.length; i += 4) {
        if (!isTransparentOrKey(d[i], d[i + 1], d[i + 2], d[i + 3])) return true;
      }
      return false;
    };
    if (kind === 'base') return check(this.baseCanvas);
    if (kind === 'mask') return check(this.maskCanvas);
    return check(this.baseCanvas) || check(this.maskCanvas);
  }

  isActive() {
    return Boolean(this.visible && this.app.baseImage && this.hasDrawnPixels('any'));
  }

  setCanvas(kind, canvas) {
    if (!canvas) return;
    this.width = canvas.width;
    this.height = canvas.height;
    const dst = createBlankCanvas(this.width, this.height);
    dst.getContext('2d').drawImage(canvas, 0, 0);
    if (kind === 'mask') this.maskCanvas = dst;
    else this.baseCanvas = dst;
    this.onChanged?.();
  }

  /** 屋上ベースに描かれた非透明画素の輪郭を屋上マスクへ補助転写する */
  seedMaskFromBase(colorHex = '#FFFFFF') {
    this.ensureInitialized();
    const [mr, mg, mb] = hexToRgb(colorHex || '#FFFFFF');
    const bData = this.baseCanvas.getContext('2d').getImageData(0, 0, this.width, this.height).data;
    const mCtx = this.maskCanvas.getContext('2d');
    const mImg = mCtx.getImageData(0, 0, this.width, this.height);
    const md = mImg.data;
    let count = 0;
    for (let i = 0; i < this.width * this.height; i++) {
      const o = i * 4;
      if (!isTransparentOrKey(bData[o], bData[o + 1], bData[o + 2], bData[o + 3])) {
        md[o] = mr; md[o + 1] = mg; md[o + 2] = mb; md[o + 3] = 255;
        count++;
      }
    }
    mCtx.putImageData(mImg, 0, 0);
    this.onChanged?.();
    this.app.markDirty();
    this.app.render();
    return count;
  }

  /** 3D屋上ツール結果やPNG画像を1車両分(8方向)屋上レイヤーへ取り込む */
  importCanvasAsRoofLayer(srcCanvas, kind = 'base') {
    const spec = this.ensureInitialized({ resizeToBase: true });
    const target = kind === 'mask' ? this.maskCanvas : this.baseCanvas;
    const ctx = target.getContext('2d');
    ctx.clearRect(0, 0, spec.width, spec.height);
    ctx.imageSmoothingEnabled = false;
    const srcSpec = detectBaseImageRowSpec(srcCanvas, spec.layout?.len || 8);
    const aligned = (spec.layout && srcSpec.recognized && srcSpec.layoutMode !== spec.layout.layout)
      ? convertRoofCanvasLayout(srcCanvas, spec.layout.layout, spec.layout.len)
      : srcCanvas;
    const cw = Math.min(aligned.width, spec.width);
    const ch = Math.min(aligned.height, spec.height);
    ctx.drawImage(aligned, 0, 0, cw, ch, 0, 0, cw, ch);

    // #E7FFFF を #AAAAAA00 透過化してレイヤー合成・32bit RGBA出力しやすくする
    const img = ctx.getImageData(0, 0, spec.width, spec.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] === 231 && d[i + 1] === 255 && d[i + 2] === 255) {
        d[i] = 170; d[i + 1] = 170; d[i + 2] = 170; d[i + 3] = 0;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.onChanged?.();
    this.app.markDirty();
    this.app.render();
  }

  async loadFromFile(file, kind = 'base') {
    if (!file) return false;
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageAsync(url);
      const tmp = createBlankCanvas(img.naturalWidth || img.width, img.naturalHeight || img.height);
      tmp.getContext('2d').drawImage(img, 0, 0);
      this.importCanvasAsRoofLayer(tmp, kind);
      return true;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** ペイントエディタを開き、下絵オニオンスキンを自動セットする */
  openInPaintEditor(paintEditor, kind = 'base') {
    if (!this.app.baseImage) {
      alert('先にベース画像を開くか、新規作成してください。');
      return;
    }
    const spec = this.ensureInitialized({ resizeToBase: true });
    paintEditor.open(kind === 'mask' ? 'roofMask' : 'roofBase');

    // 下絵（本体ベース1行目、マスク時はさらに屋上ベース）をオニオンスキンに自動表示
    if (paintEditor.onionSkinMgr) {
      const rowIdx = [...this.targetRows][0] ?? 0;
      const bodyUnderlay = createBlankCanvas(spec.width, spec.height);
      bodyUnderlay.getContext('2d').drawImage(
        this.app.baseImage,
        0, rowIdx * spec.rowStep, spec.width, spec.height,
        0, 0, spec.width, spec.height
      );
      paintEditor.onionSkinMgr.addSkinFromCanvas?.(bodyUnderlay, `車体ガイド(行${rowIdx + 1})`, {
        opacity: kind === 'mask' ? 0.35 : 0.55,
        transE7ffff: true
      });
      if (kind === 'mask' && this.hasDrawnPixels('base')) {
        paintEditor.onionSkinMgr.addSkinFromCanvas?.(this.baseCanvas, '屋上ベース', {
          opacity: 0.75,
          transE7ffff: true
        });
      }
    }
  }

  buildCombinedBaseCanvas() {
    return buildCombinedBaseCanvasHelper(this);
  }

  buildCombinedMaskCanvas() {
    return buildCombinedMaskCanvasHelper(this);
  }

  buildRenderInputOverride(opts = {}) {
    return buildRenderInputOverrideHelper(this, opts);
  }

  exportCombinedBasePng() {
    const c = this.buildCombinedBaseCanvas();
    if (!c) return alert('ベース画像が読み込まれていません。');
    const stem = (this.app.baseName || 'base.png').replace(/\.png$/i, '');
    downloadCanvasPng(c, `${stem}_with_roof.png`);
  }

  exportCombinedMaskPng() {
    const c = this.buildCombinedMaskCanvas();
    if (!c) return alert('ベース画像が読み込まれていません。');
    const activeMask = this.app.maskMgr?.getActive?.();
    const stem = (activeMask?.name || this.app.maskName || 'mask.png').replace(/\.png$/i, '');
    downloadCanvasPng(c, `${stem}_with_roof.png`);
  }

  exportCombinedCompositePng() {
    exportCombinedCompositeHelper(this);
  }

  exportRoofSoloPng(kind = 'base') {
    this.ensureInitialized();
    const src = kind === 'mask' ? this.maskCanvas : this.baseCanvas;
    const stem = (this.app.baseName || 'vehicle').replace(/\.png$/i, '');
    downloadCanvasPng(src, `${stem}_roof_layer_${kind}.png`);
  }

  toProjectDict() {
    if (!this.baseCanvas && !this.maskCanvas) return null;
    if (!this.hasDrawnPixels('any')) return null;
    return {
      visible: Boolean(this.visible),
      width: this.width,
      height: this.height,
      target_rows: Array.from(this.targetRows),
      offset_y: this.offsetY || 0,
      base_data_url: canvasToDataUrl(this.baseCanvas),
      mask_data_url: canvasToDataUrl(this.maskCanvas)
    };
  }

  async fromProjectDict(data) {
    if (!data) { this.reset(); return; }
    this.visible = data.visible !== undefined ? Boolean(data.visible) : true;
    this.offsetY = Number.isFinite(data.offset_y) ? data.offset_y : 0;
    this.targetRows = new Set(Array.isArray(data.target_rows) && data.target_rows.length ? data.target_rows : [0]);
    const spec = this.ensureInitialized();
    this.width = data.width || spec.width;
    this.height = data.height || spec.height;
    this.baseCanvas = createBlankCanvas(this.width, this.height);
    this.maskCanvas = createBlankCanvas(this.width, this.height);
    if (data.base_data_url) {
      const bImg = await loadImageAsync(data.base_data_url);
      this.baseCanvas.getContext('2d').drawImage(bImg, 0, 0);
    }
    if (data.mask_data_url) {
      const mImg = await loadImageAsync(data.mask_data_url);
      this.maskCanvas.getContext('2d').drawImage(mImg, 0, 0);
    }
    this.onChanged?.();
  }
}
