// 3D屋上機器レンダリング用 4×4 スーパーサンプリング (SSAA) Zバッファラスタライザ

export const SS_SCALE = 4; // 4×4 スーパーサンプリング倍率（アンチエイリアス＋太線描画用）

export function writeSubPixelZ(rgbBuf, hitMask, zbuf, ssW, ssH, sx, sy, depth, rgb) {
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
export function fillQuad3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, q0, q1, q2, q3, rgb) {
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
export function drawSegment3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, a, b, seg) {
  const ax = a.x * SS_SCALE, ay = a.y * SS_SCALE;
  const bx = b.x * SS_SCALE, by = b.y * SS_SCALE;
  const widthPx = Math.max(0.35, Number(seg.width) || 1.0);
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
      if (dx * dx + dy * dy <= r2) {
        const dp = a.depth + (b.depth - a.depth) * t;
        writeSubPixelZ(rgbBuf, hitMask, zbuf, ssW, ssH, sx, sy, dp, seg.rgb);
      }
    }
  }
}

// 丸形ポイント（碍子など）を SSAA Zバッファへ描画する
export function drawDisc3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, pr, pt) {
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

// パンタグラフの立体台座(新幹線カバー等)四辺形群を陰影付きで SSAA Zバッファへ描画する
export function drawQuadList3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, quads, sideFaces, projectFn, shadeFn, { shading, shadeStrength, sideShadeFn }) {
  if (!quads || quads.length === 0) return;
  for (const q of quads) {
    let factor = 1.0;
    if (q.face === 'top') {
      factor = shading ? Math.min(1.25, 1.08 + (shadeStrength - 1.0) * 0.12) : 1.0;
    } else {
      const sf = sideFaces.find(f => f.face === q.face);
      if (!sf) continue;
      factor = shading ? sideShadeFn(sf.factor, shadeStrength) : 1.0;
    }
    const p = q.pts.map(pt => projectFn(pt[0], pt[1], pt[2]));
    fillQuad3DSS(rgbBuf, hitMask, zbuf, ssW, ssH, p[0], p[1], p[2], p[3], shadeFn(q.rgb, factor));
  }
}
