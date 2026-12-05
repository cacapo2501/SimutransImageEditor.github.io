// 屋上機器平面マップの範囲選択・移動・カット・コピー・ペースト管理ヘルパー

// 選択矩形をグリッド境界内に正規化する
export function normalizeSelectionRect(rect, gridW, gridH) {
  if (!rect) return null;
  const x0 = Math.max(0, Math.min(gridW - 1, Math.min(rect.x0, rect.x1)));
  const x1 = Math.max(0, Math.min(gridW - 1, Math.max(rect.x0, rect.x1)));
  const y0 = Math.max(0, Math.min(gridH - 1, Math.min(rect.y0, rect.y1)));
  const y1 = Math.max(0, Math.min(gridH - 1, Math.max(rect.y0, rect.y1)));
  return { x0, y0, x1, y1 };
}

export function isPointInSelection(sel, x, y) {
  return Boolean(sel && x >= sel.x0 && x <= sel.x1 && y >= sel.y0 && y <= sel.y1);
}

// 指定矩形領域の高さマップ・色マップを独立バッファへ抽出する
export function extractRegionFromState(state, rect) {
  const norm = normalizeSelectionRect(rect, state.gridW, state.gridH);
  if (!norm) return null;
  const w = norm.x1 - norm.x0 + 1;
  const h = norm.y1 - norm.y0 + 1;
  const heightData = new Uint8Array(w * h);
  const colorData = new Uint8ClampedArray(w * h * 4);

  for (let dy = 0; dy < h; dy++) {
    const sy = norm.y0 + dy;
    for (let dx = 0; dx < w; dx++) {
      const sx = norm.x0 + dx;
      const sIdx = sy * state.gridW + sx;
      const dIdx = dy * w + dx;
      heightData[dIdx] = state.heightMap[sIdx];
      colorData[dIdx * 4] = state.colorMap[sIdx * 4];
      colorData[dIdx * 4 + 1] = state.colorMap[sIdx * 4 + 1];
      colorData[dIdx * 4 + 2] = state.colorMap[sIdx * 4 + 2];
      colorData[dIdx * 4 + 3] = state.colorMap[sIdx * 4 + 3];
    }
  }
  return { w, h, heightData, colorData };
}

// 指定矩形領域を消去（高さ0・透明化）する
export function clearRegionInState(state, rect) {
  const norm = normalizeSelectionRect(rect, state.gridW, state.gridH);
  if (!norm) return;
  for (let y = norm.y0; y <= norm.y1; y++) {
    for (let x = norm.x0; x <= norm.x1; x++) {
      const idx = y * state.gridW + x;
      state.heightMap[idx] = 0;
      state.colorMap[idx * 4 + 3] = 0;
    }
  }
}

// 抽出バッファを指定位置へ貼り付ける（skipEmpty=true時は空きセルで下地を上書きしない）
export function pasteBufferIntoState(state, buf, dstX, dstY, { skipEmpty = true } = {}) {
  if (!state || !buf) return null;
  let minPx = state.gridW, minPy = state.gridH, maxPx = -1, maxPy = -1;

  for (let dy = 0; dy < buf.h; dy++) {
    const ty = dstY + dy;
    if (ty < 0 || ty >= state.gridH) continue;
    for (let dx = 0; dx < buf.w; dx++) {
      const tx = dstX + dx;
      if (tx < 0 || tx >= state.gridW) continue;
      if (tx < minPx) minPx = tx;
      if (tx > maxPx) maxPx = tx;
      if (ty < minPy) minPy = ty;
      if (ty > maxPy) maxPy = ty;

      const sIdx = dy * buf.w + dx;
      const hv = buf.heightData[sIdx];
      const a = buf.colorData[sIdx * 4 + 3];
      if (skipEmpty && (hv <= 0 || a === 0)) continue;

      const dIdx = ty * state.gridW + tx;
      state.heightMap[dIdx] = hv;
      if (hv <= 0 || a === 0) {
        state.colorMap[dIdx * 4 + 3] = 0;
      } else {
        state.colorMap[dIdx * 4] = buf.colorData[sIdx * 4];
        state.colorMap[dIdx * 4 + 1] = buf.colorData[sIdx * 4 + 1];
        state.colorMap[dIdx * 4 + 2] = buf.colorData[sIdx * 4 + 2];
        state.colorMap[dIdx * 4 + 3] = 255;
      }
    }
  }
  if (maxPx < minPx || maxPy < minPy) return null;
  return { x0: minPx, y0: minPy, x1: maxPx, y1: maxPy };
}

export function copySelectionToClipboard(ctrl) {
  if (!ctrl?.selection) return false;
  const buf = extractRegionFromState(ctrl, ctrl.selection);
  if (!buf) return false;
  ctrl.clipboard = buf;
  ctrl._syncSelectionUI?.();
  return true;
}

export function cutSelectionToClipboard(ctrl) {
  if (!ctrl?.selection) return false;
  const buf = extractRegionFromState(ctrl, ctrl.selection);
  if (!buf) return false;
  ctrl._pushUndo();
  ctrl.clipboard = buf;
  clearRegionInState(ctrl, ctrl.selection);
  ctrl._redrawAll();
  return true;
}

export function pasteClipboardAtSelection(ctrl) {
  if (!ctrl?.clipboard) return false;
  const buf = ctrl.clipboard;
  ctrl._pushUndo();
  const dstX = ctrl.selection ? ctrl.selection.x0 : Math.max(0, Math.floor((ctrl.gridW - buf.w) / 2));
  const dstY = ctrl.selection ? ctrl.selection.y0 : Math.max(0, Math.floor((ctrl.gridH - buf.h) / 2));
  const placed = pasteBufferIntoState(ctrl, buf, dstX, dstY, { skipEmpty: true });
  if (placed) ctrl.selection = placed;
  ctrl._redrawAll();
  return true;
}

export function deleteSelectionCells(ctrl) {
  if (!ctrl?.selection) return false;
  ctrl._pushUndo();
  clearRegionInState(ctrl, ctrl.selection);
  ctrl._redrawAll();
  return true;
}

// 選択範囲の内容を (dx, dy) セルだけ移動する（グリッド境界内へ安全クランプ）
export function nudgeSelection(ctrl, dx, dy) {
  if (!ctrl?.selection) return false;
  const sel = normalizeSelectionRect(ctrl.selection, ctrl.gridW, ctrl.gridH);
  const clampedDx = Math.max(-sel.x0, Math.min(ctrl.gridW - 1 - sel.x1, dx));
  const clampedDy = Math.max(-sel.y0, Math.min(ctrl.gridH - 1 - sel.y1, dy));
  if (clampedDx === 0 && clampedDy === 0) return false;

  const buf = extractRegionFromState(ctrl, sel);
  if (!buf) return false;
  ctrl._pushUndo();
  clearRegionInState(ctrl, sel);
  const placed = pasteBufferIntoState(ctrl, buf, sel.x0 + clampedDx, sel.y0 + clampedDy, { skipEmpty: true });
  if (placed) ctrl.selection = placed;
  ctrl._redrawAll();
  return true;
}

// 選択範囲・クリップボード状態のUIラベルとボタン有効状態を同期する
export function syncSelectionUIDOM(ctrl) {
  const lbl = document.getElementById('lbl-re-sel-info');
  const hasSel = Boolean(ctrl?.selection);
  const hasClip = Boolean(ctrl?.clipboard);
  if (lbl) {
    const selTxt = hasSel
      ? `${ctrl.selection.x1 - ctrl.selection.x0 + 1}×${ctrl.selection.y1 - ctrl.selection.y0 + 1} (${ctrl.selection.x0},${ctrl.selection.y0})`
      : 'なし';
    const clipTxt = hasClip ? ` | ｺﾋﾟｰ済:${ctrl.clipboard.w}×${ctrl.clipboard.h}` : '';
    lbl.textContent = `選択: ${selTxt}${clipTxt}`;
  }
  ['btn-re-cut', 'btn-re-copy', 'btn-re-sel-del', 'btn-re-sel-clear',
    'btn-re-nudge-l', 'btn-re-nudge-u', 'btn-re-nudge-d', 'btn-re-nudge-r'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = !hasSel;
  });
  const pBtn = document.getElementById('btn-re-paste');
  if (pBtn) pBtn.disabled = !hasClip;
}
