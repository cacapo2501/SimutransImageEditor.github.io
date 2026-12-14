// 鉄道車両の形式候補リストから DAT 生成器用の車両エントリ配列と連結 constraint を構築するモジュール
import { DAT_OBJECT_TEMPLATES } from './dat-templates.js';
import { reindexEnabledForms, sanitizeAsciiId } from './vehicle-series-state.js';

// 各形式仕様から生成する DAT エントリの前後端部種別・反転設定を解決する
function buildVehicleSpecsFromForms(enabledForms, state) {
  const prefixId = sanitizeAsciiId(state?.seriesIdAscii || '');
  const makeFullId = (enId) => {
    const clean = sanitizeAsciiId(enId || 'Car');
    if (!prefixId) return clean;
    return clean.toLowerCase().startsWith(prefixId.toLowerCase() + '_') ? clean : `${prefixId}_${clean}`;
  };

  const specs = [];
  enabledForms.forEach((form, idx) => {
    const fwdRow = Number.isFinite(form.rowIndex) ? form.rowIndex : idx;
    const revRow = form.otrpReverse ? (fwdRow + 1) : fwdRow;
    const rowStr = String(fwdRow);
    const revRowStr = String(revRow);
    const fullId = makeFullId(form.enId);
    const baseJa = form.jaName || (state.seriesName ? `${state.seriesName} ${form.formName}` : form.formName);
    const otrpMode = form.otrpReverse ? 'custom_row' : 'same_row';

    if (form.headPlacement === 'both' || form.headPlacement === 'middle_cab_both') {
      // 1形式で前後両対応：OTRP反転時は _F と _R で順逆行をクロス参照する
      const endType = form.headPlacement === 'middle_cab_both' ? 'cab_mid' : 'cab_outer';
      const isMiddleCab = form.headPlacement === 'middle_cab_both';
      specs.push({
        form, rowStr, revRowStr, fullId: `${fullId}_F`, jaName: `${baseJa} (前向き/先頭)`,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: otrpMode,
        frontEnd: endType, rearEnd: 'gangway', isMiddleCab
      });
      specs.push({
        form,
        rowStr: form.otrpReverse ? revRowStr : rowStr,
        revRowStr: form.otrpReverse ? rowStr : rowStr,
        fullId: `${fullId}_R`, jaName: `${baseJa} (後向き/後尾)`,
        flipDirections: !form.otrpReverse, reverseFlipDir: false,
        reverseRowMode: otrpMode,
        frontEnd: 'gangway', rearEnd: endType, isMiddleCab
      });
    } else if (form.headPlacement === 'double_cab' || form.role === 'loco') {
      specs.push({
        form, rowStr, revRowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: otrpMode,
        frontEnd: 'cab_multi', rearEnd: 'cab_multi', isMiddleCab: false
      });
    } else if (form.headPlacement === 'front_only') {
      specs.push({
        form, rowStr, revRowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: otrpMode,
        frontEnd: 'cab_outer', rearEnd: 'gangway', isMiddleCab: false
      });
    } else if (form.headPlacement === 'rear_only') {
      specs.push({
        form, rowStr, revRowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: otrpMode,
        frontEnd: 'gangway', rearEnd: 'cab_outer', isMiddleCab: false
      });
    } else if (
      form.headPlacement === 'middle_cab_front' ||
      form.headPlacement === 'middle_cab_rear' ||
      form.headPlacement === 'middle_cab' ||
      form.role === 'middle_cab'
    ) {
      const isRevDir = form.headPlacement === 'middle_cab_rear'
        || (form.headPlacement !== 'middle_cab_front' && form.couplingDirection === 'reverse');
      specs.push({
        form, rowStr, revRowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: !form.otrpReverse,
        reverseRowMode: otrpMode,
        frontEnd: isRevDir ? 'gangway' : 'cab_mid',
        rearEnd: isRevDir ? 'cab_mid' : 'gangway',
        isMiddleCab: true
      });
    } else {
      specs.push({
        form, rowStr, revRowStr: rowStr, fullId, jaName: baseJa,
        flipDirections: false, reverseFlipDir: false, reverseRowMode: 'same_row',
        frontEnd: 'gangway', rearEnd: 'gangway', isMiddleCab: false
      });
    }
  });
  return specs;
}

// 前側車両 specA の後端と後側車両 specB の前端が連結可能か対称に判定する
function canCoupleSpecs(specA, specB, specCount) {
  if (specA.fullId === specB.fullId) {
    // 同一中間車（M-M等）および両運転台車の増結は許可し、機関車は単一形式時のみ重連を許可
    if (specA.frontEnd === 'gangway' && specA.rearEnd === 'gangway') return true;
    if (specA.form.headPlacement === 'double_cab') return true;
    return specA.form.role === 'loco' && specCount === 1;
  }

  // 両運転台車・機関車はどの車両端部とも連結可能
  if (specA.rearEnd === 'cab_multi' || specB.frontEnd === 'cab_multi') return true;
  // 貫通路（非運転台端）同士は自編成内・ユニット内で連結可能
  if (specA.rearEnd === 'gangway' && specB.frontEnd === 'gangway') return true;
  // 中間先頭車の運転台面は他ユニットの運転台面（中間先頭または先頭/後尾端）と併合連結可能
  if (specA.rearEnd === 'cab_mid' && (specB.frontEnd === 'cab_mid' || specB.frontEnd === 'cab_outer')) return true;
  if (specA.rearEnd === 'cab_outer' && specB.frontEnd === 'cab_mid') return true;
  return false;
}

// 形式候補リストから dat 生成器用の車両エントリ配列と連結 constraint を構築する
export function buildDatItemsFromSeriesState(state, { imgPrefix = 'base_combined', copyright = '' } = {}) {
  const enabledForms = reindexEnabledForms(state?.forms || []).filter(f => f.enabled !== false);
  if (enabledForms.length === 0) return [];

  const baseDefaults = { ...(DAT_OBJECT_TEMPLATES.vehicle?.defaults || {}) };
  const specs = buildVehicleSpecsFromForms(enabledForms, state);
  const dedup = (arr) => Array.from(new Set(arr)).join('\n');

  return specs.map((sp) => {
    const f = sp.form;
    const isCab = sp.frontEnd !== 'gangway' || sp.rearEnd !== 'gangway';
    const useOtrp = Boolean(f.otrpReverse && isCab);

    const prevList = [];
    const nextList = [];
    // 運転台がある側の端部には必ず 'none' を含め、そこで編成を切って始端・終端にできるようにする
    if (sp.frontEnd !== 'gangway') prevList.push('none');
    if (sp.rearEnd !== 'gangway') nextList.push('none');

    specs.forEach((other) => {
      if (canCoupleSpecs(other, sp, specs.length)) prevList.push(other.fullId);
      if (canCoupleSpecs(sp, other, specs.length)) nextList.push(other.fullId);
    });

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
