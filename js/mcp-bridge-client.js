// ブラウザ側 MCP WebSocket ブリッジクライアント＆設定モーダル制御モジュール
import { dispatchMcpBrowserCall } from './mcp-bridge-handlers.js';

const STORAGE_KEY = 'simutrans_editor_mcp_bridge_v1';
const DEFAULT_WS_URL = 'ws://127.0.0.1:18765';

export class McpBridgeClient {
  constructor(app) {
    this.app = app;
    this.ws = null;
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
    this.reconnectTimer = null;
    this.manualClosed = false;
    this.cfg = this._loadConfig();
    this.initializedModal = false;

    this._bindFooterButton();
    this._updateStatusUI();
    if (this.cfg.autoConnect) {
      this.connect({ silent: true });
    }
  }

  _loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { url: DEFAULT_WS_URL, autoConnect: false };
      const parsed = JSON.parse(raw);
      return {
        url: String(parsed.url || DEFAULT_WS_URL).trim() || DEFAULT_WS_URL,
        autoConnect: Boolean(parsed.autoConnect)
      };
    } catch {
      return { url: DEFAULT_WS_URL, autoConnect: false };
    }
  }

  _saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.cfg));
    } catch {}
  }

  _bindFooterButton() {
    document.getElementById('btn-mcp-bridge')?.addEventListener('click', () => this.openDialog());
  }

  _ensureModalUI() {
    if (this.initializedModal || document.getElementById('modal-mcp-bridge')) {
      this.initializedModal = true;
      return;
    }
    const container = document.getElementById('modal-container') || document.body;
    container.insertAdjacentHTML('beforeend', `
      <dialog id="modal-mcp-bridge">
        <div class="picker-content" style="width:430px; max-width:94vw;">
          <h3 style="font-size:13px; margin-bottom:6px;">🔌 ローカル MCP サーバー連携 (ブラウザ連動ブリッジ)</h3>
          <p class="desc-text" style="margin-bottom:8px;">
            ローカルPC上で起動した <code>mcp-server/index.js</code> と WebSocket で接続し、AIエージェントから編集画面をリアルタイム操作できます。
          </p>
          <div class="row">
            <label style="width:90px;">状態:</label>
            <strong id="lbl-mcp-modal-status" style="color:#aaa;">未接続</strong>
          </div>
          <div class="row mt-05">
            <label style="width:90px;">接続先URL:</label>
            <input type="text" id="inp-mcp-ws-url" value="${this.cfg.url}" placeholder="${DEFAULT_WS_URL}" style="flex:1; background:#1a1a1a; border:1px solid #444; color:#eee; padding:4px 6px; border-radius:3px;">
          </div>
          <label class="mt-05" style="display:flex; align-items:center; gap:6px; font-size:11px; cursor:pointer;">
            <input type="checkbox" id="chk-mcp-auto-connect" ${this.cfg.autoConnect ? 'checked' : ''}> ページ読込時に自動接続・再接続を試行する
          </label>
          <div class="info-text mt-05" id="lbl-mcp-last-log" style="min-height:18px; color:#9cdcfe;"></div>
          <div class="btn-group mt-1">
            <button type="button" id="btn-mcp-connect" class="btn-primary">🔌 接続</button>
            <button type="button" id="btn-mcp-disconnect">✕ 切断</button>
            <button type="button" id="btn-mcp-close" style="margin-left:auto;">閉じる</button>
          </div>
        </div>
      </dialog>
    `);

    const modal = document.getElementById('modal-mcp-bridge');
    document.getElementById('btn-mcp-close').onclick = () => modal?.close();
    document.getElementById('btn-mcp-connect').onclick = () => {
      const inp = document.getElementById('inp-mcp-ws-url');
      const chk = document.getElementById('chk-mcp-auto-connect');
      this.cfg.url = (inp?.value || DEFAULT_WS_URL).trim() || DEFAULT_WS_URL;
      this.cfg.autoConnect = Boolean(chk?.checked);
      this._saveConfig();
      this.connect({ silent: false });
    };
    document.getElementById('btn-mcp-disconnect').onclick = () => {
      const chk = document.getElementById('chk-mcp-auto-connect');
      if (chk) chk.checked = false;
      this.cfg.autoConnect = false;
      this._saveConfig();
      this.disconnect();
    };
    document.getElementById('chk-mcp-auto-connect').onchange = (e) => {
      this.cfg.autoConnect = e.target.checked;
      this._saveConfig();
    };
    this.initializedModal = true;
  }

  openDialog() {
    this._ensureModalUI();
    this._updateStatusUI();
    const modal = document.getElementById('modal-mcp-bridge');
    if (typeof modal?.showModal === 'function') modal.showModal();
  }

  _setLog(msg) {
    const el = document.getElementById('lbl-mcp-last-log');
    if (el) el.textContent = msg;
  }

  _updateStatusUI() {
    const btn = document.getElementById('btn-mcp-bridge');
    const lbl = document.getElementById('lbl-mcp-modal-status');
    const map = {
      disconnected: { btn: '🔌 MCP: 未接続', modal: '未接続', color: '#aaa' },
      connecting: { btn: '⏳ MCP: 接続中...', modal: '接続中...', color: '#e5c07b' },
      connected: { btn: '🟢 MCP: 接続中', modal: `接続済 (${this.cfg.url})`, color: '#7ee787' }
    };
    const info = map[this.status] || map.disconnected;
    if (btn) {
      btn.textContent = info.btn;
      btn.style.color = info.color;
    }
    if (lbl) {
      lbl.textContent = info.modal;
      lbl.style.color = info.color;
    }
  }

  connect({ silent = false } = {}) {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.manualClosed = false;
    this.status = 'connecting';
    this._updateStatusUI();

    try {
      const ws = new WebSocket(this.cfg.url);
      this.ws = ws;

      ws.onopen = () => {
        this.status = 'connected';
        this._updateStatusUI();
        this._setLog('MCP サーバーへ接続しました');
        ws.send(JSON.stringify({
          type: 'hello',
          meta: {
            title: document.title,
            origin: location.origin,
            baseName: this.app?.baseName || ''
          }
        }));
      };

      ws.onmessage = async (ev) => {
        let req;
        try { req = JSON.parse(String(ev.data || '')); } catch { return; }
        if (!req || !req.id || !req.method) return;

        this._setLog(`MCP 実行中: ${req.method}`);
        try {
          const result = await dispatchMcpBrowserCall(this.app, req.method, req.params || {});
          ws.send(JSON.stringify({ id: req.id, result }));
          this._setLog(`MCP 完了: ${req.method}`);
        } catch (err) {
          ws.send(JSON.stringify({ id: req.id, error: err?.message || String(err) }));
          this._setLog(`MCP エラー (${req.method}): ${err?.message || err}`);
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
        this.status = 'disconnected';
        this._updateStatusUI();
        if (!this.manualClosed && this.cfg.autoConnect) {
          this.reconnectTimer = setTimeout(() => this.connect({ silent: true }), 3000);
        }
      };

      ws.onerror = () => {
        if (!silent) this._setLog('接続失敗: mcp-server/index.js が起動しているか確認してください');
      };
    } catch (err) {
      this.status = 'disconnected';
      this._updateStatusUI();
      if (!silent) this._setLog(`接続エラー: ${err.message || err}`);
    }
  }

  disconnect() {
    this.manualClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    this.status = 'disconnected';
    this._updateStatusUI();
    this._setLog('切断しました');
  }
}
