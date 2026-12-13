// 鉄道車両の形式情報・テンプレート行候補・採色・dat/ja.tab引継を統括する共有状態モジュール
import { DAT_OBJECT_TEMPLATES } from './dat-templates.js';

export const HEAD_PLACEMENT_LABELS = {
  none: '中間・非先頭',
  front_only: '先頭(前向き専用)',
  rear_only: '後尾(後向き専用)',
  middle_cab: '中間先頭車(併合・中封じ)',
  both: '先頭(前後1形式両対応)',
  double_cab: '両運転台(前後・単行対応)'
};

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
    pakset: 'pak64',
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
  const isMiddleCab = rawRole === 'middle_cab' || rawPlace === 'middle_cab';
  const validRoles = ['head', 'middle_cab', 'middle_motor', 'middle_trailer', 'loco', 'special'];
  const role = isMiddleCab
    ? 'middle_cab'
    : (validRoles.includes(rawRole) ? rawRole : 'middle_trailer');
  const isCabRole = role === 'head' || role === 'loco' || role === 'middle_cab';
  const defaultPlacement = role === 'head'
    ? 'front_only'
    : (role === 'loco' ? 'double_cab' : (role === 'middle_cab' ? 'middle_cab' : 'none'));
  const validPlaces = ['none', 'front_only', 'rear_only', 'middle_cab', 'both', 'double_cab'];
  const rawPlacement = validPlaces.includes(rawPlace) ? rawPlace : defaultPlacement;
  // 先頭車(head)・中間先頭車(middle_cab)・機関車(loco)のみ運転台配置・OTRP反転を許可
  const headPlacement = isMiddleCab
    ? 'middle_cab'
    : (isCabRole ? (rawPlacement === 'none' ? defaultPlacement : rawPlacement) : 'none');
  const otrpReverse = isCabRole ? (f?.otrpReverse !== undefined ? Boolean(f.otrpReverse) : true) : false;
  const rawDir = String(f?.couplingDirection || '').trim().toLowerCase();
  const couplingDirection = rawDir === 'reverse'
    ? 'reverse'
    : (rawDir === 'forward' ? 'forward' : (headPlacement === 'rear_only' ? 'reverse' : 'forward'));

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
        labelSuffix: baseReverse ? '(逆向き/順)' : '(順方向)'
      });
      row++;
      out.push({
        rowIndex: row,
        form: f,
        isReverseRow: !baseReverse,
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

// 形式候補リストから dat 生成器用の車両エントリ配列と連結 constraint を構築する
export function buildDatItemsFromSeriesState(state, { imgPrefix = 'base_combined', copyright = '' } = {}) {
  const enabledForms = reindexEnabledForms(state?.forms || []).filter(f => f.enabled !== false);
  if (enabledForms.length === 0) return [];

  const prefixId = sanitizeAsciiId(state.seriesIdAscii || '');
  const baseDefaults = { ...(DAT_OBJECT_TEMPLATES.vehicle?.defaults || {}) };
  const makeFullId = (enId) => {
    const clean = sanitizeAsciiId(enId || 'Car');
    if (!prefixId) return clean;
    return clean.toLowerCase().startsWith(prefixId.toLowerCase() + '_') ? clean : `${prefixId}_${clean}`;
  };

  // 先に各形式から生成されるオブジェクトの役割と名前を確定する
  const specs = [];
  enabledForms.forEach((form, idx) => {
    const fwdRow = Number.isFinite(form.rowIndex) ? form.rowIndex : idx;
    const revRow = form.otrpReverse ? (fwdRow + 1) : fwdRow;
    const rowStr = String(fwdRow);
    const revRowStr = String(revRow);
    const fullId = makeFullId(form.enId);
    const baseJa = form.jaName || (state.seriesName ? `${state.seriesName} ${form.formName}` : form.formName);

    if (form.headPlacement === 'both') {
      // OTRP反転時は2行（順=fwdRow / 逆=revRow）を使用し、_Fと_Rで順逆をクロス参照する
      specs.push({
        form, rowStr, revRowStr, fullId: `${fullId}_F`, jaName: `${baseJa} (前向き/先頭)`,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: form.otrpReverse ? 'custom_row' : 'same_row',
        canBeFront: true, canBeRear: false
      });
      specs.push({
        form,
        rowStr: form.otrpReverse ? revRowStr : rowStr,
        revRowStr: form.otrpReverse ? rowStr : rowStr,
        fullId: `${fullId}_R`, jaName: `${baseJa} (後向き/後尾)`,
        flipDirections: !form.otrpReverse, reverseFlipDir: false,
        reverseRowMode: form.otrpReverse ? 'custom_row' : 'same_row',
        canBeFront: false, canBeRear: true
      });
    } else if (form.headPlacement === 'double_cab' || form.role === 'loco') {
      specs.push({
        form, rowStr, revRowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: form.otrpReverse ? 'custom_row' : 'same_row',
        canBeFront: true, canBeRear: true
      });
    } else if (form.headPlacement === 'front_only') {
      specs.push({
        form, rowStr, revRowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: form.otrpReverse ? 'custom_row' : 'same_row',
        canBeFront: true, canBeRear: false
      });
    } else if (form.headPlacement === 'rear_only') {
      specs.push({
        form, rowStr, revRowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: form.otrpReverse ? 'custom_row' : 'same_row',
        canBeFront: false, canBeRear: true
      });
    } else if (form.headPlacement === 'middle_cab' || form.role === 'middle_cab') {
      const isRevDir = form.couplingDirection === 'reverse';
      specs.push({
        form, rowStr, revRowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: form.otrpReverse ? 'custom_row' : 'same_row',
        canBeFront: !isRevDir, canBeRear: isRevDir, isMiddleCab: true
      });
    } else {
      specs.push({
        form, rowStr, revRowStr: rowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: false, reverseRowMode: 'same_row',
        canBeFront: false, canBeRear: false
      });
    }
  });

  // 連結候補名リストを構築（先頭・中間先頭・中間・後尾が矛盾なく連結できるよう自動配線）
  const prevCandidates = specs.filter(s => !s.canBeRear || s.form.headPlacement === 'double_cab' || s.form.role === 'loco' || s.isMiddleCab).map(s => s.fullId);
  const nextCandidates = specs.filter(s => !s.canBeFront || s.form.headPlacement === 'double_cab' || s.form.role === 'loco' || s.isMiddleCab).map(s => s.fullId);
  const midNames = specs.filter(s => !s.canBeFront && !s.canBeRear && !s.isMiddleCab).map(s => s.fullId);

  return specs.map((sp) => {
    const f = sp.form;
    const isCab = sp.canBeFront || sp.canBeRear || sp.isMiddleCab;
    const useOtrp = Boolean(f.otrpReverse && isCab);

    const prevList = [];
    const nextList = [];
    if (sp.canBeFront) prevList.push('none');
    if (sp.canBeRear) nextList.push('none');

    if (sp.isMiddleCab) {
      // 中間先頭車：併合相手（他車）と自編成内の他車双方と連結できるよう前後リストを構築
      prevCandidates.filter(n => n !== sp.fullId).forEach(n => prevList.push(n));
      nextCandidates.filter(n => n !== sp.fullId).forEach(n => nextList.push(n));
    } else if (sp.canBeFront && !sp.canBeRear) {
      nextCandidates.filter(n => n !== sp.fullId).forEach(n => nextList.push(n));
    } else if (sp.canBeRear && !sp.canBeFront) {
      prevCandidates.filter(n => n !== sp.fullId).forEach(n => prevList.push(n));
    } else if (sp.canBeFront && sp.canBeRear) {
      // 両運転台・機関車: 自身を除く他車および増結用として自身とも連結可能
      specs.forEach((other) => {
        if (other.fullId === sp.fullId && specs.length > 1 && f.headPlacement !== 'double_cab') return;
        prevList.push(other.fullId);
        nextList.push(other.fullId);
      });
    } else {
      // 中間車: 前方には前向き先頭・他の中間車、後方には後向き先頭・他の中間車
      prevCandidates.forEach(n => prevList.push(n));
      nextCandidates.forEach(n => nextList.push(n));
      if (prevList.length === 0) midNames.forEach(n => prevList.push(n));
      if (nextList.length === 0) midNames.forEach(n => nextList.push(n));
    }

    const dedup = (arr) => Array.from(new Set(arr)).join('\n');
    const engineType = f.role === 'loco'
      ? (state.engineType || 'electric')
      : ((state.engineType === 'diesel' || state.engineType === 'electric' || state.engineType === 'battery')
        ? state.engineType
        : '');

    return {
      objType: 'vehicle',
      common: {
        name: sp.fullId,
        jaName: sp.jaName,
        copyright: copyright || '',
        includeImages: true,
        imageFormat: useOtrp ? 'vehicle_otrp_reverse' : 'auto',
        customImgFormat: 'EmptyImage[{dir}][0]={prefix}.{row}.{col}{offset}',
        flipDirections: sp.flipDirections,
        imgPrefix: imgPrefix || 'base_combined',
        startRow: sp.rowStr,
        startCol: '0',
        imgOffset: '',
        customImageCoords: null,
        extraLines: ''
      },
      values: {
        ...baseDefaults,
        waytype: state.waytype || 'track',
        engine_type: engineType,
        speed: String(f.speed || 120),
        power: String(f.isMotor ? (f.powerKw || 480) : 0),
        gear: '100',
        weight: String(f.weightT || 35),
        axle_load: String(Math.max(8, Math.round((f.weightT || 35) / 4))),
        length: String(f.length || 8),
        freight: f.freight || (f.role === 'loco' ? 'None' : 'Passagiere'),
        payload: String(f.role === 'loco' ? 0 : (f.payload ?? 120)),
        intro_year: String(f.introYear || '1990'),
        retire_year: String(f.retireYear || ''),
        smoke: engineType === 'diesel' ? 'Diesel' : (engineType === 'steam' ? 'Steam' : ''),
        constraintsPrev: dedup(prevList),
        constraintsNext: dedup(nextList),
        hasFreightImage: false,
        reverseRowMode: sp.reverseRowMode || 'same_row',
        reverseRow: sp.revRowStr ?? sp.rowStr,
        reverseFlipDir: Boolean(sp.reverseFlipDir),
        _seriesOtrpLocked: true
      }
    };
  });
}
