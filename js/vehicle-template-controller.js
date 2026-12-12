// 車両テンプレートライブラリ読込・任意両数編成生成・状態管理コントローラ
import { loadImageAsync } from './project-io.js';
import { renderVehicleTemplateModalUI } from './ui-vehicle-template-modal.js';
import { getBuiltinVehicleTemplates, describeVehicleTemplate } from './vehicle-template-catalog.js';
import { analyzeVehicleTemplateLayout, computeConsistOutputMetrics, buildConsistBaseCanvas, suggestConsistBaseName } from './vehicle-template-builder.js';
import { drawTemplateCardThumbnail, renderTemplateLibraryList, renderCustomSlotList, drawConsistPreview } from './vehicle-template-view.js';
import { VehicleTemplateSeriesManager } from './vehicle-template-series.js';
import { bindVehicleTemplateModalEvents } from './vehicle-template-events.js';
import { normalizeVehicleSeriesState, reindexEnabledForms, syncVehicleSeriesName } from './vehicle-series-state.js';
import { seedDefaultPreviewsFromSeries } from './vehicle-ref-preview-ai.js';

export class VehicleTemplateController {
  constructor(app, pickFilesFn = null) {
    this.app = app;
    this.pickFilesFn = pickFilesFn;
    this.initialized = false;
    this.templates = getBuiltinVehicleTemplates();
    this.selectedTemplateId = this.templates.find(t => t.name === 'zairai_len80_3door.png')?.id || this.templates[0]?.id || null;

    this.carCount = 4;
    this.assignMode = 'uniform'; // 'uniform' | 'custom'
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
    }

    this.renderLibraryList();
    this.refreshConfigAndPreview();

    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');

    this._preloadBuiltinThumbnails();
  }

  _getTemplateById(id) {
    return this.templates.find(t => t.id === id) || null;
  }

  _getSelectedTemplate() {
    return this._getTemplateById(this.selectedTemplateId) || this.templates[0] || null;
  }

  // 画像ロードが完了していないテンプレートを遅延読み込みする
  async _ensureTemplateLoaded(tpl) {
    if (!tpl || tpl.img) return tpl;
    if (tpl._loadingPromise) return tpl._loadingPromise;
    if (!tpl.url) return tpl;

    tpl._loadingPromise = loadImageAsync(tpl.url)
      .then((img) => {
        tpl.img = img;
        const meta = analyzeVehicleTemplateLayout(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          tpl.name,
          tpl.length
        );
        tpl.width = meta.width;
        tpl.height = meta.height;
        tpl.unitH = meta.unitH;
        tpl.rows = meta.rows;
        tpl.length = meta.length;
        return tpl;
      })
      .catch(() => tpl)
      .finally(() => {
        tpl._loadingPromise = null;
      });
    return tpl._loadingPromise;
  }

  async _preloadBuiltinThumbnails() {
    for (const tpl of this.templates) {
      if (tpl.img) continue;
      await this._ensureTemplateLoaded(tpl);
      drawTemplateCardThumbnail(tpl);
      if (this.slots.some(s => s.template?.id === tpl.id)) {
        this.refreshConfigAndPreview();
      }
    }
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

  _getFilteredTemplates() {
    const cat = document.getElementById('sel-vt-category')?.value || 'all';
    const lenFilter = document.getElementById('sel-vt-length')?.value || 'all';
    const q = (document.getElementById('inp-vt-search')?.value || '').trim().toLowerCase();

    return this.templates.filter((t) => {
      if (cat !== 'all' && t.category !== cat) return false;
      if (lenFilter === 'other') {
        if ([4, 5, 6, 7, 8, 10].includes(t.length)) return false;
      } else if (lenFilter !== 'all') {
        if (String(t.length) !== lenFilter) return false;
      }
      if (q && !`${t.name} ${t.displayLabel}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  renderLibraryList() {
    renderTemplateLibraryList({
      templates: this._getFilteredTemplates(),
      totalCount: this.templates.length,
      selectedTemplateId: this.selectedTemplateId,
      onSelect: (id) => this.selectTemplate(id)
    });
  }

  async selectTemplate(tplId) {
    this.selectedTemplateId = tplId;
    const tpl = this._getSelectedTemplate();
    if (tpl && !tpl.img) {
      await this._ensureTemplateLoaded(tpl);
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

    const outNameInp = document.getElementById('inp-vt-out-name');
    if (outNameInp && !outNameInp.dataset.userEdited) {
      outNameInp.value = (this.assignMode === 'series' && this.seriesMgr && this.slots.length > 0)
        ? this.seriesMgr.suggestBaseFilename(layoutMode)
        : suggestConsistBaseName(this.slots, layoutMode);
    }

    const selTpl = this._getSelectedTemplate();
    const selInfo = document.getElementById('lbl-vt-selected-info');
    if (selInfo && selTpl) selInfo.textContent = `選択中: ${selTpl.name}`;

    const metrics = computeConsistOutputMetrics(this.slots, { layoutMode });
    const outBadge = document.getElementById('lbl-vt-out-size');
    if (outBadge) {
      const modeLabel = layoutMode === 'standard' ? '標準配置' : '圧縮配置';
      const countTag = this.assignMode === 'series' ? `${this.slots.length}行・形式候補` : `${this.carCount}両`;
      outBadge.textContent = `出力: ${metrics.width}×${metrics.height}px (${countTag}・${modeLabel})`;
    }

    if (!this.slots.every(s => s.template?.img)) {
      this.slots.forEach(s => {
        if (s.template && !s.template.img) {
          this._ensureTemplateLoaded(s.template).then(() => this.refreshConfigAndPreview());
        }
      });
      return;
    }

    this.previewCanvas = buildConsistBaseCanvas(this.slots, { layoutMode, separatorColor: sepColor });
    this._drawPreview();
  }

  _drawPreview() {
    this.previewZoom = drawConsistPreview({
      previewCanvas: this.previewCanvas,
      zoomAutoFit: this.zoomAutoFit,
      previewZoom: this.previewZoom
    });
  }

  async addLocalFiles(files) {
    const list = Array.from(files || []).filter(f => /\.(png|bmp|gif|webp)$/i.test(f.name) || f.type?.startsWith('image/'));
    if (list.length === 0) return;

    let firstAddedId = null;
    for (const file of list) {
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImageAsync(url);
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const meta = analyzeVehicleTemplateLayout(w, h, file.name);
        const id = `custom:${this.customCountSeq++}:${file.name}`;
        this.templates.unshift({
          id,
          sourceType: 'custom',
          url: null,
          name: file.name,
          displayLabel: `引用 / ${describeVehicleTemplate(file.name)}`,
          category: 'custom',
          length: meta.length,
          width: meta.width,
          height: meta.height,
          unitH: meta.unitH,
          rows: meta.rows,
          img
        });
        if (!firstAddedId) firstAddedId = id;
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    if (firstAddedId) {
      const catSel = document.getElementById('sel-vt-category');
      if (catSel && catSel.value !== 'all' && catSel.value !== 'custom') catSel.value = 'all';
      await this.selectTemplate(firstAddedId);
    } else {
      this.renderLibraryList();
    }
  }

  addCurrentBaseTemplate() {
    const app = this.app;
    if (!app?.baseImage) {
      alert('現在開いているベース画像がありません。');
      return;
    }
    const w = app.baseW || app.baseImage.naturalWidth || app.baseImage.width;
    const h = app.baseH || app.baseImage.naturalHeight || app.baseImage.height;
    const name = app.baseName || 'current_base.png';
    const meta = analyzeVehicleTemplateLayout(w, h, name);
    const id = `custom:${this.customCountSeq++}:${name}`;
    this.templates.unshift({
      id,
      sourceType: 'custom',
      url: null,
      name,
      displayLabel: '現在のベース画像',
      category: 'custom',
      length: meta.length,
      width: meta.width,
      height: meta.height,
      unitH: meta.unitH,
      rows: meta.rows,
      img: app.baseImage
    });
    this.selectTemplate(id);
  }

  async applyToApp() {
    const layoutMode = document.getElementById('sel-vt-layout')?.value || 'compressed';
    const sepColor = document.getElementById('sel-vt-sep-color')?.value || '#000000';

    for (const s of this.slots) {
      if (s.template && !s.template.img) await this._ensureTemplateLoaded(s.template);
    }

    const out = buildConsistBaseCanvas(this.slots, { layoutMode, separatorColor: sepColor });
    if (!out) {
      alert('テンプレート画像がまだ読み込まれていません。');
      return;
    }

    const rawName = (document.getElementById('inp-vt-out-name')?.value || 'vehicle_base.png').trim();
    const outName = rawName.toLowerCase().endsWith('.png') ? rawName : `${rawName}.png`;
    const reset = !document.getElementById('chk-keep-state-on-base-load')?.checked;
    const openPaint = Boolean(document.getElementById('chk-vt-open-paint')?.checked);

    // 形式入力・候補リストをベース読込リセット後に引き継ぐため退避する
    const seriesInputName = (document.getElementById('inp-vt-series-name')?.value || '').trim();
    let nextSeriesState = this.seriesMgr ? normalizeVehicleSeriesState(this.seriesMgr.seriesState) : null;
    if (nextSeriesState) {
      if (seriesInputName) nextSeriesState.seriesName = seriesInputName;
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
      seedDefaultPreviewsFromSeries(this.app.vehicleRefPreview);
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
