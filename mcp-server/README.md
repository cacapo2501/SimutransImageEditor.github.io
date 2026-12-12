# Simutrans アドオン統合エディタ ローカル MCP サーバー (ブラウザ連動型)

外部依存パッケージなし（Node.js 18+ 標準モジュールのみ）で動作し、ブラウザ上で開いている **Simutrans アドオン統合エディタ** と WebSocket (`ws://127.0.0.1:18765`) でリアルタイム連動する MCP (Model Context Protocol) サーバーです。

## セットアップ方法

### 1. MCP クライアント（Antigravity / Claude Desktop 等）への登録
MCP 設定 JSON に以下を追加してください（パスは環境に合わせて変更してください）。

```json
{
  "mcpServers": {
    "simutrans-image-editor": {
      "command": "node",
      "args": [
        "C:/Users/cacap/マイドライブ/Addon_making/WebTools/SimutransImageEditor.github.io/mcp-server/index.js"
      ],
      "env": {
        "SIMUTRANS_MCP_PORT": "18765"
      }
    }
  }
}
```

### 2. ブラウザ側の接続
1. エディタ（ローカルまたは GitHub Pages）を開きます。
2. 画面下部のステータスバーにある **`🔌 MCP: 未接続`** ボタンをクリックします。
3. URL（既定: `ws://127.0.0.1:18765`）を確認し、**「接続」** を押します（`自動再接続` を ON にすると、MCP サーバー起動時に自動で繋がります）。

> **ヒント:** ブラウザを先に繋いだままにしたい場合は、別ターミナルで `node mcp-server/index.js --bridge-only` を常駐させることもできます（後から起動した MCP クライアント側プロセスは自動的に HTTP RPC リレー経由で接続します）。

## 提供している主な MCP ツール
- `get_editor_status`: 開いている画像・マスク・レイヤー・形式・dat 状態の取得
- `get_canvas_image`: 合成結果 / ベース / マスク画像の PNG 取得（視覚確認用）
- `get_vehicle_layout_info`: 圧縮/標準配置と8方向スロット座標＋ベース画像明るさ基準の正面/側面/屋根部位マップ取得
- `create_new_base_image`: `#E7FFFF` 新規ベース画像作成
- `load_vehicle_template_series`: 形式名・形式候補から車両ベース画像を構築し dat / ja.tab へ反映
- `edit_base_pixels`: ピクセル配列の描画（2面/4方向同時編集・窓色変換・壁色差分対応）
- `draw_vehicle_features`: 明るさ基準の部位位置を元に窓(底面4〜5px)・扉(1〜5px)・帯/面を一括描画
- `set_paint_palette`: ベース/マスクパレット色＋部位ラベルの登録・置換
- `set_mask_tint_and_tone`: マスクカラー乗算 (Tint) 設定
- `get_dat_and_jatab` / `update_dat_state`: `.dat` と `ja.tab` の取得・更新
- `compile_pak`: ブラウザ内 `makeobj.wasm` による `.pak` コンパイル実行とログ取得
