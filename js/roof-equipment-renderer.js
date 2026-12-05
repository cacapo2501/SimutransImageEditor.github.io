// 鉄道車両屋上機器 (DEFTILE高さ・色マップ + 3Dパンタグラフ) の SSAA 8方向Zバッファレンダラ
import {
  ROOF_DIRS_8,
  getVehicleDirectionRects,
  projectRoofPoint,
  getCellUVBounds,
  shadeRgbColor,
  getVisibleSideFacesForDir
} from './roof-equipment-projection.js';
import { buildPantographGeometry } from './roof-pantograph-templates.js';

const SS_SCALE = 4; // 4×4 スーパーサンプリング倍率（アンチエイリアス＋太線描画用）
const BG_NEUTRAL_RGB = [187, 187, 187]; // #BBBBBB 基準背景色

function writeSubPixelZ(rgbBuf, hitMask, zbuf, ssW, ssH, sx, sy, depth, rgb) {
  if (sx < 0 || sx >= ssW || sy < 0 || sy >= ssH) return;
  const idx = sy * ssW + sx;
  if (depth >= zbuf[idx]) {
    zbuf[idx] = depth;
    hitMask[idx] = 1;
    const off = idx * 3;
    rgbBuf[off] = rgb[0];
    rgbBuf[off + 1] = rgb[1];
    rgbBuf[off + 2] = rgb[2];
  }
}

// 3D四辺形を SSAA Zバッファへラスタライズする
function fillQuad3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, q0, q1, q2, q3, rgb) {
  const s0 = { x: q0.x * SS_SCALE, y: q0.y * SS_SCALE, depth: q0.depth };
  const s1 = { x: q1.x * SS_SCALE, y: q1.y * SS_SCALE, depth: q1.depth };
  const s2 = { x: q2.x * SS_SCALE, y: q2.y * SS_SCALE, depth: q2.depth };
  const s3 = { x: q3.x * SS_SCALE, y: q3.y * SS_SCALE, depth: q3.depth };

  const minX = Math.max(0, Math.floor(Math.min(s0.x, s1.x, s2.x, s3.x)));
  const maxX = Math.min(ssW - 1, Math.ceil(Math.max(s0.x, s1.x, s2.x, s3.x)));
  const minY = Math.max(0, Math.floor(Math.min(s0.y, s1.y, s2.y, s3.y)));
  const maxY = Math.min(ssH - 1, Math.ceil(Math.max(s0.y, s1.y, s2.y, s3.y)));

  let drawn = false;
  const drawTri = (a, b, c) => {
    const denom = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(denom) < 1e-4) return;
    const inv = 1.0 / denom;
    for (let sy = minY; sy <= maxY; sy++) {
      const cy = sy + 0.5;
      for (let sx = minX; sx <= maxX; sx++) {
        const cx = sx + 0.5;
        const w0 = ((b.y - c.y) * (cx - c.x) + (c.x - b.x) * (cy - c.y)) * inv;
        const w1 = ((c.y - a.y) * (cx - c.x) + (a.x - c.x) * (cy - c.y)) * inv;
        const w2 = 1.0 - w0 - w1;
        if (w0 >= -0.01 && w1 >= -0.01 && w2 >= -0.01) {
          const dp = w0 * a.depth + w1 * b.depth + w2 * c.depth;
          writeSubPixelZ(rgbBuf, hitMask, zbuf, ssW, ssH, sx, sy, dp, rgb);
          drawn = true;
        }
      }
    }
  };

  drawTri(s0, s1, s2);
  drawTri(s0, s2, s3);

  // 極小セルがサブピクセル隙間をすり抜けた場合の中心フォールバック
  if (!drawn) {
    const cx = Math.round((s0.x + s1.x + s2.x + s3.x) * 0.25);
    const cy = Math.round((s0.y + s1.y + s2.y + s3.y) * 0.25);
    const avgD = (s0.depth + s1.depth + s2.depth + s3.depth) * 0.25;
    writeSubPixelZ(rgbBuf, hitMask, zbuf, ssW, ssH, cx, cy, avgD, rgb);
  }
}

// 太さ指定ありの 3D 線分（カプセルスイープ）を SSAA Zバッファへ描画する
function drawSegment3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, dirName, seg, length, rect, roofOffsetY) {
  const a = projectRoofPoint(dirName, seg.p0[0], seg.p0[1], seg.p0[2], length, rect, roofOffsetY);
  const b = projectRoofPoint(dirName, seg.p1[0], seg.p1[1], seg.p1[2], length, rect, roofOffsetY);
  const ax = a.x * SS_SCALE, ay = a.y * SS_SCALE;
  const bx = b.x * SS_SCALE, by = b.y * SS_SCALE;
  const widthPx = Math.max(1.0, Number(seg.width) || 1.35);
  const r = widthPx * 0.5 * SS_SCALE;
  const r2 = r * r;

  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1));
  const maxX = Math.min(ssW - 1, Math.ceil(Math.max(ax, bx) + r + 1));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - r - 1));
  const maxY = Math.min(ssH - 1, Math.ceil(Math.max(ay, by) + r + 1));

  const abx = bx - ax, aby = by - ay;
  const abLen2 = abx * abx + aby * aby;

  for (let sy = minY; sy <= maxY; sy++) {
    const cy = sy + 0.5;
    for (let sx = minX; sx <= maxX; sx++) {
      const cx = sx + 0.5;
      let t = 0.0;
      if (abLen2 > 1e-5) {
        t = ((cx - ax) * abx + (cy - ay) * aby) / abLen2;
        if (t < 0.0) t = 0.0;
        else if (t > 1.0) t = 1.0;
      }
      const px = ax + abx * t;
      const py = ay + aby * t;
      const dx = cx - px, dy = cy - py;
      const d2 = dx * dx + dy * dy;
      if (d2 <= r2) {
        const dp = a.depth + (b.depth - a.depth) * t;
        writeSubPixelZ(rgbBuf, hitMask, zbuf, ssW, ssH, sx, sy, dp, seg.rgb);
      }
    }
  }
}

// 丸形ポイント（碍子など）を SSAA Zバッファへ描画する
function drawDisc3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, dirName, pt, length, rect, roofOffsetY) {
  const pr = projectRoofPoint(dirName, pt.p[0], pt.p[1], pt.p[2], length, rect, roofOffsetY);
  const cx = pr.x * SS_SCALE, cy = pr.y * SS_SCALE;
  const r = Math.max(0.85, Number(pt.radius) || 0.95) * SS_SCALE;
  const r2 = r * r;
  const minX = Math.max(0, Math.floor(cx - r - 1));
  const maxX = Math.min(ssW - 1, Math.ceil(cx + r + 1));
  const minY = Math.max(0, Math.floor(cy - r - 1));
  const maxY = Math.min(ssH - 1, Math.ceil(cy + r + 1));

  for (let sy = minY; sy <= maxY; sy++) {
    const dy = (sy + 0.5) - cy;
    for (let sx = minX; sx <= maxX; sx++) {
      const dx = (sx + 0.5) - cx;
      if (dx * dx + dy * dy <= r2) {
        writeSubPixelZ(rgbBuf, hitMask, zbuf, ssW, ssH, sx, sy, pr.depth, pt.rgb);
      }
    }
  }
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

// 高さマップ・色マップ＋パンタグラフ配列を 8方向画像キャンバスへレンダリングする（屋根自体は描かない）
export function renderRoofEquipment8Dirs({
  gridW = 20,
  gridH = 80,
  heightMap,
  colorMap,
  pantographs = []
}, rawOpts = {}, createCanvas = null) {
  const makeCanvas = createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });

  const maxHeightPx = Math.max(0.1, Math.min(4.0, Number(rawOpts.maxHeightPx) || 4.0));
  const smooth = Boolean(rawOpts.smooth);
  const shading = rawOpts.shading !== false;
  const layoutMode = rawOpts.layoutMode === 'compressed' ? 'compressed' : 'standard';
  const bgMode = rawOpts.bgMode || 'transparent'; // 'transparent' (#BBBBBB下地+アルファ) | 'bbbbbb' | 'e7ffff'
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

    // 1. DEFTILE 高さ＋色マップの柱状レンダリング
    if (heightMap && colorMap) {
      for (let iy = 0; iy < gridH; iy++) {
        for (let ix = 0; ix < gridW; ix++) {
          const zTop = resolveCellZ(heightMap, colorMap, ix, iy, gridW, gridH, maxHeightPx, smooth);
          if (zTop <= 0) continue;

          const cOff = (iy * gridW + ix) * 4;
          const baseRgb = [colorMap[cOff], colorMap[cOff + 1], colorMap[cOff + 2]];
          const topRgb = shadeRgbColor(baseRgb, 1.0);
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

            const sideRgb = shadeRgbColor(baseRgb, shading ? sf.factor : 1.0);
            const pA0 = projectRoofPoint(dirName, sA[0], sA[1], nz, length, rect, roofOffsetY);
            const pB0 = projectRoofPoint(dirName, sB[0], sB[1], nz, length, rect, roofOffsetY);
            const pB1 = projectRoofPoint(dirName, sB[0], sB[1], zTop, length, rect, roofOffsetY);
            const pA1 = projectRoofPoint(dirName, sA[0], sA[1], zTop, length, rect, roofOffsetY);
            fillQuad3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, pA0, pB0, pB1, pA1, sideRgb);
          }
        }
      }
    }

    // 2. パンタグラフ 3Dモデルの太線・碍子レンダリング
    for (const geom of pantoGeoms) {
      for (const seg of geom.segs) {
        drawSegment3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, dirName, seg, length, rect, roofOffsetY);
      }
      for (const pt of geom.pts) {
        drawDisc3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, dirName, pt, length, rect, roofOffsetY);
      }
    }
  }

  // 3. 4×4 ダウンサンプリング（#BBBBBB背景基準 + カバレッジアルファ付与）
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
      if (hits === 0) {
        if (bgMode === 'e7ffff') {
          data[dOff] = 231; data[dOff + 1] = 255; data[dOff + 2] = 255; data[dOff + 3] = 255;
        } else if (bgMode === 'bbbbbb') {
          data[dOff] = BG_NEUTRAL_RGB[0]; data[dOff + 1] = BG_NEUTRAL_RGB[1]; data[dOff + 2] = BG_NEUTRAL_RGB[2]; data[dOff + 3] = 255;
        } else {
          // 透過アルファ出力時は #BBBBBB を色成分に持ちつつ α=0 とする
          data[dOff] = BG_NEUTRAL_RGB[0]; data[dOff + 1] = BG_NEUTRAL_RGB[1]; data[dOff + 2] = BG_NEUTRAL_RGB[2]; data[dOff + 3] = 0;
        }
        continue;
      }

      const cov = hits / subCount;
      const er = sr / hits;
      const eg = sg / hits;
      const eb = sb / hits;

      if (bgMode === 'e7ffff') {
        if (cov >= 0.35) {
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

// 生成された屋上機器キャンバス（背景 #E7FFFF または α=0 除外）を既存ベース画像へアルファ合成する
export function compositeRoofOnBaseCanvas(baseImg, roofCanvas, { targetRow = -1, length = 8, layoutMode = 'standard' } = {}, createCanvas = null) {
  if (!baseImg || !roofCanvas) return null;
  const makeCanvas = createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });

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
  const rowList = targetRow >= 0 && targetRow < rows ? [targetRow] : Array.from({ length: rows }, (_, i) => i);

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
          // ベース背景上では #E7FFFF と混色させず、機器色＋アルファをそのまま配置する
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
