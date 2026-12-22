// 3D屋上機器ツールの異長混在シート対応（行別車両長検出・行別寸法レイアウト・下敷き描画）ヘルパー
import { getVehicleDirectionRects } from './roof-equipment-projection.js';
import { PAK128_TILE_SIZE, PAK128_STD_WIDTH, PAK128_CMP_TOP_PAD } from './pak128-vehicle-layout.js';
import {
  extractImageDataSafe,
  detectCompressedRowSpecs,
  detectStandardRowSpecs
} from './vehicle-row-layout.js';

// 複数行分の屋上機器出力レイアウト（行別outW/outH/y座標/区切り行集合）を計算する
export function computeMultiRowRoofLayout(rows, layoutMode = 'standard', pakSize = 'pak64', fallbackLength = 8) {
  const list = Array.isArray(rows) ? rows : [];
  const stdW = pakSize === 'pak128' ? PAK128_STD_WIDTH : 512;
  const stdH = pakSize === 'pak128' ? PAK128_TILE_SIZE : 64;

  const rowLayouts = list.map((cfg) => {
    const len = Math.max(3, Math.min(12, parseInt(cfg?.length, 10) || fallbackLength));
    const info = getVehicleDirectionRects(len, layoutMode, pakSize);
    return { length: len, outW: info.outW, outH: info.outH, rects: info.rects };
  });

  if (layoutMode !== 'compressed') {
    let y = 0;
    const placements = rowLayouts.map((rl, idx) => {
      const p = { ...rl, rowIndex: idx, y, stepY: stdH };
      y += stdH;
      return p;
    });
    return {
      outW: stdW,
      totalH: stdH * Math.max(1, list.length),
      stdH,
      placements,
      sepRows: new Set(),
      isMixedLengths: new Set(placements.map(p => p.length)).size > 1
    };
  }

  const maxW = Math.max(1, ...rowLayouts.map(r => r.outW));
  const sepRows = new Set();
  let y = 0;
  const placements = rowLayouts.map((rl, idx) => {
    const p = { ...rl, rowIndex: idx, y, stepY: rl.outH + 1 };
    y += rl.outH;
    if (idx < rowLayouts.length - 1) {
      sepRows.add(y);
      y += 1;
    }
    return p;
  });
  return {
    outW: maxW,
    totalH: Math.max(1, y),
    stdH,
    placements,
    sepRows,
    isMixedLengths: new Set(placements.map(p => p.length)).size > 1
  };
}

// ベース画像の画素データから行別車両長 (rowSpecs / rowLengths / isMixedLengths) を補完検出する
export function enhanceBaseRowSpecWithMixed(baseImg, baseSpec, fallbackLength = 8) {
  const bw = baseImg?.naturalWidth || baseImg?.width || 0;
  const bh = baseImg?.naturalHeight || baseImg?.height || 0;
  if (!bw || !bh) return baseSpec;

  const imgData = extractImageDataSafe(baseImg);
  if (!imgData) return baseSpec;

  // 単一長判定で未認識だった異長混在圧縮シート（pak64 / pak128）を自動救済
  if (!baseSpec?.recognized) {
    const s128 = detectCompressedRowSpecs(imgData, 'pak128', fallbackLength);
    const s64 = detectCompressedRowSpecs(imgData, 'pak64', fallbackLength);
    const use128 = s128 && s128.length > 0 && s128.some(r => r.effW === bw);
    const use64 = s64 && s64.length > 0 && s64.some(r => r.effW === bw);
    const chosen = (use128 && !use64) ? { pak: 'pak128', specs: s128 } : (use64 ? { pak: 'pak64', specs: s64 } : null);
    if (chosen) {
      return {
        pakSize: chosen.pak,
        layoutMode: 'compressed',
        rows: Math.min(16, chosen.specs.length),
        length: chosen.specs[0].len,
        rowLengths: chosen.specs.slice(0, 16).map(s => s.len),
        rowSpecs: chosen.specs.slice(0, 16),
        isMixedLengths: new Set(chosen.specs.map(s => s.len)).size > 1,
        recognized: true
      };
    }
    return baseSpec;
  }

  const pak = baseSpec.pakSize || 'pak64';
  const specs = baseSpec.layoutMode === 'compressed'
    ? detectCompressedRowSpecs(imgData, pak, baseSpec.length)
    : detectStandardRowSpecs(imgData, pak, baseSpec.length);

  if (Array.isArray(specs) && specs.length > 0) {
    const capped = specs.slice(0, 16);
    return {
      ...baseSpec,
      rows: capped.length,
      length: capped[0].len,
      rowLengths: capped.map(s => s.len),
      rowSpecs: capped,
      isMixedLengths: new Set(capped.map(s => s.len)).size > 1
    };
  }
  return baseSpec;
}

// 屋上機器モーダル起動時に各行を検出した車両長 (rowLengths) に同期させる
export function syncRoofRowsWithSpec(ctrl, spec, createEmptyFn, resizeFn) {
  ctrl._commitActiveRowMeta();
  const rowCount = Math.max(1, spec.rows || 1);
  const rowLengths = Array.isArray(spec.rowLengths) && spec.rowLengths.length > 0
    ? spec.rowLengths
    : Array.from({ length: rowCount }, () => spec.length || 8);

  while (ctrl.rowConfigs.length < rowCount) {
    const targetLen = rowLengths[ctrl.rowConfigs.length] || spec.length || 8;
    ctrl.rowConfigs.push(createEmptyFn(targetLen, []));
  }
  if (ctrl.rowConfigs.length > rowCount) {
    ctrl.rowConfigs.length = rowCount;
  }
  for (let i = 0; i < ctrl.rowConfigs.length; i++) {
    const targetLen = rowLengths[i] || spec.length || 8;
    if (ctrl.rowConfigs[i].length !== targetLen) {
      resizeFn(ctrl.rowConfigs[i], targetLen);
    }
  }
  ctrl.activeRowIdx = Math.min(ctrl.activeRowIdx, ctrl.rowConfigs.length - 1);
  ctrl._bindActiveRowRefs();
}

// 異長混在対応のプレビュー下敷き描画（各行ごとに元画像の rowSpec と出力先の rowConfig.length を対応付け）
export function drawMixedUnderlayForPreview(ctx, srcImg, {
  rows, layoutMode, pakSize = 'pak64', activeRowIdx = 0, previewAllRows = false, specImg = null, detectBaseFn
}) {
  const uw = srcImg?.naturalWidth || srcImg?.width || 0;
  const uh = srcImg?.naturalHeight || srcImg?.height || 0;
  if (!uw || !uh) return;

  const fallbackLen = rows?.[activeRowIdx]?.length || rows?.[0]?.length || 8;
  // トーン変換後の srcImg では黒区切りが #000018 等へ変化するため、行構成検出は元画像 (specImg) を優先する
  const srcSpec = detectBaseFn(specImg || srcImg, fallbackLen);
  const srcPak = srcSpec?.recognized ? (srcSpec.pakSize || pakSize) : pakSize;
  const isSrcStd = srcSpec?.recognized ? srcSpec.layoutMode === 'standard' : (uw === (srcPak === 'pak128' ? PAK128_STD_WIDTH : 512));
  const stdH = pakSize === 'pak128' ? PAK128_TILE_SIZE : 64;
  const srcStdH = srcPak === 'pak128' ? PAK128_TILE_SIZE : 64;
  // pak128 は標準プレビュー時も圧縮元の上部7pxパンタ余白を保持する
  const topPad = (pakSize === 'pak128' || srcPak === 'pak128') ? PAK128_CMP_TOP_PAD : 0;

  const srcRowSpecs = Array.isArray(srcSpec?.rowSpecs) && srcSpec.rowSpecs.length > 0 ? srcSpec.rowSpecs : null;
  const dstLayout = computeMultiRowRoofLayout(
    previewAllRows ? rows : [rows[activeRowIdx] || rows[0]],
    layoutMode,
    pakSize,
    fallbackLen
  );

  const drawPair = (srcRowIdx, dstP) => {
    const sRs = srcRowSpecs ? srcRowSpecs[Math.min(srcRowIdx, srcRowSpecs.length - 1)] : null;
    const srcLen = sRs ? sRs.len : (srcSpec?.layoutMode === 'compressed' ? srcSpec.length : dstP.length);
    const srcCmpInfo = getVehicleDirectionRects(srcLen, 'compressed', srcPak);
    const srcStepY = isSrcStd ? srcStdH : (srcCmpInfo.outH + 1);
    const srcRowsCount = Math.max(1, Math.floor((uh + (isSrcStd ? 0 : 1)) / srcStepY));
    const syOff = sRs ? sRs.y : (Math.min(srcRowIdx, srcRowsCount - 1) * srcStepY);
    const dyOff = dstP.y;
    const dstRects = dstP.rects;

    if (layoutMode === 'compressed') {
      if (!isSrcStd && uw === dstP.outW && srcLen === dstP.length && syOff + dstP.outH <= uh) {
        ctx.drawImage(srcImg, 0, syOff, dstP.outW, dstP.outH, 0, dyOff, dstP.outW, dstP.outH);
      } else if (isSrcStd && syOff + srcStdH <= uh) {
        const srcStdRects = getVehicleDirectionRects(srcLen, 'standard', srcPak).rects;
        Object.values(dstRects).forEach((dr) => {
          const sr = srcStdRects[dr.dir];
          const cpTop = Math.min(topPad, sr.y, dr.y);
          const cw = Math.min(sr.w, dr.w), ch = Math.min(sr.h, dr.h) + cpTop;
          ctx.drawImage(srcImg, sr.x, syOff + sr.y - cpTop, cw, ch, dr.x + Math.round((dr.w - cw) / 2), dyOff + dr.y - cpTop, cw, ch);
        });
      } else if (!isSrcStd && syOff + srcCmpInfo.outH <= uh) {
        Object.values(srcCmpInfo.rects).forEach((sr) => {
          const dr = dstRects[sr.dir];
          const cpTop = Math.min(topPad, sr.y, dr.y);
          const cw = Math.min(sr.w, dr.w), ch = Math.min(sr.h, dr.h) + cpTop;
          if (sr.x + cw <= uw) ctx.drawImage(srcImg, sr.x, syOff + sr.y - cpTop, cw, ch, dr.x + Math.round((dr.w - cw) / 2), dyOff + dr.y - cpTop, cw, ch);
        });
      }
    } else if (isSrcStd && syOff + stdH <= uh && uw === dstP.outW) {
      ctx.drawImage(srcImg, 0, syOff, dstP.outW, stdH, 0, dyOff, dstP.outW, stdH);
    } else {
      Object.values(srcCmpInfo.rects).forEach((cr) => {
        const dr = dstRects[cr.dir];
        const cpTop = Math.min(topPad, cr.y, dr.y);
        const cw = Math.min(cr.w, dr.w), ch = Math.min(cr.h, dr.h) + cpTop;
        const dx = dr.x + Math.round((dr.w - cw) / 2);
        const dy = dyOff + dr.y - cpTop + (cr.dir === 'S' || cr.dir === 'E' || cr.dir === 'SE' ? (dr.h - Math.min(cr.h, dr.h)) : 0);
        if (cr.x + cw <= uw && syOff + cr.y - cpTop + ch <= uh) ctx.drawImage(srcImg, cr.x, syOff + cr.y - cpTop, cw, ch, dx, dy, cw, ch);
      });
    }
  };

  if (previewAllRows && dstLayout.placements.length > 1) {
    dstLayout.placements.forEach((p, idx) => drawPair(idx, p));
  } else {
    drawPair(activeRowIdx, dstLayout.placements[0]);
  }
}
