// 鉄道車両屋上機器 (DEFTILE高さ・色マップ + 3Dパンタグラフ) の 8方向Zバッファレンダラ
import {
  ROOF_DIRS_8,
  getVehicleDirectionRects,
  projectRoofPoint,
  getCellUVBounds,
  shadeRgbColor,
  getVisibleSideFacesForDir
} from './roof-equipment-projection.js';
import { buildPantographGeometry } from './roof-pantograph-templates.js';

function drawPixelZ(data, zbuf, outW, outH, px, py, depth, rgb) {
  if (px < 0 || px >= outW || py < 0 || py >= outH) return;
  const idx = py * outW + px;
  if (depth >= zbuf[idx]) {
    zbuf[idx] = depth;
    const off = idx * 4;
    data[off] = rgb[0];
    data[off + 1] = rgb[1];
    data[off + 2] = rgb[2];
    data[off + 3] = 255;
  }
}

// 3D四辺形をZバッファ付きでラスタライズ（極小セル消失防止フォールバック付き）
function fillQuad3DZ(data, zbuf, outW, outH, q0, q1, q2, q3, rgb) {
  const minX = Math.max(0, Math.floor(Math.min(q0.x, q1.x, q2.x, q3.x)));
  const maxX = Math.min(outW - 1, Math.ceil(Math.max(q0.x, q1.x, q2.x, q3.x)));
  const minY = Math.max(0, Math.floor(Math.min(q0.y, q1.y, q2.y, q3.y)));
  const maxY = Math.min(outH - 1, Math.ceil(Math.max(q0.y, q1.y, q2.y, q3.y)));
  const avgD = (q0.depth + q1.depth + q2.depth + q3.depth) * 0.25;

  let drawn = false;
  const drawTri = (a, b, c) => {
    const denom = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(denom) < 1e-5) return;
    const inv = 1.0 / denom;
    for (let py = minY; py <= maxY; py++) {
      const cy = py + 0.5;
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        const w0 = ((b.y - c.y) * (cx - c.x) + (c.x - b.x) * (cy - c.y)) * inv;
        const w1 = ((c.y - a.y) * (cx - c.x) + (a.x - c.x) * (cy - c.y)) * inv;
        const w2 = 1.0 - w0 - w1;
        if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) {
          const dp = w0 * a.depth + w1 * b.depth + w2 * c.depth;
          drawPixelZ(data, zbuf, outW, outH, px, py, dp, rgb);
          drawn = true;
        }
      }
    }
  };

  drawTri(q0, q1, q2);
  drawTri(q0, q2, q3);

  // 極小幅セル（1pxアンテナ・細い配管など）がサンプリング隙間をすり抜けるのを防ぐ
  if (!drawn) {
    const cx = Math.round((q0.x + q1.x + q2.x + q3.x) * 0.25);
    const cy = Math.round((q0.y + q1.y + q2.y + q3.y) * 0.25);
    drawPixelZ(data, zbuf, outW, outH, cx, cy, avgD, rgb);
  }
}

// 3D線分 (Bresenham + 補間深度) をZバッファ付きで描画する
function drawSegment3DZ(data, zbuf, outW, outH, dirName, p0, p1, rgb, length, rect, roofOffsetY) {
  const a = projectRoofPoint(dirName, p0[0], p0[1], p0[2], length, rect, roofOffsetY);
  const b = projectRoofPoint(dirName, p1[0], p1[1], p1[2], length, rect, roofOffsetY);
  let x0 = Math.round(a.x);
  let y0 = Math.round(a.y);
  const x1 = Math.round(b.x);
  const y1 = Math.round(b.y);
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  const total = Math.max(1, dx + dy);
  let step = 0;

  while (true) {
    const t = Math.min(1.0, step / total);
    const dp = a.depth + (b.depth - a.depth) * t;
    drawPixelZ(data, zbuf, outW, outH, x0, y0, dp, rgb);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
    step += 1;
  }
}

function resolveCellZ(heightMap, colorMap, ix, iy, gridW, gridH, maxHeightPx, smooth) {
  if (ix < 0 || ix >= gridW || iy < 0 || iy >= gridH) return 0;
  const idx = iy * gridW + ix;
  if (colorMap[idx * 4 + 3] === 0) return 0;
  const h = heightMap[idx];
  if (h <= 0) return 0;
  const raw = (h / 255.0) * maxHeightPx;
  return smooth ? raw : Math.max(0.5, Math.round(raw * 2) / 2);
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

  const maxHeightPx = Math.max(0.5, Math.min(4.0, Number(rawOpts.maxHeightPx) || 4.0));
  const smooth = Boolean(rawOpts.smooth);
  const shading = rawOpts.shading !== false;
  const layoutMode = rawOpts.layoutMode === 'compressed' ? 'compressed' : 'standard';
  const bgMode = rawOpts.bgMode === 'transparent' ? 'transparent' : 'e7ffff';
  const roofOffsetY = Number(rawOpts.roofOffsetY) || 0;

  const { length, outW, outH, rects } = getVehicleDirectionRects(rawOpts.length || 8, layoutMode);
  const canvas = makeCanvas(outW, outH);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(outW, outH);
  const data = imgData.data;

  if (bgMode === 'e7ffff') {
    for (let i = 0; i < outW * outH; i++) {
      const off = i * 4;
      data[off] = 231; data[off + 1] = 255; data[off + 2] = 255; data[off + 3] = 255;
    }
  }

  const zbuf = new Float32Array(outW * outH);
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

          // 天面 (z = zTop)
          const t00 = projectRoofPoint(dirName, u0, v0, zTop, length, rect, roofOffsetY);
          const t10 = projectRoofPoint(dirName, u1, v0, zTop, length, rect, roofOffsetY);
          const t11 = projectRoofPoint(dirName, u1, v1, zTop, length, rect, roofOffsetY);
          const t01 = projectRoofPoint(dirName, u0, v1, zTop, length, rect, roofOffsetY);
          fillQuad3DZ(data, zbuf, outW, outH, t00, t10, t11, t01, topRgb);

          // 見える側面のみ描画（隣セルより高い部分だけ）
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
            fillQuad3DZ(data, zbuf, outW, outH, pA0, pB0, pB1, pA1, sideRgb);
          }
        }
      }
    }

    // 2. パンタグラフ 3Dモデルのレンダリング
    for (const geom of pantoGeoms) {
      for (const seg of geom.segs) {
        drawSegment3DZ(data, zbuf, outW, outH, dirName, seg.p0, seg.p1, seg.rgb, length, rect, roofOffsetY);
      }
      for (const pt of geom.pts) {
        const pr = projectRoofPoint(dirName, pt.p[0], pt.p[1], pt.p[2], length, rect, roofOffsetY);
        drawPixelZ(data, zbuf, outW, outH, Math.round(pr.x), Math.round(pr.y), pr.depth, pt.rgb);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

// 生成された屋上機器キャンバス（背景 #E7FFFF または α=0 除外）を既存ベース画像へ重ねて合成する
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
        opx[dOff] = r;
        opx[dOff + 1] = g;
        opx[dOff + 2] = b;
        opx[dOff + 3] = 255;
      }
    }
  }
  ctx.putImageData(outData, 0, 0);
  return out;
}
