// 車両テンプレート画像のパレット最近傍色置換ヘルパー（R=G=B画素は生成グレースケール色を優先選択）
import { hexToInt, parseHexColor } from './color-utils.js';

function toOpaqueRgbList(hexes) {
  if (!Array.isArray(hexes)) return [];
  return hexes
    .map((h) => {
      const [r, g, b, a] = parseHexColor(h);
      return a > 0 ? [r, g, b] : null;
    })
    .filter(Boolean);
}

function findNearestRgb(r, g, b, candidates) {
  let bestDist = Infinity;
  let best = candidates[0];
  for (let j = 0; j < candidates.length; j++) {
    const p = candidates[j];
    const dr = r - p[0];
    const dg = g - p[1];
    const db = b - p[2];
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
      if (dist === 0) break;
    }
  }
  return best;
}

// ベース画像の各ピクセル（SpecialColor・#E7FFFF・区切り色を除く）を指定パレットの最近傍色に置換する
// R=G=B の無彩色ピクセルは grayscalePalette（生成したグレースケール色）の中から近似色を選ぶ
export function quantizeCanvasToPalette(canvas, paletteHexes = [], {
  specialColors = null,
  separatorColor = '#000000',
  grayscalePalette = null
} = {}) {
  if (!canvas || !Array.isArray(paletteHexes) || paletteHexes.length === 0) return canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.getImageData !== 'function' || typeof ctx.putImageData !== 'function') return canvas;

  const paletteRgb = toOpaqueRgbList(paletteHexes);
  if (paletteRgb.length === 0) return canvas;

  const explicitGrayRgb = toOpaqueRgbList(grayscalePalette);
  const grayscaleRgb = explicitGrayRgb.length > 0
    ? explicitGrayRgb
    : paletteRgb.filter(([r, g, b]) => r === g && g === b);

  const excludedInts = new Set([0xE7FFFF]);
  if (separatorColor) excludedInts.add(hexToInt(separatorColor));
  if (specialColors) {
    specialColors.forEach((h) => excludedInts.add(hexToInt(h)));
  }

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  const cache = new Map();
  let changed = false;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    if (excludedInts.has(key)) continue;

    let nearest = cache.get(key);
    if (!nearest) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const isGray = r === g && g === b;
      const candidates = (isGray && grayscaleRgb.length > 0) ? grayscaleRgb : paletteRgb;
      nearest = findNearestRgb(r, g, b, candidates);
      cache.set(key, nearest);
    }

    if (d[i] !== nearest[0] || d[i + 1] !== nearest[1] || d[i + 2] !== nearest[2]) {
      d[i] = nearest[0];
      d[i + 1] = nearest[1];
      d[i + 2] = nearest[2];
      changed = true;
    }
  }

  if (changed) ctx.putImageData(imgData, 0, 0);
  return canvas;
}
