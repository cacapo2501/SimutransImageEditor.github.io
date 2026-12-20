// 車両同時編集の面判定（屋根・側面・正面/連結面）を「未編集テンプレート画像」基準で取得・キャッシュするモジュール
import { expandVehicleCanvas } from './vehicle-layout.js';
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { analyzeAllRegionsForRow } from './paint-vehicle-region-solver.js';
import { loadImageAsync } from './project-io.js';

function lengthToTag(len) {
  const n = Math.max(3, Math.min(12, parseInt(len, 10) || 8));
  if (n === 10) return 'A';
  if (n === 11) return 'B';
  if (n === 12) return 'C';
  return String(n);
}

// 規格・車体長・ベース名（curved有無）から基準となる未編集 0nowin テンプレートURLを返す
export function resolveUneditedTemplateUrl(layout, baseName = '') {
  if (!layout) return null;
  const pakSize = layout.pakSize === 'pak128' ? 'pak128' : 'pak64';
  const clampedLen = Math.max(3, Math.min(12, parseInt(layout.len, 10) || 8));
  const tag = lengthToTag(clampedLen);
  if (pakSize === 'pak128') {
    return `./templates/body128/pak128_zairai_len${tag}0_0nowin_c${tag}def.png`;
  }
  if (/curved/i.test(String(baseName || ''))) {
    return `./templates/body/zairai_len${tag}0_0nowin_curved_c${tag}def.png`;
  }
  return `./templates/body/zairai_len${tag}0_0nowin_c${tag}def.png`;
}

// 未編集テンプレート画像(RGBA)を1行分の領域マップへ変換する
export function buildTemplateRowMapFromCanvas(tplCanvas, layout) {
  if (!tplCanvas || !layout) return null;
  const pakSize = layout.pakSize === 'pak128' ? 'pak128' : 'pak64';
  const clampedLen = Math.max(3, Math.min(12, parseInt(layout.len, 10) || 8));
  const srcW = tplCanvas.naturalWidth || tplCanvas.width || 0;
  const srcH = tplCanvas.naturalHeight || tplCanvas.height || 0;
  if (!srcW || !srcH) return null;

  // 複数行テンプレートの場合は先頭1行目のみを抽出して未編集基準にする
  const srcLayout = detectVehicleSheetLayout(srcW, srcH, '', String(clampedLen));
  const unitH = srcLayout ? Math.min(srcH, srcLayout.rowHeight) : srcH;
  const row0 = document.createElement('canvas');
  row0.width = srcW;
  row0.height = unitH;
  const rCtx = row0.getContext('2d');
  rCtx.imageSmoothingEnabled = false;
  rCtx.drawImage(tplCanvas, 0, 0, srcW, unitH, 0, 0, srcW, unitH);

  // 編集対象が標準配置(512×64 / 1024×128)の場合はテンプレート1行も標準配置へ展開する
  const aligned = layout.layout === 'standard' && srcLayout?.layout === 'compressed'
    ? expandVehicleCanvas(row0, clampedLen, true, { pakSize })
    : row0;

  const aw = aligned.width;
  const ah = aligned.height;
  const alignedData = aligned.getContext('2d').getImageData(0, 0, aw, ah).data;
  const singleLayout = { ...layout, rows: 1 };
  return analyzeAllRegionsForRow(alignedData, aw, ah, singleLayout, 0);
}

// 同一の1行領域マップを全行へ複製した Map<rowIndex, rowMap> を構築する
function expandRowMapToAllRows(singleRowMap, rowCount) {
  const out = new Map();
  if (!singleRowMap) return out;
  const rows = Math.max(1, parseInt(rowCount, 10) || 1);
  for (let r = 0; r < rows; r++) out.set(r, singleRowMap);
  return out;
}

export class TemplateRegionMapCache {
  constructor() {
    this._cache = new Map();   // key -> singleRowMap
    this._pending = new Set(); // key
  }

  _makeKey(layout, baseName = '') {
    if (!layout) return '';
    const pak = layout.pakSize === 'pak128' ? 'pak128' : 'pak64';
    const variant = pak === 'pak64' && /curved/i.test(String(baseName || '')) ? 'curved' : 'std';
    return `${pak}:${layout.layout}:${layout.len}:${variant}`;
  }

  // 現在の編集画像に依存せず、キャッシュ済みの未編集テンプレート領域マップのみを同期返却する
  getRowMapsSync(layout, baseName = '') {
    const key = this._makeKey(layout, baseName);
    if (!key) return null;
    const single = this._cache.get(key);
    if (!single) return null;
    return expandRowMapToAllRows(single, layout.rows);
  }

  // 未編集テンプレート領域マップを直接登録する（テスト・カスタムテンプレート用）
  setTemplateCanvas(layout, baseName, tplCanvas) {
    const key = this._makeKey(layout, baseName);
    if (!key || !tplCanvas) return null;
    const single = buildTemplateRowMapFromCanvas(tplCanvas, layout);
    if (single) this._cache.set(key, single);
    return single ? expandRowMapToAllRows(single, layout.rows) : null;
  }

  // 未読込の場合のみ非同期で未編集テンプレートPNGを読み込んでキャッシュする
  ensureLoaded(layout, baseName = '', onLoaded = null) {
    if (!layout || typeof document === 'undefined' || typeof Image === 'undefined') return;
    const key = this._makeKey(layout, baseName);
    if (!key || this._cache.has(key) || this._pending.has(key)) return;
    const url = resolveUneditedTemplateUrl(layout, baseName);
    if (!url) return;

    this._pending.add(key);
    loadImageAsync(url)
      .then((img) => {
        const single = buildTemplateRowMapFromCanvas(img, layout);
        if (single) {
          this._cache.set(key, single);
          onLoaded?.();
        }
      })
      .catch(() => {
        // 読込失敗時は幾何フォールバックを維持（現在の編集画像は参照しない）
      })
      .finally(() => {
        this._pending.delete(key);
      });
  }
}
