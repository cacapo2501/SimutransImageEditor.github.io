// pak128 車両アドオン用画像 座標計算・検出・圧縮配置 <-> 標準配置 変換モジュール
// 添付 len80 実測値 (標準: 1024×128 / 圧縮: 275×42 / 上部パンタ余白: 7px / 屋根高12px / 集電板18px) 準拠

export const PAK128_TILE_SIZE = 128;
export const PAK128_STD_WIDTH = 1024;
export const PAK128_ROOF_HEIGHT_PX = 12;
export const PAK128_PANTO_TOP_PX = 18;
export const PAK128_ROOF_EQUIP_MAX_PX = PAK128_PANTO_TOP_PX - PAK128_ROOF_HEIGHT_PX; // 6px
export const PAK128_CMP_TOP_PAD = 7; // 屋根12px→集電板18px(+6px)＋1px余裕
export const PAK128_CMP_BOT_PAD = 1;

function bodyWidthDiagonal128(len) {
  return 4 * len + 7;
}

function bodyHeightDiagonal128(len) {
  return 2 * len + 14;
}

function bodyWidthVertical128() {
  return 11;
}

function bodyHeightVertical128(len) {
  return 12 + Math.ceil((len * 4 * 724) / 1024);
}

function bodyWidthHorizontal128(len) {
  return Math.ceil((len * 8 * 724) / 1024);
}

function bodyHeightHorizontal128() {
  return 17;
}

const POS128_SOUTH = [50, 100];
const POS128_EAST = [206, 100];
const POS128_SE = [314, 101];
const POS128_SW = [422, 79];
const POS128_NORTH = [601, 70];
const POS128_WEST = [679, 70];
const POS128_NW = [826, 67];
const POS128_NE = [986, 79];

// pak128 標準配置 (1024×128) における1両分の8方向車体スロット矩形を返す
export function getPak128StandardDirectionRects(len) {
  const wd = bodyWidthDiagonal128(len);
  const hd = bodyHeightDiagonal128(len);
  const wv = bodyWidthVertical128();
  const hv = bodyHeightVertical128(len);
  const wh = bodyWidthHorizontal128(len);
  const hh = bodyHeightHorizontal128();

  return [
    { dir: 'S',  x: POS128_SOUTH[0],      y: POS128_SOUTH[1] - hd, w: wd, h: hd },
    { dir: 'E',  x: POS128_EAST[0] - wd,  y: POS128_EAST[1] - hd,  w: wd, h: hd },
    { dir: 'SE', x: POS128_SE[0],         y: POS128_SE[1] - hv,    w: wv, h: hv },
    { dir: 'SW', x: POS128_SW[0],         y: POS128_SW[1],         w: wh, h: hh },
    { dir: 'N',  x: POS128_NORTH[0] - wd, y: POS128_NORTH[1],      w: wd, h: hd },
    { dir: 'W',  x: POS128_WEST[0],       y: POS128_WEST[1],       w: wd, h: hd },
    { dir: 'NW', x: POS128_NW[0],         y: POS128_NW[1],         w: wv, h: hv },
    { dir: 'NE', x: POS128_NE[0] - wh,    y: POS128_NE[1],         w: wh, h: hh }
  ];
}

// pak128 圧縮配置における1両分の全体寸法を返す (上部7pxパンタ余白＋車体最大高＋下部1px余白)
export function getPak128CompressedUnitSize(len) {
  const bodyMaxH = Math.max(bodyHeightDiagonal128(len), bodyHeightVertical128(len), bodyHeightHorizontal128());
  const h = bodyMaxH + PAK128_CMP_TOP_PAD + PAK128_CMP_BOT_PAD;
  const w = bodyWidthDiagonal128(len) * 4 + bodyWidthVertical128() * 2 + bodyWidthHorizontal128(len) * 2 + 7;
  return { w, h, bodyMaxH, topPad: PAK128_CMP_TOP_PAD };
}

// pak128 圧縮配置における1両分の8方向スロット矩形を返す (y=0 は上部パンタ余白含む、bodyY=7 が車体上端)
export function getPak128CompressedDirectionRects(len) {
  const rects = getPak128StandardDirectionRects(len);
  const { h: unitH } = getPak128CompressedUnitSize(len);
  let cmpX = 0;
  return rects.map((r) => {
    const out = {
      dir: r.dir,
      x: cmpX,
      y: 0,
      w: r.w,
      h: unitH,
      bodyY: PAK128_CMP_TOP_PAD,
      bodyH: r.h
    };
    cmpX += r.w + 1;
    return out;
  });
}

// pak128 標準配置 (1024 × 128倍数) かどうか判定する
export function isPak128StandardSize(width, height) {
  return width === PAK128_STD_WIDTH && height >= PAK128_TILE_SIZE && height % PAK128_TILE_SIZE === 0;
}

// 圧縮配置の幅（および任意で高さ）から一致する pak128 車体長 (1〜32) を検索する
// SW/NE の ceil 化で一部幅が pak64 と重複するため、height 指定時は (h+1)%(unitH+1)===0 を優先判定する
export function findPak128CompressedSpecByWidth(width, height = 0, { requireHeightMatch = false } = {}) {
  const w = parseInt(width, 10) || 0;
  const h = parseInt(height, 10) || 0;
  for (let len = 1; len <= 32; len++) {
    const sz = getPak128CompressedUnitSize(len);
    if (sz.w === w) {
      if (requireHeightMatch && h > 0 && (h + 1) % (sz.h + 1) !== 0) return null;
      return { length: len, unitW: sz.w, unitH: sz.h, pakSize: 'pak128' };
    }
  }
  return null;
}

// 画像寸法（＋任意のファイル名ヒント）から pak128 か pak64 かを判定する
export function detectVehiclePakSize(width, height, hint = 'auto', baseName = '') {
  if (hint === 'pak128' || hint === 'pak64') return hint;
  const w = parseInt(width, 10) || 0;
  const h = parseInt(height, 10) || 0;
  if (isPak128StandardSize(w, h)) return 'pak128';
  const nameHint128 = /pak128/i.test(String(baseName || ''));
  if (nameHint128 && w === 512 && h >= PAK128_TILE_SIZE && h % PAK128_TILE_SIZE === 0) return 'pak128';
  if (w === 512 && h >= 64 && h % 64 === 0) return 'pak64';
  const s128Exact = findPak128CompressedSpecByWidth(w, h, { requireHeightMatch: true });
  const s128Any = findPak128CompressedSpecByWidth(w);
  if (nameHint128 && s128Any) return 'pak128';
  if (s128Exact) {
    // pak64 圧縮側とも高さが一致する極稀な重複(H=95/159)のみ、明示ヒント無ければ pak64 優先
    for (let l = 1; l <= 32; l++) {
      const w64 = 4 * (2 * l + 5) + 2 * 8 + 2 * Math.ceil((4 * 724 / 1024) * l) + 7;
      if (w64 !== w) continue;
      const h64 = Math.max(12 + l, 10 + Math.ceil((l * 2 * 724) / 1024), 14);
      if (h > 0 && (h + 1) % (h64 + 1) === 0) return 'pak64';
    }
    return 'pak128';
  }
  for (let l = 1; l <= 32; l++) {
    const w64 = 4 * (2 * l + 5) + 2 * 8 + 2 * Math.ceil((4 * 724 / 1024) * l) + 7;
    if (w64 !== w) continue;
    const h64 = Math.max(12 + l, 10 + Math.ceil((l * 2 * 724) / 1024), 14);
    if (h === 0 || (h + 1) % (h64 + 1) === 0) return 'pak64';
  }
  return null;
}

// 屋上機器 3D レンダリング用の pak128 8方向スロット矩形（上部余白7px込）を返す
export function getPak128DirectionRectsMap(len, layoutMode = 'standard') {
  if (layoutMode === 'compressed') {
    const list = getPak128CompressedDirectionRects(len);
    const sz = getPak128CompressedUnitSize(len);
    const map = {};
    list.forEach((r) => {
      map[r.dir] = { dir: r.dir, x: r.x, y: r.bodyY, w: r.w, h: r.bodyH };
    });
    return { length: len, pakSize: 'pak128', outW: sz.w, outH: sz.h, stepY: sz.h + 1, rects: map };
  }
  const list = getPak128StandardDirectionRects(len);
  const map = {};
  list.forEach((r) => { map[r.dir] = { ...r }; });
  return { length: len, pakSize: 'pak128', outW: PAK128_STD_WIDTH, outH: PAK128_TILE_SIZE, stepY: PAK128_TILE_SIZE, rects: map };
}

// pak128 標準配置 (1024×128倍数) を圧縮配置へ変換する (車体上7pxのパンタ領域も保持)
export function compressPak128Canvas(srcImg, len, fillBgFn) {
  const srcW = srcImg.naturalWidth || srcImg.width;
  const srcH = srcImg.naturalHeight || srcImg.height;
  const rows = Math.max(1, Math.floor(srcH / PAK128_TILE_SIZE));
  const { w: outW, h: rowH, topPad } = getPak128CompressedUnitSize(len);
  const outH = (rowH + 1) * rows - 1;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  fillBgFn(ctx, outW, outH);

  const rects = getPak128StandardDirectionRects(len);
  for (let row = 0; row < rows; row++) {
    let cmpX = 0;
    const cmpY = (rowH + 1) * row;
    for (const r of rects) {
      const sy = Math.max(0, r.y - topPad) + row * PAK128_TILE_SIZE;
      const copyTop = Math.min(topPad, r.y);
      const copyH = Math.min(r.h + copyTop, srcH - sy);
      const dstY = cmpY + (topPad - copyTop);
      if (r.x + r.w <= srcW && copyH > 0) {
        ctx.clearRect(cmpX, dstY, r.w, copyH);
        ctx.drawImage(srcImg, r.x, sy, r.w, copyH, cmpX, dstY, r.w, copyH);
      }
      cmpX += r.w + 1;
    }
  }
  return outCanvas;
}

// pak128 圧縮配置を標準配置 (1024×128倍数) へ展開する (車体上7pxのパンタ領域も復元)
export function expandPak128Canvas(srcImg, len, fillBgFn) {
  const srcW = srcImg.naturalWidth || srcImg.width;
  const srcH = srcImg.naturalHeight || srcImg.height;
  const { h: rowH, topPad } = getPak128CompressedUnitSize(len);
  const rows = Math.max(1, Math.floor((srcH + 1) / (rowH + 1)));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = PAK128_STD_WIDTH;
  outCanvas.height = PAK128_TILE_SIZE * rows;
  const ctx = outCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  fillBgFn(ctx, outCanvas.width, outCanvas.height);

  const rects = getPak128StandardDirectionRects(len);
  for (let row = 0; row < rows; row++) {
    let cmpX = 0;
    const cmpY = (rowH + 1) * row;
    for (const r of rects) {
      const copyTop = Math.min(topPad, r.y);
      const sy = cmpY + (topPad - copyTop);
      const copyH = Math.min(r.h + copyTop, srcH - sy);
      const dstY = r.y - copyTop + row * PAK128_TILE_SIZE;
      if (cmpX + r.w <= srcW && copyH > 0) {
        ctx.clearRect(r.x, dstY, r.w, copyH);
        ctx.drawImage(srcImg, cmpX, sy, r.w, copyH, r.x, dstY, r.w, copyH);
      }
      cmpX += r.w + 1;
    }
  }
  return outCanvas;
}

// キャンバス寸法から pak128 車両シートのレイアウト情報を検出する（非該当なら null）
export function detectPak128SheetLayout(width, height, baseName = '', forcedLen = null, inferLenFn = null) {
  const w = Math.max(1, parseInt(width, 10) || 1);
  const h = Math.max(1, parseInt(height, 10) || 1);
  if (isPak128StandardSize(w, h)) {
    const inferred = (typeof inferLenFn === 'function' ? inferLenFn(baseName) : null) || 8;
    const len = forcedLen || inferred;
    return {
      layout: 'standard',
      pakSize: 'pak128',
      len,
      rows: Math.max(1, Math.floor(h / PAK128_TILE_SIZE)),
      rowHeight: PAK128_TILE_SIZE,
      rowStep: PAK128_TILE_SIZE,
      rects: getPak128StandardDirectionRects(len)
    };
  }
  if (detectVehiclePakSize(w, h, 'auto', baseName) !== 'pak128') return null;
  const spec = findPak128CompressedSpecByWidth(w, h);
  if (spec) {
    const len = forcedLen || spec.length;
    const unitH = spec.unitH;
    return {
      layout: 'compressed',
      pakSize: 'pak128',
      len,
      rows: Math.max(1, Math.floor((h + 1) / (unitH + 1))),
      rowHeight: unitH,
      rowStep: unitH + 1,
      rects: getPak128CompressedDirectionRects(len)
    };
  }
  return null;
}
