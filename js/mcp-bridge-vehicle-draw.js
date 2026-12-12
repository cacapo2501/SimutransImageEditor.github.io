/**
 * ベース画像の明るさ基準部位マップを用いて MCP から車両の窓(底面4〜5px)・扉(1〜5px)・
 * 帯/面塗り分けを全方向一括描画・取得するためのブラウザ側ハンドラモジュール
 */
import {
  detectVehicleSheetLayout,
  computeMirroredPixelColor,
  resolveSourceRegionColor
} from './paint-vehicle-mirror-math.js';
import {
  analyzeAllRegionsForRow,
  getOrderedSideColsFromFront,
  planSidePixelsFromBottom
} from './paint-vehicle-region-solver.js';
import { parseHexColor } from './color-utils.js';

const ALL_DIRS = ['S', 'E', 'SE', 'SW', 'N', 'W', 'NW', 'NE'];

function renderImageToRgba(img, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (img) ctx.drawImage(img, 0, 0);
  return { canvas: c, ctx, imgData: ctx.getImageData(0, 0, w, h) };
}

function encodeSlotAsciiMap(slotAnalysis) {
  const code = { front: 'F', side: 'S', roof: 'R', none: '.' };
  return slotAnalysis.regionGrid.map(row => row.map(r => code[r] || '.').join(''));
}

/** ベース画像の明るさ基準領域マップをMCP向けに構築して返す */
export function getVehicleRegionsForMcp(app, params = {}) {
  if (!app.baseImage || !app.baseW || !app.baseH) {
    throw new Error('ベース画像が読み込まれていません。');
  }
  const w = app.baseW;
  const h = app.baseH;
  const layoutInfo = detectVehicleSheetLayout(w, h, app.baseName, params.overrideLen || 'auto');
  if (!layoutInfo) {
    return { baseName: app.baseName, width: w, height: h, detected: false, layoutInfo: null, rows: [] };
  }

  const { imgData } = renderImageToRgba(app.baseImage, w, h);
  const targetRow = params.rowIndex !== undefined ? Math.max(0, Math.min(layoutInfo.rows - 1, parseInt(params.rowIndex, 10) || 0)) : null;
  const rowIndices = targetRow !== null ? [targetRow] : Array.from({ length: layoutInfo.rows }, (_, i) => i);

  const rows = rowIndices.map((rIdx) => {
    const rMap = analyzeAllRegionsForRow(imgData.data, w, h, layoutInfo, rIdx);
    const directions = {};
    for (const [dir, a] of rMap.entries()) {
      const orderedSide = getOrderedSideColsFromFront(a);
      directions[dir] = {
        rect: { x: a.sx, y: a.sy, w: a.sw, h: a.sh },
        splitX: a.splitX,
        sideColCount: orderedSide.length,
        frontColCount: a.frontCols.length,
        orderedSideLocalXs: orderedSide,
        bottomYByCol: a.bottomYByCol,
        metrics: a.metrics,
        asciiMap: params.includeAsciiMap === false ? undefined : encodeSlotAsciiMap(a)
      };
    }
    return { rowIndex: rIdx, directions };
  });

  return {
    baseName: app.baseName,
    width: w,
    height: h,
    detected: true,
    conventions: {
      legend: 'F=正面(赤), S=側面(青), R=屋根(緑), .=背景/影',
      windowHeightFromSideBottom: [4, 5],
      doorHeightFromSideBottom: [1, 2, 3, 4, 5]
    },
    layoutInfo,
    rows
  };
}

/** 方向・面ごとの基準壁色（影差分の起点）を1ピクセル抽出する */
function sampleWallPixel(baseData, w, slotAnalysis, targetRegion) {
  const { sx, sy, sw, sh, regionGrid, bottomYByCol } = slotAnalysis;
  for (const lx of (targetRegion === 'front' ? slotAnalysis.frontCols : slotAnalysis.sideCols)) {
    const bot = bottomYByCol[lx];
    if (bot < 0) continue;
    for (let dy = 1; dy <= 3; dy++) {
      const ly = bot - dy;
      if (ly < 0 || ly >= sh) continue;
      if (regionGrid[ly]?.[lx] === targetRegion) {
        const idx = ((sy + ly) * w + (sx + lx)) * 4;
        return [baseData[idx], baseData[idx + 1], baseData[idx + 2], baseData[idx + 3]];
      }
    }
  }
  for (let ly = 0; ly < sh; ly++) {
    for (let lx = 0; lx < sw; lx++) {
      if (regionGrid[ly]?.[lx] === targetRegion) {
        const idx = ((sy + ly) * w + (sx + lx)) * 4;
        return [baseData[idx], baseData[idx + 1], baseData[idx + 2], baseData[idx + 3]];
      }
    }
  }
  return null;
}

/** 範囲・ステップまたは明示列から対象列配列を解決する */
function expandSideSpec(spec, orderedLen) {
  const out = { ...spec };
  if (Array.isArray(spec.sideColRange) && spec.sideColRange.length >= 2) {
    const a = Math.max(0, Math.round(spec.sideColRange[0]));
    const b = Math.min(orderedLen - 1, Math.round(spec.sideColRange[1]));
    const step = Math.max(1, Math.round(spec.step || 1));
    const span = Math.max(1, Math.round(spec.colSpan || 1));
    const cols = new Set(Array.isArray(spec.sideCols) ? spec.sideCols : []);
    for (let i = Math.min(a, b); i <= Math.max(a, b); i += step) {
      for (let d = 0; d < span; d++) {
        if (i + d < orderedLen) cols.add(i + d);
      }
    }
    out.sideCols = [...cols];
  } else if (Array.isArray(spec.sideRangeRatio) && spec.sideRangeRatio.length >= 2 && orderedLen > 0) {
    const maxI = orderedLen - 1;
    const a = Math.round(Math.max(0, Math.min(1, spec.sideRangeRatio[0])) * maxI);
    const b = Math.round(Math.max(0, Math.min(1, spec.sideRangeRatio[1])) * maxI);
    const step = Math.max(1, Math.round(spec.step || 1));
    const span = Math.max(1, Math.round(spec.colSpan || 1));
    const cols = new Set(Array.isArray(spec.sideCols) ? spec.sideCols : []);
    for (let i = Math.min(a, b); i <= Math.max(a, b); i += step) {
      for (let d = 0; d < span; d++) {
        if (i + d < orderedLen) cols.add(i + d);
      }
    }
    out.sideCols = [...cols];
  } else if (Array.isArray(spec.sideCols) && (spec.colSpan || 1) > 1) {
    const span = Math.max(1, Math.round(spec.colSpan || 1));
    const cols = new Set();
    for (const base of spec.sideCols) {
      for (let d = 0; d < span; d++) {
        const idx = Math.round(base) + d;
        if (idx >= 0 && idx < orderedLen) cols.add(idx);
      }
    }
    out.sideCols = [...cols];
  }
  return out;
}

/**
 * 明るさ基準の部位マップを元に、窓(底面4〜5px)・扉(底面1〜5px)・帯/面を一括描画する
 */
export async function drawVehicleFeaturesViaMcp(app, params = {}) {
  if (!app.baseImage || !app.baseW || !app.baseH) {
    throw new Error('ベース画像が読み込まれていません。');
  }
  const w = app.baseW;
  const h = app.baseH;
  const layoutInfo = detectVehicleSheetLayout(w, h, app.baseName, params.overrideLen || 'auto');
  if (!layoutInfo) {
    throw new Error(`車両フォーマットが検出できません (${w}x${h})。`);
  }

  const target = params.target === 'mask' ? 'mask' : 'base';
  const baseObj = renderImageToRgba(app.baseImage, w, h);
  const baseData = baseObj.imgData.data;

  // マスク対象で未作成の場合は透明キャンバスを新規ベースにする
  const targetObj = target === 'mask'
    ? renderImageToRgba(app.maskImage || null, w, h)
    : baseObj;
  const outImgData = targetObj.imgData;
  const d = outImgData.data;
  const targetBaseline = new Uint8ClampedArray(d);

  const rowIndices = Array.isArray(params.rowIndices) && params.rowIndices.length
    ? params.rowIndices.map(r => Math.max(0, Math.min(layoutInfo.rows - 1, Math.round(r))))
    : [Math.max(0, Math.min(layoutInfo.rows - 1, parseInt(params.rowIndex, 10) || 0))];

  const targetDirs = Array.isArray(params.directions) && params.directions.length
    ? params.directions.filter(dir => ALL_DIRS.includes(dir))
    : ALL_DIRS;

  const sameColor = params.sameColor !== undefined ? Boolean(params.sameColor) : (target === 'mask');
  const shadowMode = params.shadowMode || (target === 'mask' ? 'direct' : 'wall_diff');
  const shadowStrengthPct = params.shadowStrengthPct ?? 100;
  const windowMode = params.windowMode || (target === 'base' ? 'region_force' : 'none');
  const refDir = ALL_DIRS.includes(params.referenceDir) ? params.referenceDir : 'S';

  let written = 0;
  const putAdaptedPixel = (gx, gy, hexColor, slotAnalysis, region, isWindowLike) => {
    if (gx < 0 || gx >= w || gy < 0 || gy >= h) return;
    const rawRgba = parseHexColor(hexColor);
    const dstIdx = (gy * w + gx) * 4;
    const dstBase = [baseData[dstIdx], baseData[dstIdx + 1], baseData[dstIdx + 2], baseData[dstIdx + 3]];

    let out;
    if (sameColor) {
      out = rawRgba;
    } else if (slotAnalysis.dir === refDir) {
      out = isWindowLike
        ? resolveSourceRegionColor(rawRgba, refDir, region, windowMode, false)
        : rawRgba;
    } else {
      const refSlot = slotAnalysis._refSlot;
      const srcBase = refSlot ? sampleWallPixel(baseData, w, refSlot, region) : null;
      out = computeMirroredPixelColor({
        drawRgba: rawRgba,
        srcBaseRgba: srcBase || dstBase,
        dstBaseRgba: dstBase,
        srcDir: refDir,
        dstDir: slotAnalysis.dir,
        srcRegion: region,
        dstRegion: region,
        swapWindowColors: true,
        windowMode,
        shadowMode,
        shadowStrengthPct,
        avoidSpecial: target === 'base',
        specialColors: app.specialColors,
        sameColor: false
      });
    }

    // ベース未描画ならそのまま、透明マスクならα=255で上書き
    d[dstIdx] = out[0];
    d[dstIdx + 1] = out[1];
    d[dstIdx + 2] = out[2];
    d[dstIdx + 3] = out[3];
    written++;
  };

  for (const rIdx of rowIndices) {
    const rowMap = analyzeAllRegionsForRow(baseData, w, h, layoutInfo, rIdx);
    const refSlot = rowMap.get(refDir) || null;

    for (const dir of targetDirs) {
      const slotA = rowMap.get(dir);
      if (!slotA) continue;
      slotA._refSlot = refSlot;
      const orderedSideLen = getOrderedSideColsFromFront(slotA).length;

      // 1. 面塗り・帯描画 (regionFills)
      for (const rf of (params.regionFills || [])) {
        const reg = rf.region || 'side';
        const color = rf.color || '#FF0000';
        if (reg === 'side' && (rf.heightsFromBottom || rf.sideCols || rf.sideRatios)) {
          const pts = planSidePixelsFromBottom(slotA, {
            ...expandSideSpec(rf, orderedSideLen),
            allSideCols: !rf.sideCols && !rf.sideRatios && !rf.sideColRange && !rf.sideRangeRatio,
            heightsFromBottom: rf.heightsFromBottom || [1, 2, 3, 4, 5, 6]
          });
          for (const p of pts) putAdaptedPixel(p.gx, p.gy, color, slotA, 'side', false);
        } else {
          for (let ly = 0; ly < slotA.sh; ly++) {
            for (let lx = 0; lx < slotA.sw; lx++) {
              if (slotA.regionGrid[ly]?.[lx] !== reg) continue;
              if (Array.isArray(rf.heightsFromBottom) && slotA.bottomYByCol[lx] >= 0) {
                const hPx = slotA.bottomYByCol[lx] - ly + 1;
                if (!rf.heightsFromBottom.includes(hPx)) continue;
              }
              putAdaptedPixel(slotA.sx + lx, slotA.sy + ly, color, slotA, reg, false);
            }
          }
        }
      }

      // 2. 窓描画 (側面の底面から4px, 5px目)
      for (const win of (params.windows || [])) {
        const exp = expandSideSpec(win, orderedSideLen);
        const heights = Array.isArray(win.heightsFromBottom) && win.heightsFromBottom.length
          ? win.heightsFromBottom
          : [4, 5];
        const pts = planSidePixelsFromBottom(slotA, {
          sideCols: exp.sideCols,
          sideRatios: exp.sideRatios,
          colSpan: exp.colSpan,
          allSideCols: Boolean(win.allSideCols),
          heightsFromBottom: heights
        });
        const winColor = win.color || '#4D4D4D';
        for (const p of pts) {
          putAdaptedPixel(p.gx, p.gy, winColor, slotA, 'side', true);
        }
      }

      // 3. 正面窓描画 (frontWindows)
      for (const fwin of (params.frontWindows || [])) {
        const frontCols = slotA.frontCols || [];
        if (!frontCols.length) continue;
        const heights = Array.isArray(fwin.heightsFromBottom) && fwin.heightsFromBottom.length
          ? fwin.heightsFromBottom
          : [4, 5];
        const chosenXs = new Set();
        if (Array.isArray(fwin.cols)) {
          fwin.cols.forEach(i => { if (frontCols[i] !== undefined) chosenXs.add(frontCols[i]); });
        } else {
          const ratios = Array.isArray(fwin.colRatios) ? fwin.colRatios : [0.25, 0.75];
          ratios.forEach(r => {
            const idx = Math.round(Math.max(0, Math.min(1, r)) * (frontCols.length - 1));
            chosenXs.add(frontCols[idx]);
          });
        }
        const fColor = fwin.color || '#4D4D4D';
        for (const lx of chosenXs) {
          const bot = slotA.bottomYByCol[lx];
          if (bot < 0) continue;
          for (const hPx of heights) {
            const ly = bot - (Math.round(hPx) - 1);
            if (slotA.regionGrid[ly]?.[lx] === 'front') {
              putAdaptedPixel(slotA.sx + lx, slotA.sy + ly, fColor, slotA, 'front', true);
            }
          }
        }
      }

      // 4. 扉描画 (側面の底面から1〜5px目、窓より後に描画して優先)
      for (const door of (params.doors || [])) {
        const exp = expandSideSpec(door, orderedSideLen);
        const heights = Array.isArray(door.heightsFromBottom) && door.heightsFromBottom.length
          ? door.heightsFromBottom
          : [1, 2, 3, 4, 5];
        const topWinHeights = new Set(door.topWindowHeights || [4, 5]);
        const pts = planSidePixelsFromBottom(slotA, {
          sideCols: exp.sideCols,
          sideRatios: exp.sideRatios,
          colSpan: exp.colSpan,
          heightsFromBottom: heights
        });
        const doorColor = door.color || '#595959';
        for (const p of pts) {
          const useDoorWin = Boolean(door.topWindowColor) && topWinHeights.has(p.heightFromBottom);
          putAdaptedPixel(
            p.gx,
            p.gy,
            useDoorWin ? door.topWindowColor : doorColor,
            slotA,
            'side',
            useDoorWin
          );
        }
      }
    }
  }

  // 未使用変数 lint 対策兼デバッグ確認
  void targetBaseline;

  targetObj.ctx.putImageData(outImgData, 0, 0);
  if (target === 'base') {
    app.applyBaseImage(targetObj.canvas, app.baseName, { resetMask: false, resetDat: false, isTransform: true });
  } else {
    app.applyMaskImage(targetObj.canvas, app.maskName || `${(app.baseName || 'image').replace(/\.png$/i, '')}_mask.png`);
  }
  if (app.paintEditor?.modal?.open && app.paintEditor.targetType === target) {
    app.paintEditor.ctx.clearRect(0, 0, w, h);
    app.paintEditor.ctx.drawImage(targetObj.canvas, 0, 0);
  }
  app.markDirty();
  app.render();

  return { ok: true, target, width: w, height: h, rowsProcessed: rowIndices, directions: targetDirs, writtenPixels: written };
}
