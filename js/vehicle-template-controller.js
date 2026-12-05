// 車両テンプレートライブラリ読込・任意両数編成生成・状態管理コントローラ
import { loadImageAsync } from './project-io.js';
import { renderVehicleTemplateModalUI } from './ui-vehicle-template-modal.js';
import { getBuiltinVehicleTemplates, describeVehicleTemplate } from './vehicle-template-catalog.js';
import {
  analyzeVehicleTemplateLayout,
  computeConsistOutputMetrics,
  buildConsistBaseCanvas,
  suggestConsistBaseName
} from './vehicle-template-builder.js';
import {
  drawTemplateCardThumbnail,
  renderTemplateLibraryList,
  renderCustomSlotList,
  drawConsistPreview
} from './vehicle-template-view.js';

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
  }

  _ensureInitialized() {
    if (this.initialized) return;
    renderVehicleTemplateModalUI();
    this._syncSlotsWithCarCount();
    this._bindEvents();
    this.initialized = true;
  }

  open() {
    this._ensureInitialized();
    const modal = document.getElementById('modal-vehicle-template');
    if (!modal) return;

    const btnCur = document.getElementById('btn-vt-add-current');
    if (btnCur) btnCur.disabled = !this.app?.baseImage;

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
      outNameInp.value = suggestConsistBaseName(this.slots, layoutMode);
    }

    const selTpl = this._getSelectedTemplate();
    const selInfo = document.getElementById('lbl-vt-selected-info');
    if (selInfo && selTpl) selInfo.textContent = `選択中: ${selTpl.name}`;

    const metrics = computeConsistOutputMetrics(this.slots, { layoutMode });
    const outBadge = document.getElementById('lbl-vt-out-size');
    if (outBadge) {
      const modeLabel = layoutMode === 'standard' ? '標準配置' : '圧縮配置';
      outBadge.textContent = `出力: ${metrics.width}×${metrics.height}px (${this.carCount}両・${modeLabel})`;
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

    this.app.applyBaseImage(out, outName, {
      resetMask: reset,
      resetDat: reset,
      reason: `車両テンプレート引用 (${this.carCount}両)`
    });
    this.app.isDirty = true;
    this.app.zoomFit();
    this.app.render();

    document.getElementById('modal-vehicle-template')?.close();
    if (openPaint) {
      this.app.paintEditor.open('base');
    }
  }

  _bindEvents() {
    const modal = document.getElementById('modal-vehicle-template');
    if (!modal || modal.dataset.bound === '1') return;
    modal.dataset.bound = '1';

    document.getElementById('btn-vt-close').onclick = () => modal.close();
    document.getElementById('btn-vt-cancel').onclick = () => modal.close();
    document.getElementById('btn-vt-apply').onclick = () => this.applyToApp();

    document.getElementById('btn-vt-add-file').onclick = async () => {
      const files = this.pickFilesFn ? await this.pickFilesFn('.png,image/*') : [];
      if (files && files.length > 0) await this.addLocalFiles(files);
    };
    document.getElementById('btn-vt-add-dir').onclick = async () => {
      const files = await this.app?.storage?.pickLocalDirectory?.();
      if (files && files.length > 0) await this.addLocalFiles(files);
    };
    document.getElementById('btn-vt-add-current').onclick = () => this.addCurrentBaseTemplate();

    ['sel-vt-category', 'sel-vt-length'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => this.renderLibraryList());
    });
    document.getElementById('inp-vt-search')?.addEventListener('input', () => this.renderLibraryList());

    const setCarCount = (val) => {
      const n = Math.max(1, Math.min(64, parseInt(val, 10) || 1));
      this.carCount = n;
      const inp = document.getElementById('inp-vt-car-count');
      if (inp) inp.value = String(n);
      this.refreshConfigAndPreview();
    };

    document.getElementById('btn-vt-cars-dec').onclick = () => setCarCount(this.carCount - 1);
    document.getElementById('btn-vt-cars-inc').onclick = () => setCarCount(this.carCount + 1);
    document.getElementById('inp-vt-car-count').oninput = (e) => setCarCount(e.target.value);
    document.querySelectorAll('.btn-vt-preset-cars').forEach(btn => {
      btn.onclick = () => setCarCount(btn.dataset.cars);
    });

    document.querySelectorAll('input[name="vt-assign-mode"]').forEach(r => {
      r.onchange = (e) => { this.assignMode = e.target.value; this.refreshConfigAndPreview(); };
    });

    document.getElementById('sel-vt-source-row').onchange = (e) => {
      this.sourceRowIndex = parseInt(e.target.value, 10) || 0;
      if (this.assignMode === 'custom' && this.slots[this.activeSlotIndex]) {
        this.slots[this.activeSlotIndex] = { template: this._getSelectedTemplate(), rowIndex: this.sourceRowIndex };
      }
      this.refreshConfigAndPreview();
    };

    const assignRange = (predicate) => {
      const tpl = this._getSelectedTemplate();
      if (!tpl) return;
      this.slots.forEach((_, i) => {
        if (predicate(i, this.slots.length)) {
          this.slots[i] = { template: tpl, rowIndex: this.sourceRowIndex };
        }
      });
      this.refreshConfigAndPreview();
    };
    document.getElementById('btn-vt-apply-head').onclick = () => assignRange(i => i === 0);
    document.getElementById('btn-vt-apply-mid').onclick = () => assignRange((i, n) => i > 0 && i < n - 1);
    document.getElementById('btn-vt-apply-tail').onclick = () => assignRange((i, n) => i === n - 1);
    document.getElementById('btn-vt-apply-all').onclick = () => assignRange(() => true);

    ['sel-vt-layout', 'sel-vt-sep-color'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => this.refreshConfigAndPreview());
    });
    document.getElementById('inp-vt-out-name')?.addEventListener('input', (e) => {
      e.target.dataset.userEdited = e.target.value.trim() ? '1' : '';
    });

    document.getElementById('btn-vt-zoom-out').onclick = () => {
      this.zoomAutoFit = false;
      this.previewZoom = Math.max(0.5, this.previewZoom / 1.25);
      this._drawPreview();
    };
    document.getElementById('btn-vt-zoom-in').onclick = () => {
      this.zoomAutoFit = false;
      this.previewZoom = Math.min(8.0, this.previewZoom * 1.25);
      this._drawPreview();
    };
    document.getElementById('btn-vt-zoom-fit').onclick = () => {
      this.zoomAutoFit = true;
      this._drawPreview();
    };
  }
}
