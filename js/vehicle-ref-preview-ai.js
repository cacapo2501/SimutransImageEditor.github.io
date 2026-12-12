/**
 * 鉄道車両の「海側・山側」参考画像取得（Wikimedia Commons CORS検索・Gemini API側面仕様/参考図生成）モジュール
 */
import { extractJsonText, requestDatFromGemini, DEFAULT_GEMINI_MODEL } from './dat-ai-service.js';
import { imageElementToDataUrl } from './vehicle-ref-preview-state.js';

/** Wikimedia Commons API (origin=*) で鉄道車両写真を検索し、サムネイル一覧を返す */
export async function searchTrainPhotosWikimedia(query, limit = 12) {
  const q = String(query || '').trim();
  if (!q) return [];
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${q} train OR rail OR 電車 OR 気動車 OR 客車 OR 機関車`,
    gsrlimit: String(Math.min(20, Math.max(4, limit))),
    prop: 'imageinfo',
    iiprop: 'url|mime|size',
    iiurlwidth: '640'
  });

  const resp = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
  if (!resp.ok) {
    throw new Error(`Wikimedia検索に失敗しました (HTTP ${resp.status})`);
  }
  const data = await resp.json();
  const pages = Object.values(data?.query?.pages || {});
  return pages
    .map((p) => {
      const info = p?.imageinfo?.[0];
      if (!info || !/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) return null;
      return {
        title: String(p.title || '').replace(/^File:/i, ''),
        thumbUrl: info.thumburl || info.url,
        fullUrl: info.url,
        width: info.width || 0,
        height: info.height || 0
      };
    })
    .filter(Boolean)
    .slice(0, limit);
}

/** 外部CORS対応URLの画像をCanvas経由でプロジェクト保存可能なDataURLへ変換する */
export function fetchCorsImageAsDataUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        resolve(imageElementToDataUrl(img));
      } catch (err) {
        reject(new Error('外部画像のCORS変換に失敗しました: ' + (err.message || err)));
      }
    };
    img.onerror = () => reject(new Error('画像の読み込みに失敗しました（CORS非対応またはURL無効）。'));
    img.src = url;
  });
}

/** 1両分の側面スペックJSONを分かりやすい側面リファレンス画像(DataURL)に描画する */
export function renderSideDiagramToDataUrl(spec, sideLabel, carLabel) {
  const W = 680;
  const H = 176;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // 背景とヘッダラベル
  ctx.fillStyle = '#151922';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = sideLabel.includes('海') ? '#1e40af' : '#166534';
  ctx.fillRect(10, 8, 56, 20);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(sideLabel, 17, 22);

  ctx.fillStyle = '#d1d5db';
  ctx.font = '12px sans-serif';
  const dirText = spec.facing === 'right' ? '← 後位 ｜ 先頭(前) →' : '← 先頭(前) ｜ 後位 →';
  ctx.fillText(`${carLabel}   ${dirText}`, 74, 22);

  // 車体矩形・屋根
  const bx = 26;
  const by = 48;
  const bw = W - 52;
  const bh = 88;

  ctx.fillStyle = spec.roofColor || '#7a8088';
  ctx.fillRect(bx, by - 9, bw, 9);

  // 屋上機器（パンタグラフ・クーラー等）
  (spec.roofEquip || []).forEach((eq) => {
    const ex = bx + Math.round((eq.xPct ?? 0.5) * bw);
    const ew = Math.max(18, Math.round((eq.wPct ?? 0.08) * bw));
    if (eq.type === 'panto') {
      ctx.strokeStyle = '#e5e7eb';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex - ew * 0.3, by - 9);
      ctx.lineTo(ex, by - 22);
      ctx.lineTo(ex + ew * 0.3, by - 9);
      ctx.moveTo(ex - ew * 0.4, by - 22);
      ctx.lineTo(ex + ew * 0.4, by - 22);
      ctx.stroke();
    } else {
      ctx.fillStyle = eq.color || '#b4bcc6';
      ctx.fillRect(ex - Math.round(ew / 2), by - 16, ew, 7);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.strokeRect(ex - Math.round(ew / 2), by - 16, ew, 7);
    }
  });

  // 車体ベース塗色
  ctx.fillStyle = spec.bodyColor || '#c8ced4';
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bx, by, bw, bh);

  // 帯・塗分けライン
  (spec.stripes || []).forEach((st) => {
    const sy = by + Math.round((st.yPct ?? 0.55) * bh);
    const sh = Math.max(3, Math.round((st.hPct ?? 0.12) * bh));
    ctx.fillStyle = st.color || '#f15a22';
    ctx.fillRect(bx, sy, bw, sh);
  });

  // 窓
  (spec.windows || []).forEach((win) => {
    const wx = bx + Math.round((win.xPct ?? 0.1) * bw);
    const ww = Math.max(10, Math.round((win.wPct ?? 0.06) * bw));
    const wy = by + Math.round((win.yPct ?? 0.18) * bh);
    const wh = Math.max(12, Math.round((win.hPct ?? 0.34) * bh));
    ctx.fillStyle = '#334155';
    ctx.fillRect(wx, wy, ww, wh);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.strokeRect(wx, wy, ww, wh);
  });

  // 扉
  (spec.doors || []).forEach((door) => {
    const dx = bx + Math.round((door.xPct ?? 0.2) * bw);
    const dw = Math.max(16, Math.round((door.wPct ?? 0.055) * bw));
    ctx.fillStyle = door.color || '#94a3b8';
    ctx.fillRect(dx, by + 6, dw, bh - 6);
    ctx.strokeStyle = '#1e293b';
    ctx.strokeRect(dx, by + 6, dw, bh - 6);
    ctx.fillStyle = '#475569';
    ctx.fillRect(dx + 3, by + 12, dw - 6, Math.round(bh * 0.35));
  });

  // 床下・台車目安
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(bx + 20, by + bh, 72, 16);
  ctx.fillRect(bx + bw - 92, by + bh, 72, 16);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(bx + 120, by + bh, bw - 240, 12);

  // 特徴注記
  ctx.fillStyle = '#fde68a';
  ctx.font = '11px sans-serif';
  ctx.fillText(String(spec.featuresText || '').slice(0, 72), 14, H - 8);
  return c.toDataURL('image/png');
}

/** Gemini API に1両の海側/山側外観差・配置JSONを生成させて参考画像ペアを構築する */
export async function generateAiSideReferencePair({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  seriesName,
  form,
  liverySummary = '',
  paletteColors = []
}) {
  const palDesc = (paletteColors || []).map(c => `${c.role || ''}:${c.hex}`).join(', ');
  const prompt = `あなたは日本の鉄道車両設計・外観資料の専門家です。
次の車両1両について、「海側（進行左／3・4位等）」と「山側（進行右／1・2位等）」の側面レイアウト（帯・窓・扉・パンタ/クーラー・トイレ窓無・行先LED・機器差）を JSON で出力してください。

【系列名】${seriesName || form?.jaName || '鉄道車両'}
【対象形式（1両）】${form?.formName || '車両'} (${form?.notes || ''})
【塗装情報】${liverySummary || palDesc || '実車仕様に準拠'}

【出力JSONスキーマ（厳守・純粋なJSONのみ）】
{
  "seaNote": "海側の外観特徴・山側との違い（日本語1文）",
  "mountainNote": "山側の外観特徴・海側との違い（日本語1文）",
  "sea": {
    "facing": "left",
    "bodyColor": "#C8CED4",
    "roofColor": "#7B828A",
    "stripes": [{ "yPct": 0.56, "hPct": 0.14, "color": "#F15A22" }],
    "doors": [{ "xPct": 0.16, "wPct": 0.055, "color": "#B0B8C0" }],
    "windows": [{ "xPct": 0.24, "wPct": 0.12, "yPct": 0.18, "hPct": 0.34 }],
    "roofEquip": [{ "xPct": 0.5, "wPct": 0.18, "type": "ac" }],
    "featuresText": "海側: 特徴メモ"
  },
  "mountain": {
    "facing": "right",
    "bodyColor": "#C8CED4",
    "roofColor": "#7B828A",
    "stripes": [{ "yPct": 0.56, "hPct": 0.14, "color": "#F15A22" }],
    "doors": [{ "xPct": 0.16, "wPct": 0.055, "color": "#B0B8C0" }],
    "windows": [{ "xPct": 0.24, "wPct": 0.12, "yPct": 0.18, "hPct": 0.34 }],
    "roofEquip": [{ "xPct": 0.5, "wPct": 0.18, "type": "ac" }],
    "featuresText": "山側: 特徴メモ"
  }
}`;

  const rawText = await requestDatFromGemini({ apiKey, model, prompt });
  const parsed = JSON.parse(extractJsonText(rawText));
  const label = form?.formName || seriesName || '車両';
  const seaSpec = parsed.sea || {};
  const mtnSpec = parsed.mountain || seaSpec;
  return {
    seaDataUrl: renderSideDiagramToDataUrl(seaSpec, '🌊 海側', label),
    mountainDataUrl: renderSideDiagramToDataUrl({ ...mtnSpec, facing: mtnSpec.facing || 'right' }, '⛰️ 山側', label),
    seaNote: String(parsed.seaNote || seaSpec.featuresText || '').trim(),
    mountainNote: String(parsed.mountainNote || mtnSpec.featuresText || '').trim()
  };
}

/** 形式候補・パレット情報から既定の1両分 海側/山側 リファレンス画像を生成する */
export function buildDefaultSidePairFromForm(seriesState, form, rowIdx = 0) {
  const pals = seriesState?.paletteColors || [];
  const findCol = (re, fb) => pals.find(c => re.test(`${c.role || ''} ${c.note || ''}`))?.hex || fb;
  const bodyColor = findCol(/地色|車体|ベース|基本|銀|青|白|鋼/, pals[0]?.hex || '#C8CED4');
  const stripeColor = findCol(/帯|ライン|ストライプ|accent/, pals[1]?.hex || '#3B82F6');
  const roofColor = findCol(/屋根|ルーフ/, '#7B828A');

  const doorM = String(form?.templateFile || '').match(/(\d+)door/i);
  const doorCount = doorM ? Math.max(1, Math.min(5, parseInt(doorM[1], 10))) : (form?.role === 'loco' ? 2 : 3);
  const doors = Array.from({ length: doorCount }, (_, i) => ({
    xPct: (i + 0.7) / (doorCount + 0.4),
    wPct: 0.055,
    color: '#B0B8C0'
  }));
  const windows = Array.from({ length: Math.max(2, doorCount + 1) }, (_, i) => ({
    xPct: (i + 0.25) / (doorCount + 1.2),
    wPct: 0.11,
    yPct: 0.2,
    hPct: 0.34
  }));
  const hasPanto = /パンタ|panto|M車|電動/i.test(`${form?.formName || ''} ${form?.notes || ''}`) || form?.role === 'middle_motor' || form?.role === 'loco';
  const roofEquip = hasPanto
    ? [{ xPct: 0.22, wPct: 0.09, type: 'panto' }, { xPct: 0.56, wPct: 0.2, type: 'ac' }]
    : [{ xPct: 0.5, wPct: 0.22, type: 'ac' }];

  const seriesLabel = seriesState?.seriesName || '';
  const formLabel = form?.formName || `${rowIdx + 1}両目`;
  const title = `${seriesLabel} ${formLabel}`.trim();
  const baseSeaNote = form?.seaNote || `${seriesState?.liverySummary || form?.notes || '実車写真のドラッグ/📂/🔍Wikimedia検索で差替可能'}`;
  const baseMtnNote = form?.mountainNote || `${seriesState?.liverySummary || form?.notes || '山側固有装備(機器箱/窓位置等)を写真やAIで参照'}`;

  const seaSpec = { facing: 'left', bodyColor, roofColor, stripes: [{ yPct: 0.56, hPct: 0.13, color: stripeColor }], doors, windows, roofEquip, featuresText: `海側: ${baseSeaNote}` };
  const mtnSpec = { ...seaSpec, facing: 'right', featuresText: `山側: ${baseMtnNote}` };

  return {
    seaDataUrl: renderSideDiagramToDataUrl(seaSpec, '🌊 海側', title),
    mountainDataUrl: renderSideDiagramToDataUrl(mtnSpec, '⛰️ 山側', title),
    seaNote: baseSeaNote,
    mountainNote: baseMtnNote
  };
}

/** AIテンプレート適用時に未設定行へ海側/山側の参考プレビュー図を初期シードする */
export function seedDefaultPreviewsFromSeries(refMgr, { overwrite = false } = {}) {
  if (!refMgr || !refMgr.app) return 0;
  refMgr.syncRowsFromApp();
  const seriesState = refMgr.app.vehicleSeriesState;
  const enabledForms = (seriesState?.forms || []).filter(f => f.enabled !== false);
  if (!enabledForms.length) return 0;

  let seeded = 0;
  enabledForms.forEach((form, idx) => {
    const item = refMgr.ensureItem(idx);
    if (!overwrite && item.seaDataUrl && item.mountainDataUrl) return;
    const pair = buildDefaultSidePairFromForm(seriesState, form, idx);
    if (overwrite || !item.seaDataUrl) item.seaDataUrl = pair.seaDataUrl;
    if (overwrite || !item.mountainDataUrl) item.mountainDataUrl = pair.mountainDataUrl;
    if (!item.seaNote) item.seaNote = pair.seaNote;
    if (!item.mountainNote) item.mountainNote = pair.mountainNote;
    seeded++;
  });
  if (seeded > 0) refMgr.onChanged?.();
  return seeded;
}
