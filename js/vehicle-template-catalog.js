// 組み込み車両ボディテンプレートのカタログ定義と検索・分類ヘルパー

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
  { file: 'bullet_len80_0nowin_c8def.png', category: 'bullet', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'bullet_len80_1door_c8def.png', category: 'bullet', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'bullet_lenA0_0nowin_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_0nowin_curved_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_0nowin_dd_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_2door_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_2door_curved_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'bullet_lenA0_2door_dd_cAdef.png', category: 'bullet', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'doomed_len80_0nowin_c8def.png', category: 'doomed', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'doomed_len80_0nowin_curved_c8def.png', category: 'doomed', length: 8, width: 153, height: 91, unitH: 22, rows: 4 },
  { file: 'doomed_lenA0_0nowin_curved_def.png', category: 'doomed', length: 10, width: 181, height: 103, unitH: 25, rows: 4 },
  { file: 'loco_len40_0nowin_c4def.png', category: 'loco', length: 4, width: 99, height: 33, unitH: 16, rows: 2 },
  { file: 'loco_len50_0nowin_c5def.png', category: 'loco', length: 5, width: 113, height: 37, unitH: 18, rows: 2 },
  { file: 'loco_len60_0nowin_c6def.png', category: 'loco', length: 6, width: 125, height: 19, unitH: 19, rows: 1 },
  { file: 'loco_len70_0nowin_c7def.png', category: 'loco', length: 7, width: 139, height: 20, unitH: 20, rows: 1 },
  { file: 'loco_len80_0nowin_c8def.png', category: 'loco', length: 8, width: 153, height: 22, unitH: 22, rows: 1 },
  { file: 'tram_len40_0nowin_c4def.png', category: 'tram', length: 4, width: 99, height: 33, unitH: 16, rows: 2 },
  { file: 'tram_len50_0nowin_c5def.png', category: 'tram', length: 5, width: 113, height: 37, unitH: 18, rows: 2 },
  { file: 'tram_len60_0nowin_c6def.png', category: 'tram', length: 6, width: 125, height: 19, unitH: 19, rows: 1 },
  { file: 'zairai_len50_0nowin_c5def.png', category: 'zairai', length: 5, width: 113, height: 37, unitH: 18, rows: 2 },
  { file: 'zairai_len60_0nowin_c6def.png', category: 'zairai', length: 6, width: 125, height: 59, unitH: 19, rows: 3 },
  { file: 'zairai_len70_0nowin_c7def.png', category: 'zairai', length: 7, width: 139, height: 41, unitH: 20, rows: 2 },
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
  { file: 'zairai_lenA0_0nowin_c8def.png', category: 'zairai', length: 10, width: 181, height: 25, unitH: 25, rows: 1 },
  { file: 'zairairoof_len80_domed_c8def.png', category: 'zairairoof', length: 8, width: 153, height: 22, unitH: 22, rows: 1 }
];

// ファイル名から日本語の補足ラベルを生成する
export function describeVehicleTemplate(filename) {
  const name = String(filename || '');
  const tags = [];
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
  if (/curved/i.test(name)) tags.push('丸屋根/拡幅');
  if (/stainless/i.test(name)) tags.push('ステンレス');
  if (/domed/i.test(name)) tags.push('ドーム');

  return tags.length > 0 ? tags.join(' / ') : name;
}

// 組み込みテンプレートカタログ一覧を返す
export function getBuiltinVehicleTemplates() {
  return BUILTIN_TEMPLATE_FILES.map((item) => ({
    id: `builtin:${item.file}`,
    sourceType: 'builtin',
    url: `./templates/body/${item.file}`,
    name: item.file,
    displayLabel: describeVehicleTemplate(item.file),
    category: item.category,
    length: item.length,
    width: item.width,
    height: item.height,
    unitH: item.unitH,
    rows: item.rows,
    img: null
  }));
}
