// Pure Node.js 製 RFC6455 WebSocket ＆ HTTP RPC ブリッジサーバー（外部依存なし）
import http from 'node:http';
import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// WebSocket テキストフレームを生成する（サーバー→クライアントはマスク不要）
function encodeTextFrame(text) {
  const payload = Buffer.from(String(text), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  return Buffer.concat([header, payload]);
}

function encodeControlFrame(opcode, payload = Buffer.alloc(0)) {
  const header = Buffer.alloc(2);
  header[0] = 0x80 | (opcode & 0x0f);
  header[1] = payload.length & 0x7f;
  return Buffer.concat([header, payload]);
}

// 受信バッファから1フレーム解析する（不足時は null を返す）
function tryDecodeFrame(buf) {
  if (buf.length < 2) return null;
  const b0 = buf[0];
  const b1 = buf[1];
  const fin = (b0 & 0x80) !== 0;
  const opcode = b0 & 0x0f;
  const masked = (b1 & 0x80) !== 0;
  let len = b1 & 0x7f;
  let offset = 2;

  if (len === 126) {
    if (buf.length < offset + 2) return null;
    len = buf.readUInt16BE(offset);
    offset += 2;
  } else if (len === 127) {
    if (buf.length < offset + 8) return null;
    const hi = buf.readUInt32BE(offset);
    const lo = buf.readUInt32BE(offset + 4);
    len = hi * 0x100000000 + lo;
    offset += 8;
  }

  const maskLen = masked ? 4 : 0;
  if (buf.length < offset + maskLen + len) return null;

  let payload = buf.subarray(offset + maskLen, offset + maskLen + len);
  if (masked) {
    const mask = buf.subarray(offset, offset + 4);
    const unmasked = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) {
      unmasked[i] = payload[i] ^ mask[i & 3];
    }
    payload = unmasked;
  }

  return {
    fin,
    opcode,
    payload,
    consumed: offset + maskLen + len
  };
}

export class BrowserWsBridge {
  constructor({ host = '127.0.0.1', port = 18765 } = {}) {
    this.host = host;
    this.port = port;
    this.server = null;
    this.clients = new Set();
    this.activeClient = null;
    this.pendingCalls = new Map();
    this.seq = 1;
    this.isRelayMode = false;
  }

  async start() {
    this.server = http.createServer((req, res) => this._handleHttp(req, res));
    this.server.on('upgrade', (req, socket) => this._handleUpgrade(req, socket));

    return new Promise((resolve, reject) => {
      const onError = (err) => {
        if (err && err.code === 'EADDRINUSE') {
          // 既に別プロセスのブリッジが待機中の場合は HTTP RPC リレーモードで接続する
          this.isRelayMode = true;
          this.server = null;
          resolve({ mode: 'relay', port: this.port });
        } else {
          reject(err);
        }
      };
      this.server.once('error', onError);
      this.server.listen(this.port, this.host, () => {
        this.server?.off('error', onError);
        resolve({ mode: 'server', port: this.port });
      });
    });
  }

  close() {
    for (const [, p] of this.pendingCalls) {
      clearTimeout(p.timer);
      p.reject(new Error('MCP ブリッジが終了しました'));
    }
    this.pendingCalls.clear();
    for (const c of this.clients) {
      try { c.socket.destroy(); } catch {}
    }
    this.clients.clear();
    this.activeClient = null;
    if (this.server) {
      try { this.server.close(); } catch {}
      this.server = null;
    }
  }

  getConnectionInfo() {
    return {
      mode: this.isRelayMode ? 'relay' : 'server',
      port: this.port,
      connectedClients: this.clients.size,
      activeClientMeta: this.activeClient?.meta || null
    };
  }

  _handleHttp(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, ...this.getConnectionInfo() }));
      return;
    }

    if (req.method === 'POST' && req.url === '/rpc') {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', async () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const result = await this.callBrowser(body.method, body.params || {}, body.timeoutMs || 25000);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, result }));
        } catch (err) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: err.message || String(err) }));
        }
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  }

  _handleUpgrade(req, socket) {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const client = {
      id: `browser_${this.seq++}`,
      socket,
      buffer: Buffer.alloc(0),
      fragments: [],
      meta: { connectedAt: Date.now() }
    };
    this.clients.add(client);
    this.activeClient = client;

    socket.on('data', (chunk) => this._onSocketData(client, chunk));
    const cleanup = () => {
      this.clients.delete(client);
      if (this.activeClient === client) {
        this.activeClient = Array.from(this.clients).pop() || null;
      }
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  }

  _onSocketData(client, chunk) {
    client.buffer = Buffer.concat([client.buffer, chunk]);
    while (client.buffer.length >= 2) {
      const frame = tryDecodeFrame(client.buffer);
      if (!frame) break;
      client.buffer = client.buffer.subarray(frame.consumed);

      if (frame.opcode === 0x8) {
        try { client.socket.end(encodeControlFrame(0x8)); } catch {}
        return;
      }
      if (frame.opcode === 0x9) {
        try { client.socket.write(encodeControlFrame(0xA, frame.payload)); } catch {}
        continue;
      }
      if (frame.opcode === 0xA) continue;

      if (frame.opcode === 0x1 || frame.opcode === 0x0) {
        client.fragments.push(frame.payload);
        if (frame.fin) {
          const text = Buffer.concat(client.fragments).toString('utf8');
          client.fragments = [];
          this._handleClientMessage(client, text);
        }
      }
    }
  }

  _handleClientMessage(client, text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }

    if (msg.type === 'hello') {
      client.meta = { ...client.meta, ...(msg.meta || {}) };
      this.activeClient = client;
      return;
    }

    if (msg.id && this.pendingCalls.has(msg.id)) {
      const pending = this.pendingCalls.get(msg.id);
      this.pendingCalls.delete(msg.id);
      clearTimeout(pending.timer);
      if (msg.error) pending.reject(new Error(msg.error));
      else pending.resolve(msg.result);
    }
  }

  async callBrowser(method, params = {}, timeoutMs = 25000) {
    if (this.isRelayMode) {
      const res = await fetch(`http://${this.host}:${this.port}/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, params, timeoutMs })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'リレーRPCエラー');
      return data.result;
    }

    const client = this.activeClient;
    if (!client || client.socket.destroyed) {
      throw new Error(
        `ブラウザ側のエディタが接続されていません (ws://${this.host}:${this.port})。エディタ下部の「🔌 MCP」ボタンから接続してください。`
      );
    }

    const id = `rpc_${Date.now()}_${this.seq++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingCalls.delete(id);
        reject(new Error(`ブラウザ応答タイムアウト (${method})`));
      }, timeoutMs);

      this.pendingCalls.set(id, { resolve, reject, timer });
      try {
        client.socket.write(encodeTextFrame(JSON.stringify({ id, method, params })));
      } catch (err) {
        clearTimeout(timer);
        this.pendingCalls.delete(id);
        reject(err);
      }
    });
  }
}
