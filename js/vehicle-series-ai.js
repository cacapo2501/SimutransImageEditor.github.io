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
  bothEndsDefault = false,
  catalogTemplates = []
}) {
  const tplList = summarizeTemplateCatalog(catalogTemplates);

  return `あなたは Simutrans アドオン開発（特に日本・海外の鉄道車両の形式構成・車両ボディテンプレート設計）の専門家です。
入力された鉄道車両の形式・系列名から、Simutrans 用テンプレート画像で【描き分けるべき形式の候補（＝テンプレート画像の行数）】と、後続のペイント採色・.dat / ja.tab 生成に引き継ぐ車両情報を JSON 形式で出力してください。

【入力された鉄道車両の形式】
${seriesName}

【テンプレート行数・形式候補の生成ルール（最重要）】
1. "forms" 配列には、編成中で外観・屋根機器・パンタグラフ・運転台・窓/扉配置が異なるため【テンプレート画像として描き分けるべき形式】を 1形式＝1オブジェクト として列挙してください。
   - 編成内に同一外観・同一仕様・同一連結向きの中間車が複数両含まれる場合（例: 10両編成中の同仕様・同向きのサハやモハ等）は、行を重複させず 1行にまとめてください（"notes" に該当号車や役割を記載）。
2. 先頭車両・運転台付き車両・機関車および逆向き連結車両の登録ルール:
   - 先頭車両・機関車のみ【OTRP の反転対応（1形式で順方向と逆方向の2行テンプレート）】を基本とします（${otrpDefault ? 'role が "head" または "loco" のみ otrpReverse = true を基本に設定' : '必要に応じて head/loco に otrpReverse を設定'}）。
   - **【厳守】中間車 ("middle_motor", "middle_trailer", "special") は OTRP 反転を行わないため、必ず otrpReverse = false、headPlacement = "none" にしてください。**
   - ${bothEndsDefault
     ? '【重要・1形式前後両対応】実車で同一形式の先頭車が前側（1号車）と後側（最終号車）の両方に付く可能性がある場合（例: クハ103形・クハ205形・クハ111形・私鉄の同形式制御車など）や両運転台車（例: キハ40形）は、形式候補行を前後で2件に分けず【1形式】だけ出力し、"headPlacement" を片運転台前後両用なら "both"、両運転台なら "double_cab" にしてください（OTRP有効時はテンプレート画像上では順・逆の2行が生成されます）。'
     : '【重要・同形式の正方向/逆方向1形式ずつ登録】実車で同一形式の車両が「正方向」と「連結方向が逆の逆方向」の両方で使われる場合（例: クハ103形・クハ205形・クハ111形等が前側(1号車)と後側(最終号車)に逆向きで連結される場合や、同一形式の中間車が向きを反転して連結される場合など）は、1件にまとめず【正方向で1形式・逆方向で1形式】の計2件を別々に登録してください。正方向側は couplingDirection = "forward"（先頭車なら headPlacement = "front_only", enId末尾 "_F", formName に "(正方向)"）、逆方向側は couplingDirection = "reverse"（先頭車なら headPlacement = "rear_only", enId末尾 "_R", formName に "(逆方向)"）とし、headPlacement に "both" は使わないでください。単行運転する両運転台車（例: キハ40形単行）のみ "double_cab" を使用可とします。'}
   - 前後で形式や設備が異なる場合（例: クハE233 と クハE232、クロハ と クモハ 等）も、それぞれ別行（"front_only" / couplingDirection="forward" と "rear_only" / couplingDirection="reverse"）として出力してください。
3. 各形式の "role" と "headPlacement" と "couplingDirection" の選択基準:
   - "role": "head"（先頭車・制御車・制御電動車）, "middle_motor"（中間電動車 M/M1/M2）, "middle_trailer"（中間付随車 T/Ts/Td）, "loco"（機関車）, "special"（特殊車）
   - "couplingDirection": "forward"（正方向連結・通常向き）, "reverse"（連結方向が逆の逆方向連結）
   - "headPlacement":
     - "none": 中間車（運転台なし）
     - "front_only": 前向き専用先頭車
     - "rear_only": 後向き専用先頭車
     - "both": ${bothEndsDefault ? '1形式で編成の前後どちらにも連結する可能性がある片運転台先頭車' : '原則使用不可（正方向 "front_only" と逆方向 "rear_only" に分けて1形式ずつ出力）'}
     - "double_cab": 両運転台車（単行対応）
4. "templateFile" は下記テンプレート一覧から外観（新幹線/在来線/路面/機関車、車体長、ドア数、丸屋根/ステンレス等）が最も近いファイル名を 1つ選んでください:
${tplList}
5. 後続のマスク画像採色機能のため、"liverySummary"（塗分け特徴の簡潔な説明）と "paletteColors"（車体地色・帯色・前面塗装・屋根塗装等の塗装色 4〜7色、#E7FFFF や特殊色を避けた #RRGGBB）も出力してください。ただし他番台・他路線の色を混同せず、またサッシ・窓・灯火・床下/台車の色は絶対に含めないでください。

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
      "couplingDirection": "forward",
      "otrpReverse": true,
      "length": 8,
      "templateFile": "zairai_len80_4door_curved.png",
      "templateRowIndex": 0,
      "notes": "1号車等・制御車Tc・無線アンテナ",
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

// bothEndsDefault=false 時に both 指定の形式を正方向・逆方向の2形式に分割する
function splitFormIntoForwardAndReverse(norm, idx) {
  const isCab = (norm.role === 'head' || norm.role === 'loco');
  const stripDirLabel = (s) => String(s || '').replace(/\s*[（(](?:正方向|逆方向|前向き|後向き)[)）]\s*$/i, '').trim();
  const baseForm = stripDirLabel(norm.formName);
  const baseJa = stripDirLabel(norm.jaName);
  const baseEn = String(norm.enId || `Car_${idx + 1}`).replace(/_(?:F|R)$/i, '');

  const fwd = normalizeCandidateForm({
    ...norm,
    formName: `${baseForm} (正方向)`,
    enId: `${baseEn}_F`,
    jaName: `${baseJa} (正方向)`,
    headPlacement: isCab ? 'front_only' : 'none',
    couplingDirection: 'forward'
  }, idx);

  const rev = normalizeCandidateForm({
    ...norm,
    formName: `${baseForm} (逆方向)`,
    enId: `${baseEn}_R`,
    jaName: `${baseJa} (逆方向)`,
    headPlacement: isCab ? 'rear_only' : 'none',
    couplingDirection: 'reverse'
  }, idx + 1);

  return [fwd, rev];
}

// 複数形式間で enId が重複している場合（同形式の正/逆など）に一意な末尾を付与する
function ensureUniqueCandidateEnIds(forms) {
  const counts = new Map();
  for (const f of forms) {
    const key = String(f.enId || '').toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const used = new Set();
  return forms.map((f) => {
    const base = f.enId || 'Car';
    const dupCount = counts.get(base.toLowerCase()) || 0;
    let candidate = base;
    if (dupCount > 1 || used.has(candidate.toLowerCase())) {
      const dirSuffix = f.couplingDirection === 'reverse' ? '_R' : '_F';
      if (!new RegExp(`${dirSuffix}$`, 'i').test(base)) {
        candidate = `${base}${dirSuffix}`;
      }
      let seq = 2;
      while (used.has(candidate.toLowerCase())) {
        candidate = `${base}_${seq++}`;
      }
    }
    used.add(candidate.toLowerCase());
    return { ...f, enId: candidate };
  });
}

// AIから返却された形式候補JSONを解析・正規化する
export function parseVehicleSeriesResponse(
  rawText,
  catalogTemplates = [],
  { otrpDefault = true, bothEndsDefault = false, fallbackSeriesName = '' } = {}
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

  const expandedForms = [];
  rawForms.forEach((rf, idx) => {
    const norm = normalizeCandidateForm(rf, idx);
    const isCab = (norm.role === 'head' || norm.role === 'loco') && norm.headPlacement !== 'none';
    if (!isCab) {
      norm.headPlacement = 'none';
      norm.otrpReverse = false;
    } else if (otrpDefault && rf.otrpReverse === undefined) {
      norm.otrpReverse = true;
    }
    const matched = matchTemplateForCandidate(norm, catalogTemplates);
    if (matched) {
      norm.templateId = matched.id;
      norm.templateFile = matched.name;
      norm.templateRowIndex = Math.max(0, Math.min((matched.rows || 1) - 1, norm.templateRowIndex || 0));
    }

    if (!bothEndsDefault && norm.headPlacement === 'both') {
      expandedForms.push(...splitFormIntoForwardAndReverse(norm, expandedForms.length));
    } else {
      expandedForms.push(norm);
    }
  });

  const forms = reindexEnabledForms(ensureUniqueCandidateEnIds(expandedForms));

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
  bothEndsDefault = false,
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
