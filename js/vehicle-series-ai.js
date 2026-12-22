// 鉄道車両の形式名から生成AIで「描くべき形式の候補・テンプレート行数・採色ヒント」を取得するモジュール
import { extractJsonText, DEFAULT_GEMINI_MODEL } from './dat-ai-service.js';
import { requestGeminiWithSearchFallback } from './gemini-search-client.js';
import { isExcludedMaskPart } from './paint-ai-palette-service.js';
import {
  normalizeCandidateForm,
  sanitizeAsciiId,
  reindexEnabledForms,
  isCabForm,
  isMiddleCabPlacement
} from './vehicle-series-state.js';

// 指定 pakSize に合致するテンプレート候補を絞り込む（カスタムも保持）
export function filterTemplatesForPak(catalogTemplates = [], pakSize = 'pak64') {
  const target = pakSize === 'pak128' ? 'pak128' : 'pak64';
  const list = Array.isArray(catalogTemplates) ? catalogTemplates : [];
  const filtered = list.filter(t => t.sourceType === 'custom' || (t.pakSize || 'pak64') === target);
  return filtered.length > 0 ? filtered : list;
}

// カタログ中のテンプレート一覧をプロンプト用テキストへ要約する（対象 pakSize の組み込みのみ）
function summarizeTemplateCatalog(catalogTemplates = [], pakSize = 'pak64') {
  const target = pakSize === 'pak128' ? 'pak128' : 'pak64';
  return (catalogTemplates || [])
    .filter(t => t.sourceType === 'builtin' && (t.pakSize || 'pak64') === target)
    .filter(t => target === 'pak128' ? (t.layout || 'compressed') === 'compressed' : true)
    .map(t => `- ${t.name} (カテゴリ:${t.category}, 長さ:${t.length}, 行数:${t.rows}, ${t.displayLabel})`)
    .join('\n');
}

// 鉄道車両形式解析用のプロンプトを構築する
export function buildVehicleSeriesPrompt({
  seriesName,
  otrpDefault = true,
  bothEndsDefault = false,
  pakSize = 'pak64',
  catalogTemplates = []
}) {
  const targetPak = pakSize === 'pak128' ? 'pak128' : 'pak64';
  const tplList = summarizeTemplateCatalog(catalogTemplates, targetPak);
  const exampleTpl = targetPak === 'pak128'
    ? 'pak128_zairai_len80_0nowin_jre_curved_c8def.png'
    : 'zairai_len80_4door_curved.png';
  const pakSpecificNote = targetPak === 'pak128'
    ? `\n   - 【pak128 固有ルール】必ず "pak128_" 接頭辞かつ圧縮配置("_c{T}def.png")のテンプレート名を選んでください（新幹線=pak128_bullet_len{T}0_0nowin_c{T}def.png, 2階建新幹線=pak128_bullet_len{T}0_0nowin_dd_c{T}def.png, 機関車=pak128_loco_*, 路面電車=pak128_tram_*, 在来線JR東日本裾絞り=pak128_zairai_*_jre_curved_*, 国鉄/JR西等標準裾絞り=pak128_zairai_*_jnr_curved_*, 直線車体=pak128_zairai_*_0nowin_*）。出力配置の圧縮/標準はエディタ側で切替可能です。`
    : '';

  return `あなたは Simutrans アドオン開発（特に日本・海外の鉄道車両の形式構成・車両ボディテンプレート設計）の専門家です。
入力された鉄道車両の形式・系列名から、実車仕様をWeb検索等で裏付け検証したうえで、Simutrans (${targetPak}) 用テンプレート画像で【描き分けるべき形式の候補（＝テンプレート画像の行数）】と、後続のペイント採色・.dat / ja.tab 生成に引き継ぐ車両情報を JSON 形式で出力してください。

【入力された鉄道車両の形式】
${seriesName}
【対象 pak 規格】
${targetPak}

【実車調査・裏付けプロトコル（ハルシネーション厳禁・最重要）】
A. 記憶だけに頼らず、**必ず Web 検索ツール等を用いて実車の編成表・諸元表・形式解説を照合し裏付けを取ってから** JSON を作成してください。
B. まず事業者名・系列・番台区分・路線・年代を 1つに厳密特定し、"identified" と "excludedConfused" に明記してください（別番台・他路線・先行/後継形式の編成やドア数・塗装を絶対に混同しないでください）。
C. 出力する前に "consistSample" 配列へ**1号車から最終号車までの実車編成表（号車・形式記号 クハ/クモハ/モハ/サハ/サロ等・運転台の向き・中間先頭車の有無・パンタ位置・トイレ有無）**を事実に基づいて列挙し、"forms" は必ず "consistSample" と矛盾なく一致させてください。確認できない細部は創作せず "notes" に確認事実のみ記載してください。

【テンプレート行数・形式候補の生成ルール】
1. **【パターン集約 vs フル編成フォールバック（最重要）】**:
   - 全車両の外観・屋根機器・パンタ位置・トイレ・運転台・ドア数・連結向きの差異が Web 検索で明確に裏付けできた場合のみ、同一外観・同一仕様・同一連結向きの中間車を 1行へ集約し、"generationMode": "dedup"、"confidence": "high" としてください。
   - **パターン判別の精度が低い・情報が曖昧または矛盾している・複雑で誤集約の恐れがある場合（例: 複数番台混成、パンタ位置やトイレ有無が不確か、先頭/中間先頭/向きの違いが判断困難な場合）は、無理に重複集約して行を減らさず、必ず "generationMode": "full_consist"、"confidence": "low"（または "medium"）とし、"consistSample" の1号車から最終号車までの全車両を 1両＝1オブジェクト（実車の編成順そのまま）で "forms" にフル編成出力してください。**
2. 先頭車・中間先頭車・機関車および逆向き連結車両の登録ルール:
   - 先頭車 ("head")・中間先頭車 ("middle_cab")・機関車 ("loco") のみ【OTRP の反転対応（1形式で順方向と逆方向の2行テンプレート）】を基本とします（${otrpDefault ? 'role が "head" / "middle_cab" / "loco" は otrpReverse = true を基本に設定' : '必要に応じて head/middle_cab/loco に otrpReverse を設定'}）。
   - **【重要・中間先頭車の前後区分と誤分類防止】分割併合や増結用の連結面に位置する運転台付き車両・中間封じ込め先頭車（例: E233系/E231系の10号車・11号車、223系/313系/683系/115系併結面、E353系貫通型先頭車など）は、決して一般中間車 ("middle_motor"/"middle_trailer") にせず、必ず role = "middle_cab" として前後の向きを区別して登録してください！**
     - 増結・分割ユニットの先頭側（運転台が前側 / そこで編成を切って始端にできる）: headPlacement = "middle_cab_front", couplingDirection = "forward"
     - 基本・分割ユニットの後尾側（運転台が後側 / そこで編成を切って終端にできる）: headPlacement = "middle_cab_rear", couplingDirection = "reverse"
   - **【厳守】運転台のない中間車 ("middle_motor", "middle_trailer", "special") は OTRP 反転を行わないため、必ず otrpReverse = false、headPlacement = "none" にしてください。**
   - ${bothEndsDefault
     ? '【重要・1形式前後両対応】実車で同一形式の先頭車が前側（1号車）と後側（最終号車）の両方に付く可能性がある場合（例: クハ103形・クハ205形・クハ111形・私鉄の同形式制御車など）や両運転台車（例: キハ40形）は、形式候補行を前後で2件に分けず【1形式】だけ出力し、"headPlacement" を編成端片運転台なら "both"、中間先頭車の前後両用なら "middle_cab_both"、両運転台なら "double_cab" にしてください（OTRP有効時はテンプレート画像上では順・逆の2行が生成されます）。'
     : '【重要・同形式の正方向/逆方向1形式ずつ登録】実車で同一形式の車両が「正方向」と「連結方向が逆の逆方向」の両方で使われる場合（例: クハ103形・クハ205形・クハ111形等が前側(1号車)と後側(最終号車)に逆向きで連結される場合や、同一形式の中間車・中間先頭車が向きを反転して連結される場合など）は、1件にまとめず【正方向で1形式・逆方向で1形式】の計2件を別々に登録してください。正方向側は couplingDirection = "forward"（編成端先頭車なら headPlacement = "front_only", 中間先頭車なら "middle_cab_front", enId末尾 "_F", formName に "(正方向)"）、逆方向側は couplingDirection = "reverse"（編成端先頭車なら headPlacement = "rear_only", 中間先頭車なら "middle_cab_rear", enId末尾 "_R", formName に "(逆方向)"）とし、headPlacement に "both" や "middle_cab_both" は使わないでください。単行運転する両運転台車（例: キハ40形単行）のみ "double_cab" を使用可とします。'}
   - 前後や併合側で形式・設備が異なる場合（例: クハE233-0 と クハE232-0 と クハE233-500 等）も、実車通りそれぞれ別行として出力してください。
3. 各形式の "role" と "headPlacement" と "couplingDirection" の選択基準:
   - "role": "head"（編成両端の先頭車）, "middle_cab"（中間先頭車：分割併合・増結・中封じ先頭車）, "middle_motor"（運転台なし中間電動車 M/M1/M2）, "middle_trailer"（運転台なし中間付随車 T/Ts/Td）, "loco"（機関車）, "special"（特殊車）
   - "couplingDirection": "forward"（正方向連結・前向き）, "reverse"（逆方向連結・後向き）
   - "headPlacement":
     - "none": 運転台なし中間車（middle_motor / middle_trailer / special）
     - "front_only": 編成前端（前向き専用先頭車）
     - "rear_only": 編成後端（後向き専用先頭車）
     - "middle_cab_front": 中間先頭車（前向き・分割増結ユニットの先頭側。ここで編成が切れて先頭になれる）
     - "middle_cab_rear": 中間先頭車（後向き・基本/分割ユニットの後尾側。ここで編成が切れて後尾になれる）
     - "middle_cab_both": ${bothEndsDefault ? '1形式で前向き・後向きの両方に使う中間先頭車' : '原則使用不可（"middle_cab_front" と "middle_cab_rear" に分けて1形式ずつ出力）'}
     - "both": ${bothEndsDefault ? '1形式で編成の前後どちらにも連結する可能性がある片運転台先頭車' : '原則使用不可（正方向 "front_only" と逆方向 "rear_only" に分けて1形式ずつ出力）'}
     - "double_cab": 両運転台車（単行対応）
4. "templateFile" は実車の種別（新幹線/在来線/路面/機関車）・実車のドア数(1/2/3/4door)・車体長(m)・屋根形状と照合し、下記 ${targetPak} テンプレート一覧から最も近いファイル名を 1つ選んでください:${pakSpecificNote}
${tplList}
5. 後続のマスク画像採色機能のため、"liverySummary"（塗分け特徴の簡潔な説明）と "paletteColors"（車体地色・帯色・前面塗装・屋根塗装等の塗装色 4〜7色、#E7FFFF や特殊色を避けた #RRGGBB）も出力してください。ただし他番台・他路線の色を混同せず、またサッシ・窓・灯火・床下/台車の色は絶対に含めないでください。

【出力JSONスキーマ（厳守・Markdownコードブロック不要・純粋なJSONのみ）】
{
  "identified": "裏付け特定した実車仕様（例: JR東日本 E233系0番台 中央快速線 10両基本+4両付属 / H編成）",
  "excludedConfused": "混同回避のため除外した類似仕様（例: T編成固定10両、1000番台京浜東北線 等）",
  "generationMode": "dedup または full_consist（パターン判別が難しい場合は必ず full_consist）",
  "confidence": "high / medium / low",
  "pakSize": "${targetPak}",
  "consistSample": [
    "1号車: クハE233-0 (前向き先頭・4ドア)",
    "10号車: クハE232-500等 (中間先頭車・後向き middle_cab_rear)",
    "11号車: クハE233-500等 (中間先頭車・前向き middle_cab_front)"
  ],
  "seriesName": "正規化した日本語シリーズ名（例: JR東日本 E233系0番台 中央線）",
  "seriesIdAscii": "半角英数の『{会社略称}_{形式名}』（例: JRE_E233_0 / JNR_103 / JRW_223 / Tokyu_5050。末尾に _def は付けない）",
  "waytype": "track",
  "engineType": "electric",
  "liverySummary": "塗装・カラーリング特徴（例: ステンレス銀車体に中央線オレンジバーミリオン帯）",
  "summary": "形式構成・テンプレート行数の根拠（full_consist時はその理由も含め1〜2文の日本語）",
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
      "templateFile": "${exampleTpl}",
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

// 形式候補に最も合うテンプレートオブジェクトをカタログから検索する（pakSize分離・len3〜12対応）
export function matchTemplateForCandidate(candidate, catalogTemplates = [], { pakSize = null } = {}) {
  const rawList = Array.isArray(catalogTemplates) ? catalogTemplates : [];
  if (rawList.length === 0) return null;
  const list = pakSize ? filterTemplatesForPak(rawList, pakSize) : rawList;

  const targetFile = String(candidate?.templateFile || '').trim().toLowerCase();
  if (targetFile) {
    const exact = list.find(t => t.name.toLowerCase() === targetFile);
    if (exact) return exact;
    const altCmp = targetFile.replace(/_s([0-9a-c]def\.png)$/i, '_c$1');
    const exactAlt = list.find(t => t.name.toLowerCase() === altCmp);
    if (exactAlt) return exactAlt;
    const stem = targetFile.replace(/\.png$/, '');
    const partial = list.find(t => t.name.toLowerCase().includes(stem));
    if (partial) return partial;
  }

  const len = Math.max(3, Math.min(12, parseInt(candidate?.length, 10) || 8));
  const byLen = list.filter(t => t.length === len);
  const pool = byLen.length > 0 ? byLen : list;
  const preferCmp = (arr) => arr.find(t => (t.layout || 'compressed') === 'compressed') || arr[0];
  const hint = `${candidate?.templateFile || ''} ${candidate?.formName || ''} ${candidate?.jaName || ''} ${candidate?.notes || ''}`.toLowerCase();

  if (candidate?.role === 'loco' || /機関車|\bloco\b/.test(hint)) {
    const loco = preferCmp(pool.filter(t => t.category === 'loco')) || preferCmp(list.filter(t => t.category === 'loco'));
    if (loco) return loco;
  }
  if (/新幹線|bullet|shinkansen/.test(hint)) {
    if (/(?:2階|dd|ダブルデッカー|double.?deck)/i.test(hint)) {
      const dd = preferCmp(pool.filter(t => t.category === 'bullet' && /_dd_/i.test(t.name)))
        || preferCmp(list.filter(t => t.category === 'bullet' && /_dd_/i.test(t.name)));
      if (dd) return dd;
    }
    const bullet = preferCmp(pool.filter(t => t.category === 'bullet' && !/_dd_/i.test(t.name)))
      || preferCmp(list.filter(t => t.category === 'bullet' && !/_dd_/i.test(t.name)));
    if (bullet) return bullet;
  }
  if (/路面|市電|都電|\btram\b|\blrt\b/.test(hint)) {
    const tram = preferCmp(pool.filter(t => t.category === 'tram')) || preferCmp(list.filter(t => t.category === 'tram'));
    if (tram) return tram;
  }
  if (/jre_curved|jr東日本|拡幅/.test(hint)) {
    const jre = preferCmp(pool.filter(t => /jre_curved/i.test(t.name)));
    if (jre) return jre;
  }
  if (/jnr_curved|裾絞り|curved/.test(hint)) {
    const cur = preferCmp(pool.filter(t => t.category === 'zairai' && /curved/i.test(t.name)));
    if (cur) return cur;
  }
  const zairaiDoor = preferCmp(pool.filter(t => t.category === 'zairai' && /3door|4door|2door|1door/i.test(t.name)));
  const zairaiAny = preferCmp(pool.filter(t => t.category === 'zairai' && /0nowin/i.test(t.name) && !/curved/i.test(t.name)))
    || preferCmp(pool.filter(t => t.category === 'zairai'));
  return zairaiDoor || zairaiAny || preferCmp(pool) || list[0];
}

// bothEndsDefault=false 時に both 指定の形式を正方向・逆方向の2形式に分割する
function splitFormIntoForwardAndReverse(norm, idx) {
  const isMidCab = norm.role === 'middle_cab' || isMiddleCabPlacement(norm.headPlacement);
  const isCab = (norm.role === 'head' || norm.role === 'loco' || isMidCab);
  const stripDirLabel = (s) => String(s || '').replace(/\s*[（(](?:正方向|逆方向|前向き|後向き)[)）]\s*$/i, '').trim();
  const baseForm = stripDirLabel(norm.formName);
  const baseJa = stripDirLabel(norm.jaName);
  const baseEn = String(norm.enId || `Car_${idx + 1}`).replace(/_(?:F|R)$/i, '');

  const fwd = normalizeCandidateForm({
    ...norm,
    formName: `${baseForm} (正方向)`,
    enId: `${baseEn}_F`,
    jaName: `${baseJa} (正方向)`,
    headPlacement: isMidCab ? 'middle_cab_front' : (isCab ? 'front_only' : 'none'),
    couplingDirection: 'forward'
  }, idx);

  const rev = normalizeCandidateForm({
    ...norm,
    formName: `${baseForm} (逆方向)`,
    enId: `${baseEn}_R`,
    jaName: `${baseJa} (逆方向)`,
    headPlacement: isMidCab ? 'middle_cab_rear' : (isCab ? 'rear_only' : 'none'),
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
  { otrpDefault = true, bothEndsDefault = false, pakSize = 'pak64', fallbackSeriesName = '' } = {}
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

  const targetPak = (pakSize === 'pak128' || parsed?.pakSize === 'pak128') ? 'pak128' : 'pak64';
  const scopedTemplates = filterTemplatesForPak(catalogTemplates, targetPak);
  const expandedForms = [];
  rawForms.forEach((rf, idx) => {
    const norm = normalizeCandidateForm(rf, idx);
    const isCab = isCabForm(norm) && norm.headPlacement !== 'none';
    if (!isCab) {
      norm.headPlacement = 'none';
      norm.otrpReverse = false;
    } else if (otrpDefault && rf.otrpReverse === undefined) {
      norm.otrpReverse = true;
    }
    const matched = matchTemplateForCandidate(norm, scopedTemplates, { pakSize: targetPak });
    if (matched) {
      norm.templateId = matched.id;
      norm.templateFile = matched.name;
      norm.templateRowIndex = Math.max(0, Math.min((matched.rows || 1) - 1, norm.templateRowIndex || 0));
    }

    if (!bothEndsDefault && (norm.headPlacement === 'both' || norm.headPlacement === 'middle_cab_both')) {
      expandedForms.push(...splitFormIntoForwardAndReverse(norm, expandedForms.length));
    } else {
      expandedForms.push(norm);
    }
  });

  const forms = reindexEnabledForms(ensureUniqueCandidateEnIds(expandedForms));
  const confidence = ['high', 'medium', 'low'].includes(String(parsed?.confidence || '').toLowerCase())
    ? String(parsed.confidence).toLowerCase()
    : 'high';
  const generationMode = (parsed?.generationMode === 'full_consist' || confidence === 'low')
    ? 'full_consist'
    : 'dedup';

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
  const rawSeriesId = sanitizeAsciiId(parsed?.seriesIdAscii || '');
  const companyAbbr = sanitizeAsciiId(parsed?.companyAbbr || '');
  const seriesCode = sanitizeAsciiId(parsed?.seriesCode || '');
  const combinedId = (!rawSeriesId && (companyAbbr || seriesCode))
    ? sanitizeAsciiId([companyAbbr, seriesCode].filter(Boolean).join('_'))
    : rawSeriesId;
  const cleanSeriesId = (combinedId || 'RailSeries').replace(/(?:_def)+$/i, '') || 'RailSeries';
  return {
    seriesName,
    seriesIdAscii: cleanSeriesId,
    pakSize: targetPak,
    pakset: targetPak,
    generationMode,
    confidence,
    waytype: String(parsed?.waytype || 'track'),
    engineType: String(parsed?.engineType ?? 'electric'),
    identified: String(parsed?.identified || '').trim(),
    excludedConfused: String(parsed?.excludedConfused || '').trim(),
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

// Gemini API を呼び出して鉄道車両の形式候補を取得する（Web検索による実車編成・諸元裏付け付き）
export async function requestVehicleSeriesFromGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  seriesName,
  otrpDefault = true,
  bothEndsDefault = false,
  pakSize = 'pak64',
  catalogTemplates = [],
  useSearchGrounding = true
}) {
  const prompt = buildVehicleSeriesPrompt({
    seriesName,
    otrpDefault,
    bothEndsDefault,
    pakSize,
    catalogTemplates
  });
  return requestGeminiWithSearchFallback({
    apiKey,
    model,
    prompt,
    useSearchGrounding,
    temperature: 0.1
  });
}
