// 鉄道車両屋上機器 (DEFTILE高さ・色マップ + 3Dパンタグラフ) の SSAA 8方向Zバッファレンダラ
import {
  ROOF_DIRS_8,
  getVehicleDirectionRects,
  getMaxRoofEquipHeight,
  projectRoofPoint,
  getCellUVBounds,
  shadeRgbColor,
  computeTopShadeFactor,
  computeSideShadeFactor,
  getVisibleSideFacesForDir,
  resolveRoofOffsetY
} from './roof-equipment-projection.js';
import { getRoofLayoutMetrics } from './roof-equipment-pak128.js';
import { computeMultiRowRoofLayout } from './roof-mixed-layout.js';
import {
  SS_SCALE,
  fillQuad3DSS,
  drawSegment3DSS,
  drawDisc3DSS,
  drawQuadList3DSS
} from './roof-equipment-rasterizer.js';
import { buildPantographGeometry } from './roof-pantograph-templates.js';

const ALPHA_BG_RGB = [170, 170, 170]; // #AAAAAA / #AAAAAA00 基本背景色

function isOpaqueGrayBgMode(bgMode) {
  return bgMode === 'aaaaaa' || bgMode === 'bbbbbb';
}

// 24bit（非アルファ）画像の背景 #E7FFFF を #AAAAAA00 へ変換し、32bitアルファ付きキャンバスを生成する
export function convert24BitTo32BitAlphaCanvas(srcImg, createCanvas = null) {
  if (!srcImg) return null;
  const makeCanvas = createCanvas || defaultMakeCanvas;
  const w = srcImg.naturalWidth || srcImg.width;
  const h = srcImg.naturalHeight || srcImg.height;
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(srcImg, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] === 231 && d[i + 1] === 255 && d[i + 2] === 255) {
      d[i] = ALPHA_BG_RGB[0];
      d[i + 1] = ALPHA_BG_RGB[1];
      d[i + 2] = ALPHA_BG_RGB[2];
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return out;
}

// セル高さ(0..255)を実pxへ変換（非スムース時も小数点第一位 0.1px 単位で保持）
export function resolveCellZ(heightMap, colorMap, ix, iy, gridW, gridH, maxHeightPx, smooth) {
  if (ix < 0 || ix >= gridW || iy < 0 || iy >= gridH) return 0;
  const idx = iy * gridW + ix;
  if (colorMap[idx * 4 + 3] === 0) return 0;
  const h = heightMap[idx];
  if (h <= 0) return 0;
  const raw = (h / 255.0) * maxHeightPx;
  return smooth ? raw : Math.max(0.1, Math.round(raw * 10) / 10);
}

function defaultMakeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// 高さマップ・色マップ＋パンタグラフ配列を 1行分の 8方向画像キャンバスへレンダリングする（屋根自体は描かない）
export function renderRoofEquipment8Dirs({
  gridW = 12, gridH = 32, heightMap, colorMap, pantographs = [], roofOffsetY: rowRoofOffsetY
}, rawOpts = {}, createCanvas = null) {
  const makeCanvas = createCanvas || defaultMakeCanvas;
  const pakSize = rawOpts.pakSize === 'pak128' ? 'pak128' : 'pak64';
  const maxAllowedH = getMaxRoofEquipHeight(pakSize);
  const maxHeightPx = Math.max(0.1, Math.min(maxAllowedH, Number(rawOpts.maxHeightPx) || maxAllowedH));
  const smooth = Boolean(rawOpts.smooth);
  const shading = rawOpts.shading !== false;
  const shadeStrength = Math.max(0.5, Math.min(2.5, Number(rawOpts.shadeStrength) || 1.0));
  const layoutMode = rawOpts.layoutMode === 'compressed' ? 'compressed' : 'standard';
  const bgMode = rawOpts.bgMode || 'transparent'; // 'transparent' (#AAAAAA00基準) | 'aaaaaa' | 'e7ffff'
  const aaMode = rawOpts.aaMode || 'weak'; // 'none' | 'weak' | 'normal'
  const roofOffsetY = resolveRoofOffsetY(rawOpts.roofOffsetY !== undefined ? rawOpts.roofOffsetY : rowRoofOffsetY);

  const { length, outW, outH, rects } = getVehicleDirectionRects(rawOpts.length || 8, layoutMode, pakSize);
  const ssW = outW * SS_SCALE, ssH = outH * SS_SCALE;
  const rgbBuf = new Uint8Array(ssW * ssH * 3);
  const hitMask = new Uint8Array(ssW * ssH);
  const zbuf = new Float32Array(ssW * ssH);
  zbuf.fill(-1e9);

  const pantoGeoms = (pantographs || []).map(p => buildPantographGeometry({ ...p, maxHeightPx }, length, pakSize));

  for (const dirName of ROOF_DIRS_8) {
    const rect = rects[dirName];
    const sideFaces = getVisibleSideFacesForDir(dirName);

    if (heightMap && colorMap) {
      for (let iy = 0; iy < gridH; iy++) {
        for (let ix = 0; ix < gridW; ix++) {
          const zTop = resolveCellZ(heightMap, colorMap, ix, iy, gridW, gridH, maxHeightPx, smooth);
          if (zTop <= 0) continue;

          const cOff = (iy * gridW + ix) * 4;
          const baseRgb = [colorMap[cOff], colorMap[cOff + 1], colorMap[cOff + 2]];
          const nMax = Math.max(
            resolveCellZ(heightMap, colorMap, ix - 1, iy, gridW, gridH, maxHeightPx, smooth),
            resolveCellZ(heightMap, colorMap, ix + 1, iy, gridW, gridH, maxHeightPx, smooth),
            resolveCellZ(heightMap, colorMap, ix, iy - 1, gridW, gridH, maxHeightPx, smooth),
            resolveCellZ(heightMap, colorMap, ix, iy + 1, gridW, gridH, maxHeightPx, smooth)
          );
          const topFactor = shading ? computeTopShadeFactor(zTop, nMax, shadeStrength, maxAllowedH) : 1.0;
          const topRgb = shadeRgbColor(baseRgb, topFactor);
          const { u0, u1, v0, v1 } = getCellUVBounds(ix, iy, gridW, gridH);

          const t00 = projectRoofPoint(dirName, u0, v0, zTop, length, rect, roofOffsetY, pakSize);
          const t10 = projectRoofPoint(dirName, u1, v0, zTop, length, rect, roofOffsetY, pakSize);
          const t11 = projectRoofPoint(dirName, u1, v1, zTop, length, rect, roofOffsetY, pakSize);
          const t01 = projectRoofPoint(dirName, u0, v1, zTop, length, rect, roofOffsetY, pakSize);
          fillQuad3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, t00, t10, t11, t01, topRgb);

          for (const sf of sideFaces) {
            let nz = 0;
            let sA, sB;
            if (sf.face === 'front') {
              nz = resolveCellZ(heightMap, colorMap, ix, iy - 1, gridW, gridH, maxHeightPx, smooth);
              sA = [u0, v1]; sB = [u1, v1];
            } else if (sf.face === 'back') {
              nz = resolveCellZ(heightMap, colorMap, ix, iy + 1, gridW, gridH, maxHeightPx, smooth);
              sA = [u0, v0]; sB = [u1, v0];
            } else if (sf.face === 'right') {
              nz = resolveCellZ(heightMap, colorMap, ix + 1, iy, gridW, gridH, maxHeightPx, smooth);
              sA = [u1, v0]; sB = [u1, v1];
            } else {
              nz = resolveCellZ(heightMap, colorMap, ix - 1, iy, gridW, gridH, maxHeightPx, smooth);
              sA = [u0, v0]; sB = [u0, v1];
            }
            if (zTop <= nz) continue;

            const sideRgb = shadeRgbColor(baseRgb, shading ? computeSideShadeFactor(sf.factor, shadeStrength) : 1.0);
            const pA0 = projectRoofPoint(dirName, sA[0], sA[1], nz, length, rect, roofOffsetY, pakSize);
            const pB0 = projectRoofPoint(dirName, sB[0], sB[1], nz, length, rect, roofOffsetY, pakSize);
            const pB1 = projectRoofPoint(dirName, sB[0], sB[1], zTop, length, rect, roofOffsetY, pakSize);
            const pA1 = projectRoofPoint(dirName, sA[0], sA[1], zTop, length, rect, roofOffsetY, pakSize);
            fillQuad3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, pA0, pB0, pB1, pA1, sideRgb);
          }
        }
      }
    }

    for (const geom of pantoGeoms) {
      drawQuadList3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, geom.quads, sideFaces, (u, v, z) => projectRoofPoint(dirName, u, v, z, length, rect, roofOffsetY, pakSize), shadeRgbColor, { shading, shadeStrength, sideShadeFn: computeSideShadeFactor });
      for (const seg of geom.segs) {
        const a = projectRoofPoint(dirName, seg.p0[0], seg.p0[1], seg.p0[2], length, rect, roofOffsetY, pakSize);
        const b = projectRoofPoint(dirName, seg.p1[0], seg.p1[1], seg.p1[2], length, rect, roofOffsetY, pakSize);
        const avgZ = (seg.p0[2] + seg.p1[2]) * 0.5;
        // 集電シュー等 noShade 指定の線分には立体陰影を適用しない
        const pFactor = (shading && !seg.noShade)
          ? (avgZ >= maxAllowedH * 0.55 ? (1.0 + (shadeStrength - 1.0) * 0.12) : (1.0 - Math.max(0, shadeStrength - 1.0) * 0.18))
          : 1.0;
        drawSegment3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, a, b, pFactor === 1.0 ? seg : { ...seg, rgb: shadeRgbColor(seg.rgb, pFactor) });
      }
      for (const pt of geom.pts) {
        drawDisc3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, projectRoofPoint(dirName, pt.p[0], pt.p[1], pt.p[2], length, rect, roofOffsetY, pakSize), pt);
      }
    }
  }

  const canvas = makeCanvas(outW, outH);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(outW, outH);
  const data = imgData.data;
  const subCount = SS_SCALE * SS_SCALE;

  for (let py = 0; py < outH; py++) {
    for (let px = 0; px < outW; px++) {
      let hits = 0, sr = 0, sg = 0, sb = 0;
      const sy0 = py * SS_SCALE;
      const sx0 = px * SS_SCALE;
      for (let oy = 0; oy < SS_SCALE; oy++) {
        const rowOff = (sy0 + oy) * ssW + sx0;
        for (let ox = 0; ox < SS_SCALE; ox++) {
          const sIdx = rowOff + ox;
          if (hitMask[sIdx]) {
            hits++;
            const cOff = sIdx * 3;
            sr += rgbBuf[cOff];
            sg += rgbBuf[cOff + 1];
            sb += rgbBuf[cOff + 2];
          }
        }
      }

      const dOff = (py * outW + px) * 4;
      // aaMode ('none' / 'weak' / 'normal') に応じた低カバレッジカット＋高コントラスト化
      const aaMinCut = aaMode === 'none' ? 5 : (aaMode === 'normal' ? 2 : 4);
      const aaFullHit = aaMode === 'none' ? 6 : (aaMode === 'normal' ? 11 : 8);
      const sharpHits = hits <= aaMinCut ? 0 : (hits >= aaFullHit ? subCount : hits);
      if (sharpHits === 0) {
        if (bgMode === 'e7ffff') {
          data[dOff] = 231; data[dOff + 1] = 255; data[dOff + 2] = 255; data[dOff + 3] = 255;
        } else if (isOpaqueGrayBgMode(bgMode)) {
          data[dOff] = ALPHA_BG_RGB[0]; data[dOff + 1] = ALPHA_BG_RGB[1]; data[dOff + 2] = ALPHA_BG_RGB[2]; data[dOff + 3] = 255;
        } else {
          data[dOff] = ALPHA_BG_RGB[0]; data[dOff + 1] = ALPHA_BG_RGB[1]; data[dOff + 2] = ALPHA_BG_RGB[2]; data[dOff + 3] = 0;
        }
        continue;
      }

      const cov = (aaMode === 'none' || sharpHits >= subCount)
        ? 1.0
        : (sharpHits - aaMinCut) / (aaFullHit - aaMinCut);
      const er = sr / hits;
      const eg = sg / hits;
      const eb = sb / hits;

      if (bgMode === 'e7ffff') {
        if (cov >= 0.45) {
          let r = Math.round(er), g = Math.round(eg), b = Math.round(eb);
          if (r === 231 && g === 255 && b === 255) r = 230;
          data[dOff] = r; data[dOff + 1] = g; data[dOff + 2] = b; data[dOff + 3] = 255;
        } else {
          data[dOff] = 231; data[dOff + 1] = 255; data[dOff + 2] = 255; data[dOff + 3] = 255;
        }
      } else if (isOpaqueGrayBgMode(bgMode)) {
        data[dOff] = Math.round(er * cov + ALPHA_BG_RGB[0] * (1.0 - cov));
        data[dOff + 1] = Math.round(eg * cov + ALPHA_BG_RGB[1] * (1.0 - cov));
        data[dOff + 2] = Math.round(eb * cov + ALPHA_BG_RGB[2] * (1.0 - cov));
        data[dOff + 3] = 255;
      } else {
        data[dOff] = Math.round(er);
        data[dOff + 1] = Math.round(eg);
        data[dOff + 2] = Math.round(eb);
        data[dOff + 3] = Math.round(cov * 255);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

// 複数行分の屋上機器構成を縦に連結してレンダリングする（行ごとに個別構成を適用）
export function renderMultiRowRoofEquipment8Dirs(rowConfigs, rawOpts = {}, createCanvas = null) {
  const rows = Array.isArray(rowConfigs) ? rowConfigs : [];
  if (rows.length <= 1) {
    const first = rows[0] || { gridW: 12, gridH: 32, pantographs: [] };
    const oy = resolveRoofOffsetY(first.roofOffsetY !== undefined ? first.roofOffsetY : rawOpts.roofOffsetY);
    return renderRoofEquipment8Dirs(first, { ...rawOpts, roofOffsetY: oy }, createCanvas);
  }

  const makeCanvas = createCanvas || defaultMakeCanvas;
  const pakSize = rawOpts.pakSize === 'pak128' ? 'pak128' : 'pak64';
  const layoutMode = rawOpts.layoutMode === 'compressed' ? 'compressed' : 'standard';
  const bgMode = rawOpts.bgMode || 'transparent';
  const baseLength = rawOpts.length || rows[0]?.length || 8;
  const multiLayout = computeMultiRowRoofLayout(rows, layoutMode, pakSize, baseLength);
  const { outW, totalH, sepRows, placements } = multiLayout;

  const outCanvas = makeCanvas(outW, totalH);
  const ctx = outCanvas.getContext('2d');
  const outImg = ctx.createImageData(outW, totalH);
  const opx = outImg.data;

  // 背景色で初期埋め（異長混在圧縮のセパレータ行は #E7FFFF 時のみ黒、透過時は α=0）
  for (let y = 0; y < totalH; y++) {
    const isSep = layoutMode === 'compressed' && sepRows.has(y);
    for (let x = 0; x < outW; x++) {
      const off = (y * outW + x) * 4;
      if (bgMode === 'e7ffff') {
        if (isSep) { opx[off] = 0; opx[off + 1] = 0; opx[off + 2] = 0; opx[off + 3] = 255; }
        else { opx[off] = 231; opx[off + 1] = 255; opx[off + 2] = 255; opx[off + 3] = 255; }
      } else if (isOpaqueGrayBgMode(bgMode)) {
        opx[off] = ALPHA_BG_RGB[0]; opx[off + 1] = ALPHA_BG_RGB[1]; opx[off + 2] = ALPHA_BG_RGB[2]; opx[off + 3] = 255;
      } else {
        opx[off] = ALPHA_BG_RGB[0]; opx[off + 1] = ALPHA_BG_RGB[1]; opx[off + 2] = ALPHA_BG_RGB[2]; opx[off + 3] = 0;
      }
    }
  }

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const cfg = rows[rIdx];
    const p = placements[rIdx];
    const rowOy = resolveRoofOffsetY(cfg?.roofOffsetY !== undefined ? cfg.roofOffsetY : rawOpts.roofOffsetY);
    const rowOpts = { ...rawOpts, length: p.length, roofOffsetY: rowOy };
    const rowCanvas = renderRoofEquipment8Dirs(cfg, rowOpts, makeCanvas);
    const rData = rowCanvas.getContext('2d').getImageData(0, 0, rowCanvas.width, rowCanvas.height).data;
    const dy = p.y, copyW = Math.min(outW, rowCanvas.width), copyH = Math.min(totalH - dy, rowCanvas.height);
    for (let y = 0; y < copyH; y++) {
      const srcRowOff = y * rowCanvas.width, dstRowOff = (dy + y) * outW;
      for (let x = 0; x < copyW; x++) {
        const s = (srcRowOff + x) * 4, d = (dstRowOff + x) * 4;
        opx[d] = rData[s]; opx[d + 1] = rData[s + 1]; opx[d + 2] = rData[s + 2]; opx[d + 3] = rData[s + 3];
      }
    }
  }

  ctx.putImageData(outImg, 0, 0);
  return outCanvas;
}

// 生成された屋上機器キャンバス（単一行または複数行連結シート）を既存ベース画像へアルファ合成する
// baseImg が 24bit（非アルファ）の場合は背景 #E7FFFF を #AAAAAA00 とした 32bit アルファ画像へ変換して出力する
export function compositeRoofOnBaseCanvas(baseImg, roofCanvas, { targetRow = -1, length = 8, layoutMode = 'standard', pakSize = 'pak64', convert24BitToAlpha = true } = {}, createCanvas = null) {
  if (!baseImg || !roofCanvas) return null;
  const makeCanvas = createCanvas || defaultMakeCanvas;

  const bw = baseImg.naturalWidth || baseImg.width;
  const bh = baseImg.naturalHeight || baseImg.height;
  const out = makeCanvas(bw, bh);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(baseImg, 0, 0);

  const rCtx = roofCanvas.getContext('2d');
  const rData = rCtx.getImageData(0, 0, roofCanvas.width, roofCanvas.height).data;
  const outData = ctx.getImageData(0, 0, bw, bh);
  const opx = outData.data;

  // 24bit画像（全ピクセルのアルファが255）の場合は、背景 #E7FFFF 部分を #AAAAAA00 へ変換する
  let hasBaseAlpha = false;
  for (let i = 3; i < opx.length; i += 4) {
    if (opx[i] < 255) {
      hasBaseAlpha = true;
      break;
    }
  }
  if (!hasBaseAlpha && convert24BitToAlpha) {
    for (let i = 0; i < opx.length; i += 4) {
      if (opx[i] === 231 && opx[i + 1] === 255 && opx[i + 2] === 255) {
        opx[i] = ALPHA_BG_RGB[0];
        opx[i + 1] = ALPHA_BG_RGB[1];
        opx[i + 2] = ALPHA_BG_RGB[2];
        opx[i + 3] = 0;
      }
    }
  }

  const { outH, stepY, stdH } = getRoofLayoutMetrics(length, layoutMode, pakSize, (l) => getVehicleDirectionRects(l, 'compressed', 'pak64'));
  const effOutH = layoutMode === 'compressed' ? getVehicleDirectionRects(length, 'compressed', pakSize).outH : stdH;
  const effStepY = layoutMode === 'compressed' ? (effOutH + 1) : stepY;
  const rows = Math.max(1, Math.floor((bh + (layoutMode === 'compressed' ? 1 : 0)) / effStepY));
  const isMultiRowSheet = targetRow < 0 && (roofCanvas.height === bh || roofCanvas.height > effStepY);
  const copyRowH = isMultiRowSheet ? roofCanvas.height : Math.min(roofCanvas.height, effOutH);
  const rowList = isMultiRowSheet
    ? [0]
    : (targetRow >= 0 && targetRow < rows ? [targetRow] : Array.from({ length: rows }, (_, i) => i));

  for (const rIdx of rowList) {
    const dy = rIdx * effStepY;
    for (let y = 0; y < copyRowH; y++) {
      const ty = dy + y;
      if (ty < 0 || ty >= bh) continue;
      for (let x = 0; x < Math.min(bw, roofCanvas.width); x++) {
        const sOff = (y * roofCanvas.width + x) * 4;
        const a = rData[sOff + 3];
        if (a === 0) continue;
        const r = rData[sOff], g = rData[sOff + 1], b = rData[sOff + 2];
        if (r === 231 && g === 255 && b === 255) continue;

        const dOff = (ty * bw + x) * 4;
        const dr = opx[dOff], dg = opx[dOff + 1], db = opx[dOff + 2], da = opx[dOff + 3];
        const isBaseBg = da === 0 || (dr === 231 && dg === 255 && db === 255);
        if (isBaseBg) {
          opx[dOff] = r; opx[dOff + 1] = g; opx[dOff + 2] = b; opx[dOff + 3] = a;
        } else if (da === 255) {
          const sa = a / 255.0;
          opx[dOff] = Math.round(dr * (1.0 - sa) + r * sa);
          opx[dOff + 1] = Math.round(dg * (1.0 - sa) + g * sa);
          opx[dOff + 2] = Math.round(db * (1.0 - sa) + b * sa);
          opx[dOff + 3] = 255;
        } else {
          const sa = a / 255.0;
          const daF = da / 255.0;
          const outA = sa + daF * (1.0 - sa);
          if (outA <= 0) continue;
          opx[dOff] = Math.round((r * sa + dr * daF * (1.0 - sa)) / outA);
          opx[dOff + 1] = Math.round((g * sa + dg * daF * (1.0 - sa)) / outA);
          opx[dOff + 2] = Math.round((b * sa + db * daF * (1.0 - sa)) / outA);
          opx[dOff + 3] = Math.min(255, Math.round(outA * 255));
        }
      }
    }
  }
  ctx.putImageData(outData, 0, 0);
  return out;
}
