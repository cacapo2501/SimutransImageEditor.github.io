// ペイント画像作成時の生成AI採色取得プロンプト・JSON解析・特殊色回避モジュール
import { extractJsonText } from './dat-ai-service.js';
import { hexToInt, hexToRgb, rgbToHex, normalizeColorHex } from './color-utils.js';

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

// 採色取得用プロンプトを構築する
export function buildAiPalettePrompt({
  subject,
  purpose = 'mask',
  countRange = '6-8',
  hint = ''
}) {
  const purposeDesc = purpose === 'mask'
    ? 'Simutransアドオンの「ペイント画像（マスク画像）」用です。グレースケールのベース画像に各マスク色を乗算合成して最終色を出すため、やや鮮やかかつ視認性の高い実車・実物の塗分け用カラー（車体地色・帯色・屋根・クーラー・前面・スカート・床下・窓枠等）を提案してください。'
    : 'Simutransアドオンの「ベース画像」用です。ドット絵で直接描画・陰影付けを行うための代表的な基本色・明暗色を提案してください。';

  return `あなたは Simutrans アドオン開発および鉄道車両・建築カラーリングの専門家です。
以下の対象について、ドット絵・ペイント画像制作時にそのまま使えるカラーパレット（採色）を JSON 形式で提案してください。

【対象】
${subject}

【補足・特徴】
${hint || '(特になし)'}

【用途と制約】
- ${purposeDesc}
- 取得色数の目安: ${countRange} 色
- 【重要】Simutransの背景透過色 #E7FFFF および夜間発光特殊色（#FFFF53, #FF211D, #01DD01, #0101FF, #57656F, #4D4D4D, #6B6B6B, #9B9B9B, #B3B3B3, #C9C9C9, #DFDFDF 等）は絶対に出力しないでください。
- 類似しすぎる色ばかりにせず、塗り分け部位ごとに役割が明確な #RRGGBB 形式で返してください。

【出力JSONスキーマ（厳守・Markdown不要・純粋なJSONのみ）】
{
  "summary": "全体のカラーリング説明（1文）",
  "liverySummary": "塗分け特徴の簡潔な要約",
  "colors": [
    {
      "hex": "#RRGGBB",
      "role": "部位・役割名（例: 車体帯 オレンジバーミリオン）",
      "note": "塗る箇所や乗算時のワンポイント"
    }
  ]
}`;
}

// AI返却JSONを解析して色リストを正規化する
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
  rawColors.forEach((c, idx) => {
    const rawHex = typeof c === 'string' ? c : c?.hex;
    const safe = resolveSafePaletteHex(rawHex, { avoidSpecial, specialColors });
    if (!safe || seen.has(safe.hex)) return;
    seen.add(safe.hex);
    items.push({
      hex: safe.hex,
      adjusted: safe.adjusted,
      checked: true,
      role: String(c?.role || c?.label || `色 ${idx + 1}`).trim(),
      note: String(c?.note || '').trim()
    });
  });

  if (items.length === 0) {
    throw new Error('有効な #RRGGBB カラーコードが含まれていませんでした。');
  }

  return {
    summary: String(parsed?.summary || `${items.length}色の採色を取得しました`).trim(),
    liverySummary: String(parsed?.liverySummary || '').trim(),
    items
  };
}
