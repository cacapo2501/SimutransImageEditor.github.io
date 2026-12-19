/**
 * サイドバー「屋根上機器 手書き別レイヤー（1車両分・8方向）」UIおよびイベント結線モジュール
 */
import { renderRoofPantoTemplateHTML, bindRoofPantoTemplateEvents } from './ui-roof-panto-template.js';
import { convertRoofCanvasLayout, detectBaseImageRowSpec } from './roof-row-manager.js';
import { convert24BitTo32BitAlphaCanvas } from './roof-equipment-renderer.js';

function canvasHasAnyAlpha(c) {
  const w = c?.naturalWidth || c?.width || 0;
  const h = c?.naturalHeight || c?.height || 0;
  if (!w || !h) return false;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}

export function renderRoofHandLayerPanelHTML() {
  return `
    <fieldset class="sub-panel mt-05" id="fs-roof-hand-layer">
      <legend>🔌 屋根上機器 手書き別レイヤー (1車両8方向)</legend>
      <div class="row" style="justify-content:space-between; align-items:center; gap:4px;">
        <label style="font-size:11px;">
          <input type="checkbox" id="chk-roof-hand-visible" checked> プレビュー＆出力に結合表示
        </label>
        <span id="lbl-roof-hand-info" style="font-size:10px; color:#9ecbff;">未作成</span>
      </div>
      <div class="row mt-05" style="gap:4px; align-items:center; flex-wrap:wrap;">
        <span style="font-size:11px;">対象行:</span>
        <div id="roof-hand-target-rows" style="display:flex; gap:4px; flex-wrap:wrap; flex:1;"></div>
        <label style="font-size:10px;">Y:
          <input type="number" id="inp-roof-hand-offset-y" value="0" min="-16" max="16" style="width:42px; padding:1px 3px;">
        </label>
      </div>
      <div class="btn-group mt-05">
        <button type="button" id="btn-roof-hand-edit-base" class="btn-primary">✏️ 屋上ベース編集</button>
        <button type="button" id="btn-roof-hand-edit-mask" class="btn-primary">🎭 屋上マスク編集</button>
      </div>
      <div class="btn-group mt-05">
        <button type="button" id="btn-roof-hand-seed-mask" title="屋上ベースの描画ピクセルからマスク領域を自動生成します">🪄 ベースからマスク生成</button>
        <button type="button" id="btn-roof-hand-import-3d" title="3D屋上ツールで生成した結果を1車両分レイヤーへ取り込みます">📥 3D結果取込</button>
        <button type="button" id="btn-roof-hand-clear" style="color:#ff8888;" title="屋上ベースと屋上マスクをクリアします">🗑️ クリア</button>
      </div>
      <div class="btn-group mt-05">
        <button type="button" id="btn-roof-hand-load-base" title="1車両8方向の屋上ベースPNGを読込">📂 屋上B読込</button>
        <button type="button" id="btn-roof-hand-load-mask" title="1車両8方向の屋上マスクPNGを読込">📂 屋上M読込</button>
        <button type="button" id="btn-roof-hand-save-solo-base" title="屋上ベース単体(1車両8方向)を保存">💾 屋上B保存</button>
        <button type="button" id="btn-roof-hand-save-solo-mask" title="屋上マスク単体(1車両8方向)を保存">💾 屋上M保存</button>
      </div>
      <div class="btn-group mt-05">
        <button type="button" id="btn-roof-hand-save-comb-base" title="本体ベース＋屋上ベースの結合画像を別途保存します">💾 結合ベース保存</button>
        <button type="button" id="btn-roof-hand-save-comb-mask" title="本体マスク＋屋上マスクの結合画像を別途保存します">💾 結合マスク保存</button>
      </div>
      <div class="btn-group mt-05">
        <button type="button" id="btn-roof-hand-save-comb-comp" class="btn-primary" title="結合ベース＋結合マスクで合成した最終画像を別途保存します">💾 結合完成PNG保存</button>
      </div>
      ${renderRoofPantoTemplateHTML()}
    </fieldset>
  `;
}

export function bindRoofHandLayerEvents(app) {
  const mgr = app.roofHandLayer;
  if (!mgr) return;

  const syncUI = () => {
    const chk = document.getElementById('chk-roof-hand-visible');
    if (chk) chk.checked = Boolean(mgr.visible);
    const inpY = document.getElementById('inp-roof-hand-offset-y');
    if (inpY) inpY.value = String(mgr.offsetY || 0);

    const info = document.getElementById('lbl-roof-hand-info');
    if (info) {
      if (!app.baseImage) {
        info.textContent = 'ベース未読込';
      } else {
        const spec = mgr.detectOneRowSpec();
        const hasB = mgr.hasDrawnPixels('base') ? 'B済' : 'B空';
        const hasM = mgr.hasDrawnPixels('mask') ? 'M済' : 'M空';
        info.textContent = `${spec.width}×${spec.height}px (${hasB}/${hasM})`;
      }
    }

    const rowBox = document.getElementById('roof-hand-target-rows');
    if (rowBox) {
      const spec = app.baseImage ? mgr.detectOneRowSpec() : { rows: 1 };
      rowBox.innerHTML = '';
      for (let i = 0; i < spec.rows; i++) {
        const lbl = document.createElement('label');
        lbl.style.cssText = 'font-size:10px; display:inline-flex; align-items:center; gap:2px;';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = mgr.targetRows.has(i);
        cb.onchange = () => {
          if (cb.checked) mgr.targetRows.add(i);
          else mgr.targetRows.delete(i);
          app.markDirty();
          app.render();
        };
        lbl.appendChild(cb);
        lbl.appendChild(document.createTextNode(`${i + 1}`));
        rowBox.appendChild(lbl);
      }
    }
  };

  mgr.onChanged = syncUI;

  const chkVis = document.getElementById('chk-roof-hand-visible');
  if (chkVis) chkVis.onchange = (e) => {
    mgr.visible = e.target.checked;
    app.markDirty();
    app.render();
  };

  const inpY = document.getElementById('inp-roof-hand-offset-y');
  if (inpY) inpY.oninput = (e) => {
    const v = parseInt(e.target.value, 10);
    mgr.offsetY = Number.isFinite(v) ? Math.max(-16, Math.min(16, v)) : 0;
    app.markDirty();
    app.render();
  };

  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('btn-roof-hand-edit-base', () => mgr.openInPaintEditor(app.paintEditor, 'base'));
  on('btn-roof-hand-edit-mask', () => mgr.openInPaintEditor(app.paintEditor, 'mask'));
  on('btn-roof-hand-seed-mask', () => {
    if (!app.baseImage) return alert('先にベース画像を開いてください。');
    const hex = app.paintEditor?.currentColor || '#FFFFFF';
    const cnt = mgr.seedMaskFromBase(hex.slice(0, 7));
    if (cnt === 0) alert('屋上ベースにまだ描画ピクセルがありません。');
  });
  on('btn-roof-hand-import-3d', () => {
    if (!app.baseImage) return alert('先にベース画像を開いてください。');
    const c = app.roofEquipCtrl?.generatedCanvas;
    if (!c) return alert('先に「屋上機器 3D作成」で生成またはプレビューを実行してください。');
    if (!app.baseHasAlpha && canvasHasAnyAlpha(c)) {
      // 32bit透過3D結果を取込時はベース画像も #E7FFFF -> #AAAAAA00 の32bit RGBAへ変換する
      const converted = convert24BitTo32BitAlphaCanvas(app.baseImage);
      if (converted) app.applyBaseImage(converted, app.baseName, { resetMask: false, resetDat: false, isTransform: true });
    }
    const dstSpec = detectBaseImageRowSpec(app.baseImage, app.roofEquipCtrl?.length || 8, app.baseName || '');
    const srcCanvas = dstSpec.recognized ? convertRoofCanvasLayout(c, dstSpec.layoutMode, dstSpec.length) : c;
    mgr.importCanvasAsRoofLayer(srcCanvas, 'base');
  });
  on('btn-roof-hand-clear', () => {
    if (confirm('手書き屋上機器のベース画像・マスク画像を両方クリアしますか？')) {
      mgr.clearLayer('both');
      app.markDirty();
      app.render();
    }
  });
  on('btn-roof-hand-load-base', async () => {
    if (!app.baseImage) return alert('先にベース画像を開いてください。');
    const f = await app.imageIOCtrl?.pickFileFn?.('.png');
    if (f) await mgr.loadFromFile(f, 'base');
  });
  on('btn-roof-hand-load-mask', async () => {
    if (!app.baseImage) return alert('先にベース画像を開いてください。');
    const f = await app.imageIOCtrl?.pickFileFn?.('.png');
    if (f) await mgr.loadFromFile(f, 'mask');
  });
  on('btn-roof-hand-save-solo-base', () => mgr.exportRoofSoloPng('base'));
  on('btn-roof-hand-save-solo-mask', () => mgr.exportRoofSoloPng('mask'));
  on('btn-roof-hand-save-comb-base', () => mgr.exportCombinedBasePng());
  on('btn-roof-hand-save-comb-mask', () => mgr.exportCombinedMaskPng());
  on('btn-roof-hand-save-comb-comp', () => mgr.exportCombinedCompositePng());

  bindRoofPantoTemplateEvents(app);
  syncUI();
}
