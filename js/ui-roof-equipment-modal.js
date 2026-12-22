// 3D鉄道車両 屋上機器作成ツール用モーダルUI定義
import {
  PANTOGRAPH_TYPES,
  PANTOGRAPH_BASE_TYPES,
  PANTOGRAPH_COLOR_PRESETS,
  ROOF_PALETTE_SWATCHES,
  ROOF_EQUIPMENT_STAMPS
} from './roof-pantograph-templates.js';

export function renderRoofEquipmentModalUI() {
  if (document.getElementById('modal-roof-equipment')) return;
  const container = document.getElementById('modal-container') || document.body;

  const pantoTypeOpts = PANTOGRAPH_TYPES.map(t => `<option value="${t.id}">${t.label}</option>`).join('');
  const pantoBaseOpts = PANTOGRAPH_BASE_TYPES.map(b => `<option value="${b.id}">${b.label}</option>`).join('');
  const pantoPresetOpts = PANTOGRAPH_COLOR_PRESETS.map(p => `<option value="${p.id}">${p.label}</option>`).join('');
  const stampOpts = ROOF_EQUIPMENT_STAMPS.map(s => `<option value="${s.id}">${s.label}</option>`).join('');
  const swatchesHtml = ROOF_PALETTE_SWATCHES.map(s =>
    `<button type="button" class="re-swatch-btn" data-color="${s.hex}" style="background:${s.hex};" title="${s.name} (${s.hex})"></button>`
  ).join('');

  container.insertAdjacentHTML('beforeend', `
    <dialog id="modal-roof-equipment">
      <div class="re-container">
        <header class="re-header">
          <h3 id="re-modal-title">🔌 3D鉄道車両 屋上機器作成ツール [pak64] (幅12 × 奥行4×length / 最大高4px)</h3>
          <span id="lbl-re-grid-size" class="val-badge">マップ: 12×32px</span>
          <button type="button" id="btn-re-close" style="margin-left:auto;">✕ 閉じる</button>
        </header>

        <div class="re-row-bar">
          <div class="row" style="gap:6px; flex-wrap:wrap; align-items:center;">
            <span style="font-size:11px; font-weight:bold; color:#9ecbff;">🚃 編成行構成:</span>
            <label style="font-size:11px;">行数:</label>
            <input type="number" id="inp-re-row-count" min="1" max="16" value="1" style="width:46px;">
            <button type="button" id="btn-re-row-add" title="空の新しい行を末尾に追加します">＋ 空行追加</button>
            <button type="button" id="btn-re-row-dup" title="現在の行の構成を複製して末尾に追加します">＋ 現構成を複製</button>
            <span style="font-size:11px; margin-left:4px;">他行から取込:</span>
            <select id="sel-re-copy-row" style="min-width:110px;"></select>
            <button type="button" id="btn-re-row-copy" title="選択した他行の構成を現在編集中の行へ上書きコピーします">📋 コピー</button>
            <button type="button" id="btn-re-row-del" style="color:#ff8888; margin-left:auto;" title="現在編集中の行を削除します">🗑️ 行削除</button>
          </div>
          <div id="re-row-tabs" class="re-row-tabs"></div>
        </div>

        <div class="re-body">
          <!-- 左ペイン：DEFTILE風 12×4*len 平面マップ＆色セット編集 -->
          <aside class="re-left-pane">
            <fieldset class="sub-panel">
              <legend>1. マップ寸法・外部入出力</legend>
              <div class="row" style="gap:6px;">
                <label style="min-width:44px;">規格:</label>
                <select id="sel-re-pak" style="width:86px;">
                  <option value="pak64" selected>pak64</option>
                  <option value="pak128">pak128</option>
                </select>
                <label style="min-width:46px;">車体長:</label>
                <select id="sel-re-length" style="flex:1;">
                  <option value="3">3 (12×12)</option>
                  <option value="4">4 (12×16)</option>
                  <option value="5">5 (12×20)</option>
                  <option value="6">6 (12×24)</option>
                  <option value="7">7 (12×28)</option>
                  <option value="8" selected>8 標準 (12×32)</option>
                  <option value="9">9 (12×36)</option>
                  <option value="10">A / 10 (12×40)</option>
                  <option value="11">B / 11 (12×44)</option>
                  <option value="12">C / 12 (12×48)</option>
                </select>
                <button type="button" id="btn-re-clear-map" title="平面マップを空にします">🗑️ 全消去</button>
              </div>
              <div class="btn-group mt-05">
                <button type="button" id="btn-re-load-height" title="グレースケール高さPNG (12×4*len) を読み込みます">📂 高さPNG</button>
                <button type="button" id="btn-re-load-color" title="色PNG (12×4*len) を読み込みます">🎨 色PNG</button>
                <button type="button" id="btn-re-save-maps" title="高さマップと色マップをPNGとして保存します">💾 マップ保存</button>
              </div>
            </fieldset>

            <fieldset class="sub-panel">
              <legend>2. 形状(高さ)＆色の編集ツール</legend>
              <div class="btn-group">
                <button type="button" class="btn-re-tool btn-primary" data-tool="brush">✏️ 描く</button>
                <button type="button" class="btn-re-tool" data-tool="rect">▭ 矩形</button>
                <button type="button" class="btn-re-tool" data-tool="erase">🧽 消去</button>
                <button type="button" class="btn-re-tool" data-tool="eyedrop">🎯 抽出</button>
                <button type="button" class="btn-re-tool" data-tool="stamp">📦 スタンプ</button>
                <button type="button" class="btn-re-tool" data-tool="select">⬚ 選択/移動</button>
              </div>

              <div class="re-sel-box mt-05">
                <div class="row" style="gap:4px; justify-content:space-between; align-items:center;">
                  <span id="lbl-re-sel-info" style="font-size:10px; color:#9eb0c7;">選択: なし (⬚でドラッグ選択)</span>
                  <button type="button" id="btn-re-sel-clear" style="padding:2px 6px; font-size:10px;">解除</button>
                </div>
                <div class="btn-group">
                  <button type="button" id="btn-re-cut" title="選択範囲を切り取り (Ctrl+X)">✂️ カット</button>
                  <button type="button" id="btn-re-copy" title="選択範囲をコピー (Ctrl+C)">📄 コピー</button>
                  <button type="button" id="btn-re-paste" title="貼り付け (Ctrl+V)">📋 貼付</button>
                  <button type="button" id="btn-re-sel-del" title="選択範囲のセルを消去 (Del)">🗑️ 削除</button>
                  <button type="button" id="btn-re-nudge-l" title="左へ1マス移動">←</button>
                  <button type="button" id="btn-re-nudge-u" title="上へ1マス移動">↑</button>
                  <button type="button" id="btn-re-nudge-d" title="下へ1マス移動">↓</button>
                  <button type="button" id="btn-re-nudge-r" title="右へ1マス移動">→</button>
                </div>
              </div>

              <div class="row mt-05" style="gap:6px;">
                <label style="min-width:40px;">高さ:</label>
                <input type="range" id="rng-re-height" min="0.1" max="4.0" step="0.1" value="2.0" style="flex:1;">
                <input type="number" id="inp-re-height" min="0.1" max="4.0" step="0.1" value="2.0" style="width:52px;">
                <span id="lbl-re-height" class="val-badge" style="min-width:44px;">2.0px</span>
              </div>
              <div class="btn-group mt-05" id="re-hpreset-wrap">
                <button type="button" class="btn-re-hpreset" data-hpx="0.5">0.5px</button>
                <button type="button" class="btn-re-hpreset" data-hpx="1.0">1.0px</button>
                <button type="button" class="btn-re-hpreset" data-hpx="1.5">1.5px</button>
                <button type="button" class="btn-re-hpreset" data-hpx="2.0">2.0px</button>
                <button type="button" class="btn-re-hpreset" data-hpx="3.0">3.0px</button>
                <button type="button" class="btn-re-hpreset" data-hpx="4.0">4.0px</button>
                <button type="button" id="btn-re-undo" style="margin-left:auto;">↩ 戻す</button>
              </div>

              <div class="row mt-05" style="gap:6px; flex-wrap:wrap;">
                <label style="min-width:44px;">機器色:</label>
                <input type="color" id="inp-re-color" value="#D0D6DC" class="color-input-mini">
                <span id="lbl-re-color-hex" style="font-family:Consolas,monospace; font-size:11px;">#D0D6DC</span>
                <button type="button" id="btn-re-ai-palette" style="padding:2px 6px; font-size:10px;" title="生成AI（Gemini / JSON / 車両解析・マスクパレット）から屋上機器用の色を取り込みます">✨ AIから取込</button>
                <button type="button" id="btn-re-palette-reset" style="padding:2px 6px; font-size:10px;" title="パレットを初期色（交流電気機関車の碍子色を含む）に戻します">↺ 初期色</button>
                <label style="margin-left:auto; font-size:10px; display:flex; align-items:center; gap:3px; cursor:pointer;">
                  <input type="checkbox" id="chk-re-mirror"> 左右対称描画
                </label>
              </div>
              <div class="re-palette-grid mt-05" id="re-palette-grid">${swatchesHtml}</div>

              <div id="re-stamp-row" class="row mt-05" style="gap:5px;">
                <select id="sel-re-stamp" style="flex:1;">${stampOpts}</select>
                <button type="button" id="btn-re-stamp-center" title="選択中の機器スタンプを中央に配置します">中央配置</button>
              </div>
            </fieldset>
          </aside>

          <!-- 中央ペイン：12×4*len 平面マップ専用エディタ -->
          <section class="re-map-pane">
            <div class="re-map-toolbar">
              <span>上=前(Front) / 下=後(Rear)</span>
              <div class="btn-group" style="margin-left:auto;">
                <button type="button" id="btn-re-cell-out" title="平面マップ表示を縮小">－</button>
                <span id="lbl-re-cell-size" class="val-badge">14px</span>
                <button type="button" id="btn-re-cell-in" title="平面マップ表示を拡大">＋</button>
              </div>
            </div>
            <div class="re-editor-wrap" id="re-editor-wrap">
              <canvas id="re-grid-canvas"></canvas>
            </div>
            <div class="info-text" style="text-align:center;">左ドラッグ: 描画 / 右ドラッグ: 消去</div>
          </section>

          <!-- 右ペイン：パンタグラフテンプレート設定＆8方向3Dプレビュー -->
          <section class="re-right-pane">
            <fieldset class="sub-panel">
              <legend>3. パンタグラフ テンプレート配置 (6種 × 上げ/下げ × 台座3種)</legend>
              <div class="btn-group">
                <button type="button" id="btn-re-panto-add" class="btn-primary">＋ パンタグラフ追加</button>
                <button type="button" id="btn-re-panto-del" style="color:#ff8888;">🗑️ 選択削除</button>
              </div>
              <div id="re-panto-list" class="re-panto-list mt-05"></div>

              <div id="re-panto-props" class="mt-05">
                <div class="row" style="gap:6px; flex-wrap:wrap;">
                  <label style="min-width:48px;">形式:</label>
                  <select id="sel-re-panto-type" style="flex:1; min-width:150px;">${pantoTypeOpts}</select>
                  <label style="display:flex; align-items:center; gap:4px; cursor:pointer; font-size:11px;">
                    <input type="radio" name="re-panto-state" value="up" checked> <span id="lbl-re-panto-up">上げ (4px)</span>
                  </label>
                  <label style="display:flex; align-items:center; gap:4px; cursor:pointer; font-size:11px;">
                    <input type="radio" name="re-panto-state" value="down"> 下げ
                  </label>
                </div>

                <div class="row mt-05" style="gap:6px; flex-wrap:wrap;">
                  <label style="min-width:48px;">前後:</label>
                  <span style="font-size:10px; color:#9eb0c7;">前</span>
                  <input type="range" id="rng-re-panto-v" min="-42" max="42" value="-25" style="flex:1;" title="左へ動かすと前(Front)・右へ動かすと後(Rear)へ移動します">
                  <span style="font-size:10px; color:#9eb0c7;">後</span>
                  <button type="button" class="btn-re-pv" data-v="26">前</button>
                  <button type="button" class="btn-re-pv" data-v="0">中央</button>
                  <button type="button" class="btn-re-pv" data-v="-26">後</button>
                  <select id="sel-re-panto-facing" style="width:76px;">
                    <option value="1">前向き</option>
                    <option value="-1">後向き</option>
                  </select>
                </div>

                <div class="row mt-05" style="gap:6px; flex-wrap:wrap;">
                  <label style="min-width:48px;">台座:</label>
                  <select id="sel-re-panto-base" style="flex:1; min-width:130px;">${pantoBaseOpts}</select>
                  <label style="font-size:11px;" title="屋根面(0.0px)からのパンタグラフ接地面高さです。台座なしや屋上機器上への配置時に調整できます">接地面高(px):</label>
                  <input type="number" id="inp-re-panto-gz" value="1.0" min="-2.0" max="6.0" step="0.1" style="width:52px;">
                  <button type="button" id="btn-re-panto-gz-zero" style="padding:2px 6px; font-size:10px;" title="接地面高さを屋根面 0.0px にします">0.0px</button>
                </div>

                <div class="row mt-05" style="gap:6px; flex-wrap:wrap;">
                  <label style="min-width:48px;">色セット:</label>
                  <select id="sel-re-panto-preset" style="flex:1;">${pantoPresetOpts}</select>
                  <span style="font-size:10px;">枠</span><input type="color" id="inp-re-pc-frame" value="#7A8490" class="color-input-mini">
                  <span style="font-size:10px;">舟</span><input type="color" id="inp-re-pc-shoe" value="#D8B25C" class="color-input-mini">
                  <span style="font-size:10px;">碍子</span><input type="color" id="inp-re-pc-ins" value="#F0F4F8" class="color-input-mini">
                  <span style="font-size:10px;">台座</span><input type="color" id="inp-re-pc-base" value="#464C54" class="color-input-mini">
                  <span style="font-size:10px;">倍率</span><input type="number" id="inp-re-panto-scale" value="1.0" min="0.6" max="1.5" step="0.05" style="width:50px;">
                </div>
              </div>
            </fieldset>

            <fieldset class="sub-panel">
              <legend>4. 3Dレンダリング設定 (屋根は描画しません)</legend>
              <div class="row" style="gap:8px; flex-wrap:wrap;">
                <label style="font-size:11px;">最大高さ(px):</label>
                <input type="number" id="inp-re-max-h" value="4.0" min="0.1" max="4.0" step="0.1" style="width:52px;">
                <label style="font-size:11px;" title="現在選択中の行(車両)ごとに屋根上面の高さ微調整 (px) を設定できます">屋根Y微調整(行別):</label>
                <input type="number" id="inp-re-roof-oy" value="-0.4" min="-4.0" max="4.0" step="0.1" style="width:52px;" title="現在選択中の行(車両)ごとに個別設定できます（既定: -0.4px）">
                <label><input type="checkbox" id="chk-re-smooth" checked> 滑らか高さ</label>
                <label><input type="checkbox" id="chk-re-shading" checked> 3D立体陰影</label>
                <label style="font-size:11px;">光影強さ:</label>
                <input type="range" id="rng-re-shade-str" min="0.5" max="2.5" step="0.1" value="1.0" style="width:74px;">
                <span id="lbl-re-shade-str" class="val-badge" style="min-width:34px;">1.0×</span>
              </div>
              <div class="row mt-05" style="gap:8px; flex-wrap:wrap;">
                <label style="font-size:11px;">出力配置:</label>
                <select id="sel-re-layout">
                  <option value="standard" selected>標準配置 (512×64)</option>
                  <option value="compressed">圧縮配置 (_c)</option>
                </select>
                <label style="font-size:11px;">AA:</label>
                <select id="sel-re-aa">
                  <option value="none">なし (2値)</option>
                  <option value="weak" selected>弱 (推奨)</option>
                  <option value="normal">標準</option>
                </select>
                <label style="font-size:11px;">背景:</label>
                <select id="sel-re-bg">
                  <option value="transparent" selected>透過RGBA (#AAAAAA00基準・アルファ付)</option>
                  <option value="aaaaaa">#AAAAAA (グレー背景へアルファ合成)</option>
                  <option value="e7ffff">#E7FFFF (Simutrans 2値透過色)</option>
                </select>
              </div>
            </fieldset>

            <div class="re-preview-panel">
              <div class="re-preview-toolbar">
                <span>8方向3Dプレビュー:</span>
                <label style="display:flex; align-items:center; gap:4px; cursor:pointer;">
                  <input type="checkbox" id="chk-re-preview-all" checked> 全行表示
                </label>
                <label style="display:flex; align-items:center; gap:4px; cursor:pointer;">
                  <input type="checkbox" id="chk-re-underlay" checked> 参考屋根を下に表示 (出力には含まれません)
                </label>
                <button type="button" id="btn-re-zoom-out" style="margin-left:auto;">－</button>
                <span id="lbl-re-zoom" class="val-badge">150%</span>
                <button type="button" id="btn-re-zoom-in">＋</button>
              </div>
              <div class="re-preview-viewport" id="re-preview-viewport">
                <canvas id="re-preview-canvas"></canvas>
              </div>
            </div>
          </section>
        </div>

        <footer class="re-footer">
          <span id="lbl-re-out-info" class="info-text">出力: 512×64px (屋根なし・屋上機器のみ)</span>
          <div class="btn-group" style="margin-left:auto; flex-wrap:wrap;">
            <button type="button" id="btn-re-apply-layer" class="btn-primary" title="現在開いているベース画像の上へ非破壊のストラクチャーレイヤーとして追加します">📌 ストラクチャーレイヤー追加</button>
            <button type="button" id="btn-re-apply-merge" class="btn-primary" title="現在開いているベース画像の屋根の上に直接合成します">🧩 現ベースへ合成</button>
            <button type="button" id="btn-re-apply-new">🆕 機器のみでベース作成</button>
            <button type="button" id="btn-re-export-png">💾 PNG保存</button>
            <button type="button" id="btn-re-cancel">閉じる</button>
          </div>
        </footer>
      </div>
    </dialog>
  `);
}
