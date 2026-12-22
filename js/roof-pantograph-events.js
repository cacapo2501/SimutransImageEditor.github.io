// 屋上機器モーダル内のパンタグラフ操作イベントバインド（種類・昇降・台座・接地面高さ・色）
import { PANTOGRAPH_COLOR_PRESETS, resolvePantoGroundZ } from './roof-pantograph-templates.js';

export function bindPantoControlsEvents(ctrl) {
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
  document.getElementById('sel-re-panto-base')?.addEventListener('change', (e) => {
    updPanto(p => {
      const next = e.target.value;
      p.baseType = next;
      // 在来線・新幹線台座に切り替えた際、未指定なら屋根面 0.0px を既定値として表示する
      if ((next === 'shinkansen' || next === 'standard') && (p.groundZ === undefined || p.groundZ === null)) {
        p.groundZ = 0.0;
      }
      ctrl._syncPantoControls();
    });
  });
  const syncGroundZ = (raw) => {
    const v = parseFloat(raw);
    if (!Number.isFinite(v)) return;
    updPanto(p => {
      const cap = ctrl.pakSize === 'pak128' ? 6.0 : 4.0;
      p.groundZ = Math.max(-2.0, Math.min(cap, Math.round(v * 10) / 10));
    });
  };
  document.getElementById('inp-re-panto-gz')?.addEventListener('input', (e) => syncGroundZ(e.target.value));
  document.getElementById('inp-re-panto-gz')?.addEventListener('change', (e) => syncGroundZ(e.target.value));
  document.getElementById('btn-re-panto-gz-zero')?.addEventListener('click', () => {
    updPanto(p => {
      p.groundZ = 0.0;
      const el = document.getElementById('inp-re-panto-gz');
      if (el) el.value = '0.0';
    });
  });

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
  document.getElementById('inp-re-pc-base')?.addEventListener('input', (e) => updPanto(p => { p.colors.base = e.target.value; }));

  // 初期表示時の接地面高さを確実に同期
  const cur = ctrl._getSelectedPanto();
  const gzEl = document.getElementById('inp-re-panto-gz');
  if (cur && gzEl) gzEl.value = resolvePantoGroundZ(cur, ctrl.pakSize).toFixed(1);
}
