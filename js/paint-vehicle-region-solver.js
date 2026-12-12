/**
 * ベース画像の明るさ（輝度）に基づいて車両の面境界（正面・側面・屋根）と
 * 各列の側面底面を動的に検出し、窓(底面から4〜5px)・扉(1〜5px)等の座標を解決するモジュール
 */

/**
 * RGBA配列から1ピクセル分の情報を取得する
 * @param {Uint8ClampedArray} data
 * @param {number} width
 * @param {number} height
 * @param {number} gx
 * @param {number} gy
 */
export function readPixelLuma(data, width, height, gx, gy) {
  if (gx < 0 || gy < 0 || gx >= width || gy >= height) {
    return { isBg: true, isShadow: false, luma: 255, r: 231, g: 255, b: 255, a: 0 };
  }
  const idx = (gy * width + gx) * 4;
  const r = data[idx];
  const g = data[idx + 1];
  const b = data[idx + 2];
  const a = data[idx + 3];
  const isBg = a === 0 || (r === 231 && g === 255 && b === 255);
  const isShadow = !isBg && r < 15 && g < 15 && b < 15;
  const luma = (r * 299 + g * 587 + b * 114) / 1000;
  return { isBg, isShadow, luma, r, g, b, a };
}

/** 配列の中央値を返す */
function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

/** 分位数を返す (q in 0..1) */
function quantile(arr, q) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.min(s.length - 1, lo + 1);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/**
 * 斜め向き(S, E, N, W)の壁輝度配列から「左面（明るい）と右面（暗い）」の最適境界 splitX を求める
 * @param {number[]} wallLumas - 列ごとの代表壁輝度 (有効外は -1)
 * @param {number[]} activeCols - 有効な車体列インデックス一覧
 */
function findDiagSplitX(wallLumas, activeCols) {
  if (activeCols.length < 4) return null;
  const minX = activeCols[0];
  const maxX = activeCols[activeCols.length - 1];
  let bestSplit = null;
  let bestScore = -1;

  for (let s = minX + 2; s <= maxX - 1; s++) {
    const leftVals = [];
    const rightVals = [];
    for (const x of activeCols) {
      if (wallLumas[x] < 0) continue;
      if (x < s) leftVals.push(wallLumas[x]);
      else rightVals.push(wallLumas[x]);
    }
    if (leftVals.length < 2 || rightVals.length < 2) continue;
    // 平均値ベースの Otsu 群間分散で正確な明るさ段差境界(1pxズレなし)を求める
    const meanL = leftVals.reduce((a, b) => a + b, 0) / leftVals.length;
    const meanR = rightVals.reduce((a, b) => a + b, 0) / rightVals.length;
    const diff = meanL - meanR;
    if (diff < 12) continue;
    const score = (diff * diff * leftVals.length * rightVals.length) / (leftVals.length + rightVals.length);
    if (score > bestScore) {
      bestScore = score;
      bestSplit = s;
    }
  }
  return bestSplit;
}

/**
 * 幾何フォールバック用：明るさコントラストが無い（単色/空ベース等）の時の領域判定
 */
function fallbackRegionForPixel(dir, lx, ly, sw, sh, activeLeft, activeRight, bottomY) {
  const relY = bottomY >= 0 ? bottomY - ly : sh - 1 - ly;
  const span = Math.max(1, activeRight - activeLeft + 1);
  if (dir === 'SW' || dir === 'NE') return relY >= 6 ? 'roof' : 'side';
  if (dir === 'SE' || dir === 'NW') return relY >= 6 ? 'roof' : 'front';
  const split = activeLeft + Math.max(2, Math.round(span * 0.28));
  const diagRightSplit = activeLeft + Math.max(2, Math.round(span * 0.72));
  if (relY >= 6) return 'roof';
  if (dir === 'S' || dir === 'N') return lx < split ? 'front' : 'side';
  return lx < diagRightSplit ? 'side' : 'front';
}

/**
 * 1スロット分（1行×1方向）のベース画像データから明るさ基準で領域マップを生成する
 * @param {Uint8ClampedArray} data - ベース画像のRGBAデータ
 * @param {number} width
 * @param {number} height
 * @param {{dir:string, x:number, y:number, w:number, h:number, bodyH?:number}} slot
 * @param {number} rowTop - 対象行の上端Y
 * @returns {object} 解析結果
 */
export function analyzeSlotRegionsByBrightness(data, width, height, slot, rowTop = 0) {
  const dir = slot.dir;
  const sx = slot.x;
  const sy = rowTop + slot.y;
  const sw = slot.w;
  const sh = slot.h;

  const colStats = new Array(sw);
  for (let lx = 0; lx < sw; lx++) {
    const gx = sx + lx;
    let topY = -1;
    let bottomY = -1;
    const lumas = new Int16Array(sh).fill(-1);
    const bodyLumas = [];
    for (let ly = 0; ly < sh; ly++) {
      const p = readPixelLuma(data, width, height, gx, sy + ly);
      if (p.isBg || p.isShadow) continue;
      lumas[ly] = Math.round(p.luma);
      bodyLumas.push(p.luma);
      if (topY < 0) topY = ly;
      bottomY = ly;
    }
    const maxLuma = bodyLumas.length ? Math.max(...bodyLumas) : 0;
    const colH = topY >= 0 ? bottomY - topY + 1 : 0;
    // 下部5px(窓・暗色窓枠を除外)の上位分位からその列の壁面代表輝度を求める
    const bottomSlice = [];
    if (bottomY >= 0) {
      const fromY = Math.max(topY, bottomY - Math.min(4, Math.max(1, Math.floor(colH * 0.45))));
      for (let ly = fromY; ly <= bottomY; ly++) {
        if (lumas[ly] >= 55) bottomSlice.push(lumas[ly]);
      }
    }
    colStats[lx] = {
      lx,
      topY,
      bottomY,
      colH,
      maxLuma,
      wallLuma: bottomSlice.length ? quantile(bottomSlice, 0.85) : -1,
      lumas
    };
  }

  // 外周の暗い連結器・幌（高さが低い or 低輝度端列）を車体主要列から除外して境界精度を保つ
  const allNonEmpty = colStats.filter(c => c.colH > 0);
  const maxColH = allNonEmpty.length ? Math.max(...allNonEmpty.map(c => c.colH)) : 0;
  const bodyCols = [];
  for (let lx = 0; lx < sw; lx++) {
    const c = colStats[lx];
    if (c.colH <= 0) continue;
    const isOuterEdge = lx <= 1 || lx >= sw - 2;
    const isTinyDarkAppendage =
      isOuterEdge &&
      maxColH >= 6 &&
      c.maxLuma < 65 &&
      (c.colH < maxColH * 0.72 || dir === 'SW' || dir === 'NE' || dir === 'SE' || dir === 'NW');
    if (!isTinyDarkAppendage) bodyCols.push(lx);
  }

  const activeCols = bodyCols.length >= 2 ? bodyCols : allNonEmpty.map(c => c.lx);
  const activeLeft = activeCols.length ? activeCols[0] : 0;
  const activeRight = activeCols.length ? activeCols[activeCols.length - 1] : sw - 1;
  const wallLumas = colStats.map(c => c.wallLuma);

  const isDiag = dir === 'S' || dir === 'E' || dir === 'N' || dir === 'W';
  const isSideOnly = dir === 'SW' || dir === 'NE';
  const isFrontOnly = dir === 'SE' || dir === 'NW';

  const splitX = isDiag ? findDiagSplitX(wallLumas, activeCols) : null;
  const validWallLumas = activeCols.map(x => wallLumas[x]).filter(v => v >= 0);
  const lumaSpread = validWallLumas.length >= 2 ? Math.max(...validWallLumas) - Math.min(...validWallLumas) : 0;

  // 各列のベース面種別 ('front' | 'side') を確定
  const colWallType = new Array(sw).fill('none');
  const sideWallLumas = [];
  const frontWallLumas = [];

  for (const lx of activeCols) {
    let type = 'side';
    if (isSideOnly) type = 'side';
    else if (isFrontOnly) type = 'front';
    else if (splitX != null) {
      if (dir === 'S' || dir === 'N') type = lx < splitX ? 'front' : 'side';
      else type = lx < splitX ? 'side' : 'front';
    } else {
      const ratio = activeRight > activeLeft ? (lx - activeLeft) / (activeRight - activeLeft) : 0;
      if (dir === 'S' || dir === 'N') type = ratio < 0.26 ? 'front' : 'side';
      else type = ratio < 0.74 ? 'side' : 'front';
    }
    colWallType[lx] = type;
    if (wallLumas[lx] >= 0) {
      if (type === 'side') sideWallLumas.push(wallLumas[lx]);
      else frontWallLumas.push(wallLumas[lx]);
    }
  }

  const repSideLuma = sideWallLumas.length ? median(sideWallLumas) : (validWallLumas.length ? median(validWallLumas) : 130);
  const repFrontLuma = frontWallLumas.length ? median(frontWallLumas) : (validWallLumas.length ? median(validWallLumas) : 170);

  // 上端側の代表輝度から屋根らしさを測定（側面や正面とのコントラストがあるか判定）
  const roofSampleLumas = [];
  for (const lx of activeCols) {
    const c = colStats[lx];
    if (c.topY < 0) continue;
    for (let dy = 0; dy <= 1 && c.topY + dy <= c.bottomY; dy++) {
      const lv = c.lumas[c.topY + dy];
      if (lv >= 0) roofSampleLumas.push(lv);
    }
  }
  const repRoofLuma = roofSampleLumas.length ? quantile(roofSampleLumas, 0.7) : repSideLuma + 40;
  const hasRoofContrast = (repRoofLuma - Math.min(repSideLuma, repFrontLuma)) >= 14 || lumaSpread >= 12;

  // 各ピクセルの領域グリッド (sw * sh) を生成
  const regionGrid = new Array(sh);
  const bottomYByCol = new Array(sw).fill(-1);
  const roofBottomByCol = new Array(sw).fill(-1);

  for (let ly = 0; ly < sh; ly++) {
    regionGrid[ly] = new Array(sw).fill('none');
  }

  for (let lx = 0; lx < sw; lx++) {
    const c = colStats[lx];
    if (c.bottomY < 0) continue;
    const baseType = colWallType[lx] === 'none'
      ? (isFrontOnly ? 'front' : 'side')
      : colWallType[lx];

    // 列の壁面基準輝度と屋根終了Yを上端から下向きに探索
    const colBaseLuma = c.wallLuma >= 0 ? c.wallLuma : (baseType === 'front' ? repFrontLuma : repSideLuma);
    const minWallHeight = Math.min(c.colH, baseType === 'front' ? 5 : 6);
    const roofThreshold = isDiag && baseType === 'front'
      // S/N前面は明るい壁(177)＋斜め屋根境界なのでやや高い閾値・かつ下5pxは壁を優先保護
      ? Math.max(colBaseLuma + 18, repRoofLuma - 18)
      : colBaseLuma + Math.max(18, Math.min(34, (repRoofLuma - colBaseLuma) * 0.48));

    let roofEnd = c.topY - 1;
    if (hasRoofContrast) {
      // 上端から下に向かって、屋根輝度帯が続く限り屋根として記録（下端付近の壁高さ最低5pxは侵食しない）
      const maxRoofBottom = c.bottomY - minWallHeight;
      for (let ly = c.topY; ly <= maxRoofBottom; ly++) {
        const lv = c.lumas[ly];
        if (lv < 0) break;
        if (lv >= roofThreshold) {
          roofEnd = ly;
        } else {
          // 1pxの屋根端陰影の直下に再度屋根があるケースを考慮し、次の行も確認
          const nextLv = ly + 1 <= maxRoofBottom ? c.lumas[ly + 1] : -1;
          if (nextLv >= roofThreshold && lv >= colBaseLuma + 8) {
            roofEnd = ly;
          } else {
            break;
          }
        }
      }
      // S/N 左端(正面角)は上部1〜2pxに屋根角が接するケースを補完
      if (roofEnd < c.topY && maxRoofBottom >= c.topY && isDiag && c.colH >= 7) {
        roofEnd = maxRoofBottom;
      }
    }

    bottomYByCol[lx] = colWallType[lx] !== 'none' ? c.bottomY : -1;
    roofBottomByCol[lx] = roofEnd;

    for (let ly = c.topY; ly <= c.bottomY; ly++) {
      if (c.lumas[ly] < 0) continue;
      if (colWallType[lx] === 'none') {
        regionGrid[ly][lx] = 'none';
      } else if (!hasRoofContrast) {
        regionGrid[ly][lx] = fallbackRegionForPixel(dir, lx, ly, sw, sh, activeLeft, activeRight, c.bottomY);
      } else {
        regionGrid[ly][lx] = ly <= roofEnd ? 'roof' : baseType;
      }
    }
  }

  const sideCols = activeCols.filter(x => colWallType[x] === 'side');
  const frontCols = activeCols.filter(x => colWallType[x] === 'front');

  return {
    dir,
    sx,
    sy,
    sw,
    sh,
    splitX,
    sideCols,
    frontCols,
    activeCols,
    bottomYByCol,
    roofBottomByCol,
    regionGrid,
    metrics: {
      repSideLuma: Math.round(repSideLuma),
      repFrontLuma: Math.round(repFrontLuma),
      repRoofLuma: Math.round(repRoofLuma),
      hasBrightnessBoundary: Boolean(hasRoofContrast || splitX != null)
    }
  };
}

/**
 * 1行全体の全方向スロットを明るさ基準で解析して Map<dir, analysis> を返す
 */
export function analyzeAllRegionsForRow(data, width, height, layoutInfo, rowIndex = 0) {
  if (!layoutInfo || !layoutInfo.rects) return new Map();
  const rowTop = (rowIndex || 0) * layoutInfo.rowStep;
  const map = new Map();
  for (const slot of layoutInfo.rects) {
    map.set(slot.dir, analyzeSlotRegionsByBrightness(data, width, height, slot, rowTop));
  }
  return map;
}

/**
 * 解析済みスロット内で前面側（車両先頭方向基準）から見た側面列インデックス一覧を返す
 * S/W/SWは左→右、E/N/NEは右→左が前後基準（4方向時のN/W側面前後反転に対応）
 */
export function getOrderedSideColsFromFront(slotAnalysis) {
  const cols = slotAnalysis?.sideCols || [];
  if (!cols.length) return [];
  const d = slotAnalysis.dir;
  if (d === 'E' || d === 'N' || d === 'NE') return [...cols].reverse();
  return [...cols];
}

/**
 * 指定された列群（sideCols内での相対位置/比率）と底面からの高さ配列から描画ピクセル座標を計算する
 * 窓：底面から4px, 5px目 / 扉：底面から1〜5px目
 * @param {object} slotAnalysis
 * @param {object} opts
 * @returns {Array<{gx:number, gy:number, lx:number, ly:number, heightFromBottom:number, region:string}>}
 */
export function planSidePixelsFromBottom(slotAnalysis, opts = {}) {
  const orderedCols = getOrderedSideColsFromFront(slotAnalysis);
  if (!orderedCols.length) return [];

  const targetLocalXs = new Set();
  if (Array.isArray(opts.sideCols)) {
    for (const idx of opts.sideCols) {
      const i = Math.round(idx);
      if (i >= 0 && i < orderedCols.length) targetLocalXs.add(orderedCols[i]);
    }
  }
  if (Array.isArray(opts.sideRatios)) {
    const maxI = orderedCols.length - 1;
    for (const r of opts.sideRatios) {
      const clamped = Math.max(0, Math.min(1, Number(r) || 0));
      const baseI = Math.round(clamped * maxI);
      const colSpan = Math.max(1, Math.round(opts.colSpan || 1));
      for (let d = 0; d < colSpan; d++) {
        const i = Math.min(maxI, baseI + d);
        targetLocalXs.add(orderedCols[i]);
      }
    }
  }
  if (targetLocalXs.size === 0 && opts.allSideCols) {
    for (const lx of orderedCols) targetLocalXs.add(lx);
  }

  const heights = Array.isArray(opts.heightsFromBottom) && opts.heightsFromBottom.length
    ? opts.heightsFromBottom
    : [4, 5];

  const out = [];
  for (const lx of targetLocalXs) {
    const bottomY = slotAnalysis.bottomYByCol[lx];
    if (bottomY < 0) continue;
    for (const hPx of heights) {
      const ly = bottomY - (Math.round(hPx) - 1);
      if (ly < 0 || ly >= slotAnalysis.sh) continue;
      const reg = slotAnalysis.regionGrid[ly]?.[lx] || 'none';
      if (reg === 'none') continue;
      if (opts.onlySideRegion !== false && reg !== 'side') continue;
      out.push({
        gx: slotAnalysis.sx + lx,
        gy: slotAnalysis.sy + ly,
        lx,
        ly,
        heightFromBottom: Math.round(hPx),
        region: reg
      });
    }
  }
  return out;
}
