// 選択範囲（矩形選択は控えめ、多角形・自動選択など非矩形は強視認性）のオーバーレイ描画ヘルパー
import { isRectangularSelection } from './paint-rect-handles.js';

/** 選択範囲ピクセルのスタイルを返す（isRect=trueで主張を抑え、falseで強めに視認性を上げる） */
export function getSelectionOverlayStyle(x, y, isEdge, { isRect = false } = {}) {
  if (isRect) {
    if (isEdge) {
      return ((x + y) & 1) === 0 ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.65)';
    }
    return 'rgba(56, 189, 248, 0.08)';
  }

  if (isEdge) {
    return ((x + y) & 1) === 0 ? 'rgba(255, 0, 128, 0.98)' : 'rgba(255, 245, 0, 0.98)';
  }
  const mod = (x + y) & 3;
  if (mod === 0) return 'rgba(255, 0, 128, 0.44)';
  if (mod === 2) return 'rgba(255, 235, 0, 0.40)';
  return 'rgba(0, 210, 255, 0.28)';
}

/** 矩形範囲の選択プレビューを控えめな境界点線＋薄ティントで描画する */
export function drawRectSelectionOverlay(oCtx, x0, y0, x1, y1) {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);

  if (maxX - minX >= 2 && maxY - minY >= 2) {
    oCtx.fillStyle = getSelectionOverlayStyle(minX + 1, minY + 1, false, { isRect: true });
    oCtx.fillRect(minX + 1, minY + 1, maxX - minX - 1, maxY - minY - 1);
  }

  let lastStyle = '';
  const plotEdge = (x, y) => {
    const style = getSelectionOverlayStyle(x, y, true, { isRect: true });
    if (style !== lastStyle) {
      oCtx.fillStyle = style;
      lastStyle = style;
    }
    oCtx.fillRect(x, y, 1, 1);
  };

  for (let x = minX; x <= maxX; x++) {
    plotEdge(x, minY);
    if (maxY !== minY) plotEdge(x, maxY);
  }
  for (let y = minY + 1; y < maxY; y++) {
    plotEdge(minX, y);
    if (maxX !== minX) plotEdge(maxX, y);
  }
}

/** 選択マスクを描画（矩形なら控えめ表示、多角形・自動選択・同色選択等の非矩形なら強視認性表示） */
export function drawSelectionOverlay(oCtx, width, height, selectionMask) {
  if (!selectionMask) return;
  const rectBounds = isRectangularSelection(selectionMask, width, height);
  if (rectBounds) {
    drawRectSelectionOverlay(oCtx, rectBounds.minX, rectBounds.minY, rectBounds.maxX, rectBounds.maxY);
    return;
  }

  let lastStyle = '';
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!selectionMask[idx]) continue;

      const isEdge =
        x === 0 || !selectionMask[idx - 1] ||
        x === width - 1 || !selectionMask[idx + 1] ||
        y === 0 || !selectionMask[idx - width] ||
        y === height - 1 || !selectionMask[idx + width];

      const style = getSelectionOverlayStyle(x, y, isEdge, { isRect: false });
      if (style !== lastStyle) {
        oCtx.fillStyle = style;
        lastStyle = style;
      }
      oCtx.fillRect(x, y, 1, 1);
    }
  }
}
