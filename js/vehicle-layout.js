// 車両アドオン用画像 圧縮配置 <-> 標準配置 変換モジュール (pak64 / pak128 対応)
import {
  PAK128_STD_WIDTH,
  PAK128_TILE_SIZE,
  getPak128CompressedUnitSize,
  detectVehiclePakSize,
  compressPak128Canvas,
  expandPak128Canvas
} from './pak128-vehicle-layout.js';
import {
  extractImageDataSafe,
  detectCompressedRowSpecs,
  detectStandardRowSpecs,
  compressMixedRowsCanvas,
  expandMixedRowsCanvas
} from './vehicle-row-layout.js';

function bodyWidthDiagonal(len) {
  return 2 * len + 5;
}

function bodyHeightDiagonal(len) {
  return 12 + len;
}

function bodyWidthVertical() {
  return 8;
}

function bodyHeightVertical(len) {
  return 10 + Math.ceil((len * 2 * 724) / 1024);
}

function bodyWidthHorizontal(len) {
  return Math.ceil((4 * 724 / 1024) * len);
}

function bodyHeightHorizontal() {
  return 14;
}

const POS_SOUTH = [26, 50];
const POS_EAST = [102, 50];
const POS_SE = [156, 51];
const POS_SW = [212, 35];
const POS_NORTH = [303, 30];
const POS_WEST = [337, 30];
const POS_NW = [412, 29];
const POS_NE = [492, 35];

export function getStandardDirectionRects(len) {
  const wd = bodyWidthDiagonal(len);
  const hd = bodyHeightDiagonal(len);
  const wv = bodyWidthVertical();
  const hv = bodyHeightVertical(len);
  const wh = bodyWidthHorizontal(len);
  const hh = bodyHeightHorizontal();

  return [
    { dir: 'S',  x: POS_SOUTH[0],      y: POS_SOUTH[1] - hd, w: wd, h: hd },
    { dir: 'E',  x: POS_EAST[0] - wd,  y: POS_EAST[1] - hd,  w: wd, h: hd },
    { dir: 'SE', x: POS_SE[0],         y: POS_SE[1] - hv,    w: wv, h: hv },
    { dir: 'SW', x: POS_SW[0],         y: POS_SW[1],         w: wh, h: hh },
    { dir: 'N',  x: POS_NORTH[0] - wd, y: POS_NORTH[1],      w: wd, h: hd },
    { dir: 'W',  x: POS_WEST[0],       y: POS_WEST[1],       w: wd, h: hd },
    { dir: 'NW', x: POS_NW[0],         y: POS_NW[1],         w: wv, h: hv },
    { dir: 'NE', x: POS_NE[0] - wh,    y: POS_NE[1],         w: wh, h: hh }
  ];
}

// 圧縮配置における1両分の各方向スロット矩形一覧を返す
export function getCompressedDirectionRects(len) {
  const rects = getStandardDirectionRects(len);
  const { h: unitH } = getCompressedUnitSize(len);
  let cmpX = 0;
  return rects.map((r) => {
    const out = { dir: r.dir, x: cmpX, y: 0, w: r.w, h: unitH, bodyH: r.h };
    cmpX += r.w + 1;
    return out;
  });
}

export function parseVehicleLength(rawVal) {
  const s = String(rawVal || '8').trim().toUpperCase();
  if (s === 'A') return 10;
  if (s === 'B') return 11;
  if (s === 'C') return 12;
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(32, n) : 8;
}

export function getCompressedUnitSize(len) {
  const h = Math.max(bodyHeightDiagonal(len), bodyHeightVertical(len), bodyHeightHorizontal());
  const w = bodyWidthDiagonal(len) * 4 + bodyWidthVertical() * 2 + bodyWidthHorizontal(len) * 2 + 7;
  return { w, h };
}

function fillCanvasBg(ctx, w, h, fillBgHex, useAlphaBg) {
  ctx.clearRect(0, 0, w, h);
  if (useAlphaBg) {
    const img = ctx.createImageData(w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 170; d[i + 1] = 170; d[i + 2] = 170; d[i + 3] = 0;
    }
    ctx.putImageData(img, 0, 0);
    return;
  }
  ctx.fillStyle = fillBgHex;
  ctx.fillRect(0, 0, w, h);
}

// ソース画像に255未満のアルファ画素（32bit透過）が含まれるか判定する
function hasAlphaPixels(srcImg) {
  if (!srcImg) return false;
  const w = srcImg.naturalWidth || srcImg.width || 0;
  const h = srcImg.naturalHeight || srcImg.height || 0;
  if (!w || !h) return false;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(srcImg, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] < 255) return true;
  }
  return false;
}

export function compressVehicleCanvas(srcImg, bodyLength, fillBgHex = '#000000', { useAlphaBg = false, pakSize = 'pak64' } = {}) {
  const len = parseVehicleLength(bodyLength);
  if (pakSize === 'pak128') {
    return compressPak128Canvas(srcImg, len, (ctx, w, h) => fillCanvasBg(ctx, w, h, fillBgHex, useAlphaBg));
  }
  const srcW = srcImg.naturalWidth || srcImg.width;
  const srcH = srcImg.naturalHeight || srcImg.height;
  const rows = Math.max(1, Math.floor(srcH / 64));
  const { w: outW, h: rowH } = getCompressedUnitSize(len);
  const outH = (rowH + 1) * rows - 1;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  fillCanvasBg(ctx, outW, outH, fillBgHex, useAlphaBg);

  const rects = getStandardDirectionRects(len);
  for (let row = 0; row < rows; row++) {
    let cmpX = 0;
    const cmpY = (rowH + 1) * row;
    for (const r of rects) {
      const stdY = r.y + row * 64;
      if (r.x + r.w <= srcW && stdY + r.h <= srcH) {
        ctx.clearRect(cmpX, cmpY, r.w, r.h);
        ctx.drawImage(srcImg, r.x, stdY, r.w, r.h, cmpX, cmpY, r.w, r.h);
      }
      cmpX += r.w + 1;
    }
  }
  return outCanvas;
}

export function expandVehicleCanvas(srcImg, bodyLength, isBaseOrCombined = true, { useAlphaBg = false, pakSize = 'pak64' } = {}) {
  const len = parseVehicleLength(bodyLength);
  if (pakSize === 'pak128') {
    return expandPak128Canvas(srcImg, len, (ctx, w, h) => fillCanvasBg(ctx, w, h, isBaseOrCombined ? '#E7FFFF' : '#FFFFFF', isBaseOrCombined && useAlphaBg));
  }
  const srcW = srcImg.naturalWidth || srcImg.width;
  const srcH = srcImg.naturalHeight || srcImg.height;
  const { h: rowH } = getCompressedUnitSize(len);
  const rows = Math.max(1, Math.floor((srcH + 1) / (rowH + 1)));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = 512;
  outCanvas.height = 64 * rows;
  const ctx = outCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  fillCanvasBg(ctx, outCanvas.width, outCanvas.height, isBaseOrCombined ? '#E7FFFF' : '#FFFFFF', isBaseOrCombined && useAlphaBg);

  const rects = getStandardDirectionRects(len);
  for (let row = 0; row < rows; row++) {
    let cmpX = 0;
    const cmpY = (rowH + 1) * row;
    for (const r of rects) {
      const stdY = r.y + row * 64;
      if (cmpX + r.w <= srcW && cmpY + r.h <= srcH) {
        ctx.clearRect(r.x, stdY, r.w, r.h);
        ctx.drawImage(srcImg, cmpX, cmpY, r.w, r.h, r.x, stdY, r.w, r.h);
      }
      cmpX += r.w + 1;
    }
  }
  return outCanvas;
}

function swapLayoutTagInName(filename, toChar) {
  if (!filename) return filename;
  const replaced = filename.replace(/_[sc](1[0-2]|[0-9A-C])(def|paint|combined)/i, (_, lenChar, kind) => {
    return `_${toChar}${lenChar}${kind}`;
  });
  return replaced;
}

export class VehicleLayoutController {
  constructor(app) {
    this.app = app;
  }

  bindEvents() {
    const btnCompress = document.getElementById('btn-vehicle-compress');
    const btnExpand = document.getElementById('btn-vehicle-expand');
    if (btnCompress) btnCompress.onclick = () => this.convertBoth('compress');
    if (btnExpand) btnExpand.onclick = () => this.convertBoth('expand');
  }

  syncLengthFromFilename(filename) {
    if (!filename) return;
    const m = filename.match(/_[sc](1[0-2]|[0-9A-C])(def|paint|combined)/i) || filename.match(/_len([0-9A-C])0?/i);
    if (m) {
      const inp = document.getElementById('inp-vehicle-length');
      if (inp) inp.value = String(parseVehicleLength(m[1]));
    }
    const selPak = document.getElementById('sel-vehicle-pak');
    if (selPak) {
      selPak.value = /pak128/i.test(filename) ? 'pak128' : 'auto';
    }
  }

  convertBoth(mode) {
    const app = this.app;
    if (!app.baseImage && !app.maskImage) {
      alert('変換対象のベース画像またはマスク画像が読み込まれていません。');
      return;
    }

    const rawLen = document.getElementById('inp-vehicle-length')?.value || '8';
    const len = parseVehicleLength(rawLen);
    const refImg = app.baseImage || app.maskImage;
    const refW = refImg?.naturalWidth || refImg?.width || 0;
    const refH = refImg?.naturalHeight || refImg?.height || 0;
    const domPak = document.getElementById('sel-vehicle-pak')?.value || 'auto';
    const refImgData = extractImageDataSafe(refImg);
    let pakSize = detectVehiclePakSize(refW, refH, domPak, app.baseName || '');
    // 異長混在圧縮シートでは単一行高さ倍数と一致しないため、行別区切り検出で pak128/pak64 をフォールバック判定する
    let rowSpecs = null;
    if (!pakSize && mode === 'expand' && refImgData) {
      const s128 = detectCompressedRowSpecs(refImgData, 'pak128', len);
      const s64 = detectCompressedRowSpecs(refImgData, 'pak64', len);
      const valid128 = s128 && s128.length > 0 && s128.some(r => r.effW === refW);
      const valid64 = s64 && s64.length > 0 && s64.some(r => r.effW === refW);
      if (valid128 && !valid64) { pakSize = 'pak128'; rowSpecs = s128; }
      else if (valid64) { pakSize = 'pak64'; rowSpecs = s64; }
    }
    pakSize = pakSize || 'pak64';
    const useBgColorOnCompress = Boolean(document.getElementById('chk-vehicle-compress-bg')?.checked);
    const tagChar = mode === 'compress' ? 'c' : 's';

    // 行ごとに車両長が異なる混在シートを自動検出（単一長なら従来処理をそのまま利用）
    if (!rowSpecs && refImgData) {
      rowSpecs = mode === 'expand'
        ? detectCompressedRowSpecs(refImgData, pakSize, len)
        : detectStandardRowSpecs(refImgData, pakSize, len);
    }
    const isMixedRows = Array.isArray(rowSpecs) && rowSpecs.length > 1 && new Set(rowSpecs.map(r => r.len)).size > 1;
    const useRowSpecs = Array.isArray(rowSpecs) && rowSpecs.length > 0 && isMixedRows;

    const compressAny = (img, bgHex, useAlphaBg) => useRowSpecs
      ? compressMixedRowsCanvas(img, rowSpecs, pakSize, (ctx, w, h) => fillCanvasBg(ctx, w, h, bgHex, useAlphaBg))
      : compressVehicleCanvas(img, len, bgHex, { useAlphaBg, pakSize });
    const expandAny = (img, isBase, useAlphaBg) => useRowSpecs
      ? expandMixedRowsCanvas(img, rowSpecs, pakSize, (ctx, w, h) => fillCanvasBg(ctx, w, h, isBase ? '#E7FFFF' : '#FFFFFF', isBase && useAlphaBg))
      : expandVehicleCanvas(img, len, isBase, { useAlphaBg, pakSize });

    const convertMaskImage = (img) => {
      if (!img) return null;
      if (mode === 'compress') return compressAny(img, useBgColorOnCompress ? '#FFFFFF' : '#000000', false);
      return expandAny(img, false, false);
    };

    const hasRoofAlphaLayer = Array.isArray(app.layers) && app.layers.some(
      l => l?.layerType === 'structure' && String(l.name || '').startsWith('roof_equip_') && !l.transparentE7ffff
    );
    const hasRoofHandAlpha = Boolean(app.roofHandLayer?.hasDrawnPixels?.('base') && hasAlphaPixels(app.roofHandLayer.baseCanvas));
    const useAlphaBase = Boolean(app.baseHasAlpha || hasRoofAlphaLayer || hasRoofHandAlpha);

    let newBaseCanvas = null;
    if (app.baseImage) {
      if (mode === 'compress') {
        const bgBase = useBgColorOnCompress ? '#E7FFFF' : '#000000';
        newBaseCanvas = compressAny(app.baseImage, bgBase, useAlphaBase && !useBgColorOnCompress);
      } else {
        newBaseCanvas = expandAny(app.baseImage, true, useAlphaBase);
        if (useAlphaBase && !app.baseHasAlpha) {
          // 屋上32bitレイヤー併用時は展開後ベース内の #E7FFFF 背景も #AAAAAA00 へ変換して32bit統一する
          const bCtx = newBaseCanvas.getContext('2d');
          const bImg = bCtx.getImageData(0, 0, newBaseCanvas.width, newBaseCanvas.height);
          const bd = bImg.data;
          for (let i = 0; i < bd.length; i += 4) {
            if (bd[i] === 231 && bd[i + 1] === 255 && bd[i + 2] === 255) {
              bd[i] = 170; bd[i + 1] = 170; bd[i + 2] = 170; bd[i + 3] = 0;
            }
          }
          bCtx.putImageData(bImg, 0, 0);
        }
      }
    }

    // ストラクチャーの屋上機器レイヤー(roof_equip_*)も同じ配置・32bit透過背景へ変換する
    if (Array.isArray(app.layers) && app.layers.length > 0) {
      const { w: cmpW } = pakSize === 'pak128' ? getPak128CompressedUnitSize(len) : getCompressedUnitSize(len);
      const stdW = pakSize === 'pak128' ? PAK128_STD_WIDTH : 512;
      const stdH = pakSize === 'pak128' ? PAK128_TILE_SIZE : 64;
      app.layers.forEach((layer) => {
        if (!layer || layer.layerType !== 'structure' || !layer.imageElement) return;
        const lw = layer.imageElement.naturalWidth || layer.imageElement.width || 0;
        const lh = layer.imageElement.naturalHeight || layer.imageElement.height || 0;
        const isStdLayer = lw === stdW && lh >= stdH;
        const isCmpLayer = Math.abs(lw - cmpW) <= 1;
        if (mode === 'expand' && (isCmpLayer || useRowSpecs)) {
          const next = expandAny(layer.imageElement, true, !layer.transparentE7ffff);
          layer.imageElement = next;
          layer._srcData = null;
          layer.corners = [[0, 0], [next.width, 0], [next.width, next.height], [0, next.height]];
        } else if (mode === 'compress' && isStdLayer) {
          const bg = layer.transparentE7ffff ? '#E7FFFF' : '#000000';
          const next = compressAny(layer.imageElement, bg, !layer.transparentE7ffff);
          layer.imageElement = next;
          layer._srcData = null;
          layer.corners = [[0, 0], [next.width, 0], [next.width, next.height], [0, next.height]];
        }
      });
    }

    // 登録済みの全マスク画像を先に変換し、非アクティブマスクのサイズ不一致による破損を防ぐ
    const convertedMasks = [];
    if (app.maskMgr && app.maskMgr.items.length > 0) {
      app.maskMgr.saveActiveStateFromApp();
      app.maskMgr.items.forEach((m, index) => {
        const canvas = convertMaskImage(m.image);
        if (canvas) {
          convertedMasks.push({ index, canvas, name: swapLayoutTagInName(m.name, tagChar) });
        }
      });
    } else if (app.maskImage) {
      const canvas = convertMaskImage(app.maskImage);
      if (canvas) {
        convertedMasks.push({ index: 0, canvas, name: swapLayoutTagInName(app.maskName, tagChar) });
      }
    }

    const nextBaseName = swapLayoutTagInName(app.baseName, tagChar);
    if (newBaseCanvas) {
      app.applyBaseImage(newBaseCanvas, nextBaseName, { resetMask: false, resetDat: false, isTransform: true });
    }
    if (convertedMasks.length > 0) {
      if (app.maskMgr?.applyTransformedMasks) {
        app.maskMgr.applyTransformedMasks(convertedMasks);
      } else {
        app.applyMaskImage(convertedMasks[0].canvas, convertedMasks[0].name);
      }
    }

    app.markDirty();
    app.zoomFit();
    app.render();

    const info = document.getElementById('lbl-vehicle-status');
    if (info && newBaseCanvas) {
      const modeName = mode === 'compress' ? '圧縮配置' : '標準配置';
      const lenLabel = useRowSpecs ? `[${rowSpecs.map(r => r.len).join(',')}]` : `${len}`;
      info.textContent = `変換完了 (${pakSize} / ${modeName} / 長さ=${lenLabel}): ${newBaseCanvas.width}×${newBaseCanvas.height}px`;
    }
  }
}