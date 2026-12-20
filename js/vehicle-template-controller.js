// 車両テンプレートライブラリ読込・任意両数編成生成・状態管理コントローラ
import { renderVehicleTemplateModalUI } from './ui-vehicle-template-modal.js';
import { getBuiltinVehicleTemplates } from './vehicle-template-catalog.js';
import { computeConsistOutputMetrics, buildConsistBaseCanvas, suggestConsistBaseName } from './vehicle-template-builder.js';
import { renderTemplateLibraryList, renderCustomSlotList, drawConsistPreview } from './vehicle-template-view.js';
import { VehicleTemplateSeriesManager } from './vehicle-template-series.js';
import { bindVehicleTemplateModalEvents } from './vehicle-template-events.js';
import { normalizeVehicleSeriesState, reindexEnabledForms, syncVehicleSeriesName } from './vehicle-series-state.js';
import { getTemplateQuantizePalettes } from './palette-manager.js';
import { applyDefaultPakSizeToApp } from './makeobj-pak-size.js';
import {
  ensureTemplateLoaded,
  preloadBuiltinThumbnails,
  addLocalTemplateFiles,
  addCurrentBaseAsTemplate
} from './vehicle-template-custom-loader.js';

export class VehicleTemplateController {
  constructor(app, pickFilesFn = null) {
    this.app = app;
    this.pickFilesFn = pickFilesFn;
    this.initialized = false;
    this.templates = getBuiltinVehicleTemplates();
    this.selectedTemplateId = this.templates.find(t => t.name === 'zairai_len80_3door.png')?.id || this.templates[0]?.id || null;

    this.carCount = 4;
    this.assignMode = 'uniform'; // 'uniform' | 'custom' | 'series'
    this.sourceRowIndex = 0;
    this.activeSlotIndex = 0;
    this.slots = [];
    this.previewZoom = 2.0;
    this.zoomAutoFit = true;
    this.previewCanvas = null;
    this.customCountSeq = 1;
    this.seriesMgr = null;
  }

  _ensureInitialized() {
    if (this.initialized) return;
    renderVehicleTemplateModalUI();
    this.seriesMgr = new VehicleTemplateSeriesManager(this);
    this._syncSlotsWithCarCount();
    bindVehicleTemplateModalEvents(this);
    this.initialized = true;
  }

  open() {
    this._ensureInitialized();
    const modal = document.getElementById('modal-vehicle-template');
    if (!modal) return;

    const btnCur = document.getElementById('btn-vt-add-current');
    if (btnCur) btnCur.disabled = !this.app?.baseImage;

    this.seriesMgr?.syncFromApp();
    if (this.seriesMgr?.seriesState?.forms?.some(f => f.enabled !== false)) {
      this.assignMode = 'series';
      const radio = document.querySelector('input[name="vt-assign-mode"][value="series"]');
      if (radio) radio.checked = true;
      this.seriesMgr.applyCandidatesToSlots({ switchToSeriesMode: false });
    }

    this.renderLibraryList();
    this.refreshConfigAndPreview();

    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');

    preloadBuiltinThumbnails(this);
  }

  _getTemplateById(id) {
    return this.templates.find(t => t.id === id) || null;
  }

  _getSelectedTemplate() {
    return this._getTemplateById(this.selectedTemplateId) || this.templates[0] || null;
  }

  _ensureTemplateLoaded(tpl) {
    return ensureTemplateLoaded(tpl);
  }

  _syncSlotsWithCarCount() {
    if (this.assignMode === 'series' && this.seriesMgr) {
      const built = this.seriesMgr.buildSlotsFromForms();
      this.slots = built;
      this.carCount = Math.max(1, built.length);
      if (this.activeSlotIndex >= built.length) {
        this.activeSlotIndex = Math.max(0, built.length - 1);
      }
      return;
    }

    const count = Math.max(1, Math.min(64, parseInt(this.carCount, 10) || 1));
    this.carCount = count;
    const selTpl = this._getSelectedTemplate();

    if (this.assignMode === 'uniform') {
      this.slots = Array.from({ length: count }, () => ({
        template: selTpl,
        rowIndex: this.sourceRowIndex
      }));
      return;
    }

    while (this.slots.length < count) {
      const fallback = this.slots[this.slots.length - 1] || { template: selTpl, rowIndex: this.sourceRowIndex };
      this.slots.push({ template: fallback.template, rowIndex: fallback.rowIndex });
    }
    if (this.slots.length > count) {
      this.slots.length = count;
    }
    if (this.activeSlotIndex >= count) {
      this.activeSlotIndex = count - 1;
    }
  }

  _getSelectedPakSize() {
    return document.getElementById('sel-vt-pak')?.value === 'pak128' ? 'pak128' : 'pak64';
  }

  _getFilteredTemplates() {
    const pak = this._getSelectedPakSize();
    const cat = document.getElementById('sel-vt-category')?.value || 'all';
    const lenFilter = document.getElementById('sel-vt-length')?.value || 'all';
    const q = (document.getElementById('inp-vt-search')?.value || '').trim().toLowerCase();

    return this.templates.filter((t) => {
      if (t.sourceType !== 'custom' && (t.pakSize || 'pak64') !== pak) return false;
      if (cat !== 'all' && t.category !== cat) return false;
      if (lenFilter === 'other') {
        if ([3, 4, 5, 6, 7, 8, 9, 10, 11, 12].includes(t.length)) return false;
      } else if (lenFilter !== 'all') {
        if (String(t.length) !== lenFilter) return false;
      }
      if (q && !`${t.name} ${t.displayLabel}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  renderLibraryList() {
    const filtered = this._getFilteredTemplates();
    const pak = this._getSelectedPakSize();
    const totalInPak = this.templates.filter(t => t.sourceType === 'custom' || (t.pakSize || 'pak64') === pak).length;
    renderTemplateLibraryList({
      templates: filtered,
      totalCount: totalInPak,
      selectedTemplateId: this.selectedTemplateId,
      onSelect: (id) => this.selectTemplate(id)
    });
  }

  async selectTemplate(tplId) {
    this.selectedTemplateId = tplId;
    const tpl = this._getSelectedTemplate();
    if (tpl && !tpl.img) {
      await ensureTemplateLoaded(tpl);
    }

    if (tpl) {
      this.sourceRowIndex = Math.max(0, Math.min((tpl.rows || 1) - 1, this.sourceRowIndex));
      if (this.assignMode === 'custom' && this.slots[this.activeSlotIndex]) {
        this.slots[this.activeSlotIndex] = { template: tpl, rowIndex: this.sourceRowIndex };
      } else if (this.assignMode === 'series' && this.seriesMgr) {
        this.seriesMgr.assignTemplateToActiveForm(tpl, this.sourceRowIndex);
      }
    }

    this._syncSlotsWithCarCount();
    this.renderLibraryList();
    this.refreshConfigAndPreview();
  }

  _updateSourceRowSelect() {
    const sel = document.getElementById('sel-vt-source-row');
    const wrap = document.getElementById('vt-source-row-wrap');
    if (!sel || !wrap) return;
    const tpl = this._getSelectedTemplate();
    const rows = Math.max(1, tpl?.rows || 1);
    wrap.style.display = rows > 1 ? 'flex' : 'none';
    sel.innerHTML = Array.from({ length: rows }, (_, i) =>
      `<option value="${i}">${i + 1}行目 / ${rows}行</option>`
    ).join('');
    this.sourceRowIndex = Math.max(0, Math.min(rows - 1, this.sourceRowIndex));
    sel.value = String(this.sourceRowIndex);
  }

  _buildConsistOutput(layoutMode, sepColor) {
    return buildConsistBaseCanvas(this.slots, {
      layoutMode,
      pakSize: this._getSelectedPakSize(),
      separatorColor: sepColor,
      ...getTemplateQuantizePalettes(this.app),
      specialColors: this.app?.specialColors
    });
  }

  refreshConfigAndPreview() {
    this._syncSlotsWithCarCount();
    this._updateSourceRowSelect();
    renderCustomSlotList({
      assignMode: this.assignMode,
      slots: this.slots,
      activeSlotIndex: this.activeSlotIndex,
      onSelectSlot: (idx, slot) => {
        this.activeSlotIndex = idx;
        if (slot.template) {
          this.selectedTemplateId = slot.template.id;
          this.sourceRowIndex = slot.rowIndex || 0;
        }
        this.renderLibraryList();
        this.refreshConfigAndPreview();
      }
    });

    const layoutMode = document.getElementById('sel-vt-layout')?.value || 'compressed';
    const sepSelect = document.getElementById('sel-vt-sep-color');
    if (sepSelect) sepSelect.disabled = layoutMode === 'standard';
    const sepColor = sepSelect?.value || '#000000';

    const pakSize = this._getSelectedPakSize();
    const outNameInp = document.getElementById('inp-vt-out-name');
    if (outNameInp && !outNameInp.dataset.userEdited) {
      outNameInp.value = (this.assignMode === 'series' && this.seriesMgr && this.slots.length > 0)
        ? this.seriesMgr.suggestBaseFilename(layoutMode)
        : suggestConsistBaseName(this.slots, layoutMode, pakSize);
    }

    const activeSlot = this.slots[this.activeSlotIndex] || this.slots[0];
    if (this.assignMode === 'series' && activeSlot?.template && this.selectedTemplateId !== activeSlot.template.id) {
      this.selectedTemplateId = activeSlot.template.id;
      this.sourceRowIndex = activeSlot.rowIndex || 0;
      this.renderLibraryList();
    }

    const selTpl = (this.assignMode === 'series' && activeSlot?.template)
      ? activeSlot.template
      : this._getSelectedTemplate();
    const selInfo = document.getElementById('lbl-vt-selected-info');
    if (selInfo && selTpl) {
      const formSuffix = (this.assignMode === 'series' && activeSlot?.form?.formName)
        ? ` (${activeSlot.form.formName})`
        : '';
      selInfo.textContent = `選択中: ${selTpl.name}${formSuffix}`;
    }

    const metrics = computeConsistOutputMetrics(this.slots, { layoutMode, pakSize });
    const outBadge = document.getElementById('lbl-vt-out-size');
    if (outBadge) {
      const modeLabel = layoutMode === 'standard' ? '標準配置' : '圧縮配置';
      const countTag = this.assignMode === 'series' ? `${this.slots.length}行・形式候補` : `${this.carCount}両`;
      outBadge.textContent = `出力: ${metrics.width}×${metrics.height}px (${pakSize}・${countTag}・${modeLabel})`;
    }

    if (!this.slots.every(s => s.template?.img)) {
      this.slots.forEach(s => {
        if (s.template && !s.template.img) {
          ensureTemplateLoaded(s.template).then(() => this.refreshConfigAndPreview());
        }
      });
      return;
    }

    this.previewCanvas = this._buildConsistOutput(layoutMode, sepColor);
    this._drawPreview();
  }

  _drawPreview() {
    this.previewZoom = drawConsistPreview({
      previewCanvas: this.previewCanvas,
      zoomAutoFit: this.zoomAutoFit,
      previewZoom: this.previewZoom
    });
  }

  addLocalFiles(files) {
    return addLocalTemplateFiles(this, files);
  }

  addCurrentBaseTemplate() {
    addCurrentBaseAsTemplate(this);
  }

  // プロジェクト初期化時に形式候補状態・編成モード・UIをリセットする
  resetSeriesState() {
    this.assignMode = 'uniform';
    this.activeSlotIndex = 0;
    const radio = document.querySelector?.('input[name="vt-assign-mode"][value="uniform"]');
    if (radio) radio.checked = true;
    this.seriesMgr?.resetUI?.();
    if (this.initialized) {
      this._syncSlotsWithCarCount();
      this.renderLibraryList();
    }
  }

  async applyToApp() {
    const layoutMode = document.getElementById('sel-vt-layout')?.value || 'compressed';
    const sepColor = document.getElementById('sel-vt-sep-color')?.value || '#000000';
    const pakSize = this._getSelectedPakSize();

    for (const s of this.slots) {
      if (s.template && !s.template.img) await ensureTemplateLoaded(s.template);
    }

    const out = this._buildConsistOutput(layoutMode, sepColor);
    if (!out) {
      alert('テンプレート画像がまだ読み込まれていません。');
      return;
    }

    const rawName = (document.getElementById('inp-vt-out-name')?.value || 'vehicle_base.png').trim();
    const outName = rawName.toLowerCase().endsWith('.png') ? rawName : `${rawName}.png`;
    const reset = !document.getElementById('chk-keep-state-on-base-load')?.checked;
    const openPaint = Boolean(document.getElementById('chk-vt-open-paint')?.checked);

    const seriesInputName = (document.getElementById('inp-vt-series-name')?.value || '').trim();
    let nextSeriesState = this.seriesMgr ? normalizeVehicleSeriesState(this.seriesMgr.seriesState) : null;
    if (nextSeriesState) {
      if (seriesInputName) nextSeriesState.seriesName = seriesInputName;
      nextSeriesState.pakSize = pakSize;
      if (pakSize === 'pak128' && (!nextSeriesState.pakset || nextSeriesState.pakset === 'pak64')) {
        nextSeriesState.pakset = 'pak128';
      }
      nextSeriesState.forms = reindexEnabledForms(nextSeriesState.forms);
    }

    this.app.applyBaseImage(out, outName, {
      resetMask: reset,
      resetDat: reset,
      reason: `車両テンプレート引用 (${this.slots.length}行)`
    });

    if (nextSeriesState && (nextSeriesState.seriesName || nextSeriesState.forms.length > 0)) {
      this.app.vehicleSeriesState = nextSeriesState;
      syncVehicleSeriesName(this.app, nextSeriesState.seriesName, nextSeriesState);
      this.app.datGenerator?.applyVehicleSeriesContext?.(nextSeriesState);
    }
    if (pakSize === 'pak128') {
      applyDefaultPakSizeToApp(this.app, 'pak128');
    }

    this.app.isDirty = true;
    this.app.zoomFit();
    this.app.render();

    document.getElementById('modal-vehicle-template')?.close();
    if (openPaint) {
      this.app.paintEditor.open('base');
    }
  }
}
