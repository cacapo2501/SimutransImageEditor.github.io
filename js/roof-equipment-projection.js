// 鉄道車両屋上機器の 3D 空間 (u, v, z) から 8方向テンプレート屋根面への投影・座標計算モジュール
import { getCompressedUnitSize, parseVehicleLength } from './vehicle-layout.js';
import {
  projectPak128RoofPoint,
  getPak128DirectionRectsMap,
  getMaxRoofEquipHeight
} from './roof-equipment-pak128.js';

export { getMaxRoofEquipHeight };

export const ROOF_DIRS_8 = ['S', 'E', 'SE', 'SW', 'N', 'W', 'NW', 'NE'];
export const DEFAULT_ROOF_OFFSET_Y = -0.4;

// 屋上面オフセット値(px)を安全に正規化する（未指定時は -0.4px、明示 0.0 は維持）
export function resolveRoofOffsetY(rawVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '') return DEFAULT_ROOF_OFFSET_Y;
  const num = Number(rawVal);
  return Number.isFinite(num) ? Math.max(-4.0, Math.min(4.0, num)) : DEFAULT_ROOF_OFFSET_Y;
}

// 車両長(1〜32)に応じた 8方向スロット矩形 (pak64 / pak128, 標準 または 圧縮配置) を返す
export function getVehicleDirectionRects(rawLength, layoutMode = 'standard', pakSize = 'pak64') {
  const len = parseVehicleLength(rawLength);
  if (pakSize === 'pak128') return getPak128DirectionRectsMap(len, layoutMode);
  const wd = 2 * len + 5;
  const hd = 12 + len;
  const wv = 8;
  const hv = 10 + Math.ceil((len * 2 * 724) / 1024);
  const wh = Math.ceil((4 * 724 / 1024) * len);
  const hh = 14;

  if (layoutMode === 'compressed') {
    const dims = [
      ['S', wd, hd], ['E', wd, hd], ['SE', wv, hv], ['SW', wh, hh],
      ['N', wd, hd], ['W', wd, hd], ['NW', wv, hv], ['NE', wh, hh]
    ];
    let cx = 0;
    const map = {};
    dims.forEach(([dir, w, h]) => {
      map[dir] = { dir, x: cx, y: 0, w, h };
      cx += w + 1;
    });
    const unit = getCompressedUnitSize(len);
    return { length: len, outW: unit.w, outH: unit.h, rects: map };
  }

  return {
    length: len,
    outW: 512,
    outH: 64,
    rects: {
      S:  { dir: 'S',  x: 26,       y: 50 - hd, w: wd, h: hd },
      E:  { dir: 'E',  x: 102 - wd, y: 50 - hd, w: wd, h: hd },
      SE: { dir: 'SE', x: 156,      y: 51 - hv, w: wv, h: hv },
      SW: { dir: 'SW', x: 212,      y: 35,      w: wh, h: hh },
      N:  { dir: 'N',  x: 303 - wd, y: 30,      w: wd, h: hd },
      W:  { dir: 'W',  x: 337,      y: 30,      w: wd, h: hd },
      NW: { dir: 'NW', x: 412,      y: 29,      w: wv, h: hv },
      NE: { dir: 'NE', x: 492 - wh, y: 35,      w: wh, h: hh }
    }
  };
}

// 屋根ローカル 3D 座標 (u∈[-0.5,0.5]右, v∈[-0.5,0.5]前, z∈[0,maxH]上) を各方向のスクリーン座標と深度へ投影する
// 各方向グループ (S/E/N/W, SE/NW, SW/NE) ごとにテンプレートの緑(屋根)領域へぴったり一致する長さと幅を使用する
export function projectRoofPoint(dirName, u, v, z, length, rect, roofOffsetY = DEFAULT_ROOF_OFFSET_Y, pakSize = 'pak64') {
  const baseOffset = resolveRoofOffsetY(roofOffsetY);
  if (pakSize === 'pak128') {
    return projectPak128RoofPoint(dirName, u, v, z, length, rect, baseOffset);
  }
  const { x: rx, y: ry, w: rw, h: rh } = rect;
  const len = Math.max(1, Number(length) || 8);

  if (dirName === 'S' || dirName === 'N') {
    // 斜め4方向: 屋根長辺(2:1)と車幅辺(6.0×2.0)をテンプレート緑領域の4隅へ一致させる
    const L_dx = Math.max(1.0, 2.0 * len - 1.4);
    const L_dy = Math.max(0.5, len - 0.7);
    const W_dx = 6.0;
    const W_dy = 2.0;
    const cx = rx + rw * 0.5;
    const cy = ry + 4.4 + len * 0.5 + baseOffset;
    const sign = dirName === 'S' ? 1.0 : -1.0;
    return {
      x: cx + sign * (-v * L_dx - u * W_dx),
      y: cy + sign * (v * L_dy - u * W_dy) - z,
      depth: sign * (v * 10.0 - u * 5.0) + z * 0.25
    };
  }

  if (dirName === 'E' || dirName === 'W') {
    const L_dx = Math.max(1.0, 2.0 * len - 1.4);
    const L_dy = Math.max(0.5, len - 0.7);
    const W_dx = 6.0;
    const W_dy = 2.0;
    const cx = rx + rw * 0.5;
    const cy = ry + 4.4 + len * 0.5 + baseOffset;
    const sign = dirName === 'E' ? 1.0 : -1.0;
    return {
      x: cx + sign * (v * L_dx - u * W_dx),
      y: cy + sign * (v * L_dy + u * W_dy) - z,
      depth: sign * (v * 10.0 + u * 5.0) + z * 0.25
    };
  }

  if (dirName === 'SE' || dirName === 'NW') {
    // 縦向き(SE/NW): 8px全幅(0..7)および縦屋根範囲(y=2..rh-8)に一致させる
    const cx = rx + rw * 0.5;
    const roofBackY = ry + 2.5;
    const roofFrontY = ry + Math.max(6.5, rh - 7.7);
    const roofLenV = Math.max(4.0, roofFrontY - roofBackY);
    const cy = (roofBackY + roofFrontY) * 0.5 + baseOffset;
    const sign = dirName === 'SE' ? 1.0 : -1.0;
    return {
      x: cx + sign * (-u * 7.8),
      y: cy + sign * (v * roofLenV) - z,
      depth: sign * (v * 10.0 - u * 2.0) + z * 0.25
    };
  }

  // 横向き(SW/NE): 左右1px余白を除く全幅(rw-2)および縦5px屋根(y=2..6)に一致させる
  const cx = rx + rw * 0.5;
  const cy = ry + 4.9 + baseOffset;
  const roofLenH = Math.max(4.0, rw - 2.0);
  const roofWidthV = 4.8;
  const sign = dirName === 'SW' ? 1.0 : -1.0;
  return {
    x: cx + sign * (-v * roofLenH),
    y: cy + sign * (-u * roofWidthV) - z,
    depth: sign * (-u * 10.0 - v * 0.5) + z * 0.25
  };
}

// 入力グリッド座標 (ix∈[0..19], iy∈[0..10*len-1]) のセル四隅の正規化座標を返す
export function getCellUVBounds(ix, iy, gridW, gridH) {
  const u0 = ix / gridW - 0.5;
  const u1 = (ix + 1) / gridW - 0.5;
  const v1 = 0.5 - iy / gridH;       // iy が小さいほど前方 (+v)
  const v0 = 0.5 - (iy + 1) / gridH; // iy+1 が後方 (-v)
  return { u0, u1, v0, v1 };
}

// RGB色へ立体陰影係数 (top=1.0, lightSide=0.86, darkSide=0.66) を適用する（背景色衝突も回避）
export function shadeRgbColor(rgb, factor = 1.0) {
  let r = Math.max(0, Math.min(255, Math.round(rgb[0] * factor)));
  let g = Math.max(0, Math.min(255, Math.round(rgb[1] * factor)));
  let b = Math.max(0, Math.min(255, Math.round(rgb[2] * factor)));
  // #E7FFFF と完全一致した場合は誤透過を防ぐため R を1だけずらす
  if (r === 231 && g === 255 && b === 255) r = 230;
  return [r, g, b];
}

// 3D光影強度(0.5〜2.5)に応じた天面の明暗（高さハイライト＋凹み影）を計算する
export function computeTopShadeFactor(zTop, maxNeighborZ, strength = 1.0, maxHeightPx = 4.0) {
  const s = Math.max(0.0, Math.min(3.0, Number(strength) || 1.0));
  const denom = Math.max(0.1, Number(maxHeightPx) || 4.0);
  const highlight = 1.0 + (s - 1.0) * 0.14 + Math.max(0, (zTop / denom) * 0.08 * (s - 0.8));
  const occDiff = maxNeighborZ > zTop ? Math.min(1.0, (maxNeighborZ - zTop) / 1.2) : 0;
  const aoShadow = occDiff * 0.18 * s;
  return Math.max(0.55, Math.min(1.35, highlight - aoShadow));
}

// 3D光影強度(0.5〜2.5)に応じた側面の影の強さを計算する
export function computeSideShadeFactor(baseFactor, strength = 1.0) {
  const s = Math.max(0.0, Math.min(3.0, Number(strength) || 1.0));
  return Math.max(0.22, Math.min(1.0, 1.0 - (1.0 - baseFactor) * s));
}

// 各方向で手前に見える側面 (front:+v, back:-v, right:+u, left:-u) とその明暗係数を返す
export function getVisibleSideFacesForDir(dirName) {
  switch (dirName) {
    case 'S':
      return [
        { face: 'front', factor: 0.86 }, // 南面相当 (左下側)
        { face: 'left',  factor: 0.66 }  // 東面相当 (右下側)
      ];
    case 'E':
      return [
        { face: 'right', factor: 0.86 }, // 南面相当 (左下側)
        { face: 'front', factor: 0.66 }  // 東面相当 (右下側)
      ];
    case 'N':
      return [
        { face: 'back',  factor: 0.86 },
        { face: 'right', factor: 0.66 }
      ];
    case 'W':
      return [
        { face: 'left',  factor: 0.86 },
        { face: 'back',  factor: 0.66 }
      ];
    case 'SE':
      return [
        { face: 'front', factor: 0.82 },
        { face: 'left',  factor: 0.68 }
      ];
    case 'NW':
      return [
        { face: 'back',  factor: 0.82 },
        { face: 'right', factor: 0.68 }
      ];
    case 'SW':
      return [
        { face: 'left',  factor: 0.82 },
        { face: 'front', factor: 0.72 },
        { face: 'back',  factor: 0.72 }
      ];
    case 'NE':
    default:
      return [
        { face: 'right', factor: 0.82 },
        { face: 'front', factor: 0.72 },
        { face: 'back',  factor: 0.72 }
      ];
  }
}
