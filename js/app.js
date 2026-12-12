import { HSVColorPicker } from './color-picker.js';
import { StorageAPI } from './storage-api.js';
import { RenderEngine } from './render-engine.js';
import { CanvasController } from './canvas-controller.js';
import { loadImageAsync } from './project-io.js';
import { PaletteManager } from './palette-manager.js';
import { PaintEditor } from './paint-editor.js';
import { MaskGenerator } from './mask-generator.js';
import { MaskCollectionManager } from './mask-collection-manager.js';
import { BatchExporter } from './batch-exporter.js';
import { LayerManager } from './layer-manager.js';
import { ToneTintController } from './tone-tint-controller.js';
import { DeftileBuilder } from './deftile-builder.js';
import { ImageIOController, safePickFile, safePickFiles } from './image-io-controller.js';
import { BaseMergeController } from './base-merge.js';
import { VehicleLayoutController } from './vehicle-layout.js';
import { VehicleTemplateController } from './vehicle-template-controller.js';
import { RoofEquipmentController } from './roof-equipment-controller.js';
import { RoofHandLayerManager } from './roof-hand-layer.js';
import { bindRoofHandLayerEvents } from './ui-roof-hand-layer.js';
import { VehicleRefPreviewManager } from './vehicle-ref-preview-state.js';
import { AircraftMapperController } from './aircraft-mapper.js';
import { GradientGeneratorController } from './gradient-generator.js';
import { CityCarLayoutController } from './citycar-layout.js';
import { DatGeneratorController } from './dat-generator.js';
import { TileCutterController } from './tile-cutter.js';
import { drawSimutransIsoTiles } from './paint-algorithms.js';
import { renderSidebarUI } from './ui-sidebar.js';
import { renderPaintModalUI } from './ui-paint-modal.js';
import { renderSubModalsUI } from './ui-sub-modals.js';
import { renderDeftileModalUI } from './ui-deftile-modal.js';
import { initMakeobjStatus } from './makeobj-service.js';
import { McpBridgeClient } from './mcp-bridge-client.js';
import { createDefaultVehicleSeriesState } from './vehicle-series-state.js';
import { resetFullProjectState, updateProjectStatusUI, createDefaultGlobalTone, createDefaultWindowDarken } from './project-reset.js';

// アプリケーションバージョン
export const APP_VERSION = '5.21.1';

class AdvancedMultiplyApp {
  constructor() {
    document.addEventListener('selectstart', (e) => {
      const el = e.target?.nodeType === 3 ? e.target.parentElement : e.target;
      if (!el?.closest?.('input, textarea, [contenteditable]')) e.preventDefault();
    });

    renderSidebarUI();
    renderPaintModalUI();
    renderSubModalsUI();
    renderDeftileModalUI();

    this.storage = new StorageAPI();
    this.colorPicker = new HSVColorPicker();
    this.paletteManager = new PaletteManager(this);

    this.baseImage = null;
    this.baseName = 'base.png';
    this.baseW = 0; this.baseH = 0;
    this.baseRgb = null; this.baseAlpha = null; this.baseHasAlpha = false;
    this.isBgMask = null;
    this.editableMask = null;
    this.isBaseSpecialColor = null;
    this.currentProjectName = null;
    this.vehicleSeriesState = createDefaultVehicleSeriesState();

    this.maskImage = null;
    this.maskName = 'mask.png';
    this.maskRgb = null; this.maskAlpha = null; this.maskHasAlpha = false;
    this.maskColors = [];
    this.maskTintColors = new Map();
    this.enableMaskTint = true;

    this.specialColors = new Set();
    this.layers = [];
    this.activeIdx = -1;

    this.globalTone = createDefaultGlobalTone();
    this.maskToneOverrides = new Map();
    this.windowDarken = createDefaultWindowDarken();
    this.enableBlur = true;
    this.blurRadius = 0.0;
    this.pixelSnap = true;

    this.showMainIsoTile = false;
    this.mainIsoTileW = 64;
    this.mainIsoTileH = 32;
    this.mainIsoColor = '#FFAA00';

    this.zoomLevel = 1.0;
    this.panX = 60; this.panY = 60;
    this.isPanning = false; this.spacePressed = false;
    this.dragMode = null; this.isEyedropper = false;
    this.isDirty = false;

    this.canvas = document.getElementById('main-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.viewport = document.getElementById('canvas-viewport');

    this.canvasCtrl = new CanvasController(this); this.paintEditor = new PaintEditor(this);
    this.maskMgr = new MaskCollectionManager(this); this.batchExporter = new BatchExporter(this);
    this.layerManager = new LayerManager(this, safePickFile); this.toneTintCtrl = new ToneTintController(this);
    this.deftileBuilder = new DeftileBuilder(this, safePickFile); this.imageIOCtrl = new ImageIOController(this, safePickFile, safePickFiles);
    this.baseMergeCtrl = new BaseMergeController(this, safePickFiles); this.vehicleCtrl = new VehicleLayoutController(this);
    this.vehicleTemplateCtrl = new VehicleTemplateController(this, safePickFiles); this.vehicleRefPreview = new VehicleRefPreviewManager(this);
    this.roofEquipCtrl = new RoofEquipmentController(this, safePickFile); this.roofHandLayer = new RoofHandLayerManager(this, safePickFile);
    this.aircraftCtrl = new AircraftMapperController(this, safePickFile); this.gradientCtrl = new GradientGeneratorController(this);
    this.citycarCtrl = new CityCarLayoutController(this); this.tileCutter = new TileCutterController(this);
    this.datGenerator = new DatGeneratorController(this, safePickFile); this.mcpBridge = new McpBridgeClient(this);

    this._bindBaseNameEvents(); this._bindZoomAndGuideEvents();
    this.maskMgr.bindEvents(); this.batchExporter.bindEvents();
    this.imageIOCtrl.bindAll(); this.baseMergeCtrl.bindEvents();
    this.layerManager.bindEvents(); this.toneTintCtrl.bindEvents();
    this.vehicleCtrl.bindEvents(); this.aircraftCtrl.bindEvents();
    this.gradientCtrl.bindEvents(); this.citycarCtrl.bindEvents();
    this.tileCutter.bindEvents(); this.datGenerator.bindEvents();
    bindRoofHandLayerEvents(this);
    this.imageIOCtrl.loadDefaultSpecialColors();
    document.getElementById('app-version')?.replaceChildren(document.createTextNode(`v${APP_VERSION}`));
    initMakeobjStatus();
    this.render();
  }

  _bindBaseNameEvents() {
    const inpBase = document.getElementById('inp-base-name');
    if (inpBase) {
      inpBase.oninput = (e) => { this.setBaseName(e.target.value, { updateInput: false }); this.markDirty(); };
    }
  }

  setBaseName(name, { updateInput = true } = {}) {
    this.baseName = name || 'base.png';
    if (updateInput) {
      const inpBase = document.getElementById('inp-base-name');
      if (inpBase) inpBase.value = this.baseName;
    }
    const info = document.getElementById('lbl-base-info');
    if (info && this.baseW && this.baseH) {
      const bitTag = this.baseHasAlpha ? '32bit RGBA' : '24bit RGB';
      info.textContent = `ベース: ${this.baseName} (${this.baseW}×${this.baseH}px / ${bitTag})`;
    }
    this.datGenerator?.syncImagePrefixWithApp?.();
  }

  markDirty() { this.isDirty = true; }

  resetMaskState() {
    if (this.maskMgr) this.maskMgr.clearAll();
    else {
      this.maskImage = null; this.maskName = 'mask.png'; this.maskRgb = null;
      this.maskColors = []; this.maskTintColors.clear(); this.maskToneOverrides.clear();
    }
    this.layers.forEach(l => { l.targetMaskColor = null; l.excludeMaskColor = false; });
    this.layerManager.syncActiveUI();
    this.toneTintCtrl.updateMaskCombos();
    this.toneTintCtrl.updateTintTable();
  }

  regenerateMaskFromBase() {
    if (!this.baseImage) { alert('先にベース画像を開くか、新規作成してください。'); return null; }
    if (!confirm('現在選択中のマスク画像を破棄し、ベース画像からマスク画像を再生成しますか？')) return null;
    MaskGenerator.analyzeBaseImage(this, this.baseImage, this.baseName);
    const keepName = this.maskMgr?.getActive()?.name || this.baseName.replace(/\.png$/i, '_paint.png');
    const generated = MaskGenerator.generateFromBase(this, { apply: false });
    if (this.maskMgr && generated) this.maskMgr.registerAnalyzedMask(generated, keepName, { addAsNew: this.maskMgr.items.length === 0 });
    else if (generated) this.applyMaskImage(generated, keepName);
    this.toneTintCtrl.updateMaskCombos();
    this.toneTintCtrl.updateTintTable();
    this.markDirty();
    this.render();
    return generated;
  }

  applyBaseImage(img, name, {
    resetMask = true, resetDat = true, isTransform = false, isProjectLoad = false, skipAutoMask = false, reason = ''
  } = {}) {
    if (!isTransform && !isProjectLoad) {
      // 別画像を読み込んだ際は常に前プロジェクトファイルへの上書きリンクを切断する
      this.storage?.clearProjectHandle?.();
      this.currentProjectName = null;
    }
    if (resetMask && resetDat) {
      resetFullProjectState(this, { reason: reason || name || 'ベース読込', silent: isProjectLoad });
    } else if (resetMask) {
      this.resetMaskState();
    } else if (!isTransform && !isProjectLoad) {
      updateProjectStatusUI(this, {
        title: `⚠️ 設定引継中: ${name || 'base.png'} (リセットなし)`,
        detail: '前のマスク・レイヤー・dat設定を維持中（上書き保存先は誤上書き防止のため解除済）',
        mode: 'warning'
      });
    }
    if (this.vehicleCtrl) this.vehicleCtrl.syncLengthFromFilename(name);
    MaskGenerator.analyzeBaseImage(this, img, name);
    this.setBaseName(name, { updateInput: true });
    this.roofHandLayer?.ensureInitialized({ resizeToBase: true }); this.roofHandLayer?.onChanged?.();
    this.vehicleRefPreview?.syncRowsFromApp?.();

    if (!this.maskImage && !skipAutoMask) {
      const autoName = (name || 'base.png').replace(/\.png$/i, '_paint.png');
      const generated = MaskGenerator.generateFromBase(this, { apply: false });
      if (generated) {
        this.applyMaskImage(generated, autoName, { addAsNew: false });
      }
    }
    if (resetDat) {
      this.datGenerator?.syncImagePrefixWithApp?.({ force: true });
      this.datGenerator?.resetState?.();
    }
  }

  async loadBaseFromFile(file) {
    if (!file) return;
    const img = await loadImageAsync(URL.createObjectURL(file));
    const reset = !document.getElementById('chk-keep-state-on-base-load')?.checked;
    this.applyBaseImage(img, file.name, { resetMask: reset, resetDat: reset });
    this.isDirty = !reset;
    this.zoomFit();
  }

  createNewBlankBaseImage(width, height, openPaint = true) {
    const w = Math.max(1, Math.min(2048, parseInt(width, 10) || 64));
    const h = Math.max(1, Math.min(2048, parseInt(height, 10) || 96));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#E7FFFF';
    ctx.fillRect(0, 0, w, h);

    this.applyBaseImage(c, `new_${w}x${h}.png`, { resetMask: true, resetDat: true });
    this.isDirty = false;
    this.zoomFit();
    this.render();
    if (openPaint) this.paintEditor.open('base');
  }

  applyMaskImage(img, name, { addAsNew = false } = {}) {
    if (this.maskMgr) this.maskMgr.registerAnalyzedMask(img, name, { addAsNew });
    else MaskGenerator.analyzeMaskImage(this, img, name);
    this.toneTintCtrl.updateMaskCombos();
    this.toneTintCtrl.updateTintTable();
  }

  async loadMaskFromFile(file, { addAsNew = true } = {}) {
    return this.loadMasksFromFiles(file ? [file] : [], { addAsNew });
  }

  async loadMasksFromFiles(files, { addAsNew = true } = {}) {
    return this.imageIOCtrl.loadMaskFiles(files, { addAsNew });
  }

  refreshLayerList() { this.layerManager.refreshList(); }
  selectLayer(idx) { this.layerManager.select(idx); }
  onToneTargetChanged(sel) { this.toneTintCtrl.onToneTargetChanged(sel); }
  computeFinalImage() { return RenderEngine.compute(this); }

  render() {
    if (!this.baseW || !this.baseH) {
      this.canvas.width = this.viewport.clientWidth;
      this.canvas.height = this.viewport.clientHeight;
      this.ctx.fillStyle = '#202020';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.fillStyle = '#666';
      this.ctx.font = '14px sans-serif';
      this.ctx.textAlign = 'center';
      this.ctx.fillText('ベースPNGを読み込むか、「🆕 新規作成」/「🏗️ DEFTILEから生成」/「🚃 車両テンプレから作成」を押してください', this.canvas.width / 2, this.canvas.height / 2);
      return;
    }

    const vw = Math.round(this.baseW * this.zoomLevel);
    const vh = Math.round(this.baseH * this.zoomLevel);
    this.canvas.width = this.viewport.clientWidth;
    this.canvas.height = this.viewport.clientHeight;
    this.ctx.fillStyle = '#181818';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    RenderEngine.drawCheckerboard(this.ctx, this.panX, this.panY, vw, vh);

    let imgData;
    if (this.isEyedropper && this.maskImage) {
      const off = document.createElement('canvas');
      off.width = this.baseW; off.height = this.baseH;
      const oCtx = off.getContext('2d');
      oCtx.drawImage(this.maskImage, 0, 0, this.baseW, this.baseH);
      imgData = oCtx.getImageData(0, 0, this.baseW, this.baseH);
    } else {
      const pixels = this.computeFinalImage();
      if (!pixels) return;
      imgData = new ImageData(pixels, this.baseW, this.baseH);
    }

    const tc = document.createElement('canvas');
    tc.width = this.baseW; tc.height = this.baseH;
    tc.getContext('2d').putImageData(imgData, 0, 0);
    this.ctx.imageSmoothingEnabled = this.zoomLevel < 1.0;
    this.ctx.drawImage(tc, this.panX, this.panY, vw, vh);

    if (this.showMainIsoTile) {
      const gc = document.createElement('canvas');
      gc.width = this.baseW; gc.height = this.baseH;
      const gCtx = gc.getContext('2d');
      drawSimutransIsoTiles(gCtx, this.baseW, this.baseH, this.mainIsoTileW, this.mainIsoTileH, this.mainIsoColor);
      this.ctx.imageSmoothingEnabled = false;
      this.ctx.drawImage(gc, this.panX, this.panY, vw, vh);
    }

    const activeMaskId = this.maskMgr?.getActive()?.id ?? null;
    if (this.isEyedropper) {
      this.ctx.fillStyle = '#FFFF00';
      this.ctx.font = 'bold 12px sans-serif';
      this.ctx.fillText('【マスク画像表示中】適用したい色をクリックまたはタップしてください (Escでキャンセル)', this.panX + 10, this.panY - 12);
    } else if (this.activeIdx >= 0 && this.layers[this.activeIdx]?.isActiveForMask(activeMaskId)) {
      RenderEngine.drawOverlay(this.ctx, this.layers[this.activeIdx], this.zoomLevel, this.panX, this.panY);
    }
  }

  setZoom(z, center) {
    const newZ = Math.max(0.1, Math.min(32.0, z));
    if (center && this.baseW) {
      const [cx, cy] = center;
      this.panX = cx - ((cx - this.panX) / this.zoomLevel) * newZ;
      this.panY = cy - ((cy - this.panY) / this.zoomLevel) * newZ;
    }
    this.zoomLevel = newZ;
    document.getElementById('lbl-zoom').textContent = `${Math.round(this.zoomLevel * 100)}%`;
    this.render();
  }

  zoomFit() {
    if (!this.baseW || !this.baseH) return;
    const s = Math.min((this.viewport.clientWidth - 100) / this.baseW, (this.viewport.clientHeight - 100) / this.baseH, 4.0);
    this.zoomLevel = Math.max(0.2, s);
    this.panX = (this.viewport.clientWidth - this.baseW * this.zoomLevel) / 2;
    this.panY = (this.viewport.clientHeight - this.baseH * this.zoomLevel) / 2;
    document.getElementById('lbl-zoom').textContent = `${Math.round(this.zoomLevel * 100)}%`;
    this.render();
  }

  toggleEyedropper() {
    this.isEyedropper = !this.isEyedropper;
    const cur = this.isEyedropper ? 'crosshair' : 'default';
    if (this.viewport) this.viewport.style.cursor = cur;
    if (this.canvas) this.canvas.style.cursor = cur;
    document.getElementById('btn-eyedropper').textContent = this.isEyedropper ? '❌ スポイト中止 (プレビューに戻る)' : '🎯 スポイトで選択 (マスク画像を表示)';
    document.getElementById('status-bar').textContent = this.isEyedropper ? '【マスク画像表示中】適用したい色をクリックまたはタップしてください (Escでキャンセル)' : '準備完了 | スポイト: OFF';
    this.render();
  }

  pickColorFromCoords(clientX, clientY) {
    if (!this.maskRgb) return;
    const rect = this.viewport.getBoundingClientRect();
    const ix = Math.floor((clientX - rect.left - this.panX) / this.zoomLevel);
    const iy = Math.floor((clientY - rect.top - this.panY) / this.zoomLevel);
    if (ix >= 0 && ix < this.baseW && iy >= 0 && iy < this.baseH) {
      const idx = (iy * this.baseW + ix) * 3;
      if (this.activeIdx >= 0) {
        this.layers[this.activeIdx].targetMaskColor = [this.maskRgb[idx], this.maskRgb[idx + 1], this.maskRgb[idx + 2]];
        this.layerManager.syncActiveUI();
        this.markDirty();
      }
      this.toggleEyedropper();
    }
  }

  _bindZoomAndGuideEvents() {
    document.getElementById('btn-zoom-in').onclick = () => this.setZoom(this.zoomLevel * 1.25);
    document.getElementById('btn-zoom-out').onclick = () => this.setZoom(this.zoomLevel * 0.8);
    document.getElementById('btn-zoom-reset').onclick = () => this.setZoom(1.0);
    document.getElementById('btn-zoom-fit').onclick = () => this.zoomFit();

    const chkIso = document.getElementById('chk-main-iso');
    const inpIsoW = document.getElementById('inp-main-iso-w');
    const inpIsoH = document.getElementById('inp-main-iso-h');
    const inpIsoColor = document.getElementById('inp-main-iso-color');

    if (chkIso) chkIso.onchange = (e) => { this.showMainIsoTile = e.target.checked; this.render(); };
    if (inpIsoW) {
      inpIsoW.oninput = (e) => {
        const w = Math.max(4, Math.min(512, parseInt(e.target.value, 10) || 64));
        this.mainIsoTileW = w;
        const autoH = Math.max(2, Math.round(w / 2));
        this.mainIsoTileH = autoH;
        if (inpIsoH) inpIsoH.value = autoH;
        this.render();
      };
    }
    if (inpIsoH) inpIsoH.oninput = (e) => { this.mainIsoTileH = Math.max(2, Math.min(512, parseInt(e.target.value, 10) || 32)); this.render(); };
    if (inpIsoColor) inpIsoColor.oninput = (e) => { this.mainIsoColor = e.target.value; this.render(); };
  }
}

window.addEventListener('DOMContentLoaded', () => { new AdvancedMultiplyApp(); });