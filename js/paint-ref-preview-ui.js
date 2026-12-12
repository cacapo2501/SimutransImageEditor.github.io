/**
 * ペイントエディタ内の「文字のみ 車両仕様メモプレビュー＆スクロール連動」UI制御
 * 画像埋め込みは一切行わず、ドア・トイレ・パンタグラフ・窓配置・妻面窓および
 * 判明している場合のみの海側/山側メモを表示・編集する。
 */
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { isBlankOrUnknownSideNote } from './vehicle-ref-preview-state.js';

export class PaintRefPreviewController {
  constructor(editor) {
    this.editor = editor;
    this._ignoreScrollUntil = 0;
    this._bound = false;
    this._editingRows = new Set();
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
          <span class="paint-ref-header-title">📝 車両仕様メモ (1両ずつ)</span>
          <button type="button" id="btn-ref-close-pane" class="btn-sm" style="margin-left:auto;" title="仕様メモパネルを隠す">✕</button>
        </div>
        <div class="row" style="gap:6px; align-items:center; flex-wrap:wrap;">
          <label style="font-size:11px; cursor:pointer;" title="ペイントキャンバスの上下スクロールと仕様メモカードを連動させます">
            <input type="checkbox" id="chk-paint-ref-sync-scroll" checked> 🔗 スクロール連動
          </label>
          <span style="font-size:10px; color:#9ca3af; margin-left:auto;">文字仕様のみ</span>
        </div>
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

  /** キャンバス(panY/zoomLevel)移動時に仕様リストのスクロールと強調を連動させる */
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

  /** 仕様リストの手動スクロール時にキャンバス上下位置(panY)を連動させる */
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
      const isEditing = this._editingRows.has(item.rowIndex);

      const head = document.createElement('div');
      head.className = 'paint-ref-card-head';
      head.innerHTML = `
        <span class="paint-ref-card-title">${item.rowIndex + 1}両目 (${item.rowIndex}行目): ${this._esc(item.formName)}</span>
        <button type="button" class="btn-sm btn-card-edit" title="仕様テキストを編集">${isEditing ? '閉じる' : '✏️'}</button>
      `;
      head.onclick = (e) => {
        if (e.target.closest('.btn-card-edit')) return;
        this.jumpToRow(item.rowIndex);
      };
      head.querySelector('.btn-card-edit').onclick = () => {
        if (this._editingRows.has(item.rowIndex)) this._editingRows.delete(item.rowIndex);
        else this._editingRows.add(item.rowIndex);
        this.render();
      };
      card.appendChild(head);
      card.appendChild(isEditing ? this._buildEditForm(item) : this._buildTextSpecs(item));
      list.appendChild(card);
    });
    this.syncFromCanvasTransform();
  }

  _buildTextSpecs(item) {
    const wrap = document.createElement('div');
    wrap.className = 'paint-ref-specs';
    const rows = [
      ['ドア位置・枚数', item.doorSpec],
      ['トイレ有無・位置', item.toiletSpec],
      ['パンタグラフ位置', item.pantoSpec],
      ['窓配置', item.windowSpec],
      ['妻面の窓有無', item.endWindowSpec]
    ];
    // 海側・山側は記載がある場合のみ表示（わからなければ表示なし）
    if (!isBlankOrUnknownSideNote(item.seaNote)) rows.push(['海側', item.seaNote, 'sea']);
    if (!isBlankOrUnknownSideNote(item.mountainNote)) rows.push(['山側', item.mountainNote, 'mtn']);

    rows.forEach(([label, val, kind]) => {
      const row = document.createElement('div');
      row.className = 'paint-ref-spec-row';
      const badgeCls = kind === 'sea' ? 'paint-ref-badge-sea' : (kind === 'mtn' ? 'paint-ref-badge-mtn' : 'paint-ref-spec-key');
      row.innerHTML = `
        <span class="${badgeCls}">${this._esc(label)}</span>
        <span class="paint-ref-spec-val">${this._esc(val || '未記載')}</span>
      `;
      wrap.appendChild(row);
    });
    return wrap;
  }

  _buildEditForm(item) {
    const form = document.createElement('div');
    form.className = 'paint-ref-edit-form';
    const defs = [
      ['doorSpec', 'ドア位置・枚数', '例: 片側3扉 (均等配置)'],
      ['toiletSpec', 'トイレ有無・位置', '例: なし / 後位車端部'],
      ['pantoSpec', 'パンタグラフ位置', '例: 1基 (前位寄り)'],
      ['windowSpec', '窓配置', '例: d1D3D3D2 (下降窓)'],
      ['endWindowSpec', '妻面の窓有無', '例: 貫通扉窓あり・妻窓なし'],
      ['seaNote', '海側(不明時は空欄)', 'わかっている場合のみ記載'],
      ['mountainNote', '山側(不明時は空欄)', 'わかっている場合のみ記載']
    ];
    defs.forEach(([key, label, ph]) => {
      const lbl = document.createElement('label');
      lbl.className = 'paint-ref-edit-field';
      lbl.innerHTML = `<span>${this._esc(label)}</span><input type="text" data-key="${key}" value="${this._esc(item[key] || '')}" placeholder="${this._esc(ph)}">`;
      form.appendChild(lbl);
    });

    const actions = document.createElement('div');
    actions.className = 'row';
    actions.style.cssText = 'gap:4px; justify-content:flex-end; margin-top:4px;';
    actions.innerHTML = `
      <button type="button" class="btn-sm btn-primary act-save">✓ 保存</button>
      <button type="button" class="btn-sm act-cancel">キャンセル</button>
    `;
    actions.querySelector('.act-save').onclick = () => {
      const patch = {};
      form.querySelectorAll('input[data-key]').forEach((inp) => {
        patch[inp.dataset.key] = inp.value;
      });
      this._editingRows.delete(item.rowIndex);
      this.mgr.updateRowSpecs(item.rowIndex, patch);
    };
    actions.querySelector('.act-cancel').onclick = () => {
      this._editingRows.delete(item.rowIndex);
      this.render();
    };
    form.appendChild(actions);
    return form;
  }

  _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}
