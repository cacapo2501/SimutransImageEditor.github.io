// dat生成設定・編成データ・出力内容のプロジェクト保存・復元モジュール

export function cloneObjDefaults(templates, objType) {
  const tpl = templates[objType];
  if (!tpl) return {};
  const copy = { ...tpl.defaults };
  if (Array.isArray(copy.climates)) copy.climates = [...copy.climates];
  if (Array.isArray(copy.fieldRefs)) copy.fieldRefs = copy.fieldRefs.map(f => ({ ...f }));
  return copy;
}

export function cloneCommon(c) {
  const copy = { ...(c || {}) };
  if (copy.customImageCoords) {
    copy.customImageCoords = JSON.parse(JSON.stringify(copy.customImageCoords));
  }
  return copy;
}

export function cloneDatEntry(entry) {
  const values = { ...(entry.values || {}) };
  if (Array.isArray(values.climates)) values.climates = [...values.climates];
  if (Array.isArray(values.fieldRefs)) values.fieldRefs = values.fieldRefs.map(f => ({ ...f }));
  if (values.seasonMasks && typeof values.seasonMasks === 'object') values.seasonMasks = { ...values.seasonMasks };
  return {
    objType: entry.objType,
    common: cloneCommon(entry.common),
    values
  };
}

export function createDefaultDatCommon() {
  return {
    name: 'new_building',
    jaName: '',
    copyright: '',
    includeImages: true,
    imageFormat: 'auto',
    customImgFormat: 'EmptyImage[{dir}][0]={prefix}.{row}.{col}{offset}',
    flipDirections: false,
    imgPrefix: 'base_combined',
    startRow: '0',
    startCol: '0',
    imgOffset: '',
    customImageCoords: null,
    extraLines: ''
  };
}

export function serializeDatProjectState(gen) {
  gen.collectionMgr.saveActiveFromController();
  const txtEl = document.getElementById('txt-dat-output');
  const fileEl = document.getElementById('inp-dat-filename');
  const pending = gen._pendingProjectUi || {};

  return {
    currentObjType: gen.currentObjType,
    autoSync: gen.autoSync,
    hasOpenedOnce: gen.hasOpenedOnce,
    common: cloneCommon(gen.common),
    stateByObj: JSON.parse(JSON.stringify(gen.stateByObj || {})),
    collection: {
      items: gen.collectionMgr.items.map(cloneDatEntry),
      activeIndex: gen.collectionMgr.activeIndex,
      exportAll: gen.collectionMgr.exportAll
    },
    livery: gen.liveryMgr.exportState(),
    outputText: txtEl ? txtEl.value : (pending.outputText ?? null),
    outputFilename: fileEl ? fileEl.value : (pending.outputFilename ?? null),
    outputFilenameEdited: fileEl ? Boolean(fileEl.dataset.userEdited) : Boolean(pending.outputFilenameEdited),
    aiOptions: {
      pakset: document.getElementById('sel-dat-ai-pakset')?.value ?? pending.aiOptions?.pakset ?? 'pak64',
      vehicleMode: document.getElementById('sel-dat-ai-vehicle-mode')?.value ?? pending.aiOptions?.vehicleMode ?? 'consist',
      carCount: document.getElementById('inp-dat-ai-car-count')?.value ?? pending.aiOptions?.carCount ?? '',
      userPrompt: document.getElementById('inp-dat-ai-prompt')?.value ?? pending.aiOptions?.userPrompt ?? '',
      autoSeqRows: document.getElementById('chk-dat-ai-seq-rows')?.checked ?? pending.aiOptions?.autoSeqRows ?? true,
      buildCostPct: document.getElementById('rng-dat-ai-build-cost')?.value ?? pending.aiOptions?.buildCostPct ?? '100',
      maintCostPct: document.getElementById('rng-dat-ai-maint-cost')?.value ?? pending.aiOptions?.maintCostPct ?? '100',
      payloadPct: document.getElementById('rng-dat-ai-payload-eff')?.value ?? pending.aiOptions?.payloadPct ?? '100'
    }
  };
}

export function applyPendingDatProjectUi(gen, { isReset = false } = {}) {
  const p = gen._pendingProjectUi;
  gen._applyControllerStateToForm();
  gen.collectionMgr.refreshUI();
  gen.liveryMgr.refreshUI();
  gen._updateSyncBadge();

  if (p) {
    const inpFile = document.getElementById('inp-dat-filename');
    if (inpFile && p.outputFilename) {
      inpFile.value = p.outputFilename;
      if (p.outputFilenameEdited) inpFile.dataset.userEdited = '1';
      else delete inpFile.dataset.userEdited;
    }
    if (p.aiOptions) {
      const setV = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = v; };
      setV('sel-dat-ai-pakset', p.aiOptions.pakset);
      setV('sel-dat-ai-vehicle-mode', p.aiOptions.vehicleMode);
      setV('inp-dat-ai-car-count', p.aiOptions.carCount);
      setV('inp-dat-ai-prompt', p.aiOptions.userPrompt);
      const legacyPct = { standard: '100', cheap: '65', budget: '35', expensive: '150', luxury: '250', high_eff: '65', ultra_eff: '35', heavy: '150', high_cap: '135', express: '75' };
      setV('rng-dat-ai-build-cost', p.aiOptions.buildCostPct ?? legacyPct[p.aiOptions.buildCostMode] ?? '100');
      setV('rng-dat-ai-maint-cost', p.aiOptions.maintCostPct ?? legacyPct[p.aiOptions.maintCostMode] ?? '100');
      setV('rng-dat-ai-payload-eff', p.aiOptions.payloadPct ?? legacyPct[p.aiOptions.payloadMode] ?? '100');
      gen.aiCtrl?.syncBalanceSliderLabels?.();
      const chk = document.getElementById('chk-dat-ai-seq-rows');
      if (chk && p.aiOptions.autoSeqRows !== undefined) chk.checked = Boolean(p.aiOptions.autoSeqRows);
      gen.aiCtrl?._persistPromptDraft?.();
    } else {
      gen.aiCtrl?.restoreDraftFromStorage?.();
    }
    const txtEl = document.getElementById('txt-dat-output');
    if (txtEl && p.outputText !== null && (!gen.autoSync || p.outputText)) {
      txtEl.value = p.outputText;
    } else if (gen.autoSync) {
      gen.regenerateOutput();
    }
    gen._pendingProjectUi = null;
  } else if (isReset) {
    // プロジェクト初期化時は過去ドラフトを復元せずフォームを初期化する
    gen.aiCtrl?.resetAiForm?.();
    const txtEl = document.getElementById('txt-dat-output');
    if (txtEl) txtEl.value = '';
    if (gen.autoSync) gen.regenerateOutput();
  } else {
    gen.aiCtrl?.restoreDraftFromStorage?.();
    gen.aiCtrl?.syncBalanceSliderLabels?.();
    if (gen.autoSync) gen.regenerateOutput();
  }
  gen._updateSidebarStatus();
}

export function restoreDatProjectState(gen, data) {
  if (!data) {
    gen.hasOpenedOnce = false;
    gen._skipDraftRestoreOnce = true;
    gen._vehicleCostAutoSync = true;
    gen.currentObjType = 'building';
    gen.autoSync = true;
    gen.stateByObj = {};
    gen.common = createDefaultDatCommon();
    gen.collectionMgr.items = [];
    gen.collectionMgr.activeIndex = -1;
    gen.liveryMgr.importState(null);
    gen._pendingProjectUi = null;
    if (gen.initialized) applyPendingDatProjectUi(gen, { isReset: true });
    return;
  }

  gen._skipDraftRestoreOnce = false;
  gen.currentObjType = data.currentObjType || 'building';
  gen._vehicleCostAutoSync = false;
  gen.autoSync = data.autoSync !== undefined ? Boolean(data.autoSync) : true;
  gen.hasOpenedOnce = data.hasOpenedOnce !== undefined ? Boolean(data.hasOpenedOnce) : true;
  gen.common = cloneCommon({ ...createDefaultDatCommon(), ...(data.common || {}) });
  gen.stateByObj = data.stateByObj ? JSON.parse(JSON.stringify(data.stateByObj)) : {};
  // 旧バージョンのハルシネーション値を安全な現行仕様へ正規化
  if (gen.stateByObj['way-object']?.own_waytype === 'overhead_lines') {
    gen.stateByObj['way-object'].own_waytype = 'electrified_track';
  }
  if (gen.stateByObj.roadsign && 'frontdiagonal' in gen.stateByObj.roadsign) {
    delete gen.stateByObj.roadsign.frontdiagonal;
  }

  const col = data.collection || {};
  gen.collectionMgr.items = Array.isArray(col.items) ? col.items.map(cloneDatEntry) : [];
  gen.collectionMgr.activeIndex = typeof col.activeIndex === 'number' ? col.activeIndex : -1;
  gen.collectionMgr.exportAll = col.exportAll !== undefined ? Boolean(col.exportAll) : true;

  gen.liveryMgr.importState(data.livery || null);
  gen._pendingProjectUi = {
    outputText: data.outputText ?? null,
    outputFilename: data.outputFilename ?? null,
    outputFilenameEdited: Boolean(data.outputFilenameEdited),
    aiOptions: data.aiOptions || null
  };

  if (gen.initialized) {
    applyPendingDatProjectUi(gen);
  }
}

const RAIL_WAYTYPES = new Set(['', 'track', 'tram_track', 'monorail_track', 'maglev_track', 'narrowgauge_track']);

// 車両の先頭車・後尾車判定を行い、デフォルトの OTRP Reverse 有効化と排他整合を適用する
export function applyDefaultVehicleReverse(entry, idx, total) {
  if (!entry || entry.objType !== 'vehicle') return entry;
  const values = entry.values || {};
  const common = entry.common || {};
  if (values._seriesOtrpLocked) {
    return entry;
  }
  const hasNone = (raw) => String(raw || '').split(/\r?\n/).some(s => s.trim().toLowerCase() === 'none');
  const hasPrev = String(values.constraintsPrev || '').trim() !== '';
  const hasNext = String(values.constraintsNext || '').trim() !== '';
  const isRailWay = RAIL_WAYTYPES.has(String(values.waytype || '').trim());
  const pwrNum = parseInt(values.power, 10) || 0;
  const freightStr = String(values.freight || '').trim();
  const isPureFreightCar = pwrNum <= 0 && freightStr && !/^(None|Passagiere)$/i.test(freightStr);

  // Reverse対象は軌道系の先頭車・後尾車・単行車のみ（中間車・貨車・道路車両・船舶・航空機には勝手に付けない）
  const isEndCar = isRailWay && !isPureFreightCar && (
    (hasPrev || hasNext)
      ? (hasNone(values.constraintsPrev) || hasNone(values.constraintsNext))
      : (total <= 1 || idx === 0 || idx === total - 1)
  );

  const fmt = common.imageFormat || 'auto';
  if (fmt === 'vehicle_otrp_reverse' || fmt === 'vehicle_otrp_reverse_only') {
    // Reverse対象外の車両に引き継がれていた場合は標準(auto / freight)へ戻す
    if (!isEndCar) {
      common.imageFormat = values.hasFreightImage ? 'vehicle_freight' : 'auto';
    } else {
      // OTRP Reverse と標準 FreightImage の同時設定は不可
      values.hasFreightImage = false;
      values.reverseRowMode = values.reverseRowMode || 'same_row';
    }
  } else if (fmt === 'auto') {
    if (values.hasFreightImage) {
      common.imageFormat = 'vehicle_freight';
    } else if (isEndCar) {
      common.imageFormat = 'vehicle_otrp_reverse';
      values.reverseRowMode = values.reverseRowMode || 'same_row';
      values.hasFreightImage = false;
    }
  }
  return entry;
}
