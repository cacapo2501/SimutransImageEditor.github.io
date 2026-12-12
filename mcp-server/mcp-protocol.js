// MCP (Model Context Protocol) JSON-RPC 2.0 over stdio サーバー実装
import readline from 'node:readline';
import { MCP_TOOLS, executeMcpTool } from './mcp-tools.js';

const PROTOCOL_VERSION = '2024-11-05';

function writeRpcMessage(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function sendResult(id, result) {
  writeRpcMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data = undefined) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  writeRpcMessage({ jsonrpc: '2.0', id, error: err });
}

export function startMcpStdioServer(bridge, { serverInfo = { name: 'simutrans-image-editor-mcp', version: '1.0.0' } } = {}) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch (e) {
      sendError(null, -32700, 'Parse error');
      return;
    }

    const { id, method, params } = msg;
    // 通知メッセージ（id なし）には応答を返さない
    if (id === undefined || id === null) return;

    try {
      if (method === 'initialize') {
        sendResult(id, {
          protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo
        });
      } else if (method === 'ping') {
        sendResult(id, {});
      } else if (method === 'tools/list') {
        sendResult(id, { tools: MCP_TOOLS });
      } else if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        if (!MCP_TOOLS.some(t => t.name === toolName)) {
          sendError(id, -32602, `未知のツールです: ${toolName}`);
          return;
        }
        try {
          const toolResult = await executeMcpTool(bridge, toolName, toolArgs);
          sendResult(id, toolResult);
        } catch (toolErr) {
          sendResult(id, {
            isError: true,
            content: [{ type: 'text', text: `エラー: ${toolErr.message || toolErr}` }]
          });
        }
      } else {
        sendError(id, -32601, `未対応メソッドです: ${method}`);
      }
    } catch (err) {
      sendError(id, -32603, err.message || 'Internal error');
    }
  });

  rl.on('close', () => {
    bridge.close();
  });

  return rl;
}
