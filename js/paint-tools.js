import { rgbaToHex, parseHexColor, colorHexToCss } from './color-utils.js';
import { isAlphaSupportedTarget } from './paint-palette-ui.js';
import {
  drawLineContinuous,
  floodFill,
  fillAllSameColor,
  magicWandMask,
  colorSelectMask,
  rasterizePolygonMask,
  drawSelectionOverlay,
  drawRectSelectionOverlay,
  drawGuidesOverlay
} from './paint-algorithms.js';

const SELECT_TOOLS = new Set(['rectSelect', 'polySelect', 'wand', 'colorSelect']);

export function resolveSelectionModeFromModifiers(baseMode, modifiers = null) {
  if (!modifiers) return baseMode || 'replace';
  const hasCtrl = Boolean(modifiers.ctrlKey || modifiers.metaKey);
  const hasShift = Boolean(modifiers.shiftKey);
  if (hasCtrl && hasShift) return 'intersect';
  if (hasCtrl) return 'add';
  if (hasShift) return 'subtract';
  return baseMode || 'replace';
}

export class PaintToolHandler {
  constructor(editor) {
    this.editor = editor;
  }

  // 指定ピクセルの色をスポイト採取する共通メソッド（32bitアルファ色にも対応）
  pickColorAt(px, py) {
    const ed = this.editor;
    if (px < 0 || px >= ed.width || py < 0 || py >= ed.height) return false;
    const p = ed.ctx.getImageData(px, py, 1, 1).data;
    const allowAlpha = isAlphaSupportedTarget(ed.targetType);
    if (!allowAlpha && p[3] === 0) return false;

    const hex = (allowAlpha && p[3] === 0)
      ? '#00000000'
      : rgbaToHex(p[0], p[1], p[2], allowAlpha ? p[3] : 255);
    ed.currentColor = hex;
    ed.selectedPaletteIndex = -1;
    // マスク編集時はスポイト取得のたびにパレットへ自動追加せず、既存パレット一致時のみ選択・強調表示する
    if ((ed.targetType === 'base' || ed.targetType === 'roofBase') && p[3] < 255) {
      ed.app.paletteManager.addColorToBasePalette(hex);
      ed._renderPaletteUI();
    }
    ed._updateCurrentColorUI({ scrollIntoView: true });
    const alphaTag = p[3] < 255 ? ` (A:${p[3]})` : '';
    const palTag = ed.selectedPaletteIndex >= 0 ? ' (パレット選択中)' : '';
    ed._showHint(`🎯 色を取得しました: ${hex}${alphaTag}${palTag}`);
    return true;
  }

  handlePointerDown(px, py, modifiers = null) {
    const ed = this.editor;
    if (ed.dialogs?.colorReplace?.handleCanvasPick(px, py)) return;
    if (ed.dialogs?.colorReplace?.isPicking()) return;
    if (ed.onionSkinMgr && ed.onionSkinMgr.handlePointerDown(px, py)) return;
    if (ed.clipMgr.handlePointerDown(px, py)) return;
    if (ed.currentTool === 'hand') return;
    if (ed.selMover && ed.selMover.handlePointerDown(px, py)) return;

    const isSelectTool = SELECT_TOOLS.has(ed.currentTool);
    const hasModifier = Boolean(modifiers && (modifiers.ctrlKey || modifiers.metaKey || modifiers.shiftKey));
    const effectiveMode = isSelectTool ? resolveSelectionModeFromModifiers(ed.selectionMode, modifiers) : ed.selectionMode;

    // 選択系ツール使用時かつ新規設定(replace)で既に選択範囲がある場合の挙動（Ctrl/Shift/Ctrl+Shift押下時は演算を優先）
    if (
      isSelectTool &&
      effectiveMode === 'replace' &&
      !hasModifier &&
      ed.selectionMask &&
      !(ed.currentTool === 'polySelect' && ed.polyPoints.length > 0)
    ) {
      const inside = px >= 0 && px < ed.width && py >= 0 && py < ed.height && ed.selectionMask[py * ed.width + px] === 1;
      if (inside && ed.selMover) {
        // 範囲内クリック（ドラッグ）で選択範囲を移動
        ed.selMover._beginMove(px, py);
      } else {
        // 範囲外クリックで選択範囲を解除
        ed.selectionMask = null;
        ed.polyPoints = [];
        ed._pendingSelectionMode = null;
        if (ed.selMover) ed.selMover.reset();
        ed._drawOverlay();
        ed._updateStatus();
      }
      return;
    }

    // 矩形塗りつぶし・矩形選択はキャンバス内であれば画像範囲外でもドラッグ開始を許可する
    const allowOutOfImage = ed.currentTool === 'rectFill' || ed.currentTool === 'rectSelect';
    if (!allowOutOfImage && (px < 0 || px >= ed.width || py < 0 || py >= ed.height)) return;

    if (ed.currentTool === 'picker') {
      this.pickColorAt(px, py);
      // スポイト実行後は前に使っていたツールに自動復帰
      ed.selectTool(ed.previousTool || 'pencil');
      return;
    }

    const [spx, spy] = ed.gridSnap ? ed.gridSnap.snapForTool(ed.currentTool, px, py) : [px, py];

    ed.isDrawing = true;
    ed.lastDrawPos = [spx, spy];

    if (ed.currentTool === 'pencil') {
      ed._pushHistory();
      ed.vehicleMirror?.beginStroke();
      ed._drawPixel(spx, spy);
      ed._renderDisplay?.();
    } else if (ed.currentTool === 'line') {
      ed.lineStart = [spx, spy];
    } else if (ed.currentTool === 'rectFill') {
      ed.rectFillStart = [px, py];
      this._syncOverlay([px, py]);
    } else if (ed.currentTool === 'bucket' || ed.currentTool === 'globalBucket') {
      ed._pushHistory();
      const before = ed.repeatMgr ? ed.repeatMgr.snapshotBefore() : null;
      const beforeMirror = ed.vehicleMirror ? ed.vehicleMirror.snapshotBefore() : null;
      if (ed.currentTool === 'globalBucket') {
        fillAllSameColor(ed.ctx, ed.width, ed.height, px, py, ed.currentColor, ed.selectionMask);
      } else {
        floodFill(ed.ctx, ed.width, ed.height, px, py, ed.currentColor, ed.selectionMask);
      }
      if (ed.repeatMgr && before) ed.repeatMgr.applyDiff(before);
      if (ed.vehicleMirror && beforeMirror) ed.vehicleMirror.applyDiff(beforeMirror);
      ed.isDrawing = false;
      ed._renderDisplay?.();
    } else if (ed.currentTool === 'rectSelect') {
      ed._pendingSelectionMode = hasModifier ? effectiveMode : ed.selectionMode;
      ed.selStart = [px, py];
      this._syncOverlay([px, py]);
    } else if (ed.currentTool === 'polySelect') {
      if (ed.polyPoints.length === 0 || hasModifier) {
        ed._pendingSelectionMode = hasModifier ? effectiveMode : (ed._pendingSelectionMode || ed.selectionMode);
      }
      if (ed.polyPoints.length >= 3 && Math.hypot(spx - ed.polyPoints[0][0], spy - ed.polyPoints[0][1]) <= 1.5) {
        this.finalizePolySelect(modifiers);
      } else {
        const last = ed.polyPoints[ed.polyPoints.length - 1];
        if (!last || last[0] !== spx || last[1] !== spy) ed.polyPoints.push([spx, spy]);
        this._syncOverlay([spx, spy]);
      }
      ed.isDrawing = false;
    } else if (ed.currentTool === 'wand') {
      ed.clipMgr.applySelectionMask(magicWandMask(ed.ctx, ed.width, ed.height, spx, spy), effectiveMode);
      ed.isDrawing = false;
    } else if (ed.currentTool === 'colorSelect') {
      ed.clipMgr.applySelectionMask(colorSelectMask(ed.ctx, ed.width, ed.height, spx, spy), effectiveMode);
      ed.isDrawing = false;
    } else if (ed.currentTool === 'text') {
      ed.isDrawing = false;
      ed.textCtrl.openForNew(spx, spy);
    }
  }

  handlePointerMove(px, py) {
    const ed = this.editor;
    if (ed.onionSkinMgr && ed.onionSkinMgr.handlePointerMove(px, py)) return;
    if (ed.clipMgr.handlePointerMove(px, py)) return;
    if (ed.selMover && ed.selMover.handlePointerMove(px, py)) return;

    const [spx, spy] = ed.gridSnap ? ed.gridSnap.snapForTool(ed.currentTool, px, py) : [px, py];

    if (ed.isDrawing) {
      if (ed.currentTool === 'pencil') {
        const [lx, ly] = ed.lastDrawPos;
        drawLineContinuous(lx, ly, spx, spy, (x, y) => ed._drawPixel(x, y));
        ed.lastDrawPos = [spx, spy];
        ed._renderDisplay?.();
      } else if (ed.currentTool === 'line') {
        this._syncOverlay([spx, spy]);
      } else if (ed.currentTool === 'rectFill' || ed.currentTool === 'rectSelect') {
        this._syncOverlay([px, py]);
      }
    } else if (ed.currentTool === 'polySelect' && ed.polyPoints.length > 0) {
      this._syncOverlay([spx, spy]);
    } else {
      if (ed.gridSnap && ed.gridSnap.isPointSnapTool(ed.currentTool)) {
        this._syncOverlay([spx, spy]);
      }
      ed.updateCursor(px, py);
    }
  }

  handlePointerUp(px, py) {
    const ed = this.editor;
    if (ed.onionSkinMgr && ed.onionSkinMgr.handlePointerUp()) return;
    if (ed.clipMgr.handlePointerUp()) return;
    if (ed.selMover && ed.selMover.handlePointerUp()) return;
    if (!ed.isDrawing) return;
    ed.isDrawing = false;

    const [spx, spy] = ed.gridSnap ? ed.gridSnap.snapForTool(ed.currentTool, px, py) : [px, py];

    if (ed.currentTool === 'pencil') {
      ed.vehicleMirror?.endStroke();
    } else if (ed.currentTool === 'line' && ed.lineStart) {
      ed._pushHistory();
      ed.vehicleMirror?.beginStroke();
      drawLineContinuous(ed.lineStart[0], ed.lineStart[1], spx, spy, (x, y) => ed._drawPixel(x, y));
      ed.vehicleMirror?.endStroke();
      ed.lineStart = null;
      this._syncOverlay();
    } else if (ed.currentTool === 'rectFill' && ed.rectFillStart) {
      const b = this._resolveRectBounds(ed.rectFillStart, [px, py]);
      if (b) {
        ed._pushHistory();
        if (ed.repeatMgr) ed.repeatMgr.drawRect(b.x0, b.y0, b.x1, b.y1);
        else { for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) ed._drawPixel(x, y); }
      }
      ed.rectFillStart = null;
      this._syncOverlay();
    } else if (ed.currentTool === 'rectSelect' && ed.selStart) {
      const b = this._resolveRectBounds(ed.selStart, [px, py]);
      const newMask = new Uint8Array(ed.width * ed.height);
      if (b) {
        for (let sy = b.y0; sy <= b.y1; sy++) for (let sx = b.x0; sx <= b.x1; sx++) newMask[sy * ed.width + sx] = 1;
      }
      ed.selStart = null;
      const mode = ed._pendingSelectionMode || ed.selectionMode;
      ed._pendingSelectionMode = null;
      ed.clipMgr.applySelectionMask(newMask, mode);
    }
  }

  // 矩形範囲をスナップ設定に応じて計算（画像範囲外のみで交差なし時は null）
  _resolveRectBounds(startPos, endPos) {
    const ed = this.editor;
    if (ed.gridSnap) return ed.gridSnap.computeRectBounds(startPos, endPos);
    const rawX0 = Math.min(startPos[0], endPos[0]), rawX1 = Math.max(startPos[0], endPos[0]);
    const rawY0 = Math.min(startPos[1], endPos[1]), rawY1 = Math.max(startPos[1], endPos[1]);
    if (rawX1 < 0 || rawX0 >= ed.width || rawY1 < 0 || rawY0 >= ed.height) return null;
    return { x0: Math.max(0, rawX0), x1: Math.min(ed.width - 1, rawX1), y0: Math.max(0, rawY0), y1: Math.min(ed.height - 1, rawY1) };
  }

  finalizePolySelect(modifiers = null) {
    const ed = this.editor;
    if (ed.polyPoints.length < 3) return;
    const newMask = rasterizePolygonMask(ed.width, ed.height, ed.polyPoints);
    ed.polyPoints = [];
    const hasMod = Boolean(modifiers && (modifiers.ctrlKey || modifiers.metaKey || modifiers.shiftKey));
    const mode = hasMod ? resolveSelectionModeFromModifiers(ed.selectionMode, modifiers) : (ed._pendingSelectionMode || ed.selectionMode);
    ed._pendingSelectionMode = null;
    ed.clipMgr.applySelectionMask(newMask, mode);
  }

  // エディタ本体の表示＋ビューポート座標変換付きオーバーレイ描画を経由して再描画する
  _syncOverlay(curPos = null) {
    if (this.editor && typeof this.editor._drawOverlay === 'function') {
      this.editor._drawOverlay(curPos);
    } else {
      this.drawOverlay(curPos);
    }
  }

  drawOverlay(curPos = null) {
    const ed = this.editor;
    const oCtx = ed.oCtx;
    oCtx.clearRect(0, 0, ed.width, ed.height);

    if (ed.onionSkinMgr) ed.onionSkinMgr.drawOverlay(oCtx, ed.zoomLevel);
    ed.clipMgr.drawFloatingOverlay(oCtx, ed.zoomLevel);

    if (ed.rectHandles && ed.rectHandles.isResizing && ed.rectHandles.previewBounds) {
      const b = ed.rectHandles.previewBounds;
      drawRectSelectionOverlay(oCtx, b.minX, b.minY, b.maxX, b.maxY);
    } else if (ed.selMover && ed.selMover.isMoving) {
      ed.selMover.drawMovingOverlay(oCtx);
    } else {
      drawSelectionOverlay(oCtx, ed.width, ed.height, ed.selectionMask);
    }
    if (ed.repeatMgr) ed.repeatMgr.drawOverlay(oCtx);
    if (ed.vehicleMirror) ed.vehicleMirror.drawOverlay(oCtx);

    if (ed.currentTool === 'line' && ed.lineStart && curPos) {
      const [, , , curA] = parseHexColor(ed.currentColor);
      oCtx.fillStyle = curA === 0 ? 'rgba(255, 80, 120, 0.75)' : colorHexToCss(ed.currentColor);
      drawLineContinuous(ed.lineStart[0], ed.lineStart[1], curPos[0], curPos[1], (x, y) => oCtx.fillRect(x, y, 1, 1));
    } else if (ed.currentTool === 'rectFill' && ed.rectFillStart && curPos) {
      const b = this._resolveRectBounds(ed.rectFillStart, curPos);
      if (b) {
        const [, , , curA] = parseHexColor(ed.currentColor);
        oCtx.fillStyle = curA === 0 ? 'rgba(255, 80, 120, 0.35)' : colorHexToCss(ed.currentColor);
        oCtx.globalAlpha = curA === 0 ? 1.0 : 0.7;
        oCtx.fillRect(b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
        oCtx.globalAlpha = 1.0;
      }
    } else if (ed.currentTool === 'rectSelect' && ed.selStart && curPos) {
      const b = this._resolveRectBounds(ed.selStart, curPos);
      if (b) drawRectSelectionOverlay(oCtx, b.x0, b.y0, b.x1, b.y1);
    } else if (!ed.isDrawing && curPos && ed.gridSnap && ed.gridSnap.isPointSnapTool(ed.currentTool)) {
      oCtx.fillStyle = 'rgba(255, 235, 0, 0.85)';
      oCtx.fillRect(curPos[0], curPos[1], 1, 1);
    }

    if (ed.polyPoints.length > 0) {
      oCtx.lineWidth = 1.6 / Math.max(1, ed.zoomLevel * 0.5);
      oCtx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
      oCtx.beginPath();
      oCtx.moveTo(ed.polyPoints[0][0] + 0.5, ed.polyPoints[0][1] + 0.5);
      for (let i = 1; i < ed.polyPoints.length; i++) {
        oCtx.lineTo(ed.polyPoints[i][0] + 0.5, ed.polyPoints[i][1] + 0.5);
      }
      if (curPos) oCtx.lineTo(curPos[0] + 0.5, curPos[1] + 0.5);
      oCtx.stroke();

      if (curPos && ed.polyPoints.length >= 2) {
        oCtx.setLineDash([1, 1]);
        oCtx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        oCtx.beginPath();
        oCtx.moveTo(curPos[0] + 0.5, curPos[1] + 0.5);
        oCtx.lineTo(ed.polyPoints[0][0] + 0.5, ed.polyPoints[0][1] + 0.5);
        oCtx.stroke();
        oCtx.setLineDash([]);
      }

      ed.polyPoints.forEach(([vx, vy], idx) => {
        oCtx.fillStyle = idx === 0 ? '#FFFFFF' : '#38BDF8';
        oCtx.fillRect(vx, vy, 1, 1);
      });
    }

    drawGuidesOverlay(oCtx, ed.width, ed.height, ed.zoomLevel, {
      showGrid: ed.showGrid,
      gridStep: ed.gridStep,
      gridColor: ed.gridColor,
      showIsoTile: ed.showIsoTile,
      isoTileW: ed.isoTileW,
      isoTileH: ed.isoTileH,
      isoColor: ed.isoColor,
      snapGridEnabled: Boolean(ed.gridSnap && ed.gridSnap.enabled),
      snapGridW: ed.gridSnap ? ed.gridSnap.stepW : 16,
      snapGridH: ed.gridSnap ? ed.gridSnap.stepH : 16
    });
  }
}

// ペイントエディタ下部のツール状態・ヒント表示を更新
export function updatePaintStatus(ed) {
  ed.updateCursor();
  const modeNames = { replace: '新規', add: '＋追加', subtract: '－一部削除', intersect: '×乗算(交差)' };
  const toolLbl = document.getElementById('paint-lbl-tool');
  if (toolLbl) {
    const snapText = (ed.gridSnap && ed.gridSnap.enabled) ? ` | 🧲スナップ: ${ed.gridSnap.stepW}×${ed.gridSnap.stepH}` : '';
    const mirrorTag = (ed.vehicleMirror && ed.vehicleMirror.isActive())
      ? ` | 🚃同時編集: ${ed.vehicleMirror.mode}${ed.vehicleMirror.isSameColorMode() ? '(同色)' : ''}`
      : '';
    toolLbl.textContent = `ツール: ${ed.currentTool} | 選択モード: ${modeNames[ed.selectionMode] || ed.selectionMode}${snapText}${mirrorTag} (${ed.width}×${ed.height}px)`;
  }

  if (ed.currentTool === 'hand') {
    ed._showHint('✋ ハンドスクロールモード: 1本指または左ドラッグでキャンバスをスクロール移動できます');
  } else if (ed.currentTool === 'globalBucket') {
    ed._showHint('🪣✨ 同色全塗潰し: クリックした色と同じ色を画像全体(選択範囲がある時は範囲内)で一括塗りつぶし');
  } else if (ed.currentTool === 'bucket') {
    ed._showHint('🪣 塗潰し: クリック位置に繋がる隣接同色領域を塗りつぶし');
  } else if (ed.currentTool === 'picker') {
    ed._showHint(`🎯 スポイト: 色をクリックで取得し、自動的に「${ed.previousTool}」へ戻ります`);
  } else if (ed.currentTool === 'rectSelect' && ed.selectionMode === 'replace' && ed.selectionMask && ed.isTouchMode) {
    ed._showHint('矩形選択(新規): 四隅の制御点で範囲変更 / 範囲内ドラッグで移動 / 範囲外タップで解除');
  } else if (SELECT_TOOLS.has(ed.currentTool) && ed.selectionMode === 'replace' && ed.selectionMask) {
    ed._showHint('選択範囲: 範囲内ドラッグで移動 / 範囲外クリックで解除 (Ctrl:追加 / Shift:削除 / Ctrl+Shift:乗算)');
  } else if (ed.currentTool === 'moveSel') {
    if (ed.clipMgr && ed.clipMgr.floatingLayer) {
      ed._showHint(ed.clipMgr.floatingLayer.isText
        ? '↔️ 文字を移動中: ドラッグ/矢印キーで移動、「✏️ 文字編集」で再編集、Enterまたは「✓ 確定」で焼き込み'
        : '↔️ 貼り付け画像をドラッグまたは矢印キーで移動し、Enterまたは「✓ 確定」で確定します');
    } else {
      ed._showHint(ed.selectionMask ? '↔️ 選択範囲の移動: 範囲内ドラッグまたは矢印キーで移動' : '⚠️ 先に選択ツールで範囲を指定してください');
    }
  } else if (ed.repeatMgr && ed.repeatMgr.enabled && !ed.selectionMask) {
    ed._showHint('🔁 上方リピートON中: 先に選択範囲を指定してその中を描画すると上方へ反復されます');
  } else if (ed.repeatMgr && ed.repeatMgr.isActive()) {
    ed._showHint(`🔁 上方リピート有効: 選択範囲内の編集を上方 ${ed.repeatMgr.stepY}px おきに ${ed.repeatMgr.count} 回反復`);
  } else if (ed.currentTool === 'polySelect') {
    ed._showHint('クリックで頂点追加 / 始点クリック・ダブルクリック・Enterで確定 / Escで取消');
  } else if (ed.isDrawingTool()) {
    ed._showHint('ドラッグで描画 / 右クリック:スポイト / 右ドラッグ:スクロール');
  } else {
    ed._showHint('');
  }
}
