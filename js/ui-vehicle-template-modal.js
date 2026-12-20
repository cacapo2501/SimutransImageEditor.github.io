// 車両テンプレートから任意両数のベース画像を作成するモーダルUI定義
import { VEHICLE_TEMPLATE_CATEGORIES } from './vehicle-template-catalog.js';
import { GEMINI_MODELS } from './dat-ai-service.js';

export function renderVehicleTemplateModalUI() {
  const container = document.getElementById('modal-container') || document.body;
  if (document.getElementById('modal-vehicle-template')) return;

  const categoryOpts = VEHICLE_TEMPLATE_CATEGORIES
    .map(c => `<option value="${c.id}">${c.label}</option>`)
    .join('');
  const modelOpts = GEMINI_MODELS
    .map(m => `<option value="${m.value}">${m.label}</option>`)
    .join('');

  container.insertAdjacentHTML('beforeend', `
    <dialog id="modal-vehicle-template">
      <div class="vt-container">
        <header class="vt-header">
          <h3>🚃 車両テンプレートからベース画像作成 (任意両数編成)</h3>
          <span id="lbl-vt-out-size" class="val-badge" style="margin-left:8px;">出力: 未選択</span>
          <button type="button" id="btn-vt-close" style="margin-left:auto;">✕ 閉じる</button>
        </header>

        <div class="vt-body">
          <!-- 左ペイン：テンプレートライブラリ -->
          <aside class="vt-left-pane">
            <div class="btn-group">
              <button type="button" id="btn-vt-add-file" title="PC内のPNGテンプレートを追加引用（複数選択可）">📂 PNG追加</button>
              <button type="button" id="btn-vt-add-dir" title="[template]body などのフォルダごと一括読込">📁 フォルダ</button>
              <button type="button" id="btn-vt-add-current" title="現在開いているベース画像を引用リストに追加">🖼️ 現ベース</button>
            </div>

            <div class="vt-filter-row">
              <select id="sel-vt-pak" style="width:76px;" title="pak規格で絞り込み">
                <option value="pak64" selected>pak64</option>
                <option value="pak128">pak128</option>
              </select>
              <select id="sel-vt-category" style="flex:1;" title="カテゴリで絞り込み">
                ${categoryOpts}
              </select>
              <select id="sel-vt-length" style="width:92px;" title="車体長(len)で絞り込み">
                <option value="all">長さ: 全て</option>
                <option value="3">len3 (30)</option>
                <option value="4">len4 (40)</option>
                <option value="5">len5 (50)</option>
                <option value="6">len6 (60)</option>
                <option value="7">len7 (70)</option>
                <option value="8">len8 (80)</option>
                <option value="9">len9 (90)</option>
                <option value="10">lenA (10)</option>
                <option value="11">lenB (11)</option>
                <option value="12">lenC (12)</option>
                <option value="other">その他</option>
              </select>
            </div>

            <div class="vt-filter-row">
              <input type="text" id="inp-vt-search" placeholder="🔍 キーワード検索 (例: 3door, curved, dd, exp)..." style="flex:1;">
            </div>

            <div class="info-text" id="lbl-vt-lib-count">テンプレート: 0件</div>
            <div id="vt-template-list" class="vt-list"></div>
          </aside>

          <!-- 右ペイン：形式候補・両数設定・編成カスタム・プレビュー -->
          <section class="vt-right-pane">
            <fieldset class="sub-panel vt-series-panel" id="vt-series-panel">
              <legend>0. 🚆 鉄道車両の形式から作成すべき形式・テンプレート行を生成 (AI / 引継)</legend>
              <div class="row" style="gap:6px; flex-wrap:wrap;">
                <input type="text" id="inp-vt-series-name" placeholder="形式名を入力 (例: JR東日本 E233系0番台 中央線 / 国鉄 103系 / キハ40形)" style="flex:1; min-width:210px; background:#14161a; border:1px solid #444; color:#eee; padding:4px 7px; border-radius:3px;">
                <button type="button" id="btn-vt-series-analyze" class="btn-primary">✨ 形式候補を取得</button>
                <button type="button" id="btn-vt-series-copy-prompt" title="APIキー不要：外部AIチャット用のプロンプトをコピー">📋</button>
                <button type="button" id="btn-vt-series-toggle-json" title="外部AIから得たJSONを貼り付けて形式候補へ反映">📥 JSON</button>
              </div>
              <div class="row mt-05" style="gap:10px; flex-wrap:wrap; font-size:11px;">
                <label style="display:inline-flex; align-items:center; gap:4px; cursor:pointer;" title="先頭車・運転台付車両はOTRP Reverse.pak(同一行反転)対応を基本にします">
                  <input type="checkbox" id="chk-vt-series-otrp" checked> 先頭車はOTRP反転対応を基本
                </label>
                <label style="display:inline-flex; align-items:center; gap:4px; cursor:pointer;" title="ON時は前後同形式の先頭車を1形式(both)にまとめます。OFF時は連結方向が逆の同形式を正方向・逆方向で1形式ずつ別々に登録します">
                  <input type="checkbox" id="chk-vt-series-both-ends"> 1形式前後両対応にまとめる(OFF推奨)
                </label>
                <details id="details-vt-ai-key" style="margin-left:auto; font-size:10px; color:#bbb;">
                  <summary style="cursor:pointer;">🔑 Gemini API設定 (共用)</summary>
                  <div class="row mt-05" style="gap:4px; flex-wrap:wrap;">
                    <input type="password" id="inp-vt-ai-apikey" placeholder="AIza... (API Key)" style="width:150px;">
                    <select id="sel-vt-ai-model" style="width:155px;">${modelOpts}</select>
                    <label style="display:inline-flex; align-items:center; gap:3px;">
                      <input type="checkbox" id="chk-vt-ai-save-key"> 保存
                    </label>
                  </div>
                </details>
              </div>
              <div id="vt-series-json-wrap" class="vt-series-json-box mt-05" style="display:none;">
                <textarea id="inp-vt-series-json" placeholder='{"seriesName":"...","forms":[...]}'></textarea>
                <div class="btn-group mt-05">
                  <button type="button" id="btn-vt-series-paste-clip">📋 貼付</button>
                  <button type="button" id="btn-vt-series-apply-json" class="btn-primary">✓ JSONを反映</button>
                  <button type="button" id="btn-vt-series-cancel-json">閉じる</button>
                </div>
              </div>
              <div class="info-text mt-05" id="lbl-vt-series-status">※ ここで入力した形式・採色・反転設定はペイント採色・dat・ja.tab生成へ引き継がれます</div>

              <div id="vt-series-candidates-box" class="vt-series-candidates-box" style="display:none;">
                <div class="row" style="justify-content:space-between; align-items:center;">
                  <span id="lbl-vt-series-row-count" style="font-size:11px; font-weight:bold; color:#7ee787;">テンプレート行数: 0行</span>
                  <div class="row" style="width:auto; gap:5px;">
                    <button type="button" id="btn-vt-series-add-row" class="btn-sm">＋ 行追加</button>
                  </div>
                </div>
                <div id="vt-series-candidates-list" class="vt-series-list"></div>
              </div>
            </fieldset>

            <fieldset class="sub-panel">
              <legend>1. 両数・引用設定</legend>
              <div class="row" style="gap:6px;">
                <label style="min-width:65px;">両数:</label>
                <button type="button" id="btn-vt-cars-dec">－</button>
                <input type="number" id="inp-vt-car-count" value="4" min="1" max="64" style="width:58px; background:#14161a; border:1px solid #444; color:#eee; padding:3px 6px; text-align:center;">
                <button type="button" id="btn-vt-cars-inc">＋</button>
                <span style="font-size:11px;">両</span>
                <div class="vt-car-presets" style="margin-left:auto;">
                  <button type="button" class="btn-vt-preset-cars" data-cars="1">1両</button>
                  <button type="button" class="btn-vt-preset-cars" data-cars="2">2両</button>
                  <button type="button" class="btn-vt-preset-cars" data-cars="3">3両</button>
                  <button type="button" class="btn-vt-preset-cars" data-cars="4">4両</button>
                  <button type="button" class="btn-vt-preset-cars" data-cars="6">6両</button>
                  <button type="button" class="btn-vt-preset-cars" data-cars="8">8両</button>
                  <button type="button" class="btn-vt-preset-cars" data-cars="10">10両</button>
                </div>
              </div>

              <div class="row mt-05" style="gap:10px; flex-wrap:wrap;">
                <label style="display:flex; align-items:center; gap:4px; cursor:pointer;">
                  <input type="radio" name="vt-assign-mode" value="uniform" checked> 統一 (全両同じテンプレート)
                </label>
                <label style="display:flex; align-items:center; gap:4px; cursor:pointer;">
                  <input type="radio" name="vt-assign-mode" value="custom"> 編成カスタム (各両別)
                </label>
                <label style="display:flex; align-items:center; gap:4px; cursor:pointer; color:#9cdcfe;">
                  <input type="radio" name="vt-assign-mode" value="series"> 形式候補 (描くべき形式ごとに行作成)
                </label>
                <div id="vt-source-row-wrap" class="row" style="margin-left:auto; gap:4px;">
                  <label style="font-size:11px;">引用行:</label>
                  <select id="sel-vt-source-row" style="width:110px;"></select>
                </div>
              </div>

              <div id="vt-custom-consist-box" class="vt-consist-box mt-05" style="display:none;">
                <div class="btn-group">
                  <button type="button" id="btn-vt-apply-head" title="選択中のテンプレートを1両目に適用">先頭(1両目)に適用</button>
                  <button type="button" id="btn-vt-apply-mid" title="選択中のテンプレートを中間車両(2〜N-1両目)に適用">中間に適用</button>
                  <button type="button" id="btn-vt-apply-tail" title="選択中のテンプレートを最終両に適用">後尾(最終両)に適用</button>
                  <button type="button" id="btn-vt-apply-all" title="選択中のテンプレートを全両に一括適用">全両に適用</button>
                </div>
                <div id="vt-slot-list" class="vt-slot-list"></div>
              </div>
            </fieldset>

            <fieldset class="sub-panel">
              <legend>2. 出力形式・ファイル名</legend>
              <div class="row" style="gap:8px; flex-wrap:wrap;">
                <label style="min-width:65px;">出力配置:</label>
                <select id="sel-vt-layout">
                  <option value="compressed" selected>圧縮配置 (_c)</option>
                  <option value="standard">標準配置 (_s / 512×64・1024×128倍数)</option>
                </select>
                <label style="min-width:65px; margin-left:6px;">区切り色:</label>
                <select id="sel-vt-sep-color">
                  <option value="#000000" selected>#000000 (黒 1px区切り)</option>
                  <option value="#E7FFFF">#E7FFFF (透過背景色)</option>
                </select>
              </div>
              <div class="row mt-05" style="gap:8px;">
                <label style="min-width:65px;">ベース名:</label>
                <input type="text" id="inp-vt-out-name" value="vehicle_4cars_c8def.png" style="flex:1;">
                <label style="display:flex; align-items:center; gap:4px; font-size:11px; cursor:pointer; white-space:nowrap;">
                  <input type="checkbox" id="chk-vt-open-paint"> 作成後にペイント編集を開く
                </label>
              </div>
            </fieldset>

            <div class="vt-preview-panel">
              <div class="vt-preview-toolbar">
                <span>プレビュー:</span>
                <button type="button" id="btn-vt-zoom-out">－</button>
                <span id="lbl-vt-zoom" class="val-badge">200%</span>
                <button type="button" id="btn-vt-zoom-in">＋</button>
                <button type="button" id="btn-vt-zoom-fit">自動調整</button>
                <span id="lbl-vt-selected-info" class="info-text" style="margin-left:auto;"></span>
              </div>
              <div id="vt-preview-viewport" class="vt-preview-viewport">
                <canvas id="vt-preview-canvas"></canvas>
              </div>
            </div>
          </section>
        </div>

        <footer class="vt-footer">
          <span class="info-text">※1両分を基準に任意の両数へ展開します（複数行テンプレからは引用行を選択可能）</span>
          <div class="btn-group" style="width:330px; margin-left:auto;">
            <button type="button" id="btn-vt-apply" class="btn-primary">✓ ベース画像として作成・適用</button>
            <button type="button" id="btn-vt-cancel">キャンセル</button>
          </div>
        </footer>
      </div>
    </dialog>
  `);
}
