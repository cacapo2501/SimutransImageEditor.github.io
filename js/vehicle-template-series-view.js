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
  const enabledForms = list.filter(f => f.enabled !== false);
  box.style.display = (list.length > 0 || assignMode === 'series') ? 'flex' : 'none';
  if (countEl) {
    countEl.textContent = `テンプレート行数: ${enabledForms.length}行 (候補 ${list.length}件)`;
  }

  listEl.innerHTML = '';
  if (list.length === 0) {
    listEl.innerHTML = '<div class="info-text" style="padding:6px; text-align:center;">上の入力欄に鉄道車両の形式を入れて「✨ 形式候補を取得」するか、「＋ 行追加」で手動追加できます。</div>';
    return;
  }

  let enabledIdx = 0;
  list.forEach((form, idx) => {
    const isEnabled = form.enabled !== false;
    const mySlotIdx = isEnabled ? enabledIdx++ : -1;
    const isActive = isEnabled && assignMode === 'series' && mySlotIdx === activeSlotIndex;
    const rowEl = document.createElement('div');
    rowEl.className = `vt-series-row${isActive ? ' active' : ''}${!isEnabled ? ' disabled' : ''}`;

    const rowBadge = isEnabled ? `${mySlotIdx}行目` : '除外';
    const tplName = form.templateFile || '自動/選択中';
    const placementOpts = Object.entries(HEAD_PLACEMENT_LABELS)
      .map(([val, lbl]) => `<option value="${val}"${form.headPlacement === val ? ' selected' : ''}>${lbl}</option>`)
      .join('');

    rowEl.innerHTML = `
      <input type="checkbox" class="vt-sr-chk" ${isEnabled ? 'checked' : ''} title="テンプレート画像にこの行を含める">
      <span class="vt-sr-badge">${rowBadge}</span>
      <input type="text" class="vt-sr-name" value="${form.formName.replace(/"/g, '&quot;')}" title="描くべき形式名">
      <select class="vt-sr-placement" title="先頭/中間/前後両対応の区分">${placementOpts}</select>
      <label class="vt-sr-otrp" title="OTRP Reverse.pak 反転対応を基本有効にする">
        <input type="checkbox" class="vt-sr-otrp-chk" ${form.otrpReverse ? 'checked' : ''}> OTRP反転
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
