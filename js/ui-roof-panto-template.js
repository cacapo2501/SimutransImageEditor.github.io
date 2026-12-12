/**
 * サイドバー「手書き屋上機器レイヤー」内のパンタグラフテンプレートPNG載置UI
 * 上げた姿・畳んだ姿の読込（内蔵分0件時は明示）、1個／2個パンタの8方向配置を制御する。
 */
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import {
  BUILTIN_PANTO_TEMPLATES,
  PantoImageTemplateStore,
  compositePantographTemplate8Dirs
} from './roof-panto-image-loader.js';

export function renderRoofPantoTemplateHTML() {
  return `
    <details class="mt-05" id="det-roof-panto-tpl" style="border-top:1px solid #383e48; padding-top:4px;">
      <summary style="font-size:11px; font-weight:bold; color:#fde68a; cursor:pointer;">⚡ パンタグラフをテンプレートから載せる (1個/2個)</summary>
      <div class="mt-05" style="display:flex; flex-direction:column; gap:5px;">
        <div class="info-text" id="lbl-roof-panto-builtin">
          内蔵パンタテンプレート: ${BUILTIN_PANTO_TEMPLATES.length}件（テンプレート未同梱のためPNGを読込してください）
        </div>
        <div class="row" style="gap:4px;">
          <select id="sel-roof-panto-tpl" style="flex:1; font-size:11px;">
            <option value="">(未読込 — 下からPNGを選択)</option>
          </select>
        </div>
        <div class="btn-group">
          <button type="button" id="btn-roof-panto-load-up" title="上げたパンタグラフのテンプレートPNG(8方向)を読み込みます">📂 上げパターン読込</button>
          <button type="button" id="btn-roof-panto-load-down" title="畳んだパンタグラフのテンプレートPNG(8方向)を読み込みます">📂 畳みパターン読込</button>
        </div>
        <div class="row" style="gap:8px; font-size:11px; flex-wrap:wrap;">
          <span>姿:</span>
          <label><input type="radio" name="roof-panto-pattern" value="raised" checked> 上げ</label>
          <label><input type="radio" name="roof-panto-pattern" value="folded"> 畳み</label>
          <span style="margin-left:6px;">個数:</span>
          <label><input type="radio" name="roof-panto-count" value="1" checked> 1個パンタ</label>
          <label><input type="radio" name="roof-panto-count" value="2"> 2個パンタ</label>
        </div>
        <div class="row" style="gap:4px; align-items:center; font-size:10px;">
          <label style="min-width:46px;">位置1:</label>
          <input type="range" id="rng-roof-panto-pos1" min="-10" max="10" step="1" value="0" style="flex:1;">
          <span id="lbl-roof-panto-pos1" class="val-badge" style="min-width:26px;">0</span>
          <button type="button" class="btn-sm btn-rp-pos1" data-p="4">前</button>
          <button type="button" class="btn-sm btn-rp-pos1" data-p="0">中</button>
          <button type="button" class="btn-sm btn-rp-pos1" data-p="-4">後</button>
        </div>
        <div class="row" id="row-roof-panto-pos2" style="gap:4px; align-items:center; font-size:10px; display:none;">
          <label style="min-width:46px;">位置2:</label>
          <input type="range" id="rng-roof-panto-pos2" min="-10" max="10" step="1" value="-6" style="flex:1;">
          <span id="lbl-roof-panto-pos2" class="val-badge" style="min-width:26px;">-6</span>
          <button type="button" id="btn-rp-sym" class="btn-sm" title="位置1と前後対称(±4等)に揃えます">対称</button>
        </div>
        <div class="row" style="gap:6px; align-items:center; font-size:10px; flex-wrap:wrap;">
          <label>Y微調整:<input type="number" id="inp-roof-panto-oy" value="0" min="-8" max="8" style="width:38px;"></label>
          <label><input type="checkbox" id="chk-roof-panto-skip-blk" checked> 黒(#000)除外</label>
          <label><input type="checkbox" id="chk-roof-panto-mask" checked> マスク色も塗る</label>
          <input type="color" id="inp-roof-panto-mask-col" value="#808080" class="color-input-mini" title="マスク側に描画する色">
          <label><input type="checkbox" id="chk-roof-panto-clear"> 置換</label>
        </div>
        <button type="button" id="btn-roof-panto-apply" class="btn-primary w-100">⚡ 屋上レイヤーへパンタを載せる</button>
      </div>
    </details>
  `;
}

export function bindRoofPantoTemplateEvents(app) {
  const mgr = app.roofHandLayer;
  if (!mgr) return;
  if (!mgr.pantoStore) mgr.pantoStore = new PantoImageTemplateStore();
  const store = mgr.pantoStore;

  const refreshTplSelect = (selectedId = null) => {
    const sel = document.getElementById('sel-roof-panto-tpl');
    const lbl = document.getElementById('lbl-roof-panto-builtin');
    const list = store.getAll();
    if (lbl) {
      const builtinCnt = BUILTIN_PANTO_TEMPLATES.length;
      const userCnt = list.filter(t => t.sourceType === 'user').length;
      lbl.textContent = `内蔵: ${builtinCnt}件 / 読込済: ${userCnt}件`;
    }
    if (!sel) return;
    sel.innerHTML = '';
    if (list.length === 0) {
      sel.innerHTML = '<option value="">(内蔵なし — 上のボタンからPNGを読込)</option>';
      return;
    }
    list.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      const tags = [t.raisedCanvas || t.raisedUrl ? '上' : '', t.foldedCanvas || t.foldedUrl ? '畳' : ''].filter(Boolean).join('/');
      opt.textContent = `${t.label} [${tags || '未'}]`;
      if (selectedId && t.id === selectedId) opt.selected = true;
      sel.appendChild(opt);
    });
  };

  const getSelectedId = () => document.getElementById('sel-roof-panto-tpl')?.value || null;
  const loadPatternFile = async (pattern) => {
    const f = await app.imageIOCtrl?.pickFileFn?.('.png');
    if (!f) return;
    try {
      const tpl = await store.registerTemplateFile(f, pattern, getSelectedId());
      refreshTplSelect(tpl?.id);
    } catch (err) {
      alert(`パンタテンプレート読込エラー: ${err.message || err}`);
    }
  };

  document.getElementById('btn-roof-panto-load-up')?.addEventListener('click', () => loadPatternFile('raised'));
  document.getElementById('btn-roof-panto-load-down')?.addEventListener('click', () => loadPatternFile('folded'));

  document.querySelectorAll('input[name="roof-panto-count"]').forEach((r) => {
    r.onchange = (e) => {
      const row2 = document.getElementById('row-roof-panto-pos2');
      if (row2) row2.style.display = e.target.value === '2' ? 'flex' : 'none';
    };
  });

  const rng1 = document.getElementById('rng-roof-panto-pos1');
  const lbl1 = document.getElementById('lbl-roof-panto-pos1');
  const rng2 = document.getElementById('rng-roof-panto-pos2');
  const lbl2 = document.getElementById('lbl-roof-panto-pos2');
  if (rng1) rng1.oninput = () => { if (lbl1) lbl1.textContent = rng1.value; };
  if (rng2) rng2.oninput = () => { if (lbl2) lbl2.textContent = rng2.value; };
  document.querySelectorAll('.btn-rp-pos1').forEach((b) => {
    b.onclick = () => { if (rng1) { rng1.value = b.dataset.p; if (lbl1) lbl1.textContent = rng1.value; } };
  });
  document.getElementById('btn-rp-sym')?.addEventListener('click', () => {
    if (!rng1 || !rng2) return;
    const p = Math.abs(parseInt(rng1.value, 10) || 4) || 4;
    rng1.value = String(p);
    rng2.value = String(-p);
    if (lbl1) lbl1.textContent = rng1.value;
    if (lbl2) lbl2.textContent = rng2.value;
  });

  document.getElementById('btn-roof-panto-apply')?.addEventListener('click', async () => {
    if (!app.baseImage) return alert('先にベース画像を開くか、新規作成してください。');
    const tpl = store.getById(getSelectedId());
    if (!tpl) {
      return alert('現在内蔵されているパンタグラフテンプレートはありません。「上げパターン読込」または「畳みパターン読込」からPNGを読み込んでください。');
    }
    const pattern = document.querySelector('input[name="roof-panto-pattern"]:checked')?.value || 'raised';
    const count = parseInt(document.querySelector('input[name="roof-panto-count"]:checked')?.value || '1', 10);
    const pos1 = parseInt(rng1?.value || '0', 10) || 0;
    const pos2 = parseInt(rng2?.value || '-6', 10) || 0;
    const offsetY = parseInt(document.getElementById('inp-roof-panto-oy')?.value || '0', 10) || 0;
    const skipBlack = document.getElementById('chk-roof-panto-skip-blk')?.checked !== false;
    const alsoMask = Boolean(document.getElementById('chk-roof-panto-mask')?.checked);
    const maskHex = document.getElementById('inp-roof-panto-mask-col')?.value || '#808080';
    const clearDestBefore = Boolean(document.getElementById('chk-roof-panto-clear')?.checked);

    try {
      const src = await store.resolvePatternSource(tpl, pattern);
      const spec = mgr.ensureInitialized({ resizeToBase: true });
      const dstLayout = detectVehicleSheetLayout(spec.width, spec.height, app.baseName || '', 'auto');
      if (!dstLayout) throw new Error('現在のベース画像は車両8方向フォーマットとして認識できません。');

      compositePantographTemplate8Dirs({
        destCanvas: mgr.baseCanvas,
        dstLayout,
        srcCanvas: src.canvas,
        srcRowIndex: src.rowIndex,
        srcName: src.name,
        count,
        pos1,
        pos2,
        offsetY,
        skipBlack,
        maskCanvas: alsoMask ? mgr.maskCanvas : null,
        maskHex,
        clearDestBefore
      });
      mgr.onChanged?.();
      app.markDirty();
      app.render();
    } catch (err) {
      alert(err.message || String(err));
    }
  });

  refreshTplSelect();
}
