// 車両ボディテンプレートの行解析および任意両数編成のベース画像生成ロジック
import {
  getCompressedUnitSize,
  compressVehicleCanvas,
  expandVehicleCanvas,
  parseVehicleLength
} from './vehicle-layout.js';
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { hexToInt, parseHexColor } from './color-utils.js';

const DIR_180_SWAP = { S: 'N', E: 'W', SE: 'NW', SW: 'NE', N: 'S', W: 'E', NW: 'SE', NE: 'SW' };

// 1行分キャンバスの8方向スロットを180°逆向き配置(S↔N, E↔W, SE↔NW, SW↔NE)に組み替える
export function reverseSingleCarDirections180(unitCanvas, targetLayout = 'compressed', createCanvas = null) {
  if (!unitCanvas) return null;
  const makeCanvas = createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });
  const w = unitCanvas.width;
  const h = unitCanvas.height;
  const layout = detectVehicleSheetLayout(w, h, '', 'auto');
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = targetLayout === 'standard' ? '#E7FFFF' : '#000000';
  ctx.fillRect(0, 0, w, h);

  if (!layout) {
    // 未知フォーマットでは8分割幅として180°スワップ
    const slotW = Math.floor(w / 8);
    if (slotW >= 1) {
      for (let i = 0; i < 8; i++) {
        ctx.drawImage(unitCanvas, ((i + 4) % 8) * slotW, 0, slotW, h, i * slotW, 0, slotW, h);
      }
    } else {
      ctx.drawImage(unitCanvas, 0, 0);
    }
    return out;
  }

  for (const dstSlot of layout.rects) {
    const revDir = DIR_180_SWAP[dstSlot.dir] || dstSlot.dir;
    const srcSlot = layout.rects.find(r => r.dir === revDir) || dstSlot;
    ctx.drawImage(
      unitCanvas,
      srcSlot.x, srcSlot.y, Math.min(srcSlot.w, dstSlot.w), Math.min(srcSlot.h, dstSlot.h),
      dstSlot.x, dstSlot.y, Math.min(srcSlot.w, dstSlot.w), Math.min(srcSlot.h, dstSlot.h)
    );
  }
  return out;
}

// ファイル名から車体長ヒント (1〜32) を推定する（見つからない場合は null）
export function inferVehicleLengthFromName(filename) {
  const name = String(filename || '');
  // 例: _c8def, _sAdef, _c10def 等
  const tagMatch = name.match(/_[sc]([0-9A])(def|paint|combined)/i);
  if (tagMatch) {
    return parseVehicleLength(tagMatch[1]);
  }
  // 例: len80, lenA0, len40, len100 等
  const lenMatch = name.match(/len([0-9]+|A)0?(?:_|\.|$)/i);
  if (lenMatch) {
    const raw = lenMatch[1].toUpperCase();
    if (raw === 'A') return 10;
    const n = parseInt(raw, 10);
    if (Number.isFinite(n)) {
      if (n >= 10 && n % 10 === 0 && n / 10 <= 32) return n / 10;
      if (n >= 1 && n <= 32) return n;
    }
  }
  return null;
}

// 車体長をファイル名タグ用の1文字 ('1'..'9','A'..) に変換する
export function formatVehicleLengthTag(len) {
  const n = Math.max(1, Math.min(32, parseInt(len, 10) || 8));
  if (n === 10) return 'A';
  return String(n);
}

// 圧縮配置の幅から一致する車体長と1両分の高さを検索する
export function findCompressedSpecByWidth(width) {
  const w = parseInt(width, 10) || 0;
  for (let len = 1; len <= 32; len++) {
    const sz = getCompressedUnitSize(len);
    if (sz.w === w) {
      return { length: len, unitW: sz.w, unitH: sz.h };
    }
  }
  return null;
}

// 標準配置 (512 × 64倍数) かどうかを判定する
export function isStandardVehicleSize(width, height) {
  return width === 512 && height >= 64 && height % 64 === 0;
}

// テンプレート画像の寸法・ファイル名からレイアウト種別と各両の切り出し範囲を計算する
export function analyzeVehicleTemplateLayout(width, height, filename = '', overrideLength = null) {
  const w = Math.max(1, parseInt(width, 10) || 1);
  const h = Math.max(1, parseInt(height, 10) || 1);

  if (isStandardVehicleSize(w, h)) {
    const inferredLen = overrideLength || inferVehicleLengthFromName(filename) || 8;
    const rows = Math.max(1, Math.floor(h / 64));
    const unitRects = [];
    for (let i = 0; i < rows; i++) {
      unitRects.push({ rowIndex: i, sx: 0, sy: i * 64, sw: 512, sh: 64 });
    }
    return {
      layout: 'standard',
      length: inferredLen,
      width: w,
      height: h,
      unitW: 512,
      unitH: 64,
      rows,
      unitRects
    };
  }

  const spec = findCompressedSpecByWidth(w);
  if (spec) {
    const unitH = spec.unitH;
    const rows = Math.max(1, Math.floor((h + 1) / (unitH + 1)));
    const unitRects = [];
    for (let i = 0; i < rows; i++) {
      const sy = i * (unitH + 1);
      const sh = Math.min(unitH, Math.max(1, h - sy));
      unitRects.push({ rowIndex: i, sx: 0, sy, sw: w, sh });
    }
    return {
      layout: 'compressed',
      length: overrideLength || spec.length,
      width: w,
      height: h,
      unitW: spec.unitW,
      unitH,
      rows,
      unitRects
    };
  }

  // 未知幅のカスタム画像：全体を1行として扱う
  const fallbackLen = overrideLength || inferVehicleLengthFromName(filename) || 8;
  return {
    layout: 'custom',
    length: fallbackLen,
    width: w,
    height: h,
    unitW: w,
    unitH: h,
    rows: 1,
    unitRects: [{ rowIndex: 0, sx: 0, sy: 0, sw: w, sh: h }]
  };
}

// テンプレート画像と行インデックスから1両分のキャンバスを切り出す
export function extractSingleCarCanvas(template, rowIndex = 0, targetLayout = 'compressed', createCanvas = null) {
  const makeCanvas = createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });

  const img = template?.img;
  if (!img) return null;
  const srcW = img.naturalWidth || img.width || template.width;
  const srcH = img.naturalHeight || img.height || template.height;
  const meta = analyzeVehicleTemplateLayout(srcW, srcH, template.name, template.length);
  const safeIdx = Math.max(0, Math.min(meta.unitRects.length - 1, parseInt(rowIndex, 10) || 0));
  const rect = meta.unitRects[safeIdx];

  const slice = makeCanvas(rect.sw, rect.sh);
  const sCtx = slice.getContext('2d');
  sCtx.imageSmoothingEnabled = false;
  sCtx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.sw, rect.sh);

  if (targetLayout === 'standard') {
    if (meta.layout === 'standard') return slice;
    if (meta.layout === 'compressed') return expandVehicleCanvas(slice, meta.length, true);
    // カスタムサイズの場合は512×64枠に中央/左上配置
    const out = makeCanvas(512, 64);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#E7FFFF';
    ctx.fillRect(0, 0, 512, 64);
    ctx.drawImage(slice, 0, 0);
    return out;
  }

  // targetLayout === 'compressed'
  if (meta.layout === 'standard') {
    return compressVehicleCanvas(slice, meta.length, '#E7FFFF');
  }
  return slice;
}

// 編成スロット配列から出力キャンバス寸法と各両の配置座標を事前計算する（純粋関数）
export function computeConsistOutputMetrics(slots, { layoutMode = 'compressed' } = {}) {
  const list = Array.isArray(slots) ? slots.filter(Boolean) : [];
  if (list.length === 0) return { width: 0, height: 0, placements: [] };

  if (layoutMode === 'standard') {
    const placements = list.map((slot, idx) => ({
      slot,
      carIndex: idx,
      dx: 0,
      dy: idx * 64,
      w: 512,
      h: 64
    }));
    return { width: 512, height: list.length * 64, placements };
  }

  // 圧縮配置：各両の間に1pxの区切り行を設ける
  const getDims = (slot) => {
    const tpl = slot.template;
    const len = slot.length || tpl?.length || 8;
    const srcW = tpl?.img?.naturalWidth || tpl?.img?.width || tpl?.width || 0;
    const srcH = tpl?.img?.naturalHeight || tpl?.img?.height || tpl?.height || 0;
    if (srcW > 0 && srcH > 0) {
      const meta = analyzeVehicleTemplateLayout(srcW, srcH, tpl?.name, len);
      if (meta.layout === 'standard') {
        const cmp = getCompressedUnitSize(meta.length);
        return { w: cmp.w, h: cmp.h };
      }
      return { w: meta.unitW, h: meta.unitH };
    }
    const cmp = getCompressedUnitSize(len);
    return { w: cmp.w, h: cmp.h };
  };

  let maxW = 1;
  let cursorY = 0;
  const placements = list.map((slot, idx) => {
    const { w, h } = getDims(slot);
    if (w > maxW) maxW = w;
    const p = { slot, carIndex: idx, dx: 0, dy: cursorY, w, h };
    cursorY += h + (idx < list.length - 1 ? 1 : 0);
    return p;
  });

  return { width: maxW, height: Math.max(1, cursorY), placements };
}

// ベース画像の各ピクセル（SpecialColor・#E7FFFF・区切り色を除く）を指定パレットの最近傍色に置換する
export function quantizeCanvasToPalette(canvas, paletteHexes = [], {
  specialColors = null,
  separatorColor = '#000000'
} = {}) {
  if (!canvas || !Array.isArray(paletteHexes) || paletteHexes.length === 0) return canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.getImageData !== 'function' || typeof ctx.putImageData !== 'function') return canvas;

  const paletteRgb = paletteHexes
    .map((h) => {
      const [r, g, b, a] = parseHexColor(h);
      return a > 0 ? [r, g, b] : null;
    })
    .filter(Boolean);
  if (paletteRgb.length === 0) return canvas;

  const excludedInts = new Set([0xE7FFFF]);
  if (separatorColor) excludedInts.add(hexToInt(separatorColor));
  if (specialColors) {
    specialColors.forEach((h) => excludedInts.add(hexToInt(h)));
  }

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  const cache = new Map();
  let changed = false;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    if (excludedInts.has(key)) continue;

    let nearest = cache.get(key);
    if (!nearest) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      let bestDist = Infinity;
      let best = paletteRgb[0];
      for (let j = 0; j < paletteRgb.length; j++) {
        const p = paletteRgb[j];
        const dr = r - p[0], dg = g - p[1], db = b - p[2];
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestDist) {
          bestDist = dist;
          best = p;
          if (dist === 0) break;
        }
      }
      nearest = best;
      cache.set(key, nearest);
    }

    if (d[i] !== nearest[0] || d[i + 1] !== nearest[1] || d[i + 2] !== nearest[2]) {
      d[i] = nearest[0];
      d[i + 1] = nearest[1];
      d[i + 2] = nearest[2];
      changed = true;
    }
  }

  if (changed) ctx.putImageData(imgData, 0, 0);
  return canvas;
}

// 指定された編成スロット配列から任意両数の車両ベース画像キャンバスを生成する
export function buildConsistBaseCanvas(slots, {
  layoutMode = 'compressed',
  separatorColor = '#000000',
  quantizePalette = null,
  specialColors = null
} = {}, createCanvas = null) {
  const makeCanvas = createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });

  const list = Array.isArray(slots) ? slots.filter(s => s && s.template && s.template.img) : [];
  if (list.length === 0) return null;

  const unitCanvases = list.map((slot) => {
    const uc = extractSingleCarCanvas(slot.template, slot.rowIndex || 0, layoutMode, makeCanvas);
    return (uc && slot.isReverseRow) ? reverseSingleCarDirections180(uc, layoutMode, makeCanvas) : uc;
  });
  if (unitCanvases.some(c => !c)) return null;

  if (layoutMode === 'standard') {
    const out = makeCanvas(512, unitCanvases.length * 64);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#E7FFFF';
    ctx.fillRect(0, 0, out.width, out.height);
    unitCanvases.forEach((uc, idx) => {
      ctx.drawImage(uc, 0, idx * 64);
    });
    if (Array.isArray(quantizePalette) && quantizePalette.length > 0) {
      quantizeCanvasToPalette(out, quantizePalette, { specialColors, separatorColor: '#E7FFFF' });
    }
    return out;
  }

  const outW = Math.max(1, ...unitCanvases.map(c => c.width));
  const outH = unitCanvases.reduce((acc, c, idx) => acc + c.height + (idx < unitCanvases.length - 1 ? 1 : 0), 0);

  const out = makeCanvas(outW, outH);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  // 余白・1px行区切りを指定色で塗りつぶす
  ctx.fillStyle = separatorColor || '#000000';
  ctx.fillRect(0, 0, outW, outH);

  let y = 0;
  unitCanvases.forEach((uc) => {
    ctx.drawImage(uc, 0, y);
    y += uc.height + 1;
  });
  if (Array.isArray(quantizePalette) && quantizePalette.length > 0) {
    quantizeCanvasToPalette(out, quantizePalette, { specialColors, separatorColor });
  }
  return out;
}

// 編成内容と両数から出力ベース画像ファイル名を自動提案する
export function suggestConsistBaseName(slots, layoutMode = 'compressed') {
  const list = Array.isArray(slots) ? slots.filter(s => s && s.template) : [];
  if (list.length === 0) return 'vehicle_base.png';

  const first = list[0].template;
  const len = first.length || inferVehicleLengthFromName(first.name) || 8;
  const lenTag = formatVehicleLengthTag(len);
  const modeChar = layoutMode === 'standard' ? 's' : 'c';

  let stem = String(first.name || 'vehicle')
    .replace(/\.png$/i, '')
    .replace(/_[sc][0-9A](def|paint|combined)$/i, '')
    .replace(/_def$/i, '');

  const carCount = list.length;
  return `${stem}_${carCount}cars_${modeChar}${lenTag}def.png`;
}
