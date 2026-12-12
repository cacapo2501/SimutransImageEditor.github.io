// 鉄道車両の形式名から生成AIで「描くべき形式の候補・テンプレート行数・採色ヒント」を取得するモジュール
import { extractJsonText, requestDatFromGemini, DEFAULT_GEMINI_MODEL } from './dat-ai-service.js';
import { isExcludedMaskPart } from './paint-ai-palette-service.js';
import {
  normalizeCandidateForm,
  sanitizeAsciiId,
  reindexEnabledForms
} from './vehicle-series-state.js';

// カタログ中のテンプレート一覧をプロンプト用テキストへ要約する
function summarizeTemplateCatalog(catalogTemplates = []) {
  return (catalogTemplates || [])
    .filter(t => t.sourceType === 'builtin')
    .map(t => `- ${t.name} (カテゴリ:${t.category}, 長さ:${t.length}, 行数:${t.rows}, ${t.displayLabel})`)
    .join('\n');
}

// 鉄道車両形式解析用のプロンプトを構築する
export function buildVehicleSeriesPrompt({
  seriesName,
  otrpDefault = true,
  bothEndsDefault = true,
  catalogTemplates = []
}) {
  const tplList = summarizeTemplateCatalog(catalogTemplates);

  return `あなたは Simutrans アドオン開発（特に日本・海外の鉄道車両の形式構成・車両ボディテンプレート設計）の専門家です。
入力された鉄道車両の形式・系列名から、Simutrans 用テンプレート画像で【描き分けるべき形式の候補（＝テンプレート画像の行数）】と、後続のペイント採色・.dat / ja.tab 生成に引き継ぐ車両情報を JSON 形式で出力してください。

【入力された鉄道車両の形式】
${seriesName}

【テンプレート行数・形式候補の生成ルール（最重要）】
1. "forms" 配列には、編成中で外観・屋根機器・パンタグラフ・運転台・窓/扉配置が異なるため【テンプレート画像として描き分けるべき形式】のみを 1行＝1オブジェクト として列挙してください。
   - 編成内に同一外観・同一仕様の中間車が複数両含まれる場合（例: 10両編成中の同仕様サハやモハ等）は、行を重複させず 1行にまとめてください（"notes" に該当号車や役割を記載）。
2. 先頭車両・運転台付き車両・機関車の反転対応ルール:
   - 先頭車両・機関車のみ【OTRP の反転対応（1形式で順方向と逆方向の2行テンプレート）】を基本とします（${otrpDefault ? 'role が "head" または "loco" のみ otrpReverse = true を基本に設定' : '必要に応じて head/loco に otrpReverse を設定'}）。
   - **【厳守】中間車 ("middle_motor", "middle_trailer", "special") は OTRP 反転を行わないため、必ず otrpReverse = false、headPlacement = "none" にしてください。**
   - ${bothEndsDefault
     ? '【重要・1形式前後両対応】実車で同一形式の先頭車が前側（1号車）と後側（最終号車）の両方に付く可能性がある場合（例: クハ103形・クハ205形・クハ111形・私鉄の同形式制御車など）や両運転台車（例: キハ40形）は、形式候補行を前後で2件に分けず【1形式】だけ出力し、"headPlacement" を片運転台前後両用なら "both"、両運転台なら "double_cab" にしてください（OTRP有効時はテンプレート画像上では順・逆の2行が生成されます）。'
     : '先頭車と後尾車は実車形式に応じて適切に設定してください。'}
   - 一方、実車で前後で形式や車体・屋根機器が異なる場合（例: トイレ有無や乗務員室/設備が異なる クハE233 と クハE232、クロハ と クモハ 等）は、それぞれ別行（"front_only" と "rear_only"）として出力してください（ただし片方が前後両方に付く場合は "both" にする）。
3. 各形式の "role" と "headPlacement" の選択基準:
   - "role": "head"（先頭車・制御車・制御電動車）, "middle_motor"（中間電動車 M/M1/M2）, "middle_trailer"（中間付随車 T/Ts/Td）, "loco"（機関車）, "special"（特殊車）
   - "headPlacement":
     - "none": 中間車（運転台なし）
     - "front_only": 前向き専用先頭車
     - "rear_only": 後向き専用先頭車
     - "both": 1形式で編成の前後どちらにも連結する可能性がある片運転台先頭車（テンプレートは1行、dat生成で前向き/後向き両対応）
     - "double_cab": 両運転台車（単行・前後両端対応）
4. "templateFile" は下記テンプレート一覧から外観（新幹線/在来線/路面/機関車、車体長、ドア数、丸屋根/ステンレス等）が最も近いファイル名を 1つ選んでください:
${tplList}
5. 後続のマスク画像採色機能のため、"liverySummary"（塗分け特徴の簡潔な説明）と "paletteColors"（車体地色・帯色・前面塗装・屋根塗装等の塗装色 4〜7色、#E7FFFF や特殊色を避けた #RRGGBB）も出力してください。ただし他番台・他路線の色を混同せず、またサッシ・窓・灯火・床下/台車の色は絶対に含めないでください。
6. 各形式のペイント用文字仕様メモとして "doorSpec"（ドアの位置と枚数）、"toiletSpec"（トイレの有無と位置）、"pantoSpec"（パンタグラフの位置）、"windowSpec"（窓配置）、"endWindowSpec"（妻面の窓の有無）を簡潔に記載してください。"seaNote" と "mountainNote" は山側・海側の具体的な差異が確実に判明している場合のみ記載し、不明な場合は想像で書かず必ず空文字 "" にしてください。

【出力JSONスキーマ（厳守・Markdownコードブロック不要・純粋なJSONのみ）】
{
  "seriesName": "正規化した日本語シリーズ名（例: JR東日本 E233系0番台 中央線）",
  "seriesIdAscii": "半角英数の識別プレフィックス（例: JRE_E233_0）",
  "waytype": "track",
  "engineType": "electric",
  "liverySummary": "塗装・カラーリング特徴（例: ステンレス銀車体に中央線オレンジバーミリオン帯）",
  "summary": "形式構成・テンプレート行数の考え方（1〜2文の日本語）",
  "paletteColors": [
    { "hex": "#C8CED4", "role": "車体地色（ステンレス銀）" },
    { "hex": "#F15A22", "role": "車体帯（オレンジバーミリオン）" }
  ],
  "forms": [
    {
      "formName": "クハE233形0番台",
      "enId": "KuHaE233_0",
      "jaName": "JR東日本 E233系0番台 クハE233",
      "role": "head",
      "headPlacement": "front_only",
      "otrpReverse": true,
      "length": 8,
      "templateFile": "zairai_len80_4door_curved.png",
      "templateRowIndex": 0,
      "notes": "1号車等・制御車Tc・無線アンテナ",
      "doorSpec": "ドアの枚数と位置（例: 片側4扉・車端と等間隔）",
      "toiletSpec": "トイレの有無と位置（例: なし / 後位車端部 / 不明）",
      "pantoSpec": "パンタグラフの位置（例: なし / 1基・前位寄り / 2基・前後各1基）",
      "windowSpec": "窓配置の特徴（例: 戸袋窓あり・2枚下降窓 / 固定連窓）",
      "endWindowSpec": "妻面の窓の有無（例: 貫通扉窓あり・左右妻窓あり / 妻窓なし）",
      "seaNote": "海側の特徴・山側との差（確信がある場合のみ記載、不明なら必ず空文字）",
      "mountainNote": "山側の特徴・海側との差（確信がある場合のみ記載、不明なら必ず空文字）",
      "isMotor": false,
      "powerKw": 0,
      "weightT": 30,
      "payload": 142,
      "speed": 120,
      "introYear": 2006,
      "retireYear": ""
    }
  ]
}`;
}

// 形式候補に最も合うテンプレートオブジェクトをカタログから検索する
export function matchTemplateForCandidate(candidate, catalogTemplates = []) {
  const list = Array.isArray(catalogTemplates) ? catalogTemplates : [];
  if (list.length === 0) return null;

  const targetFile = String(candidate?.templateFile || '').trim().toLowerCase();
  if (targetFile) {
    const exact = list.find(t => t.name.toLowerCase() === targetFile);
    if (exact) return exact;
    const partial = list.find(t => t.name.toLowerCase().includes(targetFile.replace(/\.png$/, '')));
    if (partial) return partial;
  }

  const len = Math.max(4, Math.min(10, parseInt(candidate?.length, 10) || 8));
  const byLen = list.filter(t => t.length === len);
  const pool = byLen.length > 0 ? byLen : list;

  if (candidate?.role === 'loco') {
    const loco = pool.find(t => t.category === 'loco') || list.find(t => t.category === 'loco');
    if (loco) return loco;
  }
  const zairai = pool.find(t => t.category === 'zairai' && /3door|4door|2door|1door/i.test(t.name));
  return zairai || pool[0] || list[0];
}

// AIから返却された形式候補JSONを解析・正規化する
export function parseVehicleSeriesResponse(
  rawText,
  catalogTemplates = [],
  { otrpDefault = true, bothEndsDefault = true, fallbackSeriesName = '' } = {}
) {
  const jsonStr = extractJsonText(rawText);
  let parsed;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (err) {
    throw new Error('形式候補AIの応答をJSONとして解析できませんでした: ' + err.message);
  }

  const rawForms = Array.isArray(parsed?.forms) ? parsed.forms : [];
  if (rawForms.length === 0) {
    throw new Error('形式候補 (forms) が見つかりませんでした。');
  }

  const forms = reindexEnabledForms(rawForms.map((rf, idx) => {
    const norm = normalizeCandidateForm(rf, idx);
    const isCab = (norm.role === 'head' || norm.role === 'loco') && norm.headPlacement !== 'none';
    if (!isCab) {
      norm.headPlacement = 'none';
      norm.otrpReverse = false;
    } else if (otrpDefault && rf.otrpReverse === undefined) {
      norm.otrpReverse = true;
    }
    if (!bothEndsDefault && norm.headPlacement === 'both') {
      norm.headPlacement = 'front_only';
    }
    const matched = matchTemplateForCandidate(norm, catalogTemplates);
    if (matched) {
      norm.templateId = matched.id;
      norm.templateFile = matched.name;
      norm.templateRowIndex = Math.max(0, Math.min((matched.rows || 1) - 1, norm.templateRowIndex || 0));
    }
    return norm;
  }));

  const paletteColors = Array.isArray(parsed?.paletteColors)
    ? parsed.paletteColors
        .filter(c => c && typeof c.hex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c.hex.trim()))
        .filter(c => !isExcludedMaskPart(c.role, c.note))
        .map(c => ({
          hex: c.hex.trim().toUpperCase(),
          role: String(c.role || '').trim(),
          note: String(c.note || '').trim()
        }))
    : [];

  const seriesName = String(parsed?.seriesName || fallbackSeriesName || '').trim();
  return {
    seriesName,
    seriesIdAscii: sanitizeAsciiId(parsed?.seriesIdAscii || '') || 'RailSeries',
    waytype: String(parsed?.waytype || 'track'),
    engineType: String(parsed?.engineType ?? 'electric'),
    liverySummary: String(parsed?.liverySummary || '').trim(),
    summary: String(parsed?.summary || `${forms.length}形式のテンプレート候補を生成しました`).trim(),
    otrpDefault,
    bothEndsDefault,
    forms,
    paletteColors,
    consistSample: Array.isArray(parsed?.consistSample) ? parsed.consistSample : [],
    updatedAt: Date.now()
  };
}

// Gemini API を呼び出して鉄道車両の形式候補を取得する
export async function requestVehicleSeriesFromGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  seriesName,
  otrpDefault = true,
  bothEndsDefault = true,
  catalogTemplates = []
}) {
  const prompt = buildVehicleSeriesPrompt({
    seriesName,
    otrpDefault,
    bothEndsDefault,
    catalogTemplates
  });
  return requestDatFromGemini({ apiKey, model, prompt });
}
