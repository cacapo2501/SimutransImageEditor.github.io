// 鉄道車両の形式候補テーブル行DOM描画モジュール
import { HEAD_PLACEMENT_LABELS } from './vehicle-series-state.js';

export function renderSeriesCandidateRows({
  forms,
  seriesName,
  assignMode,
  activeSlotIndex,
  onSelectRow,
  onToggleEnabled,
  onRenameForm,
  onChangePlacement,
  onToggleOtrp,
  onMoveRow,
  onDeleteRow
}) {
  const box = document.getElementById('vt-series-candidates-box');
  const listEl = document.getElementById('vt-series-candidates-list');
  const countEl = document.getElementById('lbl-vt-series-row-count');
  if (!box || !listEl) return;

  const list = forms || [];
  const totalTemplateRows = list.reduce((acc, f) => acc + (f.enabled !== false ? (f.otrpReverse ? 2 : 1) : 0), 0);
  box.style.display = (list.length > 0 || assignMode === 'series') ? 'flex' : 'none';
  if (countEl) {
    countEl.textContent = `テンプレート行数: ${totalTemplateRows}行 (候補 ${list.length}形式)`;
  }

  listEl.innerHTML = '';
  if (list.length === 0) {
    listEl.innerHTML = '<div class="info-text" style="padding:6px; text-align:center;">上の入力欄に鉄道車両の形式を入れて「✨ 形式候補を取得」するか、「＋ 行追加」で手動追加できます。</div>';
    return;
  }

  let rowCursor = 0;
  list.forEach((form, idx) => {
    const isEnabled = form.enabled !== false;
    const rowSpan = isEnabled ? (form.otrpReverse ? 2 : 1) : 0;
    const mySlotIdx = isEnabled ? rowCursor : -1;
    if (isEnabled) rowCursor += rowSpan;
    const isActive = isEnabled && assignMode === 'series' && activeSlotIndex >= mySlotIdx && activeSlotIndex < (mySlotIdx + rowSpan);
    const rowEl = document.createElement('div');
    rowEl.className = `vt-series-row${isActive ? ' active' : ''}${!isEnabled ? ' disabled' : ''}`;

    const rowBadge = !isEnabled
      ? '除外'
      : (form.otrpReverse ? `${mySlotIdx}〜${mySlotIdx + 1}行` : `${mySlotIdx}行目`);
    const tplName = form.templateFile || '自動/選択中';
    const placementOpts = Object.entries(HEAD_PLACEMENT_LABELS)
      .map(([val, lbl]) => `<option value="${val}"${form.headPlacement === val ? ' selected' : ''}>${lbl}</option>`)
      .join('');

    rowEl.innerHTML = `
      <input type="checkbox" class="vt-sr-chk" ${isEnabled ? 'checked' : ''} title="テンプレート画像にこの形式を含める">
      <span class="vt-sr-badge" title="${form.otrpReverse ? '順方向＋逆方向の2行を出力します' : '1行を出力します'}">${rowBadge}</span>
      <input type="text" class="vt-sr-name" value="${form.formName.replace(/"/g, '&quot;')}" title="描くべき形式名">
      <select class="vt-sr-placement" title="先頭/中間/前後両対応の区分">${placementOpts}</select>
      <label class="vt-sr-otrp" title="ON時は1形式で2行(順方向・逆方向)のテンプレートを用意しOTRP反転対応します（先頭車・機関車用）">
        <input type="checkbox" class="vt-sr-otrp-chk" ${form.otrpReverse ? 'checked' : ''}> OTRP2行
      </label>
      <span class="vt-sr-tpl" title="${tplName} (${form.notes || ''})">${tplName}</span>
      <button type="button" class="btn-sm vt-sr-up" title="上へ">▲</button>
      <button type="button" class="btn-sm vt-sr-down" title="下へ">▼</button>
      <button type="button" class="btn-sm vt-sr-del" style="color:#ff8888;" title="削除">✕</button>
    `;

    rowEl.onclick = (e) => {
      if (e.target.closest('input, select, button') || !isEnabled) return;
      onSelectRow(form, mySlotIdx);
    };
    rowEl.querySelector('.vt-sr-chk').onchange = (e) => onToggleEnabled(form, e.target.checked);
    rowEl.querySelector('.vt-sr-name').oninput = (e) => onRenameForm(form, e.target.value, seriesName);
    rowEl.querySelector('.vt-sr-placement').onchange = (e) => onChangePlacement(form, e.target.value);
    rowEl.querySelector('.vt-sr-otrp-chk').onchange = (e) => onToggleOtrp(form, e.target.checked);
    rowEl.querySelector('.vt-sr-up').onclick = () => onMoveRow(idx, -1);
    rowEl.querySelector('.vt-sr-down').onclick = () => onMoveRow(idx, 1);
    rowEl.querySelector('.vt-sr-del').onclick = () => onDeleteRow(idx);

    listEl.appendChild(rowEl);
  });
}

// プロジェクト初期化時に形式候補UIを初期状態へ戻す
export function resetSeriesCandidatesUI(setStatusFn) {
  const listEl = document.getElementById('vt-series-candidates-list');
  if (listEl) listEl.innerHTML = '';
  const boxEl = document.getElementById('vt-series-candidates-box');
  if (boxEl) boxEl.style.display = 'none';
  const cntEl = document.getElementById('lbl-vt-series-row-count');
  if (cntEl) cntEl.textContent = 'テンプレート行数: 0行';
  setStatusFn?.('※ ここで入力した形式・採色・反転設定はペイント採色・dat・ja.tab生成へ引き継がれます');
  const outNameInp = document.getElementById('inp-vt-out-name');
  if (outNameInp) delete outNameInp.dataset.userEdited;
  const selPak = document.getElementById('sel-vt-pak');
  if (selPak) selPak.value = 'pak64';
}

// 形式候補の解析完了ステータスメッセージを組み立てる
export function formatSeriesAnalysisStatus(parsed, searchMeta) {
  const tags = [
    `[${parsed.pakSize}]`,
    parsed.generationMode === 'full_consist' ? '[フル編成モード]' : '',
    searchMeta?.usedSearch ? `[Web検索裏付け済${searchMeta.searchQueries?.length ? `: ${searchMeta.searchQueries.slice(0, 2).join(', ')}` : ''}]` : ''
  ].filter(Boolean).join(' ');
  return `✓ ${tags} ${parsed.forms.length}形式の候補を作成しました: ${parsed.summary}`;
}
