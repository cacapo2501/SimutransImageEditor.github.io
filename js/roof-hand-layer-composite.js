/**
 * 手書き屋上機器別レイヤーと本体画像（ベース／マスク／合成レンダリング）の結合・PNG保存ヘルパー
 */
import { parseHexColor, resolveSpecialColorConflicts } from './color-utils.js';
import { buildAlphaPreservedCanvas } from './project-io.js';
import { buildCompositeImageFilename } from './composite-naming.js';
import { RenderEngine } from './render-engine.js';
import { convert24BitTo32BitAlphaCanvas } from './roof-equipment-renderer.js';

function hasSemiTransparentPixel(rgba) {
  if (!rgba) return false;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] > 0 && rgba[i + 3] < 255) return true;
  }
  return false;
}

export function createBlankCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

export function isRoofTransparentOrKey(r, g, b, a) {
  return a === 0 || (r === 231 && g === 255 && b === 255);
}

export function downloadCanvasPng(canvas, filename) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
}

/** 本体ベース画像 ＋ 1車両8方向屋上ベースを対象行へ結合したキャンバスを生成 */
export function buildCombinedBaseCanvasHelper(mgr) {
  const app = mgr.app;
  if (!app.baseImage) return null;
  const spec = mgr.ensureInitialized();
  const hasRoofBase = mgr.hasDrawnPixels('base');
  const rd = hasRoofBase
    ? mgr.baseCanvas.getContext('2d').getImageData(0, 0, mgr.width, mgr.height).data
    : null;
  const useAlpha = Boolean(app.baseHasAlpha || hasSemiTransparentPixel(rd));
  const out = (!app.baseHasAlpha && useAlpha)
    ? (convert24BitTo32BitAlphaCanvas(app.baseImage, createBlankCanvas) || buildAlphaPreservedCanvas(app.baseImage, app))
    : buildAlphaPreservedCanvas(app.baseImage, app);
  if (!hasRoofBase) return out;

  const ctx = out.getContext('2d');
  const outImg = ctx.getImageData(0, 0, out.width, out.height);
  const od = outImg.data;

  for (const rIdx of mgr.targetRows) {
    const dy = rIdx * spec.rowStep + (mgr.offsetY || 0);
    for (let ry = 0; ry < mgr.height; ry++) {
      const ty = dy + ry;
      if (ty < 0 || ty >= out.height) continue;
      for (let rx = 0; rx < Math.min(mgr.width, out.width); rx++) {
        const si = (ry * mgr.width + rx) * 4;
        if (isRoofTransparentOrKey(rd[si], rd[si + 1], rd[si + 2], rd[si + 3])) continue;
        const di = (ty * out.width + rx) * 4;
        const sa = rd[si + 3] / 255.0;
        const isDstBg = od[di + 3] === 0 || (od[di] === 231 && od[di + 1] === 255 && od[di + 2] === 255);
        if (sa >= 0.999 || isDstBg) {
          od[di] = rd[si]; od[di + 1] = rd[si + 1]; od[di + 2] = rd[si + 2]; od[di + 3] = rd[si + 3];
        } else {
          const da = od[di + 3] / 255.0;
          const outA = sa + da * (1 - sa);
          if (outA <= 0) continue;
          od[di] = Math.round((od[di] * da * (1 - sa) + rd[si] * sa) / outA);
          od[di + 1] = Math.round((od[di + 1] * da * (1 - sa) + rd[si + 1] * sa) / outA);
          od[di + 2] = Math.round((od[di + 2] * da * (1 - sa) + rd[si + 2] * sa) / outA);
          od[di + 3] = Math.min(255, Math.round(outA * 255));
        }
      }
    }
  }
  ctx.putImageData(outImg, 0, 0);
  return out;
}

/** 本体マスク画像 ＋ 1車両8方向屋上マスクを対象行へ結合したキャンバスを生成 */
export function buildCombinedMaskCanvasHelper(mgr) {
  const app = mgr.app;
  if (!app.baseImage) return null;
  const spec = mgr.ensureInitialized();
  const w = app.baseW;
  const h = app.baseH;
  const out = createBlankCanvas(w, h);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  if (app.maskImage) {
    ctx.drawImage(app.maskImage, 0, 0, w, h);
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
  }
  const outImg = ctx.getImageData(0, 0, w, h);
  const od = outImg.data;
  const total = w * h;
  if (!app.maskHasAlpha) {
    const hasBaseAlpha = Boolean(app.baseHasAlpha && app.baseAlpha && app.baseAlpha.length === total);
    for (let i = 0; i < total; i++) od[i * 4 + 3] = hasBaseAlpha ? app.baseAlpha[i] : 255;
  }

  if (mgr.hasDrawnPixels('mask')) {
    const md = mgr.maskCanvas.getContext('2d').getImageData(0, 0, mgr.width, mgr.height).data;
    for (const rIdx of mgr.targetRows) {
      const dy = rIdx * spec.rowStep + (mgr.offsetY || 0);
      for (let ry = 0; ry < mgr.height; ry++) {
        const ty = dy + ry;
        if (ty < 0 || ty >= h) continue;
        for (let rx = 0; rx < Math.min(mgr.width, w); rx++) {
          const si = (ry * mgr.width + rx) * 4;
          if (isRoofTransparentOrKey(md[si], md[si + 1], md[si + 2], md[si + 3])) continue;
          const di = (ty * w + rx) * 4;
          od[di] = md[si]; od[di + 1] = md[si + 1]; od[di + 2] = md[si + 2];
          od[di + 3] = md[si + 3];
        }
      }
    }
  }
  ctx.putImageData(outImg, 0, 0);
  return out;
}

/** RenderEngine.compute() 用の結合済みピクセルバッファを生成 */
export function buildRenderInputOverrideHelper(mgr, { forceIncludeRoof = false } = {}) {
  const ready = forceIncludeRoof
    ? Boolean(mgr.app.baseImage && mgr.hasDrawnPixels('any'))
    : mgr.isActive();
  if (!ready) return null;

  const app = mgr.app;
  const w = app.baseW;
  const h = app.baseH;
  const total = w * h;
  const spec = mgr.ensureInitialized();

  const baseRgb = new Uint8ClampedArray(app.baseRgb);
  const baseAlpha = new Uint8ClampedArray(app.baseAlpha);
  const isBgMask = new Uint8Array(app.isBgMask);
  const editableMask = new Uint8Array(app.editableMask);
  const isBaseSpecialColor = new Uint8Array(app.isBaseSpecialColor || total);
  const rb = mgr.hasDrawnPixels('base')
    ? mgr.baseCanvas.getContext('2d').getImageData(0, 0, mgr.width, mgr.height).data
    : null;
  const forceAlpha32 = Boolean(!app.baseHasAlpha && hasSemiTransparentPixel(rb));
  if (forceAlpha32) {
    // 32bit屋上レイヤー併用時は背景 #E7FFFF を #AAAAAA00 へ変換し出力も32bit RGBAにする
    for (let i = 0; i < total; i++) {
      if (isBgMask[i]) {
        baseRgb[i * 3] = 170; baseRgb[i * 3 + 1] = 170; baseRgb[i * 3 + 2] = 170;
        baseAlpha[i] = 0;
      }
    }
  }
  const rm = mgr.hasDrawnPixels('mask')
    ? mgr.maskCanvas.getContext('2d').getImageData(0, 0, mgr.width, mgr.height).data
    : null;

  const maskRgb = app.maskRgb && app.maskRgb.length >= total * 3
    ? new Uint8ClampedArray(app.maskRgb)
    : (rm ? new Uint8ClampedArray(total * 3) : null);
  let postMaskOverlayRgba = null;

  const specialInts = new Set();
  app.specialColors?.forEach(hex => {
    const [sr, sg, sb] = parseHexColor(hex);
    specialInts.add((sr << 16) | (sg << 8) | sb);
  });

  for (const rIdx of mgr.targetRows) {
    const dy = rIdx * spec.rowStep + (mgr.offsetY || 0);
    for (let ry = 0; ry < mgr.height; ry++) {
      const ty = dy + ry;
      if (ty < 0 || ty >= h) continue;
      for (let rx = 0; rx < Math.min(mgr.width, w); rx++) {
        const si = (ry * mgr.width + rx) * 4;
        const pIdx = ty * w + rx;
        const hasRoofBase = Boolean(rb && !isRoofTransparentOrKey(rb[si], rb[si + 1], rb[si + 2], rb[si + 3]));
        const hasRoofMask = Boolean(rm && !isRoofTransparentOrKey(rm[si], rm[si + 1], rm[si + 2], rm[si + 3]));

        if (hasRoofBase && hasRoofMask) {
          // 屋上マスクも描かれている場合は、ベース＋マスク色適用として事前合成
          const sa = rb[si + 3] / 255.0;
          let nr, ng, nb, na;
          if (sa >= 0.999 || isBgMask[pIdx]) {
            nr = rb[si]; ng = rb[si + 1]; nb = rb[si + 2]; na = rb[si + 3];
          } else {
            nr = Math.round(baseRgb[pIdx * 3] * (1 - sa) + rb[si] * sa);
            ng = Math.round(baseRgb[pIdx * 3 + 1] * (1 - sa) + rb[si + 1] * sa);
            nb = Math.round(baseRgb[pIdx * 3 + 2] * (1 - sa) + rb[si + 2] * sa);
            na = 255;
          }
          baseRgb[pIdx * 3] = nr; baseRgb[pIdx * 3 + 1] = ng; baseRgb[pIdx * 3 + 2] = nb;
          baseAlpha[pIdx] = (app.baseHasAlpha || forceAlpha32) ? na : 255;
          isBgMask[pIdx] = 0;
          isBaseSpecialColor[pIdx] = specialInts.has((nr << 16) | (ng << 8) | nb) ? 1 : 0;
          editableMask[pIdx] = (nr === ng && ng === nb && !isBaseSpecialColor[pIdx]) ? 1 : 0;
        } else if (hasRoofBase) {
          // 3D結果取込など屋上マスク無しの屋上機器は「ベース＋マスク画像」の後に合成し、その後にぼかしを通す
          if (!postMaskOverlayRgba) postMaskOverlayRgba = new Float32Array(total * 4);
          postMaskOverlayRgba[pIdx * 4] = rb[si] / 255.0;
          postMaskOverlayRgba[pIdx * 4 + 1] = rb[si + 1] / 255.0;
          postMaskOverlayRgba[pIdx * 4 + 2] = rb[si + 2] / 255.0;
          postMaskOverlayRgba[pIdx * 4 + 3] = rb[si + 3] / 255.0;
        }

        if (maskRgb && hasRoofMask) {
          maskRgb[pIdx * 3] = rm[si];
          maskRgb[pIdx * 3 + 1] = rm[si + 1];
          maskRgb[pIdx * 3 + 2] = rm[si + 2];
        }
      }
    }
  }
  return { baseRgb, baseAlpha, maskRgb, isBgMask, editableMask, isBaseSpecialColor, postMaskOverlayRgba, forceAlpha32 };
}

export function exportCombinedCompositeHelper(mgr) {
  const app = mgr.app;
  if (!app.baseImage) return alert('ベース画像が読み込まれていません。');
  const pixels = RenderEngine.compute(app, { forceIncludeRoof: true });
  if (!pixels) return;
  const copy = new Uint8ClampedArray(pixels);
  const ov = buildRenderInputOverrideHelper(mgr, { forceIncludeRoof: true });
  const conflicts = resolveSpecialColorConflicts(
    copy, app.baseW, app.baseH, app.specialColors,
    ov?.isBaseSpecialColor || app.isBaseSpecialColor,
    ov?.isBgMask || app.isBgMask
  );
  if (conflicts > 0) {
    alert(`出力前に SpecialColor との色衝突を ${conflicts} ピクセル自動回避しました。`);
  }
  const c = createBlankCanvas(app.baseW, app.baseH);
  c.getContext('2d').putImageData(new ImageData(copy, app.baseW, app.baseH), 0, 0);
  const activeMask = app.maskMgr?.getActive?.();
  const maskName = activeMask ? activeMask.name : (app.maskImage ? app.maskName : '');
  const useCut = Boolean(app.tileCutter?.shouldCutOnExport?.());
  const outCanvas = useCut ? app.tileCutter.cutCanvas(c) : c;
  const baseOut = buildCompositeImageFilename(app.baseName, maskName, { useCut });
  downloadCanvasPng(outCanvas, baseOut.replace(/\.png$/i, '_with_roof.png'));
}
