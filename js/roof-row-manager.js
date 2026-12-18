// 屋上機器ツールの行別構成（複数両・複数行）管理・UI同期ヘルパー
import {
  getVehicleDirectionRects,
  DEFAULT_ROOF_OFFSET_Y,
  resolveRoofOffsetY
} from './roof-equipment-projection.js';
import { PANTOGRAPH_TYPES } from './roof-pantograph-templates.js';

export const ROOF_GRID_WIDTH = 12;
export const ROOF_GRID_ROWS_PER_LEN = 4;

// 空の1行分屋上機器構成を生成する
export function createEmptyRowConfig(length = 8, pantographs = [], roofOffsetY = DEFAULT_ROOF_OFFSET_Y) {
  const len = Math.max(4, Math.min(12, parseInt(length, 10) || 8));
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
  const len = Math.max(4, Math.min(12, parseInt(nextLen, 10) || 8));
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

// ベース画像サイズからレイアウト方式・車体長・行数を自動推定する
export function detectBaseImageRowSpec(baseImg, fallbackLength = 8) {
  const bw = baseImg?.naturalWidth || baseImg?.width || 0;
  const bh = baseImg?.naturalHeight || baseImg?.height || 0;
  const defLen = Math.max(4, Math.min(12, parseInt(fallbackLength, 10) || 8));
  if (!bw || !bh) return { layoutMode: 'standard', rows: 1, length: defLen };

  if (bw === 512) {
    return {
      layoutMode: 'standard',
      rows: Math.max(1, Math.min(16, Math.floor(bh / 64) || 1)),
      length: defLen
    };
  }

  // 圧縮配置の幅・高さに一致する車両長を探索（現在長を優先）
  const candidates = [defLen, 8, 4, 5, 6, 7, 9, 10, 11, 12];
  for (const len of candidates) {
    const u = getVehicleDirectionRects(len, 'compressed');
    if (Math.abs(bw - u.outW) <= 1) {
      const rows = Math.max(1, Math.min(16, Math.floor((bh + 1) / (u.outH + 1)) || 1));
      return { layoutMode: 'compressed', rows, length: len };
    }
  }

  return { layoutMode: 'standard', rows: 1, length: defLen };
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
      btn.textContent = `行${idx + 1} (${summarizeRowBadge(cfg)})`;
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
      opt.textContent = `行${idx + 1} (${summarizeRowBadge(ctrl.rowConfigs[idx])})`;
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
    row.innerHTML = `<span><b>P${idx + 1}</b> ${typeLabel} / ${p.raised ? '上げ▲' : '下げ▼'} / 位置:${posText}</span>`;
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
  setV('sel-re-panto-preset', p.presetId || 'dark_steel');
  setV('inp-re-pc-frame', p.colors.frame);
  setV('inp-re-pc-shoe', p.colors.shoe);
  setV('inp-re-pc-ins', p.colors.insulator);
  setV('inp-re-panto-scale', p.scale);
  document.querySelectorAll('input[name="re-panto-state"]').forEach(r => {
    r.checked = (r.value === 'up') === Boolean(p.raised);
  });
}
