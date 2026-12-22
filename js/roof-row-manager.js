// 屋上機器ツールの行別構成（複数両・複数行）管理・UI同期ヘルパー
import {
  getVehicleDirectionRects,
  DEFAULT_ROOF_OFFSET_Y,
  resolveRoofOffsetY
} from './roof-equipment-projection.js';
import { PANTOGRAPH_TYPES, resolvePantoGroundZ } from './roof-pantograph-templates.js';
import { inferVehicleLengthFromName } from './vehicle-template-builder.js';
import {
  PAK128_STD_WIDTH,
  PAK128_TILE_SIZE,
  isPak128StandardSize,
  findPak128CompressedSpecByWidth,
  detectVehiclePakSize,
  PAK128_CMP_TOP_PAD
} from './pak128-vehicle-layout.js';
import { enhanceBaseRowSpecWithMixed } from './roof-mixed-layout.js';

export const ROOF_GRID_WIDTH = 12;
export const ROOF_GRID_ROWS_PER_LEN = 4;

// 空の1行分屋上機器構成を生成する
export function createEmptyRowConfig(length = 8, pantographs = [], roofOffsetY = DEFAULT_ROOF_OFFSET_Y) {
  const len = Math.max(3, Math.min(12, parseInt(length, 10) || 8));
  const gridW = ROOF_GRID_WIDTH;
  const gridH = ROOF_GRID_ROWS_PER_LEN * len;
  const pList = Array.isArray(pantographs) ? pantographs : [];
  return {
    length: len,
    gridW,
    gridH,
    roofOffsetY: resolveRoofOffsetY(roofOffsetY),
    heightMap: new Uint8Array(gridW * gridH),
    colorMap: new Uint8ClampedArray(gridW * gridH * 4),
    pantographs: pList,
    selectedPantoId: pList[0]?.id || null,
    undoStack: []
  };
}

// 別行の構成（高さマップ・色マップ・パンタグラフ・屋根オフセット）をディープコピーする
export function cloneRowConfig(src, allocPantoId) {
  const len = src?.length || 8;
  const gridW = src?.gridW || ROOF_GRID_WIDTH;
  const gridH = src?.gridH || (ROOF_GRID_ROWS_PER_LEN * len);
  const pList = (src?.pantographs || []).map(p => ({
    ...p,
    id: allocPantoId ? allocPantoId() : `${p.id}_c`,
    colors: { ...(p.colors || {}) }
  }));
  return {
    length: len,
    gridW,
    gridH,
    roofOffsetY: resolveRoofOffsetY(src?.roofOffsetY),
    heightMap: new Uint8Array(src?.heightMap || (gridW * gridH)),
    colorMap: new Uint8ClampedArray(src?.colorMap || (gridW * gridH * 4)),
    pantographs: pList,
    selectedPantoId: pList[0]?.id || null,
    undoStack: []
  };
}

// 1行分の構成を新しい車体長(length)へリサイズする
export function resizeRowConfigLength(cfg, nextLen) {
  const len = Math.max(3, Math.min(12, parseInt(nextLen, 10) || 8));
  const gridW = cfg.gridW || ROOF_GRID_WIDTH;
  const prevH = cfg.gridH || (ROOF_GRID_ROWS_PER_LEN * (cfg.length || 8));
  const nextH = ROOF_GRID_ROWS_PER_LEN * len;
  if (cfg.length === len && cfg.heightMap.length === gridW * nextH) return;

  const nh = new Uint8Array(gridW * nextH);
  const nc = new Uint8ClampedArray(gridW * nextH * 4);
  const copyRows = Math.min(prevH, nextH);
  for (let y = 0; y < copyRows; y++) {
    for (let x = 0; x < gridW; x++) {
      const idx = y * gridW + x;
      nh[idx] = cfg.heightMap[idx];
      nc[idx * 4] = cfg.colorMap[idx * 4];
      nc[idx * 4 + 1] = cfg.colorMap[idx * 4 + 1];
      nc[idx * 4 + 2] = cfg.colorMap[idx * 4 + 2];
      nc[idx * 4 + 3] = cfg.colorMap[idx * 4 + 3];
    }
  }
  cfg.length = len;
  cfg.gridH = nextH;
  cfg.heightMap = nh;
  cfg.colorMap = nc;
}

// ベース画像サイズ・ファイル名・実画素から pak規格・レイアウト方式・行別車体長・行数を自動推定する
export function detectBaseImageRowSpec(baseImg, fallbackLength = 8, baseName = '') {
  return enhanceBaseRowSpecWithMixed(baseImg, detectBaseImageRowSpecCore(baseImg, fallbackLength, baseName), fallbackLength);
}

function detectBaseImageRowSpecCore(baseImg, fallbackLength = 8, baseName = '') {
  const bw = baseImg?.naturalWidth || baseImg?.width || 0;
  const bh = baseImg?.naturalHeight || baseImg?.height || 0;
  const defLen = Math.max(3, Math.min(12, parseInt(fallbackLength, 10) || 8));
  if (!bw || !bh) return { pakSize: 'pak64', layoutMode: 'standard', rows: 1, length: defLen, recognized: false };

  if (isPak128StandardSize(bw, bh)) {
    const inferred = inferVehicleLengthFromName(baseName);
    const stdLen = (inferred && inferred >= 3 && inferred <= 12) ? inferred : defLen;
    return {
      pakSize: 'pak128',
      layoutMode: 'standard',
      rows: Math.max(1, Math.min(16, Math.floor(bh / PAK128_TILE_SIZE) || 1)),
      length: stdLen,
      recognized: true
    };
  }

  const p128Cmp = detectVehiclePakSize(bw, bh, 'auto', baseName) === 'pak128'
    ? findPak128CompressedSpecByWidth(bw, bh)
    : null;
  if (p128Cmp) {
    const rows = Math.max(1, Math.min(16, Math.floor((bh + 1) / (p128Cmp.unitH + 1)) || 1));
    return { pakSize: 'pak128', layoutMode: 'compressed', rows, length: p128Cmp.length, recognized: true };
  }

  if (bw === 512 && bh >= 64) {
    const inferred = inferVehicleLengthFromName(baseName);
    const stdLen = (inferred && inferred >= 3 && inferred <= 12) ? inferred : defLen;
    return {
      pakSize: 'pak64',
      layoutMode: 'standard',
      rows: Math.max(1, Math.min(16, Math.floor(bh / 64) || 1)),
      length: stdLen,
      recognized: true
    };
  }

  // 圧縮配置の幅・高さに一致する車両長を探索（現在長を優先）
  const candidates = [defLen, 8, 3, 4, 5, 6, 7, 9, 10, 11, 12];
  for (const len of candidates) {
    const u = getVehicleDirectionRects(len, 'compressed', 'pak64');
    if (Math.abs(bw - u.outW) <= 1) {
      const rows = Math.max(1, Math.min(16, Math.floor((bh + 1) / (u.outH + 1)) || 1));
      return { pakSize: 'pak64', layoutMode: 'compressed', rows, length: len, recognized: true };
    }
  }

  return { pakSize: 'pak64', layoutMode: 'standard', rows: 1, length: defLen, recognized: false };
}

// 屋上機器キャンバス（標準 ↔ 圧縮配置, pak64/pak128 対応）を別レイアウトへ変換する
export function convertRoofCanvasLayout(srcCanvas, targetLayout, fallbackLength = 8, createCanvas = null) {
  if (!srcCanvas) return null;
  const sw = srcCanvas.naturalWidth || srcCanvas.width || 0;
  const sh = srcCanvas.naturalHeight || srcCanvas.height || 0;
  if (!sw || !sh) return srcCanvas;

  const srcSpec = detectBaseImageRowSpec(srcCanvas, fallbackLength);
  if (!srcSpec.recognized || srcSpec.layoutMode === targetLayout) return srcCanvas;

  const pakSize = srcSpec.pakSize || 'pak64';
  const stdH = pakSize === 'pak128' ? PAK128_TILE_SIZE : 64;
  const topPad = pakSize === 'pak128' ? PAK128_CMP_TOP_PAD : 0;
  const len = targetLayout === 'standard' ? srcSpec.length : (Math.max(3, Math.min(12, parseInt(fallbackLength, 10) || srcSpec.length)));
  const srcInfo = getVehicleDirectionRects(srcSpec.length, srcSpec.layoutMode, pakSize);
  const dstInfo = getVehicleDirectionRects(len, targetLayout, pakSize);
  const srcStepY = srcSpec.layoutMode === 'compressed' ? (srcInfo.outH + 1) : stdH;
  const dstStepY = targetLayout === 'compressed' ? (dstInfo.outH + 1) : stdH;
  const rows = Math.max(1, Math.floor((sh + (srcSpec.layoutMode === 'compressed' ? 1 : 0)) / srcStepY));
  const dstH = targetLayout === 'compressed' ? (dstStepY * rows - 1) : (stdH * rows);

  const makeCanvas = createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });
  const out = makeCanvas(dstInfo.outW, dstH);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, dstInfo.outW, dstH);

  for (let r = 0; r < rows; r++) {
    const syOff = r * srcStepY;
    const dyOff = r * dstStepY;
    Object.values(srcInfo.rects).forEach((sr) => {
      const dr = dstInfo.rects[sr.dir];
      if (!dr) return;
      if (pakSize === 'pak128') {
        const copyTop = Math.min(topPad, srcSpec.layoutMode === 'standard' ? sr.y : topPad, targetLayout === 'standard' ? dr.y : topPad);
        const cw = Math.min(sr.w, dr.w);
        const ch = Math.min(sr.h + copyTop, dr.h + copyTop);
        const dx = dr.x + Math.round((dr.w - cw) / 2);
        const sy = syOff + (sr.y - copyTop);
        const dy = dyOff + (dr.y - copyTop);
        if (sr.x + cw <= sw && sy >= 0 && sy + ch <= sh) {
          ctx.drawImage(srcCanvas, sr.x, sy, cw, ch, dx, dy, cw, ch);
        }
        return;
      }
      const cw = Math.min(sr.w, dr.w);
      const ch = Math.min(sr.h, dr.h);
      const dx = dr.x + Math.round((dr.w - cw) / 2);
      const dy = dyOff + dr.y + (sr.dir === 'S' || sr.dir === 'E' || sr.dir === 'SE' ? (dr.h - ch) : 0);
      if (sr.x + cw <= sw && syOff + sr.y + ch <= sh) {
        ctx.drawImage(srcCanvas, sr.x, syOff + sr.y, cw, ch, dx, dy, cw, ch);
      }
    });
  }
  return out;
}

// プレビュー表示領域幅に合わせて初期ズーム倍率（標準は全8方向が見える倍率）を計算する
export function computeFitPreviewZoom(layoutMode, viewportWidth = 0, pakSize = 'pak64') {
  if (layoutMode !== 'standard') return pakSize === 'pak128' ? 2.0 : 3.0;
  const stdW = pakSize === 'pak128' ? PAK128_STD_WIDTH : 512;
  const avail = viewportWidth > 0 ? Math.max(256, viewportWidth - 28) : 768;
  const raw = Math.floor((avail / stdW) * 2) / 2;
  return Math.max(0.5, Math.min(2.0, raw));
}

// ベース画像に合わせて出力配置・pak規格と適用先モードを解決する（未認識画像はUI選択を優先）
export function resolveTargetLayoutForBase(baseImg, requestedLayout, fallbackLength = 8, baseName = '', fallbackPakSize = 'pak64') {
  if (!baseImg) return { pakSize: fallbackPakSize, layoutMode: requestedLayout, converted: false, baseSpec: null };
  const baseSpec = detectBaseImageRowSpec(baseImg, fallbackLength, baseName);
  if (!baseSpec.recognized) return { pakSize: fallbackPakSize, layoutMode: requestedLayout, converted: false, baseSpec };
  return {
    pakSize: baseSpec.pakSize || fallbackPakSize,
    layoutMode: baseSpec.layoutMode,
    converted: baseSpec.layoutMode !== requestedLayout,
    baseSpec
  };
}

// 行タブ表示用の構成要約ラベルを返す
export function summarizeRowBadge(cfg) {
  if (!cfg) return '空';
  const pCount = cfg.pantographs?.length || 0;
  let hasCells = false;
  const hm = cfg.heightMap;
  const cm = cfg.colorMap;
  if (hm && cm) {
    for (let i = 0; i < hm.length; i++) {
      if (hm[i] > 0 && cm[i * 4 + 3] > 0) {
        hasCells = true;
        break;
      }
    }
  }
  const parts = [];
  if (pCount > 0) parts.push(`P${pCount}`);
  if (hasCells) parts.push('機');
  const oy = resolveRoofOffsetY(cfg.roofOffsetY);
  if (Math.abs(oy - DEFAULT_ROOF_OFFSET_Y) >= 0.05) {
    parts.push(`Y:${oy.toFixed(1)}`);
  }
  return parts.length > 0 ? parts.join('+') : '空';
}

// 行タブ・複製元セレクト・行削除ボタンのDOMを更新する
export function renderRoofRowBarDOM(ctrl) {
  ctrl._commitActiveRowMeta();
  const tabsEl = document.getElementById('re-row-tabs');
  const copySel = document.getElementById('sel-re-copy-row');
  const delBtn = document.getElementById('btn-re-row-del');
  const inpCount = document.getElementById('inp-re-row-count');
  if (inpCount) inpCount.value = String(ctrl.rowConfigs.length);
  if (delBtn) delBtn.disabled = ctrl.rowConfigs.length <= 1;

  if (tabsEl) {
    tabsEl.innerHTML = '';
    ctrl.rowConfigs.forEach((cfg, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `re-row-tab${idx === ctrl.activeRowIdx ? ' active' : ''}`;
      btn.textContent = `行${idx + 1} (len${cfg.length || 8}:${summarizeRowBadge(cfg)})`;
      btn.onclick = () => ctrl.switchRow(idx);
      tabsEl.appendChild(btn);
    });
  }

  if (copySel) {
    const prevVal = copySel.value;
    copySel.innerHTML = '';
    ctrl.rowConfigs.forEach((_, idx) => {
      if (idx === ctrl.activeRowIdx) return;
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = `行${idx + 1} (len${ctrl.rowConfigs[idx]?.length || 8}:${summarizeRowBadge(ctrl.rowConfigs[idx])})`;
      copySel.appendChild(opt);
    });
    if (copySel.options.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '(他行なし)';
      copySel.appendChild(opt);
    } else if (prevVal && Array.from(copySel.options).some(o => o.value === prevVal)) {
      copySel.value = prevVal;
    }
    copySel.disabled = ctrl.rowConfigs.length <= 1;
  }
}

// アクティブ行のパンタグラフ一覧DOMを更新する
export function renderPantoListDOM(ctrl) {
  const listEl = document.getElementById('re-panto-list');
  if (!listEl) return;
  listEl.innerHTML = '';
  if (ctrl.pantographs.length === 0) {
    listEl.innerHTML = '<div class="info-text">パンタグラフ未配置（「＋ パンタグラフ追加」で追加可能）</div>';
    return;
  }
  ctrl.pantographs.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = `re-panto-row${p.id === ctrl.selectedPantoId ? ' active' : ''}`;
    const typeLabel = PANTOGRAPH_TYPES.find(t => t.id === p.type)?.label || p.type;
    const pct = Math.round((Number(p.vNorm) || 0) * 100);
    const posText = pct > 0 ? `前${pct}%` : (pct < 0 ? `後${Math.abs(pct)}%` : '中央(0%)');
    const effBase = p.baseType || (ctrl.pakSize === 'pak128' ? 'standard' : 'none');
    const baseLabel = effBase === 'shinkansen' ? '新幹線台座' : (effBase === 'none' ? '台座なし' : '在来線台座');
    const gz = resolvePantoGroundZ(p, ctrl.pakSize).toFixed(1);
    row.innerHTML = `<span><b>P${idx + 1}</b> ${typeLabel} / ${p.raised ? '上げ▲' : '下げ▼'} / ${baseLabel}(Z:${gz}) / 位置:${posText}</span>`;
    row.onclick = () => {
      ctrl.selectedPantoId = p.id;
      ctrl._commitActiveRowMeta();
      ctrl._syncPantoControls();
      ctrl._redrawGrid();
    };
    listEl.appendChild(row);
  });
}

// 選択中パンタグラフのプロパティUI値を同期する
export function syncPantoControlsDOM(ctrl) {
  const p = ctrl._getSelectedPanto();
  const props = document.getElementById('re-panto-props');
  if (!props) return;
  props.style.opacity = p ? '1' : '0.45';
  props.style.pointerEvents = p ? 'auto' : 'none';
  if (!p) return;

  const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
  setV('sel-re-panto-type', p.type);
  // スライダーは左が前(+vNorm)・右が後(-vNorm)のため反転値を設定
  setV('rng-re-panto-v', -Math.round((Number(p.vNorm) || 0) * 100));
  setV('sel-re-panto-facing', p.facing);
  setV('sel-re-panto-base', p.baseType || (ctrl.pakSize === 'pak128' ? 'standard' : 'none'));
  const maxH = ctrl.pakSize === 'pak128' ? 6.0 : 4.0;
  const gzEl = document.getElementById('inp-re-panto-gz');
  if (gzEl) {
    gzEl.max = maxH.toFixed(1);
    gzEl.value = resolvePantoGroundZ(p, ctrl.pakSize, maxH).toFixed(1);
  }
  setV('sel-re-panto-preset', p.presetId || 'dark_steel');
  setV('inp-re-pc-frame', p.colors.frame);
  setV('inp-re-pc-shoe', p.colors.shoe);
  setV('inp-re-pc-ins', p.colors.insulator);
  setV('inp-re-pc-base', p.colors.base || '#464C54');
  setV('inp-re-panto-scale', p.scale);
  document.querySelectorAll('input[name="re-panto-state"]').forEach(r => {
    r.checked = (r.value === 'up') === Boolean(p.raised);
  });
}
