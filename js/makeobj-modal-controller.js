// makeobj コンパイル ＆ ja.tab 出力 ＆ AI設定支援モーダル制御モジュール
import { renderMakeobjCompileModalUI } from './ui-makeobj-modal.js';
import {
  parseDatObjectsSummary,
  collectJaTabEntries,
  buildJaTabText,
  parseJaTabText,
  downloadJaTabText,
  deriveSinglePakFilename,
  deriveJaTabFilename
} from './ja-tab-helper.js';
import { downloadDatText } from './dat-serializer.js';
import { loadMakeobjMeta, openMakeobjLicenseModal, runMakeobjCompile } from './makeobj-service.js';
import { bindMakeobjModalAiEvents } from './makeobj-ai-assist.js';
import { guessPakArgForApp, resolvePakArgFromControls, applyPakArgToUi } from './makeobj-pak-size.js';

function downloadPakFile(blob, filename) {
  const clean = (filename || 'addon.pak').trim();
  const outName = clean.toLowerCase().endsWith('.pak') ? clean : `${clean}.pak`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = outName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export class MakeobjModalController {
  constructor(app) {
    this.app = app;
    this.initialized = false;
    this.isCompiling = false;
    this.isAssisting = false;
    this.extraPngMap = new Map();
  }

  bindEvents() {
    document.getElementById('btn-sidebar-makeobj')?.addEventListener('click', () => this.open());
    document.getElementById('btn-tool-open-makeobj')?.addEventListener('click', () => this.open());
  }

  _ensureInitialized() {
    if (this.initialized) return;
    renderMakeobjCompileModalUI();
    this._bindModalEvents();
    this.initialized = true;
  }

  _buildInitialDatFromApp() {
    const gen = this.app?.datGenerator;
    if (!gen) return '';
    const txtOut = document.getElementById('txt-dat-output');
    if (gen.initialized && txtOut && txtOut.value.trim()) {
      return txtOut.value;
    }
    if (gen.collectionMgr?.hasCollection?.()) {
      const combined = gen.collectionMgr.buildCombinedText();
      if (combined) return combined;
    }
    if (!gen.hasOpenedOnce) {
      gen.common.imgPrefix = gen._deriveImagePrefixFromApp();
      gen.common.name = gen._deriveAddonNameFromApp(gen.currentObjType);
    }
    return gen.buildCurrentText();
  }

  _collectKnownJaNames() {
    const map = new Map();
    const gen = this.app?.datGenerator;
    if (gen) {
      if (gen.common?.name && gen.common?.jaName) {
        map.set(gen.common.name.trim(), gen.common.jaName.trim());
      }
      if (gen.collectionMgr?.items) {
        gen.collectionMgr.items.forEach((it) => {
          const n = String(it.common?.name || '').trim();
          const jn = String(it.common?.jaName || '').trim();
          if (n && jn) map.set(n, jn);
        });
      }
    }
    const vs = this.app?.vehicleSeriesState;
    if (vs?.forms?.length) {
      vs.forms.forEach((f) => {
        const jn = String(f.jaName || f.formName || '').trim();
        if (!jn || !f.enId) return;
        const fullId = vs.seriesIdAscii ? `${vs.seriesIdAscii}_${f.enId}` : f.enId;
        if (!map.has(fullId)) map.set(fullId, jn);
        if (!map.has(`${fullId}_F`)) map.set(`${fullId}_F`, `${jn} (前向き/先頭)`);
        if (!map.has(`${fullId}_R`)) map.set(`${fullId}_R`, `${jn} (後向き/後尾)`);
      });
    }
    const curTabEl = document.getElementById('txt-mk-jatab');
    if (curTabEl && curTabEl.value.trim()) {
      parseJaTabText(curTabEl.value).forEach((v, k) => {
        if (!map.has(k) || v !== k) map.set(k, v);
      });
    }
    return map;
  }

  _guessInitialPakArg() {
    return guessPakArgForApp(this.app);
  }

  // 画像サイズ等から推定したデフォルトpakサイズを未編集のUIへ反映する
  syncDefaultPakArg() {
    const selDat = document.getElementById('sel-dat-makeobj-pak');
    const selImg = document.getElementById('sel-dat-img-pak');
    if (selDat?.dataset.userEdited === '1' || selImg?.dataset.userEdited === '1') return;
    applyPakArgToUi(this.app?.makeobjPakArg || this._guessInitialPakArg(), { markEdited: false, app: this.app });
  }

  async open({ forceSyncFromDat = true } = {}) {
    this._ensureInitialized();
    const meta = await loadMakeobjMeta();
    const badge = document.getElementById('lbl-mk-version-badge');
    if (badge) {
      badge.textContent = meta.available && meta.version
        ? `makeobj ${meta.version} (Standard)`
        : 'makeobj: 未ビルド (Standard)';
    }

    if (forceSyncFromDat) {
      this.syncFromDatEditor({ keepUserNames: false });
    } else {
      const inpHint = document.getElementById('inp-mk-ai-hint');
      if (inpHint) inpHint.value = this.app?.makeobjAiHint || '';
      this._refreshObjectSummary();
      this._updateJaTabSummary();
    }

    const modal = document.getElementById('modal-makeobj-compile');
    if (!modal) return;
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');
  }

  syncFromDatEditor({ keepUserNames = true } = {}) {
    const datEl = document.getElementById('txt-mk-dat');
    const inpDat = document.getElementById('inp-mk-dat-name');
    const inpPak = document.getElementById('inp-mk-pak-name');
    const inpTab = document.getElementById('inp-mk-jatab-name');
    const selPak = document.getElementById('sel-mk-pak-arg');

    const datText = this._buildInitialDatFromApp();
    if (datEl) datEl.value = datText;

    const objects = parseDatObjectsSummary(datText);
    const srcDatFilename = document.getElementById('inp-dat-filename')?.value?.trim() || '';

    if (inpDat && (!keepUserNames || !inpDat.dataset.userEdited)) {
      const derivedDat = srcDatFilename || `${this.app?.datGenerator?.common?.name || 'addon'}.dat`;
      inpDat.value = derivedDat.toLowerCase().endsWith('.dat') ? derivedDat : `${derivedDat}.dat`;
    }
    if (inpPak && (!keepUserNames || !inpPak.dataset.userEdited)) {
      inpPak.value = deriveSinglePakFilename(inpDat?.value, this.app?.baseName, objects);
    }
    if (inpTab && (!keepUserNames || !inpTab.dataset.userEdited)) {
      inpTab.value = deriveJaTabFilename(this.app?.baseName, this.app?.datGenerator?.common?.name);
    }
    if (selPak && !selPak.dataset.userEdited) {
      const datSelEl = document.getElementById('sel-dat-makeobj-pak');
      const nextPak = datSelEl?.dataset.userEdited === '1'
        ? resolvePakArgFromControls('sel-dat-makeobj-pak', 'inp-dat-makeobj-pak-custom', this.app)
        : (this.app?.makeobjPakArg || this._guessInitialPakArg());
      applyPakArgToUi(nextPak, { markEdited: false, app: this.app });
    }
    const inpHint = document.getElementById('inp-mk-ai-hint');
    const vsName = this.app?.vehicleSeriesState?.seriesName;
    const projHint = this.app?.makeobjAiHint || '';
    if (inpHint) {
      if (vsName && (!projHint || inpHint.dataset.autoSeriesSynced === '1')) {
        inpHint.value = vsName;
        inpHint.dataset.autoSeriesSynced = '1';
        if (this.app) this.app.makeobjAiHint = vsName;
      } else {
        inpHint.value = projHint;
        delete inpHint.dataset.autoSeriesSynced;
      }
    }

    this.rebuildJaTabFromDat();
    this._refreshObjectSummary();
    this._updateJaTabSummary();
  }

  _refreshObjectSummary() {
    const datText = document.getElementById('txt-mk-dat')?.value || '';
    const objects = parseDatObjectsSummary(datText);
    const summaryEl = document.getElementById('lbl-mk-obj-summary');
    if (!summaryEl) return;

    if (objects.length === 0) {
      summaryEl.textContent = '検出オブジェクト: 0件（obj= / name= 行を確認してください）';
      return;
    }
    const counts = new Map();
    objects.forEach(o => counts.set(o.objType, (counts.get(o.objType) || 0) + 1));
    const breakdown = Array.from(counts.entries()).map(([k, v]) => `${k}×${v}`).join(', ');
    summaryEl.textContent = objects.length > 1
      ? `検出オブジェクト: 計${objects.length}件 (${breakdown}) → 1つの .pak にまとめて出力`
      : `検出オブジェクト: 1件 (${breakdown})`;
  }

  // .dat 内の name= 数と ja.tab の翻訳定義数を照合して表示を更新する
  _updateJaTabSummary() {
    const el = document.getElementById('lbl-mk-jatab-count');
    if (!el) return;
    const datText = document.getElementById('txt-mk-dat')?.value || '';
    const tabText = document.getElementById('txt-mk-jatab')?.value || '';
    const datNames = new Set(parseDatObjectsSummary(datText).map(o => String(o.name || '').trim()).filter(Boolean));
    const tabMap = parseJaTabText(tabText);
    if (datNames.size === 0) {
      el.textContent = `翻訳: ${tabMap.size}件`;
      return;
    }
    let missing = 0;
    datNames.forEach((n) => { if (!tabMap.has(n)) missing++; });
    el.textContent = missing > 0
      ? `翻訳: ${tabMap.size}件 / dat: ${datNames.size}件 (未登録 ${missing}件)`
      : `翻訳: ${tabMap.size}件 / dat: ${datNames.size}件 (一致)`;
  }

  rebuildJaTabFromDat() {
    const datText = document.getElementById('txt-mk-dat')?.value || '';
    const known = this._collectKnownJaNames();
    const entries = collectJaTabEntries(datText, known);
    const tabEl = document.getElementById('txt-mk-jatab');
    if (tabEl) tabEl.value = buildJaTabText(entries);
    this._updateJaTabSummary();
  }

  _updateExtraPngLabel() {
    const lbl = document.getElementById('lbl-mk-extra-png');
    const btnClr = document.getElementById('btn-mk-clear-png');
    const count = this.extraPngMap.size;
    if (lbl) {
      lbl.textContent = count > 0
        ? `追加PNG: ${Array.from(this.extraPngMap.keys()).join(', ')}`
        : '追加PNG: なし（編集中画像は自動添付）';
    }
    if (btnClr) btnClr.style.display = count > 0 ? '' : 'none';
  }

  async compileToSinglePak() {
    if (this.isCompiling) return;
    const datText = document.getElementById('txt-mk-dat')?.value || '';
    if (!datText.trim()) return alert('コンパイルする .dat テキストが空です。');

    const pakArg = resolvePakArgFromControls('sel-mk-pak-arg', 'inp-mk-pak-custom', this.app);
    const datFilename = (document.getElementById('inp-mk-dat-name')?.value || 'addon.dat').trim() || 'addon.dat';
    const pakRaw = (document.getElementById('inp-mk-pak-name')?.value || 'addon.pak').trim() || 'addon.pak';
    const pakFilename = pakRaw.toLowerCase().endsWith('.pak') ? pakRaw : `${pakRaw}.pak`;

    const btn = document.getElementById('btn-mk-compile');
    const statusEl = document.getElementById('lbl-mk-compile-status');
    const logEl = document.getElementById('pre-mk-log');
    this.isCompiling = true;
    if (btn) { btn.disabled = true; btn.textContent = '⏳ コンパイル中...'; }
    if (statusEl) statusEl.textContent = '画像を収集して makeobj を実行しています...';
    if (logEl) { logEl.style.display = ''; logEl.style.color = '#b7e8b7'; logEl.textContent = '準備中...'; }

    try {
      const bridge = this.app?.datGenerator?.makeobjBridge;
      const pakMatch = String(pakArg || '').match(/pak(\d+)/i);
      const pakSize = pakMatch ? Math.max(32, parseInt(pakMatch[1], 10) || 64) : 64;
      const autoFiles = bridge ? await bridge._collectReferencedPngFiles(datText, { pakSize }) : [];
      const merged = new Map(autoFiles.map(f => [f.name, f.data]));
      this.extraPngMap.forEach((bytes, name) => merged.set(name, bytes));
      const files = Array.from(merged.entries()).map(([name, data]) => ({ name, data }));

      const res = await runMakeobjCompile({ pakArg, pakFilename, datFilename, datText, files });
      const fileList = `pakサイズ: ${pakArg} / 渡したファイル: ${datFilename}, ${files.map(f => f.name).join(', ') || '(PNGなし)'}`;
      const logOut = [fileList, res.log || `(exit code: ${res.exitCode})`].filter(Boolean).join('\n');

      if (res.ok && res.pakBlob) {
        if (statusEl) statusEl.textContent = `✓ 成功: ${res.pakFilename} (${res.pakBlob.size} bytes) を1つのpakとして生成`;
        if (logEl) { logEl.style.color = '#b7e8b7'; logEl.textContent = logOut; }
        downloadPakFile(res.pakBlob, res.pakFilename);
      } else {
        if (statusEl) statusEl.textContent = `✕ コンパイル失敗 (exit=${res.exitCode})`;
        if (logEl) { logEl.style.color = '#ff9999'; logEl.textContent = logOut; }
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = `✕ エラー: ${err.message || err}`;
      if (logEl) { logEl.style.color = '#ff9999'; logEl.textContent = err.message || String(err); }
    } finally {
      this.isCompiling = false;
      if (btn) { btn.disabled = false; btn.textContent = `⚙️ ${pakArg} で1つの .pak にコンパイルして保存`; }
    }
  }

  _bindModalEvents() {
    const modal = document.getElementById('modal-makeobj-compile');
    const close = () => modal?.close();
    document.getElementById('btn-mk-close-top')?.addEventListener('click', close);
    document.getElementById('btn-mk-close')?.addEventListener('click', close);
    document.getElementById('btn-mk-license-top')?.addEventListener('click', () => openMakeobjLicenseModal());
    document.getElementById('btn-mk-license-foot')?.addEventListener('click', () => openMakeobjLicenseModal());

    const syncMkPak = (raw) => applyPakArgToUi(raw, { customSize: document.getElementById('inp-mk-pak-custom')?.value, markEdited: true, app: this.app });
    document.getElementById('sel-mk-pak-arg')?.addEventListener('change', (e) => syncMkPak(e.target.value));
    document.getElementById('sel-mk-pak-arg-foot')?.addEventListener('change', (e) => syncMkPak(e.target.value));
    document.getElementById('inp-mk-pak-custom')?.addEventListener('input', () => syncMkPak('custom'));
    document.getElementById('inp-mk-pak-name')?.addEventListener('input', (e) => { e.target.dataset.userEdited = '1'; });
    document.getElementById('inp-mk-dat-name')?.addEventListener('input', (e) => { e.target.dataset.userEdited = '1'; });
    document.getElementById('inp-mk-jatab-name')?.addEventListener('input', (e) => { e.target.dataset.userEdited = '1'; });
    document.getElementById('txt-mk-dat')?.addEventListener('input', () => {
      this._refreshObjectSummary();
      this._updateJaTabSummary();
    });
    document.getElementById('txt-mk-jatab')?.addEventListener('input', () => this._updateJaTabSummary());

    const flashCopyLabel = (btnId, origLabel) => {
      const btn = document.getElementById(btnId);
      if (!btn) return;
      btn.textContent = '✓ コピー済';
      setTimeout(() => { btn.textContent = origLabel; }, 1200);
    };

    document.getElementById('btn-mk-sync-dat')?.addEventListener('click', () => this.syncFromDatEditor({ keepUserNames: false }));
    document.getElementById('btn-mk-open-dat-editor')?.addEventListener('click', () => {
      close();
      this.app?.datGenerator?.open?.();
    });
    document.getElementById('btn-mk-load-dat')?.addEventListener('click', async () => {
      const f = await this.app?.datGenerator?.pickFileFn?.('.dat,.txt');
      if (!f) return;
      const text = await f.text();
      const datEl = document.getElementById('txt-mk-dat');
      if (datEl) datEl.value = text;
      const inpDat = document.getElementById('inp-mk-dat-name');
      if (inpDat) { inpDat.value = f.name; inpDat.dataset.userEdited = '1'; }
      const inpPak = document.getElementById('inp-mk-pak-name');
      if (inpPak && !inpPak.dataset.userEdited) {
        inpPak.value = deriveSinglePakFilename(f.name, '', parseDatObjectsSummary(text));
      }
      this.rebuildJaTabFromDat();
      this._refreshObjectSummary();
    });
    document.getElementById('btn-mk-copy-dat')?.addEventListener('click', async () => {
      const txt = document.getElementById('txt-mk-dat')?.value || '';
      if (!txt.trim()) return;
      await navigator.clipboard.writeText(txt);
      flashCopyLabel('btn-mk-copy-dat', '📋 コピー');
    });
    document.getElementById('btn-mk-save-dat')?.addEventListener('click', () => {
      const txt = document.getElementById('txt-mk-dat')?.value || '';
      if (!txt.trim()) return alert('保存する .dat が空です。');
      downloadDatText(txt, document.getElementById('inp-mk-dat-name')?.value || 'addon.dat');
    });

    document.getElementById('btn-mk-add-png')?.addEventListener('click', async () => {
      const f = await this.app?.datGenerator?.pickFileFn?.('.png');
      if (!f) return;
      this.extraPngMap.set(f.name, new Uint8Array(await f.arrayBuffer()));
      this._updateExtraPngLabel();
    });
    document.getElementById('btn-mk-clear-png')?.addEventListener('click', () => {
      this.extraPngMap.clear();
      this._updateExtraPngLabel();
    });

    document.getElementById('btn-mk-rebuild-jatab')?.addEventListener('click', () => this.rebuildJaTabFromDat());
    document.getElementById('btn-mk-load-jatab')?.addEventListener('click', async () => {
      const f = await this.app?.datGenerator?.pickFileFn?.('.tab,.txt');
      if (!f) return;
      const tabEl = document.getElementById('txt-mk-jatab');
      if (tabEl) tabEl.value = await f.text();
      const inpTab = document.getElementById('inp-mk-jatab-name');
      if (inpTab) { inpTab.value = f.name; inpTab.dataset.userEdited = '1'; }
      this._updateJaTabSummary();
    });
    document.getElementById('btn-mk-copy-jatab')?.addEventListener('click', async () => {
      const txt = document.getElementById('txt-mk-jatab')?.value || '';
      if (!txt.trim()) return;
      await navigator.clipboard.writeText(txt);
      flashCopyLabel('btn-mk-copy-jatab', '📋 コピー');
    });
    document.getElementById('btn-mk-save-jatab')?.addEventListener('click', () => {
      const txt = document.getElementById('txt-mk-jatab')?.value || '';
      if (!txt.trim()) return alert('保存する ja.tab が空です。');
      const fallback = deriveJaTabFilename(this.app?.baseName, this.app?.datGenerator?.common?.name);
      const tabName = document.getElementById('inp-mk-jatab-name')?.value?.trim() || fallback;
      downloadJaTabText(txt, tabName);
    });

    bindMakeobjModalAiEvents(this);
    document.getElementById('btn-mk-compile')?.addEventListener('click', () => this.compileToSinglePak());
  }
}
