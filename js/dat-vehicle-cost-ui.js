// obj=vehicle 編集時に表示する DatMaker.gsheet 方式コスト・維持費計算パネル
import {
  ENGINE_TYPE_COEFFS,
  SERVICE_TYPE_COEFFS,
  DEFAULT_DATMAKER_OPTIONS,
  calculateDatMakerCosts
} from './dat-vehicle-cost.js';

function getCostSettings(gen) {
  if (!gen._vehicleCostSettings) {
    gen._vehicleCostSettings = {
      ...DEFAULT_DATMAKER_OPTIONS,
      transporttype: 'auto',
      engineOverride: 'auto',
      scope: 'consist', // 'consist' | 'single'
      amortizationOverride: '',
      efficiencyOverride: ''
    };
  }
  if (gen._vehicleCostAutoSync === undefined) {
    gen._vehicleCostAutoSync = true;
  }
  return gen._vehicleCostSettings;
}

// 対象車両リストを構築する（編成全体または現在表示中の1両）
function buildTargetVehicles(gen, state, scope) {
  const hasCol = Boolean(gen.collectionMgr?.hasCollection?.());
  if (scope === 'consist' && hasCol) {
    gen.collectionMgr.saveActiveFromController();
    const vehicles = gen.collectionMgr.items.filter(it => it && it.objType === 'vehicle');
    if (vehicles.length > 0) {
      const activeIdx = vehicles.indexOf(gen.collectionMgr.items[gen.collectionMgr.activeIndex]);
      return { vehicles, activePos: Math.max(0, activeIdx), isCollection: true };
    }
  }
  return {
    vehicles: [{ objType: 'vehicle', common: gen.common, values: state }],
    activePos: 0,
    isCollection: false
  };
}

function buildCostCalcOptions(gen, settings) {
  return {
    transporttype: settings.transporttype !== 'auto' ? settings.transporttype : undefined,
    engineType: settings.engineOverride !== 'auto' ? settings.engineOverride : undefined,
    powerPerGenerator: settings.powerPerGenerator,
    costFreightPct: settings.costFreightPct,
    costConductorPct: settings.costConductorPct,
    costDrivePct: settings.costDrivePct,
    maintFreightPct: settings.maintFreightPct,
    maintConductorPct: settings.maintConductorPct,
    maintDrivePct: settings.maintDrivePct,
    amortizationOverride: settings.amortizationOverride !== '' ? Number(settings.amortizationOverride) : undefined,
    efficiencyOverride: settings.efficiencyOverride !== '' ? Number(settings.efficiencyOverride) : undefined,
    userPrompt: `${gen.common?.name || ''} ${gen.common?.jaName || ''}`
  };
}

// 計算結果をフォーム入力欄およびコレクション全車両へ反映する
export function applyVehicleCostCalculation(gen, state, { syncCollection = true } = {}) {
  if (!gen || gen.currentObjType !== 'vehicle' || !state) return null;
  const settings = getCostSettings(gen);
  const { vehicles, activePos, isCollection } = buildTargetVehicles(gen, state, settings.scope);
  const res = calculateDatMakerCosts(vehicles, buildCostCalcOptions(gen, settings));
  if (!res) return null;

  if (isCollection && syncCollection) {
    vehicles.forEach((it, idx) => {
      const pv = res.perVehicle[idx];
      if (!pv) return;
      const hasAnyBasis = (Number(it.values?.power) || 0) > 0 || (Number(it.values?.payload) || 0) > 0 || pv.driversRoom > 0;
      if (hasAnyBasis) {
        it.values.cost = String(pv.cost);
        it.values.runningcost = String(pv.runningcost);
      }
    });
  }

  const activePv = res.perVehicle[activePos];
  if (activePv) {
    const hasAnyBasis = (Number(state.power) || 0) > 0 || (Number(state.payload) || 0) > 0 || activePv.driversRoom > 0;
    if (hasAnyBasis) {
      state.cost = String(activePv.cost);
      state.runningcost = String(activePv.runningcost);
      const inpCost = document.querySelector('#dat-dynamic-fields [data-dat-field-key="cost"]');
      const inpRun = document.querySelector('#dat-dynamic-fields [data-dat-field-key="runningcost"]');
      if (inpCost) inpCost.value = state.cost;
      if (inpRun) inpRun.value = state.runningcost;
    }
  }
  return { res, activePv, isCollection, vehicleCount: vehicles.length };
}

// 車両タブ補助パネルを描画する
export function renderVehicleCostPanel(container, gen, state, onChanged) {
  if (!container) return;
  if (!gen || gen.currentObjType !== 'vehicle' || !state) {
    container.style.display = 'none';
    container.innerHTML = '';
    return;
  }

  const settings = getCostSettings(gen);
  container.style.display = '';

  // 自動計算ON時は現在の入力値でリアルタイム反映
  if (gen._vehicleCostAutoSync) {
    applyVehicleCostCalculation(gen, state, { syncCollection: true });
  }

  const { vehicles, activePos, isCollection } = buildTargetVehicles(gen, state, settings.scope);
  const res = calculateDatMakerCosts(vehicles, buildCostCalcOptions(gen, settings));
  const activePv = res?.perVehicle?.[activePos];

  const svcOptions = [
    `<option value="auto"${settings.transporttype === 'auto' ? ' selected' : ''}>自動判定 (${res?.serviceType || 'Commuter'})</option>`,
    ...Object.entries(SERVICE_TYPE_COEFFS).map(([k, v]) =>
      `<option value="${k}"${settings.transporttype === k ? ' selected' : ''}>${v.label}</option>`
    )
  ].join('');

  const engOptions = [
    `<option value="auto"${settings.engineOverride === 'auto' ? ' selected' : ''}>車両設定連動 (${res?.engineType || 'electric'})</option>`,
    ...Object.entries(ENGINE_TYPE_COEFFS).map(([k, v]) =>
      `<option value="${k}"${settings.engineOverride === k ? ' selected' : ''}>${v.label}</option>`
    )
  ].join('');

  const hasCol = Boolean(gen.collectionMgr?.hasCollection?.());
  const curCars = state._dmCars ?? '1';
  const curDrv = state._dmDriversRoom ?? '';
  const curGen = state._dmGenerators ?? '';

  container.innerHTML = `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:4px;">
      <span style="font-size:11px; font-weight:bold; color:#9cdcfe;">📊 DatMaker.gsheet コスト自動計算</span>
      <label class="dat-check-item" style="font-size:10px; margin:0;" title="速度・出力・重量・定員・登場年等の変更時に cost / runningcost を自動で再計算します">
        <input type="checkbox" id="chk-dm-autosync"${gen._vehicleCostAutoSync ? ' checked' : ''}> 自動計算ON
      </label>
    </div>
    <div class="dat-field-grid">
      <div class="dat-field">
        <label>列車種別 (transporttype)</label>
        <select id="sel-dm-service">${svcOptions}</select>
      </div>
      <div class="dat-field">
        <label>動力係数 (engine_type)</label>
        <select id="sel-dm-engine">${engOptions}</select>
      </div>
      ${hasCol ? `
      <div class="dat-field full-width">
        <label>計算対象範囲</label>
        <select id="sel-dm-scope">
          <option value="consist"${settings.scope === 'consist' ? ' selected' : ''}>編成全体一括 (${vehicles.length}両分で按分計算)</option>
          <option value="single"${settings.scope === 'single' ? ' selected' : ''}>現在選択中の1車両のみで計算</option>
        </select>
      </div>` : ''}
    </div>

    <details style="margin-top:4px;"${gen._vehicleCostDetailOpen ? ' open' : ''}>
      <summary id="sum-dm-detail" style="cursor:pointer; font-size:10px; color:#b8c7d9;">⚙️ 詳細パラメータ (配分率・運転台・発電機・標準両数)</summary>
      <div class="dat-field-grid mt-05" style="font-size:10px;">
        <div class="dat-field">
          <label>この車両の標準両数 (Cars)</label>
          <input type="number" id="inp-dm-cars" min="1" max="64" value="${curCars}">
        </div>
        <div class="dat-field">
          <label>運転台数 (drivers-room / 空=自動)</label>
          <input type="number" id="inp-dm-drivers" min="0" max="8" placeholder="自動 (${activePv?.driversRoom ?? 0})" value="${curDrv}">
        </div>
        <div class="dat-field">
          <label>動力ユニット数 (generators / 空=自動)</label>
          <input type="number" id="inp-dm-generators" min="0" step="0.5" placeholder="自動 (${activePv ? activePv.generators.toFixed(1) : 0})" value="${curGen}">
        </div>
        <div class="dat-field">
          <label>power/generator (kW)</label>
          <input type="number" id="inp-dm-pwr-gen" min="1" value="${settings.powerPerGenerator}">
        </div>
        <div class="dat-field">
          <label>償却月数 (空=自動:${res ? res.amortizationMonths : '-'})</label>
          <input type="number" id="inp-dm-amort" step="0.25" placeholder="自動" value="${settings.amortizationOverride}">
        </div>
        <div class="dat-field">
          <label>稼働効率 (空=自動:${res ? res.operatingEfficiency.toFixed(2) : '-'})</label>
          <input type="number" id="inp-dm-eff" step="0.05" placeholder="自動" value="${settings.efficiencyOverride}">
        </div>
        <div class="dat-field">
          <label>cost 配分 % (貨/乗/動)</label>
          <div class="row" style="gap:3px;">
            <input type="number" id="inp-dm-cf" value="${settings.costFreightPct}" style="width:44px;">
            <input type="number" id="inp-dm-cc" value="${settings.costConductorPct}" style="width:44px;">
            <input type="number" id="inp-dm-cd" value="${settings.costDrivePct}" style="width:44px;">
          </div>
        </div>
        <div class="dat-field">
          <label>maint 配分 % (貨/乗/動)</label>
          <div class="row" style="gap:3px;">
            <input type="number" id="inp-dm-mf" value="${settings.maintFreightPct}" style="width:44px;">
            <input type="number" id="inp-dm-mc" value="${settings.maintConductorPct}" style="width:44px;">
            <input type="number" id="inp-dm-md" value="${settings.maintDrivePct}" style="width:44px;">
          </div>
        </div>
      </div>
    </details>

    <div class="info-text mt-05" style="line-height:1.45; color:#cfe7ff;">
      ${res && activePv ? `
        算出結果 → <b>cost=${activePv.cost}</b> / <b>runningcost=${activePv.runningcost}</b> (利益/tile=${activePv.profitsPerTile})<br>
        基準速度: ${res.refSpeed}km/h (ボーナス ${res.speedBonus >= 0 ? '+' : ''}${res.speedBonus}‰) | 物理最高速: ${res.physicalMaxSpeed.toFixed(1)}km/h | 償却: ${res.amortizationMonths}ヶ月 / 稼働: ${res.operatingEfficiency.toFixed(2)}
        ${res.payloadCostClamped ? '<br><span style="color:#ffcf70;">※出力過多または定員少のため積載側製造費が0に補正されています</span>' : ''}
      ` : '車両パラメータを入力すると算出結果が表示されます'}
    </div>
    <div class="btn-group mt-05">
      <button type="button" id="btn-dm-recalc" class="btn-sm btn-primary">🧮 DatMaker方式で計算＆反映${isCollection ? ` (${vehicles.length}両)` : ''}</button>
    </div>
  `;

  const triggerUpdate = () => {
    renderVehicleCostPanel(container, gen, state, onChanged);
    if (gen.autoSync) gen.regenerateOutput();
    gen.app?.markDirty?.();
  };

  document.getElementById('chk-dm-autosync')?.addEventListener('change', (e) => {
    gen._vehicleCostAutoSync = e.target.checked;
    triggerUpdate();
  });
  document.getElementById('sum-dm-detail')?.addEventListener('click', () => {
    gen._vehicleCostDetailOpen = !gen._vehicleCostDetailOpen;
  });
  document.getElementById('sel-dm-service')?.addEventListener('change', (e) => {
    settings.transporttype = e.target.value;
    triggerUpdate();
  });
  document.getElementById('sel-dm-engine')?.addEventListener('change', (e) => {
    settings.engineOverride = e.target.value;
    triggerUpdate();
  });
  document.getElementById('sel-dm-scope')?.addEventListener('change', (e) => {
    settings.scope = e.target.value;
    triggerUpdate();
  });

  const bindNum = (id, setter) => {
    document.getElementById(id)?.addEventListener('change', (e) => {
      setter(e.target.value);
      triggerUpdate();
    });
  };
  bindNum('inp-dm-cars', v => { state._dmCars = v === '' ? '1' : v; });
  bindNum('inp-dm-drivers', v => { state._dmDriversRoom = v; });
  bindNum('inp-dm-generators', v => { state._dmGenerators = v; });
  bindNum('inp-dm-pwr-gen', v => { settings.powerPerGenerator = Number(v) || 140; });
  bindNum('inp-dm-amort', v => { settings.amortizationOverride = v; });
  bindNum('inp-dm-eff', v => { settings.efficiencyOverride = v; });
  bindNum('inp-dm-cf', v => { settings.costFreightPct = Number(v) || 0; });
  bindNum('inp-dm-cc', v => { settings.costConductorPct = Number(v) || 0; });
  bindNum('inp-dm-cd', v => { settings.costDrivePct = Number(v) || 0; });
  bindNum('inp-dm-mf', v => { settings.maintFreightPct = Number(v) || 0; });
  bindNum('inp-dm-mc', v => { settings.maintConductorPct = Number(v) || 0; });
  bindNum('inp-dm-md', v => { settings.maintDrivePct = Number(v) || 0; });

  document.getElementById('btn-dm-recalc')?.addEventListener('click', () => {
    gen._vehicleCostAutoSync = true;
    applyVehicleCostCalculation(gen, state, { syncCollection: true });
    triggerUpdate();
  });
}
