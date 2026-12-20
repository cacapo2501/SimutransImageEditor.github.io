// 屋上機器ツールのグリッド描画・8方向プレビュー描画・PNG入出力・メインアプリ適用ヘルパー
import { loadImageAsync } from './project-io.js';
import { Layer } from './layer.js';
import { getVehicleDirectionRects } from './roof-equipment-projection.js';
import { getRoofLayoutMetrics } from './roof-equipment-pak128.js';
import { detectBaseImageRowSpec, resolveTargetLayoutForBase } from './roof-row-manager.js';
import {
  buildBaseMaskUnderlayCanvas,
  applyProtectedBlurToCanvas
} from './roof-equipment-preview.js';
import {
  renderRoofEquipment8Dirs,
  renderMultiRowRoofEquipment8Dirs,
  compositeRoofOnBaseCanvas
} from './roof-equipment-renderer.js';

// 12 × (4*length) 平面エディタキャンバスを描画する
export function drawRoofGridCanvas(canvas, state, cellSize = 14) {
  if (!canvas || !state) return;
  const { gridW, gridH, heightMap, colorMap, pantographs, selectedPantoId, rectPreview, selection, floatingDrag } = state;
  const w = gridW * cellSize;
  const h = gridH * cellSize;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#181c22';
  ctx.fillRect(0, 0, w, h);

  // 中央縦線・4分割補助線
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= gridW; x++) {
    ctx.beginPath();
    ctx.moveTo(x * cellSize + 0.5, 0);
    ctx.lineTo(x * cellSize + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y <= gridH; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * cellSize + 0.5);
    ctx.lineTo(w, y * cellSize + 0.5);
    ctx.stroke();
  }

  // 登録セル描画（下地に色、右上に高さバーまたは明暗で高さ感表示）
  for (let iy = 0; iy < gridH; iy++) {
    for (let ix = 0; ix < gridW; ix++) {
      const idx = iy * gridW + ix;
      const hv = heightMap[idx];
      const a = colorMap[idx * 4 + 3];
      if (hv <= 0 || a === 0) continue;

      const r = colorMap[idx * 4];
      const g = colorMap[idx * 4 + 1];
      const b = colorMap[idx * 4 + 2];
      const px = ix * cellSize;
      const py = iy * cellSize;

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2);

      // 高さの視覚インジケータ (左端に白〜青のバー)
      const ratio = hv / 255;
      const barH = Math.max(2, Math.round((cellSize - 2) * ratio));
      ctx.fillStyle = ratio > 0.75 ? '#55d6ff' : '#ffd166';
      ctx.fillRect(px + 1, py + cellSize - 1 - barH, 2, barH);
    }
  }

  // 移動中の浮動選択バッファをプレビュー描画
  if (floatingDrag?.buf) {
    const { buf, curX0, curY0 } = floatingDrag;
    for (let dy = 0; dy < buf.h; dy++) {
      const iy = curY0 + dy;
      if (iy < 0 || iy >= gridH) continue;
      for (let dx = 0; dx < buf.w; dx++) {
        const ix = curX0 + dx;
        if (ix < 0 || ix >= gridW) continue;
        const idx = dy * buf.w + dx;
        const hv = buf.heightData[idx];
        const a = buf.colorData[idx * 4 + 3];
        if (hv <= 0 || a === 0) continue;
        const px = ix * cellSize;
        const py = iy * cellSize;
        ctx.fillStyle = `rgb(${buf.colorData[idx * 4]},${buf.colorData[idx * 4 + 1]},${buf.colorData[idx * 4 + 2]})`;
        ctx.fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2);
      }
    }
  }

  // 左右中心線（車体中心軸）
  ctx.strokeStyle = 'rgba(90, 180, 255, 0.45)';
  ctx.beginPath();
  ctx.moveTo((gridW / 2) * cellSize + 0.5, 0);
  ctx.lineTo((gridW / 2) * cellSize + 0.5, h);
  ctx.stroke();

  // 範囲選択ハイライト枠
  if (selection) {
    const sx = selection.x0 * cellSize;
    const sy = selection.y0 * cellSize;
    const sw = (selection.x1 - selection.x0 + 1) * cellSize;
    const sh = (selection.y1 - selection.y0 + 1) * cellSize;
    ctx.save();
    ctx.fillStyle = 'rgba(85, 214, 255, 0.14)';
    ctx.fillRect(sx, sy, sw, sh);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#00e5ff';
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
    ctx.restore();
  }

  // 矩形ツールプレビュー枠
  if (rectPreview) {
    const x0 = Math.min(rectPreview.x0, rectPreview.x1) * cellSize;
    const y0 = Math.min(rectPreview.y0, rectPreview.y1) * cellSize;
    const rw = (Math.abs(rectPreview.x1 - rectPreview.x0) + 1) * cellSize;
    const rh = (Math.abs(rectPreview.y1 - rectPreview.y0) + 1) * cellSize;
    ctx.strokeStyle = '#55d6ff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 + 1, y0 + 1, rw - 2, rh - 2);
  }

  // パンタグラフ配置位置マーカー (length=8基準の15%・菱形は21%サイズに一致させる)
  (pantographs || []).forEach((p, idx) => {
    const scale = Number(p.scale) || 1.0;
    const isDia = p.type === 'diamond';
    const lenRatio = (isDia ? 0.21 : 0.15) * scale * (32 / Math.max(16, gridH));
    const cx = (0.5 + (Number(p.uNorm) || 0)) * gridW * cellSize;
    const cy = (0.5 - (Number(p.vNorm) || 0)) * gridH * cellSize;
    const isSel = p.id === selectedPantoId;
    ctx.save();
    ctx.strokeStyle = isSel ? '#ff6b6b' : '#ffa94d';
    ctx.lineWidth = isSel ? 2.5 : 2;
    const bw = Math.max(9, (isDia ? 0.56 : 0.52) * scale * gridW * cellSize);
    const bh = Math.max(6, lenRatio * gridH * cellSize * 0.5);
    ctx.strokeRect(cx - bw, cy - bh, bw * 2, bh * 2);
    ctx.fillStyle = isSel ? '#ff6b6b' : '#ffa94d';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(`P${idx + 1}${p.raised ? '▲' : '▼'}`, cx - bw + 3, cy - bh + 11);
    ctx.restore();
  });
}

// テンプレートまたはベース画像から1行分（または全行分）を下敷きとしてプレビューへ描画する (pak64 / pak128)
function drawUnderlayForPreview(ctx, srcImg, { length, layoutMode, pakSize = 'pak64', rects, outW, outH, activeRowIdx, previewAllRows, rowCount }) {
  const uw = srcImg.naturalWidth || srcImg.width;
  const uh = srcImg.naturalHeight || srcImg.height;
  if (!uw || !uh) return;

  const srcSpec = detectBaseImageRowSpec(srcImg, length);
  const srcPak = srcSpec.recognized ? (srcSpec.pakSize || pakSize) : pakSize;
  const isSrcStd = srcSpec.recognized ? srcSpec.layoutMode === 'standard' : (uw === (srcPak === 'pak128' ? 1024 : 512));
  const srcLen = srcSpec.layoutMode === 'compressed' ? srcSpec.length : length;
  const srcCmpInfo = getVehicleDirectionRects(srcLen, 'compressed', srcPak);
  const dstCmpInfo = getVehicleDirectionRects(length, 'compressed', pakSize);
  const { stdW, stdH, topPad } = getRoofLayoutMetrics(length, layoutMode, pakSize);
  const srcStepY = isSrcStd ? (srcPak === 'pak128' ? 128 : 64) : (srcCmpInfo.outH + 1);
  const srcRows = Math.max(1, Math.floor((uh + (isSrcStd ? 0 : 1)) / srcStepY));
  const dstStepY = layoutMode === 'compressed' ? (dstCmpInfo.outH + 1) : stdH;

  const drawOneRow = (srcRow, dstRow) => {
    const syOff = Math.min(srcRow, srcRows - 1) * srcStepY;
    const dyOff = dstRow * dstStepY;
    if (layoutMode === 'compressed') {
      if (!isSrcStd && uw === dstCmpInfo.outW && syOff + dstCmpInfo.outH <= uh) {
        ctx.drawImage(srcImg, 0, syOff, dstCmpInfo.outW, dstCmpInfo.outH, 0, dyOff, dstCmpInfo.outW, dstCmpInfo.outH);
      } else if (isSrcStd && syOff + stdH <= uh) {
        const stdRects = getVehicleDirectionRects(length, 'standard', pakSize).rects;
        Object.values(rects).forEach((dr) => {
          const sr = stdRects[dr.dir];
          const cpTop = Math.min(topPad, sr.y, dr.y);
          ctx.drawImage(srcImg, sr.x, syOff + sr.y - cpTop, sr.w, sr.h + cpTop, dr.x, dyOff + dr.y - cpTop, dr.w, dr.h + cpTop);
        });
      } else if (!isSrcStd && syOff + srcCmpInfo.outH <= uh) {
        Object.values(srcCmpInfo.rects).forEach((sr) => {
          const dr = rects[sr.dir];
          const cw = Math.min(sr.w, dr.w), cpTop = Math.min(topPad, sr.y, dr.y), ch = Math.min(sr.h, dr.h) + cpTop;
          if (sr.x + cw <= uw) ctx.drawImage(srcImg, sr.x, syOff + sr.y - cpTop, cw, ch, dr.x + Math.round((dr.w - cw) / 2), dyOff + dr.y - cpTop, cw, ch);
        });
      }
    } else if (isSrcStd && syOff + stdH <= uh && uw === stdW) {
      ctx.drawImage(srcImg, 0, syOff, stdW, stdH, 0, dyOff, stdW, stdH);
    } else {
      Object.values(srcCmpInfo.rects).forEach((cr) => {
        const dr = rects[cr.dir];
        const cpTop = Math.min(topPad, cr.y, dr.y);
        const cw = Math.min(cr.w, dr.w), ch = Math.min(cr.h, dr.h) + cpTop;
        const dx = dr.x + Math.round((dr.w - cw) / 2);
        const dy = dyOff + dr.y - cpTop + (cr.dir === 'S' || cr.dir === 'E' || cr.dir === 'SE' ? (dr.h - Math.min(cr.h, dr.h)) : 0);
        if (cr.x + cw <= uw && syOff + cr.y - cpTop + ch <= uh) ctx.drawImage(srcImg, cr.x, syOff + cr.y - cpTop, cw, ch, dx, dy, cw, ch);
      });
    }
  };
  if (previewAllRows && rowCount > 1) { for (let r = 0; r < rowCount; r++) drawOneRow(r, r); }
  else drawOneRow(activeRowIdx, 0);
}

// 8方向 3D プレビューキャンバスを更新する（参考屋根下敷きON時は下にベース/テンプレート屋根を表示）
export function drawRoofPreviewCanvas({
  state,
  rowConfigs,
  activeRowIdx = 0,
  previewAllRows = true,
  renderOpts,
  previewZoom,
  baseImg,
  underlayImg,
  showUnderlay
}) {
  const prevCanvas = document.getElementById('re-preview-canvas');
  const outInfo = document.getElementById('lbl-re-out-info');
  const zoomLbl = document.getElementById('lbl-re-zoom');
  if (!prevCanvas) return null;

  const pakSize = renderOpts.pakSize === 'pak128' ? 'pak128' : 'pak64';
  const rows = Array.isArray(rowConfigs) && rowConfigs.length > 0 ? rowConfigs : [state];
  const isMulti = previewAllRows && rows.length > 1;
  const generated = isMulti
    ? renderMultiRowRoofEquipment8Dirs(rows, renderOpts)
    : renderRoofEquipment8Dirs(state, renderOpts);
  const { length, rects } = getVehicleDirectionRects(renderOpts.length, renderOpts.layoutMode, pakSize);
  const outW = generated.width;
  const outH = generated.height;

  if (outInfo) {
    const modeName = renderOpts.layoutMode === 'compressed' ? '圧縮配置' : '標準配置';
    const rowLabel = rows.length > 1 ? ` / 全${rows.length}行` : '';
    const resolved = baseImg ? resolveTargetLayoutForBase(baseImg, renderOpts.layoutMode, renderOpts.length, state?.app?.baseName || '', pakSize) : null;
    const convNote = resolved?.converted
      ? ` ※ベース適用時は${resolved.layoutMode === 'compressed' ? '圧縮配置' : '標準配置'}へ自動変換`
      : '';
    outInfo.textContent = `出力: ${outW}×${outH}px [${pakSize}] (${modeName}${rowLabel} / 屋根なし・機器のみ)${convNote}`;
  }

  prevCanvas.width = outW;
  prevCanvas.height = outH;
  prevCanvas.style.width = `${Math.round(outW * previewZoom)}px`;
  prevCanvas.style.height = `${Math.round(outH * previewZoom)}px`;
  if (zoomLbl) zoomLbl.textContent = `${Math.round(previewZoom * 100)}%`;

  const ctx = prevCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, outW, outH);

  let srcUnderlay = baseImg || underlayImg;
  const app = state?.app;
  if (showUnderlay && baseImg && app?.baseRgb) {
    // 順序1: ベース画像＋マスク画像（ぼかし前・既存屋上レイヤー除外）を先に合成
    srcUnderlay = buildBaseMaskUnderlayCanvas(app) || srcUnderlay;
  }

  if (showUnderlay && srcUnderlay) {
    drawUnderlayForPreview(ctx, srcUnderlay, {
      length,
      layoutMode: renderOpts.layoutMode,
      pakSize,
      rects,
      outW,
      outH,
      activeRowIdx,
      previewAllRows: isMulti,
      rowCount: rows.length
    });
    // 順序2: 屋上機器の合成
    const merged = compositeRoofOnBaseCanvas(prevCanvas, generated, {
      targetRow: isMulti ? -1 : 0,
      length,
      layoutMode: renderOpts.layoutMode,
      pakSize
    });
    if (merged) ctx.drawImage(merged, 0, 0);

    // 順序3: SpecialColor・背景色を保護したぼかしを最後に適用
    if (baseImg && app?.enableBlur && app.blurRadius > 0.001) {
      applyProtectedBlurToCanvas(prevCanvas, app.blurRadius, app.specialColors);
    }
  } else {
    if (renderOpts.bgMode === 'transparent') {
      // 透過アルファ出力時は #AAAAAA をプレビュー基準背景色として敷いて視認性を確保する
      ctx.fillStyle = '#AAAAAA';
      ctx.fillRect(0, 0, outW, outH);
    }
    ctx.drawImage(generated, 0, 0);
  }

  return generated;
}

// 高さマップまたは色マップPNGを読み込む
export async function importMapPngToState(file, kind, state) {
  if (!file || !state) return false;
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageAsync(url);
    const c = document.createElement('canvas');
    c.width = state.gridW;
    c.height = state.gridH;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, state.gridW, state.gridH);
    const data = ctx.getImageData(0, 0, state.gridW, state.gridH).data;

    for (let i = 0; i < state.gridW * state.gridH; i++) {
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
      if (kind === 'height') {
        const lum = a === 0 ? 0 : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        state.heightMap[i] = lum;
        if (lum > 0 && state.colorMap[i * 4 + 3] === 0) {
          state.colorMap[i * 4] = 208;
          state.colorMap[i * 4 + 1] = 214;
          state.colorMap[i * 4 + 2] = 220;
          state.colorMap[i * 4 + 3] = 255;
        }
      } else {
        const isBg = a === 0 || (r === 231 && g === 255 && b === 255);
        if (isBg) {
          state.colorMap[i * 4 + 3] = 0;
        } else {
          state.colorMap[i * 4] = r;
          state.colorMap[i * 4 + 1] = g;
          state.colorMap[i * 4 + 2] = b;
          state.colorMap[i * 4 + 3] = 255;
          if (state.heightMap[i] === 0) state.heightMap[i] = 128;
        }
      }
    }
    return true;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 高さマップと色マップをそれぞれPNGダウンロード保存する
export function exportMapsToPng(state) {
  if (!state) return;
  const saveCanvas = (c, filename) => {
    c.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  };

  const hc = document.createElement('canvas');
  hc.width = state.gridW; hc.height = state.gridH;
  const hCtx = hc.getContext('2d');
  const hImg = hCtx.createImageData(state.gridW, state.gridH);
  for (let i = 0; i < state.gridW * state.gridH; i++) {
    const v = state.heightMap[i];
    hImg.data[i * 4] = v; hImg.data[i * 4 + 1] = v; hImg.data[i * 4 + 2] = v; hImg.data[i * 4 + 3] = 255;
  }
  hCtx.putImageData(hImg, 0, 0);
  saveCanvas(hc, `roof_height_${state.gridW}x${state.gridH}.png`);

  const cc = document.createElement('canvas');
  cc.width = state.gridW; cc.height = state.gridH;
  const cCtx = cc.getContext('2d');
  const cImg = cCtx.createImageData(state.gridW, state.gridH);
  cImg.data.set(state.colorMap);
  cCtx.putImageData(cImg, 0, 0);
  saveCanvas(cc, `roof_color_${state.gridW}x${state.gridH}.png`);
}

// レンダリング結果の屋上機器キャンバスをストラクチャーレイヤーとしてアプリへ追加する
export function addRoofAsStructureLayer(app, roofCanvas, length, transparentE7ffff = false, pakSize = 'pak64') {
  if (!app || !app.baseImage) {
    alert('先にベース画像を開くか、新規作成してください。');
    return false;
  }
  const activeMaskId = app.maskMgr?.getActive()?.id ?? null;
  const rw = roofCanvas.width;
  const rh = roofCanvas.height;
  const layer = new Layer({
    name: `roof_equip_${pakSize === 'pak128' ? 'pak128_' : ''}len${length}.png`,
    imageElement: roofCanvas,
    canvasW: app.baseW,
    canvasH: app.baseH,
    layerType: 'structure',
    corners: [[0, 0], [rw, 0], [rw, rh], [0, rh]],
    transparentE7ffff,
    targetMaskId: activeMaskId
  });
  app.layers.push(layer);
  app.activeIdx = app.layers.length - 1;
  app.refreshLayerList();
  app.layerManager?.syncActiveUI?.();
  app.markDirty();
  app.render();
  return true;
}
