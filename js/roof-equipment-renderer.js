// 鉄道車両屋上機器 (DEFTILE高さ・色マップ + 3Dパンタグラフ) の SSAA 8方向Zバッファレンダラ
import {
  ROOF_DIRS_8,
  getVehicleDirectionRects,
  projectRoofPoint,
  getCellUVBounds,
  shadeRgbColor,
  computeTopShadeFactor,
  computeSideShadeFactor,
  getVisibleSideFacesForDir
} from './roof-equipment-projection.js';
import {
  SS_SCALE,
  fillQuad3DSS,
  drawSegment3DSS,
  drawDisc3DSS
} from './roof-equipment-rasterizer.js';
import { buildPantographGeometry } from './roof-pantograph-templates.js';

const BG_NEUTRAL_RGB = [187, 187, 187]; // #BBBBBB 基準背景色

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
  gridW = 20,
  gridH = 80,
  heightMap,
  colorMap,
  pantographs = []
}, rawOpts = {}, createCanvas = null) {
  const makeCanvas = createCanvas || defaultMakeCanvas;
  const maxHeightPx = Math.max(0.1, Math.min(4.0, Number(rawOpts.maxHeightPx) || 4.0));
  const smooth = Boolean(rawOpts.smooth);
  const shading = rawOpts.shading !== false;
  const shadeStrength = Math.max(0.5, Math.min(2.5, Number(rawOpts.shadeStrength) || 1.0));
  const layoutMode = rawOpts.layoutMode === 'compressed' ? 'compressed' : 'standard';
  const bgMode = rawOpts.bgMode || 'transparent'; // 'transparent' (#BBBBBB下地+アルファ) | 'bbbbbb' | 'e7ffff'
  const aaMode = rawOpts.aaMode || 'weak'; // 'none' | 'weak' | 'normal'
  const roofOffsetY = Number(rawOpts.roofOffsetY) || 0;

  const { length, outW, outH, rects } = getVehicleDirectionRects(rawOpts.length || 8, layoutMode);
  const ssW = outW * SS_SCALE;
  const ssH = outH * SS_SCALE;
  const rgbBuf = new Uint8Array(ssW * ssH * 3);
  const hitMask = new Uint8Array(ssW * ssH);
  const zbuf = new Float32Array(ssW * ssH);
  zbuf.fill(-1e9);

  const pantoGeoms = (pantographs || []).map(p => buildPantographGeometry({ ...p, maxHeightPx }, length));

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
          const topFactor = shading ? computeTopShadeFactor(zTop, nMax, shadeStrength) : 1.0;
          const topRgb = shadeRgbColor(baseRgb, topFactor);
          const { u0, u1, v0, v1 } = getCellUVBounds(ix, iy, gridW, gridH);

          const t00 = projectRoofPoint(dirName, u0, v0, zTop, length, rect, roofOffsetY);
          const t10 = projectRoofPoint(dirName, u1, v0, zTop, length, rect, roofOffsetY);
          const t11 = projectRoofPoint(dirName, u1, v1, zTop, length, rect, roofOffsetY);
          const t01 = projectRoofPoint(dirName, u0, v1, zTop, length, rect, roofOffsetY);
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
            const pA0 = projectRoofPoint(dirName, sA[0], sA[1], nz, length, rect, roofOffsetY);
            const pB0 = projectRoofPoint(dirName, sB[0], sB[1], nz, length, rect, roofOffsetY);
            const pB1 = projectRoofPoint(dirName, sB[0], sB[1], zTop, length, rect, roofOffsetY);
            const pA1 = projectRoofPoint(dirName, sA[0], sA[1], zTop, length, rect, roofOffsetY);
            fillQuad3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, pA0, pB0, pB1, pA1, sideRgb);
          }
        }
      }
    }

    for (const geom of pantoGeoms) {
      for (const seg of geom.segs) {
        const a = projectRoofPoint(dirName, seg.p0[0], seg.p0[1], seg.p0[2], length, rect, roofOffsetY);
        const b = projectRoofPoint(dirName, seg.p1[0], seg.p1[1], seg.p1[2], length, rect, roofOffsetY);
        const avgZ = (seg.p0[2] + seg.p1[2]) * 0.5;
        const pFactor = shading
          ? (avgZ >= 2.2 ? (1.0 + (shadeStrength - 1.0) * 0.12) : (1.0 - Math.max(0, shadeStrength - 1.0) * 0.18))
          : 1.0;
        const shadedSeg = pFactor === 1.0 ? seg : { ...seg, rgb: shadeRgbColor(seg.rgb, pFactor) };
        drawSegment3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, a, b, shadedSeg);
      }
      for (const pt of geom.pts) {
        const pr = projectRoofPoint(dirName, pt.p[0], pt.p[1], pt.p[2], length, rect, roofOffsetY);
        drawDisc3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, pr, pt);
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
        } else if (bgMode === 'bbbbbb') {
          data[dOff] = BG_NEUTRAL_RGB[0]; data[dOff + 1] = BG_NEUTRAL_RGB[1]; data[dOff + 2] = BG_NEUTRAL_RGB[2]; data[dOff + 3] = 255;
        } else {
          data[dOff] = BG_NEUTRAL_RGB[0]; data[dOff + 1] = BG_NEUTRAL_RGB[1]; data[dOff + 2] = BG_NEUTRAL_RGB[2]; data[dOff + 3] = 0;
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
      } else if (bgMode === 'bbbbbb') {
        data[dOff] = Math.round(er * cov + BG_NEUTRAL_RGB[0] * (1.0 - cov));
        data[dOff + 1] = Math.round(eg * cov + BG_NEUTRAL_RGB[1] * (1.0 - cov));
        data[dOff + 2] = Math.round(eb * cov + BG_NEUTRAL_RGB[2] * (1.0 - cov));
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
    return renderRoofEquipment8Dirs(rows[0] || { gridW: 20, gridH: 80, pantographs: [] }, rawOpts, createCanvas);
  }

  const makeCanvas = createCanvas || defaultMakeCanvas;
  const layoutMode = rawOpts.layoutMode === 'compressed' ? 'compressed' : 'standard';
  const bgMode = rawOpts.bgMode || 'transparent';
  const baseLength = rawOpts.length || rows[0]?.length || 8;
  const { outW, outH } = getVehicleDirectionRects(baseLength, layoutMode);
  const stepY = layoutMode === 'compressed' ? (outH + 1) : 64;
  const totalH = layoutMode === 'compressed' ? (stepY * rows.length - 1) : (64 * rows.length);

  const outCanvas = makeCanvas(outW, totalH);
  const ctx = outCanvas.getContext('2d');
  const outImg = ctx.createImageData(outW, totalH);
  const opx = outImg.data;

  // 背景色で初期埋め（圧縮配置のセパレータ行は #E7FFFF 時のみ黒、透過時は α=0）
  for (let y = 0; y < totalH; y++) {
    const isSep = layoutMode === 'compressed' && ((y % stepY) === outH);
    for (let x = 0; x < outW; x++) {
      const off = (y * outW + x) * 4;
      if (bgMode === 'e7ffff') {
        if (isSep) { opx[off] = 0; opx[off + 1] = 0; opx[off + 2] = 0; opx[off + 3] = 255; }
        else { opx[off] = 231; opx[off + 1] = 255; opx[off + 2] = 255; opx[off + 3] = 255; }
      } else if (bgMode === 'bbbbbb') {
        opx[off] = BG_NEUTRAL_RGB[0]; opx[off + 1] = BG_NEUTRAL_RGB[1]; opx[off + 2] = BG_NEUTRAL_RGB[2]; opx[off + 3] = 255;
      } else {
        opx[off] = BG_NEUTRAL_RGB[0]; opx[off + 1] = BG_NEUTRAL_RGB[1]; opx[off + 2] = BG_NEUTRAL_RGB[2]; opx[off + 3] = 0;
      }
    }
  }

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const cfg = rows[rIdx];
    const rowOpts = { ...rawOpts, length: cfg?.length || baseLength };
    const rowCanvas = renderRoofEquipment8Dirs(cfg, rowOpts, makeCanvas);
    const rCtx = rowCanvas.getContext('2d');
    const rData = rCtx.getImageData(0, 0, rowCanvas.width, rowCanvas.height).data;
    const dy = rIdx * stepY;
    const copyW = Math.min(outW, rowCanvas.width);
    const copyH = Math.min(totalH - dy, rowCanvas.height);

    for (let y = 0; y < copyH; y++) {
      const srcRowOff = y * rowCanvas.width;
      const dstRowOff = (dy + y) * outW;
      for (let x = 0; x < copyW; x++) {
        const s = (srcRowOff + x) * 4;
        const d = (dstRowOff + x) * 4;
        opx[d] = rData[s];
        opx[d + 1] = rData[s + 1];
        opx[d + 2] = rData[s + 2];
        opx[d + 3] = rData[s + 3];
      }
    }
  }

  ctx.putImageData(outImg, 0, 0);
  return outCanvas;
}

// 生成された屋上機器キャンバス（単一行または複数行連結シート）を既存ベース画像へアルファ合成する
export function compositeRoofOnBaseCanvas(baseImg, roofCanvas, { targetRow = -1, length = 8, layoutMode = 'standard' } = {}, createCanvas = null) {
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

  const { outH } = getVehicleDirectionRects(length, layoutMode);
  const stepY = layoutMode === 'compressed' ? (outH + 1) : 64;
  const rows = Math.max(1, Math.floor((bh + (layoutMode === 'compressed' ? 1 : 0)) / stepY));
  const isMultiRowSheet = roofCanvas.height > stepY && targetRow < 0;
  const rowList = isMultiRowSheet
    ? [0]
    : (targetRow >= 0 && targetRow < rows ? [targetRow] : Array.from({ length: rows }, (_, i) => i));

  for (const rIdx of rowList) {
    const dy = rIdx * stepY;
    for (let y = 0; y < roofCanvas.height; y++) {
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
          opx[dOff] = r;
          opx[dOff + 1] = g;
          opx[dOff + 2] = b;
          opx[dOff + 3] = a;
        } else {
          const sa = a / 255.0;
          opx[dOff] = Math.round(dr * (1.0 - sa) + r * sa);
          opx[dOff + 1] = Math.round(dg * (1.0 - sa) + g * sa);
          opx[dOff + 2] = Math.round(db * (1.0 - sa) + b * sa);
          opx[dOff + 3] = Math.min(255, Math.round(da + a * (1.0 - da / 255.0)));
        }
      }
    }
  }
  ctx.putImageData(outData, 0, 0);
  return out;
}
