// ペイントエディタ(マスク画像編集専用)「生成AIによる採色取得」モーダルUI定義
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
          <h3 id="lbl-ai-pal-title">🎭 マスク画像専用：生成AIで採色を取得 (Gemini)</h3>
          <button type="button" id="btn-ai-pal-close-top" style="margin-left:auto;">✕ 閉じる</button>
        </header>

        <div class="ai-pal-body">
          <div class="ai-pal-form-grid">
            <div class="ai-pal-field full">
              <label>対象（鉄道車両の形式・事業者・形式番号）</label>
              <input type="text" id="inp-ai-pal-subject" placeholder="例: JR東日本 E233系0番台 / 国鉄 485系 / 小田急 3000形">
            </div>

            <div class="ai-pal-field">
              <label>路線・番台・塗装バリエーション (他形式混同防止)</label>
              <input type="text" id="inp-ai-pal-disambig" placeholder="例: 中央快速線 / 国鉄特急色 / 湘南色 / 1980年代">
            </div>

            <div class="ai-pal-field">
              <label>取得色数の目安</label>
              <select id="sel-ai-pal-count">
                <option value="5-7" selected>5〜7色 (標準)</option>
                <option value="3-5">3〜5色 (シンプル)</option>
                <option value="8-12">8〜12色 (細部塗分け)</option>
              </select>
            </div>

            <div class="ai-pal-field full">
              <label>塗装特徴・補足（省略可 ※サッシ/窓/灯火/床下は自動除外）</label>
              <input type="text" id="inp-ai-pal-hint" placeholder="例: ステンレス無塗装、オレンジ帯、屋根はダークグレー">
            </div>
          </div>

          <div class="row mt-05" style="gap:10px; flex-wrap:wrap;">
            <label class="inline-chk-lbl" title="Gemini の Google Search Grounding で実車塗装を照合し、他形式・他番台との色混同を防ぎます">
              <input type="checkbox" id="chk-ai-pal-web-search" checked> 🌐 Web検索で実車塗装を照合
            </label>
            <label class="inline-chk-lbl" title="Simutransの背景透過色(#E7FFFF)およびSpecialColorとの重複を自動回避します">
              <input type="checkbox" id="chk-ai-pal-avoid-special" checked> SpecialColor・#E7FFFF 回避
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
            <button type="button" id="btn-ai-pal-from-mask" style="display:none;" title="現在マスクパレットに登録されている色を候補一覧に読み込みます">🎭 マスクパレット読込</button>
          </div>

          <div id="ai-pal-json-wrap" class="ai-pal-json-box mt-05" style="display:none;">
            <textarea id="inp-ai-pal-json" placeholder='{"identified":"...","colors":[{"hex":"#F15A22","role":"帯色"}]}'></textarea>
            <div class="btn-group mt-05">
              <button type="button" id="btn-ai-pal-paste-clip">📋 貼付</button>
              <button type="button" id="btn-ai-pal-apply-json" class="btn-primary">✓ JSONを取り込む</button>
              <button type="button" id="btn-ai-pal-cancel-json">閉じる</button>
            </div>
          </div>

          <div class="info-text mt-05" id="lbl-ai-pal-status">待機中: マスク画像用の車体・帯・屋根等の採色を取得します（サッシ・窓・灯火・床下は除外）</div>
          <div class="info-text" id="lbl-ai-pal-disambig" style="display:none; color:#7ee787; background:#16221b; padding:4px 6px; border:1px solid #2b4d38; border-radius:3px;"></div>

          <fieldset class="sub-panel mt-05">
            <legend>取得したマスク採色候補 (チェックした色をパレットへ反映 / 色クリックで微調整)</legend>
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
          <button type="button" id="btn-ai-pal-append" class="btn-primary" disabled>➕ マスクパレットに追加</button>
          <button type="button" id="btn-ai-pal-replace" disabled>🔄 マスクパレットを置換</button>
          <button type="button" id="btn-ai-pal-cancel" style="margin-left:auto;">閉じる</button>
        </footer>
      </div>
    </dialog>
  `);
}

// 対象モード('mask' | 'roof')に応じてAIパレットモーダルの見出し・ボタン文言を切り替える
export function syncAiPaletteModalModeUI(targetMode) {
  const isRoof = targetMode === 'roof';
  const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  setTxt('lbl-ai-pal-title', isRoof ? '🔌 3D屋上機器パレット：AIから採色を取り込む (Gemini)' : '🎭 マスク画像専用：生成AIで採色を取得 (Gemini)');
  setTxt('btn-ai-pal-append', isRoof ? '➕ 屋上パレットに追加' : '➕ マスクパレットに追加');
  setTxt('btn-ai-pal-replace', isRoof ? '🔄 屋上パレットを置換' : '🔄 マスクパレットを置換');
  const btnMask = document.getElementById('btn-ai-pal-from-mask');
  if (btnMask) btnMask.style.display = isRoof ? '' : 'none';
}

// 取得したAI採色候補リストと要約表示をDOMへ描画する
export function renderAiPaletteResultsUI({ items, lastSummary, lastDisambigText }) {
  const listEl = document.getElementById('ai-pal-result-list');
  const sumEl = document.getElementById('lbl-ai-pal-summary');
  const disEl = document.getElementById('lbl-ai-pal-disambig');
  const btnAppend = document.getElementById('btn-ai-pal-append');
  const btnReplace = document.getElementById('btn-ai-pal-replace');
  if (!listEl) return;

  if (sumEl) sumEl.textContent = lastSummary;
  if (disEl) {
    disEl.style.display = lastDisambigText ? '' : 'none';
    disEl.textContent = lastDisambigText;
  }
  const hasSelected = items.some(i => i.checked);
  if (btnAppend) btnAppend.disabled = !hasSelected;
  if (btnReplace) btnReplace.disabled = !hasSelected;

  listEl.innerHTML = '';
  if (items.length === 0) {
    listEl.innerHTML = '<div class="info-text" style="text-align:center; padding:12px;">まだ採色が取得されていません</div>';
    return;
  }

  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'ai-pal-item';
    row.innerHTML = `
      <input type="checkbox" class="ai-pal-chk" ${item.checked ? 'checked' : ''}>
      <input type="color" class="ai-pal-color-inp" value="${item.hex}" title="クリックで色を微調整">
      <span class="ai-pal-hex">${item.hex}</span>
      <div class="ai-pal-meta">
        <div class="ai-pal-role">${item.role}${item.adjusted ? ' <span class="ai-pal-warn">(特殊色回避済)</span>' : ''}</div>
        ${item.note ? `<div class="ai-pal-note">${item.note}</div>` : ''}
      </div>
    `;
    row.querySelector('.ai-pal-chk').onchange = (e) => {
      item.checked = e.target.checked;
      const any = items.some(i => i.checked);
      if (btnAppend) btnAppend.disabled = !any;
      if (btnReplace) btnReplace.disabled = !any;
    };
    row.querySelector('.ai-pal-color-inp').oninput = (e) => {
      item.hex = e.target.value.toUpperCase();
      row.querySelector('.ai-pal-hex').textContent = item.hex;
    };
    listEl.appendChild(row);
  });
}
