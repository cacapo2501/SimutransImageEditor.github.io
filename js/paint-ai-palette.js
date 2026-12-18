// ペイントエディタ(マスク画像編集専用)の生成AI採色取得モーダル制御コントローラ
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODELS,
  loadGeminiConfig,
  saveGeminiConfig,
  pasteClipboardIntoTextarea
} from './dat-ai-service.js';
import {
  renderPaintAiPaletteModalUI,
  syncAiPaletteModalModeUI,
  renderAiPaletteResultsUI
} from './ui-paint-ai-palette.js';
import { syncVehicleSeriesName } from './vehicle-series-state.js';
import {
  isExcludedMaskPart,
  resolveSafePaletteHex,
  buildAiPalettePrompt,
  buildRoofAiPalettePrompt,
  requestAiPaletteFromGemini,
  parseAiPaletteResponse
} from './paint-ai-palette-service.js';

export { resolveSafePaletteHex, buildAiPalettePrompt, buildRoofAiPalettePrompt, parseAiPaletteResponse };

let activeAiPaletteCtrl = null;

export class PaintAiPaletteController {
  constructor(editorOrApp) {
    this.editor = editorOrApp?.app ? editorOrApp : null;
    this.app = editorOrApp?.app || editorOrApp || null;
    this.targetMode = 'mask';
    this.onApplyCallback = null;
    this.initialized = false;
    this.isFetching = false;
    this.items = [];
    this.lastSummary = '';
    this.lastDisambigText = '';
  }

  _getApp() {
    return this.editor?.app || this.app;
  }

  _ensureInitialized() {
    if (this.initialized) return;
    renderPaintAiPaletteModalUI();
    this._bindEvents();
    this.initialized = true;
  }

  _syncTargetModeUI() {
    syncAiPaletteModalModeUI(this.targetMode);
  }

  openDialog(opts = {}) {
    const targetMode = opts?.targetMode === 'roof' ? 'roof' : 'mask';
    if (targetMode === 'mask' && this.editor?.targetType !== 'mask') {
      alert('生成AI採色取得は「マスク画像を編集」時のみ使用できます。');
      return;
    }
    if (this.targetMode !== targetMode) {
      this.items = [];
      this.lastSummary = '';
      this.lastDisambigText = '';
    }
    this.targetMode = targetMode;
    this.onApplyCallback = typeof opts?.onApply === 'function' ? opts.onApply : null;
    activeAiPaletteCtrl = this;
    this._ensureInitialized();
    this._syncTargetModeUI();
    const modal = document.getElementById('modal-ai-palette');
    if (!modal) return;

    const app = this._getApp();
    const vs = app?.vehicleSeriesState;
    const inpSub = document.getElementById('inp-ai-pal-subject');
    const inpHint = document.getElementById('inp-ai-pal-hint');

    const fallbackSubject = opts?.subjectHint || vs?.seriesName
      || document.getElementById('inp-dat-ai-prompt')?.value?.trim()
      || (app?.baseName || '').replace(/\.png$/i, '').replace(/(_c\d+def|_s\d+def|_def|_base)$/i, '');
    if (inpSub && fallbackSubject && (!inpSub.value.trim() || inpSub.dataset.autoSeriesSynced === '1')) {
      inpSub.value = fallbackSubject;
      inpSub.dataset.autoSeriesSynced = '1';
    }
    if (inpHint && vs?.liverySummary && !inpHint.value.trim()) {
      inpHint.value = vs.liverySummary;
    }

    this._syncApiInputs();

    // 形式解析時に採色候補が既に取得されている場合は不要部位を除外して初期表示
    if (this.items.length === 0 && Array.isArray(vs?.paletteColors) && vs.paletteColors.length > 0) {
      const avoid = document.getElementById('chk-ai-pal-avoid-special')?.checked !== false;
      this.items = vs.paletteColors
        .filter(c => targetMode === 'roof' || !isExcludedMaskPart(c.role, c.note))
        .map((c, idx) => {
          const safe = resolveSafePaletteHex(c.hex, { avoidSpecial: avoid, specialColors: app?.specialColors });
          if (!safe) return null;
          return {
            hex: safe.hex,
            adjusted: safe.adjusted,
            checked: true,
            role: c.role || `候補色 ${idx + 1}`,
            note: c.note || '前段の形式解析から引継'
          };
        })
        .filter(Boolean);
      this.lastSummary = `前段の形式解析 (${vs.seriesName || '指定車両'}) から ${this.items.length}色を引き継ぎました`;
      this.lastDisambigText = vs.seriesName ? `引継対象: ${vs.seriesName}` : '';
      this._setStatus(targetMode === 'roof'
        ? '前段の形式解析から採色を引き継ぎました（屋上機器専用AI取得・マスクパレット読込も可）'
        : '前段の形式情報からマスク用採色候補を引き継ぎました（Web照合付きで再取得も可能）');
    } else if (targetMode === 'roof' && this.items.length === 0) {
      this._setStatus('待機中: 形式名を指定して屋上機器色を取得するか、「🎭 マスクパレット読込」等から取り込めます');
    }

    this._renderResults();
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');
  }

  _syncApiInputs() {
    const cfg = loadGeminiConfig();
    const inpKey = document.getElementById('inp-ai-pal-apikey');
    const chkSave = document.getElementById('chk-ai-pal-save-key');
    const selModel = document.getElementById('sel-ai-pal-model');
    if (inpKey && !inpKey.value) inpKey.value = cfg.apiKey || '';
    if (chkSave) chkSave.checked = Boolean(cfg.saveKey);
    if (selModel) {
      selModel.value = GEMINI_MODELS.some(m => m.value === cfg.model) ? cfg.model : DEFAULT_GEMINI_MODEL;
    }
  }

  _persistApiConfig() {
    const prev = loadGeminiConfig();
    const inpKey = document.getElementById('inp-ai-pal-apikey');
    const chkSave = document.getElementById('chk-ai-pal-save-key');
    const selModel = document.getElementById('sel-ai-pal-model');
    const apiKey = inpKey ? inpKey.value.trim() : prev.apiKey;
    const saveKey = chkSave ? chkSave.checked : prev.saveKey;
    const model = selModel?.value || prev.model || DEFAULT_GEMINI_MODEL;
    saveGeminiConfig({ apiKey, model, saveKey });
    return { apiKey, model, saveKey };
  }

  _setStatus(text, isError = false) {
    const el = document.getElementById('lbl-ai-pal-status');
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? '#ff8888' : '#9cdcfe';
  }

  _collectPromptArgs() {
    return {
      subject: (document.getElementById('inp-ai-pal-subject')?.value || '').trim(),
      disambig: (document.getElementById('inp-ai-pal-disambig')?.value || '').trim(),
      countRange: document.getElementById('sel-ai-pal-count')?.value || '5-7',
      hint: (document.getElementById('inp-ai-pal-hint')?.value || '').trim()
    };
  }

  async fetchColorsFromGemini() {
    if (this.targetMode === 'mask' && this.editor?.targetType !== 'mask') return;
    if (this.isFetching) return;
    const args = this._collectPromptArgs();
    if (!args.subject) {
      alert('採色を取得したい車両形式名を入力してください。');
      document.getElementById('inp-ai-pal-subject')?.focus();
      return;
    }

    syncVehicleSeriesName(this._getApp(), args.subject);
    const cfg = this._persistApiConfig();
    if (!cfg.apiKey) {
      const det = document.getElementById('details-ai-pal-key');
      if (det) det.open = true;
      alert('Gemini API Key を入力してください。（APIキーがない場合は「📋 プロンプト」＋「📥 JSON貼付」も利用できます）');
      document.getElementById('inp-ai-pal-apikey')?.focus();
      return;
    }

    const useSearch = document.getElementById('chk-ai-pal-web-search')?.checked !== false;
    const btn = document.getElementById('btn-ai-pal-fetch');
    this.isFetching = true;
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 照合・取得中...'; }
    this._setStatus(useSearch ? `実車仕様をWeb照合中 (${cfg.model})...` : `AIから採色を取得中 (${cfg.model})...`);

    try {
      const prompt = this.targetMode === 'roof' ? buildRoofAiPalettePrompt(args) : buildAiPalettePrompt(args);
      const res = await requestAiPaletteFromGemini({
        apiKey: cfg.apiKey,
        model: cfg.model,
        prompt,
        useSearchGrounding: useSearch
      });
      this._applyRawJson(res.text, args.subject, {
        usedSearch: res.usedSearch,
        searchQueries: res.searchQueries
      });
    } catch (err) {
      this._setStatus(`エラー: ${err.message || err}`, true);
      alert(err.message || String(err));
    } finally {
      this.isFetching = false;
      if (btn) { btn.disabled = false; btn.textContent = '✨ AIで採色を取得'; }
    }
  }

  _applyRawJson(rawText, subjectName = '', searchMeta = {}) {
    const app = this._getApp();
    const avoidSpecial = document.getElementById('chk-ai-pal-avoid-special')?.checked !== false;
    const parsed = parseAiPaletteResponse(rawText, {
      avoidSpecial,
      specialColors: app?.specialColors,
      excludeParts: this.targetMode !== 'roof'
    });
    this.items = parsed.items;
    this.lastSummary = parsed.summary;

    const notes = [];
    if (parsed.identified) notes.push(`特定: ${parsed.identified}`);
    if (parsed.excludedConfused) notes.push(`混同除外: ${parsed.excludedConfused}`);
    if (searchMeta.usedSearch) {
      const qStr = searchMeta.searchQueries?.length ? ` (${searchMeta.searchQueries.slice(0, 2).join(', ')})` : '';
      notes.push(`Web検索照合済${qStr}`);
    }
    if (parsed.excludedCount > 0) {
      notes.push(`サッシ/窓/灯火/床下 ${parsed.excludedCount}件除外`);
    }
    this.lastDisambigText = notes.join(' | ');

    if (this.targetMode === 'mask') {
      syncVehicleSeriesName(app, subjectName, {
        liverySummary: parsed.liverySummary || '',
        paletteColors: parsed.items.map(i => ({ hex: i.hex, role: i.role, note: i.note }))
      });
    } else if (subjectName) {
      syncVehicleSeriesName(app, subjectName);
    }
    this._renderResults();
    this._setStatus(`✓ ${parsed.items.length}色の${this.targetMode === 'roof' ? '屋上機器' : 'マスク'}採色を取得しました`);
  }

  loadFromMaskPalette() {
    const pm = this._getApp()?.paletteManager;
    const cols = pm?.maskPalette || [];
    if (cols.length === 0) {
      alert('現在のマスクパレットに色が登録されていません。');
      return;
    }
    const avoidSpecial = document.getElementById('chk-ai-pal-avoid-special')?.checked !== false;
    this.items = cols.map((hex, idx) => {
      const safe = resolveSafePaletteHex(hex, { avoidSpecial, specialColors: this._getApp()?.specialColors });
      if (!safe) return null;
      return {
        hex: safe.hex,
        adjusted: safe.adjusted,
        checked: true,
        role: pm.getColorLabel?.(hex) || `マスク色 ${idx + 1}`,
        note: '現在のマスクパレットから取込'
      };
    }).filter(Boolean);
    this.lastSummary = `マスクパレットから ${this.items.length}色を読み込みました`;
    this.lastDisambigText = '';
    this._renderResults();
    this._setStatus(`✓ マスクパレットから ${this.items.length}色を読み込みました`);
  }

  _renderResults() {
    renderAiPaletteResultsUI({
      items: this.items,
      lastSummary: this.lastSummary,
      lastDisambigText: this.lastDisambigText
    });
  }

  applyToEditorPalette(mode = 'append') {
    const selected = this.items.filter(i => i.checked);
    if (selected.length === 0) return alert('追加する色を1つ以上選択してください。');

    if (this.targetMode === 'roof' && this.onApplyCallback) {
      this.onApplyCallback(selected, mode);
      document.getElementById('modal-ai-palette')?.close();
      return;
    }

    const ed = this.editor;
    if (!ed || ed.targetType !== 'mask') {
      alert('生成AI採色取得はマスク画像の編集時のみ反映できます。');
      return;
    }

    const pm = ed.app.paletteManager;
    const hexes = selected.map(s => s.hex);
    selected.forEach((s) => pm.setColorLabel?.(s.hex, s.role));

    if (mode === 'replace') pm.replacePalette('mask', hexes);
    else pm.appendPalette('mask', hexes);

    ed.currentColor = hexes[0];
    ed._renderPaletteUI();
    ed._showHint(`🎨 生成AI採色をマスクパレットへ${mode === 'replace' ? '置換' : '追加'}しました (${hexes.length}色)`);
    document.getElementById('modal-ai-palette')?.close();
  }

  _bindEvents() {
    const modal = document.getElementById('modal-ai-palette');
    if (modal?.dataset?.bound === '1') return;
    if (modal?.dataset) modal.dataset.bound = '1';

    const cur = () => activeAiPaletteCtrl || this;
    const close = () => document.getElementById('modal-ai-palette')?.close();
    document.getElementById('btn-ai-pal-close-top')?.addEventListener('click', close);
    document.getElementById('btn-ai-pal-cancel')?.addEventListener('click', close);

    document.getElementById('inp-ai-pal-subject')?.addEventListener('input', (e) => {
      delete e.target.dataset.autoSeriesSynced;
    });
    ['inp-ai-pal-apikey', 'chk-ai-pal-save-key', 'sel-ai-pal-model'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', () => cur()._persistApiConfig());
    });

    document.getElementById('btn-ai-pal-fetch')?.addEventListener('click', () => cur().fetchColorsFromGemini());
    document.getElementById('btn-ai-pal-from-mask')?.addEventListener('click', () => cur().loadFromMaskPalette());
    document.getElementById('btn-ai-pal-copy-prompt')?.addEventListener('click', async () => {
      const c = cur();
      const args = c._collectPromptArgs();
      if (!args.subject) return alert('先に対象を入力してください。');
      const prompt = c.targetMode === 'roof' ? buildRoofAiPalettePrompt(args) : buildAiPalettePrompt(args);
      await navigator.clipboard.writeText(prompt);
      c._setStatus(`${c.targetMode === 'roof' ? '屋上機器' : 'マスク'}採色用プロンプトをクリップボードにコピーしました`);
    });

    const jsonWrap = document.getElementById('ai-pal-json-wrap');
    const jsonInp = document.getElementById('inp-ai-pal-json');
    document.getElementById('btn-ai-pal-toggle-json')?.addEventListener('click', () => {
      if (!jsonWrap) return;
      const opening = jsonWrap.style.display === 'none';
      jsonWrap.style.display = opening ? '' : 'none';
      if (opening && jsonInp && !jsonInp.value.trim()) {
        pasteClipboardIntoTextarea(jsonInp, (msg) => cur()._setStatus(msg));
      }
    });
    document.getElementById('btn-ai-pal-paste-clip')?.addEventListener('click', () => {
      pasteClipboardIntoTextarea(jsonInp, (msg) => cur()._setStatus(msg));
    });
    document.getElementById('btn-ai-pal-cancel-json')?.addEventListener('click', () => {
      if (jsonWrap) jsonWrap.style.display = 'none';
    });
    document.getElementById('btn-ai-pal-apply-json')?.addEventListener('click', () => {
      const c = cur();
      const raw = jsonInp?.value || '';
      if (!raw.trim()) return alert('JSONを貼り付けてください。');
      try {
        const subject = (document.getElementById('inp-ai-pal-subject')?.value || '').trim();
        c._applyRawJson(raw, subject);
        if (jsonWrap) jsonWrap.style.display = 'none';
      } catch (err) {
        c._setStatus(`JSON解析エラー: ${err.message || err}`, true);
        alert(err.message || String(err));
      }
    });

    document.getElementById('btn-ai-pal-sel-all')?.addEventListener('click', () => {
      const c = cur();
      c.items.forEach(i => { i.checked = true; });
      c._renderResults();
    });
    document.getElementById('btn-ai-pal-sel-none')?.addEventListener('click', () => {
      const c = cur();
      c.items.forEach(i => { i.checked = false; });
      c._renderResults();
    });
    document.getElementById('btn-ai-pal-append')?.addEventListener('click', () => cur().applyToEditorPalette('append'));
    document.getElementById('btn-ai-pal-replace')?.addEventListener('click', () => cur().applyToEditorPalette('replace'));
  }
}
