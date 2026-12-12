/**
 * パンタグラフテンプレートPNG（上げた姿 / 畳んだ姿）の読み込み・内蔵カタログ管理・
 * 8方向アイソメトリック屋根軸に沿った 1個/2個パンタグラフ合成モジュール
 *
 * ※ 現在ワークスペース内にパンタグラフPNGテンプレートは同梱されていないため、
 *    BUILTIN_PANTO_TEMPLATES は空配列として定義し、ダミー画像は生成しません。
 *    ファイルが追加された場合は { id, label, raisedUrl, foldedUrl, raisedRow, foldedRow } を登録できます。
 */
import { hexToRgb } from './color-utils.js';
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { loadImageAsync } from './project-io.js';

export const BUILTIN_PANTO_TEMPLATES = [];

/** Simutrans 8方向における屋根前後軸の移動ベクトル (+step = 前側 / -step = 後側) */
export function computeIsometricRoofShift(dir, step = 0) {
  const s = Math.round(Number(step) || 0);
  if (s === 0) return { dx: 0, dy: 0 };
  switch (dir) {
    case 'S': return { dx: -2 * s, dy: 1 * s };
    case 'E': return { dx: 2 * s, dy: 1 * s };
    case 'N': return { dx: 2 * s, dy: -1 * s };
    case 'W': return { dx: -2 * s, dy: -1 * s };
    case 'SW': return { dx: -2 * s, dy: 0 };
    case 'NE': return { dx: 2 * s, dy: 0 };
    case 'SE': return { dx: 0, dy: 1 * s };
    case 'NW': return { dx: 0, dy: -1 * s };
    default: return { dx: 0, dy: 0 };
  }
}

function imageToCanvas(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(img, 0, 0);
  return c;
}

export class PantoImageTemplateStore {
  constructor() {
    this.items = BUILTIN_PANTO_TEMPLATES.map(b => ({
      ...b,
      sourceType: 'builtin',
      raisedCanvas: null,
      foldedCanvas: null
    }));
    this.seq = 1;
  }

  getAll() {
    return this.items;
  }

  getById(id) {
    return this.items.find(t => t.id === id) || this.items[0] || null;
  }

  /** ファイル（上げた姿 / 畳んだ姿）をテンプレートとして登録または更新する */
  async registerTemplateFile(file, pattern = 'raised', targetTemplateId = null) {
    if (!file) return null;
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageAsync(url);
      const canvas = imageToCanvas(img);
      const layout = detectVehicleSheetLayout(canvas.width, canvas.height, file.name, 'auto');
      const rows = layout?.rows || 1;

      let existing = targetTemplateId ? this.items.find(t => t.id === targetTemplateId && t.sourceType === 'user') : null;
      if (!existing) {
        const cleanName = file.name.replace(/\.png$/i, '');
        existing = {
          id: `user_panto_${this.seq++}`,
          label: cleanName,
          name: file.name,
          sourceType: 'user',
          raisedCanvas: null,
          foldedCanvas: null,
          raisedRow: 0,
          foldedRow: rows >= 2 ? 1 : 0
        };
        this.items.push(existing);
      }

      if (pattern === 'folded') {
        existing.foldedCanvas = canvas;
        existing.foldedRow = 0;
        existing.foldedName = file.name;
      } else {
        existing.raisedCanvas = canvas;
        existing.raisedRow = 0;
        existing.raisedName = file.name;
        // 2行以上を含むパンタシートなら2行目を自動で畳みパターン候補にも割り当て
        if (rows >= 2 && !existing.foldedCanvas) {
          existing.foldedCanvas = canvas;
          existing.foldedRow = 1;
        }
      }
      return existing;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** 選択パターン(raised/folded)に対応するソースCanvasと行インデックスを取得（未読込時は例外） */
  async resolvePatternSource(template, pattern = 'raised') {
    if (!template) throw new Error('パンタグラフテンプレートが選択されていません。');
    const isFolded = pattern === 'folded';

    if (isFolded) {
      if (!template.foldedCanvas && template.foldedUrl) {
        const img = await loadImageAsync(template.foldedUrl);
        template.foldedCanvas = imageToCanvas(img);
      }
      if (!template.foldedCanvas) {
        throw new Error('このテンプレートには「畳んだパターン」の画像がまだ読み込まれていません（自動生成は行いません）。');
      }
      return { canvas: template.foldedCanvas, rowIndex: template.foldedRow || 0, name: template.foldedName || template.label };
    }

    if (!template.raisedCanvas && template.raisedUrl) {
      const img = await loadImageAsync(template.raisedUrl);
      template.raisedCanvas = imageToCanvas(img);
    }
    if (!template.raisedCanvas) {
      throw new Error('このテンプレートには「上げたパターン」の画像がまだ読み込まれていません（自動生成は行いません）。');
    }
    return { canvas: template.raisedCanvas, rowIndex: template.raisedRow || 0, name: template.raisedName || template.label };
  }
}

/**
 * パンタグラフテンプレートから1個または2個パンタを8方向それぞれの屋根上へ配置・合成する
 */
export function compositePantographTemplate8Dirs({
  destCanvas,
  dstLayout,
  srcCanvas,
  srcRowIndex = 0,
  srcName = '',
  count = 1,
  pos1 = 0,
  pos2 = -6,
  offsetY = 0,
  skipBlack = true,
  maskCanvas = null,
  maskHex = '#808080',
  clearDestBefore = false
}) {
  if (!destCanvas || !dstLayout || !srcCanvas) {
    throw new Error('描画先またはパンタグラフ画像が不足しています。');
  }
  const srcLayout = detectVehicleSheetLayout(srcCanvas.width, srcCanvas.height, srcName, 'auto');
  if (!srcLayout) {
    throw new Error(`パンタグラフ画像のフォーマット(${srcCanvas.width}×${srcCanvas.height})がpak64車両形式と一致しません。`);
  }

  const rowIdx = Math.max(0, Math.min(srcLayout.rows - 1, srcRowIndex || 0));
  const srcRowTop = rowIdx * srcLayout.rowStep;
  const srcCtx = srcCanvas.getContext('2d');
  const srcData = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height).data;

  const dstCtx = destCanvas.getContext('2d');
  if (clearDestBefore) dstCtx.clearRect(0, 0, destCanvas.width, destCanvas.height);
  const dstImg = dstCtx.getImageData(0, 0, destCanvas.width, destCanvas.height);
  const dd = dstImg.data;

  let mImg = null;
  let md = null;
  const [mr, mg, mb] = hexToRgb(maskHex || '#808080');
  if (maskCanvas) {
    const mCtx = maskCanvas.getContext('2d');
    if (clearDestBefore) mCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    mImg = mCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
    md = mImg.data;
  }

  const positions = count === 2 ? [Math.round(pos1 || 0), Math.round(pos2 || 0)] : [Math.round(pos1 || 0)];
  let placedPixels = 0;

  for (const dstSlot of dstLayout.rects) {
    const srcSlot = srcLayout.rects.find(r => r.dir === dstSlot.dir);
    if (!srcSlot) continue;

    for (const step of positions) {
      const { dx, dy } = computeIsometricRoofShift(dstSlot.dir, step);
      // スロットサイズが異なる場合は中央基準で位置合わせ
      const alignX = Math.round((dstSlot.w - srcSlot.w) / 2);
      const alignY = Math.round((dstSlot.h - srcSlot.h) / 2);

      for (let ly = 0; ly < srcSlot.h; ly++) {
        const sy = srcRowTop + srcSlot.y + ly;
        if (sy < 0 || sy >= srcCanvas.height) continue;
        const ty = dstSlot.y + ly + alignY + dy + Math.round(offsetY || 0);
        if (ty < 0 || ty >= destCanvas.height) continue;

        for (let lx = 0; lx < srcSlot.w; lx++) {
          const sx = srcSlot.x + lx;
          if (sx < 0 || sx >= srcCanvas.width) continue;
          const si = (sy * srcCanvas.width + sx) * 4;
          const r = srcData[si], g = srcData[si + 1], b = srcData[si + 2], a = srcData[si + 3];
          if (a === 0 || (r === 231 && g === 255 && b === 255)) continue;
          if (skipBlack && r < 12 && g < 12 && b < 12) continue;

          const tx = dstSlot.x + lx + alignX + dx;
          if (tx < dstSlot.x || tx >= dstSlot.x + dstSlot.w || tx < 0 || tx >= destCanvas.width) continue;

          const di = (ty * destCanvas.width + tx) * 4;
          const sa = a / 255.0;
          if (sa >= 0.999 || dd[di + 3] === 0) {
            dd[di] = r; dd[di + 1] = g; dd[di + 2] = b; dd[di + 3] = a;
          } else {
            dd[di] = Math.round(dd[di] * (1 - sa) + r * sa);
            dd[di + 1] = Math.round(dd[di + 1] * (1 - sa) + g * sa);
            dd[di + 2] = Math.round(dd[di + 2] * (1 - sa) + b * sa);
            dd[di + 3] = Math.min(255, Math.round(dd[di + 3] + a * (1 - dd[di + 3] / 255)));
          }
          if (md) {
            md[di] = mr; md[di + 1] = mg; md[di + 2] = mb; md[di + 3] = 255;
          }
          placedPixels++;
        }
      }
    }
  }

  dstCtx.putImageData(dstImg, 0, 0);
  if (maskCanvas && mImg) maskCanvas.getContext('2d').putImageData(mImg, 0, 0);
  return { placedPixels, positions };
}
