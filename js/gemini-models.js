// Gemini API 現行モデル定義・廃止モデル自動移行・レスポンステキスト抽出ユーティリティ (2026年12月時点)

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';

export const GEMINI_MODELS = [
  { value: 'gemini-helium', label: 'gemini-helium (最新・高速高効率推奨)' },
  { value: 'gemini-4-neon', label: 'gemini-4-neon (最新・バランス高性能)' },
  { value: 'gemini-4-carbon', label: 'gemini-4-carbon (最新・最高精度推論)' },
  { value: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen (Gemini 4 高速)' },
  { value: 'gemini-3.8-flash', label: 'gemini-3.8-flash (Flash 主力)' },
  { value: 'gemini-3.6-flash', label: 'gemini-3.6-flash (Flash 旧版)' },
  { value: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (超軽量)' }
];

// 廃止・段階終了済みの旧モデルIDから公式後継モデルへの移行マップ
const DEPRECATED_MODEL_MIGRATION = {
  'gemini-4-argon': 'gemini-4-carbon',
  'gemini-3.5-flash': 'gemini-3.8-flash',
  'gemini-3.1-pro': 'gemini-3.8-flash',
  'gemini-3.1-pro-preview': 'gemini-3.8-flash',
  'gemini-2.5-pro': 'gemini-3.8-flash',
  'gemini-2.5-flash': 'gemini-3.5-flash-lite'
};

// モデルIDを正規化し、廃止済みモデルが保存されていた場合は公式後継モデルへ自動移行する
export function normalizeGeminiModelId(rawModel) {
  const id = String(rawModel || '').trim();
  if (!id) return DEFAULT_GEMINI_MODEL;
  return DEPRECATED_MODEL_MIGRATION[id] || id;
}

// Gemini API レスポンスから思考パート (thought: true) を除外して応答本文を抽出する
export function extractGeminiCandidateText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const answerText = parts
    .filter(p => !p?.thought)
    .map(p => p?.text || '')
    .join('\n')
    .trim();
  if (answerText) return answerText;
  return parts.map(p => p?.text || '').join('\n').trim();
}
