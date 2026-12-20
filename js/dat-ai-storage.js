// 生成AIへの指示プロンプト・設定ドラフト・履歴および makeobj メモの永続化モジュール

const DRAFT_STORAGE_KEY = 'simutrans_editor_dat_ai_draft_v1';
const HISTORY_STORAGE_KEY = 'simutrans_editor_dat_ai_history_v1';
const MAKEOBJ_HINT_STORAGE_KEY = 'simutrans_editor_mk_ai_hint_v1';
const MAX_HISTORY_ITEMS = 20;

export function loadDatAiDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return (p && typeof p === 'object') ? p : null;
  } catch (e) {
    return null;
  }
}

export function saveDatAiDraft(draft) {
  if (!draft || typeof draft !== 'object') return;
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({
      userPrompt: String(draft.userPrompt || ''),
      pakset: String(draft.pakset || 'pak64'),
      vehicleMode: String(draft.vehicleMode || 'consist'),
      accelKmhS: draft.accelKmhS !== undefined ? String(draft.accelKmhS) : '',
      accelProfile: String(draft.accelProfile || 'auto'),
      carCount: String(draft.carCount || ''),
      autoSeqRows: draft.autoSeqRows !== undefined ? Boolean(draft.autoSeqRows) : true,
      serviceType: String(draft.serviceType || 'auto'),
      useDatMakerCost: draft.useDatMakerCost !== undefined ? Boolean(draft.useDatMakerCost) : true,
      buildCostPct: Number(draft.buildCostPct) || 100,
      maintCostPct: Number(draft.maintCostPct) || 100,
      payloadPct: Number(draft.payloadPct) || 100
    }));
  } catch (e) {
    // localStorage 利用不可時は無視
  }
}

export function loadDatAiHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(x => x && typeof x.userPrompt === 'string' && x.userPrompt.trim()) : [];
  } catch (e) {
    return [];
  }
}

export function saveDatAiHistoryEntry(entry) {
  const promptText = String(entry?.userPrompt || '').trim();
  if (!promptText) return loadDatAiHistory();

  const item = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    savedAt: Date.now(),
    objType: String(entry.objType || 'vehicle'),
    userPrompt: promptText,
    pakset: String(entry.pakset || 'pak64'),
    vehicleMode: String(entry.vehicleMode || 'consist'),
    accelKmhS: entry.accelKmhS !== undefined ? String(entry.accelKmhS) : '',
    accelProfile: String(entry.accelProfile || 'auto'),
    carCount: String(entry.carCount || ''),
    autoSeqRows: entry.autoSeqRows !== undefined ? Boolean(entry.autoSeqRows) : true,
    serviceType: String(entry.serviceType || 'auto'),
    useDatMakerCost: entry.useDatMakerCost !== undefined ? Boolean(entry.useDatMakerCost) : true,
    buildCostPct: Number(entry.buildCostPct) || 100,
    maintCostPct: Number(entry.maintCostPct) || 100,
    payloadPct: Number(entry.payloadPct) || 100
  };

  try {
    const prev = loadDatAiHistory();
    // 同一条件・同一指示文の重複を取り除いて先頭に追加
    const filtered = prev.filter(p => !(
      p.userPrompt === item.userPrompt &&
      p.objType === item.objType &&
      p.pakset === item.pakset &&
      p.vehicleMode === item.vehicleMode &&
      p.carCount === item.carCount
    ));
    const next = [item, ...filtered].slice(0, MAX_HISTORY_ITEMS);
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch (e) {
    return loadDatAiHistory();
  }
}

export function deleteDatAiHistoryEntry(id) {
  try {
    const prev = loadDatAiHistory();
    const next = prev.filter(item => item.id !== id);
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch (e) {
    return [];
  }
}

export function loadMakeobjAiHint() {
  try {
    return String(localStorage.getItem(MAKEOBJ_HINT_STORAGE_KEY) || '');
  } catch (e) {
    return '';
  }
}

export function saveMakeobjAiHint(text) {
  try {
    localStorage.setItem(MAKEOBJ_HINT_STORAGE_KEY, String(text || ''));
  } catch (e) {
    // 無視
  }
}

// AI設定フォームの現在の入力値を収集する
export function collectDatAiFormValues() {
  return {
    userPrompt: (document.getElementById('inp-dat-ai-prompt')?.value || '').trim(),
    pakset: document.getElementById('sel-dat-ai-pakset')?.value || 'pak64',
    vehicleMode: document.getElementById('sel-dat-ai-vehicle-mode')?.value || 'consist',
    accelKmhS: (document.getElementById('inp-dat-ai-accel')?.value || '').trim(),
    carCount: (document.getElementById('inp-dat-ai-car-count')?.value || '').trim(),
    autoSeqRows: Boolean(document.getElementById('chk-dat-ai-seq-rows')?.checked),
    serviceType: document.getElementById('sel-dat-ai-service-type')?.value || 'auto',
    useDatMakerCost: document.getElementById('chk-dat-ai-datmaker-cost')?.checked !== false,
    buildCostPct: parseInt(document.getElementById('rng-dat-ai-build-cost')?.value, 10) || 100,
    maintCostPct: parseInt(document.getElementById('rng-dat-ai-maint-cost')?.value, 10) || 100,
    payloadPct: parseInt(document.getElementById('rng-dat-ai-payload-eff')?.value, 10) || 100
  };
}

// 保存済みドラフト・履歴エントリをAI設定フォームへ復元する
export function applyDatAiFormValues(d) {
  if (!d) return;
  const setV = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = String(v); };
  setV('inp-dat-ai-prompt', d.userPrompt);
  setV('sel-dat-ai-pakset', d.pakset);
  setV('sel-dat-ai-vehicle-mode', d.vehicleMode);
  const restoredAccel = d.accelKmhS !== undefined ? d.accelKmhS : (d.accelProfile === 'high' ? '4.5' : (d.accelProfile === 'low' ? '0' : ''));
  setV('inp-dat-ai-accel', restoredAccel);
  setV('inp-dat-ai-car-count', d.carCount);
  setV('sel-dat-ai-service-type', d.serviceType || 'auto');
  setV('rng-dat-ai-build-cost', d.buildCostPct ?? 100);
  setV('rng-dat-ai-maint-cost', d.maintCostPct ?? 100);
  setV('rng-dat-ai-payload-eff', d.payloadPct ?? 100);
  const chkSeq = document.getElementById('chk-dat-ai-seq-rows');
  if (chkSeq && d.autoSeqRows !== undefined) chkSeq.checked = Boolean(d.autoSeqRows);
  const chkDm = document.getElementById('chk-dat-ai-datmaker-cost');
  if (chkDm) chkDm.checked = d.useDatMakerCost !== undefined ? Boolean(d.useDatMakerCost) : true;
}

// プロジェクト初期化時にAI指示フォームを初期状態へ戻す（APIキーは維持）
export function resetDatAiFormUI(aiCtrl) {
  applyDatAiFormValues({
    userPrompt: '', pakset: 'pak64', vehicleMode: 'consist', accelKmhS: '', carCount: '',
    autoSeqRows: true, serviceType: 'auto', useDatMakerCost: true,
    buildCostPct: 100, maintCostPct: 100, payloadPct: 100
  });
  const inpPrompt = document.getElementById('inp-dat-ai-prompt');
  if (inpPrompt) delete inpPrompt.dataset.autoSeriesSynced;
  const selHist = document.getElementById('sel-dat-ai-history');
  if (selHist) selHist.value = '';
  aiCtrl?._setStatus?.('');
  aiCtrl?.syncBalanceSliderLabels?.();
}
