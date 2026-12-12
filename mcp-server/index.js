#!/usr/bin/env node
// Simutrans アドオン統合エディタ用ローカル MCP サーバー エントリポイント
import { BrowserWsBridge } from './ws-bridge.js';
import { startMcpStdioServer } from './mcp-protocol.js';

const port = Math.max(1024, Math.min(65535, parseInt(process.env.SIMUTRANS_MCP_PORT || '18765', 10) || 18765));
const host = process.env.SIMUTRANS_MCP_HOST || '127.0.0.1';
const bridgeOnly = process.argv.includes('--bridge-only');

const bridge = new BrowserWsBridge({ host, port });

async function main() {
  const info = await bridge.start();
  if (bridgeOnly) {
    process.stderr.write(
      `[simutrans-mcp] ブリッジ単体モードで待機中: ws://${host}:${port} (${info.mode})\n`
    );
    const keepAlive = setInterval(() => {}, 60000);
    process.on('SIGINT', () => { clearInterval(keepAlive); bridge.close(); process.exit(0); });
    process.on('SIGTERM', () => { clearInterval(keepAlive); bridge.close(); process.exit(0); });
    return;
  }

  startMcpStdioServer(bridge);
  process.on('SIGINT', () => { bridge.close(); process.exit(0); });
  process.on('SIGTERM', () => { bridge.close(); process.exit(0); });
}

main().catch((err) => {
  process.stderr.write(`[simutrans-mcp] 起動エラー: ${err.stack || err.message || err}\n`);
  process.exit(1);
});
