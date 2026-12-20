// 組み込み車両ボディテンプレートのカタログ定義と検索・分類ヘルパー
import { PAK128_STD_WIDTH, PAK128_TILE_SIZE, getPak128CompressedUnitSize } from './pak128-vehicle-layout.js';

export const VEHICLE_TEMPLATE_CATEGORIES = [
  { id: 'all', label: 'すべて' },
  { id: 'zairai', label: '在来線 (zairai)' },
  { id: 'bullet', label: '新幹線 (bullet)' },
  { id: 'doomed', label: 'ドーム屋根 (doomed)' },
  { id: 'loco', label: '機関車 (loco)' },
  { id: 'tram', label: '路面電車 (tram)' },
  { id: 'zairairoof', label: '屋根 (zairairoof)' },
  { id: 'custom', label: '引用・ローカル' }
];

const BUILTIN_TEMPLATE_FILES = [
  { file: 'bullet_len30_0nowin_c3def.png', category: 'bullet', length: 3, width: 85, height: 15, unitH: 15, rows: 1 },
  { file: 'bullet_len40_0nowin_c4def.png', category: 'bullet', length: 4, width: 99, height: 16, unitH: 16, rows: 1 },
  { file: 'bullet_len50_0nowin_c5def.png', category: 'bullet', length: 5, width: 113, height: 18, unitH: 18, rows: 1 },
  { file: 'bullet_len60_0nowin_c6def.png', category: 'bullet', length: 6, width: 125, height: 19, unitH: 19, rows: 1 },
  { file: 'bullet_len70_0nowin_c7def.png', category: 'bullet', length: 7, width: 139, height: 20, unitH: 20, rows: 1 },
  { file: 'bullet_len80_0nowin_c8def.png', category: 'bullet', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'bullet_len80_1door_c8def.png', category: 'bullet', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'bullet_len90_0nowin_c9def.png', category: 'bullet', length: 9, width: 167, height: 23, unitH: 23, rows: 1 },
  { file: 'bullet_lenA0_0nowin_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_0nowin_curved_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_0nowin_dd_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_2door_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_2door_curved_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_2door_dd_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenB0_0nowin_cBdef.png', category: 'bullet', length: 11, width: 195, height: 26, unitH: 26, rows: 1 },
  { file: 'bullet_lenC0_0nowin_cCdef.png', category: 'bullet', length: 12, width: 207, height: 27, unitH: 27, rows: 1 },
  { file: 'doomed_len30_0nowin_c3def.png', category: 'doomed', length: 3, width: 85, height: 15, unitH: 15, rows: 1 },
  { file: 'doomed_len40_0nowin_c4def.png', category: 'doomed', length: 4, width: 99, height: 16, unitH: 16, rows: 1 },
  { file: 'doomed_len50_0nowin_c5def.png', category: 'doomed', length: 5, width: 113, height: 18, unitH: 18, rows: 1 },
  { file: 'doomed_len60_0nowin_c6def.png', category: 'doomed', length: 6, width: 125, height: 19, unitH: 19, rows: 1 },
  { file: 'doomed_len70_0nowin_c7def.png', category: 'doomed', length: 7, width: 139, height: 20, unitH: 20, rows: 1 },
  { file: 'doomed_len80_0nowin_c8def.png', category: 'doomed', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'doomed_len80_0nowin_curved_c8def.png', category: 'doomed', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'doomed_len90_0nowin_c9def.png', category: 'doomed', length: 9, width: 167, height: 23, unitH: 23, rows: 1 },
  { file: 'doomed_lenA0_0nowin_cAdef.png', category: 'doomed', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'doomed_lenA0_0nowin_curved_def.png', category: 'doomed', length: 10, width: 181, height: 103, unitH: 25, rows: 4 },
  { file: 'doomed_lenB0_0nowin_cBdef.png', category: 'doomed', length: 11, width: 195, height: 26, unitH: 26, rows: 1 },
  { file: 'doomed_lenC0_0nowin_cCdef.png', category: 'doomed', length: 12, width: 207, height: 27, unitH: 27, rows: 1 },
  { file: 'loco_len30_0nowin_c4def.png', category: 'loco', length: 3, width: 85, height: 15, unitH: 15, rows: 1 },
  { file: 'loco_len40_0nowin_c4def.png', category: 'loco', length: 4, width: 99, height: 33, unitH: 16, rows: 2 },
  { file: 'loco_len50_0nowin_c5def.png', category: 'loco', length: 5, width: 113, height: 37, unitH: 18, rows: 2 },
  { file: 'loco_len60_0nowin_c6def.png', category: 'loco', length: 6, width: 125, height: 19, unitH: 19, rows: 1 },
  { file: 'loco_len70_0nowin_c7def.png', category: 'loco', length: 7, width: 139, height: 20, unitH: 20, rows: 1 },
  { file: 'loco_len80_0nowin_c8def.png', category: 'loco', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'loco_len90_0nowin_c9def.png', category: 'loco', length: 9, width: 167, height: 23, unitH: 23, rows: 1 },
  { file: 'loco_lenA0_0nowin_cAdef.png', category: 'loco', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'loco_lenB0_0nowin_cBdef.png', category: 'loco', length: 11, width: 195, height: 26, unitH: 26, rows: 1 },
  { file: 'loco_lenC0_0nowin_cCdef.png', category: 'loco', length: 12, width: 207, height: 27, unitH: 27, rows: 1 },
  { file: 'tram_len30_0nowin_c3def.png', category: 'tram', length: 3, width: 85, height: 15, unitH: 15, rows: 1 },
  { file: 'tram_len40_0nowin_c4def.png', category: 'tram', length: 4, width: 99, height: 33, unitH: 16, rows: 2 },
  { file: 'tram_len50_0nowin_c5def.png', category: 'tram', length: 5, width: 113, height: 37, unitH: 18, rows: 2 },
  { file: 'tram_len60_0nowin_c6def.png', category: 'tram', length: 6, width: 125, height: 19, unitH: 19, rows: 1 },
  { file: 'tram_len70_0nowin_c7def.png', category: 'tram', length: 7, width: 139, height: 20, unitH: 20, rows: 1 },
  { file: 'tram_len80_0nowin_c8def.png', category: 'tram', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'tram_len90_0nowin_c9def.png', category: 'tram', length: 9, width: 167, height: 23, unitH: 23, rows: 1 },
  { file: 'tram_lenA0_0nowin_cAdef.png', category: 'tram', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'tram_lenB0_0nowin_cBdef.png', category: 'tram', length: 11, width: 195, height: 26, unitH: 26, rows: 1 },
  { file: 'tram_lenC0_0nowin_cCdef.png', category: 'tram', length: 12, width: 207, height: 27, unitH: 27, rows: 1 },
  { file: 'zairai_len30_0nowin_c3def.png', category: 'zairai', length: 3, width: 85, height: 15, unitH: 15, rows: 1 },
  { file: 'zairai_len30_0nowin_curved_c3def.png', category: 'zairai', length: 3, width: 85, height: 15, unitH: 15, rows: 1 },
  { file: 'zairai_len40_0nowin_c4def.png', category: 'zairai', length: 4, width: 99, height: 16, unitH: 16, rows: 1 },
  { file: 'zairai_len40_0nowin_curved_c4def.png', category: 'zairai', length: 4, width: 99, height: 16, unitH: 16, rows: 1 },
  { file: 'zairai_len50_0nowin_c5def.png', category: 'zairai', length: 5, width: 113, height: 37, unitH: 18, rows: 2 },
  { file: 'zairai_len50_0nowin_curved_c5def.png', category: 'zairai', length: 5, width: 113, height: 18, unitH: 18, rows: 1 },
  { file: 'zairai_len60_0nowin_c6def.png', category: 'zairai', length: 6, width: 125, height: 59, unitH: 19, rows: 3 },
  { file: 'zairai_len60_0nowin_curved_c6def.png', category: 'zairai', length: 6, width: 125, height: 19, unitH: 19, rows: 1 },
  { file: 'zairai_len70_0nowin_c7def.png', category: 'zairai', length: 7, width: 139, height: 41, unitH: 20, rows: 2 },
  { file: 'zairai_len70_0nowin_curved_c7def.png', category: 'zairai', length: 7, width: 139, height: 20, unitH: 20, rows: 1 },
  { file: 'zairai_len70_1door_curved.png', category: 'zairai', length: 7, width: 139, height: 83, unitH: 20, rows: 4 },
  { file: 'zairai_len70_1door_curved_c7def.png', category: 'zairai', length: 7, width: 139, height: 20, unitH: 20, rows: 1 },
  { file: 'zairai_len70_3door.png', category: 'zairai', length: 7, width: 139, height: 83, unitH: 20, rows: 4 },
  { file: 'zairai_len80_0nowin_c8def.png', category: 'zairai', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'zairai_len80_0nowin_curved_c8def.png', category: 'zairai', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'zairai_len80_1door.png', category: 'zairai', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'zairai_len80_1door_curved.png', category: 'zairai', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'zairai_len80_1door_curved_c8def.png', category: 'zairai', length: 8, width: 153, height: 114, unitH: 22, rows: 5 },
  { file: 'zairai_len80_2door_curved_c8def.png', category: 'zairai', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'zairai_len80_2doorexp_curved_c8def.png', category: 'zairai', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'zairai_len80_3door.png', category: 'zairai', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'zairai_len80_3door_curved_c8def.png', category: 'zairai', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'zairai_len80_3door_stainless_c8def.png', category: 'zairai', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'zairai_len80_4door.png', category: 'zairai', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'zairai_len80_4door_curved.png', category: 'zairai', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'zairai_len90_0nowin_c9def.png', category: 'zairai', length: 9, width: 167, height: 23, unitH: 23, rows: 1 },
  { file: 'zairai_len90_0nowin_curved_c9def.png', category: 'zairai', length: 9, width: 167, height: 23, unitH: 23, rows: 1 },
  { file: 'zairai_lenA0_0nowin_c8def.png', category: 'zairai', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'zairai_lenA0_0nowin_curved_cAdef.png', category: 'zairai', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'zairai_lenB0_0nowin_cBdef.png', category: 'zairai', length: 11, width: 195, height: 26, unitH: 26, rows: 1 },
  { file: 'zairai_lenB0_0nowin_curved_cBdef.png', category: 'zairai', length: 11, width: 195, height: 26, unitH: 26, rows: 1 },
  { file: 'zairai_lenC0_0nowin_cCdef.png', category: 'zairai', length: 12, width: 207, height: 27, unitH: 27, rows: 1 },
  { file: 'zairai_lenC0_0nowin_curved_cCdef.png', category: 'zairai', length: 12, width: 207, height: 27, unitH: 27, rows: 1 },
  { file: 'zairairoof_len80_domed_c8def.png', category: 'zairairoof', length: 8, width: 153, height: 22, unitH: 22, rows: 1 }
];

const PAK128_LEN_RANGE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const pak128LenTag = (len) => (len === 10 ? 'A' : (len === 11 ? 'B' : (len === 12 ? 'C' : String(len))));

// pak128 の長さ別(len30〜lenC0)シリーズ定義（圧縮・標準の双方を自動展開）
const PAK128_SERIES_DEFS = [
  { category: 'bullet', stem: 'pak128_bullet_len{T}0_0nowin' },
  { category: 'loco',   stem: 'pak128_loco_len{T}0_0nowin' },
  { category: 'tram',   stem: 'pak128_tram_len{T}0_0nowin' },
  { category: 'zairai', stem: 'pak128_zairai_len{T}0_0nowin' },
  { category: 'zairai', stem: 'pak128_zairai_len{T}0_0nowin_jnr_curved' },
  { category: 'zairai', stem: 'pak128_zairai_len{T}0_0nowin_jre_curved' }
];

const BUILTIN_PAK128_TEMPLATE_FILES = [
  ...PAK128_SERIES_DEFS.flatMap(({ category, stem }) =>
    PAK128_LEN_RANGE.flatMap((length) => {
      const T = pak128LenTag(length);
      const base = stem.replace('{T}', T);
      const sz = getPak128CompressedUnitSize(length);
      return [
        { file: `${base}_c${T}def.png`, category, pakSize: 'pak128', layout: 'compressed', length, width: sz.w, height: sz.h, unitH: sz.h, rows: 1 },
        { file: `${base}_s${T}def.png`, category, pakSize: 'pak128', layout: 'standard', length, width: PAK128_STD_WIDTH, height: PAK128_TILE_SIZE, unitH: PAK128_TILE_SIZE, rows: 1 }
      ];
    })
  ),
  // 固定2ドア2階建て新幹線(lenA)
  { file: 'pak128_bullet_lenA0_2door_dd_cAdef.png', category: 'bullet', pakSize: 'pak128', layout: 'compressed', length: 10, width: 331, height: 49, unitH: 49, rows: 1 },
  { file: 'pak128_bullet_lenA0_2door_dd_sAdef.png', category: 'bullet', pakSize: 'pak128', layout: 'standard', length: 10, width: PAK128_STD_WIDTH, height: PAK128_TILE_SIZE, unitH: PAK128_TILE_SIZE, rows: 1 }
];

// ファイル名から日本語の補足ラベルを生成する
export function describeVehicleTemplate(filename) {
  const raw = String(filename || '');
  const isPak128 = /^pak128_/i.test(raw);
  const name = raw.replace(/^pak128_/i, '');
  const tags = [];
  if (isPak128) tags.push('pak128');
  if (/^bullet/i.test(name)) tags.push('新幹線');
  else if (/^doomed/i.test(name)) tags.push('ドーム屋根');
  else if (/^loco/i.test(name)) tags.push('機関車');
  else if (/^tram/i.test(name)) tags.push('路面電車');
  else if (/^zairairoof/i.test(name)) tags.push('在来線屋根');
  else if (/^zairai/i.test(name)) tags.push('在来線');

  const doorMatch = name.match(/(\d)door(exp)?/i);
  if (doorMatch) {
    tags.push(doorMatch[2] ? `${doorMatch[1]}扉特急` : `${doorMatch[1]}扉`);
  } else if (/0nowin/i.test(name)) {
    tags.push('窓無素体');
  }

  if (/_dd_/i.test(name)) tags.push('2階建');
  if (/jnr_curved/i.test(name)) tags.push('標準裾絞り');
  else if (/jre_curved/i.test(name)) tags.push('JR東日本裾絞り');
  else if (/curved/i.test(name)) tags.push('丸屋根/拡幅');
  if (/stainless/i.test(name)) tags.push('ステンレス');
  if (/domed/i.test(name)) tags.push('ドーム');
  if (isPak128) {
    if (/_s[0-9A-C]def\.png$/i.test(name)) tags.push('標準配置');
    else if (/_c[0-9A-C]def\.png$/i.test(name)) tags.push('圧縮配置');
  }

  return tags.length > 0 ? tags.join(' / ') : raw;
}

// 組み込みテンプレートカタログ一覧を返す (pak64: 82件 / pak128: 122件)
export function getBuiltinVehicleTemplates() {
  const mapEntry = (item, pakSize, dir) => ({
    id: `builtin:${item.file}`,
    sourceType: 'builtin',
    pakSize,
    layout: item.layout || 'compressed',
    url: `./templates/${dir}/${item.file}`,
    name: item.file,
    displayLabel: describeVehicleTemplate(item.file),
    category: item.category,
    length: item.length,
    width: item.width,
    height: item.height,
    unitH: item.unitH,
    rows: item.rows,
    img: null
  });
  return [
    ...BUILTIN_TEMPLATE_FILES.map((item) => mapEntry(item, 'pak64', 'body')),
    ...BUILTIN_PAK128_TEMPLATE_FILES.map((item) => mapEntry(item, 'pak128', 'body128'))
  ];
}
