// 鉄道車両の形式候補状態を dat 生成器・dat AIプロンプト・ja.tab へ引き継ぐブリッジモジュール
import { buildDatItemsFromSeriesState, HEAD_PLACEMENT_LABELS, reindexEnabledForms } from './vehicle-series-state.js';
import { loadDatAiDraft, saveDatAiDraft } from './dat-ai-storage.js';
import { applyDefaultVehicleReverse } from './dat-project-state.js';
import { applyDefaultPakSizeToApp } from './makeobj-pak-size.js';

// 前段で入力された形式名・候補行を dat 生成器へ初期反映する
export function applyVehicleSeriesToDatGenerator(gen, seriesState) {
  if (!gen || !seriesState) return;
  const seriesName = String(seriesState.seriesName || '').trim();
  const enabledForms = (seriesState.forms || []).filter(f => f.enabled !== false);

  if (!seriesName && enabledForms.length === 0) return;

  gen.currentObjType = 'vehicle';
  gen.hasOpenedOnce = true;
  if (seriesState.pakSize === 'pak128' || /^pak128/i.test(String(seriesState.pakset || ''))) {
    applyDefaultPakSizeToApp(gen.app, 'pak128');
  }

  // dat AI の入力欄・ドラフトに形式名を引き継ぐ
  if (seriesName) {
    const inpPrompt = document.getElementById('inp-dat-ai-prompt');
    if (inpPrompt) {
      inpPrompt.value = seriesName;
      inpPrompt.dataset.autoSeriesSynced = '1';
    }
    const prevDraft = loadDatAiDraft() || {};
    saveDatAiDraft({
      ...prevDraft,
      userPrompt: seriesName,
      autoSeqRows: true
    });
  }

  const imgPrefix = gen._deriveImagePrefixFromApp?.() || gen.common?.imgPrefix || 'base_combined';
  gen._lastAutoPrefix = imgPrefix;

  if (enabledForms.length > 0) {
    const rawItems = buildDatItemsFromSeriesState(seriesState, {
      imgPrefix,
      copyright: gen.common?.copyright || ''
    });
    const items = rawItems.map((it, idx) => applyDefaultVehicleReverse(it, idx, rawItems.length));

    if (items.length > 1) {
      gen.collectionMgr.setItems(items);
    } else if (items.length === 1) {
      gen.collectionMgr.items = [];
      gen.collectionMgr.activeIndex = -1;
      gen.collectionMgr.refreshUI();
      gen.common = { ...items[0].common };
      gen.stateByObj.vehicle = { ...items[0].values };
      gen._applyControllerStateToForm();
    }

    const inpFilename = document.getElementById('inp-dat-filename');
    const stem = seriesState.seriesIdAscii || items[0]?.common?.name || 'vehicle';
    if (inpFilename && !inpFilename.dataset.userEdited) {
      inpFilename.value = `${stem}.dat`;
      gen.makeobjBridge?.syncPakFilename?.(inpFilename.value);
    }
  } else {
    gen.common.imgPrefix = imgPrefix;
    if (seriesState.seriesIdAscii) gen.common.name = seriesState.seriesIdAscii;
    if (seriesName) gen.common.jaName = seriesName;
    gen._applyControllerStateToForm();
  }

  gen.regenerateOutput();
  gen._updateSidebarStatus();
}

// dat 生成AI向けプロンプトへ「前段で作成したテンプレート行数・形式構成」を注入する
export function buildSeriesContextPromptSection(seriesState) {
  if (!seriesState) return '';
  const forms = (seriesState.forms || []).filter(f => f.enabled !== false);
  if (!seriesState.seriesName && forms.length === 0) return '';

  const lines = [
    '【前段の車両テンプレート・形式入力からの引継情報（厳守）】',
    seriesState.seriesName ? `- 対象鉄道車両の形式: ${seriesState.seriesName}` : '',
    seriesState.pakSize ? `- 対象 pak 規格: ${seriesState.pakSize}` : '',
    seriesState.generationMode === 'full_consist' ? '- テンプレート生成方式: フル編成モード (1両=1行の順序で出力済)' : '',
    seriesState.seriesIdAscii ? `- 推奨オブジェクト識別プレフィックス: ${seriesState.seriesIdAscii}` : '',
    seriesState.liverySummary ? `- 塗装・外観特徴: ${seriesState.liverySummary}` : ''
  ].filter(Boolean);

  if (forms.length > 0) {
    const totalRows = forms.reduce((acc, f) => acc + (f.otrpReverse ? 2 : 1), 0);
    lines.push(`- 作成済みテンプレート画像の行数: 全 ${totalRows} 行 (startRow: 0〜${totalRows - 1})`);
    forms.forEach((f, idx) => {
      const r = Number.isFinite(f.rowIndex) ? f.rowIndex : idx;
      const pLabel = HEAD_PLACEMENT_LABELS[f.headPlacement] || f.headPlacement;
      const dirText = f.couplingDirection === 'reverse' ? '逆方向連結' : '正方向連結';
      const otrpText = f.otrpReverse ? `OTRP反転対応(順=${r}行目, 逆=${r + 1}行目)` : '通常(1行)';
      lines.push(
        `  - startRow="${r}": ${f.formName} (推奨name末尾="${f.enId}", jaName="${f.jaName}", 区分=${pLabel}, 向き=${dirText}, ${otrpText}${f.notes ? `, 備考:${f.notes}` : ''})`
      );
    });
    lines.push(
      '- 【画像行・OTRP反転・中間先頭車引継ルール（最優先）】:',
      '  1. 各車両の common.startRow は必ず上記テンプレート行 (0〜' + (totalRows - 1) + ') に対応させてください。',
      '  2. OTRP反転有効の車両は common.imageFormat="vehicle_otrp_reverse"、values.reverseRowMode="custom_row"、values.reverseRow=逆方向行番号、values.reverseFlipDir=false を設定してください（中間車やOTRP無効車両は imageFormat="auto"、reverseRowMode="same_row"）。',
      '  3. 区分が「先頭(前後1形式両対応)」(headPlacement="both") は前向き(_F: startRow=r, reverseRow=r+1) と後向き(_R: startRow=r+1, reverseRow=r) の両方を出力してください。',
      '  4. 中間先頭車(前向き・分割先頭)は運転台が前側にあるため constraintsPrev に必ず "none" と併合相手(後向き側)の両方を含めてそこで切って先頭にでき、constraintsNext に自ユニット内車両を設定してください。中間先頭車(後向き・分割後尾)は運転台が後側にあるため constraintsNext に必ず "none" と併合相手(前向き側)の両方を含めてそこで切って後尾にでき、constraintsPrev に自ユニット内車両を設定してください（前後両対応は _F と _R を出力）。'
    );
  }

  return lines.join('\n');
}

function hasNoneConstraint(raw) {
  return String(raw || '').split(/\r?\n/).some(s => s.trim().toLowerCase() === 'none');
}

// DAT生成AIの解析結果に、前段の車両テンプレート形式ごとの開始行・OTRP反転画像行を正確に再割り当てする
export function applySeriesOtrpToDatItems(items, seriesState, fallbackCommon = {}) {
  if (!Array.isArray(items) || items.length === 0 || !seriesState) return items;
  const enabledForms = reindexEnabledForms(seriesState.forms || []).filter(f => f.enabled !== false);
  if (enabledForms.length === 0) return items;

  const explicitFmt = String(fallbackCommon?.imageFormat || '');
  if (explicitFmt === 'vehicle_empty_8' || explicitFmt === 'vehicle_empty_4' || explicitFmt === 'vehicle_image_8') {
    return items;
  }

  const seriesSpecs = buildDatItemsFromSeriesState(seriesState);
  if (seriesSpecs.length === 0) return items;

  const usedSpecIdx = new Set();

  items.forEach((it, idx) => {
    if (!it || it.objType !== 'vehicle') return;
    const itemName = String(it.common?.name || '').toLowerCase();
    const itemJa = String(it.common?.jaName || '').toLowerCase();
    const itemRow = String(it.common?.startRow ?? '').trim();
    const itemPrevNone = hasNoneConstraint(it.values?.constraintsPrev);
    const itemNextNone = hasNoneConstraint(it.values?.constraintsNext);
    const itemIsMotor = (parseInt(it.values?.power, 10) || 0) > 0;

    let bestIdx = 0;
    let bestScore = -Infinity;

    seriesSpecs.forEach((sp, sIdx) => {
      let score = 0;
      const spName = String(sp.common?.name || '').toLowerCase();
      const spEnId = String(sp.common?.name || '').split('_').pop().toLowerCase();
      const spPrevNone = hasNoneConstraint(sp.values?.constraintsPrev);
      const spNextNone = hasNoneConstraint(sp.values?.constraintsNext);
      const spIsMotor = (parseInt(sp.values?.power, 10) || 0) > 0;

      if (itemName && spName && (itemName === spName || itemName.endsWith(spName))) score += 100;
      else if (itemName && spEnId && itemName.includes(spEnId)) score += 45;
      if (itemJa && sp.common?.jaName && itemJa === sp.common.jaName.toLowerCase()) score += 35;

      if (itemRow !== '' && itemRow === String(sp.common?.startRow)) score += 30;
      score += (itemPrevNone === spPrevNone) ? 25 : -40;
      score += (itemNextNone === spNextNone) ? 25 : -40;
      if (itemIsMotor === spIsMotor) score += 10;
      if (!usedSpecIdx.has(sIdx)) score += 20;
      if (sIdx === idx) score += 2;

      if (score > bestScore) {
        bestScore = score;
        bestIdx = sIdx;
      }
    });

    usedSpecIdx.add(bestIdx);
    const spec = seriesSpecs[bestIdx];
    it.common.startRow = String(spec.common.startRow);
    it.common.flipDirections = Boolean(spec.common.flipDirections);

    if (spec.common.imageFormat === 'vehicle_otrp_reverse') {
      it.common.imageFormat = 'vehicle_otrp_reverse';
      it.values.reverseRowMode = spec.values.reverseRowMode || 'custom_row';
      it.values.reverseRow = String(spec.values.reverseRow ?? spec.common.startRow);
      it.values.reverseFlipDir = Boolean(spec.values.reverseFlipDir);
      it.values.hasFreightImage = false;
    } else {
      if (it.common.imageFormat === 'vehicle_otrp_reverse' || it.common.imageFormat === 'vehicle_otrp_reverse_only') {
        it.common.imageFormat = it.values.hasFreightImage ? 'vehicle_freight' : 'auto';
      }
      it.values.reverseRowMode = 'same_row';
      it.values.reverseRow = String(spec.common.startRow);
      it.values.reverseFlipDir = false;
    }
    it.values._seriesOtrpLocked = true;
  });

  return items;
}
