import { rgbToHsv, normalizeColorHex, parseHexColor, colorHexToCss } from './color-utils.js';

export function isAlphaSupportedTarget(targetType) {
  return targetType === 'base' || targetType === 'mask' || targetType === 'roofBase' || targetType === 'roofMask';
}

function normalizePaletteTarget(targetType) {
  if (targetType === 'roofBase') return 'base';
  if (targetType === 'roofMask') return 'mask';
  return targetType;
}

export function getAircraftTotalHeightMeters() {
  const raw = parseFloat(document.getElementById('inp-aircraft-height')?.value);
  return Number.isFinite(raw) && raw > 0 ? raw : 12.5;
}

// 平面定義図パレットの基準全高表示と単位suffix/step/maxを現在値へ合わせる
export function syncAircraftRampUI() {
  const totalH = getAircraftTotalHeightMeters();
  const refLbl = document.getElementById('lbl-aircraft-ramp-ref-height');
  if (refLbl) refLbl.textContent = `基準全高: ${totalH.toFixed(1)} m (100% = 全高)`;

  const unit = document.getElementById('sel-aircraft-ramp-unit')?.value || '%';
  const maxInp = document.getElementById('inp-aircraft-ramp-max');
  const minInp = document.getElementById('inp-aircraft-ramp-min');
  const isMeters = unit === 'm';

  document.querySelectorAll('.aircraft-ramp-unit-suffix').forEach((el) => {
    el.textContent = isMeters ? 'm' : '%';
  });

  [maxInp, minInp].forEach((inp) => {
    if (!inp) return;
    inp.min = '0';
    inp.max = isMeters ? String(totalH) : '100';
    inp.step = isMeters ? '0.1' : '1';
  });
}

const DEFAULT_AIRCRAFT_PALETTE = [
  '#FF0000', // 胴体用 (Hue 0)
  '#00E600', // 主翼用 (Hue 120)
  '#0044FF', // 垂直尾翼用 (Hue 224)
  '#E6E600', // 水平尾翼用 (Hue 60)
  '#E600E6', // エンジン用 (Hue 300)
  '#00D4E6'  // その他部品用 (Hue 185)
];

export function getCurrentPaletteColors(editor) {
  const pm = editor.app.paletteManager;
  const kind = normalizePaletteTarget(editor.targetType);
  if (kind === 'aircraftPlan') {
    const ac = editor.app.aircraftCtrl;
    if (ac) {
      if (!ac.planPalette || ac.planPalette.length === 0) {
        ac.planPalette = [...DEFAULT_AIRCRAFT_PALETTE];
      }
      return [...ac.planPalette];
    }
    return [...DEFAULT_AIRCRAFT_PALETTE];
  }
  if (kind === 'deftile') {
    if (editor.customDeftilePalette && editor.customDeftilePalette.length > 0) {
      return [...editor.customDeftilePalette];
    }
    const maxFloors = editor.app.deftileBuilder?.getOptions().maxFloors || 4;
    const steps = maxFloors + 1;
    const cols = [];
    for (let i = 0; i < steps; i++) {
      const v = Math.round((i / Math.max(1, steps - 1)) * 255);
      cols.push(`#${v.toString(16).padStart(2, '0').toUpperCase().repeat(3)}`);
    }
    return cols.reverse();
  }
  if (kind === 'base') {
    if (pm.basePalette.length === 0) pm.generateBasePalette();
    const cols = [...pm.basePalette];
    if (editor.app.specialColors && editor.app.specialColors.size > 0) {
      cols.push(...Array.from(editor.app.specialColors));
    }
    return cols;
  }
  return [...pm.maskPalette];
}

// 現在の編集対象パレットへ任意の色を追加する (#RRGGBB / #RRGGBBAA 両対応)
export function addColorToCurrentPalette(editor, hex) {
  const up = normalizeColorHex(hex);
  if (!up) return false;
  const pm = editor.app.paletteManager;
  const kind = normalizePaletteTarget(editor.targetType);
  let added = false;

  if (kind === 'aircraftPlan') {
    const ac = editor.app.aircraftCtrl;
    const rgb6 = up.slice(0, 7);
    if (ac) {
      if (!ac.planPalette) ac.planPalette = [...DEFAULT_AIRCRAFT_PALETTE];
      if (!ac.planPalette.includes(rgb6)) {
        ac.planPalette.push(rgb6);
        added = true;
      }
    }
    editor.currentColor = rgb6;
  } else if (kind === 'deftile') {
    const rgb6 = up.slice(0, 7);
    if (!editor.customDeftilePalette || editor.customDeftilePalette.length === 0) {
      editor.customDeftilePalette = getCurrentPaletteColors(editor);
    }
    if (!editor.customDeftilePalette.includes(rgb6)) {
      editor.customDeftilePalette.push(rgb6);
      added = true;
    }
    editor.currentColor = rgb6;
  } else if (kind === 'mask') {
    added = pm.addColorToMaskPalette(up);
    editor.currentColor = up;
  } else {
    added = pm.addColorToBasePalette(up);
    editor.currentColor = up;
  }

  renderEditorPaletteUI(editor);
  return added;
}

// 現在の編集対象パレットから色を削除する
export function removeColorFromCurrentPalette(editor, hex) {
  const up = normalizeColorHex(hex) || String(hex || '').trim().toUpperCase();
  const pm = editor.app.paletteManager;
  const kind = normalizePaletteTarget(editor.targetType);
  if (kind === 'mask') {
    pm.removeColorFromMaskPalette(up);
  } else if (kind === 'base') {
    pm.removeColorFromBasePalette(up);
  } else if (kind === 'deftile') {
    if (!editor.customDeftilePalette || editor.customDeftilePalette.length === 0) {
      editor.customDeftilePalette = getCurrentPaletteColors(editor);
    }
    editor.customDeftilePalette = editor.customDeftilePalette.filter(c => c !== up);
  } else if (kind === 'aircraftPlan' && editor.app.aircraftCtrl) {
    editor.app.aircraftCtrl.planPalette = (editor.app.aircraftCtrl.planPalette || []).filter(c => c !== up);
  }
  renderEditorPaletteUI(editor);
}

export function renderEditorPaletteUI(editor) {
  const container = document.getElementById('paint-palette-slots');
  const emptyMsg = document.getElementById('paint-palette-empty-msg');
  if (!container) return;
  container.innerHTML = '';

  const pm = editor.app.paletteManager;
  const kind = normalizePaletteTarget(editor.targetType);
  const baseTools = document.getElementById('base-palette-tools');
  const maskTools = document.getElementById('mask-palette-tools');
  const aircraftTools = document.getElementById('aircraft-palette-tools');

  if (baseTools) baseTools.style.display = kind === 'base' ? 'block' : 'none';
  if (kind === 'base') {
    const inpMax = document.getElementById('inp-gray-max');
    const inpMin = document.getElementById('inp-gray-min');
    const inpSteps = document.getElementById('inp-gray-steps');
    if (inpMax) inpMax.value = pm.basePaletteConfig?.brightestHex || '#FEFEFE';
    if (inpMin) inpMin.value = pm.basePaletteConfig?.darkestHex || '#404040';
    if (inpSteps) inpSteps.value = String(pm.basePaletteConfig?.steps || 32);
  }
  if (maskTools) maskTools.style.display = kind === 'mask' ? 'block' : 'none';
  if (aircraftTools) {
    aircraftTools.style.display = kind === 'aircraftPlan' ? 'block' : 'none';
    if (kind === 'aircraftPlan') syncAircraftRampUI();
  }

  const colors = getCurrentPaletteColors(editor);
  if (emptyMsg) emptyMsg.style.display = colors.length === 0 ? 'block' : 'none';

  const maxFloors = editor.app.deftileBuilder?.getOptions().maxFloors || 4;
  const totalHeightM = parseFloat(document.getElementById('inp-aircraft-height')?.value) || 12.5;
  const editableLimit = kind === 'base' ? pm.basePalette.length : colors.length;

  colors.forEach((hex, idx) => {
    const normHex = normalizeColorHex(hex) || String(hex || '').toUpperCase();
    const [r, g, b, a] = parseHexColor(hex);
    const pct = Math.round((a / 255) * 100);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'palette-color-btn';
    btn.dataset.color = normHex;
    btn.dataset.paletteIndex = String(idx);
    btn.style.setProperty('--swatch-color', colorHexToCss(hex));
    if (a < 255) {
      const badge = document.createElement('span');
      badge.className = 'palette-alpha-badge';
      badge.textContent = a === 0 ? '透明' : `${pct}%`;
      btn.appendChild(badge);
    }

    const isEditable = idx < editableLimit;
    const alphaDesc = a < 255 ? ` [A:${a} / ${pct}%]` : '';
    const colorLabel = pm.getColorLabel?.(hex) || '';
    const labelPrefix = colorLabel ? `[${colorLabel}] ` : '';
    if (editor.targetType === 'aircraftPlan') {
      const [h, , v] = rgbToHsv(r, g, b);
      const meters = ((v / 100) * totalHeightM).toFixed(2);
      btn.title = `${labelPrefix}${hex} (色相H=${h}° / 高さV=${v}% ≈ ${meters}m | ダブルクリック・長タップで編集 / 右クリックで削除)`;
    } else if (editor.targetType === 'deftile') {
      const val = r;
      const fl = ((val / 255) * maxFloors).toFixed(1);
      btn.title = `${labelPrefix}${hex} (${fl}階相当 / ダブルクリック・長タップで編集 / 右クリックで削除)`;
    } else if (editor.targetType === 'mask') {
      btn.title = `${labelPrefix}${hex}${alphaDesc} (ダブルクリック・長タップで編集 / 右クリックで削除)`;
    } else {
      btn.title = isEditable ? `${labelPrefix}${hex}${alphaDesc} (ダブルクリック・長タップで編集 / 右クリックで削除)` : `${hex} (特殊色)`;
    }

    const openColorEdit = async () => {
      if (!isEditable) return;
      const allowAlpha = isAlphaSupportedTarget(editor.targetType);
      const picked = await editor.app.colorPicker.open(hex, { enableAlpha: allowAlpha });
      if (!picked) return;
      const up = normalizeColorHex(picked) || picked.toUpperCase();
      if (kind === 'aircraftPlan') {
        const ac = editor.app.aircraftCtrl;
        if (ac && ac.planPalette) ac.planPalette[idx] = up;
      } else if (kind === 'deftile') {
        const list = getCurrentPaletteColors(editor);
        list[idx] = up;
        editor.customDeftilePalette = list;
      } else {
        pm.updatePaletteColorAt(kind, idx, up);
      }
      editor.currentColor = up;
      renderEditorPaletteUI(editor);
    };

    btn.ondblclick = (e) => {
      e.preventDefault();
      openColorEdit();
    };

    let pressTimer = null;
    let longPressed = false;
    let startPos = [0, 0];
    const cancelPress = () => {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      longPressed = false;
      startPos = [e.clientX, e.clientY];
      cancelPress();
      pressTimer = setTimeout(() => { longPressed = true; openColorEdit(); }, 500);
    });
    btn.addEventListener('pointermove', (e) => {
      if (pressTimer && Math.hypot(e.clientX - startPos[0], e.clientY - startPos[1]) > 8) cancelPress();
    });
    btn.addEventListener('pointerup', cancelPress);
    btn.addEventListener('pointercancel', cancelPress);
    btn.addEventListener('pointerleave', cancelPress);

    btn.onclick = (e) => {
      if (longPressed) { longPressed = false; e.preventDefault(); return; }
      editor.currentColor = normHex;
      editor.selectedPaletteIndex = idx;
      updateEditorCurrentColorUI(editor);
      if (colorLabel) editor._showHint(`🎨 ${hex} (${colorLabel})`);
    };

    if (isEditable) {
      btn.oncontextmenu = (e) => {
        e.preventDefault();
        if (confirm(`パレットから色 ${hex} を削除しますか？`)) {
          removeColorFromCurrentPalette(editor, hex);
        }
      };
    }

    container.appendChild(btn);
  });

  const curNorm = normalizeColorHex(editor.currentColor) || String(editor.currentColor || '').toUpperCase();
  const hasCur = colors.some((c) => (normalizeColorHex(c) || String(c || '').toUpperCase()) === curNorm);
  if (colors.length > 0 && !hasCur) {
    editor.currentColor = colors[0];
    editor.selectedPaletteIndex = 0;
  }
  updateEditorCurrentColorUI(editor);
}

// 現在の描画色がパレット内のどのインデックスと一致するか判定する（一致なしは -1）
export function resolveSelectedPaletteIndex(editor) {
  if (!editor) return -1;
  const colors = getCurrentPaletteColors(editor);
  if (!Array.isArray(colors) || colors.length === 0) {
    editor.selectedPaletteIndex = -1;
    return -1;
  }
  const curHex = normalizeColorHex(editor.currentColor) || String(editor.currentColor || '').toUpperCase();
  const curIdx = Number.isInteger(editor.selectedPaletteIndex) ? editor.selectedPaletteIndex : -1;
  if (curIdx >= 0 && curIdx < colors.length) {
    const slotHex = normalizeColorHex(colors[curIdx]) || String(colors[curIdx] || '').toUpperCase();
    if (slotHex === curHex) return curIdx;
  }
  const matched = colors.findIndex((c) => (normalizeColorHex(c) || String(c || '').toUpperCase()) === curHex);
  editor.selectedPaletteIndex = matched;
  return matched;
}

// パレット色が選択されている状態で、ホイール方向(delta>0で次色、delta<0で前色)に応じて隣の色へ切り替える
export function stepPaletteColorByDelta(editor, delta) {
  if (!editor || !delta) return false;
  const selectedIdx = resolveSelectedPaletteIndex(editor);
  if (selectedIdx < 0) return false;
  const colors = getCurrentPaletteColors(editor);
  if (colors.length === 0) return false;
  const step = delta > 0 ? 1 : -1;
  const nextIdx = Math.max(0, Math.min(colors.length - 1, selectedIdx + step));
  if (nextIdx !== selectedIdx) {
    editor.currentColor = colors[nextIdx];
    editor.selectedPaletteIndex = nextIdx;
    updateEditorCurrentColorUI(editor, { scrollIntoView: true });
    const label = editor.app?.paletteManager?.getColorLabel?.(colors[nextIdx]);
    const labelText = label ? ` (${label})` : '';
    editor._showHint?.(`🎨 パレット色切替 (${nextIdx + 1}/${colors.length}): ${colors[nextIdx]}${labelText}`);
  }
  return true;
}

export function updateEditorCurrentColorUI(editor, { scrollIntoView = false } = {}) {
  const sw = document.getElementById('paint-current-color-swatch');
  const hx = document.getElementById('paint-current-color-hex');
  const hex = normalizeColorHex(editor.currentColor) || editor.currentColor || '#FFFFFF';
  const [, , , a] = parseHexColor(hex);
  if (sw) sw.style.setProperty('--swatch-color', colorHexToCss(hex));
  if (hx) {
    hx.textContent = a < 255 ? `${hex} (A:${a} / ${Math.round((a / 255) * 100)}%)` : hex;
  }

  const selectedIdx = resolveSelectedPaletteIndex(editor);
  const container = document.getElementById('paint-palette-slots');
  if (container) {
    const buttons = container.querySelectorAll('.palette-color-btn');
    buttons.forEach((btn, idx) => {
      const isSelected = idx === selectedIdx;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      if (isSelected && scrollIntoView && typeof btn.scrollIntoView === 'function') {
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  }
}
