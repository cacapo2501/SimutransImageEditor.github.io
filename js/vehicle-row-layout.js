// 複数車両長が混在する鉄道車両シート（圧縮/標準・pak64/pak128）の行別長判定モジュール
import {
  getStdWidthForPak,
  getStdHeightForPak,
  getUnitSizeForPak,
  getStdRectsForPak,
  getCmpRectsForPak,
  compressMixedRowsCanvas,
  expandMixedRowsCanvas
} from './vehicle-row-transform.js';

export {
  getUnitSizeForPak,
  getStdRectsForPak,
  getCmpRectsForPak,
  compressMixedRowsCanvas,
  expandMixedRowsCanvas
};

// 画像/キャンバスから RGBA ImageData を安全に取得する（Nodeモック等では null）
export function extractImageDataSafe(imgOrCanvas) {
  if (!imgOrCanvas) return null;
  if (imgOrCanvas.data && imgOrCanvas.width && imgOrCanvas.height) return imgOrCanvas;
  const w = imgOrCanvas.naturalWidth || imgOrCanvas.width || 0;
  const h = imgOrCanvas.naturalHeight || imgOrCanvas.height || 0;
  if (!w || !h) return null;
  try {
    if (typeof imgOrCanvas.getContext === 'function') {
      const ctx = imgOrCanvas.getContext('2d');
      if (ctx && typeof ctx.getImageData === 'function') {
        return ctx.getImageData(0, 0, w, h);
      }
    }
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      if (ctx && typeof ctx.drawImage === 'function' && typeof ctx.getImageData === 'function') {
        ctx.drawImage(imgOrCanvas, 0, 0, w, h);
        return ctx.getImageData(0, 0, w, h);
      }
    }
  } catch {
    return null;
  }
  return null;
}

function isBgPixel(d, idx) {
  return d[idx + 3] === 0 || (d[idx] === 231 && d[idx + 1] === 255 && d[idx + 2] === 255);
}

function isSepPixel(d, idx, sepRgb) {
  if (sepRgb === null) return d[idx + 3] === 0;
  return d[idx + 3] > 0 && d[idx] === sepRgb[0] && d[idx + 1] === sepRgb[1] && d[idx + 2] === sepRgb[2];
}

// 区切り色判定（完全透明 / #E7FFFF / 純黒 #000000 / Simutrans既定黒 #000018）
function isSeparatorRgba(r, g, b, a) {
  return a === 0
    || (r === 231 && g === 255 && b === 255)
    || (r === 0 && g === 0 && (b === 0 || b === 24));
}

// 指定行 (y) がすべて単一の区切り色（黒 / #000018 / #E7FFFF / 完全透明）か判定する
function isFullSeparatorRow(d, w, y) {
  const rowOff = y * w * 4;
  const r0 = d[rowOff], g0 = d[rowOff + 1], b0 = d[rowOff + 2], a0 = d[rowOff + 3];
  if (!isSeparatorRgba(r0, g0, b0, a0)) return false;
  for (let x = 1; x < w; x++) {
    const i = rowOff + x * 4;
    if (a0 === 0) {
      if (d[i + 3] !== 0) return false;
    } else if (d[i] !== r0 || d[i + 1] !== g0 || d[i + 2] !== b0 || d[i + 3] !== a0) {
      return false;
    }
  }
  return true;
}

// 圧縮行のピクセルから、その行の車両長 len (1..32) を7本の縦区切り一致度と高さで判定する
function detectCompressedRowLength(d, w, y0, bandH, pakSize, fallbackLen = 8) {
  // 行内の左右端・背景色を推定（右端ピクセルが #E7FFFF/透明/黒ならそれを余白色として扱う）
  const sampleIdx = (y0 * w + (w - 1)) * 4;
  const sepCandidates = [];
  if (d[sampleIdx + 3] === 0) sepCandidates.push(null);
  else sepCandidates.push([d[sampleIdx], d[sampleIdx + 1], d[sampleIdx + 2]]);
  sepCandidates.push([0, 0, 0], [0, 0, 24], [231, 255, 255]);

  let bestLen = null;
  let bestScore = -1;

  for (let len = 1; len <= 32; len++) {
    const sz = getUnitSizeForPak(len, pakSize);
    if (sz.w > w || sz.h !== bandH) continue;
    const rects = getCmpRectsForPak(len, pakSize);
    const divXs = rects.slice(0, 7).map(r => r.x + r.w);

    let divHits = 0;
    for (const dx of divXs) {
      if (dx >= w) continue;
      let isDivCol = true;
      const topIdx = (y0 * w + dx) * 4;
      const a0 = d[topIdx + 3];
      const r0 = d[topIdx], g0 = d[topIdx + 1], b0 = d[topIdx + 2];
      if (!isSeparatorRgba(r0, g0, b0, a0)) continue;
      for (let y = y0; y < y0 + bandH; y++) {
        const i = (y * w + dx) * 4;
        if (a0 === 0) { if (d[i + 3] !== 0) { isDivCol = false; break; } }
        else if (d[i] !== r0 || d[i + 1] !== g0 || d[i + 2] !== b0 || d[i + 3] !== a0) { isDivCol = false; break; }
      }
      if (isDivCol) divHits++;
    }
    if (divHits < 5) continue;

    // 右側余白（sz.w .. w-1）が単一背景/区切り色であるほど高スコア
    let rightClean = true;
    if (sz.w < w) {
      const refSep = sepCandidates[0];
      for (let y = y0; y < y0 + bandH && rightClean; y++) {
        for (let x = sz.w; x < w; x++) {
          if (!isSepPixel(d, (y * w + x) * 4, refSep)) { rightClean = false; break; }
        }
      }
    }

    const score = divHits * 10 + (rightClean ? 15 : -20) + (sz.w === w ? 5 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestLen = len;
    }
  }

  return bestLen ?? fallbackLen;
}

// 圧縮配置シートから行バンドと各行の車両長を自動検出する
export function detectCompressedRowSpecs(imgData, pakSize = 'pak64', fallbackLen = 8) {
  if (!imgData || !imgData.data) return null;
  const { data: d, width: w, height: h } = imgData;

  const bands = [];
  let y = 0;
  while (y < h) {
    while (y < h && isFullSeparatorRow(d, w, y)) y++;
    if (y >= h) break;
    const start = y;
    while (y < h && !isFullSeparatorRow(d, w, y)) y++;
    bands.push({ y0: start, y1: y });
  }
  if (bands.length === 0) return null;

  const specs = [];
  let expectedY = 0;
  for (let idx = 0; idx < bands.length; idx++) {
    const b = bands[idx];
    const rawH = b.y1 - b.y0;
    const isLast = idx === bands.length - 1;
    const prevEnd = idx === 0 ? 0 : bands[idx - 1].y1;
    const padCap = pakSize === 'pak128' ? 8 : 2;
    const availTop = Math.min(idx === 0 ? b.y0 : Math.max(0, b.y0 - prevEnd - 1), padCap);
    const nextStart = isLast ? h : bands[idx + 1].y0;
    // pak128在来線は下端に3〜4pxの黒余白行を持つため、次行との区切り1pxを残した最大余白から優先探索する
    const availBot = Math.min(Math.max(0, isLast ? (h - b.y1) : (nextStart - b.y1 - 1)), padCap);
    let y0 = b.y0, bandH = rawH, len = null;
    // 直前行と1px区切りで隙間なく並ぶ位置 (b.y0 - st === expectedY) を最優先で試す
    const prefSt = b.y0 - expectedY;
    const stOrder = (prefSt >= 0 && prefSt <= availTop)
      ? [prefSt, ...Array.from({ length: availTop + 1 }, (_, i) => i).filter(i => i !== prefSt)]
      : Array.from({ length: availTop + 1 }, (_, i) => i);
    const sbOrder = Array.from({ length: availBot + 1 }, (_, i) => availBot - i);
    for (const st of stOrder) {
      if (len !== null) break;
      for (const sb of sbOrder) {
        const cand = detectCompressedRowLength(d, w, b.y0 - st, rawH + st + sb, pakSize, null);
        if (cand !== null) { y0 = b.y0 - st; bandH = rawH + st + sb; len = cand; break; }
      }
    }
    if (len === null) {
      for (let l = 1; l <= 32; l++) {
        const sz = getUnitSizeForPak(l, pakSize);
        if (sz.h === bandH && sz.w <= w) { len = l; break; }
      }
    }
    const finalLen = len ?? fallbackLen;
    const sz = getUnitSizeForPak(finalLen, pakSize);
    specs.push({
      rowIndex: idx, y: y0, rowHeight: sz.h, rowStep: sz.h + 1,
      effW: sz.w, len: finalLen, pakSize, layout: 'compressed', rects: getCmpRectsForPak(finalLen, pakSize)
    });
    expectedY = y0 + sz.h + 1;
  }

  // 実際の次行開始 Y を rowStep として保存（異長混在対応）
  for (let i = 0; i < specs.length; i++) {
    if (i < specs.length - 1) specs[i].rowStep = Math.max(specs[i].rowHeight + 1, specs[i + 1].y - specs[i].y);
    else specs[i].rowStep = specs[i].rowHeight + 1;
  }
  // 厳密検証: 行バンドの合計高さが画像高と一致し、最大行幅が画像幅に一致する場合のみ採用（空行・透明屋上レイヤーの誤分割を防止）
  const expectedH = specs.reduce((acc, s, i) => acc + s.rowHeight + (i < specs.length - 1 ? 1 : 0), 0);
  const maxEffW = Math.max(...specs.map(s => s.effW || 0));
  if (expectedH !== h || maxEffW !== w) return null;
  // y座標が上から順に隙間なく (rowHeight + 1) で並んでいることも確認
  let curY = 0;
  for (const s of specs) {
    if (s.y !== curY) return null;
    curY += s.rowHeight + 1;
  }
  return specs;
}

// 標準配置シート（512×64N / 1024×128N）の各行の実画素から車両長を判定する
export function detectStandardRowSpecs(imgData, pakSize = 'pak64', fallbackLen = 8, hintLengths = null) {
  const stdH = getStdHeightForPak(pakSize);
  const stdW = getStdWidthForPak(pakSize);
  if (!imgData || !imgData.data) return null;
  const { data: d, width: w, height: h } = imgData;
  if (w !== stdW || h < stdH || h % stdH !== 0) return null;

  const rows = Math.max(1, Math.floor(h / stdH));
  const specs = [];

  for (let r = 0; r < rows; r++) {
    const rowTop = r * stdH;
    let nonBgCount = 0;
    // 実画素の最大包含スコアで車両長を判定（はみ出し最小かつ最もタイトに収まる長さ）
    const activePixels = [];
    for (let ly = 0; ly < stdH; ly++) {
      const y = rowTop + ly;
      for (let x = 0; x < w; x++) {
        if (!isBgPixel(d, (y * w + x) * 4)) {
          nonBgCount++;
          activePixels.push([x, ly]);
        }
      }
    }

    let bestLen = (hintLengths && hintLengths[r]) || fallbackLen;
    if (nonBgCount > 0) {
      let bestOutside = Infinity;
      let bestArea = Infinity;
      for (let len = 3; len <= 16; len++) {
        const rects = getStdRectsForPak(len, pakSize);
        let outside = 0;
        for (const [px, ply] of activePixels) {
          let inside = false;
          for (const rc of rects) {
            // パンタ・屋上機器の上部余白を許容
            const padTop = pakSize === 'pak128' ? 7 : 4;
            if (px >= rc.x && px < rc.x + rc.w && ply >= Math.max(0, rc.y - padTop) && ply < rc.y + rc.h) {
              inside = true; break;
            }
          }
          if (!inside) outside++;
        }
        const area = rects.reduce((s, rc) => s + rc.w * rc.h, 0);
        if (outside < bestOutside || (outside === bestOutside && area < bestArea)) {
          bestOutside = outside;
          bestArea = area;
          bestLen = len;
        }
      }
    }

    specs.push({
      rowIndex: r,
      y: rowTop,
      rowHeight: stdH,
      rowStep: stdH,
      effW: stdW,
      len: bestLen,
      pakSize,
      layout: 'standard',
      rects: getStdRectsForPak(bestLen, pakSize)
    });
  }
  return specs;
}

// 任意の Y 座標が属する行仕様 (rowSpec) を返す（異長混在シート完全対応）
export function getRowSpecAtY(layoutInfo, py) {
  if (!layoutInfo) return null;
  const list = layoutInfo.rowSpecs;
  if (Array.isArray(list) && list.length > 0) {
    for (let i = 0; i < list.length; i++) {
      const rs = list[i];
      if (py >= rs.y && py < rs.y + rs.rowHeight) return rs;
    }
    return null;
  }
  const row = Math.floor(py / layoutInfo.rowStep);
  if (row < 0 || row >= layoutInfo.rows) return null;
  return {
    rowIndex: row,
    y: row * layoutInfo.rowStep,
    rowHeight: layoutInfo.rowHeight,
    rowStep: layoutInfo.rowStep,
    effW: layoutInfo.effW || (layoutInfo.layout === 'standard' ? getStdWidthForPak(layoutInfo.pakSize) : 0),
    len: layoutInfo.len,
    pakSize: layoutInfo.pakSize || 'pak64',
    layout: layoutInfo.layout,
    rects: layoutInfo.rects
  };
}

// 行インデックスに対応する rowSpec を返す
export function getRowSpecByIndex(layoutInfo, rowIdx) {
  if (!layoutInfo) return null;
  const list = layoutInfo.rowSpecs;
  if (Array.isArray(list) && list.length > 0) {
    return list[Math.max(0, Math.min(list.length - 1, rowIdx))];
  }
  const r = Math.max(0, Math.min(layoutInfo.rows - 1, rowIdx));
  return {
    rowIndex: r,
    y: r * layoutInfo.rowStep,
    rowHeight: layoutInfo.rowHeight,
    rowStep: layoutInfo.rowStep,
    len: layoutInfo.len,
    pakSize: layoutInfo.pakSize || 'pak64',
    layout: layoutInfo.layout,
    rects: layoutInfo.rects
  };
}
