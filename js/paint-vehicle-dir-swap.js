// 鉄道車両シート(標準/圧縮・異長混在対応)の8方向スロット判定および 180°反転 (N⇔S・E⇔W・NE⇔SW・NW⇔SE) 画素写像モジュール
import { getRowSpecAtY } from './vehicle-row-layout.js';

export const DIR_180_SWAP = {
  N: 'S',
  S: 'N',
  E: 'W',
  W: 'E',
  NE: 'SW',
  SW: 'NE',
  NW: 'SE',
  SE: 'NW'
};

export function makeScratchCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// 車両シート編集対象か判定し、該当する場合はレイアウト情報を返す
export function getVehicleClipboardLayout(editor) {
  if (!editor) return null;
  const t = editor.targetType;
  if (t !== 'base' && t !== 'mask' && t !== 'roofBase' && t !== 'roofMask') return null;
  return editor.vehicleMirror?.getLayoutInfo?.() || null;
}

export function isVehicleClipboardTarget(editor) {
  return Boolean(getVehicleClipboardLayout(editor));
}

// 1行分キャンバスの8方向スロットを N⇔S / E⇔W / NE⇔SW / NW⇔SE で組み替える（32bit RGBAも完全保持）
export function swapRowCanvasDirections180(srcCanvas, layout, createCanvas = makeScratchCanvas) {
  if (!srcCanvas || !layout) return null;
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const sd = srcCanvas.getContext('2d').getImageData(0, 0, w, h).data;

  const out = createCanvas(w, h);
  const outCtx = out.getContext('2d');
  const outImg = outCtx.createImageData(w, h);
  outImg.data.set(sd);
  const od = outImg.data;

  for (const dstSlot of layout.rects) {
    const revDir = DIR_180_SWAP[dstSlot.dir] || dstSlot.dir;
    const srcSlot = layout.rects.find(r => r.dir === revDir);
    if (!srcSlot) continue;

    const copyW = Math.min(srcSlot.w, dstSlot.w);
    const copyH = Math.min(srcSlot.h, dstSlot.h, h - dstSlot.y, h - srcSlot.y);
    for (let ly = 0; ly < copyH; ly++) {
      const sy = srcSlot.y + ly;
      const dy = dstSlot.y + ly;
      if (sy < 0 || sy >= h || dy < 0 || dy >= h) continue;
      for (let lx = 0; lx < copyW; lx++) {
        const sx = srcSlot.x + lx;
        const dx = dstSlot.x + lx;
        if (sx < 0 || sx >= w || dx < 0 || dx >= w) continue;
        const sIdx = (sy * w + sx) * 4;
        const dIdx = (dy * w + dx) * 4;
        od[dIdx] = sd[sIdx];
        od[dIdx + 1] = sd[sIdx + 1];
        od[dIdx + 2] = sd[sIdx + 2];
        od[dIdx + 3] = sd[sIdx + 3];
      }
    }
  }
  outCtx.putImageData(outImg, 0, 0);
  return out;
}

// 行内座標 (gx, inRowY) から該当する方向スロットを検索する（標準配置は上下余白も許容）
function findSlotAtInRow(layout, gx, inRowY) {
  for (const r of layout.rects) {
    if (gx < r.x || gx >= r.x + r.w) continue;
    if (inRowY >= r.y && inRowY < r.y + r.h) return r;
  }
  if (layout.layout === 'standard') {
    for (const r of layout.rects) {
      if (gx < r.x || gx >= r.x + r.w) continue;
      const minY = Math.max(0, r.y - 10);
      const maxY = Math.min(63, r.y + r.h + 6);
      if (inRowY >= minY && inRowY <= maxY) return r;
    }
  }
  return null;
}

// 任意のピクセル群(選択範囲またはフローティング)を N⇔S / E⇔W / NE⇔SW / NW⇔SE の反対方向位置へ写像する
export function mapPixelsDirectionSwap(srcImgData, srcW, srcH, offsetX, offsetY, pixelMask, layout, canvasW, canvasH) {
  const sd = srcImgData.data;
  const mapped = [];
  let minX = canvasW, minY = canvasH, maxX = -1, maxY = -1;
  const rowsUsed = new Set();

  for (let sy = 0; sy < srcH; sy++) {
    const gy = offsetY + sy;
    if (gy < 0 || gy >= canvasH) continue;
    const rs = getRowSpecAtY(layout, gy);
    if (!rs) continue;
    const row = rs.rowIndex;
    const rowTop = rs.y;
    const inRowY = gy - rowTop;
    const rowLayout = { ...layout, rowHeight: rs.rowHeight, rowStep: rs.rowStep, rects: rs.rects || layout.rects };
    if (layout.layout === 'compressed' && inRowY >= rowLayout.rowHeight) continue;

    for (let sx = 0; sx < srcW; sx++) {
      const lPos = sy * srcW + sx;
      if (pixelMask && !pixelMask[lPos]) continue;
      const gx = offsetX + sx;
      if (gx < 0 || gx >= canvasW) continue;

      const srcSlot = findSlotAtInRow(rowLayout, gx, inRowY);
      if (!srcSlot) continue;
      const revDir = DIR_180_SWAP[srcSlot.dir];
      const dstSlot = rowLayout.rects.find(r => r.dir === revDir);
      if (!dstSlot) continue;

      const lx = gx - srcSlot.x;
      const ly = inRowY - srcSlot.y;
      const dstX = dstSlot.x + lx;
      const dstY = rowTop + dstSlot.y + ly;
      const dstInRowY = dstSlot.y + ly;
      if (dstX < dstSlot.x || dstX >= dstSlot.x + dstSlot.w) continue;
      if (dstY < 0 || dstY >= canvasH || dstInRowY < 0 || dstInRowY >= rowLayout.rowHeight) continue;

      const sIdx = lPos * 4;
      mapped.push({
        dstX, dstY,
        r: sd[sIdx], g: sd[sIdx + 1], b: sd[sIdx + 2], a: sd[sIdx + 3]
      });
      rowsUsed.add(row);
      if (dstX < minX) minX = dstX;
      if (dstX > maxX) maxX = dstX;
      if (dstY < minY) minY = dstY;
      if (dstY > maxY) maxY = dstY;
    }
  }

  if (mapped.length === 0 || maxX < minX || maxY < minY) return null;

  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const out = makeScratchCanvas(w, h);
  const outCtx = out.getContext('2d');
  const outImg = outCtx.createImageData(w, h);
  const od = outImg.data;
  const outMask = new Uint8Array(w * h);

  for (const p of mapped) {
    const lx = p.dstX - minX;
    const ly = p.dstY - minY;
    const pos = ly * w + lx;
    const idx = pos * 4;
    outMask[pos] = 1;
    od[idx] = p.r;
    od[idx + 1] = p.g;
    od[idx + 2] = p.b;
    od[idx + 3] = p.a;
  }
  outCtx.putImageData(outImg, 0, 0);

  return {
    canvas: out,
    width: w,
    height: h,
    srcX: minX,
    srcY: minY,
    mask: outMask,
    rowIndex: rowsUsed.size === 1 ? Array.from(rowsUsed)[0] : null
  };
}
