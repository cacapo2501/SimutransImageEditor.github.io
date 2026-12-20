import { DEFAULT_GEMINI_MODEL, GEMINI_MODELS, loadGeminiConfig, saveGeminiConfig, buildDatAiPrompt, parseAiDatResponse, fetchAvailableGeminiModels, requestDatFromGemini, pasteClipboardIntoTextarea } from './dat-ai-service.js';
import { loadDatAiDraft, saveDatAiDraft, loadDatAiHistory, saveDatAiHistoryEntry, deleteDatAiHistoryEntry, collectDatAiFormValues, applyDatAiFormValues, resetDatAiFormUI } from './dat-ai-storage.js';
import { guessInitialTileSize } from './dat-picker-viewport.js';
import { buildSeriesContextPromptSection } from './vehicle-series-dat-bridge.js';
import { syncVehicleSeriesName } from './vehicle-series-state.js';

export class DatAiController {
  constructor(datGenerator) {
    this.gen = datGenerator;
    this.cfg = loadGeminiConfig();
    this.isGenerating = false;
  }

  syncInitialUI() {
    const inpKey = document.getElementById('inp-dat-ai-apikey');
    const chkSave = document.getElementById('chk-dat-ai-save-key');
    const selModel = document.getElementById('sel-dat-ai-model');
    const customWrap = document.getElementById('dat-ai-custom-model-wrap');
    const inpCustom = document.getElementById('inp-dat-ai-custom-model');

    if (inpKey) inpKey.value = this.cfg.apiKey || '';
    if (chkSave) chkSave.checked = Boolean(this.cfg.saveKey);

    const isKnownModel = GEMINI_MODELS.some(m => m.value === this.cfg.model);
    if (selModel) selModel.value = isKnownModel ? this.cfg.model : '__custom__';
    if (customWrap) customWrap.style.display = isKnownModel ? 'none' : '';
    if (inpCustom && !isKnownModel) inpCustom.value = this.cfg.model;

    const vsName = this.gen.app?.vehicleSeriesState?.seriesName;
    if (!this.gen._skipDraftRestoreOnce) {
      this.restoreDraftFromStorage();
    } else {
      this.resetAiForm();
    }
    const inpPrompt = document.getElementById('inp-dat-ai-prompt');
    if (inpPrompt && vsName && !inpPrompt.value.trim()) {
      inpPrompt.value = vsName;
      inpPrompt.dataset.autoSeriesSynced = '1';
    }
    this.refreshHistorySelect();
    this.updateObjTypeVisibility(this.gen.currentObjType);
    this.syncBalanceSliderLabels();
  }

  // プロジェクト初期化時にAI指示フォームを初期状態へ戻す（APIキーは維持）
  resetAiForm() { resetDatAiFormUI(this); }

  // 保存済みドラフト（AIへの指示・設定）をフォームに復元する
  restoreDraftFromStorage(override = null) {
    const d = override || loadDatAiDraft();
    if (!d) return;
    applyDatAiFormValues(d);
    this.syncBalanceSliderLabels();
  }

  _persistPromptDraft() {
    saveDatAiDraft(this._collectPromptFormValues());
  }

  refreshHistorySelect(selectedId = '') {
    const sel = document.getElementById('sel-dat-ai-history');
    if (!sel) return;
    const list = loadDatAiHistory();
    sel.innerHTML = `<option value="">-- 保存済み指示 (${list.length}件) --</option>` + list.map((item) => {
      const short = item.userPrompt.replace(/\s+/g, ' ').slice(0, 26) + (item.userPrompt.length > 26 ? '…' : '');
      return `<option value="${item.id}">${short} [${item.pakset}]</option>`;
    }).join('');
    if (selectedId && list.some(i => i.id === selectedId)) sel.value = selectedId;
  }

  // コスト・バランス調整スライダーの表示ラベルを更新する
  syncBalanceSliderLabels() {
    const syncOne = (rngId, lblId, lowText, highText) => {
      const rng = document.getElementById(rngId);
      const lbl = document.getElementById(lblId);
      if (!rng || !lbl) return;
      const pct = parseInt(rng.value, 10) || 100;
      const mult = (pct / 100).toFixed(2);
      const tag = pct === 100 ? '標準' : (pct < 100 ? lowText : highText);
      lbl.textContent = `${pct}% (${mult}倍 / ${tag})`;
    };
    syncOne('rng-dat-ai-build-cost', 'lbl-dat-ai-build-cost', '低コスト', '高コスト');
    syncOne('rng-dat-ai-maint-cost', 'lbl-dat-ai-maint-cost', '省エネ', '高維持費');
    syncOne('rng-dat-ai-payload-eff', 'lbl-dat-ai-payload-eff', '快適少', '高収容');
  }

  updateObjTypeVisibility(objType) {
    const isVeh = objType === 'vehicle';
    const wrap1 = document.getElementById('dat-ai-vehicle-mode-wrap');
    const wrap2 = document.getElementById('dat-ai-vehicle-extra-wrap');
    if (wrap1) wrap1.style.display = isVeh ? '' : 'none';
    if (wrap2) wrap2.style.display = isVeh ? '' : 'none';
  }

  _persistSettings() {
    const inpKey = document.getElementById('inp-dat-ai-apikey');
    const chkSave = document.getElementById('chk-dat-ai-save-key');
    const selModel = document.getElementById('sel-dat-ai-model');
    const inpCustom = document.getElementById('inp-dat-ai-custom-model');

    const apiKey = inpKey ? inpKey.value.trim() : '';
    const saveKey = chkSave ? chkSave.checked : false;
    let model = selModel ? selModel.value : DEFAULT_GEMINI_MODEL;
    if (model === '__custom__') model = (inpCustom ? inpCustom.value.trim() : '') || DEFAULT_GEMINI_MODEL;

    this.cfg = { apiKey, model, saveKey };
    saveGeminiConfig(this.cfg);
  }

  // 現在開いている出力画像のサイズ・タイル寸法・有効行数/列数を算出する
  _buildCurrentImageContext(objType) {
    const app = this.gen.app;
    if (!app || !app.baseImage || !app.baseW || !app.baseH) {
      return { hasImage: false, imgW: 0, imgH: 0, tileW: 64, tileH: 64, gridRows: 0, gridCols: 0, useCut: false };
    }
    const isBld = objType === 'building' || objType === 'factory';
    const tc = app.tileCutter;
    const useCut = Boolean(isBld && tc?.shouldCutOnExport?.());
    let imgW = app.baseW, imgH = app.baseH, tileW = 64, tileH = 64;
    if (useCut && tc) {
      tileW = tc.tileSize || 64;
      tileH = tileW;
      imgW = Math.max(1, (tc.dimsViews || 1) * (tc.dimsW || 1) * (tc.dimsH || 1)) * tileW;
      imgH = Math.max(1, tc.getTotalOutputRows ? tc.getTotalOutputRows() : ((tc.seasons || 1) * (tc.frames || 1) * (tc.heightTiles || 1))) * tileH;
    } else {
      [tileW, tileH] = guessInitialTileSize(imgW, imgH, objType, tc);
    }
    return {
      hasImage: true, imgW, imgH, tileW, tileH,
      gridRows: Math.max(1, Math.floor(imgH / tileH)),
      gridCols: Math.max(1, Math.floor(imgW / tileW)),
      useCut
    };
  }

  _collectPromptFormValues() {
    return collectDatAiFormValues();
  }

  _collectPromptOptions() {
    this.gen.syncImagePrefixWithApp?.();
    const objType = this.gen.currentObjType;
    const seriesContextSection = objType === 'vehicle' ? buildSeriesContextPromptSection(this.gen.app?.vehicleSeriesState) : '';
    const promptCommon = { ...this.gen.common };
    if (!seriesContextSection && promptCommon.imageFormat === 'vehicle_otrp_reverse') promptCommon.imageFormat = 'auto';
    return {
      objType,
      ...this._collectPromptFormValues(),
      liveryName: this.gen.liveryMgr ? this.gen.liveryMgr.getActiveLiveryName({ forPrompt: true }) : '',
      imgPrefix: this.gen.common.imgPrefix,
      copyright: this.gen.common.copyright,
      imageContext: this._buildCurrentImageContext(objType),
      currentCommon: promptCommon,
      currentValues: { ...this.gen._getObjState(objType) },
      seriesContextSection
    };
  }

  _recordCurrentToHistory({ showStatus = false } = {}) {
    const form = this._collectPromptFormValues();
    if (!form.userPrompt) return;
    saveDatAiDraft(form);
    const list = saveDatAiHistoryEntry({ objType: this.gen.currentObjType, ...form });
    this.refreshHistorySelect(list[0]?.id || '');
    if (showStatus) this._setStatus('AI指示・設定を履歴に保存しました');
  }

  _setStatus(text, isError = false) {
    const el = document.getElementById('lbl-dat-ai-status');
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? '#ff8888' : '#9cdcfe';
  }

  bindEvents() {
    const onConfigChange = () => this._persistSettings();
    document.getElementById('inp-dat-ai-apikey')?.addEventListener('input', onConfigChange);
    document.getElementById('chk-dat-ai-save-key')?.addEventListener('change', onConfigChange);
    document.getElementById('inp-dat-ai-custom-model')?.addEventListener('input', onConfigChange);

    document.getElementById('sel-dat-ai-model')?.addEventListener('change', (e) => {
      const customWrap = document.getElementById('dat-ai-custom-model-wrap');
      if (customWrap) customWrap.style.display = e.target.value === '__custom__' ? '' : 'none';
      this._persistSettings();
    });

    // AI指示・各種パラメータ入力を自動保存
    const draftIds = [
      ['inp-dat-ai-prompt', 'input'], ['sel-dat-ai-pakset', 'change'],
      ['sel-dat-ai-vehicle-mode', 'change'], ['inp-dat-ai-accel', 'input'],
      ['inp-dat-ai-car-count', 'input'], ['chk-dat-ai-seq-rows', 'change'],
      ['sel-dat-ai-service-type', 'change'], ['chk-dat-ai-datmaker-cost', 'change'],
      ['rng-dat-ai-build-cost', 'input'], ['rng-dat-ai-maint-cost', 'input'],
      ['rng-dat-ai-payload-eff', 'input']
    ];
    draftIds.forEach(([id, ev]) => {
      document.getElementById(id)?.addEventListener(ev, () => this._persistPromptDraft());
    });

    document.getElementById('sel-dat-ai-history')?.addEventListener('change', (e) => {
      const item = loadDatAiHistory().find(x => x.id === e.target.value);
      if (!item) return;
      this.restoreDraftFromStorage(item);
      this._persistPromptDraft();
      this._setStatus('保存済みの指示を呼び出しました');
    });
    document.getElementById('btn-dat-ai-save-history')?.addEventListener('click', () => {
      if (!this._collectPromptFormValues().userPrompt) {
        alert('保存する指示内容を先に入力してください。');
        document.getElementById('inp-dat-ai-prompt')?.focus();
        return;
      }
      this._recordCurrentToHistory({ showStatus: true });
    });
    document.getElementById('btn-dat-ai-del-history')?.addEventListener('click', () => {
      const sel = document.getElementById('sel-dat-ai-history');
      if (!sel || !sel.value) return;
      deleteDatAiHistoryEntry(sel.value);
      this.refreshHistorySelect();
      this._setStatus('選択中の指示履歴を削除しました');
    });

    document.getElementById('btn-dat-ai-fetch-models')?.addEventListener('click', () => this.refreshAvailableModels());
    document.getElementById('btn-dat-ai-generate')?.addEventListener('click', () => this.executeGeminiGenerate());
    document.getElementById('btn-dat-ai-copy-prompt')?.addEventListener('click', () => this.copyPromptToClipboard());

    ['rng-dat-ai-build-cost', 'rng-dat-ai-maint-cost', 'rng-dat-ai-payload-eff'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', () => this.syncBalanceSliderLabels());
    });
    document.getElementById('btn-dat-ai-reset-balance')?.addEventListener('click', () => {
      ['rng-dat-ai-build-cost', 'rng-dat-ai-maint-cost', 'rng-dat-ai-payload-eff'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = '100';
      });
      this.syncBalanceSliderLabels();
      this._persistPromptDraft();
    });

    const jsonWrap = document.getElementById('dat-ai-manual-json-wrap');
    const jsonInp = document.getElementById('inp-dat-ai-manual-json');
    document.getElementById('btn-dat-ai-toggle-json')?.addEventListener('click', () => {
      if (!jsonWrap) return;
      const opening = jsonWrap.style.display === 'none';
      jsonWrap.style.display = opening ? '' : 'none';
      if (opening && jsonInp) {
        if (!jsonInp.value.trim()) pasteClipboardIntoTextarea(jsonInp, (msg) => this._setStatus(msg));
        else jsonInp.focus();
      }
    });
    document.getElementById('btn-dat-ai-paste-clip')?.addEventListener('click', () => {
      pasteClipboardIntoTextarea(jsonInp, (msg) => this._setStatus(msg));
    });
    document.getElementById('btn-dat-ai-cancel-json')?.addEventListener('click', () => {
      if (jsonWrap) jsonWrap.style.display = 'none';
    });
    document.getElementById('btn-dat-ai-apply-json')?.addEventListener('click', () => this.applyManualJson());
  }

  _buildParseOptions(opts) {
    const vcs = this.gen._vehicleCostSettings || {};
    return {
      fallbackValues: opts.currentValues,
      autoSeqRows: opts.autoSeqRows,
      gridRows: opts.imageContext?.gridRows || 0,
      gridCols: opts.imageContext?.gridCols || 0,
      vehicleSeriesState: this.gen.app?.vehicleSeriesState || null,
      vehicleMode: opts.vehicleMode,
      accelKmhS: opts.accelKmhS,
      userPrompt: opts.userPrompt,
      buildCostPct: opts.buildCostPct,
      maintCostPct: opts.maintCostPct,
      useDatMakerCost: opts.useDatMakerCost,
      transporttype: opts.serviceType && opts.serviceType !== 'auto'
        ? opts.serviceType
        : (vcs.transporttype && vcs.transporttype !== 'auto' ? vcs.transporttype : undefined),
      powerPerGenerator: vcs.powerPerGenerator,
      costFreightPct: vcs.costFreightPct,
      costConductorPct: vcs.costConductorPct,
      costDrivePct: vcs.costDrivePct,
      maintFreightPct: vcs.maintFreightPct,
      maintConductorPct: vcs.maintConductorPct,
      maintDrivePct: vcs.maintDrivePct
    };
  }

  _syncVehicleSeriesIfEmpty(opts) {
    if (this.gen.currentObjType === 'vehicle' && opts?.userPrompt && !this.gen.app?.vehicleSeriesState?.seriesName) {
      syncVehicleSeriesName(this.gen.app, opts.userPrompt);
    }
  }

  async executeGeminiGenerate() {
    if (this.isGenerating) return;
    this._persistSettings();

    const opts = this._collectPromptOptions();
    if (!opts.userPrompt) {
      alert('生成したい実車名・編成・建物などの内容を入力してください。');
      document.getElementById('inp-dat-ai-prompt')?.focus();
      return;
    }
    this._syncVehicleSeriesIfEmpty(opts);
    this._recordCurrentToHistory();

    if (!this.cfg.apiKey) {
      const keyDetails = document.getElementById('details-dat-ai-key');
      if (keyDetails) keyDetails.open = true;
      alert('Gemini API Key を入力してください。（APIキーがない場合は「📋 プロンプト」＋「📥 JSON貼付」も利用できます）');
      document.getElementById('inp-dat-ai-apikey')?.focus();
      return;
    }

    const btn = document.getElementById('btn-dat-ai-generate');
    this.isGenerating = true;
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 生成中...'; }
    this._setStatus(`AI生成中 (${this.cfg.model})...`);

    try {
      const prompt = buildDatAiPrompt(opts);
      const rawText = await requestDatFromGemini({ apiKey: this.cfg.apiKey, model: this.cfg.model, prompt });
      const parsed = parseAiDatResponse(rawText, this.gen.currentObjType, this.gen.common, this._buildParseOptions(opts));
      this.gen._vehicleCostAutoSync = opts.useDatMakerCost !== false;
      this.gen.applyAiResult(parsed);
      this._setStatus(`完了: ${parsed.summary} (${parsed.objects.length}件)`);
    } catch (err) {
      this._setStatus(`エラー: ${err.message || err}`, true);
      alert(err.message || String(err));
    } finally {
      this.isGenerating = false;
      if (btn) { btn.disabled = false; btn.textContent = '✨ AIで生成・反映'; }
    }
  }

  async refreshAvailableModels() {
    this._persistSettings();
    const apiKey = this.cfg.apiKey;
    if (!apiKey) {
      alert('モデル一覧を取得するには Gemini API Key を入力してください。');
      document.getElementById('inp-dat-ai-apikey')?.focus();
      return;
    }

    const btn = document.getElementById('btn-dat-ai-fetch-models');
    if (btn) btn.disabled = true;
    this._setStatus('利用可能なモデル一覧を取得中...');

    try {
      const models = await fetchAvailableGeminiModels(apiKey);
      const selModel = document.getElementById('sel-dat-ai-model');
      if (selModel && models.length > 0) {
        const prevVal = this.cfg.model;
        selModel.innerHTML = '';
        [...models, { value: '__custom__', label: 'カスタムモデル名を指定...' }].forEach(m => {
          selModel.appendChild(Object.assign(document.createElement('option'), { value: m.value, textContent: m.label }));
        });
        selModel.value = models.some(m => m.value === prevVal) ? prevVal : models[0].value;
        const customWrap = document.getElementById('dat-ai-custom-model-wrap');
        if (customWrap) customWrap.style.display = 'none';
        this._persistSettings();
      }
      this._setStatus(`モデル一覧を更新しました (${models.length}件)`);
    } catch (err) {
      this._setStatus(`モデル取得エラー: ${err.message || err}`, true);
      alert(err.message || String(err));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async copyPromptToClipboard() {
    const opts = this._collectPromptOptions();
    if (!opts.userPrompt) {
      alert('先に「生成したい実車・建物・設備名や特徴」欄に内容を入力してください。');
      return document.getElementById('inp-dat-ai-prompt')?.focus();
    }
    this._syncVehicleSeriesIfEmpty(opts);
    this._recordCurrentToHistory();
    try {
      await navigator.clipboard.writeText(buildDatAiPrompt(opts));
      this._setStatus('プロンプトをクリップボードにコピーしました（指示を保存しました）');
    } catch (err) {
      alert('クリップボードへのコピーに失敗しました: ' + (err.message || err));
    }
  }

  applyManualJson() {
    const raw = document.getElementById('inp-dat-ai-manual-json')?.value || '';
    if (!raw.trim()) return alert('JSONテキストを貼り付けてください。');
    try {
      const opts = this._collectPromptOptions();
      this._syncVehicleSeriesIfEmpty(opts);
      this._recordCurrentToHistory();
      const parsed = parseAiDatResponse(raw, this.gen.currentObjType, this.gen.common, this._buildParseOptions(opts));
      this.gen._vehicleCostAutoSync = opts.useDatMakerCost !== false;
      this.gen.applyAiResult(parsed);
      const jsonWrap = document.getElementById('dat-ai-manual-json-wrap');
      if (jsonWrap) jsonWrap.style.display = 'none';
      this._setStatus(`反映完了: ${parsed.summary} (${parsed.objects.length}件)`);
    } catch (err) {
      this._setStatus(`JSON解析エラー: ${err.message || err}`, true);
      alert(err.message || String(err));
    }
  }
}
