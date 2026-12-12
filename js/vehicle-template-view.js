// 車両テンプレートモーダルのリスト描画・サムネイル描画・プレビュー描画ヘルパー
import { extractSingleCarCanvas } from './vehicle-template-builder.js';

// HTML属性・テキスト挿入用エスケープ
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 1枚分のテンプレートサムネイルをカード内のcanvasへ描画する
export function drawTemplateCardThumbnail(tpl) {
  if (!tpl?.img) return;
  const thumbCanvas = document.querySelector(`.vt-card[data-tpl-id="${CSS.escape(tpl.id)}"] canvas`);
  if (!thumbCanvas) return;
  const unit = extractSingleCarCanvas(tpl, 0, 'compressed');
  if (!unit) return;
  thumbCanvas.width = unit.width;
  thumbCanvas.height = unit.height;
  const ctx = thumbCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, unit.width, unit.height);
  ctx.drawImage(unit, 0, 0);
}

// テンプレートライブラリの一覧DOMを描画する
export function renderTemplateLibraryList({
  templates,
  totalCount,
  selectedTemplateId,
  onSelect
}) {
  const listEl = document.getElementById('vt-template-list');
  const countEl = document.getElementById('lbl-vt-lib-count');
  if (!listEl) return;

  if (countEl) countEl.textContent = `テンプレート: ${templates.length}件 (全${totalCount}件)`;
  listEl.innerHTML = '';

  if (templates.length === 0) {
    listEl.innerHTML = '<div class="info-text" style="text-align:center; padding:16px;">条件に一致するテンプレートがありません</div>';
    return;
  }

  templates.forEach((tpl) => {
    const card = document.createElement('div');
    card.className = `vt-card${tpl.id === selectedTemplateId ? ' selected' : ''}`;
    card.dataset.tplId = tpl.id;
    const lenLabel = tpl.length === 10 ? 'A(10)' : String(tpl.length);
    card.innerHTML = `
      <div class="vt-card-thumb"><canvas></canvas></div>
      <div class="vt-card-meta">
        <div class="vt-card-title" title="${escapeHtml(tpl.name)}">${escapeHtml(tpl.name)}</div>
        <div class="vt-card-sub">
          <span>${escapeHtml(tpl.displayLabel)}</span>
          <span>長:${lenLabel}</span>
          <span>${tpl.width}×${tpl.height} (${tpl.rows}行)</span>
        </div>
      </div>
    `;
    card.onclick = () => onSelect(tpl.id);
    listEl.appendChild(card);
    if (tpl.img) drawTemplateCardThumbnail(tpl);
    if (tpl.id === selectedTemplateId) card.scrollIntoView?.({ block: 'nearest' });
  });
}

// 編成カスタムモード時の各両スロットリストを描画する
export function renderCustomSlotList({
  assignMode,
  slots,
  activeSlotIndex,
  onSelectSlot
}) {
  const inpCount = document.getElementById('inp-vt-car-count');
  const isSeries = assignMode === 'series';
  if (inpCount) inpCount.disabled = isSeries;
  ['btn-vt-cars-dec', 'btn-vt-cars-inc'].forEach((id) => {
    const b = document.getElementById(id);
    if (b) b.disabled = isSeries;
  });
  document.querySelectorAll('.btn-vt-preset-cars').forEach((b) => { b.disabled = isSeries; });

  const box = document.getElementById('vt-custom-consist-box');
  const listEl = document.getElementById('vt-slot-list');
  if (!box || !listEl) return;

  box.style.display = assignMode === 'custom' ? 'flex' : 'none';
  if (assignMode !== 'custom') return;

  listEl.innerHTML = '';
  slots.forEach((slot, idx) => {
    const row = document.createElement('div');
    row.className = `vt-slot-row${idx === activeSlotIndex ? ' active' : ''}`;
    const tplName = slot.template?.name || '未選択';
    const rowInfo = (slot.template?.rows || 1) > 1 ? ` [${slot.rowIndex + 1}行目]` : '';
    row.innerHTML = `
      <span class="vt-slot-badge">${idx + 1}両目</span>
      <span class="vt-slot-name" title="${escapeHtml(tplName)}">${escapeHtml(tplName)}${rowInfo}</span>
    `;
    row.onclick = () => onSelectSlot(idx, slot);
    listEl.appendChild(row);
  });
}

// プレビューキャンバスへ編成イメージを描画する
export function drawConsistPreview({
  previewCanvas,
  zoomAutoFit,
  previewZoom
}) {
  const canvas = document.getElementById('vt-preview-canvas');
  const viewport = document.getElementById('vt-preview-viewport');
  const zoomLbl = document.getElementById('lbl-vt-zoom');
  if (!canvas || !previewCanvas) return previewZoom;

  let nextZoom = previewZoom;
  if (zoomAutoFit && viewport) {
    const maxW = Math.max(100, viewport.clientWidth - 28);
    const maxH = Math.max(80, viewport.clientHeight - 28);
    const fit = Math.min(maxW / previewCanvas.width, maxH / previewCanvas.height, 4.0);
    nextZoom = Math.max(0.5, Math.min(8.0, Math.round(fit * 4) / 4));
  }

  canvas.width = previewCanvas.width;
  canvas.height = previewCanvas.height;
  canvas.style.width = `${Math.round(previewCanvas.width * nextZoom)}px`;
  canvas.style.height = `${Math.round(previewCanvas.height * nextZoom)}px`;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(previewCanvas, 0, 0);

  if (zoomLbl) zoomLbl.textContent = `${Math.round(nextZoom * 100)}%`;
  return nextZoom;
}
