// 鉄道車両の形式情報・テンプレート行候補・採色・dat/ja.tab引継を統括する共有状態モジュール
export { buildDatItemsFromSeriesState } from './vehicle-series-dat-builder.js';

export const HEAD_PLACEMENT_LABELS = {
  none: '中間・非先頭',
  front_only: '先頭(前向き専用)',
  rear_only: '後尾(後向き専用)',
  middle_cab_front: '中間先頭車(前向き・分割先頭)',
  middle_cab_rear: '中間先頭車(後向き・分割後尾)',
  middle_cab_both: '中間先頭車(前後両対応)',
  both: '先頭(前後1形式両対応)',
  double_cab: '両運転台(前後・単行対応)'
};

const MIDDLE_CAB_PLACEMENTS = new Set(['middle_cab', 'middle_cab_front', 'middle_cab_rear', 'middle_cab_both']);

// 配置区分が中間先頭車系かどうか判定する
export function isMiddleCabPlacement(val) {
  return MIDDLE_CAB_PLACEMENTS.has(String(val || '').trim());
}

// 形式候補が運転台付き車両（先頭車・中間先頭車・機関車）かどうか判定する
export function isCabForm(form) {
  if (!form) return false;
  return form.role === 'head' || form.role === 'loco' || form.role === 'middle_cab' || isMiddleCabPlacement(form.headPlacement);
}

export const ROLE_LABELS = {
  head: '先頭車',
  middle_cab: '中間先頭車',
  middle_motor: '中間電動車(M)',
  middle_trailer: '中間付随車(T)',
  loco: '機関車',
  special: '特殊車(食堂/2階建等)'
};

// 初期の車両形式共有状態を生成する
export function createDefaultVehicleSeriesState() {
  return {
    seriesName: '',
    seriesIdAscii: '',
    pakSize: 'pak64',
    pakset: 'pak64',
    generationMode: 'dedup',
    confidence: 'high',
    waytype: 'track',
    engineType: 'electric',
    liverySummary: '',
    summary: '',
    otrpDefault: true,
    bothEndsDefault: false,
    forms: [],
    paletteColors: [],
    consistSample: [],
    updatedAt: 0
  };
}

// 任意のオブジェクトから安全な車両形式共有状態を正規化復元する
export function normalizeVehicleSeriesState(raw) {
  const base = createDefaultVehicleSeriesState();
  if (!raw || typeof raw !== 'object') return base;

  base.seriesName = String(raw.seriesName || '').trim();
  base.seriesIdAscii = sanitizeAsciiId(raw.seriesIdAscii || '');
  base.pakset = String(raw.pakset || 'pak64');
  base.pakSize = (raw.pakSize === 'pak128' || /^pak128/i.test(base.pakset)) ? 'pak128' : 'pak64';
  if (base.pakSize === 'pak128' && base.pakset === 'pak64') {
    base.pakset = 'pak128';
  }
  base.generationMode = raw.generationMode === 'full_consist' ? 'full_consist' : 'dedup';
  base.confidence = ['high', 'medium', 'low'].includes(raw.confidence) ? raw.confidence : 'high';
  base.waytype = String(raw.waytype || 'track');
  base.engineType = String(raw.engineType ?? 'electric');
  base.liverySummary = String(raw.liverySummary || '').trim();
  base.summary = String(raw.summary || '').trim();
  base.otrpDefault = raw.otrpDefault !== undefined ? Boolean(raw.otrpDefault) : true;
  base.bothEndsDefault = raw.bothEndsDefault !== undefined ? Boolean(raw.bothEndsDefault) : false;
  base.consistSample = Array.isArray(raw.consistSample) ? raw.consistSample.map(s => String(s || '').trim()).filter(Boolean) : [];
  base.updatedAt = Number(raw.updatedAt) || 0;

  if (Array.isArray(raw.forms)) {
    base.forms = raw.forms.map((f, idx) => normalizeCandidateForm(f, idx));
  }
  if (Array.isArray(raw.paletteColors)) {
    base.paletteColors = raw.paletteColors
      .filter(c => c && typeof c.hex === 'string')
      .map(c => ({
        hex: String(c.hex).trim().toUpperCase(),
        role: String(c.role || '').trim(),
        note: String(c.note || '').trim()
      }));
  }
  return base;
}

export function sanitizeAsciiId(raw) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function normalizeCandidateForm(f, idx = 0) {
  const rawRole = String(f?.role || '').trim();
  const rawPlace = String(f?.headPlacement || '').trim();
  const rawDir = String(f?.couplingDirection || '').trim().toLowerCase();
  const isMiddleCab = rawRole === 'middle_cab' || isMiddleCabPlacement(rawPlace);
  const validRoles = ['head', 'middle_cab', 'middle_motor', 'middle_trailer', 'loco', 'special'];
  const role = isMiddleCab
    ? 'middle_cab'
    : (validRoles.includes(rawRole) ? rawRole : 'middle_trailer');
  const isCabRole = role === 'head' || role === 'loco' || isMiddleCab;

  let headPlacement = 'none';
  if (isMiddleCab) {
    if (rawPlace === 'middle_cab_both' || rawPlace === 'both') {
      headPlacement = 'middle_cab_both';
    } else if (rawPlace === 'middle_cab_rear' || rawPlace === 'rear_only' || (rawDir === 'reverse' && rawPlace !== 'middle_cab_front')) {
      headPlacement = 'middle_cab_rear';
    } else {
      headPlacement = 'middle_cab_front';
    }
  } else if (isCabRole) {
    const defaultPlacement = role === 'loco' ? 'double_cab' : 'front_only';
    const validPlaces = ['none', 'front_only', 'rear_only', 'both', 'double_cab'];
    const rawPlacement = validPlaces.includes(rawPlace) ? rawPlace : defaultPlacement;
    headPlacement = rawPlacement === 'none' ? defaultPlacement : rawPlacement;
  }

  // 先頭車(head)・中間先頭車(middle_cab)・機関車(loco)のみOTRP反転を許可
  const otrpReverse = isCabRole ? (f?.otrpReverse !== undefined ? Boolean(f.otrpReverse) : true) : false;
  let couplingDirection = rawDir === 'reverse' ? 'reverse' : 'forward';
  if (headPlacement === 'rear_only' || headPlacement === 'middle_cab_rear') {
    couplingDirection = 'reverse';
  } else if (headPlacement === 'front_only' || headPlacement === 'middle_cab_front') {
    couplingDirection = 'forward';
  }

  const rowIndex = Number.isFinite(Number(f?.rowIndex)) ? Math.max(0, parseInt(f.rowIndex, 10)) : idx;
  return {
    rowIndex,
    reverseRowIndex: otrpReverse ? (rowIndex + 1) : rowIndex,
    enabled: f?.enabled !== undefined ? Boolean(f.enabled) : true,
    formName: String(f?.formName || f?.name || `形式${idx + 1}`).trim(),
    enId: sanitizeAsciiId(f?.enId || '') || `Car_${idx + 1}`,
    jaName: String(f?.jaName || f?.formName || `車両${idx + 1}`).trim(),
    role,
    headPlacement,
    couplingDirection,
    otrpReverse,
    length: Math.max(1, Math.min(32, parseInt(f?.length, 10) || 8)),
    templateFile: String(f?.templateFile || '').trim(),
    templateId: String(f?.templateId || '').trim(),
    templateRowIndex: Math.max(0, parseInt(f?.templateRowIndex, 10) || 0),
    notes: String(f?.notes || '').trim(),
    isMotor: f?.isMotor !== undefined ? Boolean(f.isMotor) : (role === 'middle_motor' || role === 'loco'),
    powerKw: Math.max(0, parseInt(f?.powerKw ?? f?.power, 10) || 0),
    weightT: Math.max(1, parseInt(f?.weightT ?? f?.weight, 10) || 35),
    payload: Math.max(0, parseInt(f?.payload, 10) || 0),
    speed: Math.max(1, parseInt(f?.speed, 10) || 120),
    introYear: String(f?.introYear ?? '1990').trim(),
    retireYear: String(f?.retireYear ?? '').trim(),
    freight: String(f?.freight || (role === 'loco' ? 'None' : 'Passagiere')).trim()
  };
}

// 有効な形式候補の rowIndex / reverseRowIndex を順方向・逆方向(2行)を考慮して再採番する
export function reindexEnabledForms(forms) {
  let row = 0;
  return (forms || []).map((f) => {
    const next = { ...f };
    if (next.enabled !== false) {
      next.rowIndex = row;
      next.reverseRowIndex = next.otrpReverse ? (row + 1) : row;
      row += next.otrpReverse ? 2 : 1;
    }
    return next;
  });
}

// OTRP反転有効な1形式を「順方向＋逆方向」の2行スロットへ展開して返す（逆向き連結時は基礎向きを反転）
export function getExpandedRowEntries(forms) {
  const out = [];
  let row = 0;
  for (const f of (forms || [])) {
    if (f?.enabled === false) continue;
    const baseReverse = f.couplingDirection === 'reverse';
    if (f.otrpReverse) {
      out.push({
        rowIndex: row,
        form: f,
        isReverseRow: baseReverse,
        isOtrpReverseRow: false,
        labelSuffix: baseReverse ? '(逆向き/順)' : '(順方向)'
      });
      row++;
      out.push({
        rowIndex: row,
        form: f,
        // 鉄道車両テンプレ作成時のOTRP反転行は反転コピー不要（元行と同じ向きでコピー）
        isReverseRow: baseReverse,
        isOtrpReverseRow: true,
        labelSuffix: baseReverse ? '(逆向き/OTRP)' : '(逆方向/OTRP)'
      });
      row++;
    } else {
      out.push({
        rowIndex: row,
        form: f,
        isReverseRow: baseReverse,
        labelSuffix: baseReverse ? '(逆方向)' : ''
      });
      row++;
    }
  }
  return out;
}

// ペイント・プレビュー上の Y 座標に対応する形式名ラベルを解決する
export function resolveRowFormLabelAtY(state, py, totalHeight = 0) {
  const expanded = getExpandedRowEntries(state?.forms || []);
  if (expanded.length === 0 || py < 0 || (totalHeight > 0 && py >= totalHeight)) return '';
  if (totalHeight <= 0) return '';

  const unitApprox = totalHeight / expanded.length;
  if (unitApprox <= 1) return '';
  const rowIdx = Math.min(expanded.length - 1, Math.max(0, Math.floor(py / unitApprox)));
  const e = expanded[rowIdx];
  return e ? `${rowIdx}行目: ${e.form.formName}${e.labelSuffix}` : '';
}

// 形式名が入力・更新された際に各モジュールへ安全に引き継ぐ
export function syncVehicleSeriesName(app, seriesName, extra = {}) {
  if (!app) return;
  if (!app.vehicleSeriesState) {
    app.vehicleSeriesState = createDefaultVehicleSeriesState();
  }
  const prevName = app.vehicleSeriesState.seriesName;
  const cleanName = String(seriesName || '').trim();
  if (cleanName) {
    app.vehicleSeriesState.seriesName = cleanName;
  }
  if (extra.seriesIdAscii) app.vehicleSeriesState.seriesIdAscii = sanitizeAsciiId(extra.seriesIdAscii);
  if (extra.pakSize === 'pak128' || extra.pakSize === 'pak64') {
    app.vehicleSeriesState.pakSize = extra.pakSize;
    if (extra.pakSize === 'pak128' && app.vehicleSeriesState.pakset === 'pak64') {
      app.vehicleSeriesState.pakset = 'pak128';
    }
  }
  if (extra.liverySummary) app.vehicleSeriesState.liverySummary = String(extra.liverySummary).trim();
  if (Array.isArray(extra.paletteColors) && extra.paletteColors.length > 0) {
    app.vehicleSeriesState.paletteColors = extra.paletteColors;
  }
  app.vehicleSeriesState.updatedAt = Date.now();

  // 各画面の入力欄が空または以前の自動入力値と一致する場合のみ自動同期する
  const syncInput = (id, nextVal) => {
    const el = document.getElementById(id);
    if (!el || !nextVal) return;
    const cur = el.value.trim();
    if (!cur || cur === prevName || el.dataset.autoSeriesSynced === '1') {
      el.value = nextVal;
      el.dataset.autoSeriesSynced = '1';
    }
  };
  if (cleanName) {
    if (!app.makeobjAiHint || app.makeobjAiHint === prevName) {
      app.makeobjAiHint = cleanName;
    }
    syncInput('inp-vt-series-name', cleanName);
    syncInput('inp-dat-ai-prompt', cleanName);
    syncInput('inp-ai-pal-subject', cleanName);
    syncInput('inp-mk-ai-hint', cleanName);
  }
}
