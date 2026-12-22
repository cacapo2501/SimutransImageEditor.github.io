// Simutrans 鉄道車両（pak64基準）の8方向スロット検出・正面/側面/屋根判定・対称反転＆影差分計算モジュール
import { detectPak128SheetLayout } from './pak128-vehicle-layout.js';
import { getStandardDirectionRects, getCompressedDirectionRects } from './vehicle-layout.js';
import { getRowSpecAtY, detectCompressedRowSpecs, detectStandardRowSpecs } from './vehicle-row-layout.js';
import { findCompressedSpecByWidth, inferVehicleLengthFromName } from './vehicle-template-builder.js';
import { hexToInt, hexToRgb, rgbToHex } from './color-utils.js';
import { drawVehicleRegionGuideOverlay as renderVehicleGuideOverlay } from './paint-vehicle-guide-overlay.js';

export const WINDOW_S_HEX = '#57656F';
export const WINDOW_E_HEX = '#4D4D4D';
export const BASE_WINDOW_S_HEX = '#56656F';
export const BASE_WINDOW_E_HEX = '#4C4D4D';
const WINDOW_S_RGB = [87, 101, 111];
const WINDOW_E_RGB = [77, 77, 77];
const BASE_WINDOW_S_RGB = [86, 101, 111];
const BASE_WINDOW_E_RGB = [76, 77, 77];

export const TWO_WAY_MIRROR_PARTNERS = {
  S: 'E',
  E: 'S',
  N: 'W',
  W: 'N',
  SW: 'NE',
  NE: 'SW',
  SE: 'NW',
  NW: 'SE'
};

export const VEHICLE_MIRROR_GROUPS = {
  off: [],
  '2way': ['S', 'E', 'SE', 'SW', 'N', 'W', 'NW', 'NE'],
  'S-E': ['S', 'E'],
  'N-W': ['N', 'W'],
  'SW-NE': ['SW', 'NE'],
  'SE-NW': ['SE', 'NW'],
  'S-E-N-W': ['S', 'E', 'N', 'W'],
  ALL: ['S', 'E', 'SE', 'SW', 'N', 'W', 'NW', 'NE']
};

// キャンバス寸法・ベース名（＋任意の画素データ）から車両シートのレイアウト・行別仕様を判定する
export function detectVehicleSheetLayout(width, height, baseName = '', overrideLen = 'auto', imgData = null) {
  const w = Math.max(1, parseInt(width, 10) || 1);
  const h = Math.max(1, parseInt(height, 10) || 1);
  const forcedLen = overrideLen !== 'auto' && overrideLen ? parseInt(overrideLen, 10) : null;
  const attachRowSpecs = (base) => {
    if (!base || !imgData || forcedLen) return base;
    const specs = base.layout === 'compressed'
      ? detectCompressedRowSpecs(imgData, base.pakSize, base.len)
      : detectStandardRowSpecs(imgData, base.pakSize, base.len);
    if (Array.isArray(specs) && specs.length > 0) {
      base.rowSpecs = specs;
      base.rows = specs.length;
      base.len = specs[0].len;
      base.rowHeight = specs[0].rowHeight;
      base.rowStep = specs[0].rowStep;
      base.rects = specs[0].rects;
      base.isMixedLengths = new Set(specs.map(s => s.len)).size > 1;
    }
    return base;
  };

  const p128 = detectPak128SheetLayout(w, h, baseName, forcedLen, inferVehicleLengthFromName);
  if (p128) return attachRowSpecs(p128);
  if (w === 512 && h >= 64 && h % 64 === 0) {
    const len = forcedLen || inferVehicleLengthFromName(baseName) || 8;
    return attachRowSpecs({ layout: 'standard', pakSize: 'pak64', len, rows: Math.max(1, Math.floor(h / 64)), rowHeight: 64, rowStep: 64, rects: getStandardDirectionRects(len) });
  }
  const spec = findCompressedSpecByWidth(w);
  if (spec) {
    const len = forcedLen || spec.length;
    const unitH = spec.unitH;
    return attachRowSpecs({ layout: 'compressed', pakSize: 'pak64', len, rows: Math.max(1, Math.floor((h + 1) / (unitH + 1))), rowHeight: unitH, rowStep: unitH + 1, rects: getCompressedDirectionRects(len) });
  }
  return null;
}

// pak64 車両の簡易面分類（front=正面[赤], side=側面[青], roof=屋根[緑]）を返す（変形許容のため参考・強制判定用）
export function classifyVehicleRegion(dir, lx, ly, slot, len = 8) {
  const w = slot.w;
  const h = slot.bodyH || slot.h;
  if (lx < 0 || lx >= w || ly < 0 || ly >= h) return null;

  if (dir === 'SE' || dir === 'NW') {
    const splitY = Math.max(4, h - 9);
    return ly < splitY ? 'roof' : 'front';
  }
  if (dir === 'SW' || dir === 'NE') {
    const splitY = Math.floor(h / 2);
    return ly < splitY ? 'roof' : 'side';
  }

  // S, E, N, W（斜め方向）：E/W は左右反転して S/N と同じ座標系で判定する
  const isMirrored = dir === 'E' || dir === 'W';
  const rx = isMirrored ? (w - 1 - lx) : lx;
  const hd = 12 + len;
  const frontW = Math.min(6, Math.max(3, Math.floor(w / 3)));

  if (rx < frontW) {
    const roofEnd = (hd - 9) + Math.floor(rx / 2);
    return ly < roofEnd ? 'roof' : 'front';
  }
  const roofEnd = (hd - 8) - Math.floor((rx - frontW) / 2);
  return ly <= roofEnd ? 'roof' : 'side';
}

// 面向きに応じた窓色(sRgb/eRgbペア)を返す共通ヘルパー
function resolveWindowFaceRgb(dir, region, sRgb, eRgb) {
  if (dir === 'SW' || dir === 'NE') return [...sRgb];
  if (dir === 'SE' || dir === 'NW') return [...sRgb];
  const isEW = dir === 'E' || dir === 'W';
  if (region === 'front') {
    return isEW ? [...eRgb] : [...sRgb];
  }
  if (region === 'side') {
    return isEW ? [...sRgb] : [...eRgb];
  }
  return null;
}

// 面ガイドに応じた窓特殊色（S向き面=#57656F / E向き面=#4D4D4D）を返す
export function getWindowRgbForFace(dir, region) {
  return resolveWindowFaceRgb(dir, region, WINDOW_S_RGB, WINDOW_E_RGB);
}

function isHorizontalMirrorPair(dirA, dirB) {
  const sn = dirA === 'S' || dirA === 'N';
  const ew = dirA === 'E' || dirA === 'W';
  const bSn = dirB === 'S' || dirB === 'N';
  const bEw = dirB === 'E' || dirB === 'W';
  if ((sn && bEw) || (ew && bSn)) return true;
  if ((dirA === 'SW' && dirB === 'NE') || (dirA === 'NE' && dirB === 'SW')) return true;
  return false;
}

// 斜め面(S/E/N/W)の側面X範囲と列別底面Yを取得（明るさマップ優先＋幾何フォールバック）
function getDiagSideSpanAndBottom(dir, slot, rowMap) {
  const a = rowMap?.get(dir);
  const frontW = Math.max(2, Math.round(slot.w * 0.28));
  const fallbackMin = (dir === 'S' || dir === 'N') ? frontW : 0;
  const fallbackMax = (dir === 'S' || dir === 'N') ? (slot.w - 1) : Math.max(0, slot.w - 1 - frontW);
  const hasReal = a && Array.isArray(a.sideCols) && a.sideCols.length >= 2;
  const minX = hasReal ? a.sideCols[0] : fallbackMin;
  const maxX = hasReal ? a.sideCols[a.sideCols.length - 1] : fallbackMax;
  const baseBot = (slot.bodyH || slot.h) - 2;

  const getBot = (col) => {
    if (a?.bottomYByCol && a.bottomYByCol[col] >= 0) return a.bottomYByCol[col];
    const distFromFront = (dir === 'S' || dir === 'N') ? Math.max(0, col - minX) : Math.max(0, maxX - col);
    return baseBot - Math.floor(distFromFront / 2);
  };
  return { minX, maxX, span: Math.max(1, maxX - minX + 1), getBot };
}

// 4方向同時編集・側面編集時の前後反転(S/EとN/Wで前後対向)座標を算出する
function computeFourWaySideReversedCoord(srcDir, dstDir, lx, ly, srcSlot, dstSlot, rowMap) {
  const srcSpan = getDiagSideSpanAndBottom(srcDir, srcSlot, rowMap);
  const dstSpan = getDiagSideSpanAndBottom(dstDir, dstSlot, rowMap);
  // S/W は左→右が正面基準、E/N は右→左が正面基準（4方向時は N, W が前後反転）
  const u = (srcDir === 'S' || srcDir === 'W') ? (lx - srcSpan.minX) : (srcSpan.maxX - lx);
  const uRatio = srcSpan.span > 1 ? Math.max(0, Math.min(1, u / (srcSpan.span - 1))) : 0;
  const dstOff = dstSpan.span > 1 ? Math.round(uRatio * (dstSpan.span - 1)) : 0;
  const txLx = (dstDir === 'S' || dstDir === 'W') ? (dstSpan.minX + dstOff) : (dstSpan.maxX - dstOff);
  const deltaY = dstSpan.getBot(txLx) - srcSpan.getBot(lx);
  return { txLx, targetLy: ly + deltaY };
}

// 座標 (px, py) がどの方向スロット・行に属するか特定し、同時編集先ピクセル一覧を返す
export function computeMirrorTargets(layoutInfo, px, py, mode, { width, height, seNwFlip = false, rowMaps = null } = {}) {
  if (!layoutInfo || !mode || mode === 'off') return null;
  const group = VEHICLE_MIRROR_GROUPS[mode];
  if (!group || group.length < 2) return null;

  const rs = getRowSpecAtY(layoutInfo, py);
  if (!rs) return null;
  const row = rs.rowIndex;
  const rowTop = rs.y;
  const localRowY = py - rowTop;
  const rowRects = rs.rects || layoutInfo.rects;
  const rowH = rs.rowHeight || layoutInfo.rowHeight;
  const rowLen = rs.len || layoutInfo.len;
  let srcSlot = null, lx = 0, ly = 0;

  for (const r of rowRects) {
    if (!group.includes(r.dir) || px < r.x || px >= r.x + r.w) continue;
    if (layoutInfo.layout === 'compressed') {
      if (localRowY >= 0 && localRowY < r.h) { srcSlot = r; lx = px - r.x; ly = localRowY; break; }
    } else {
      const minY = Math.max(0, r.y - 10), maxY = Math.min(rowH - 1, r.y + r.h + 6);
      if (localRowY >= minY && localRowY <= maxY) { srcSlot = r; lx = px - r.x; ly = localRowY - r.y; break; }
    }
  }
  if (!srcSlot) return null;

  const rowMap = rowMaps?.get(row) || null;
  const gridReg = rowMap?.get(srcSlot.dir)?.regionGrid?.[ly]?.[lx];
  const effSrcRegion = (gridReg && gridReg !== 'none') ? gridReg : classifyVehicleRegion(srcSlot.dir, lx, ly, srcSlot, rowLen);
  const useSideReverse = mode === 'S-E-N-W' && effSrcRegion === 'side';
  const targetDirs = mode === '2way' ? (TWO_WAY_MIRROR_PARTNERS[srcSlot.dir] ? [TWO_WAY_MIRROR_PARTNERS[srcSlot.dir]] : []) : group;

  const targets = [];
  for (const dstDir of targetDirs) {
    if (dstDir === srcSlot.dir) continue;
    const dstSlot = rowRects.find(r => r.dir === dstDir);
    if (!dstSlot) continue;
    let txLx, targetLy;
    const flipH = (dstDir === 'SE' || dstDir === 'NW') ? Boolean(seNwFlip) : isHorizontalMirrorPair(srcSlot.dir, dstDir);
    if (useSideReverse) ({ txLx, targetLy } = computeFourWaySideReversedCoord(srcSlot.dir, dstDir, lx, ly, srcSlot, dstSlot, rowMap));
    else { txLx = flipH ? (dstSlot.w - 1 - lx) : lx; targetLy = ly; }
    const tx = dstSlot.x + txLx;
    const ty = layoutInfo.layout === 'compressed' ? (rowTop + targetLy) : (rowTop + dstSlot.y + targetLy);
    if (tx < 0 || tx >= width || ty < 0 || ty >= height) continue;
    if (layoutInfo.layout === 'compressed' && (targetLy < 0 || targetLy >= dstSlot.h)) continue;
    if (layoutInfo.layout === 'standard' && (ty - rowTop < 0 || ty - rowTop >= rowH)) continue;
    const swapWindowColors = isHorizontalMirrorPair(srcSlot.dir, dstDir) && srcSlot.dir !== 'SW' && srcSlot.dir !== 'NE';
    targets.push({ dir: dstDir, x: tx, y: ty, lx: txLx, ly: targetLy, flipH, swapWindowColors, srcSlot, dstSlot });
  }
  return { row, srcDir: srcSlot.dir, srcSlot, lx, ly, targets };
}

function isSameRgb(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function isGrayRgb(rgba) {
  return Boolean(rgba) && rgba[0] === rgba[1] && rgba[1] === rgba[2];
}

function isBgRgb(rgba) {
  return rgba[3] === 0 || (rgba[0] === 231 && rgba[1] === 255 && rgba[2] === 255);
}

function findWindowPairMatch(rgba) {
  if (isSameRgb(rgba, WINDOW_S_RGB)) return { isS: true, sRgb: WINDOW_S_RGB, eRgb: WINDOW_E_RGB };
  if (isSameRgb(rgba, WINDOW_E_RGB)) return { isS: false, sRgb: WINDOW_S_RGB, eRgb: WINDOW_E_RGB };
  if (isSameRgb(rgba, BASE_WINDOW_S_RGB)) return { isS: true, sRgb: BASE_WINDOW_S_RGB, eRgb: BASE_WINDOW_E_RGB };
  if (isSameRgb(rgba, BASE_WINDOW_E_RGB)) return { isS: false, sRgb: BASE_WINDOW_S_RGB, eRgb: BASE_WINDOW_E_RGB };
  return null;
}

function avoidSpecialCollision(r, g, b, specialInts) {
  const keepGray = r === g && g === b;
  let cr = r;
  let cg = g;
  let cb = b;
  let rgbInt = (cr << 16) | (cg << 8) | cb;
  let guard = 0;
  while (specialInts.has(rgbInt) && guard < 12) {
    const next = cr > 0 ? cr - 1 : cr + 1;
    cr = next;
    if (keepGray) {
      cg = next;
      cb = next;
    }
    rgbInt = (cr << 16) | (cg << 8) | cb;
    guard++;
  }
  return [cr, cg, cb];
}

// ソース側の色と反転前ベース壁色の差分・窓色変換ルールから、ミラー先の描画RGBAを算出する
export function computeMirroredPixelColor({
  drawRgba,
  srcBaseRgba,
  dstBaseRgba,
  srcDir,
  dstDir,
  srcRegion,
  dstRegion,
  swapWindowColors = false,
  windowMode = 'swap',
  shadowMode = 'wall_diff',
  shadowStrengthPct = 100,
  avoidSpecial = true,
  specialColors = null,
  sameColor = false
}) {
  const [r, g, b, a] = drawRgba;
  if (sameColor || a === 0 || (r === 231 && g === 255 && b === 255)) {
    return [r, g, b, a];
  }

  // 窓色ペア（特殊色 #57656F⇔#4D4D4D および ベース窓色 #56656F⇔#4C4D4D）の反転・面強制
  const winPair = findWindowPairMatch(drawRgba);
  if (winPair) {
    if (windowMode === 'region_force') {
      const forced = resolveWindowFaceRgb(dstDir, dstRegion, winPair.sRgb, winPair.eRgb);
      if (forced) return [forced[0], forced[1], forced[2], a];
    } else if (windowMode === 'swap' && swapWindowColors) {
      const swapped = winPair.isS ? winPair.eRgb : winPair.sRgb;
      return [swapped[0], swapped[1], swapped[2], a];
    }
    return [r, g, b, a];
  }

  // グレースケール(R=G=B)以外の色は壁色差分による加減算を行わず使用中の色でそのまま置き換える
  if (!isGrayRgb(drawRgba)) {
    return [r, g, b, a];
  }

  const specialInts = new Set([0xE7FFFF]);
  if (specialColors) {
    specialColors.forEach(c => specialInts.add(hexToInt(c)));
  }
  const drawInt = (r << 16) | (g << 8) | b;
  if (specialInts.has(drawInt)) {
    return [r, g, b, a];
  }

  if (
    shadowMode === 'wall_diff'
    && srcBaseRgba && dstBaseRgba
    && !isBgRgb(srcBaseRgba) && !isBgRgb(dstBaseRgba)
    && isGrayRgb(srcBaseRgba) && isGrayRgb(dstBaseRgba)
  ) {
    const srcInt = (srcBaseRgba[0] << 16) | (srcBaseRgba[1] << 8) | srcBaseRgba[2];
    const dstInt = (dstBaseRgba[0] << 16) | (dstBaseRgba[1] << 8) | dstBaseRgba[2];
    if (!specialInts.has(srcInt) && !specialInts.has(dstInt)) {
      const rawPct = Number(shadowStrengthPct);
      const pct = Number.isFinite(rawPct) ? rawPct : 100;
      const scale = Math.max(0, Math.min(2.5, pct / 100));
      let tr = Math.max(0, Math.min(255, Math.round(dstBaseRgba[0] + (r - srcBaseRgba[0]) * scale)));
      let tg = Math.max(0, Math.min(255, Math.round(dstBaseRgba[1] + (g - srcBaseRgba[1]) * scale)));
      let tb = Math.max(0, Math.min(255, Math.round(dstBaseRgba[2] + (b - srcBaseRgba[2]) * scale)));
      if (avoidSpecial) {
        [tr, tg, tb] = avoidSpecialCollision(tr, tg, tb, specialInts);
      }
      return [tr, tg, tb, a];
    }
  }

  return [r, g, b, a];
}

// 面向き強制モード時にソース側ピクセルの色を補正する
export function resolveSourceRegionColor(drawRgba, dir, region, windowMode = 'swap', sameColor = false) {
  if (sameColor || windowMode !== 'region_force') return drawRgba;
  const winPair = findWindowPairMatch(drawRgba);
  if (!winPair) return drawRgba;
  const forced = resolveWindowFaceRgb(dir, region, winPair.sRgb, winPair.eRgb);
  return forced ? [forced[0], forced[1], forced[2], drawRgba[3]] : drawRgba;
}

// オーバーレイキャンバスに正面(赤)・側面(青)・屋根(緑)の目安ガイドを描画する
export function drawVehicleRegionGuideOverlay(oCtx, layoutInfo, opts = {}) {
  renderVehicleGuideOverlay(oCtx, layoutInfo, { ...opts, classifyFallback: classifyVehicleRegion });
}
