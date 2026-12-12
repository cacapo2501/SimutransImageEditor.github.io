// 3D屋上機器プレビュー用：ベース画像＋マスク画像下敷き生成＆保護ぼかし適用ヘルパー
import { RenderEngine } from './render-engine.js';
import { applyProtectedBlur } from './transform.js';
import { hexToInt } from './color-utils.js';

/** ぼかし・屋上レイヤー適用前の「ベース画像＋マスク画像」キャンバスを生成する */
export function buildBaseMaskUnderlayCanvas(app, createCanvas = null) {
  if (!app?.baseRgb) return null;
  const prePixels = RenderEngine.compute(app, { skipBlur: true, skipRoofLayers: true });
  if (!prePixels) return null;
  const makeCanvas = createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });
  const preCanvas = makeCanvas(app.baseW, app.baseH);
  const pCtx = preCanvas.getContext('2d');
  const pImg = pCtx.createImageData(app.baseW, app.baseH);
  pImg.data.set(prePixels);
  pCtx.putImageData(pImg, 0, 0);
  return preCanvas;
}

/** 合成済みプレビューキャンバスへ SpecialColor・背景保護ぼかしを適用する */
export function applyProtectedBlurToCanvas(canvas, blurRadius, specialColors = null) {
  if (!canvas || !(blurRadius > 0.001)) return;
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  const pImg = ctx.getImageData(0, 0, w, h);
  const pd = pImg.data;
  const totalPx = w * h;
  const rgbF = new Float32Array(totalPx * 3);
  const invalid = new Uint8Array(totalPx);
  const specialInts = new Set();
  specialColors?.forEach(hex => specialInts.add(hexToInt(hex)));

  for (let i = 0; i < totalPx; i++) {
    const r = pd[i * 4], g = pd[i * 4 + 1], b = pd[i * 4 + 2], a = pd[i * 4 + 3];
    rgbF[i * 3] = r / 255;
    rgbF[i * 3 + 1] = g / 255;
    rgbF[i * 3 + 2] = b / 255;
    if (a === 0 || (r === 231 && g === 255 && b === 255) || specialInts.has((r << 16) | (g << 8) | b)) {
      invalid[i] = 1;
    }
  }
  const blurred = applyProtectedBlur(rgbF, w, h, blurRadius, invalid);
  for (let i = 0; i < totalPx; i++) {
    if (invalid[i]) continue;
    pd[i * 4] = Math.round(blurred[i * 3] * 255);
    pd[i * 4 + 1] = Math.round(blurred[i * 3 + 1] * 255);
    pd[i * 4 + 2] = Math.round(blurred[i * 3 + 2] * 255);
  }
  ctx.putImageData(pImg, 0, 0);
}
