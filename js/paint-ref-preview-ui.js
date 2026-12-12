/**
 * ペイントエディタ内の「海側・山側 1両ずつ参考画像プレビュー＆スクロール連動」UI制御
 */
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { loadGeminiConfig } from './dat-ai-service.js';
import { fileOrBlobToRefDataUrl } from './vehicle-ref-preview-state.js';
import {
  searchTrainPhotosWikimedia,
  fetchCorsImageAsDataUrl,
  generateAiSideReferencePair
} from './vehicle-ref-preview-ai.js';

export class PaintRefPreviewController {
  constructor(editor) {
    this.editor = editor;
    this._ignoreScrollUntil = 0;
    this._bound = false;
    this._activeWikiTarget = null; // { rowIndex, side }
  }

  get mgr() {
    return this.editor?.app?.vehicleRefPreview || null;
  }

  _bindPaneOnce() {
    if (this._bound) return;
    const pane = document.getElementById('paint-ref-pane');
    if (!pane) return;
    this._bound = true;

    pane.innerHTML = `
      <div class="paint-ref-header">
        <div class="paint-ref-header-top">
          <span class="paint-ref-header-title">🚆 海側・山側 参考画像 (1両ずつ)</span>
          <button type="button" id="btn-ref-close-pane" class="btn-sm" style="margin-left:auto;" title="参考画像パネルを隠す">✕</button>
        </div>
        <div class="row" style="gap:6px; align-items:center; flex-wrap:wrap;">
          <label style="font-size:11px; cursor:pointer;" title="ペイントキャンバスの上下スクロールと参考車両カードを連動させます">
            <input type="checkbox" id="chk-paint-ref-sync-scroll" checked> 🔗 スクロール連動
          </label>
          <button type="button" id="btn-ref-ai-all" class="btn-sm btn-primary" style="margin-left:auto;" title="Gemini APIで全両の海側・山側参考図を一括生成します">✨ 全両AI図生成</button>
        </div>
        <div id="paint-ref-wiki-picker" class="paint-ref-wiki-box" style="display:none;"></div>
      </div>
      <div id="paint-ref-list" class="paint-ref-list"></div>
    `;

    document.getElementById('btn-ref-close-pane')?.addEventListener('click', () => this.toggleVisible(false));
    document.getElementById('btn-paint-toggle-ref-preview')?.addEventListener('click', () => this.toggleVisible());

    const chkSync = document.getElementById('chk-paint-ref-sync-scroll');
    if (chkSync) {
      chkSync.onchange = (e) => {
        if (!this.mgr) return;
        this.mgr.syncScroll = e.target.checked;
        this.editor?.app?.markDirty?.();
        if (this.mgr.syncScroll) this.syncFromCanvasTransform();
      };
    }
    document.getElementById('btn-ref-ai-all')?.addEventListener('click', () => this._generateAllWithAi());
    document.getElementById('paint-ref-list')?.addEventListener('scroll', () => this._onRefListScroll());
  }

  onEditorOpen() {
    this._bindPaneOnce();
    const mgr = this.mgr;
    if (!mgr) return;
    mgr.onChanged = () => this.render();
    mgr.syncRowsFromApp();

    const canUse = this.editor.targetType === 'base' || this.editor.targetType === 'mask';
    const btnTop = document.getElementById('btn-paint-toggle-ref-preview');
    if (btnTop) btnTop.style.display = canUse ? '' : 'none';

    const show = canUse && mgr.shouldShowOnPaintOpen(this.editor.targetType);
    mgr.visible = show;
    this._applyPaneVisibility(show);
    this.render();
    requestAnimationFrame(() => this.syncFromCanvasTransform());
  }

  toggleVisible(forceVal = null) {
    const mgr = this.mgr;
    if (!mgr) return;
    const next = forceVal === null ? !mgr.visible : Boolean(forceVal);
    mgr.setVisible(next, { byUser: true });
    this._applyPaneVisibility(next);
    if (next) {
      this.render();
      requestAnimationFrame(() => this.syncFromCanvasTransform());
    }
  }

  _applyPaneVisibility(visible) {
    const pane = document.getElementById('paint-ref-pane');
    const btnTop = document.getElementById('btn-paint-toggle-ref-preview');
    const canUse = this.editor.targetType === 'base' || this.editor.targetType === 'mask';
    const show = Boolean(visible && canUse);
    if (pane) pane.classList.toggle('collapsed', !show);
    if (btnTop) btnTop.classList.toggle('active', show);
  }

  _getRowMetrics() {
    const ed = this.editor;
    const mgr = this.mgr;
    const layout = detectVehicleSheetLayout(
      ed.width, ed.height, ed.app?.baseName || '', ed.vehicleMirror?.overrideLen || 'auto'
    );
    if (layout) return { rows: layout.rows, rowStep: layout.rowStep, rowHeight: layout.rowHeight };
    const rows = Math.max(1, mgr?.items?.length || 1);
    const step = Math.max(1, ed.height / rows);
    return { rows, rowStep: step, rowHeight: step };
  }

  /** キャンバス(panY/zoomLevel)移動時に参考画像リストのスクロールと強調を連動させる */
  syncFromCanvasTransform() {
    const ed = this.editor;
    const mgr = this.mgr;
    const pane = document.getElementById('paint-ref-pane');
    const list = document.getElementById('paint-ref-list');
    const vp = ed?.viewport;
    if (!mgr || !pane || !list || !vp || pane.classList.contains('collapsed')) return;

    const { rows, rowStep, rowHeight } = this._getRowMetrics();
    const centerCanvasY = (vp.clientHeight * 0.5 - ed.panY) / Math.max(0.05, ed.zoomLevel);
    const rowFloat = Math.max(0, Math.min(rows - 0.0001, centerCanvasY / Math.max(1, rowStep)));
    const activeRow = Math.floor(rowFloat);
    const frac = Math.max(0, Math.min(1, (centerCanvasY - activeRow * rowStep) / Math.max(1, rowHeight)));

    const cards = Array.from(list.querySelectorAll('.paint-ref-card'));
    cards.forEach((c) => {
      c.classList.toggle('is-active-row', Number(c.dataset.refRow) === activeRow);
    });

    if (!mgr.syncScroll) return;
    const targetCard = cards.find(c => Number(c.dataset.refRow) === activeRow);
    if (!targetCard) return;

    const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight);
    if (maxScroll <= 0) return;
    const desired = targetCard.offsetTop + targetCard.offsetHeight * frac - list.clientHeight * 0.5;
    const clamped = Math.max(0, Math.min(maxScroll, Math.round(desired)));
    if (Math.abs(list.scrollTop - clamped) >= 1) {
      this._ignoreScrollUntil = performance.now() + 90;
      list.scrollTop = clamped;
    }
  }

  /** 参考画像リストの手動スクロール時にキャンバス上下位置(panY)を連動させる */
  _onRefListScroll() {
    if (performance.now() < this._ignoreScrollUntil) return;
    const ed = this.editor;
    const mgr = this.mgr;
    const list = document.getElementById('paint-ref-list');
    const vp = ed?.viewport;
    if (!mgr || !mgr.syncScroll || !list || !vp) return;

    const cards = Array.from(list.querySelectorAll('.paint-ref-card'));
    if (cards.length === 0) return;
    const centerY = list.scrollTop + list.clientHeight * 0.5;
    let hitCard = cards[0];
    for (const c of cards) {
      if (centerY >= c.offsetTop) hitCard = c;
    }
    const rowIdx = Number(hitCard.dataset.refRow) || 0;
    const frac = Math.max(0, Math.min(1, (centerY - hitCard.offsetTop) / Math.max(1, hitCard.offsetHeight)));
    cards.forEach(c => c.classList.toggle('is-active-row', c === hitCard));

    const { rowStep, rowHeight } = this._getRowMetrics();
    const targetCanvasY = rowIdx * rowStep + frac * rowHeight;
    ed.panY = Math.round(vp.clientHeight * 0.5 - targetCanvasY * ed.zoomLevel);
    ed._updateTransform({ skipRefSync: true });
  }

  jumpToRow(rowIdx) {
    const ed = this.editor;
    const vp = ed?.viewport;
    if (!vp) return;
    const { rowStep, rowHeight } = this._getRowMetrics();
    const targetY = rowIdx * rowStep + rowHeight * 0.5;
    ed.panY = Math.round(vp.clientHeight * 0.5 - targetY * ed.zoomLevel);
    ed._updateTransform();
  }

  render() {
    const mgr = this.mgr;
    const list = document.getElementById('paint-ref-list');
    const chkSync = document.getElementById('chk-paint-ref-sync-scroll');
    if (!mgr || !list) return;
    if (chkSync) chkSync.checked = Boolean(mgr.syncScroll);
    this._applyPaneVisibility(mgr.visible);

    list.innerHTML = '';
    if (!mgr.items.length) {
      list.innerHTML = '<div class="paint-ref-empty">表示対象の車両行がありません。</div>';
      return;
    }

    mgr.items.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'paint-ref-card';
      card.dataset.refRow = String(item.rowIndex);

      const head = document.createElement('div');
      head.className = 'paint-ref-card-head';
      head.innerHTML = `
        <span class="paint-ref-card-title">${item.rowIndex + 1}両目 (${item.rowIndex}行目): ${this._esc(item.formName)}</span>
        <button type="button" class="btn-sm btn-card-ai" title="この車両の海側/山側参考図をAI生成">✨ AI</button>
      `;
      head.onclick = (e) => {
        if (e.target.closest('.btn-card-ai')) return;
        this.jumpToRow(item.rowIndex);
      };
      head.querySelector('.btn-card-ai').onclick = () => this._generateOneWithAi(item.rowIndex);
      card.appendChild(head);

      const sidesWrap = document.createElement('div');
      sidesWrap.className = 'paint-ref-sides';
      sidesWrap.appendChild(this._buildSideSlot(item, 'sea'));
      sidesWrap.appendChild(this._buildSideSlot(item, 'mountain'));
      card.appendChild(sidesWrap);
      list.appendChild(card);
    });
    this.syncFromCanvasTransform();
  }

  _buildSideSlot(item, side) {
    const isSea = side === 'sea';
    const dataUrl = isSea ? item.seaDataUrl : item.mountainDataUrl;
    const note = isSea ? item.seaNote : item.mountainNote;
    const slot = document.createElement('div');
    slot.className = 'paint-ref-slot';

    slot.innerHTML = `
      <div class="paint-ref-slot-bar">
        <span class="${isSea ? 'paint-ref-badge-sea' : 'paint-ref-badge-mtn'}">${isSea ? '🌊 海側' : '⛰️ 山側'}</span>
        <div style="display:flex; gap:3px;">
          <button type="button" class="btn-sm act-pick" title="画像ファイルを選択">📂</button>
          <button type="button" class="btn-sm act-paste" title="クリップボードから画像を貼り付け">📋</button>
          <button type="button" class="btn-sm act-wiki" title="Wikimedia Commonsで実車写真を検索">🔍</button>
          <button type="button" class="btn-sm act-clear" title="クリア">✕</button>
        </div>
      </div>
      <div class="paint-ref-img-box" title="${dataUrl ? 'クリックで拡大表示 / ファイルドロップで差替' : 'クリックでファイル選択 / 画像をドラッグ&ドロップ'}">
        ${dataUrl
          ? `<img src="${dataUrl}" alt="${isSea ? '海側' : '山側'}">`
          : '<div class="paint-ref-empty">クリックして画像選択 / ドロップ / 📋貼付 / 🔍写真検索</div>'}
      </div>
      ${note ? `<div class="paint-ref-note">${this._esc(note)}</div>` : ''}
    `;

    const pickFile = async () => {
      const f = await this.editor.app?.imageIOCtrl?.pickFileFn?.('image/*');
      if (!f) return;
      const dUrl = await fileOrBlobToRefDataUrl(f);
      this.mgr.setSideImage(item.rowIndex, side, dUrl);
    };

    slot.querySelector('.act-pick').onclick = pickFile;
    slot.querySelector('.act-paste').onclick = () => this._pasteFromClipboard(item.rowIndex, side);
    slot.querySelector('.act-wiki').onclick = () => this._openWikiSearch(item, side);
    slot.querySelector('.act-clear').onclick = () => this.mgr.clearSideImage(item.rowIndex, side);
    slot.querySelector('.paint-ref-img-box').onclick = () => {
      if (dataUrl) this._openLightbox(dataUrl, `${item.formName} (${isSea ? '海側' : '山側'})`);
      else pickFile();
    };

    slot.ondragover = (e) => { e.preventDefault(); slot.classList.add('drag-over'); };
    slot.ondragleave = () => slot.classList.remove('drag-over');
    slot.ondrop = async (e) => {
      e.preventDefault();
      slot.classList.remove('drag-over');
      const file = e.dataTransfer?.files?.[0];
      if (!file || !file.type.startsWith('image/')) return;
      const dUrl = await fileOrBlobToRefDataUrl(file);
      this.mgr.setSideImage(item.rowIndex, side, dUrl);
    };
    return slot;
  }

  async _pasteFromClipboard(rowIndex, side) {
    try {
      const items = await navigator.clipboard.read();
      for (const ci of items) {
        const imgType = ci.types.find(t => t.startsWith('image/'));
        if (imgType) {
          const blob = await ci.getType(imgType);
          const dUrl = await fileOrBlobToRefDataUrl(blob);
          this.mgr.setSideImage(rowIndex, side, dUrl);
          return;
        }
      }
      alert('クリップボードに画像が見つかりませんでした。画像をコピーしてから実行してください。');
    } catch (err) {
      alert('クリップボード読込が許可されていないか画像がありません。ファイルドロップまたは📂をご利用ください。');
    }
  }

  async _openWikiSearch(item, side) {
    const picker = document.getElementById('paint-ref-wiki-picker');
    if (!picker) return;
    this._activeWikiTarget = { rowIndex: item.rowIndex, side };
    const series = this.editor.app?.vehicleSeriesState?.seriesName || '';
    const defaultQuery = `${series} ${item.formName}`.trim();

    picker.style.display = 'flex';
    picker.innerHTML = `
      <div class="row" style="gap:4px;">
        <input type="text" id="inp-ref-wiki-q" value="${this._esc(defaultQuery)}" style="flex:1; font-size:11px; padding:2px 5px;">
        <button type="button" id="btn-ref-wiki-go" class="btn-sm btn-primary">検索</button>
        <button type="button" id="btn-ref-wiki-x" class="btn-sm">✕</button>
      </div>
      <div id="paint-ref-wiki-results" class="paint-ref-wiki-grid">
        <div class="info-text">検索中...</div>
      </div>
    `;
    document.getElementById('btn-ref-wiki-x').onclick = () => { picker.style.display = 'none'; };
    const runSearch = async () => {
      const q = document.getElementById('inp-ref-wiki-q')?.value || defaultQuery;
      const resBox = document.getElementById('paint-ref-wiki-results');
      if (resBox) resBox.innerHTML = '<div class="info-text">🔍 Wikimedia Commons 検索中...</div>';
      try {
        const hits = await searchTrainPhotosWikimedia(q, 10);
        if (!resBox) return;
        resBox.innerHTML = hits.length ? '' : '<div class="info-text">候補が見つかりませんでした。形式名や英数字で再検索してください。</div>';
        hits.forEach((h) => {
          const el = document.createElement('div');
          el.className = 'paint-ref-wiki-item';
          el.innerHTML = `<img src="${h.thumbUrl}" alt=""><span style="font-size:9px; color:#ccc; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${this._esc(h.title)}</span>`;
          el.onclick = async () => {
            try {
              const dUrl = await fetchCorsImageAsDataUrl(h.thumbUrl);
              this.mgr.setSideImage(this._activeWikiTarget.rowIndex, this._activeWikiTarget.side, dUrl);
              picker.style.display = 'none';
            } catch (err) {
              alert(err.message || String(err));
            }
          };
          resBox.appendChild(el);
        });
      } catch (err) {
        if (resBox) resBox.innerHTML = `<div class="info-text" style="color:#ff8888;">${this._esc(err.message)}</div>`;
      }
    };
    document.getElementById('btn-ref-wiki-go').onclick = runSearch;
    await runSearch();
  }

  async _generateOneWithAi(rowIndex) {
    const cfg = loadGeminiConfig();
    if (!cfg.apiKey) return alert('Gemini API Key が未設定です。「🚃 車両テンプレから作成」等のAI設定でAPIキーを入力してください。');
    const st = this.editor.app?.vehicleSeriesState;
    const forms = (st?.forms || []).filter(f => f.enabled !== false);
    const form = forms[rowIndex] || this.mgr?.ensureItem(rowIndex);
    this.editor._showHint(`✨ ${form?.formName || `${rowIndex + 1}両目`} の海側・山側参考図を生成中...`);
    try {
      const pair = await generateAiSideReferencePair({
        apiKey: cfg.apiKey, model: cfg.model, seriesName: st?.seriesName, form,
        liverySummary: st?.liverySummary, paletteColors: st?.paletteColors
      });
      this.mgr.setSideImage(rowIndex, 'sea', pair.seaDataUrl, pair.seaNote);
      this.mgr.setSideImage(rowIndex, 'mountain', pair.mountainDataUrl, pair.mountainNote);
      this.editor._showHint('✓ 海側・山側参考図を更新しました');
    } catch (err) {
      alert(`AI参考図の生成に失敗しました: ${err.message || err}`);
    }
  }

  async _generateAllWithAi() {
    if (!this.mgr?.items?.length) return;
    for (const item of this.mgr.items) {
      await this._generateOneWithAi(item.rowIndex);
    }
  }

  _openLightbox(dataUrl, title) {
    const box = document.createElement('div');
    box.className = 'paint-ref-lightbox';
    box.innerHTML = `
      <div style="color:#fff; font-size:13px; font-weight:bold;">${this._esc(title)} (クリックで閉じる)</div>
      <img src="${dataUrl}">
    `;
    box.onclick = () => box.remove();
    document.body.appendChild(box);
  }

  _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}
