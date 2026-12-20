// makeobj (.pak コンパイル) の pak サイズ選択・自動推定・UI同期・カスタム数値対応ヘルパー
import { detectVehiclePakSize } from './pak128-vehicle-layout.js';
import { syncRoofModalPakUI } from './roof-equipment-pak128.js';

export const PAK_ARG_PRESETS = [
  { value: 'pak',    label: 'pak (64px標準)', size: 64 },
  { value: 'pak32',  label: 'pak32',          size: 32 },
  { value: 'pak48',  label: 'pak48',          size: 48 },
  { value: 'pak64',  label: 'pak64',          size: 64 },
  { value: 'pak96',  label: 'pak96',          size: 96 },
  { value: 'pak128', label: 'pak128',         size: 128 },
  { value: 'pak192', label: 'pak192',         size: 192 },
  { value: 'pak256', label: 'pak256',         size: 256 }
];

const PRESET_VALUES = new Set(PAK_ARG_PRESETS.map(p => p.value));

// pakサイズ指定文字列（またはカスタム数値）を makeobj 引数形式へ正規化する
export function normalizePakArg(rawArg, customSize = null) {
  const s = String(rawArg || '').trim().toLowerCase();
  if (s === 'custom') {
    const n = parseInt(customSize, 10);
    const clamped = Number.isFinite(n) ? Math.max(16, Math.min(512, n)) : 64;
    return `pak${clamped}`;
  }
  if (!s || s === 'pak') return 'pak';
  if (s === 'pak128.japan') return 'pak128';
  if (/^\d+$/.test(s)) {
    const n = Math.max(16, Math.min(512, parseInt(s, 10) || 64));
    return `pak${n}`;
  }
  const m = s.match(/^pak(\d+)$/);
  if (m) {
    const n = Math.max(16, Math.min(512, parseInt(m[1], 10) || 64));
    return `pak${n}`;
  }
  return 'pak';
}

// プリセット共通の <option> HTML を生成する（カスタム数値指定含む）
export function buildPakArgOptionsHtml({ includeCustom = true } = {}) {
  const opts = PAK_ARG_PRESETS.map(p => `<option value="${p.value}">${p.label}</option>`);
  if (includeCustom) opts.push('<option value="custom">カスタム (数値)</option>');
  return opts.join('\n');
}

// 現在の編集中画像・タイルカッター・AI pakset設定から初期 pak サイズ引数を自動推定する
export function guessPakArgForApp(app) {
  const tc = app?.tileCutter;
  if (tc?.shouldCutOnExport?.()) {
    const sz = parseInt(tc.tileSize, 10) || 64;
    if (sz === 64) return 'pak';
    return `pak${Math.max(16, Math.min(512, sz))}`;
  }
  const w = app?.baseW || 0;
  const h = app?.baseH || 0;
  const baseName = app?.baseName || '';
  if (w > 0 && h > 0) {
    const detected = detectVehiclePakSize(w, h, 'auto', baseName);
    if (detected === 'pak128') return 'pak128';
    if (detected === 'pak64') return 'pak';
  }
  const aiPak = typeof document !== 'undefined' ? (document.getElementById('sel-dat-ai-pakset')?.value || '') : '';
  if (/^pak128/i.test(aiPak)) return 'pak128';
  if (/^pak96/i.test(aiPak)) return 'pak96';
  if (w >= 1024) return 'pak128';
  return 'pak';
}

// 指定した select / custom 入力ペアから正規化済み pakArg を取得する
export function resolvePakArgFromControls(selId, customInpId = '', app = null) {
  const sel = typeof document !== 'undefined' ? document.getElementById(selId) : null;
  const inp = (customInpId && typeof document !== 'undefined') ? document.getElementById(customInpId) : null;
  const raw = sel?.value || '';
  if (!raw) return guessPakArgForApp(app);
  return normalizePakArg(raw, inp?.value);
}

// すべての pak サイズ選択UI・カスタム入力・コンパイルボタン表示を同期する
export function applyPakArgToUi(rawArg, { customSize = null, markEdited = false, app = null } = {}) {
  const normalized = normalizePakArg(rawArg, customSize);
  const isCustom = !PRESET_VALUES.has(normalized);
  const numMatch = normalized.match(/^pak(\d+)$/);
  const numStr = numMatch ? numMatch[1] : '64';

  const syncSelectAndCustom = (selId, inpId) => {
    const sel = document.getElementById(selId);
    const inp = inpId ? document.getElementById(inpId) : null;
    if (sel) {
      sel.value = isCustom ? 'custom' : normalized;
      if (markEdited) sel.dataset.userEdited = '1';
    }
    if (inp) {
      inp.value = numStr;
      inp.style.display = isCustom ? '' : 'none';
    }
  };

  if (typeof document !== 'undefined') {
    syncSelectAndCustom('sel-mk-pak-arg', 'inp-mk-pak-custom');
    syncSelectAndCustom('sel-dat-makeobj-pak', 'inp-dat-makeobj-pak-custom');
    syncSelectAndCustom('sel-dat-img-pak', 'inp-dat-img-pak-custom');
    const footSel = document.getElementById('sel-mk-pak-arg-foot');
    if (footSel) {
      footSel.value = isCustom ? 'custom' : normalized;
      if (markEdited) footSel.dataset.userEdited = '1';
    }
    const btnMk = document.getElementById('btn-mk-compile');
    if (btnMk && !btnMk.disabled) btnMk.textContent = `⚙️ ${normalized} で1つの .pak にコンパイルして保存`;
    const btnDat = document.getElementById('btn-dat-makeobj-compile');
    if (btnDat && !btnDat.disabled) btnDat.textContent = `⚙️ ${normalized} コンパイル`;
  }
  if (app && markEdited) {
    app.makeobjPakArg = normalized;
  }
  return normalized;
}

// dat編集「4. 画像参照 ＆ 配置レイアウト」欄に埋め込む対象pakサイズ選択UIのHTML
export function renderDatImagePakSizeRowHtml() {
  const pakOpts = buildPakArgOptionsHtml({ includeCustom: true });
  return `
    <div class="dat-field mt-05">
      <label>画像・コンパイル対象 pak サイズ (GUI座標指定・コンパイル既定値に反映)</label>
      <div class="row" style="gap:4px;">
        <select id="sel-dat-img-pak" style="flex:1;" title="画像座標指定および .pak コンパイル時のデフォルト pak サイズ">${pakOpts}</select>
        <input type="number" id="inp-dat-img-pak-custom" min="16" max="512" step="1" value="64" style="width:62px; display:none;" title="pak数値 (例: 80 → pak80)">
      </div>
    </div>`;
}

// dat編集の画像指定欄pakサイズ選択イベントをバインドし、全コンパイルUI・タイルカッター既定値へ同期する
export function bindDatImagePakSizeEvents(gen) {
  const onChange = (raw) => {
    const norm = applyPakArgToUi(raw, {
      customSize: document.getElementById('inp-dat-img-pak-custom')?.value,
      markEdited: true,
      app: gen?.app
    });
    const m = norm.match(/^pak(\d+)$/);
    const sz = m ? parseInt(m[1], 10) : 64;
    if (gen?.app?.tileCutter && !gen.app.tileCutter.enabled) {
      gen.app.tileCutter.tileSize = sz;
    }
    gen?._renderSeasonMaskPanel?.();
    if (gen?.autoSync) gen.regenerateOutput?.();
    gen?.app?.markDirty?.();
  };
  document.getElementById('sel-dat-img-pak')?.addEventListener('change', (e) => onChange(e.target.value));
  document.getElementById('inp-dat-img-pak-custom')?.addEventListener('input', () => onChange('custom'));
}

// 車両生成・読込時に確定した pak 規格（pak128 / pak64）を各機能のデフォルトへ一括反映する
export function applyDefaultPakSizeToApp(app, pakSize = 'pak64', { force = false } = {}) {
  const norm = /^pak128/i.test(String(pakSize || '')) ? 'pak128' : 'pak64';
  if (norm === 'pak64' && !force) return 'pak64';
  const is128 = norm === 'pak128';
  const doc = typeof document !== 'undefined' ? document : null;

  if (doc) {
    const selVt = doc.getElementById('sel-vt-pak');
    if (selVt) selVt.value = norm;
    const selVeh = doc.getElementById('sel-vehicle-pak');
    if (selVeh) selVeh.value = norm;
    const selAiPak = doc.getElementById('sel-dat-ai-pakset');
    if (selAiPak && (force || !/^pak128/i.test(selAiPak.value || ''))) {
      selAiPak.value = is128 ? 'pak128' : 'pak64';
    }
  }
  if (app?.roofEquipCtrl) {
    app.roofEquipCtrl.pakSize = norm;
    syncRoofModalPakUI(norm, true);
  }
  if (app?.tileCutter && !app.tileCutter.enabled) {
    app.tileCutter.tileSize = is128 ? 128 : 64;
  }
  if (app?.vehicleSeriesState) {
    app.vehicleSeriesState.pakSize = norm;
    if (is128 && (!app.vehicleSeriesState.pakset || app.vehicleSeriesState.pakset === 'pak64')) {
      app.vehicleSeriesState.pakset = 'pak128';
    } else if (!is128 && force) {
      app.vehicleSeriesState.pakset = 'pak64';
    }
  }
  applyPakArgToUi(is128 ? 'pak128' : 'pak', { markEdited: true, app });
  app?.datGenerator?._renderSeasonMaskPanel?.();
  return norm;
}
