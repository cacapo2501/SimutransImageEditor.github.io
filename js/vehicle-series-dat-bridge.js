// 鉄道車両の形式候補状態を dat 生成器・dat AIプロンプト・ja.tab へ引き継ぐブリッジモジュール
import { buildDatItemsFromSeriesState, HEAD_PLACEMENT_LABELS } from './vehicle-series-state.js';
import { loadDatAiDraft, saveDatAiDraft } from './dat-ai-storage.js';
import { applyDefaultVehicleReverse } from './dat-project-state.js';

// 前段で入力された形式名・候補行を dat 生成器へ初期反映する
export function applyVehicleSeriesToDatGenerator(gen, seriesState) {
  if (!gen || !seriesState) return;
  const seriesName = String(seriesState.seriesName || '').trim();
  const enabledForms = (seriesState.forms || []).filter(f => f.enabled !== false);

  if (!seriesName && enabledForms.length === 0) return;

  gen.currentObjType = 'vehicle';
  gen.hasOpenedOnce = true;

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
      '- 【画像行・反転引継ルール】:',
      '  1. 各車両の common.startRow は必ず上記テンプレート行 (0〜' + (totalRows - 1) + ') に対応させてください。',
      '  2. OTRP反転有効の先頭車両は 1形式で2行（順方向 startRow=r, 逆方向 reverseRow=r+1, reverseRowMode="custom_row", reverseFlipDir=false）の画像が用意されています。中間車には Reverse を付けないでください。',
      '  3. 区分が「先頭(前後1形式両対応)」(headPlacement="both") は前向き(_F: startRow=r, reverseRow=r+1) と後向き(_R: startRow=r+1, reverseRow=r) の両方を出力してください。'
    );
  }

  return lines.join('\n');
}
