// DatMaker.gsheet 準拠の貨物運賃・年代基準速度・動力種別・列車種別テーブル定義

// 貨物別料金テーブル (P3:T33 相当: [貨物名, 基礎運賃Q, ボーナス比率R, 重量T, tあたり車両重量U])
const RAW_FREIGHT_ROWS = [
  ['Passagiere', 0.45, 0.15, 0.075, 0.075 * 140 / 44],
  ['Post', 0.55, 0.15, 0.05, 0.05 * 100 / 30],
  ['Autos', 3.8, 0.05, 1.8, 1.8 * 8 / 15],
  ['Papier', 1.2, 0.04, 2.5, 2.5 * 10 / 20],
  ['Stahl', 1.6, 0.02, 1.0, 1.0 * 25 / 15],
  ['milk', 0.9, 0.09, 0.1, 0.1 * 25 / 17.5],
  ['waste', 0.24, 0.0, 0.5, 0.5 * 25 / 15],
  ['Buecher', 3.3, 0.03, 0.25, 0.25 * 25 / 20],
  ['Chemicals', 2.7, 0.05, 0.3, 0.3 * 25 / 20],
  ['Concrete', 1.3, 0.08, 1.0, 1.0 * 25 / 20],
  ['Medicine', 3.9, 0.08, 0.1, 0.1 * 25 / 20],
  ['Moebel', 3.6, 0.03, 0.2, 0.2 * 25 / 20],
  ['PrintersInk', 6.3, 0.12, 0.1, 0.1 * 25 / 20],
  ['canned_food', 2.7, 0.02, 0.1, 0.1 * 25 / 20],
  ['beer', 2.85, 0.09, 0.1, 0.1 * 25 / 20],
  ['flour', 2.55, 0.07, 0.1, 0.1 * 25 / 17.5],
  ['Eisenerz', 1.95, 0.02, 1.0, 1.0 * 25 / 15],
  ['Kohle', 2.1, 0.02, 1.0, 1.0 * 25 / 15],
  ['Sand', 1.5, 0.02, 1.0, 1.0 * 25 / 15],
  ['Stone', 1.5, 0.02, 1.0, 1.0 * 25 / 15],
  ['grain', 1.4, 0.05, 0.1, 0.1 * 25 / 20],
  ['Gasoline', 5.1, 0.04, 0.86, 0.86 * 35 / 17.5],
  ['Oel', 2.1, 0.03, 0.9, 0.9 * 35 / 17.5],
  ['food', 6.6, 0.14, 0.1, 0.1 * 25 / 25],
  ['meat', 8.7, 0.08, 0.1, 0.1 * 25 / 25],
  ['fish', 9.3, 0.07, 0.1, 0.1 * 25 / 25],
  ['Bretter', 1.52, 0.04, 1.0, 1.0 * 25 / 15],
  ['Holz', 1.85, 0.02, 0.85, 0.85 * 25 / 15],
  ['Cement', 1.0, 0.03, 1.0, 1.0 * 35 / 17.5],
  ['Plastik', 0.7, 0.04, 0.5, 0.5 * 35 / 17.5],
  ['None', 0.0, 0.0, 0.0, 0.0]
];

export const FREIGHT_COST_MAP = new Map(
  RAW_FREIGHT_ROWS.map(([name, baseFare, bonusRatio, weight, vehWeightPerTon]) => [
    name.toLowerCase(),
    { name, baseFare, bonusRatio, weight, vehWeightPerTon }
  ])
);

export const FREIGHT_ALIASES = {
  passenger: 'passagiere',
  passengers: 'passagiere',
  pax: 'passagiere',
  mail: 'post',
  cars: 'autos',
  paper: 'papier',
  steel: 'stahl',
  iron: 'stahl',
  books: 'buecher',
  iron_ore: 'eisenerz',
  ore: 'eisenerz',
  coal: 'kohle',
  oil: 'oel',
  gasolin: 'gasoline',
  wood: 'holz',
  logs: 'holz',
  planks: 'bretter',
  boards: 'bretter',
  zement: 'cement',
  plastic: 'plastik',
  nahrung: 'food',
  goods: 'canned_food',
  stueckgut: 'canned_food'
};

// 年代別スピードボーナス基準テーブル (Track / Road)
export const SPEED_BONUS_ERAS = {
  track: [
    [1835, 10], [1870, 60], [1900, 65], [1920, 80], [1970, 100], [2007, 140], [2020, 180]
  ],
  road: [
    [1911, 21], [1928, 50], [2001, 82], [2032, 85]
  ]
};

// Pulldowns シート準拠の動力種別係数
export const ENGINE_TYPE_COEFFS = {
  steam: { label: 'steam (蒸気)', amortization: 4.5, efficiency: 0.35, maintDrive: 0.4 },
  diesel: { label: 'diesel (ディーゼル)', amortization: 4.0, efficiency: 0.35, maintDrive: 0.35 },
  electric: { label: 'electric (電気)', amortization: 2.5, efficiency: 0.35, maintDrive: 0.2 },
  bio: { label: 'bio (バイオ)', amortization: 3.5, efficiency: 0.35, maintDrive: 0.45 },
  battery: { label: 'battery (蓄電池)', amortization: 4.0, efficiency: 0.35, maintDrive: 0.35 },
  sail: { label: 'sail (帆走)', amortization: 2.0, efficiency: 0.35, maintDrive: 0.05 },
  fuel_cell: { label: 'fuel_cell (燃料電池)', amortization: 3.0, efficiency: 0.35, maintDrive: 0.3 },
  hydrogene: { label: 'hydrogene (水素)', amortization: 3.0, efficiency: 0.35, maintDrive: 0.3 }
};

// Pulldowns シート準拠の列車/サービス種別係数 (transporttype)
export const SERVICE_TYPE_COEFFS = {
  Commuter: { label: 'Commuter (通勤・近郊)', amortization: 0.0, efficiency: 0.0 },
  Express: { label: 'Express (特急・急行)', amortization: -0.5, efficiency: -0.15 },
  HighSpeed: { label: 'HighSpeed (新幹線・高速)', amortization: 0.0, efficiency: -0.25 },
  Luxury: { label: 'Luxury (優等・観光・豪華)', amortization: 2.0, efficiency: 0.25 },
  Freight: { label: 'Freight (貨物)', amortization: -0.75, efficiency: 0.1 }
};

// シートの「形式の定義」既定値
export const DEFAULT_DATMAKER_OPTIONS = {
  powerPerGenerator: 140,
  costFreightPct: 40,
  costConductorPct: 10,
  costDrivePct: 50,
  maintFreightPct: 5,
  maintConductorPct: 5,
  maintDrivePct: 20
};
