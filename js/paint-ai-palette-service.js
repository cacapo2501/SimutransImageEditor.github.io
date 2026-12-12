// マスク画像編集専用：生成AI採色プロンプト・Google検索照合・他形式混同防止・不要部位除外モジュール
import { extractJsonText, requestDatFromGemini, DEFAULT_GEMINI_MODEL } from './dat-ai-service.js';
import { hexToInt, hexToRgb, rgbToHex, normalizeColorHex } from './color-utils.js';

// サッシ・窓・灯火・床下などマスク採色から除外すべき部位かを判定する
export function isExcludedMaskPart(role = '', note = '') {
  const roleStr = String(role || '').trim();
  const combined = `${roleStr} ${String(note || '').trim()}`;
  const target = roleStr || combined;

  // 窓周りの「帯・塗装」は車体塗装として残す
  const isBodyStripe = /(?:帯|ラインカラー|ストライプ|幕板|腰板|窓周り)/.test(roleStr)
    && !/(?:窓枠|サッシ|窓ガラス|方向幕|行先表示)/.test(roleStr);
  if (isBodyStripe) return false;

  // サッシ・窓ガラス・窓本体
  if (/(?:サッシ|窓|ガラス|sash|window|glazing)/i.test(target)) {
    return true;
  }

  // 灯火類・表示器（「ライトブルー」等の明度形容詞は除外しない）
  if (/(?:前照灯|尾灯|標識灯|通過表示灯|灯火|灯具|ヘッドライト|テールライト|フォグランプ|方向幕|行先表示|種別表示|ヘッドマーク照明|headlight|taillight|marker\s*light)/i.test(target)) {
    return true;
  }

  // 床下・台車・連結器・足回り
  if (/(?:床下|台車|台枠|連結器|ジャンパ|排障器|スノープラウ|車輪|軸箱|bogie|underframe|undercarriage|coupler)/i.test(target)) {
    return true;
  }

  return false;
}

// SpecialColor や #E7FFFF と衝突しない安全な色へ補正する
export function resolveSafePaletteHex(rawHex, { avoidSpecial = true, specialColors = null } = {}) {
  const norm = normalizeColorHex(rawHex);
  if (!norm) return null;
  const rgb6 = norm.slice(0, 7);
  if (!avoidSpecial) return { hex: rgb6, adjusted: false };

  const specialInts = new Set([0xE7FFFF]);
  if (specialColors) {
    specialColors.forEach(c => specialInts.add(hexToInt(c)));
  }

  let [r, g, b] = hexToRgb(rgb6);
  let rgbInt = (r << 16) | (g << 8) | b;
  let adjusted = false;
  let guard = 0;
  while (specialInts.has(rgbInt) && guard < 12) {
    r = r > 0 ? r - 1 : r + 1;
    rgbInt = (r << 16) | (g << 8) | b;
    adjusted = true;
    guard++;
  }
  return { hex: rgbToHex(r, g, b), adjusted };
}

// マスク画像用・他形式混同防止プロンプトを構築する
export function buildAiPalettePrompt({
  subject,
  disambig = '',
  countRange = '5-7',
  hint = ''
}) {
  return `あなたは日本の鉄道・交通車両カラーリングおよび Simutrans アドオン開発（マスク画像による塗装乗算）の専門家です。
以下の対象車両について、**マスク画像（ペイント画像）の塗り分け専用のカラーパレット**を厳密に調査・照合して JSON 形式で出力してください。

【対象形式】
${subject}

【路線・番台・塗装バリエーション指定】
${disambig || '(形式名から一意特定、または最も代表的な仕様を特定)'}

【補足・特徴】
${hint || '(特になし)'}

【他形式・他番台・他路線の色混同防止ルール（最重要・厳守）】
1. まず最初に「事業者名」「系列・形式」「番台区分」「路線・地域」「塗装名/時代」を **1つの実車仕様に厳密特定** してください。
2. 同一系列・類似形式であっても、**別の番台・別の路線・別の塗装バリエーション・先行/後継形式の色を絶対に混ぜないでください**（例: E233系0番台中央線に1000番台京浜東北線や3000番台東海道線の色を混ぜない、103系オレンジに山手線ウグイスを混ぜない、485系国鉄色に上沼垂色を混ぜない 等）。
3. 特定した実車仕様と、混同を避けるため除外した類似形式・別番台・別路線の例を "identified" と "excludedConfused" に必ず明記してください。
4. 記憶に曖昧さがある場合は Web 検索ツール等で実車の公式塗装・帯色・屋根色を照合してから確定してください。

【抽出対象と抽出不要部位（厳守）】
- これは Simutrans の「マスク画像（グレースケールベースに乗算して車体塗装を出す画像）」専用です。**車体地色・帯色・幕板/腰板色・前面塗装・屋根塗装・クーラー/屋上塗色・ドア塗装** 等、塗分け対象の塗装色のみを抽出してください（目安: ${countRange} 色）。
- **以下の部位の色はベース画像側の固定色・SpecialColor等で扱うため絶対に抽出しないでください（出力禁止）**:
  - サッシ・窓枠・窓ガラス（側窓・前面窓・ドア窓・Hゴム等）
  - 灯火類・表示器（前照灯・ヘッドライト・尾灯・テールライト・標識灯・方向幕・行先表示器）
  - 床下・足回り（床下機器・台車・連結器・車輪・スカート/排障器）
- Simutrans 背景透過色 #E7FFFF および夜間発光特殊色（#FFFF53, #FF211D, #01DD01, #0101FF, #57656F, #4D4D4D 等）は出力しないでください。

【出力JSONスキーマ（厳守・Markdownコードブロック不要・純粋なJSONのみ）】
{
  "identified": "厳密特定した対象（例: JR東日本 E233系0番台・中央快速線・オレンジバーミリオン帯）",
  "excludedConfused": "混同回避のため除外した別形式/別番台/別塗装（例: E233系1000番台京浜東北線・3000番台湘南色・201系等）",
  "summary": "全体のカラーリング説明（1文）",
  "liverySummary": "塗分け特徴の簡潔な要約",
  "colors": [
    {
      "hex": "#RRGGBB",
      "role": "塗装部位名（例: 車体帯 オレンジバーミリオン / 車体地色 ステンレス銀 / 屋根塗装）",
      "note": "実車塗装上の根拠・乗算時の補足"
    }
  ]
}`;
}

// Gemini API へ採色リクエストを送信する（Web検索照合 ON 時は Google Search Grounding を使用し、非対応モデル時は自動フォールバック）
export async function requestAiPaletteFromGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  prompt,
  useSearchGrounding = true
}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) throw new Error('Gemini API Key を入力してください。');
  const cleanModel = String(model || DEFAULT_GEMINI_MODEL).trim();

  if (useSearchGrounding) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0.1 }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const text = parts.map(p => p.text || '').join('\n').trim();
        const queries = data?.candidates?.[0]?.groundingMetadata?.webSearchQueries || [];
        if (text) {
          return { text, searchQueries: Array.isArray(queries) ? queries : [], usedSearch: true };
        }
      }
    } catch {
      // Search Grounding 非対応モデルや通信制約時は通常JSONモードへフォールバック
    }
  }

  const text = await requestDatFromGemini({ apiKey: cleanKey, model: cleanModel, prompt });
  return { text, searchQueries: [], usedSearch: false };
}

// AI返却JSONを解析し、不要部位(サッシ/窓/灯火/床下)の除外と特殊色回避を適用する
export function parseAiPaletteResponse(rawText, { avoidSpecial = true, specialColors = null } = {}) {
  const jsonStr = extractJsonText(rawText);
  let parsed;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (err) {
    throw new Error('採色AIの応答をJSONとして解析できませんでした: ' + err.message);
  }

  const rawColors = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.colors) ? parsed.colors : []);
  if (rawColors.length === 0) {
    throw new Error('有効な colors 配列が見つかりませんでした。');
  }

  const seen = new Set();
  const items = [];
  let excludedCount = 0;

  rawColors.forEach((c, idx) => {
    const role = String(c?.role || c?.label || `色 ${idx + 1}`).trim();
    const note = String(c?.note || '').trim();
    if (isExcludedMaskPart(role, note)) {
      excludedCount++;
      return;
    }

    const rawHex = typeof c === 'string' ? c : c?.hex;
    const safe = resolveSafePaletteHex(rawHex, { avoidSpecial, specialColors });
    if (!safe || seen.has(safe.hex)) return;
    seen.add(safe.hex);
    items.push({
      hex: safe.hex,
      adjusted: safe.adjusted,
      checked: true,
      role,
      note
    });
  });

  if (items.length === 0) {
    throw new Error('有効な車体・塗装色が見つかりませんでした（サッシ/窓/灯火/床下のみが返された可能性があります）。');
  }

  return {
    identified: String(parsed?.identified || '').trim(),
    excludedConfused: String(parsed?.excludedConfused || '').trim(),
    summary: String(parsed?.summary || `${items.length}色のマスク採色を取得しました`).trim(),
    liverySummary: String(parsed?.liverySummary || '').trim(),
    excludedCount,
    items
  };
}
