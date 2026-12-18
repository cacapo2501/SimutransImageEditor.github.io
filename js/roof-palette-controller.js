// 3D鉄道車両 屋上機器ツールのパレット管理・AI採色取り込み・ブラシ色同期コントローラ
import { normalizeColorHex } from './color-utils.js';
import { ROOF_PALETTE_SWATCHES } from './roof-pantograph-templates.js';
import { PaintAiPaletteController } from './paint-ai-palette.js';

export const ROOF_PALETTE_STORAGE_KEY = 'simutrans_roof_palette_custom_v1';

// 屋上機器パレットの正規化済みデフォルト配列を返す
export function getDefaultRoofSwatches() {
  return ROOF_PALETTE_SWATCHES.map(s => ({
    name: String(s.name || '').trim(),
    hex: normalizeColorHex(s.hex)?.slice(0, 7) || '#D0D6DC'
  }));
}

export class RoofPaletteController {
  constructor(roofCtrl) {
    this.roofCtrl = roofCtrl;
    this.swatches = this._loadInitialSwatches();
    this.aiPaletteCtrl = null;
  }

  _loadInitialSwatches() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(ROOF_PALETTE_STORAGE_KEY) : null;
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length > 0) {
          const cleaned = arr
            .map(item => ({
              name: String(item?.name || item?.role || '').trim(),
              hex: normalizeColorHex(item?.hex || '')?.slice(0, 7) || ''
            }))
            .filter(item => Boolean(item.hex));
          if (cleaned.length > 0) return cleaned;
        }
      }
    } catch (e) {}
    return getDefaultRoofSwatches();
  }

  _saveCustomSwatches() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ROOF_PALETTE_STORAGE_KEY, JSON.stringify(this.swatches));
      }
    } catch (e) {}
  }

  setBrushColor(hex) {
    const clean = normalizeColorHex(hex)?.slice(0, 7);
    if (!clean) return;
    this.roofCtrl.brushColor = clean;
    const inp = document.getElementById('inp-re-color');
    const lbl = document.getElementById('lbl-re-color-hex');
    if (inp) inp.value = clean.toLowerCase();
    if (lbl) lbl.textContent = clean;
    this._syncActiveSwatchUI();
  }

  _syncActiveSwatchUI() {
    const cur = normalizeColorHex(this.roofCtrl.brushColor)?.slice(0, 7) || '';
    const grid = document.getElementById('re-palette-grid');
    if (!grid) return;
    grid.querySelectorAll('.re-swatch-btn').forEach((btn) => {
      const btnHex = normalizeColorHex(btn.dataset.color || '')?.slice(0, 7) || '';
      btn.classList.toggle('active', Boolean(cur && btnHex === cur));
    });
  }

  // AI採色・外部パレットからの取り込み (mode: 'append' | 'replace')
  applyImportedColors(items = [], mode = 'append') {
    const normalized = [];
    const seen = new Set();
    if (mode !== 'replace') {
      this.swatches.forEach((s) => {
        const hex = normalizeColorHex(s.hex)?.slice(0, 7);
        if (hex && !seen.has(hex)) {
          seen.add(hex);
          normalized.push({ name: s.name || '', hex });
        }
      });
    }

    let addedCount = 0;
    (Array.isArray(items) ? items : []).forEach((item) => {
      const rawHex = typeof item === 'string' ? item : item?.hex;
      const hex = normalizeColorHex(rawHex)?.slice(0, 7);
      if (!hex || seen.has(hex)) return;
      seen.add(hex);
      const name = String(item?.role || item?.name || 'AI取込色').trim();
      normalized.push({ name, hex });
      addedCount++;
    });

    if (normalized.length === 0) return 0;
    this.swatches = normalized;
    this._saveCustomSwatches();
    this.renderSwatches();

    const firstImported = (Array.isArray(items) ? items : [])
      .map(i => normalizeColorHex(typeof i === 'string' ? i : i?.hex)?.slice(0, 7))
      .find(Boolean);
    if (firstImported) this.setBrushColor(firstImported);
    return addedCount;
  }

  removeSwatchAt(index) {
    if (index < 0 || index >= this.swatches.length) return;
    this.swatches.splice(index, 1);
    this._saveCustomSwatches();
    this.renderSwatches();
  }

  resetToDefaults() {
    this.swatches = getDefaultRoofSwatches();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(ROOF_PALETTE_STORAGE_KEY);
      }
    } catch (e) {}
    this.renderSwatches();
    this._syncActiveSwatchUI();
  }

  renderSwatches() {
    const grid = document.getElementById('re-palette-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const cur = normalizeColorHex(this.roofCtrl.brushColor)?.slice(0, 7) || '';

    this.swatches.forEach((s, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `re-swatch-btn${cur && cur === s.hex ? ' active' : ''}`;
      btn.dataset.color = s.hex;
      btn.style.background = s.hex;
      btn.title = `${s.name ? s.name + ' ' : ''}(${s.hex}) / クリックで選択・右クリックで削除`;
      btn.onclick = () => this.setBrushColor(s.hex);
      btn.oncontextmenu = (e) => {
        e.preventDefault();
        this.removeSwatchAt(idx);
      };
      grid.appendChild(btn);
    });
  }

  openAiImportDialog() {
    const app = this.roofCtrl?.app;
    const sharedCtrl = app?.paintEditor?.aiPaletteCtrl;
    if (!this.aiPaletteCtrl) {
      this.aiPaletteCtrl = sharedCtrl || new PaintAiPaletteController({ app });
    } else if (sharedCtrl) {
      this.aiPaletteCtrl = sharedCtrl;
    }
    this.aiPaletteCtrl.openDialog({
      targetMode: 'roof',
      onApply: (selected, mode) => this.applyImportedColors(selected, mode)
    });
  }

  bindEvents() {
    const inpColor = document.getElementById('inp-re-color');
    if (inpColor) inpColor.oninput = (e) => this.setBrushColor(e.target.value);
    const btnAi = document.getElementById('btn-re-ai-palette');
    if (btnAi) btnAi.onclick = () => this.openAiImportDialog();
    const btnReset = document.getElementById('btn-re-palette-reset');
    if (btnReset) btnReset.onclick = () => this.resetToDefaults();
    this.renderSwatches();
  }
}
