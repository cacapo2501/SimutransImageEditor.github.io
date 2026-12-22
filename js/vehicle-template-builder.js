// 車両ボディテンプレートの行解析および任意両数編成のベース画像生成ロジック
import {
  getCompressedUnitSize,
  compressVehicleCanvas,
  expandVehicleCanvas,
  parseVehicleLength
} from './vehicle-layout.js';
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { quantizeCanvasToPalette } from './vehicle-template-quantize.js';
import {
  PAK128_STD_WIDTH,
  PAK128_TILE_SIZE,
  isPak128StandardSize,
  findPak128CompressedSpecByWidth,
  detectVehiclePakSize,
  getPak128CompressedUnitSize
} from './pak128-vehicle-layout.js';

export { quantizeCanvasToPalette };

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
  // 例: _c8def, _sAdef, _s11def, _sBdef 等
  const tagMatch = name.match(/_[sc](1[0-2]|[0-9A-C])(def|paint|combined)/i);
  if (tagMatch) {
    return parseVehicleLength(tagMatch[1]);
  }
  // 例: len80, lenA0, len40, len100, len110, len120 等
  const lenMatch = name.match(/len([0-9]+|[A-C])0?(?:_|\.|$)/i);
  if (lenMatch) {
    const raw = lenMatch[1].toUpperCase();
    if (raw === 'A' || raw === 'B' || raw === 'C') return parseVehicleLength(raw);
    const n = parseInt(raw, 10);
    if (Number.isFinite(n)) {
      if (n >= 10 && n % 10 === 0 && n / 10 <= 32) return n / 10;
      if (n >= 1 && n <= 32) return n;
    }
  }
  return null;
}

// 車体長をファイル名タグ用の1文字 ('1'..'9','A','B','C') に変換する
export function formatVehicleLengthTag(len) {
  const n = Math.max(1, Math.min(32, parseInt(len, 10) || 8));
  if (n === 10) return 'A';
  if (n === 11) return 'B';
  if (n === 12) return 'C';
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

// テンプレート画像の寸法・ファイル名からレイアウト種別・pak規格と各両の切り出し範囲を計算する
export function analyzeVehicleTemplateLayout(width, height, filename = '', overrideLength = null) {
  const w = Math.max(1, parseInt(width, 10) || 1);
  const h = Math.max(1, parseInt(height, 10) || 1);

  if (isPak128StandardSize(w, h)) {
    const inferredLen = overrideLength || inferVehicleLengthFromName(filename) || 8;
    const rows = Math.max(1, Math.floor(h / PAK128_TILE_SIZE));
    const unitRects = Array.from({ length: rows }, (_, i) => ({
      rowIndex: i, sx: 0, sy: i * PAK128_TILE_SIZE, sw: PAK128_STD_WIDTH, sh: PAK128_TILE_SIZE
    }));
    return { layout: 'standard', pakSize: 'pak128', length: inferredLen, width: w, height: h, unitW: PAK128_STD_WIDTH, unitH: PAK128_TILE_SIZE, rows, unitRects };
  }

  const spec128 = detectVehiclePakSize(w, h, 'auto', filename) === 'pak128'
    ? findPak128CompressedSpecByWidth(w, h)
    : null;
  if (spec128) {
    const unitH = spec128.unitH;
    const rows = Math.max(1, Math.floor((h + 1) / (unitH + 1)));
    const unitRects = Array.from({ length: rows }, (_, i) => {
      const sy = i * (unitH + 1);
      return { rowIndex: i, sx: 0, sy, sw: w, sh: Math.min(unitH, Math.max(1, h - sy)) };
    });
    return { layout: 'compressed', pakSize: 'pak128', length: overrideLength || spec128.length, width: w, height: h, unitW: spec128.unitW, unitH, rows, unitRects };
  }

  if (isStandardVehicleSize(w, h)) {
    const inferredLen = overrideLength || inferVehicleLengthFromName(filename) || 8;
    const rows = Math.max(1, Math.floor(h / 64));
    const unitRects = Array.from({ length: rows }, (_, i) => ({
      rowIndex: i, sx: 0, sy: i * 64, sw: 512, sh: 64
    }));
    return { layout: 'standard', pakSize: 'pak64', length: inferredLen, width: w, height: h, unitW: 512, unitH: 64, rows, unitRects };
  }

  const spec = findCompressedSpecByWidth(w);
  if (spec) {
    const unitH = spec.unitH;
    const rows = Math.max(1, Math.floor((h + 1) / (unitH + 1)));
    const unitRects = Array.from({ length: rows }, (_, i) => {
      const sy = i * (unitH + 1);
      return { rowIndex: i, sx: 0, sy, sw: w, sh: Math.min(unitH, Math.max(1, h - sy)) };
    });
    return { layout: 'compressed', pakSize: 'pak64', length: overrideLength || spec.length, width: w, height: h, unitW: spec.unitW, unitH, rows, unitRects };
  }

  // 未知幅のカスタム画像：全体を1行として扱う
  const fallbackLen = overrideLength || inferVehicleLengthFromName(filename) || 8;
  return { layout: 'custom', pakSize: 'pak64', length: fallbackLen, width: w, height: h, unitW: w, unitH: h, rows: 1, unitRects: [{ rowIndex: 0, sx: 0, sy: 0, sw: w, sh: h }] };
}

// テンプレート画像と行インデックスから1両分のキャンバスを切り出す
export function extractSingleCarCanvas(template, rowIndex = 0, targetLayout = 'compressed', createCanvas = null, targetPakSize = null) {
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
  const pakSize = targetPakSize || template.pakSize || meta.pakSize || 'pak64';
  const stdW = pakSize === 'pak128' ? PAK128_STD_WIDTH : 512;
  const stdH = pakSize === 'pak128' ? PAK128_TILE_SIZE : 64;
  const safeIdx = Math.max(0, Math.min(meta.unitRects.length - 1, parseInt(rowIndex, 10) || 0));
  const rect = meta.unitRects[safeIdx];

  const slice = makeCanvas(rect.sw, rect.sh);
  const sCtx = slice.getContext('2d');
  sCtx.imageSmoothingEnabled = false;
  sCtx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.sw, rect.sh);

  if (targetLayout === 'standard') {
    if (meta.layout === 'standard') return slice;
    if (meta.layout === 'compressed') return expandVehicleCanvas(slice, meta.length, true, { pakSize });
    // カスタムサイズの場合は標準枠に左上配置
    const out = makeCanvas(stdW, stdH);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#E7FFFF';
    ctx.fillRect(0, 0, stdW, stdH);
    ctx.drawImage(slice, 0, 0);
    return out;
  }

  // targetLayout === 'compressed'
  if (meta.layout === 'standard') {
    return compressVehicleCanvas(slice, meta.length, '#E7FFFF', { pakSize });
  }
  return slice;
}

// 編成スロット配列から出力キャンバス寸法と各両の配置座標を事前計算する（純粋関数）
export function computeConsistOutputMetrics(slots, { layoutMode = 'compressed', pakSize = null } = {}) {
  const list = Array.isArray(slots) ? slots.filter(Boolean) : [];
  if (list.length === 0) return { width: 0, height: 0, placements: [] };
  const effPak = pakSize || list[0].template?.pakSize || 'pak64';
  const stdW = effPak === 'pak128' ? PAK128_STD_WIDTH : 512;
  const stdH = effPak === 'pak128' ? PAK128_TILE_SIZE : 64;

  if (layoutMode === 'standard') {
    const placements = list.map((slot, idx) => ({ slot, carIndex: idx, dx: 0, dy: idx * stdH, w: stdW, h: stdH }));
    return { width: stdW, height: list.length * stdH, placements };
  }

  // 圧縮配置：各両の間に1pxの区切り行を設ける
  const getDims = (slot) => {
    const tpl = slot.template;
    const len = slot.length || tpl?.length || 8;
    const slotPak = effPak || tpl?.pakSize || 'pak64';
    const cmpOf = (l) => slotPak === 'pak128' ? getPak128CompressedUnitSize(l) : getCompressedUnitSize(l);
    const srcW = tpl?.img?.naturalWidth || tpl?.img?.width || tpl?.width || 0;
    const srcH = tpl?.img?.naturalHeight || tpl?.img?.height || tpl?.height || 0;
    if (srcW > 0 && srcH > 0) {
      const meta = analyzeVehicleTemplateLayout(srcW, srcH, tpl?.name, len);
      if (meta.layout === 'standard') {
        const cmp = cmpOf(meta.length);
        return { w: cmp.w, h: cmp.h };
      }
      return { w: meta.unitW, h: meta.unitH };
    }
    const cmp = cmpOf(len);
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

// 指定された編成スロット配列から任意両数の車両ベース画像キャンバスを生成する
export function buildConsistBaseCanvas(slots, {
  layoutMode = 'compressed',
  pakSize = null,
  separatorColor = '#000000',
  quantizePalette = null,
  grayscalePalette = null,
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
  const effPak = pakSize || list[0].template?.pakSize || 'pak64';
  const stdW = effPak === 'pak128' ? PAK128_STD_WIDTH : 512;
  const stdH = effPak === 'pak128' ? PAK128_TILE_SIZE : 64;

  const unitCanvases = list.map((slot) => {
    const uc = extractSingleCarCanvas(slot.template, slot.rowIndex || 0, layoutMode, makeCanvas, effPak);
    // OTRP反転行はテンプレート作成時に180度反転コピーせず元行のまま出力する
    return (uc && slot.isReverseRow && !slot.isOtrpReverseRow) ? reverseSingleCarDirections180(uc, layoutMode, makeCanvas) : uc;
  });
  if (unitCanvases.some(c => !c)) return null;

  if (layoutMode === 'standard') {
    const out = makeCanvas(stdW, unitCanvases.length * stdH);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#E7FFFF';
    ctx.fillRect(0, 0, out.width, out.height);
    unitCanvases.forEach((uc, idx) => { ctx.drawImage(uc, 0, idx * stdH); });
    if (Array.isArray(quantizePalette) && quantizePalette.length > 0) {
      quantizeCanvasToPalette(out, quantizePalette, { specialColors, separatorColor: '#E7FFFF', grayscalePalette });
    }
    return out;
  }

  const outW = Math.max(1, ...unitCanvases.map(c => c.width));
  const outH = unitCanvases.reduce((acc, c, idx) => acc + c.height + (idx < unitCanvases.length - 1 ? 1 : 0), 0);

  const out = makeCanvas(outW, outH);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = separatorColor || '#000000';
  ctx.fillRect(0, 0, outW, outH);

  let y = 0;
  unitCanvases.forEach((uc) => { ctx.drawImage(uc, 0, y); y += uc.height + 1; });
  if (Array.isArray(quantizePalette) && quantizePalette.length > 0) {
    quantizeCanvasToPalette(out, quantizePalette, { specialColors, separatorColor, grayscalePalette });
  }
  return out;
}

// 編成内容と両数から出力ベース画像ファイル名を自動提案する
export function suggestConsistBaseName(slots, layoutMode = 'compressed', pakSize = null) {
  const list = Array.isArray(slots) ? slots.filter(s => s && s.template) : [];
  if (list.length === 0) return 'vehicle_base.png';

  const first = list[0].template;
  const effPak = pakSize || first.pakSize || 'pak64';
  const len = first.length || inferVehicleLengthFromName(first.name) || 8;
  const lenTag = formatVehicleLengthTag(len);
  const modeChar = layoutMode === 'standard' ? 's' : 'c';

  let stem = String(first.name || 'vehicle')
    .replace(/\.png$/i, '')
    .replace(/_[sc](1[0-2]|[0-9A-C])(def|paint|combined)$/i, '')
    .replace(/_def$/i, '');
  if (effPak === 'pak128' && !/^pak128_/i.test(stem)) stem = `pak128_${stem}`;

  return `${stem}_${list.length}cars_${modeChar}${lenTag}def.png`;
}
