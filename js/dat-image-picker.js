import { collectImageEntries } from './dat-serializer.js';
import {
  renderDatImagePickerModalUI,
  renderFormatOptionsPanel,
  renderDatPickerItemsList,
  renderDatPickerKeyList,
  syncDatPickerModeUI,
  syncDatPickerPerKeyBar,
  syncDatPickerPresetUI,
  updateDatPickerCursor
} from './ui-dat-image-picker.js';
import { cloneDatEntry } from './dat-project-state.js';
import { populateImageFormatSelect } from './dat-image-formats.js';
import { RenderEngine } from './render-engine.js';
import { bindPatternFileButtons } from './dat-image-pattern-io.js';
import { applyPakArgToUi, normalizePakArg } from './makeobj-pak-size.js';
import { parsePakArgSize } from './dat-icon-generator.js';
import {
  buildPickerSourceCanvas,
  guessInitialTileSize,
  bindPickerViewportEvents,
  drawDatPickerOverlay,
  bindPickerCustomKeyEvents,
  bindPickerToolbarEvents
} from './dat-picker-viewport.js';

export class DatImagePicker {
  constructor(datGenerator) {
    this.gen = datGenerator;
    this.initialized = false;
    this.srcCanvas = null;
    this.tileW = 64;
    this.tileH = 64;
    this.zoom = 1.0;
    this.panX = 16;
    this.panY = 16;
    this.mode = 'origin';
    this.tempItems = [];
    this.tempActiveIdx = 0;
    this.selectedKeyIdx = 0;
    this.hoverCell = null;

    this.isPanning = false;
    this.panMoved = false;
    this.panMode = false;
    this.spacePressed = false;
    this.panStart = [0, 0];
    this.dragOrigin = [0, 0];
    this.touchState = null;
  }

  _updateCursor() {
    updateDatPickerCursor(this);
  }

  _syncTilePresetUI() {
    syncDatPickerPresetUI(this.tileW, this.tileH);
  }

  setMode(nextMode) {
    this.mode = nextMode || 'origin';
    const active = this._activeItem();
    syncDatPickerModeUI(this.mode, active?.objType || this.gen.currentObjType);
  }

  _activeItem() {
    return this.tempItems[this.tempActiveIdx] || this.tempItems[0];
  }

  _ensureInitialized() {
    if (this.initialized) return;
    renderDatImagePickerModalUI();
    this._bindEvents();
    this.initialized = true;
  }

  open() {
    const src = buildPickerSourceCanvas(this.gen.app, this.gen.currentObjType);
    if (!src) {
      alert('先にベース画像を開くか、新規作成してください。');
      return;
    }
    this._ensureInitialized();
    this.srcCanvas = src;

    const explicitPak = this.gen.app?.makeobjPakArg ? parsePakArgSize(this.gen.app.makeobjPakArg) : null;
    const [gw, gh] = guessInitialTileSize(src.width, src.height, this.gen.currentObjType, this.gen.app.tileCutter, this.gen.app?.baseName || '', explicitPak);
    this.tileW = gw;
    this.tileH = gh;
    const inpTw = document.getElementById('inp-dat-picker-tw');
    const inpTh = document.getElementById('inp-dat-picker-th');
    if (inpTw) inpTw.value = String(this.tileW);
    if (inpTh) inpTh.value = String(this.tileH);

    // 複数編成がある場合は全形式を読み込み、単体時は1件として保持する
    if (this.gen.collectionMgr.hasCollection()) {
      this.gen.collectionMgr.saveActiveFromController();
      this.tempItems = this.gen.collectionMgr.items.map(cloneDatEntry);
      this.tempActiveIdx = Math.max(0, Math.min(this.gen.collectionMgr.activeIndex, this.tempItems.length - 1));
    } else {
      this.tempItems = [cloneDatEntry({
        objType: this.gen.currentObjType,
        common: this.gen.common,
        values: this.gen._getObjState(this.gen.currentObjType)
      })];
      this.tempActiveIdx = 0;
    }

    this.tempItems.forEach((it) => {
      it.common.startRow = String(Math.max(0, parseInt(it.common.startRow, 10) || 0));
      it.common.startCol = String(Math.max(0, parseInt(it.common.startCol, 10) || 0));
      it.common.imageFormat = it.common.imageFormat || 'auto';
      if (it.common.imageFormat === 'vehicle_otrp_reverse' || it.common.imageFormat === 'vehicle_otrp_reverse_only') {
        it.values.hasFreightImage = false;
      }
    });
    this.selectedKeyIdx = 0;
    this.mode = 'origin';
    this.panMode = false;
    this.spacePressed = false;
    document.getElementById('btn-dat-picker-pan')?.classList.remove('active');
    this._syncTilePresetUI();
    this._updateCursor();

    this._syncActiveItemControls();

    const sizeLbl = document.getElementById('lbl-dat-picker-img-size');
    if (sizeLbl) {
      sizeLbl.textContent = `編集中画像: ${src.width}×${src.height}px (${this.gen.app.baseName})`;
      sizeLbl.title = sizeLbl.textContent;
    }

    const modal = document.getElementById('modal-dat-image-picker');
    if (!modal) return;
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');

    requestAnimationFrame(() => {
      this.zoomFit();
      this.refreshAll();
    });
  }

  _syncActiveItemControls() {
    const active = this._activeItem();
    if (!active) return;
    const selFmt = document.getElementById('sel-dat-picker-format');
    active.common.imageFormat = populateImageFormatSelect(selFmt, active.objType, active.common.imageFormat || 'auto');
    const hasCustom = active.common.customImageCoords && Object.keys(active.common.customImageCoords).length > 0;
    if (hasCustom) this.mode = 'per_key';
    else if ((this.mode === 'freight_row' || this.mode === 'reverse_row') && active.objType !== 'vehicle') this.mode = 'origin';
    syncDatPickerModeUI(this.mode, active.objType);
    this._renderFormatOptions();
  }

  _renderFormatOptions() {
    const box = document.getElementById('dat-picker-format-options');
    const active = this._activeItem();
    if (!active) return;
    renderFormatOptionsPanel(box, {
      objType: active.objType,
      common: active.common,
      values: active.values,
      onChange: () => this.refreshAll()
    });
  }

  _getEntriesForItem(item) {
    if (!item) return [];
    const coords = item.common.customImageCoords && Object.keys(item.common.customImageCoords).length > 0
      ? item.common.customImageCoords
      : null;
    return collectImageEntries(item.objType, item.values, { ...item.common, customImageCoords: coords });
  }

  _getCurrentEntries() {
    return this._getEntriesForItem(this._activeItem());
  }

  refreshAll() {
    renderDatPickerItemsList(this.tempItems, this.tempActiveIdx, (idx) => {
      this.tempActiveIdx = idx;
      this.selectedKeyIdx = 0;
      this.mode = 'origin';
      this._syncActiveItemControls();
      this.refreshAll();
    });
    this._renderKeyList();
    syncDatPickerPerKeyBar(this._activeItem(), this._getCurrentEntries(), this.selectedKeyIdx, this.mode);
    this._renderCanvas();
    this._updateSelectionLabel();
  }

  _updateSelectionLabel() {
    const lbl = document.getElementById('lbl-dat-picker-selection');
    const active = this._activeItem();
    if (!lbl || !active) return;
    const customCount = active.common.customImageCoords ? Object.keys(active.common.customImageCoords).length : 0;
    const base = `#${this.tempActiveIdx + 1} (${active.common.name || active.objType}) 開始: row=${active.common.startRow}, col=${active.common.startCol}`;
    lbl.textContent = customCount > 0 ? `${base} | 個別割当: ${customCount}件` : base;
  }

  _renderKeyList() {
    const active = this._activeItem();
    if (!active) return;
    const entries = this._getCurrentEntries();
    if (this.selectedKeyIdx >= entries.length) this.selectedKeyIdx = 0;
    renderDatPickerKeyList(active, entries, this.selectedKeyIdx, (idx) => {
      this.selectedKeyIdx = idx;
      if (this.mode !== 'per_key') this.setMode('per_key');
      this.refreshAll();
    });
  }

  _renderCanvas() {
    const canvas = document.getElementById('dat-picker-canvas');
    const vp = document.getElementById('dat-picker-viewport');
    if (!canvas || !vp || !this.srcCanvas) return;

    const vw = vp.clientWidth || 600;
    const vh = vp.clientHeight || 420;
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#141414';
    ctx.fillRect(0, 0, vw, vh);

    const drawW = Math.round(this.srcCanvas.width * this.zoom);
    const drawH = Math.round(this.srcCanvas.height * this.zoom);
    RenderEngine.drawCheckerboard(ctx, this.panX, this.panY, drawW, drawH);

    ctx.imageSmoothingEnabled = this.zoom < 1.0;
    ctx.drawImage(this.srcCanvas, this.panX, this.panY, drawW, drawH);

    // 選択中アイテム以外も含め全形式のセル配置を同時表示する
    const otherEntries = [];
    this.tempItems.forEach((item, idx) => {
      if (idx === this.tempActiveIdx) return;
      this._getEntriesForItem(item).forEach(e => otherEntries.push({ ...e, itemIdx: idx }));
    });

    drawDatPickerOverlay(ctx, {
      srcW: this.srcCanvas.width,
      srcH: this.srcCanvas.height,
      tileW: this.tileW,
      tileH: this.tileH,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
      entries: this._getCurrentEntries(),
      otherEntries,
      mode: this.mode,
      selectedKeyIdx: this.selectedKeyIdx,
      hoverCell: this.hoverCell
    });

    const zLbl = document.getElementById('lbl-dat-picker-zoom');
    if (zLbl) zLbl.textContent = `${Math.round(this.zoom * 100)}%`;
  }

  zoomAt(nextZoom, anchor = null) {
    const vp = document.getElementById('dat-picker-viewport');
    if (!vp || !this.srcCanvas) return;
    const clamped = Math.max(0.1, Math.min(32.0, nextZoom));
    const ax = anchor ? anchor[0] : (vp.clientWidth || 600) / 2;
    const ay = anchor ? anchor[1] : (vp.clientHeight || 420) / 2;
    this.panX = ax - ((ax - this.panX) / this.zoom) * clamped;
    this.panY = ay - ((ay - this.panY) / this.zoom) * clamped;
    this.zoom = clamped;
    this._renderCanvas();
  }

  zoomFit() {
    const vp = document.getElementById('dat-picker-viewport');
    if (!vp || !this.srcCanvas) return;
    const vw = vp.clientWidth || 600;
    const vh = vp.clientHeight || 420;
    const s = Math.min((vw - 40) / this.srcCanvas.width, (vh - 40) / this.srcCanvas.height, 4.0);
    this.zoom = Math.max(0.25, s);
    this.panX = Math.round((vw - this.srcCanvas.width * this.zoom) / 2);
    this.panY = Math.round((vh - this.srcCanvas.height * this.zoom) / 2);
    this._renderCanvas();
  }

  _handleCanvasClick(clientX, clientY) {
    const canvas = document.getElementById('dat-picker-canvas');
    const active = this._activeItem();
    if (!canvas || !this.srcCanvas || !active) return;
    const rect = canvas.getBoundingClientRect();
    const ix = (clientX - rect.left - this.panX) / this.zoom;
    const iy = (clientY - rect.top - this.panY) / this.zoom;
    if (ix < 0 || iy < 0) return;

    const col = Math.floor(ix / this.tileW);
    const row = Math.floor(iy / this.tileH);
    const selFmt = document.getElementById('sel-dat-picker-format');

    if (this.mode === 'origin') {
      active.common.startRow = String(row);
      active.common.startCol = String(col);
    } else if (this.mode === 'freight_row') {
      // FreightImage と OTRP Reverse は同時指定不可のため切替する
      active.values.freightRow = String(row);
      active.values.hasFreightImage = true;
      const fmt = active.common.imageFormat || 'auto';
      if (fmt === 'auto' || fmt.startsWith('vehicle_empty') || fmt.startsWith('vehicle_otrp_reverse')) {
        active.common.imageFormat = 'vehicle_freight';
        if (selFmt) selFmt.value = 'vehicle_freight';
      }
      this._renderFormatOptions();
    } else if (this.mode === 'reverse_row') {
      // OTRP Reverse 指定時は標準 FreightImage を無効化する
      active.values.reverseRowMode = 'custom_row';
      active.values.reverseRow = String(row);
      active.values.hasFreightImage = false;
      if (!String(active.common.imageFormat || '').startsWith('vehicle_otrp_reverse')) {
        active.common.imageFormat = 'vehicle_otrp_reverse';
        if (selFmt) selFmt.value = 'vehicle_otrp_reverse';
      }
      this._renderFormatOptions();
    } else {
      const entries = this._getCurrentEntries();
      const target = entries[this.selectedKeyIdx];
      if (target) {
        if (!active.common.customImageCoords) active.common.customImageCoords = {};
        active.common.customImageCoords[target.key] = { row, col };
        const autoAdv = document.getElementById('chk-dat-picker-auto-advance')?.checked !== false;
        if (autoAdv && this.selectedKeyIdx + 1 < entries.length) this.selectedKeyIdx += 1;
      }
    }
    this.refreshAll();
  }

  _bindEvents() {
    const modal = document.getElementById('modal-dat-image-picker');
    const close = () => modal?.close();
    document.getElementById('btn-dat-picker-close-top')?.addEventListener('click', close);
    document.getElementById('btn-dat-picker-cancel')?.addEventListener('click', close);

    bindPickerToolbarEvents(this);

    document.getElementById('sel-dat-picker-format')?.addEventListener('change', (e) => {
      const active = this._activeItem();
      if (!active) return;
      const fmt = e.target.value;
      active.common.imageFormat = fmt;
      const optText = e.target.options?.[e.target.selectedIndex]?.textContent;
      if (optText) e.target.title = optText;
      // FreightImage と OTRP Reverse の排他性を保つ
      if (fmt === 'vehicle_otrp_reverse' || fmt === 'vehicle_otrp_reverse_only' || fmt.startsWith('vehicle_empty')) {
        active.values.hasFreightImage = false;
      } else if (fmt === 'vehicle_freight' || fmt === 'vehicle_freight_typed') {
        active.values.hasFreightImage = true;
      }
      if (!String(fmt).startsWith('vehicle_otrp_reverse') && this.mode === 'reverse_row') {
        this.mode = 'origin';
        syncDatPickerModeUI(this.mode, active.objType);
      }
      this.selectedKeyIdx = 0;
      this._renderFormatOptions();
      this.refreshAll();
    });

    bindPatternFileButtons({
      saveBtnId: 'btn-dat-picker-save-pattern',
      loadBtnId: 'btn-dat-picker-load-pattern',
      getTarget: () => this._activeItem(),
      getTileSize: () => ({ tileW: this.tileW, tileH: this.tileH }),
      pickFileFn: this.gen.pickFileFn,
      onApplied: (pattern) => {
        if (pattern.tileW && pattern.tileH) {
          this.tileW = Math.max(8, Math.min(1024, parseInt(pattern.tileW, 10) || this.tileW));
          this.tileH = Math.max(8, Math.min(1024, parseInt(pattern.tileH, 10) || this.tileH));
          const tw = document.getElementById('inp-dat-picker-tw');
          const th = document.getElementById('inp-dat-picker-th');
          if (tw) tw.value = String(this.tileW);
          if (th) th.value = String(this.tileH);
          this._syncTilePresetUI();
        }
        this.selectedKeyIdx = 0;
        this._syncActiveItemControls();
        this.refreshAll();
      }
    });

    bindPickerCustomKeyEvents(this);
    bindPickerViewportEvents(this, modal);

    document.getElementById('btn-dat-picker-apply')?.addEventListener('click', () => {
      // 画像座標指定で選択したタイルサイズをコンパイル時のデフォルト pak サイズへ反映
      const nextPakArg = this.tileW === 64 ? 'pak' : normalizePakArg(`pak${this.tileW}`);
      applyPakArgToUi(nextPakArg, { markEdited: true, app: this.gen.app });
      this.gen.applyImagePickerResult({ items: this.tempItems.map(cloneDatEntry), activeIndex: this.tempActiveIdx });
      close();
    });
  }
}
