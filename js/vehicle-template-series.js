// 車両テンプレートモーダル内の「鉄道車両の形式候補→テンプレート行数生成」制御モジュール
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODELS,
  loadGeminiConfig,
  saveGeminiConfig,
  pasteClipboardIntoTextarea
} from './dat-ai-service.js';
import {
  normalizeCandidateForm,
  normalizeVehicleSeriesState,
  reindexEnabledForms,
  getExpandedRowEntries,
  syncVehicleSeriesName,
  sanitizeAsciiId,
  isMiddleCabPlacement,
  isCabForm
} from './vehicle-series-state.js';
import {
  buildVehicleSeriesPrompt,
  parseVehicleSeriesResponse,
  requestVehicleSeriesFromGemini,
  matchTemplateForCandidate,
  filterTemplatesForPak
} from './vehicle-series-ai.js';
import { applyDefaultPakSizeToApp } from './makeobj-pak-size.js';
import { renderSeriesCandidateRows, resetSeriesCandidatesUI, formatSeriesAnalysisStatus } from './vehicle-template-series-view.js';
import { formatVehicleLengthTag } from './vehicle-template-builder.js';

export class VehicleTemplateSeriesManager {
  constructor(ctrl) {
    this.ctrl = ctrl;
    this.isAnalyzing = false;
    this.seriesState = normalizeVehicleSeriesState(ctrl.app?.vehicleSeriesState);
  }

  // 現在のpak選択と同期し、候補UIを更新する
  syncFromApp() {
    this.seriesState = normalizeVehicleSeriesState(this.ctrl.app?.vehicleSeriesState);
    const inp = document.getElementById('inp-vt-series-name');
    if (inp && this.seriesState.seriesName) inp.value = this.seriesState.seriesName;
    const selPak = document.getElementById('sel-vt-pak');
    if (selPak && this.seriesState.pakSize === 'pak128') selPak.value = 'pak128';
    const chkOtrp = document.getElementById('chk-vt-series-otrp');
    if (chkOtrp) chkOtrp.checked = this.seriesState.otrpDefault !== false;
    const chkBoth = document.getElementById('chk-vt-series-both-ends');
    if (chkBoth) chkBoth.checked = Boolean(this.seriesState.bothEndsDefault);
    this._syncApiInputs();
    this.renderCandidatesUI();
  }

  _getPakSize() { return this.ctrl._getSelectedPakSize?.() === 'pak128' ? 'pak128' : 'pak64'; }
  _getScopedTemplates(pak = this._getPakSize()) { return filterTemplatesForPak(this.ctrl.templates || [], pak); }

  // プロジェクト初期化時に形式候補UIと内部状態をリセットする
  resetUI() {
    this.seriesState = normalizeVehicleSeriesState(null);
    resetSeriesCandidatesUI((msg) => this._setStatus(msg));
  }

  // pak規格変更時に既存候補のテンプレート紐付けを選択pak内へ再割り当てする
  rematchTemplatesForPak(pakSize) {
    const pak = pakSize === 'pak128' ? 'pak128' : 'pak64';
    const templates = this._getScopedTemplates(pak);
    this.seriesState.pakSize = pak;
    if (pak === 'pak128' && this.seriesState.pakset === 'pak64') this.seriesState.pakset = 'pak128';
    (this.seriesState.forms || []).forEach((f) => {
      const m = matchTemplateForCandidate(f, templates, { pakSize: pak });
      if (m) { f.templateId = m.id; f.templateFile = m.name; f.templateRowIndex = 0; }
    });
    if (this.seriesState.forms?.length) this.applyCandidatesToSlots({ switchToSeriesMode: false });
  }

  _syncApiInputs() {
    const cfg = loadGeminiConfig();
    const inpKey = document.getElementById('inp-vt-ai-apikey');
    const chkSave = document.getElementById('chk-vt-ai-save-key');
    const selModel = document.getElementById('sel-vt-ai-model');
    if (inpKey && !inpKey.value) inpKey.value = cfg.apiKey || '';
    if (chkSave) chkSave.checked = Boolean(cfg.saveKey);
    if (selModel) {
      selModel.value = GEMINI_MODELS.some(m => m.value === cfg.model) ? cfg.model : DEFAULT_GEMINI_MODEL;
    }
  }

  _persistApiConfig() {
    const prev = loadGeminiConfig();
    const inpKey = document.getElementById('inp-vt-ai-apikey');
    const chkSave = document.getElementById('chk-vt-ai-save-key');
    const selModel = document.getElementById('sel-vt-ai-model');
    const apiKey = inpKey ? inpKey.value.trim() : prev.apiKey;
    const saveKey = chkSave ? chkSave.checked : prev.saveKey;
    const model = selModel?.value || prev.model || DEFAULT_GEMINI_MODEL;
    saveGeminiConfig({ apiKey, model, saveKey });
    return { apiKey, model, saveKey };
  }

  _setStatus(text, isError = false) {
    const el = document.getElementById('lbl-vt-series-status');
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? '#ff8888' : '#9cdcfe';
  }

  // 有効な形式候補からテンプレートスロット配列を構築（OTRP反転時は1形式で順方向・逆方向の2行を生成）
  buildSlotsFromForms() {
    const expanded = getExpandedRowEntries(this.seriesState.forms);
    const pak = this._getPakSize();
    const templates = this._getScopedTemplates(pak);
    return expanded.map((entry) => {
      const f = entry.form;
      let tpl = templates.find(t => t.id === f.templateId);
      if (!tpl) tpl = matchTemplateForCandidate(f, templates, { pakSize: pak }) || this.ctrl._getSelectedTemplate();
      if (tpl) f.templateId = tpl.id;
      const baseTplRow = Math.max(0, Math.min((tpl?.rows || 1) - 1, f.templateRowIndex || 0));
      return { template: tpl, rowIndex: baseTplRow, isReverseRow: entry.isReverseRow, isOtrpReverseRow: Boolean(entry.isOtrpReverseRow), labelSuffix: entry.labelSuffix, form: f };
    });
  }

  // 左ペインで選択されたテンプレートを、現在アクティブな形式候補行にも紐付ける
  assignTemplateToActiveForm(tpl, rowIndex = 0) {
    const activeSlot = this.ctrl.slots?.[this.ctrl.activeSlotIndex];
    const target = activeSlot?.form || this.seriesState.forms.find(f => f.enabled !== false && f.rowIndex === this.ctrl.activeSlotIndex);
    if (!target || !tpl) return;
    target.templateId = tpl.id;
    target.templateFile = tpl.name;
    target.templateRowIndex = Math.max(0, Math.min((tpl.rows || 1) - 1, rowIndex || 0));
    this._commitStateToApp();
    this.renderCandidatesUI();
  }

  _commitStateToApp() {
    this.seriesState.forms = reindexEnabledForms(this.seriesState.forms);
    this.seriesState.updatedAt = Date.now();
    if (this.ctrl.app) {
      this.ctrl.app.vehicleSeriesState = normalizeVehicleSeriesState(this.seriesState);
      if (this.seriesState.seriesName) {
        syncVehicleSeriesName(this.ctrl.app, this.seriesState.seriesName, {
          seriesIdAscii: this.seriesState.seriesIdAscii, pakSize: this.seriesState.pakSize,
          liverySummary: this.seriesState.liverySummary, paletteColors: this.seriesState.paletteColors
        });
      }
    }
  }

  // 形式候補から提案するベース画像ファイル名 ({会社略称}_{形式名}_def.png) を生成する
  suggestBaseFilename(_layoutMode = 'compressed') {
    const stem = sanitizeAsciiId(this.seriesState.seriesIdAscii || '').replace(/(?:_def)+$/i, '') || 'rail_series';
    return `${stem}_def.png`;
  }

  // 候補リストを確定し、モーダル内の編成モードを「形式候補」へ切り替える
  applyCandidatesToSlots({ switchToSeriesMode = true } = {}) {
    this._commitStateToApp();
    const slots = this.buildSlotsFromForms();
    if (switchToSeriesMode && slots.length > 0) {
      this.ctrl.assignMode = 'series';
      const radio = document.querySelector('input[name="vt-assign-mode"][value="series"]');
      if (radio) radio.checked = true;
      this.ctrl.carCount = slots.length;
      const inpCount = document.getElementById('inp-vt-car-count');
      if (inpCount) inpCount.value = String(slots.length);
    }
    if (slots.length > 0) {
      if (switchToSeriesMode) this.ctrl.activeSlotIndex = 0;
      else this.ctrl.activeSlotIndex = Math.max(0, Math.min(slots.length - 1, this.ctrl.activeSlotIndex || 0));
      const activeSlot = slots[this.ctrl.activeSlotIndex] || slots[0];
      if (activeSlot?.template) { this.ctrl.selectedTemplateId = activeSlot.template.id; this.ctrl.sourceRowIndex = activeSlot.rowIndex || 0; }
      this.ctrl.renderLibraryList();
    }
    const outNameInp = document.getElementById('inp-vt-out-name');
    if (outNameInp && !outNameInp.dataset.userEdited && slots.length > 0) {
      const layoutMode = document.getElementById('sel-vt-layout')?.value || 'compressed';
      outNameInp.value = this.suggestBaseFilename(layoutMode);
    }
    this.renderCandidatesUI();
    this.ctrl.refreshConfigAndPreview();
  }

  // 形式候補テーブルUIを描画する
  renderCandidatesUI() {
    const forms = this.seriesState.forms || [];
    renderSeriesCandidateRows({
      forms,
      seriesName: this.seriesState.seriesName,
      assignMode: this.ctrl.assignMode,
      activeSlotIndex: this.ctrl.activeSlotIndex,
      onSelectRow: (form, mySlotIdx) => {
        this.ctrl.assignMode = 'series';
        const radio = document.querySelector('input[name="vt-assign-mode"][value="series"]');
        if (radio) radio.checked = true;
        this.ctrl.activeSlotIndex = mySlotIdx;
        if (form.templateId) {
          this.ctrl.selectedTemplateId = form.templateId;
          this.ctrl.sourceRowIndex = form.templateRowIndex || 0;
          this.ctrl.renderLibraryList();
        }
        this.renderCandidatesUI();
        this.ctrl.refreshConfigAndPreview();
      },
      onToggleEnabled: (form, checked) => {
        form.enabled = checked;
        this.applyCandidatesToSlots({ switchToSeriesMode: false });
      },
      onRenameForm: (form, val, sName) => {
        form.formName = val;
        form.jaName = sName ? `${sName} ${val}`.trim() : val;
        this._commitStateToApp();
        this.ctrl.refreshConfigAndPreview();
      },
      onChangePlacement: (form, val) => {
        form.headPlacement = val;
        if (val === 'none') {
          form.role = form.isMotor ? 'middle_motor' : 'middle_trailer';
          form.otrpReverse = false;
        } else {
          if (isMiddleCabPlacement(val)) form.role = 'middle_cab';
          else if (form.role !== 'loco') form.role = 'head';
          form.otrpReverse = document.getElementById('chk-vt-series-otrp')?.checked !== false;
          if (val === 'rear_only' || val === 'middle_cab_rear') form.couplingDirection = 'reverse';
          else if (val === 'front_only' || val === 'middle_cab_front') form.couplingDirection = 'forward';
        }
        this.applyCandidatesToSlots({ switchToSeriesMode: false });
      },
      onToggleOtrp: (form, checked) => {
        form.otrpReverse = checked;
        this.applyCandidatesToSlots({ switchToSeriesMode: false });
      },
      onMoveRow: (idx, delta) => {
        const next = idx + delta;
        if (next < 0 || next >= forms.length) return;
        [forms[idx], forms[next]] = [forms[next], forms[idx]];
        this.applyCandidatesToSlots({ switchToSeriesMode: false });
      },
      onDeleteRow: (idx) => {
        forms.splice(idx, 1);
        this.applyCandidatesToSlots({ switchToSeriesMode: false });
      }
    });
  }

  addBlankRow() {
    const idx = this.seriesState.forms.length;
    const selTpl = this.ctrl._getSelectedTemplate();
    const isFirst = idx === 0;
    const form = normalizeCandidateForm({
      formName: isFirst ? '先頭車' : `中間車${idx}`, enId: isFirst ? 'HeadCar' : `MidCar_${idx}`,
      role: isFirst ? 'head' : 'middle_trailer', headPlacement: isFirst ? (this.seriesState.bothEndsDefault ? 'both' : 'front_only') : 'none',
      otrpReverse: isFirst && this.seriesState.otrpDefault, length: selTpl?.length || 8,
      templateFile: selTpl?.name || '', templateId: selTpl?.id || '', templateRowIndex: this.ctrl.sourceRowIndex || 0
    }, idx);
    this.seriesState.forms.push(form);
    this.applyCandidatesToSlots({ switchToSeriesMode: true });
  }

  async analyzeSeriesWithAi() {
    if (this.isAnalyzing) return;
    const seriesName = (document.getElementById('inp-vt-series-name')?.value || '').trim();
    if (!seriesName) {
      alert('鉄道車両の形式（例: JR東日本 E233系0番台 中央線 / 国鉄 103系）を入力してください。');
      document.getElementById('inp-vt-series-name')?.focus();
      return;
    }

    syncVehicleSeriesName(this.ctrl.app, seriesName);
    const cfg = this._persistApiConfig();
    if (!cfg.apiKey) {
      const apiDetails = document.getElementById('details-vt-ai-key');
      if (apiDetails) apiDetails.open = true;
      alert('Gemini API Key を入力してください。（APIキーがない場合は「📋」でプロンプトをコピーし、「📥 JSON」から貼付もできます）');
      document.getElementById('inp-vt-ai-apikey')?.focus();
      return;
    }

    const otrpDefault = document.getElementById('chk-vt-series-otrp')?.checked !== false;
    const bothEndsDefault = Boolean(document.getElementById('chk-vt-series-both-ends')?.checked);
    const pakSize = this._getPakSize();
    const btn = document.getElementById('btn-vt-series-analyze');
    this.isAnalyzing = true;
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 解析中...'; }
    this._setStatus(`形式候補を解析中 (${pakSize} / ${cfg.model})...`);

    try {
      const res = await requestVehicleSeriesFromGemini({
        apiKey: cfg.apiKey, model: cfg.model, seriesName, otrpDefault, bothEndsDefault, pakSize,
        catalogTemplates: this._getScopedTemplates(pakSize)
      });
      const rawText = typeof res === 'string' ? res : res.text;
      this._applyParsedResponse(rawText, seriesName, otrpDefault, bothEndsDefault, {
        usedSearch: Boolean(res?.usedSearch), searchQueries: res?.searchQueries || []
      });
    } catch (err) {
      this._setStatus(`エラー: ${err.message || err}`, true);
      alert(err.message || String(err));
    } finally {
      this.isAnalyzing = false;
      if (btn) { btn.disabled = false; btn.textContent = '✨ 形式候補を取得'; }
    }
  }

  _applyParsedResponse(rawText, fallbackSeriesName, otrpDefault, bothEndsDefault, searchMeta = null) {
    const pakSize = this._getPakSize();
    const parsed = parseVehicleSeriesResponse(rawText, this._getScopedTemplates(pakSize), {
      otrpDefault, bothEndsDefault, pakSize, fallbackSeriesName
    });
    this.seriesState = parsed;
    const inp = document.getElementById('inp-vt-series-name');
    if (inp && parsed.seriesName) inp.value = parsed.seriesName;
    const outNameInp = document.getElementById('inp-vt-out-name');
    if (outNameInp) delete outNameInp.dataset.userEdited;
    if (parsed.pakSize === 'pak128') applyDefaultPakSizeToApp(this.ctrl.app, 'pak128');

    this.applyCandidatesToSlots({ switchToSeriesMode: true });
    this._setStatus(formatSeriesAnalysisStatus(parsed, searchMeta));
  }

  bindEvents() {
    document.getElementById('inp-vt-series-name')?.addEventListener('input', (e) => {
      delete e.target.dataset.autoSeriesSynced;
      this.seriesState.seriesName = e.target.value.trim();
      syncVehicleSeriesName(this.ctrl.app, this.seriesState.seriesName);
    });
    ['chk-vt-series-otrp', 'chk-vt-series-both-ends'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', (e) => {
        this.seriesState.otrpDefault = document.getElementById('chk-vt-series-otrp')?.checked !== false;
        this.seriesState.bothEndsDefault = Boolean(document.getElementById('chk-vt-series-both-ends')?.checked);
        if (id === 'chk-vt-series-otrp') {
          // 先頭車(head/middle_cab/loco)のみ一括切替し、非先頭中間車にはチェックを付けない
          (this.seriesState.forms || []).forEach((f) => {
            f.otrpReverse = isCabForm(f) ? this.seriesState.otrpDefault : false;
          });
          this.applyCandidatesToSlots({ switchToSeriesMode: false });
        } else {
          this._commitStateToApp();
        }
      });
    });

    ['inp-vt-ai-apikey', 'chk-vt-ai-save-key', 'sel-vt-ai-model'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', () => this._persistApiConfig());
    });

    document.getElementById('btn-vt-series-analyze')?.addEventListener('click', () => this.analyzeSeriesWithAi());
    document.getElementById('btn-vt-series-add-row')?.addEventListener('click', () => this.addBlankRow());

    document.getElementById('btn-vt-series-copy-prompt')?.addEventListener('click', async () => {
      const seriesName = (document.getElementById('inp-vt-series-name')?.value || '').trim();
      if (!seriesName) return alert('先に鉄道車両の形式を入力してください。');
      const pakSize = this._getPakSize();
      const prompt = buildVehicleSeriesPrompt({
        seriesName, otrpDefault: document.getElementById('chk-vt-series-otrp')?.checked !== false,
        bothEndsDefault: Boolean(document.getElementById('chk-vt-series-both-ends')?.checked),
        pakSize, catalogTemplates: this._getScopedTemplates(pakSize)
      });
      await navigator.clipboard.writeText(prompt);
      this._setStatus(`形式候補取得用プロンプト (${pakSize}) をコピーしました`);
    });

    const jsonWrap = document.getElementById('vt-series-json-wrap');
    const jsonInp = document.getElementById('inp-vt-series-json');
    document.getElementById('btn-vt-series-toggle-json')?.addEventListener('click', () => {
      if (!jsonWrap) return;
      const opening = jsonWrap.style.display === 'none';
      jsonWrap.style.display = opening ? '' : 'none';
      if (opening && jsonInp && !jsonInp.value.trim()) {
        pasteClipboardIntoTextarea(jsonInp, (msg) => this._setStatus(msg));
      }
    });
    document.getElementById('btn-vt-series-paste-clip')?.addEventListener('click', () => {
      pasteClipboardIntoTextarea(jsonInp, (msg) => this._setStatus(msg));
    });
    document.getElementById('btn-vt-series-cancel-json')?.addEventListener('click', () => {
      if (jsonWrap) jsonWrap.style.display = 'none';
    });
    document.getElementById('btn-vt-series-apply-json')?.addEventListener('click', () => {
      const raw = jsonInp?.value || '';
      if (!raw.trim()) return alert('JSONを貼り付けてください。');
      try {
        const seriesName = (document.getElementById('inp-vt-series-name')?.value || '').trim();
        const otrpDefault = document.getElementById('chk-vt-series-otrp')?.checked !== false;
        const bothEndsDefault = Boolean(document.getElementById('chk-vt-series-both-ends')?.checked);
        this._applyParsedResponse(raw, seriesName, otrpDefault, bothEndsDefault);
        if (jsonWrap) jsonWrap.style.display = 'none';
      } catch (err) {
        this._setStatus(`JSON解析エラー: ${err.message || err}`, true);
        alert(err.message || String(err));
      }
    });
  }
}
