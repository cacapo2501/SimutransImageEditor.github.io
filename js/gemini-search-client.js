// Gemini API へ Google Search Grounding（Web検索裏付け）付きでリクエストし、非対応時は通常JSON生成へフォールバックする共通クライアント
import { DEFAULT_GEMINI_MODEL, requestDatFromGemini } from './dat-ai-service.js';

export async function requestGeminiWithSearchFallback({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  prompt,
  useSearchGrounding = true,
  temperature = 0.1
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
          generationConfig: { temperature }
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
