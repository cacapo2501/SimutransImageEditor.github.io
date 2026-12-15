// ペイントエディタのビューポート1:1解像度レンダリング（高倍率ぼやけ防止）と市松背景ヘルパー

const checkerPatternCache = new WeakMap();

// 8px角の透過確認用市松パターンを作成・キャッシュする
function getCheckerPattern(ctx) {
  if (!ctx || typeof document === 'undefined' || typeof ctx.createPattern !== 'function') return null;
  if (checkerPatternCache.has(ctx)) return checkerPatternCache.get(ctx);

  const patCanvas = document.createElement('canvas');
  patCanvas.width = 16;
  patCanvas.height = 16;
  const pCtx = patCanvas.getContext('2d');
  if (!pCtx) return null;

  pCtx.fillStyle = '#1d1d1d';
  pCtx.fillRect(0, 0, 16, 16);
  pCtx.fillStyle = '#2c2c2c';
  pCtx.fillRect(0, 0, 8, 8);
  pCtx.fillRect(8, 8, 8, 8);

  const pat = ctx.createPattern(patCanvas, 'repeat');
  if (pat) checkerPatternCache.set(ctx, pat);
  return pat;
}

// 実データ用オフスクリーンキャンバス(editor.canvas)と表示用・オーバーレイ用DOMキャンバスを初期化する
export function ensureDisplayCanvases(editor) {
  const displayCanvas = document.getElementById('paint-canvas');
  const overlayCanvas = document.getElementById('paint-overlay-canvas');
  const viewport = document.getElementById('paint-viewport');
  if (!editor.modal || !displayCanvas || !overlayCanvas || !viewport) {
    return false;
  }

  editor.displayCanvas = displayCanvas;
  editor.dCtx = displayCanvas.getContext('2d');
  editor.overlayCanvas = overlayCanvas;
  editor.oCtx = overlayCanvas.getContext('2d');
  editor.viewport = viewport;

  // 実ピクセル編集用キャンバスはオフスクリーンで保持し、既存ツール群との互換を完全に維持する
  editor.canvas = document.createElement('canvas');
  editor.ctx = editor.canvas.getContext('2d', { willReadFrequently: true });

  if (typeof ResizeObserver === 'function' && !editor._viewportResizeObserver) {
    editor._viewportResizeObserver = new ResizeObserver(() => {
      if (editor.modal?.open && editor.width > 0 && editor.height > 0) {
        renderPaintOverlayWithDisplay(editor);
      }
    });
    editor._viewportResizeObserver.observe(viewport);
  }
  return true;
}

// オフスクリーン編集キャンバスをビューポート1:1解像度の表示キャンバスへ最近傍補間で描画する
export function renderPaintDisplay(editor) {
  const vp = editor?.viewport;
  const dc = editor?.displayCanvas;
  const dCtx = editor?.dCtx;
  if (!vp || !dc || !dCtx || !editor.canvas || editor.width <= 0 || editor.height <= 0) return;

  const vw = Math.max(1, Math.round(vp.clientWidth || editor.width));
  const vh = Math.max(1, Math.round(vp.clientHeight || editor.height));
  if (dc.width !== vw) dc.width = vw;
  if (dc.height !== vh) dc.height = vh;

  dCtx.setTransform(1, 0, 0, 1, 0, 0);
  dCtx.fillStyle = '#141414';
  dCtx.fillRect(0, 0, vw, vh);

  const z = editor.zoomLevel || 1;
  const drawW = editor.width * z;
  const drawH = editor.height * z;

  // 画像範囲のみに背景市松模様を描画する（ズームしても市松模様が肥大化・ぼやけない）
  dCtx.save();
  dCtx.beginPath();
  dCtx.rect(editor.panX, editor.panY, drawW, drawH);
  dCtx.clip();
  const pat = getCheckerPattern(dCtx);
  if (pat) {
    dCtx.translate(editor.panX, editor.panY);
    dCtx.fillStyle = pat;
    dCtx.fillRect(0, 0, drawW, drawH);
  } else {
    dCtx.fillStyle = '#1f1f1f';
    dCtx.fillRect(editor.panX, editor.panY, drawW, drawH);
  }
  dCtx.restore();

  dCtx.imageSmoothingEnabled = z < 1.0;
  dCtx.drawImage(editor.canvas, editor.panX, editor.panY, drawW, drawH);
}

// 本体キャンバス表示を更新したうえで、ビューポート解像度のオーバーレイへ画像座標変換付きで描画する
export function renderPaintOverlayWithDisplay(editor, curPos = null) {
  renderPaintDisplay(editor);

  const vp = editor?.viewport;
  const oc = editor?.overlayCanvas;
  const oCtx = editor?.oCtx;
  if (!oc || !oCtx || editor.width <= 0 || editor.height <= 0) return;

  const vw = Math.max(1, Math.round(vp?.clientWidth || editor.width));
  const vh = Math.max(1, Math.round(vp?.clientHeight || editor.height));
  if (oc.width !== vw) oc.width = vw;
  if (oc.height !== vh) oc.height = vh;

  const z = editor.zoomLevel || 1;
  oCtx.setTransform(1, 0, 0, 1, 0, 0);
  oCtx.clearRect(0, 0, vw, vh);
  oCtx.save();
  oCtx.setTransform(z, 0, 0, z, editor.panX, editor.panY);
  oCtx.imageSmoothingEnabled = false;
  editor.toolHandler?.drawOverlay(curPos);
  oCtx.restore();
}
