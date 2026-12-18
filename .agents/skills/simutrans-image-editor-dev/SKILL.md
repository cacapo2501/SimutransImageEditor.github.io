---
name: simutrans-image-editor-dev
description: >-
  SimutransImageEditor Web アプリ（ペイント編集・3D屋上機器・車両テンプレートAI・DAT/proj.json保存）を改修・機能追加する際の開発スキル。
  ユーザー要望のUI形態（ボタン増設等）を勝手なオプション置換で捻じ曲げない原則、ショートカット配列規約、ファイル命名規約、品質検証手順を定める。
---

# SimutransImageEditor 開発・UI設計スキル

本スキルは、`SimutransImageEditor.github.io` における機能追加・UI改修時に守るべき設計原則と再発防止ルールを定義する。

---

## 1. 反省と絶対原則：要求されたUI形態を勝手に置換・簡略化しない

- **ボタン増設 vs オプション化の判断ミス禁止**:
  - ユーザーが「〇〇ボタンが欲しい」「機能（同色全塗潰し等）を追加して」と要望した場合、既存のショートカットキー配列やツールバー幅が変わることを恐れて、**勝手にラジオボタン／モード切替オプション／チェックボックス等へ置換しないこと**。
  - ツール追加が意図される場合は、既存ツールボタン群（`data-tool` 等）へ独立したボタンとして素直に増設する。
  - キー割り当てなど波及箇所がある場合は、勝手な回避策を取らず、以下の配列規約に従ってキー割り当ても整合させること。

---

## 2. ペイントエディタ UI・ショートカット規約

1. **ツールボタン行 (`#paint-toolbar-tools`)**:
   - 各ツールは `button.paint-tool-btn[data-tool="<toolId>"]` として配置し、同種ツールの拡張（例: `bucket` → `globalBucket`）は隣接位置に独立ツールボタンとして増設する。
   - **ショートカット既定順**（[`paint-keybindings.js`](../../../js/paint-keybindings.js)）:
     - ツール行は**アイコンの左からの並び順通りに `Q, W, E, R, T, Y, U, I, O, P, [, ], \` の順**をデフォルトとする。
     - 車両同時編集行は選択肢の左からの並び順通りに **`A, S, D, F, G`** をデフォルトとする。
     - 新しいツールボタンを増やした際は、並び順に合わせて既定キー割り当ておよびラベル・ストレージキー（例: `paint_keybindings_v3` 等）も整合させる。
2. **高倍率表示とキャンバスの分離**:
   - 表示キャンバス（`#paint-canvas`）・オーバーレイ（`#paint-overlay-canvas`）はビューポート1:1解像度で描画し、CSS `transform: scale()` による GPU 補間ボケを起こさない（[`paint-display-renderer.js`](../../../js/paint-display-renderer.js)）。

---

## 3. ファイル命名規約

1. **AI鉄道車両テンプレートのベース画像名**（[`vehicle-template-series.js`](../../../js/vehicle-template-series.js), [`mcp-bridge-handlers.js`](../../../js/mcp-bridge-handlers.js)）:
   - `{会社略称}_{形式名}_def.png`（例: `JRE_E233_0_def.png`）。`_rows_` や `_c8def` 等を自動付与しない。
2. **プロジェクト保存ファイル（`.proj.json`）の初期名称**（[`project-io.js`](../../../js/project-io.js)）:
   - 未保存状態での初期名称は **`{形式名}.proj.json`**（`vehicleSeriesState.seriesName` / `seriesIdAscii` 等から禁止文字除去して生成）。形式名未設定時のみベース画像名をフォールバックに使用する。

---

## 4. 3D屋上機器ツール規約

- 屋上面オフセット `roofOffsetY` のデフォルト値は **`-0.4px`** とし、車両（行）ごとに保持・切り替え可能とする。
- 屋上機器パレット（[`roof-pantograph-templates.js`](../../../js/roof-pantograph-templates.js), [`roof-palette-controller.js`](../../../js/roof-palette-controller.js)）には交流電気機関車の碍子色（緑・淡緑・濃茶）を既定で含め、AI採色・マスクパレットからの取り込みに対応する。

---

## 5. 実装チェック・検証手順

1. すべての `.js` ファイルは **400行以下** を厳守し、超過が見込まれる場合は責務ごとにモジュール分割する。
2. コードコメントおよびユーザーへの報告は日本語で記述し、変更内容に応じて `js/app.js` と `index.html` のバージョン表記を必ず更新する。
3. 編集完了後、全 `.js` に対する `node --check` ＋ 400行制限チェック、および関連・回帰の Node 検証スイートを全件実行してパスを確認する。
