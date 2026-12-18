// makeobj (.pak コンパイル ＆ ja.tab 編集・保存 ＆ AI設定支援) 専用モーダル UI テンプレート

export function renderMakeobjCompileModalUI() {
  if (document.getElementById('modal-makeobj-compile')) return;
  const container = document.getElementById('modal-container') || document.body;

  container.insertAdjacentHTML('beforeend', `
    <dialog id="modal-makeobj-compile">
      <div class="dat-modal-container">
        <header class="dat-header">
          <h3>🇯🇵 ja.tab 編集・保存 ＆ ⚙️ makeobj (.pak コンパイル)</h3>
          <span class="dat-status-badge" id="lbl-mk-version-badge">makeobj: 確認中...</span>
          <div class="dat-toolbar-group" style="margin-left:auto;">
            <button type="button" id="btn-mk-open-dat-editor" title="dat生成・詳細フォーム編集モーダルへ切り替えます">📝 dat詳細フォームへ</button>
            <button type="button" id="btn-mk-license-top">📜 ライセンス</button>
            <button type="button" id="btn-mk-close-top">✕ 閉じる</button>
          </div>
        </header>

        <div class="dat-main-body">
          <!-- 左ペイン: pak設定 / 添付画像 / AI支援 / 実行ログ -->
          <div class="dat-form-pane mk-settings-pane">
            <fieldset class="sub-panel">
              <legend>1. .pak コンパイル設定 ＆ 添付画像</legend>
              <div class="info-text" id="lbl-mk-obj-summary" style="margin:0 0 6px;">検出オブジェクト: 0件</div>
              <div class="dat-field-grid">
                <div class="dat-field">
                  <label>pak サイズ指定</label>
                  <select id="sel-mk-pak-arg">
                    <option value="pak">pak (64px標準)</option>
                    <option value="pak32">pak32</option>
                    <option value="pak48">pak48</option>
                    <option value="pak64">pak64</option>
                    <option value="pak96">pak96</option>
                    <option value="pak128">pak128</option>
                    <option value="pak192">pak192</option>
                    <option value="pak256">pak256</option>
                  </select>
                </div>
                <div class="dat-field">
                  <label>出力 .pak ファイル名 (1ファイルに結合)</label>
                  <input type="text" id="inp-mk-pak-name" value="addon.pak" placeholder="例: E233_Chuo.pak">
                </div>
              </div>
              <div class="btn-group mt-05">
                <button type="button" id="btn-mk-add-png" title="datが参照する外部PNGを追加添付します">📎 追加PNG添付</button>
                <button type="button" id="btn-mk-clear-png" style="display:none; flex:0 0 auto;">✕ PNGクリア</button>
              </div>
              <div class="info-text" id="lbl-mk-extra-png">追加PNG: なし（編集中画像は自動添付）</div>
            </fieldset>

            <fieldset class="sub-panel dat-ai-panel">
              <legend>2. ✨ AI支援 (ja.tab 日本語名生成・pak診断)</legend>
              <div class="dat-ai-body">
                <div class="dat-field">
                  <label>補足メモ・車種/建物名などのヒント (任意)</label>
                  <input type="text" id="inp-mk-ai-hint" placeholder="例: JR東日本 E233系0番台 中央線 / pak128向け">
                </div>
                <div class="btn-group mt-05">
                  <button type="button" id="btn-mk-ai-assist" class="btn-primary">✨ AIで設定支援</button>
                  <button type="button" id="btn-mk-ai-copy-prompt" title="Gemini以外のAIにも使えるプロンプトをコピー">📋 プロンプト</button>
                  <button type="button" id="btn-mk-ai-toggle-json" title="AIから取得したJSONを貼付">📥 JSON貼付</button>
                </div>
                <div id="mk-ai-json-wrap" style="display:none;" class="mt-05">
                  <div class="dat-field">
                    <label>AIが出力したJSONを貼り付けて「反映」を押してください</label>
                    <textarea id="inp-mk-ai-json" placeholder='{"recommendedPakArg":"pak128","translations":{...}}'></textarea>
                  </div>
                  <div class="btn-group mt-05">
                    <button type="button" id="btn-mk-ai-paste-clip" title="クリップボードから貼り付け">📋 貼付</button>
                    <button type="button" id="btn-mk-ai-apply-json" class="btn-primary">✓ JSONを反映</button>
                    <button type="button" id="btn-mk-ai-cancel-json">閉じる</button>
                  </div>
                </div>
                <div class="info-text mt-05" id="lbl-mk-ai-advice" style="white-space:pre-wrap; line-height:1.4;">AI設定支援: 待機中（APIキーは「dat詳細フォーム」内のGemini設定を共用）</div>
              </div>
            </fieldset>

            <fieldset class="sub-panel mk-log-panel">
              <legend>3. makeobj 実行ステータス・ログ</legend>
              <div class="info-text" id="lbl-mk-compile-status" style="margin:0;">実行ログ: 待機中</div>
              <pre id="pre-mk-log" class="dat-makeobj-log mt-05" style="display:none; max-height:160px;"></pre>
            </fieldset>
          </div>

          <!-- 右ペイン: .dat と ja.tab を上下対称に並べて編集・保存 -->
          <div class="dat-preview-pane mk-dual-editor-pane">
            <!-- 上カード: .dat 編集・保存 -->
            <section class="mk-editor-card">
              <div class="mk-editor-toolbar">
                <span class="mk-card-title">📄 .dat</span>
                <input type="text" id="inp-mk-dat-name" class="mk-filename-inp" value="addon.dat" placeholder="例: addon.dat" title="保存・仮想FS上の .dat ファイル名">
                <div class="dat-toolbar-group" style="margin-left:auto;">
                  <button type="button" id="btn-mk-sync-dat" title="dat生成フォームの最新内容を取り込みます">🔄 フォーム同期</button>
                  <button type="button" id="btn-mk-load-dat" title="ローカルの .dat ファイルを読み込みます">📂 読込</button>
                  <button type="button" id="btn-mk-copy-dat" title=".dat テキストをクリップボードへコピーします">📋 コピー</button>
                  <button type="button" id="btn-mk-save-dat" class="btn-primary" title="編集中の .dat をファイル保存します">💾 .dat 保存</button>
                </div>
              </div>
              <textarea id="txt-mk-dat" class="mk-code-area" spellcheck="false" placeholder="ここにコンパイル対象の .dat 内容が表示されます（--- 区切りで複数車両も1つの .pak に出力）"></textarea>
            </section>

            <!-- 下カード: ja.tab 編集・保存 -->
            <section class="mk-editor-card">
              <div class="mk-editor-toolbar">
                <span class="mk-card-title mk-card-title-jatab">🇯🇵 ja.tab</span>
                <input type="text" id="inp-mk-jatab-name" class="mk-filename-inp" value="ja.tab" placeholder="例: ja_addon.tab" title="保存する翻訳ファイル名">
                <div class="dat-toolbar-group" style="margin-left:auto;">
                  <button type="button" id="btn-mk-rebuild-jatab" title="上の .dat 内の name= から ja.tab 項目を再構築します">🔄 datから再生成</button>
                  <button type="button" id="btn-mk-load-jatab" title="既存の ja.tab を読み込んで編集・反映します">📂 読込</button>
                  <button type="button" id="btn-mk-copy-jatab" title="ja.tab テキストをクリップボードへコピーします">📋 コピー</button>
                  <button type="button" id="btn-mk-save-jatab" class="btn-primary" title="UTF-8 (BOMなし・LF) で ja.tab を保存します">💾 ja.tab 保存</button>
                </div>
              </div>
              <div class="mk-editor-subbar">
                <span>書式: 1行目 <code>§#</code> ／ 以降「<code>識別名(name=)</code>」と「<code>日本語名</code>」を2行1組 (UTF-8 LF)</span>
                <span id="lbl-mk-jatab-count" class="dat-status-badge">翻訳: 0件</span>
              </div>
              <textarea id="txt-mk-jatab" class="mk-code-area" spellcheck="false" placeholder="§#&#10;object_name&#10;日本語表示名"></textarea>
            </section>
          </div>
        </div>

        <footer class="dat-footer">
          <button type="button" id="btn-mk-license-foot">📜 Artistic License 1.0 / ソース情報</button>
          <div class="row" style="margin-left:auto; width:auto;">
            <button type="button" id="btn-mk-compile" class="btn-primary">⚙️ 1つの .pak にコンパイルして保存</button>
            <button type="button" id="btn-mk-close">✕ 閉じる</button>
          </div>
        </footer>
      </div>
    </dialog>
  `);
}
