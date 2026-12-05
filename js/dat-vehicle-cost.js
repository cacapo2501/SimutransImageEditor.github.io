// DatMaker.gsheet 準拠の車両コスト (cost)・維持費 (runningcost)・経済バランス計算モジュール
import {
  FREIGHT_COST_MAP,
  FREIGHT_ALIASES,
  SPEED_BONUS_ERAS,
  ENGINE_TYPE_COEFFS,
  SERVICE_TYPE_COEFFS,
  DEFAULT_DATMAKER_OPTIONS
} from './dat-vehicle-cost-tables.js';

export { ENGINE_TYPE_COEFFS, SERVICE_TYPE_COEFFS, DEFAULT_DATMAKER_OPTIONS };

function toNum(v, fallback = 0) {
  if (v === '' || v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function safeDiv(num, den) {
  return den > 0 ? num / den : 0;
}

// 貨物名から貨物別料金テーブルのエントリを取得する
export function resolveFreightSpec(freightName) {
  const raw = String(freightName || '').trim().toLowerCase();
  if (!raw || raw === 'none') return FREIGHT_COST_MAP.get('none');
  if (FREIGHT_COST_MAP.has(raw)) return FREIGHT_COST_MAP.get(raw);
  const aliased = FREIGHT_ALIASES[raw];
  if (aliased && FREIGHT_COST_MAP.has(aliased)) return FREIGHT_COST_MAP.get(aliased);
  return FREIGHT_COST_MAP.get('none');
}

// 年代設定テーブルから登場年・最高速度に応じた基準速度とスピードボーナス(permille)を算出する
export function calcSpeedBonusMetrics(introYear, speed, waytype = 'track') {
  const key = String(waytype || '').toLowerCase() === 'road' ? 'road' : 'track';
  const table = SPEED_BONUS_ERAS[key];
  const yr = toNum(introYear, 1970);
  const spd = Math.max(1, toNum(speed, 100));

  let idx = 0;
  for (let i = 0; i < table.length; i++) {
    if (table[i][0] <= yr) idx = i;
  }

  const prev = table[idx];
  const next = table[Math.min(idx + 1, table.length - 1)];
  let refSpeed;
  if (yr <= table[0][0]) {
    refSpeed = table[0][1];
  } else if (yr >= table[table.length - 1][0] || next[0] === prev[0]) {
    refSpeed = prev[1];
  } else {
    refSpeed = Math.round(((yr - prev[0]) / (next[0] - prev[0])) * (next[1] - prev[1]) + prev[1]);
  }

  const speedBonus = refSpeed > 0 ? Math.round(((spd - refSpeed) / refSpeed) * 1000) : 0;
  return { eraKey: key, introYear: yr, prevYear: prev[0], prevSpeed: prev[1], nextYear: next[0], nextSpeed: next[1], refSpeed, speedBonus };
}

// 貨物1品目の実際の運賃 (ROUND(Q*(1-R)*(1000+bonus)/3000, 2)) と 100tあたり運賃を算出する
export function calcFreightFareMetrics(freightName, speedBonus) {
  const spec = resolveFreightSpec(freightName);
  if (!spec || spec.baseFare <= 0) {
    return { spec, actualFare: 0, farePer100t: 0 };
  }
  const actualFare = Math.max(0, Math.round((spec.baseFare * (1 - spec.bonusRatio) * (1000 + speedBonus) / 3000) * 100) / 100);
  const farePer100t = (actualFare * 100) / (1 + spec.vehWeightPerTon);
  return { spec, actualFare, farePer100t };
}

// 車両群やプロンプトから transporttype (HighSpeed / Express / Commuter / Luxury / Freight) を自動推定する
export function inferServiceType(vehicles = [], userPrompt = '', consistSpec = null) {
  const specSvc = String(consistSpec?.transporttype || consistSpec?.serviceType || '').trim();
  if (specSvc && SERVICE_TYPE_COEFFS[specSvc]) return specSvc;

  const text = `${userPrompt} ${vehicles.map(v => `${v?.common?.name || ''} ${v?.common?.jaName || ''} ${v?.values?.name || ''}`).join(' ')}`.toLowerCase();
  if (/豪華|観光|寝台|クルーズ|ロイヤル|グランクラス|luxury|グリーン/.test(text)) return 'Luxury';
  if (/新幹線|リニア|超特急|shinkansen|highspeed|high-speed/.test(text)) return 'HighSpeed';
  if (/特急|急行|ライナー|快速急行|express|limited/.test(text)) return 'Express';

  const vals = vehicles.map(v => v?.values || v || {});
  const maxSpeed = Math.max(0, ...vals.map(v => toNum(v.speed, 0)));
  const hasPaxOrPost = vals.some(v => {
    const f = String(v.freight || '').toLowerCase();
    return toNum(v.payload, 0) > 0 && (f === 'passagiere' || f === 'passenger' || f === 'post' || f === 'mail');
  });
  const hasCargo = vals.some(v => {
    const f = String(v.freight || '').toLowerCase();
    return toNum(v.payload, 0) > 0 && f && f !== 'none' && f !== 'passagiere' && f !== 'passenger' && f !== 'post' && f !== 'mail';
  });

  if (hasCargo && !hasPaxOrPost) return 'Freight';
  if (/貨物|貨車|コンテナ|トラック|freight|cargo|コキ|タキ/.test(text) && !hasPaxOrPost) return 'Freight';
  if (maxSpeed >= 200) return 'HighSpeed';
  if (maxSpeed >= 125 && hasPaxOrPost) return 'Express';
  return 'Commuter';
}

// 1両ごとの drivers-room / generators / cars を解決する
function resolveCarDesignParams(item, idx, total, powerPerGenerator) {
  const v = item?.values || item || {};
  const c = item?.common || {};
  const power = Math.max(0, toNum(v.power, 0));
  const gear = Math.max(0, toNum(v.gear, 100));
  const weight = Math.max(0, toNum(v.weight, 0));
  const payload = Math.max(0, toNum(v.payload, 0));
  const cars = Math.max(1, toNum(v._dmCars ?? item?._dmCars, 1));

  // generators (未指定時は power / powerPerGenerator で厳密比例させる)
  const explicitGen = toNum(v._dmGenerators ?? item?._dmGenerators, NaN);
  const generators = Number.isFinite(explicitGen) && explicitGen >= 0
    ? explicitGen
    : (power > 0 ? power / Math.max(1, powerPerGenerator) : 0);

  // drivers-room (未指定時は先頭・末尾・機関車・Mc/Tc等から自動推定)
  const explicitDrv = toNum(v._dmDriversRoom ?? item?._dmDriversRoom, NaN);
  let driversRoom = 0;
  if (Number.isFinite(explicitDrv) && explicitDrv >= 0) {
    driversRoom = explicitDrv;
  } else if (total <= 1) {
    driversRoom = 1;
  } else {
    const prev = String(v.constraintsPrev || '').toLowerCase();
    const next = String(v.constraintsNext || '').toLowerCase();
    const nameStr = `${c.name || ''} ${c.jaName || ''}`;
    const isEnd = idx === 0 || idx === total - 1 || prev.includes('none') || next.includes('none');
    const isCabName = /(mc|tc|クハ|クモハ|キハ|先頭|後尾|機関車|loco)/i.test(nameStr);
    const isTrailerCarName = /(客車|貨車|サハ|モハ|中間)/i.test(nameStr) && !isCabName;
    if ((isEnd || isCabName) && !isTrailerCarName) driversRoom = 1;
  }

  return {
    v,
    c,
    power,
    gear,
    weight,
    payload,
    cars,
    generators,
    driversRoom,
    freight: String(v.freight || 'None')
  };
}

// DatMaker.gsheet の全数式に基づき、編成全体の指標と各車両の cost / runningcost を算出する
export function calculateDatMakerCosts(vehicles = [], options = {}) {
  const list = Array.isArray(vehicles) ? vehicles.filter(Boolean) : [];
  if (list.length === 0) return null;

  const powerPerGen = Math.max(1, toNum(options.powerPerGenerator, DEFAULT_DATMAKER_OPTIONS.powerPerGenerator));
  const costFreight = toNum(options.costFreightPct, DEFAULT_DATMAKER_OPTIONS.costFreightPct) / 100;
  const costConductor = toNum(options.costConductorPct, DEFAULT_DATMAKER_OPTIONS.costConductorPct) / 100;
  const costDrive = toNum(options.costDrivePct, DEFAULT_DATMAKER_OPTIONS.costDrivePct) / 100;
  const maintFreight = toNum(options.maintFreightPct, DEFAULT_DATMAKER_OPTIONS.maintFreightPct) / 100;
  const maintConductor = toNum(options.maintConductorPct, DEFAULT_DATMAKER_OPTIONS.maintConductorPct) / 100;
  const maintDrive = toNum(options.maintDrivePct, DEFAULT_DATMAKER_OPTIONS.maintDrivePct) / 100;

  const carsData = list.map((it, idx) => resolveCarDesignParams(it, idx, list.length, powerPerGen));
  // 複数両編成で運転台合計が0の場合、先頭車両を運転台ありとみなす
  if (carsData.every(d => d.driversRoom === 0) && carsData.length > 0) {
    carsData[0].driversRoom = 1;
  }

  const speeds = carsData.map(d => toNum(d.v.speed, 0)).filter(s => s > 0);
  const formationSpeed = toNum(options.speedOverride, NaN) > 0
    ? toNum(options.speedOverride, 100)
    : (speeds.length > 0 ? Math.min(...speeds) : 100);

  const years = carsData.map(d => toNum(d.v.intro_year, 0)).filter(y => y > 0);
  const introYear = toNum(options.introYearOverride, NaN) > 0
    ? toNum(options.introYearOverride, 1970)
    : (years.length > 0 ? Math.min(...years) : 1970);

  const repWaytype = options.waytype || carsData.find(d => d.v.waytype)?.v.waytype || 'track';
  const repEngineRaw = String(
    options.engineType || carsData.find(d => d.power > 0 && d.v.engine_type)?.v.engine_type || carsData.find(d => d.v.engine_type)?.v.engine_type || 'electric'
  ).toLowerCase();
  const engineCoeff = ENGINE_TYPE_COEFFS[repEngineRaw] || ENGINE_TYPE_COEFFS.electric;

  const serviceType = options.transporttype && SERVICE_TYPE_COEFFS[options.transporttype]
    ? options.transporttype
    : inferServiceType(list, options.userPrompt || '', options.consistSpec || null);
  const serviceCoeff = SERVICE_TYPE_COEFFS[serviceType] || SERVICE_TYPE_COEFFS.Commuter;

  const amortizationMonths = Number.isFinite(toNum(options.amortizationOverride, NaN))
    ? toNum(options.amortizationOverride, 2.5)
    : (engineCoeff.amortization + serviceCoeff.amortization);
  const operatingEfficiency = Number.isFinite(toNum(options.efficiencyOverride, NaN))
    ? toNum(options.efficiencyOverride, 0.35)
    : (engineCoeff.efficiency + serviceCoeff.efficiency);

  const bonusInfo = calcSpeedBonusMetrics(introYear, formationSpeed, repWaytype);

  // N8, N10, N11, N19, N20, N21
  const totalWeight = carsData.reduce((s, d) => s + d.weight * d.cars, 0);
  const totalEffectivePower = carsData.reduce((s, d) => s + d.power * (d.gear / 100) * d.cars, 0);
  const driveUnitsTotal = carsData.reduce((s, d) => s + d.generators * d.cars, 0);
  const conductorsTotal = carsData.reduce((s, d) => s + d.driversRoom * d.cars, 0);
  const payloadTotal = carsData.reduce((s, d) => s + d.payload * d.cars, 0);

  const weightFactor = ((formationSpeed + 1.05) * totalWeight) / 2500;
  let formationProfitPerMonth = 0;
  const fareDetails = carsData.map((d) => {
    const fm = calcFreightFareMetrics(d.freight, bonusInfo.speedBonus);
    formationProfitPerMonth += fm.farePer100t * d.payload * d.cars;
    return fm;
  });

  const standardProfitPerMonth = weightFactor > 0 ? (15 * totalEffectivePower) / weightFactor : 0;
  const maintRatioSum = maintFreight + maintConductor + maintDrive;
  const maintTotalDrive = standardProfitPerMonth * operatingEfficiency * maintRatioSum;
  const maintTotalPayload = Math.max(formationProfitPerMonth - standardProfitPerMonth, 100) * operatingEfficiency;

  const manufacturingCostDrive = standardProfitPerMonth * 1.28 * formationSpeed * maintRatioSum;
  const rawPayloadCost = formationProfitPerMonth * amortizationMonths * operatingEfficiency * 1.28 * formationSpeed - manufacturingCostDrive;
  const payloadCostClamped = payloadTotal > 0 && rawPayloadCost < 0;
  const manufacturingCostPayload = Math.max(0, rawPayloadCost);

  const pwrRatio = totalWeight > 0 ? totalEffectivePower / totalWeight : 0;
  const physicalMaxSpeed = pwrRatio > 1.05 ? 50 * Math.sqrt(pwrRatio - 1.05) : 0;

  const buildMult = Math.max(0.01, toNum(options.buildCostPct, 100) / 100);
  const maintMult = Math.max(0.01, toNum(options.maintCostPct, 100) / 100);

  const perVehicle = carsData.map((d, i) => {
    const rawCost =
      manufacturingCostPayload * safeDiv(costFreight, payloadTotal) * d.payload +
      manufacturingCostDrive * safeDiv(costConductor, conductorsTotal) * d.driversRoom +
      manufacturingCostDrive * safeDiv(costDrive, driveUnitsTotal) * d.generators;

    const rawMaint = (
      standardProfitPerMonth * safeDiv(maintConductor, conductorsTotal) * d.driversRoom +
      standardProfitPerMonth * safeDiv(maintDrive, driveUnitsTotal) * d.generators +
      formationProfitPerMonth * safeDiv(maintFreight, payloadTotal) * d.payload
    ) * operatingEfficiency;

    const cost = Math.max(0, Math.round(rawCost * buildMult));
    const runningcost = Math.max(0, Math.round(rawMaint * maintMult));
    const profitsPerTile = Math.round(fareDetails[i].actualFare * d.payload * 100) / 100;

    return {
      cost,
      runningcost,
      rawCost,
      rawMaint,
      profitsPerTile,
      actualFare: fareDetails[i].actualFare,
      driversRoom: d.driversRoom,
      generators: d.generators,
      cars: d.cars
    };
  });

  return {
    speed: formationSpeed,
    waytype: repWaytype,
    engineType: repEngineRaw,
    serviceType,
    amortizationMonths,
    operatingEfficiency,
    ...bonusInfo,
    weightFactor,
    totalWeight,
    totalEffectivePower,
    physicalMaxSpeed,
    formationProfitPerMonth,
    standardProfitPerMonth,
    maintTotalDrive,
    maintTotalPayload,
    driveUnitsTotal,
    conductorsTotal,
    payloadTotal,
    manufacturingCostPayload,
    manufacturingCostDrive,
    payloadCostClamped,
    perVehicle
  };
}

// AI生成または複数車両オブジェクト配列へ DatMaker.gsheet 方式の cost / runningcost を一括適用する
export function applyDatMakerCostBalance(objects = [], { parsed = {}, options = {} } = {}) {
  const vehicles = objects.filter(it => it && it.objType === 'vehicle');
  if (vehicles.length === 0) return { applied: false };

  const consistSpec = parsed?.consistSpec && typeof parsed.consistSpec === 'object' ? parsed.consistSpec : null;
  const res = calculateDatMakerCosts(vehicles, {
    transporttype: options.transporttype,
    userPrompt: options.userPrompt || '',
    consistSpec,
    buildCostPct: options.buildCostPct ?? 100,
    maintCostPct: options.maintCostPct ?? 100,
    powerPerGenerator: options.powerPerGenerator,
    costFreightPct: options.costFreightPct,
    costConductorPct: options.costConductorPct,
    costDrivePct: options.costDrivePct,
    maintFreightPct: options.maintFreightPct,
    maintConductorPct: options.maintConductorPct,
    maintDrivePct: options.maintDrivePct
  });
  if (!res) return { applied: false };

  vehicles.forEach((it, idx) => {
    const pv = res.perVehicle[idx];
    if (!pv) return;
    const hasAnyBasis = (toNum(it.values?.power, 0) > 0) || (toNum(it.values?.payload, 0) > 0) || pv.driversRoom > 0;
    if (hasAnyBasis) {
      it.values.cost = String(pv.cost);
      it.values.runningcost = String(pv.runningcost);
    }
  });

  const summaryNote = `[DatMakerコスト計算: ${res.serviceType}/${res.engineType} 償却${res.amortizationMonths}ヶ月 稼働${res.operatingEfficiency.toFixed(2)} 基準速${res.refSpeed}→${res.speedBonus >= 0 ? '+' : ''}${res.speedBonus}‰]`;
  return { applied: true, result: res, summaryNote };
}
