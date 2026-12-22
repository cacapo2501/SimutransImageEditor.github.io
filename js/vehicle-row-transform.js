// 複数車両長が混在する鉄道車両シート用の方向矩形算出・標準⇔圧縮変換ヘルパー
import {
  PAK128_STD_WIDTH,
  PAK128_TILE_SIZE,
  getPak128CompressedUnitSize,
  getPak128StandardDirectionRects,
  getPak128CompressedDirectionRects
} from './pak128-vehicle-layout.js';

export function getStdWidthForPak(pakSize) {
  return pakSize === 'pak128' ? PAK128_STD_WIDTH : 512;
}

export function getStdHeightForPak(pakSize) {
  return pakSize === 'pak128' ? PAK128_TILE_SIZE : 64;
}

// pak64 用の標準8方向矩形（循環参照回避のためローカル算出）
function getPak64StdRects(len) {
  const wd = 2 * len + 5;
  const hd = 12 + len;
  const wv = 8;
  const hv = 10 + Math.ceil((len * 2 * 724) / 1024);
  const wh = Math.ceil((4 * 724 / 1024) * len);
  const hh = 14;
  return [
    { dir: 'S',  x: 26,       y: 50 - hd, w: wd, h: hd },
    { dir: 'E',  x: 102 - wd, y: 50 - hd, w: wd, h: hd },
    { dir: 'SE', x: 156,      y: 51 - hv, w: wv, h: hv },
    { dir: 'SW', x: 212,      y: 35,      w: wh, h: hh },
    { dir: 'N',  x: 303 - wd, y: 30,      w: wd, h: hd },
    { dir: 'W',  x: 337,      y: 30,      w: wd, h: hd },
    { dir: 'NW', x: 412,      y: 29,      w: wv, h: hv },
    { dir: 'NE', x: 492 - wh, y: 35,      w: wh, h: hh }
  ];
}

function getPak64CmpUnitSize(len) {
  const hd = 12 + len;
  const hv = 10 + Math.ceil((len * 2 * 724) / 1024);
  const hh = 14;
  const h = Math.max(hd, hv, hh);
  const w = (2 * len + 5) * 4 + 8 * 2 + Math.ceil((4 * 724 / 1024) * len) * 2 + 7;
  return { w, h, topPad: 0 };
}

function getPak64CmpRects(len) {
  const rects = getPak64StdRects(len);
  const { h: unitH } = getPak64CmpUnitSize(len);
  let cmpX = 0;
  return rects.map((r) => {
    const out = { dir: r.dir, x: cmpX, y: 0, w: r.w, h: unitH, bodyH: r.h };
    cmpX += r.w + 1;
    return out;
  });
}

export function getUnitSizeForPak(len, pakSize = 'pak64') {
  return pakSize === 'pak128' ? getPak128CompressedUnitSize(len) : getPak64CmpUnitSize(len);
}

export function getStdRectsForPak(len, pakSize = 'pak64') {
  return pakSize === 'pak128' ? getPak128StandardDirectionRects(len) : getPak64StdRects(len);
}

export function getCmpRectsForPak(len, pakSize = 'pak64') {
  return pakSize === 'pak128' ? getPak128CompressedDirectionRects(len) : getPak64CmpRects(len);
}

// 行別車両長 (rowSpecs) を用いて標準配置 → 圧縮配置キャンバスを生成する
export function compressMixedRowsCanvas(srcImg, rowSpecs, pakSize, fillBgFn) {
  const srcW = srcImg.naturalWidth || srcImg.width;
  const srcH = srcImg.naturalHeight || srcImg.height;
  const sizes = rowSpecs.map(rs => getUnitSizeForPak(rs.len, pakSize));
  const outW = Math.max(1, ...sizes.map(s => s.w));
  const outH = sizes.reduce((acc, s, i) => acc + s.h + (i < sizes.length - 1 ? 1 : 0), 0);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  fillBgFn(ctx, outW, outH);

  let cmpY = 0;
  rowSpecs.forEach((rs, idx) => {
    const rects = getStdRectsForPak(rs.len, pakSize);
    const { h: rowH, topPad } = sizes[idx];
    const rowTop = rs.y;
    let cmpX = 0;
    for (const r of rects) {
      const copyTop = Math.min(topPad || 0, r.y);
      const sy = Math.max(0, r.y - copyTop) + rowTop;
      const copyH = Math.min(r.h + copyTop, srcH - sy);
      const dstY = cmpY + ((topPad || 0) - copyTop);
      if (r.x + r.w <= srcW && copyH > 0) {
        ctx.clearRect(cmpX, dstY, r.w, copyH);
        ctx.drawImage(srcImg, r.x, sy, r.w, copyH, cmpX, dstY, r.w, copyH);
      }
      cmpX += r.w + 1;
    }
    cmpY += rowH + 1;
  });
  return outCanvas;
}

// 行別車両長 (rowSpecs) を用いて圧縮配置 → 標準配置キャンバスを生成する
export function expandMixedRowsCanvas(srcImg, rowSpecs, pakSize, fillBgFn) {
  const srcW = srcImg.naturalWidth || srcImg.width;
  const srcH = srcImg.naturalHeight || srcImg.height;
  const stdW = getStdWidthForPak(pakSize);
  const stdH = getStdHeightForPak(pakSize);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = stdW;
  outCanvas.height = stdH * rowSpecs.length;
  const ctx = outCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  fillBgFn(ctx, outCanvas.width, outCanvas.height);

  rowSpecs.forEach((rs, idx) => {
    const rects = getStdRectsForPak(rs.len, pakSize);
    const { topPad } = getUnitSizeForPak(rs.len, pakSize);
    const cmpY = rs.y;
    let cmpX = 0;
    for (const r of rects) {
      const copyTop = Math.min(topPad || 0, r.y);
      const sy = cmpY + ((topPad || 0) - copyTop);
      const copyH = Math.min(r.h + copyTop, srcH - sy);
      const dstY = r.y - copyTop + idx * stdH;
      if (cmpX + r.w <= srcW && copyH > 0) {
        ctx.clearRect(r.x, dstY, r.w, copyH);
        ctx.drawImage(srcImg, cmpX, sy, r.w, copyH, r.x, dstY, r.w, copyH);
      }
      cmpX += r.w + 1;
    }
  });
  return outCanvas;
}
