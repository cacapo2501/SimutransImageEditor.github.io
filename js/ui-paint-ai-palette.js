// ペイントエディタ用「生成AIによる採色取得」モーダルUI定義
import { GEMINI_MODELS } from './dat-ai-service.js';

export function renderPaintAiPaletteModalUI() {
  if (document.getElementById('modal-ai-palette')) return;
  const container = document.getElementById('modal-container') || document.body;
  const modelOpts = GEMINI_MODELS
    .map(m => `<option value="${m.value}">${m.label}</option>`)
    .join('');

  container.insertAdjacentHTML('beforeend', `
    <dialog id="modal-ai-palette">
      <div class="ai-pal-container">
        <header class="ai-pal-header">
          <h3>🎨 生成AIでペイント用採色を取得 (Gemini)</h3>
          <button type="button" id="btn-ai-pal-close-top" style="margin-left:auto;">✕ 閉じる</button>
        </header>

        <div class="ai-pal-body">
          <div class="ai-pal-form-grid">
            <div class="ai-pal-field full">
              <label>対象（鉄道車両の形式・塗装名・建物・テーマ）</label>
              <input type="text" id="inp-ai-pal-subject" placeholder="例: JR東日本 E233系0番台 中央快速線 / 国鉄 485系 国鉄特急色">
            </div>

            <div class="ai-pal-field">
              <label>採色の用途</label>
              <select id="sel-ai-pal-purpose">
                <option value="mask" selected>🎭 ペイント(マスク)画像用（塗分け・帯色・車体色）</option>
                <option value="base">🖼️ ベース画像用（基本色・明暗）</option>
              </select>
            </div>

            <div class="ai-pal-field">
              <label>取得色数の目安</label>
              <select id="sel-ai-pal-count">
                <option value="6-8" selected>6〜8色 (標準)</option>
                <option value="4-6">4〜6色 (シンプル)</option>
                <option value="10-14">10〜14色 (細部塗分け)</option>
              </select>
            </div>

            <div class="ai-pal-field full">
              <label>特徴・補足（省略可）</label>
              <input type="text" id="inp-ai-pal-hint" placeholder="例: ステンレス無塗装、オレンジ帯、屋根はグレー、前面FRPは白系">
            </div>
          </div>

          <div class="row mt-05" style="gap:10px; flex-wrap:wrap;">
            <label class="inline-chk-lbl" title="Simutransの背景透過色(#E7FFFF)およびSpecialColorとの重複を自動回避します">
              <input type="checkbox" id="chk-ai-pal-avoid-special" checked> SpecialColor・#E7FFFF 重複を自動回避
            </label>
            <details id="details-ai-pal-key" style="margin-left:auto; font-size:10px; color:#bbb;">
              <summary style="cursor:pointer;">🔑 Gemini API設定 (共用)</summary>
              <div class="row mt-05" style="gap:4px; flex-wrap:wrap;">
                <input type="password" id="inp-ai-pal-apikey" placeholder="AIza... (API Key)" style="width:155px;">
                <select id="sel-ai-pal-model" style="width:155px;">${modelOpts}</select>
                <label class="inline-chk-lbl">
                  <input type="checkbox" id="chk-ai-pal-save-key"> 保存
                </label>
              </div>
            </details>
          </div>

          <div class="btn-group mt-05">
            <button type="button" id="btn-ai-pal-fetch" class="btn-primary">✨ AIで採色を取得</button>
            <button type="button" id="btn-ai-pal-copy-prompt" title="APIキーを使わず外部AIチャットへ貼るプロンプトをコピー">📋 プロンプト</button>
            <button type="button" id="btn-ai-pal-toggle-json" title="外部AIから得たJSONを貼り付けて反映">📥 JSON貼付</button>
          </div>

          <div id="ai-pal-json-wrap" class="ai-pal-json-box mt-05" style="display:none;">
            <textarea id="inp-ai-pal-json" placeholder='{"summary":"...","colors":[{"hex":"#F15A22","role":"帯色"}]}'></textarea>
            <div class="btn-group mt-05">
              <button type="button" id="btn-ai-pal-paste-clip">📋 貼付</button>
              <button type="button" id="btn-ai-pal-apply-json" class="btn-primary">✓ JSONを取り込む</button>
              <button type="button" id="btn-ai-pal-cancel-json">閉じる</button>
            </div>
          </div>

          <div class="info-text mt-05" id="lbl-ai-pal-status">待機中: 対象を入力して「✨ AIで採色を取得」を押してください</div>

          <fieldset class="sub-panel mt-05">
            <legend>取得した採色候補 (チェックした色をパレットへ反映 / 色クリックで微調整)</legend>
            <div class="row" style="gap:6px; margin-bottom:4px;">
              <button type="button" id="btn-ai-pal-sel-all" class="btn-sm">全選択</button>
              <button type="button" id="btn-ai-pal-sel-none" class="btn-sm">全解除</button>
              <span id="lbl-ai-pal-summary" class="info-text" style="margin-left:auto;"></span>
            </div>
            <div id="ai-pal-result-list" class="ai-pal-result-list">
              <div class="info-text" style="text-align:center; padding:12px;">まだ採色が取得されていません</div>
            </div>
          </fieldset>
        </div>

        <footer class="ai-pal-footer">
          <button type="button" id="btn-ai-pal-append" class="btn-primary" disabled>➕ パレットに追加</button>
          <button type="button" id="btn-ai-pal-replace" disabled>🔄 パレットを置換</button>
          <button type="button" id="btn-ai-pal-cancel" style="margin-left:auto;">閉じる</button>
        </footer>
      </div>
    </dialog>
  `);
}
