/**
 * 鉄道車両の「海側・山側」参考画像取得（Wikimedia Commons CORS検索・Gemini API側面仕様/参考図生成）モジュール
 */
import { extractJsonText, requestDatFromGemini, DEFAULT_GEMINI_MODEL } from './dat-ai-service.js';
import { imageElementToDataUrl } from './vehicle-ref-preview-state.js';
import { getExpandedRowEntries } from './vehicle-series-state.js';
import {
  buildNonOverlappingWindows,
  sanitizeWindowsAgainstDoors,
  renderSideDiagramToDataUrl
} from './vehicle-ref-diagram-render.js';

export { renderSideDiagramToDataUrl };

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
  if (!resp.ok) throw new Error(`Wikimedia検索に失敗しました (HTTP ${resp.status})`);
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
次の車両1両について、「海側（左=先頭/前向き）」と「山側（右=先頭/前向き反転）」の側面レイアウトを JSON で出力してください。
※ 窓(windows)は必ず隣接する扉(doors)の間隙にのみ配置し、扉範囲 [xPct .. xPct+wPct] と重ならないよう列挙してください。全扉・全窓を省略せず配列に入れてください。

【系列名】${seriesName || form?.jaName || '鉄道車両'}
【対象形式（1両）】${form?.formName || '車両'} (役割:${form?.role || ''}, 区分:${form?.headPlacement || ''}, ${form?.notes || ''})
【塗装情報】${liverySummary || palDesc || '実車仕様に準拠'}

【出力JSONスキーマ（厳守・純粋なJSONのみ）】
{
  "seaNote": "海側の外観特徴・山側との違い（日本語1文）",
  "mountainNote": "山側の外観特徴・海側との違い（日本語1文）",
  "sea": {
    "facing": "left",
    "cabEnd": "front",
    "bodyColor": "#C8CED4",
    "roofColor": "#7B828A",
    "stripes": [{ "yPct": 0.56, "hPct": 0.14, "color": "#F15A22" }],
    "doors": [{ "xPct": 0.18, "wPct": 0.055, "color": "#B0B8C0" }],
    "windows": [{ "xPct": 0.25, "wPct": 0.12, "yPct": 0.19, "hPct": 0.34 }],
    "roofEquip": [{ "xPct": 0.5, "wPct": 0.18, "type": "ac" }],
    "featuresText": "海側: 特徴メモ"
  },
  "mountain": {
    "facing": "right",
    "cabEnd": "front",
    "bodyColor": "#C8CED4",
    "roofColor": "#7B828A",
    "stripes": [{ "yPct": 0.56, "hPct": 0.14, "color": "#F15A22" }],
    "doors": [{ "xPct": 0.18, "wPct": 0.055, "color": "#B0B8C0" }],
    "windows": [{ "xPct": 0.25, "wPct": 0.12, "yPct": 0.19, "hPct": 0.34 }],
    "roofEquip": [{ "xPct": 0.5, "wPct": 0.18, "type": "ac" }],
    "featuresText": "山側: 特徴メモ"
  }
}`;

  const rawText = await requestDatFromGemini({ apiKey, model, prompt });
  const parsed = JSON.parse(extractJsonText(rawText));
  const label = form?.formName || seriesName || '車両';
  const seaSpec = { ...(parsed.sea || {}), facing: 'left' };
  const mtnSpec = { ...(parsed.mountain || seaSpec), facing: 'right' };
  seaSpec.windows = sanitizeWindowsAgainstDoors(seaSpec.windows, seaSpec.doors);
  mtnSpec.windows = sanitizeWindowsAgainstDoors(mtnSpec.windows, mtnSpec.doors);

  return {
    seaDataUrl: renderSideDiagramToDataUrl(seaSpec, '🌊 海側', label),
    mountainDataUrl: renderSideDiagramToDataUrl(mtnSpec, '⛰️ 山側', label),
    seaNote: String(parsed.seaNote || seaSpec.featuresText || '').trim(),
    mountainNote: String(parsed.mountainNote || mtnSpec.featuresText || '').trim()
  };
}

/** 形式候補・テンプレート種別・パレット情報から車種ごとの1両分 海側/山側 リファレンス画像を生成する */
export function buildDefaultSidePairFromForm(seriesState, form, rowIdx = 0) {
  const pals = seriesState?.paletteColors || [];
  const findCol = (re, fb) => pals.find(c => re.test(`${c.role || ''} ${c.note || ''}`))?.hex || fb;
  const bodyColor = findCol(/地色|車体|ベース|基本|銀|青|白|鋼|クリーム|朱/, pals[0]?.hex || '#C8CED4');
  const stripeColor = findCol(/帯|ライン|ストライプ|accent/, pals[1]?.hex || '#3B82F6');
  const roofColor = findCol(/屋根|ルーフ/, '#7B828A');

  const tpl = String(form?.templateFile || '').toLowerCase();
  const textAll = `${seriesState?.seriesName || ''} ${form?.formName || ''} ${form?.jaName || ''} ${form?.notes || ''}`;
  const isBullet = tpl.includes('bullet') || /新幹線|shinkansen|はやぶさ|のぞみ|こだま|かがやき|こまち|つばさ/i.test(textAll);
  const isDoubleDeck = tpl.includes('dd') || /2階|ダブルデッカ|サロE|スロ|二階/i.test(textAll);
  const isLoco = form?.role === 'loco' || tpl.includes('loco');
  const isExpress = tpl.includes('exp') || tpl.includes('1door') || isBullet ||
    /特急|急行|express|limited|グリーン|ライナー|あずさ|ひたち|サンダーバード|しらさぎ|踊り子|しなの|485系|183系|185系|189系|251系|255系|E257系|E353系|E657系|681系|683系|381系|383系|キハ183|キハ281|キハ283|キハ261/i.test(textAll);

  // 運転台位置（先頭/後尾/両運転台/中間車）
  let cabEnd = 'none';
  if (isLoco || form?.headPlacement === 'double_cab') cabEnd = 'both';
  else if (form?.headPlacement === 'rear_only') cabEnd = 'rear';
  else if (form?.role === 'head' || form?.headPlacement === 'front_only' || form?.headPlacement === 'both') cabEnd = 'front';

  const passStart = (cabEnd === 'front' || cabEnd === 'both') ? 0.105 : 0.02;
  const passEnd = (cabEnd === 'rear' || cabEnd === 'both') ? 0.895 : 0.98;
  const doorM = tpl.match(/(\d+)door/i);
  const doorCount = isLoco ? 2 : (doorM ? Math.max(1, Math.min(4, parseInt(doorM[1], 10))) : (isBullet ? 2 : 3));
  const doorW = isLoco ? 0.045 : (isBullet || isExpress ? 0.046 : 0.056);

  // 乗客ドアを車体区間内に等間隔・非重畳で配置（特急型は車端部デッキ配置）
  const doors = [];
  if (doorCount === 1) {
    const d1x = (cabEnd === 'front') ? (passEnd - 0.02 - doorW) : (passStart + 0.02);
    doors.push({ xPct: d1x, wPct: doorW, color: '#A8B2BE' });
  } else if ((isBullet || isExpress) && doorCount === 2) {
    doors.push({ xPct: passStart + 0.015, wPct: doorW, color: '#A8B2BE' });
    doors.push({ xPct: passEnd - 0.015 - doorW, wPct: doorW, color: '#A8B2BE' });
  } else {
    const span = passEnd - passStart;
    for (let i = 0; i < doorCount; i++) {
      const center = passStart + span * ((i + 0.5) / doorCount);
      doors.push({ xPct: Math.max(passStart + 0.01, Math.min(passEnd - doorW - 0.01, center - doorW * 0.5)), wPct: doorW, color: '#A8B2BE' });
    }
  }

  const style = isLoco ? 'loco' : (isBullet ? 'bullet' : (isExpress ? 'express' : (/curved/i.test(tpl) ? 'commuter' : 'suburban')));
  const hasToilet = /トイレ|化粧室|WC|1号車|サハ|クハ/i.test(textAll) && (isBullet || isExpress || isDoubleDeck);

  // 屋根上機器：2個パンタ・1個パンタ・パンタ無しを形式と注記で区別
  const noPantoExplicit = /パンタ(?:無|なし|無しの|非装備)/i.test(textAll);
  const hasTwoPanto = !noPantoExplicit && (/2基|2パン|ダブルパンタ|Wパンタ|両パン/i.test(textAll) || isLoco);
  const hasOnePanto = !noPantoExplicit && !hasTwoPanto && (/パンタ|panto|クモハ|モハ|電動/i.test(textAll) || form?.role === 'middle_motor');
  const roofEquip = [];
  if (hasTwoPanto) {
    roofEquip.push({ xPct: 0.19, wPct: 0.08, type: 'panto' }, { xPct: 0.50, wPct: 0.20, type: 'ac' }, { xPct: 0.81, wPct: 0.08, type: 'panto' });
  } else if (hasOnePanto) {
    roofEquip.push({ xPct: 0.22, wPct: 0.08, type: 'panto' }, { xPct: 0.56, wPct: 0.22, type: 'ac' });
  } else if (cabEnd === 'front' || cabEnd === 'both') {
    roofEquip.push({ xPct: 0.14, wPct: 0.02, type: 'antenna' }, { xPct: 0.54, wPct: 0.24, type: 'ac' });
  } else {
    roofEquip.push({ xPct: 0.34, wPct: 0.20, type: 'ac' }, { xPct: 0.68, wPct: 0.20, type: 'ac' });
  }

  // 海側・山側それぞれの窓・床下機器・表記バッジを構築（扉と絶対非重複）
  const seaWindows = buildNonOverlappingWindows(doors, passStart, passEnd, { style, isDoubleDeck, toiletEnd: 'none' });
  const mtnWindows = buildNonOverlappingWindows(doors, passStart, passEnd, { style, isDoubleDeck, toiletEnd: hasToilet ? 'rear' : 'none' });

  const isMotor = Boolean(form?.isMotor || hasOnePanto || hasTwoPanto);
  const seaUnderfloor = isMotor
    ? [{ xPct: 0.24, wPct: 0.18, hPx: 14, color: '#1e293b' }, { xPct: 0.45, wPct: 0.22, hPx: 15, color: '#0f172a' }, { xPct: 0.70, wPct: 0.08, hPx: 11, color: '#334155' }]
    : [{ xPct: 0.28, wPct: 0.12, hPx: 10, color: '#334155' }, { xPct: 0.54, wPct: 0.16, hPx: 12, color: '#1e293b' }];
  const mtnUnderfloor = isMotor
    ? [{ xPct: 0.23, wPct: 0.14, hPx: 13, color: '#334155' }, { xPct: 0.41, wPct: 0.24, hPx: 15, color: '#1e293b' }, { xPct: 0.68, wPct: 0.10, hPx: 12, color: '#0f172a' }]
    : [{ xPct: 0.34, wPct: 0.18, hPx: 11, color: '#1e293b' }, { xPct: 0.62, wPct: 0.11, hPx: 10, color: '#334155' }];

  const roleTag = isLoco ? '機関車' : (isDoubleDeck ? '2階建' : (isMotor ? (hasTwoPanto ? 'M車(2パンタ)' : 'M車(1パンタ)') : (cabEnd !== 'none' ? '先頭制御車' : '付随T車')));
  const defaultSeaNote = form?.seaNote || `${roleTag}・${doorCount}扉 | ${seriesState?.liverySummary || form?.notes || '実車写真の📂読込・🔍Wikimedia検索で差替可'}`;
  const defaultMtnNote = form?.mountainNote || `${roleTag}・山側表示 | ${hasToilet ? 'トイレ側窓無 ' : ''}${form?.notes || '床下・屋根機器の左右配置差を参照'}`;

  const stripes = isDoubleDeck
    ? [{ yPct: 0.43, hPct: 0.09, color: stripeColor }, { yPct: 0.86, hPct: 0.09, color: stripeColor }]
    : [{ yPct: 0.57, hPct: 0.13, color: stripeColor }, ...(isLoco ? [{ yPct: 0.18, hPct: 0.06, color: stripeColor }] : [])];

  const title = `${seriesState?.seriesName || ''} ${form?.formName || `${rowIdx + 1}両目`}`.trim();
  const seaSpec = {
    facing: 'left', cabEnd, bodyColor, roofColor, stripes, doors, windows: seaWindows, roofEquip,
    underfloorBoxes: seaUnderfloor,
    badges: [{ xPct: 0.47, wPct: 0.055, yPct: 0.07, hPct: 0.06, color: '#090d16' }],
    featuresText: `海側: ${defaultSeaNote}`
  };
  const mtnSpec = {
    facing: 'right', cabEnd, bodyColor, roofColor, stripes, doors, windows: mtnWindows, roofEquip,
    underfloorBoxes: mtnUnderfloor,
    badges: [{ xPct: 0.30, wPct: 0.045, yPct: 0.07, hPct: 0.06, color: '#090d16' }, { xPct: 0.78, wPct: 0.03, yPct: 0.72, hPct: 0.10, color: '#22c55e' }],
    featuresText: `山側: ${defaultMtnNote}`
  };

  return {
    seaDataUrl: renderSideDiagramToDataUrl(seaSpec, '🌊 海側', title),
    mountainDataUrl: renderSideDiagramToDataUrl(mtnSpec, '⛰️ 山側', title),
    seaNote: defaultSeaNote,
    mountainNote: defaultMtnNote
  };
}

/** AIテンプレート適用時に未設定行へ海側/山側の参考プレビュー図を初期シードする */
export function seedDefaultPreviewsFromSeries(refMgr, { overwrite = false } = {}) {
  if (!refMgr || !refMgr.app) return 0;
  refMgr.syncRowsFromApp();
  const seriesState = refMgr.app.vehicleSeriesState;
  const expanded = getExpandedRowEntries(seriesState?.forms || []);
  if (!expanded.length) return 0;

  let seeded = 0;
  expanded.forEach((entry) => {
    const idx = entry.rowIndex;
    const item = refMgr.ensureItem(idx);
    if (!overwrite && item.seaDataUrl && item.mountainDataUrl) return;
    const pair = buildDefaultSidePairFromForm(seriesState, entry.form, idx);
    // OTRP逆方向行は順方向と逆の案内（先頭向き反転目安）を維持
    if (overwrite || !item.seaDataUrl) item.seaDataUrl = entry.isReverseRow ? pair.mountainDataUrl : pair.seaDataUrl;
    if (overwrite || !item.mountainDataUrl) item.mountainDataUrl = entry.isReverseRow ? pair.seaDataUrl : pair.mountainDataUrl;
    if (!item.seaNote) item.seaNote = entry.isReverseRow ? `[逆方向/OTRP] ${pair.seaNote}` : pair.seaNote;
    if (!item.mountainNote) item.mountainNote = entry.isReverseRow ? `[逆方向/OTRP] ${pair.mountainNote}` : pair.mountainNote;
    seeded++;
  });
  if (seeded > 0) refMgr.onChanged?.();
  return seeded;
}
