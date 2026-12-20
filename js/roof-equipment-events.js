// 屋上機器モーダルのイベントバインド（グリッドマウス描画・パンタ設定・出力操作）
import { hexToRgb, rgbToHex } from './color-utils.js';
import { PANTOGRAPH_COLOR_PRESETS } from './roof-pantograph-templates.js';
import { renderMultiRowRoofEquipment8Dirs, convert24BitTo32BitAlphaCanvas } from './roof-equipment-renderer.js';
import { importMapPngToState, exportMapsToPng, addRoofAsStructureLayer } from './roof-equipment-io.js';
import { resolveTargetLayoutForBase } from './roof-row-manager.js';
import { getMaxRoofEquipHeight } from './roof-equipment-projection.js';
import {
  normalizeSelectionRect, isPointInSelection, extractRegionFromState, clearRegionInState,
  pasteBufferIntoState, copySelectionToClipboard, cutSelectionToClipboard,
  pasteClipboardAtSelection, deleteSelectionCells, nudgeSelection
} from './roof-selection-manager.js';

// 現在のpak規格上限(pak64:4.0 / pak128:6.0)にクランプした最大高さを取得
function getMaxRoofH(ctrl) {
  const cap = getMaxRoofEquipHeight(ctrl?.pakSize || 'pak64');
  const raw = parseFloat(document.getElementById('inp-re-max-h')?.value);
  return Number.isFinite(raw) ? Math.max(0.1, Math.min(cap, raw)) : cap;
}
// ブラシ高さ(px・小数点第一位)とUI表示・内部バイト値を同期する
function syncBrushHeightPx(ctrl, pxVal) {
  const maxH = getMaxRoofH(ctrl);
  const parsed = parseFloat(pxVal);
  const clampedPx = Math.max(0.1, Math.min(maxH, Math.round((Number.isFinite(parsed) ? parsed : (ctrl.brushHeightPx || 2.0)) * 10) / 10));
  ctrl.brushHeightPx = clampedPx;
  ctrl.brushHeight = Math.max(1, Math.min(255, Math.round((clampedPx / maxH) * 255)));
  const rng = document.getElementById('rng-re-height'), inp = document.getElementById('inp-re-height'), lbl = document.getElementById('lbl-re-height');
  if (rng) { rng.max = maxH.toFixed(1); rng.value = clampedPx.toFixed(1); }
  if (inp) { inp.max = maxH.toFixed(1); inp.value = clampedPx.toFixed(1); }
  if (lbl) lbl.textContent = `${clampedPx.toFixed(1)}px`;
}

export function bindRoofGridMouseEvents(ctrl) {
  const canvas = document.getElementById('re-grid-canvas');
  if (!canvas) return;

  const getCell = (e) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = ctrl.gridW / Math.max(1, rect.width);
    const scaleY = ctrl.gridH / Math.max(1, rect.height);
    const ix = Math.floor((e.clientX - rect.left) * scaleX);
    const iy = Math.floor((e.clientY - rect.top) * scaleY);
    return [Math.max(0, Math.min(ctrl.gridW - 1, ix)), Math.max(0, Math.min(ctrl.gridH - 1, iy))];
  };

  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onmousedown = (e) => {
    const [ix, iy] = getCell(e);
    if (e.button === 2 || ctrl.tool === 'erase') {
      ctrl._pushUndo();
      ctrl.isDrawing = true;
      ctrl.drawButton = 2;
      ctrl._setCell(ix, iy, 0, null);
      ctrl._redrawAll();
      return;
    }
    if (ctrl.tool === 'eyedrop') {
      const idx = iy * ctrl.gridW + ix;
      if (ctrl.heightMap[idx] > 0) {
        const maxH = getMaxRoofH(ctrl);
        const px = Math.max(0.1, Math.round(((ctrl.heightMap[idx] / 255) * maxH) * 10) / 10);
        syncBrushHeightPx(ctrl, px);
        const pickedHex = rgbToHex(ctrl.colorMap[idx * 4], ctrl.colorMap[idx * 4 + 1], ctrl.colorMap[idx * 4 + 2]);
        if (ctrl.paletteCtrl) {
          ctrl.paletteCtrl.setBrushColor(pickedHex);
        } else {
          ctrl.brushColor = pickedHex;
          const cInp = document.getElementById('inp-re-color');
          const cHex = document.getElementById('lbl-re-color-hex');
          if (cInp) cInp.value = ctrl.brushColor;
          if (cHex) cHex.textContent = ctrl.brushColor.toUpperCase();
        }
      }
      return;
    }
    if (ctrl.tool === 'stamp') {
      ctrl._applyStampAt(ix, iy);
      return;
    }
    if (ctrl.tool === 'select') {
      ctrl.isDrawing = true;
      if (isPointInSelection(ctrl.selection, ix, iy)) {
        ctrl._pushUndo();
        const buf = extractRegionFromState(ctrl, ctrl.selection);
        clearRegionInState(ctrl, ctrl.selection);
        ctrl.floatingDrag = { buf, startX: ix, startY: iy, origX0: ctrl.selection.x0, origY0: ctrl.selection.y0, curX0: ctrl.selection.x0, curY0: ctrl.selection.y0 };
        ctrl._redrawGrid();
      } else {
        ctrl.floatingDrag = null;
        ctrl.isSelectingRect = true;
        ctrl.rectStart = { x0: ix, y0: iy };
        ctrl.selection = { x0: ix, y0: iy, x1: ix, y1: iy };
        ctrl._redrawGrid();
      }
      return;
    }
    if (ctrl.tool === 'rect') {
      ctrl.isDrawing = true;
      ctrl.rectStart = { x0: ix, y0: iy };
      ctrl.rectPreview = { x0: ix, y0: iy, x1: ix, y1: iy };
      ctrl._redrawGrid();
      return;
    }
    ctrl._pushUndo();
    ctrl.isDrawing = true;
    ctrl.drawButton = 0;
    ctrl._setCell(ix, iy, ctrl.brushHeight, hexToRgb(ctrl.brushColor));
    ctrl._redrawAll();
  };

  window.addEventListener('mousemove', (e) => {
    if (!ctrl.isDrawing) return;
    const [ix, iy] = getCell(e);
    if (ctrl.tool === 'select') {
      if (ctrl.floatingDrag) {
        const fd = ctrl.floatingDrag;
        const dx = ix - fd.startX;
        const dy = iy - fd.startY;
        fd.curX0 = Math.max(1 - fd.buf.w, Math.min(ctrl.gridW - 1, fd.origX0 + dx));
        fd.curY0 = Math.max(1 - fd.buf.h, Math.min(ctrl.gridH - 1, fd.origY0 + dy));
        ctrl.selection = {
          x0: Math.max(0, fd.curX0),
          y0: Math.max(0, fd.curY0),
          x1: Math.min(ctrl.gridW - 1, fd.curX0 + fd.buf.w - 1),
          y1: Math.min(ctrl.gridH - 1, fd.curY0 + fd.buf.h - 1)
        };
        ctrl._redrawGrid();
      } else if (ctrl.isSelectingRect && ctrl.rectStart) {
        ctrl.selection = normalizeSelectionRect({ x0: ctrl.rectStart.x0, y0: ctrl.rectStart.y0, x1: ix, y1: iy }, ctrl.gridW, ctrl.gridH);
        ctrl._redrawGrid();
      }
      return;
    }
    if (ctrl.tool === 'rect' && ctrl.rectStart) {
      ctrl.rectPreview = { ...ctrl.rectStart, x1: ix, y1: iy };
      ctrl._redrawGrid();
      return;
    }
    if (ctrl.drawButton === 2 || ctrl.tool === 'erase') ctrl._setCell(ix, iy, 0, null);
    else ctrl._setCell(ix, iy, ctrl.brushHeight, hexToRgb(ctrl.brushColor));
    ctrl._redrawAll();
  });

  window.addEventListener('mouseup', () => {
    if (!ctrl.isDrawing) return;
    if (ctrl.tool === 'select') {
      if (ctrl.floatingDrag) {
        const fd = ctrl.floatingDrag;
        const placed = pasteBufferIntoState(ctrl, fd.buf, fd.curX0, fd.curY0, { skipEmpty: true });
        ctrl.selection = placed || normalizeSelectionRect({
          x0: fd.curX0, y0: fd.curY0, x1: fd.curX0 + fd.buf.w - 1, y1: fd.curY0 + fd.buf.h - 1
        }, ctrl.gridW, ctrl.gridH);
        ctrl.floatingDrag = null;
        ctrl._redrawAll();
      } else if (ctrl.isSelectingRect) {
        ctrl.isSelectingRect = false;
        ctrl.rectStart = null;
        ctrl._redrawGrid();
      }
      ctrl.isDrawing = false;
      return;
    }
    if (ctrl.tool === 'rect' && ctrl.rectPreview) {
      ctrl._pushUndo();
      const x0 = Math.min(ctrl.rectPreview.x0, ctrl.rectPreview.x1);
      const x1 = Math.max(ctrl.rectPreview.x0, ctrl.rectPreview.x1);
      const y0 = Math.min(ctrl.rectPreview.y0, ctrl.rectPreview.y1);
      const y1 = Math.max(ctrl.rectPreview.y0, ctrl.rectPreview.y1);
      const rgb = hexToRgb(ctrl.brushColor);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) ctrl._setCell(x, y, ctrl.brushHeight, rgb);
      }
      ctrl.rectStart = null;
      ctrl.rectPreview = null;
      ctrl._redrawAll();
    }
    ctrl.isDrawing = false;
  });
}

export function bindRoofModalEvents(ctrl) {
  const modal = document.getElementById('modal-roof-equipment');
  if (!modal || modal.dataset.bound === '1') return;
  modal.dataset.bound = '1';

  bindRoofGridMouseEvents(ctrl);
  document.getElementById('btn-re-close').onclick = () => modal.close();
  document.getElementById('btn-re-cancel').onclick = () => modal.close();
  document.getElementById('inp-re-row-count').onchange = (e) => ctrl.setRowCount(e.target.value);
  document.getElementById('btn-re-row-add').onclick = () => ctrl.addRow(false);
  document.getElementById('btn-re-row-dup').onclick = () => ctrl.addRow(true);
  document.getElementById('btn-re-row-copy').onclick = () => {
    const srcIdx = parseInt(document.getElementById('sel-re-copy-row')?.value, 10);
    if (Number.isFinite(srcIdx)) ctrl.copyFromRow(srcIdx);
  };
  document.getElementById('btn-re-row-del').onclick = () => ctrl.deleteActiveRow();
  document.getElementById('sel-re-pak')?.addEventListener('change', (e) => { ctrl._setPakSize(e.target.value, true); syncBrushHeightPx(ctrl, ctrl.brushHeightPx); });
  document.getElementById('sel-re-length').onchange = (e) => ctrl._resizeLength(e.target.value);
  document.getElementById('btn-re-undo').onclick = () => ctrl._undo();
  document.getElementById('btn-re-clear-map').onclick = () => {
    ctrl._pushUndo();
    ctrl.heightMap.fill(0);
    ctrl.colorMap.fill(0);
    ctrl._redrawAll();
  };

  const setActiveTool = (toolName) => {
    ctrl.tool = toolName;
    document.querySelectorAll('.btn-re-tool').forEach(b => b.classList.toggle('btn-primary', b.dataset.tool === toolName));
  };
  document.querySelectorAll('.btn-re-tool').forEach(btn => {
    btn.onclick = () => setActiveTool(btn.dataset.tool);
  });

  document.getElementById('btn-re-cut')?.addEventListener('click', () => cutSelectionToClipboard(ctrl));
  document.getElementById('btn-re-copy')?.addEventListener('click', () => copySelectionToClipboard(ctrl));
  document.getElementById('btn-re-paste')?.addEventListener('click', () => {
    if (pasteClipboardAtSelection(ctrl)) setActiveTool('select');
  });
  document.getElementById('btn-re-sel-del')?.addEventListener('click', () => deleteSelectionCells(ctrl));
  document.getElementById('btn-re-sel-clear')?.addEventListener('click', () => {
    ctrl.selection = null;
    ctrl.floatingDrag = null;
    ctrl._redrawGrid();
  });
  document.getElementById('btn-re-nudge-l')?.addEventListener('click', () => nudgeSelection(ctrl, -1, 0));
  document.getElementById('btn-re-nudge-r')?.addEventListener('click', () => nudgeSelection(ctrl, 1, 0));
  document.getElementById('btn-re-nudge-u')?.addEventListener('click', () => nudgeSelection(ctrl, 0, -1));
  document.getElementById('btn-re-nudge-d')?.addEventListener('click', () => nudgeSelection(ctrl, 0, 1));

  modal.addEventListener('keydown', (e) => {
    const tag = e.target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      if (copySelectionToClipboard(ctrl)) e.preventDefault();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
      if (cutSelectionToClipboard(ctrl)) e.preventDefault();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      if (pasteClipboardAtSelection(ctrl)) { setActiveTool('select'); e.preventDefault(); }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      ctrl._undo(); e.preventDefault();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && ctrl.selection) {
      deleteSelectionCells(ctrl); e.preventDefault();
    } else if (ctrl.tool === 'select' && ctrl.selection) {
      if (e.key === 'ArrowLeft') { nudgeSelection(ctrl, -1, 0); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { nudgeSelection(ctrl, 1, 0); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { nudgeSelection(ctrl, 0, -1); e.preventDefault(); }
      else if (e.key === 'ArrowDown') { nudgeSelection(ctrl, 0, 1); e.preventDefault(); }
    }
  });

  syncBrushHeightPx(ctrl, ctrl.brushHeightPx ?? 2.0);
  document.getElementById('rng-re-height').oninput = (e) => syncBrushHeightPx(ctrl, e.target.value);
  document.getElementById('inp-re-height').oninput = (e) => syncBrushHeightPx(ctrl, e.target.value);
  document.querySelectorAll('.btn-re-hpreset').forEach(b => { b.onclick = () => syncBrushHeightPx(ctrl, b.dataset.hpx); });

  ctrl.paletteCtrl?.bindEvents();
  document.getElementById('chk-re-mirror').onchange = (e) => { ctrl.mirrorX = e.target.checked; };
  document.getElementById('btn-re-stamp-center').onclick = () => ctrl._applyStampAt(10, Math.floor(ctrl.gridH / 2));

  document.getElementById('btn-re-load-height').onclick = async () => {
    const f = ctrl.pickFileFn ? await ctrl.pickFileFn('.png') : null;
    if (f && await importMapPngToState(f, 'height', ctrl)) ctrl._redrawAll();
  };
  document.getElementById('btn-re-load-color').onclick = async () => {
    const f = ctrl.pickFileFn ? await ctrl.pickFileFn('.png') : null;
    if (f && await importMapPngToState(f, 'color', ctrl)) ctrl._redrawAll();
  };
  document.getElementById('btn-re-save-maps').onclick = () => exportMapsToPng(ctrl);

  document.getElementById('btn-re-panto-add').onclick = () => {
    const np = ctrl._createDefaultPanto('single_arm', true, ctrl.pantographs.length === 0 ? 0.25 : -0.25);
    ctrl.pantographs.push(np);
    ctrl.selectedPantoId = np.id;
    ctrl._syncPantoControls();
    ctrl._redrawAll();
  };
  document.getElementById('btn-re-panto-del').onclick = () => {
    const idx = ctrl.pantographs.findIndex(p => p.id === ctrl.selectedPantoId);
    if (idx < 0) return;
    ctrl.pantographs.splice(idx, 1);
    ctrl.selectedPantoId = ctrl.pantographs[0]?.id || null;
    ctrl._syncPantoControls();
    ctrl._redrawAll();
  };

  const updPanto = (fn) => {
    const p = ctrl._getSelectedPanto();
    if (!p) return;
    fn(p);
    ctrl._redrawAll();
  };
  document.getElementById('sel-re-panto-type').onchange = (e) => updPanto(p => { p.type = e.target.value; });
  document.querySelectorAll('input[name="re-panto-state"]').forEach(r => {
    r.onchange = (e) => updPanto(p => { p.raised = e.target.value === 'up'; });
  });
  // スライダーは左が前(+vNorm)・右が後(-vNorm)になるよう符号を反転して対応付ける
  document.getElementById('rng-re-panto-v').oninput = (e) => updPanto(p => { p.vNorm = -(parseInt(e.target.value, 10) || 0) / 100; });
  document.querySelectorAll('.btn-re-pv').forEach(b => {
    b.onclick = () => {
      const vPct = parseInt(b.dataset.v, 10) || 0;
      document.getElementById('rng-re-panto-v').value = String(-vPct);
      updPanto(p => { p.vNorm = vPct / 100; });
    };
  });
  document.getElementById('sel-re-panto-facing').onchange = (e) => updPanto(p => { p.facing = parseInt(e.target.value, 10) || 1; });
  document.getElementById('inp-re-panto-scale').oninput = (e) => updPanto(p => { p.scale = parseFloat(e.target.value) || 1.0; });
  document.getElementById('sel-re-panto-preset').onchange = (e) => {
    const pre = PANTOGRAPH_COLOR_PRESETS.find(x => x.id === e.target.value);
    if (!pre) return;
    updPanto(p => {
      p.presetId = pre.id;
      p.colors = { ...pre.colors };
      ctrl._syncPantoControls();
    });
  };
  document.getElementById('inp-re-pc-frame').oninput = (e) => updPanto(p => { p.colors.frame = e.target.value; p.colors.frameHi = e.target.value; });
  document.getElementById('inp-re-pc-shoe').oninput = (e) => updPanto(p => { p.colors.shoe = e.target.value; });
  document.getElementById('inp-re-pc-ins').oninput = (e) => updPanto(p => { p.colors.insulator = e.target.value; });

  document.getElementById('inp-re-max-h')?.addEventListener('input', () => syncBrushHeightPx(ctrl, ctrl.brushHeightPx));
  document.getElementById('rng-re-shade-str')?.addEventListener('input', (e) => {
    const lbl = document.getElementById('lbl-re-shade-str');
    if (lbl) lbl.textContent = `${(parseFloat(e.target.value) || 1.0).toFixed(1)}×`;
  });
  const syncRoofOy = (rawVal) => {
    const v = parseFloat(rawVal);
    if (!Number.isFinite(v)) return;
    ctrl.roofOffsetY = Math.max(-4.0, Math.min(4.0, Math.round(v * 10) / 10));
    ctrl._commitActiveRowMeta();
    ctrl._renderRowBar();
    ctrl._redrawPreview();
  };
  document.getElementById('inp-re-roof-oy')?.addEventListener('input', (e) => syncRoofOy(e.target.value));
  document.getElementById('inp-re-roof-oy')?.addEventListener('change', (e) => syncRoofOy(e.target.value));
  document.getElementById('sel-re-layout')?.addEventListener('change', (e) => {
    ctrl._fitPreviewZoom?.(e.target.value);
    ctrl._redrawPreview();
  });
  ['inp-re-max-h', 'chk-re-smooth', 'chk-re-shading', 'rng-re-shade-str', 'sel-re-aa', 'sel-re-bg', 'chk-re-underlay', 'chk-re-preview-all'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => ctrl._redrawPreview());
    document.getElementById(id)?.addEventListener('input', () => ctrl._redrawPreview());
  });
  const updateCellSize = (nextSize) => {
    ctrl.cellSize = Math.max(6, Math.min(16, nextSize));
    const lbl = document.getElementById('lbl-re-cell-size');
    if (lbl) lbl.textContent = `${ctrl.cellSize}px`;
    ctrl._redrawGrid();
  };
  document.getElementById('btn-re-cell-out')?.addEventListener('click', () => updateCellSize(ctrl.cellSize - 1));
  document.getElementById('btn-re-cell-in')?.addEventListener('click', () => updateCellSize(ctrl.cellSize + 1));

  document.getElementById('btn-re-zoom-out').onclick = () => { ctrl.previewZoom = Math.max(0.5, ctrl.previewZoom - 0.5); ctrl._redrawPreview(); };
  document.getElementById('btn-re-zoom-in').onclick = () => { ctrl.previewZoom = Math.min(8.0, ctrl.previewZoom + 0.5); ctrl._redrawPreview(); };

  document.getElementById('btn-re-apply-layer').onclick = () => {
    const opts = ctrl._getRenderOpts();
    const isE7 = opts.bgMode === 'e7ffff';
    if (!isE7 && ctrl.app?.baseImage && !ctrl.app.baseHasAlpha) {
      // 24bit編集中の場合は背景#E7FFFFを#AAAAAA00とした32bitアルファ付きベースへ変換してから出力する
      const converted = convert24BitTo32BitAlphaCanvas(ctrl.app.baseImage);
      if (converted) ctrl.app.applyBaseImage(converted, ctrl.app.baseName, { resetMask: false, resetDat: false, isTransform: true });
    }
    // ベース画像が車両フォーマットの場合、UI選択と異なっていてもベース配置に合わせてレイヤー追加する
    const target = resolveTargetLayoutForBase(ctrl.app?.baseImage, opts.layoutMode, ctrl.length, ctrl.app?.baseName || '', opts.pakSize);
    const roof = renderMultiRowRoofEquipment8Dirs(ctrl.getRowConfigsForExport(), { ...opts, pakSize: target.pakSize, layoutMode: target.layoutMode, bgMode: isE7 ? 'e7ffff' : 'transparent' });
    if (addRoofAsStructureLayer(ctrl.app, roof, ctrl.length, isE7, target.pakSize)) modal.close();
  };
  document.getElementById('btn-re-apply-merge').onclick = () => ctrl._applyToBaseMerge();
  document.getElementById('btn-re-apply-new').onclick = () => {
    const opts = ctrl._getRenderOpts();
    const roof = renderMultiRowRoofEquipment8Dirs(ctrl.getRowConfigsForExport(), opts);
    const lenTag = ctrl.length === 10 ? 'A' : (ctrl.length === 11 ? 'B' : (ctrl.length === 12 ? 'C' : ctrl.length));
    const prefix = opts.pakSize === 'pak128' ? 'roof_equip_pak128_' : 'roof_equip_';
    const tag = `${opts.layoutMode === 'compressed' ? 'c' : 's'}${lenTag}`;
    const reset = !document.getElementById('chk-keep-state-on-base-load')?.checked;
    ctrl.app.applyBaseImage(roof, `${prefix}${tag}def.png`, { resetMask: reset, resetDat: reset, reason: '屋上機器3D生成' });
    ctrl.app.isDirty = true; ctrl.app.zoomFit(); ctrl.app.render(); modal.close();
  };
  document.getElementById('btn-re-export-png').onclick = () => {
    const opts = ctrl._getRenderOpts();
    const roof = renderMultiRowRoofEquipment8Dirs(ctrl.getRowConfigsForExport(), opts);
    roof.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `roof_equip_${opts.pakSize === 'pak128' ? 'pak128_' : ''}len${ctrl.length}_${opts.layoutMode}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  };
}
