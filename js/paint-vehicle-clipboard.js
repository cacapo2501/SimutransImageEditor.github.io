// ペイントエディタ用の鉄道車両「行単位コピー＆ペースト」「N⇔S・E⇔W・NE⇔SW・NW⇔SE 方向反転コピー＆ペースト」UI・制御モジュール
import { getExpandedRowEntries } from './vehicle-series-state.js';
import { getRowSpecAtY, getRowSpecByIndex } from './vehicle-row-layout.js';
import {
  DIR_180_SWAP,
  makeScratchCanvas,
  getVehicleClipboardLayout,
  isVehicleClipboardTarget,
  swapRowCanvasDirections180,
  mapPixelsDirectionSwap
} from './paint-vehicle-dir-swap.js';

export {
  DIR_180_SWAP,
  getVehicleClipboardLayout,
  isVehicleClipboardTarget,
  swapRowCanvasDirections180
};

// 行番号選択UIから現在の対象行を取得する
export function getSelectedVehicleRowIndex(editor, layout = null) {
  const l = layout || getVehicleClipboardLayout(editor);
  const maxRow = Math.max(0, (l?.rows || 1) - 1);
  const sel = document.getElementById('sel-paint-vehicle-row');
  const val = parseInt(sel?.value ?? editor._selectedVehicleRow ?? 0, 10);
  return Number.isFinite(val) ? Math.max(0, Math.min(maxRow, val)) : 0;
}

// クリップボードと貼付先行の車両長・pak規格一致をチェックし、不一致なら禁止メッセージを出して false を返す
export function checkVehicleLengthCompatible(editor, clipboard, targetRowIdx = null) {
  if (!clipboard || !clipboard.vehicleLength) return true;
  const layout = getVehicleClipboardLayout(editor);
  if (!layout) return true;
  const rIdx = Number.isInteger(targetRowIdx) ? targetRowIdx : getSelectedVehicleRowIndex(editor, layout);
  const dstRow = getRowSpecByIndex(layout, rIdx);
  if (!dstRow) return true;
  if (clipboard.vehiclePakSize && layout.pakSize && clipboard.vehiclePakSize !== layout.pakSize) {
    editor?._showHint?.(`⚠️ pak規格が異なるため貼付できません (コピー元: ${clipboard.vehiclePakSize} / 貼付先: ${layout.pakSize})`);
    return false;
  }
  if (dstRow.len !== clipboard.vehicleLength) {
    const msg = `⚠️ 異なる車両長同士のコピー＆ペーストはできません (コピー元: len${clipboard.vehicleLength} / 貼付先: ${rIdx}行目 len${dstRow.len})`;
    editor?._showHint?.(msg);
    if (typeof alert === 'function') alert(msg);
    return false;
  }
  return true;
}

// キャンバス上の非描画クリック等から現在の行番号UIを同期する
export function syncVehicleRowFromPointer(editor, px, py) {
  const layout = getVehicleClipboardLayout(editor);
  if (!layout || py < 0 || py >= editor.height || px < 0 || px >= editor.width) return;
  if (editor.clipMgr?.floatingLayer) return;
  if (editor.currentTool !== 'hand' && !editor.currentTool?.endsWith('Select') && editor.currentTool !== 'wand' && editor.currentTool !== 'colorSelect') {
    return;
  }
  const rs = getRowSpecAtY(layout, py);
  const rowIdx = rs ? rs.rowIndex : Math.max(0, Math.min(layout.rows - 1, Math.floor(py / layout.rowStep)));
  editor._selectedVehicleRow = rowIdx;
  const sel = document.getElementById('sel-paint-vehicle-row');
  if (sel && String(sel.value) !== String(rowIdx)) {
    sel.value = String(rowIdx);
  }
}

// ツールバーの行単位コピー＆ペーストUIを現在の画像レイアウトに合わせて更新する
export function syncVehicleRowUi(editor) {
  const group = document.getElementById('paint-vehicle-row-group');
  const sel = document.getElementById('sel-paint-vehicle-row');
  const layout = getVehicleClipboardLayout(editor);

  if (group) group.style.display = layout ? '' : 'none';
  if (!layout || !sel) return;

  const prev = getSelectedVehicleRowIndex(editor, layout);
  const isSheet = editor.targetType === 'base' || editor.targetType === 'mask';
  const forms = isSheet ? getExpandedRowEntries(editor.app?.vehicleSeriesState?.forms || []) : [];

  sel.innerHTML = '';
  for (let r = 0; r < layout.rows; r++) {
    const opt = document.createElement('option');
    opt.value = String(r);
    const f = forms[r];
    const rs = getRowSpecByIndex(layout, r);
    const lenTag = rs?.len ? ` [len${rs.len}]` : '';
    opt.textContent = (f ? `${r}行: ${f.form.formName}${f.labelSuffix}` : `${r}行目`) + lenTag;
    sel.appendChild(opt);
  }
  const clamped = Math.max(0, Math.min(layout.rows - 1, prev));
  sel.value = String(clamped);
  editor._selectedVehicleRow = clamped;
}

// 指定行を1行単位でコピーする（reverse180=true 時は N⇔S・E⇔W・NE⇔SW・NW⇔SE を反転してコピー）
export function copyVehicleRow(editor, rowIdx = null, { reverse180 = false } = {}) {
  const layout = getVehicleClipboardLayout(editor);
  if (!layout || !editor.clipMgr) {
    editor?._showHint?.('⚠️ 車両フォーマット画像でのみ行単位コピーが使用できます');
    return false;
  }
  const targetRow = Number.isInteger(rowIdx) ? Math.max(0, Math.min(layout.rows - 1, rowIdx)) : getSelectedVehicleRowIndex(editor, layout);
  const rs = getRowSpecByIndex(layout, targetRow);
  const rowTop = rs.y;
  const rowW = layout.layout === 'compressed' && rs.effW ? Math.min(editor.width, rs.effW) : editor.width;
  const rowH = Math.min(rs.rowHeight, Math.max(1, editor.height - rowTop));

  const srcImg = editor.ctx.getImageData(0, rowTop, rowW, rowH);
  const rawCanvas = makeScratchCanvas(rowW, rowH);
  rawCanvas.getContext('2d').putImageData(srcImg, 0, 0);

  const finalCanvas = reverse180 ? swapRowCanvasDirections180(rawCanvas, { ...layout, rects: rs.rects || layout.rects }, makeScratchCanvas) : rawCanvas;
  editor.clipMgr.clipboard = {
    canvas: finalCanvas,
    width: rowW,
    height: rowH,
    srcX: 0,
    srcY: rowTop,
    mask: null,
    vehicleRowCopy: true,
    vehicleDirectionSwapped: reverse180,
    vehicleRowIndex: targetRow,
    vehicleLength: rs.len,
    vehiclePakSize: layout.pakSize
  };
  const modeMsg = reverse180 ? ' (N⇔S・E⇔W・NE⇔SW・NW⇔SE反転)' : '';
  editor._showHint(`📋 ${targetRow}行目 [len${rs.len}] をコピーしました${modeMsg} (${rowW}×${rowH}px)`);
  return true;
}

// 選択範囲があれば選択範囲を反対方向位置へ反転コピー、選択範囲がなければ指定行全体を反転コピーする
export function copyVehicleDirectionsSwapped(editor, rowIdx = null) {
  const layout = getVehicleClipboardLayout(editor);
  if (!layout || !editor.clipMgr) {
    editor?._showHint?.('⚠️ 車両フォーマット画像でのみ方向反転コピーが使用できます');
    return false;
  }
  if (editor.clipMgr.floatingLayer) {
    return swapFloatingVehicleDirections(editor);
  }
  if (!editor.selectionMask) {
    return copyVehicleRow(editor, rowIdx, { reverse180: true });
  }

  const fullImg = editor.ctx.getImageData(0, 0, editor.width, editor.height);
  const res = mapPixelsDirectionSwap(
    fullImg, editor.width, editor.height, 0, 0,
    editor.selectionMask, layout, editor.width, editor.height
  );
  if (!res) {
    editor._showHint('⚠️ 選択範囲が車両の8方向スロット内にないため反転コピーできません');
    return false;
  }

  const srcRs = Number.isInteger(res.rowIndex) ? getRowSpecByIndex(layout, res.rowIndex) : null;
  editor.clipMgr.clipboard = {
    canvas: res.canvas,
    width: res.width,
    height: res.height,
    srcX: res.srcX,
    srcY: res.srcY,
    mask: res.mask,
    vehicleRowCopy: false,
    vehicleDirectionSwapped: true,
    vehicleRowIndex: res.rowIndex,
    vehicleLength: srcRs ? srcRs.len : null,
    vehiclePakSize: layout.pakSize
  };
  editor._showHint(`🔄 選択範囲を N⇔S・E⇔W・NE⇔SW・NW⇔SE 反転コピーしました (${res.width}×${res.height}px)`);
  return true;
}

// フローティング貼り付け中の画像を車両8方向 (N⇔S・E⇔W・NE⇔SW・NW⇔SE) で反転する
export function swapFloatingVehicleDirections(editor) {
  const layout = getVehicleClipboardLayout(editor);
  const fl = editor?.clipMgr?.floatingLayer;
  if (!layout || !fl) return false;

  const flRs = getRowSpecAtY(layout, fl.y) || getRowSpecByIndex(layout, getSelectedVehicleRowIndex(editor, layout));
  if (fl.vehicleRowCopy && fl.x === 0 && fl.height <= flRs.rowHeight && !fl.copyMask) {
    fl.canvas = swapRowCanvasDirections180(fl.canvas, { ...layout, rects: flRs.rects || layout.rects }, makeScratchCanvas);
    fl.vehicleDirectionSwapped = !fl.vehicleDirectionSwapped;
    editor._drawOverlay();
    editor._showHint('🔄 貼付中の行画像を N⇔S・E⇔W・NE⇔SW・NW⇔SE 反転しました');
    return true;
  }

  const flImg = fl.canvas.getContext('2d').getImageData(0, 0, fl.width, fl.height);
  const res = mapPixelsDirectionSwap(
    flImg, fl.width, fl.height, fl.x, fl.y,
    fl.copyMask || null, layout, editor.width, editor.height
  );
  if (!res) {
    editor._showHint('⚠️ 貼付位置が車両の8方向枠外のため方向反転できません');
    return false;
  }

  fl.canvas = res.canvas;
  fl.width = res.width;
  fl.height = res.height;
  fl.x = res.srcX;
  fl.y = res.srcY;
  fl.copyMask = res.mask;
  fl.vehicleDirectionSwapped = !fl.vehicleDirectionSwapped;
  editor._drawOverlay();
  editor._showHint('🔄 貼付中の画像を N⇔S・E⇔W・NE⇔SW・NW⇔SE 反転位置へ移動しました');
  return true;
}

// クリップボード内容を指定行（行コピーなら行全体、部分コピーなら行内相対位置）へ直接貼り付ける
export function pasteVehicleClipboardToRow(editor, targetRowIdx = null) {
  const layout = getVehicleClipboardLayout(editor);
  const clipMgr = editor?.clipMgr;
  if (!layout || !clipMgr) return false;
  if (!clipMgr.clipboard) {
    alert('コピーされた画像がありません。先に行コピーまたは範囲コピーしてください。');
    return false;
  }
  if (clipMgr.floatingLayer) clipMgr.commitFloatingLayer({ restoreSelectTool: false });

  const cb = clipMgr.clipboard;
  const rowIdx = Number.isInteger(targetRowIdx) ? Math.max(0, Math.min(layout.rows - 1, targetRowIdx)) : getSelectedVehicleRowIndex(editor, layout);
  if (!checkVehicleLengthCompatible(editor, cb, rowIdx)) return false;
  const dstRs = getRowSpecByIndex(layout, rowIdx);
  const targetRowTop = dstRs.y;
  const maxRowH = Math.min(dstRs.rowHeight, Math.max(1, editor.height - targetRowTop));

  editor._pushHistory();
  const dstImg = editor.ctx.getImageData(0, 0, editor.width, editor.height);
  const dd = dstImg.data;
  const sd = cb.canvas.getContext('2d').getImageData(0, 0, cb.width, cb.height).data;

  if (cb.vehicleRowCopy) {
    const copyW = Math.min(cb.width, editor.width);
    const copyH = Math.min(cb.height, maxRowH);
    for (let sy = 0; sy < copyH; sy++) {
      const gy = targetRowTop + sy;
      for (let sx = 0; sx < copyW; sx++) {
        const sIdx = (sy * cb.width + sx) * 4;
        const dIdx = (gy * editor.width + sx) * 4;
        dd[dIdx] = sd[sIdx];
        dd[dIdx + 1] = sd[sIdx + 1];
        dd[dIdx + 2] = sd[sIdx + 2];
        dd[dIdx + 3] = sd[sIdx + 3];
      }
    }
    editor.selectionMask = null;
    editor.polyPoints = [];
  } else {
    const srcRow = Number.isInteger(cb.vehicleRowIndex)
      ? cb.vehicleRowIndex
      : (getRowSpecAtY(layout, cb.srcY)?.rowIndex ?? 0);
    const srcRs = getRowSpecByIndex(layout, srcRow);
    const dstY = targetRowTop + (cb.srcY - srcRs.y);
    const dstX = cb.srcX;
    for (let sy = 0; sy < cb.height; sy++) {
      const gy = dstY + sy;
      if (gy < 0 || gy >= editor.height) continue;
      for (let sx = 0; sx < cb.width; sx++) {
        const gx = dstX + sx;
        if (gx < 0 || gx >= editor.width) continue;
        const lPos = sy * cb.width + sx;
        if (cb.mask && cb.mask[lPos] !== 1) continue;
        const sIdx = lPos * 4;
        const dIdx = (gy * editor.width + gx) * 4;
        dd[dIdx] = sd[sIdx];
        dd[dIdx + 1] = sd[sIdx + 1];
        dd[dIdx + 2] = sd[sIdx + 2];
        dd[dIdx + 3] = sd[sIdx + 3];
      }
    }
  }

  editor.ctx.putImageData(dstImg, 0, 0);
  editor._drawOverlay();
  editor._updateStatus();
  editor._showHint(`✓ ${rowIdx}行目へ貼り付けました (Ctrl+Z で元に戻せます)`);
  return true;
}

// Ctrl+V 等でのフローティング貼付時の初期 Y 座標（行コピー時は選択中の行先頭に合わせる）を返す
export function resolveVehiclePasteInitY(editor, clipboard) {
  if (!clipboard) return 0;
  const layout = getVehicleClipboardLayout(editor);
  if (layout && clipboard.vehicleRowCopy) {
    return getRowSpecByIndex(layout, getSelectedVehicleRowIndex(editor, layout)).y;
  }
  return clipboard.srcY || 0;
}

// ツールバー・フローティングバーの車両行コピー＆反転ボタンイベントをバインドする
export function bindVehicleClipboardControls(editor) {
  const bind = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.onclick = fn;
  };
  const sel = document.getElementById('sel-paint-vehicle-row');
  if (sel) {
    sel.onchange = () => {
      editor._selectedVehicleRow = parseInt(sel.value, 10) || 0;
    };
  }
  bind('btn-paint-row-copy', () => copyVehicleRow(editor, null, { reverse180: false }));
  bind('btn-paint-row-copy-rev', () => copyVehicleDirectionsSwapped(editor));
  bind('btn-paint-row-paste', () => pasteVehicleClipboardToRow(editor));
  bind('btn-floating-vehicle-swap', () => swapFloatingVehicleDirections(editor));
}
