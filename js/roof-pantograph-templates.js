// パンタグラフテンプレート(5種×昇降2姿)の 3D ジオメトリ生成および一般屋上機器スタンプ定義
import { hexToRgb } from './color-utils.js';

export const PANTOGRAPH_TYPES = [
  { id: 'diamond',    label: '菱形 (PS16系)',       desc: '伝統的なひし形枠のパンタグラフ' },
  { id: 'cross',      label: '下枠交差 (PS22系)',   desc: '下枠が中央でX字交差するパンタグラフ' },
  { id: 'z_type',     label: 'Z型 (ジグザグ)',      desc: '路面電車・機関車等のZ字型パンタグラフ' },
  { id: 'bow',        label: 'ビューゲル (弓形)',    desc: '弓形アーチフレームの集電装置' },
  { id: 'single_arm', label: 'シングルアーム (く字)', desc: '片持ちくの字型シングルアーム' }
];

export const PANTOGRAPH_COLOR_PRESETS = [
  {
    id: 'dark_steel',
    label: '標準ダークメタル (視認性重視)',
    colors: { frame: '#7A8490', frameHi: '#AAB4C0', shoe: '#D8B25C', base: '#464C54', insulator: '#F0F4F8' }
  },
  {
    id: 'silver_copper',
    label: '銀枠＋銅すり板 (JR/私鉄標準)',
    colors: { frame: '#B4BCC6', frameHi: '#DCE2EA', shoe: '#D6A454', base: '#545B64', insulator: '#F2F6FA' }
  },
  {
    id: 'red_accent',
    label: '赤ホーン・アクセント (国鉄/特殊)',
    colors: { frame: '#8E98A4', frameHi: '#C84C4C', shoe: '#E0C070', base: '#484E56', insulator: '#F4F6FA' }
  },
  {
    id: 'charcoal',
    label: '濃鉄・ダークグレー (屋根明色向け)',
    colors: { frame: '#525A64', frameHi: '#78828E', shoe: '#C09A52', base: '#343A40', insulator: '#E4E8EE' }
  },
  {
    id: 'white_shinkansen',
    label: '明灰・新幹線系 (カバー・碍子映え)',
    colors: { frame: '#C8D0D8', frameHi: '#EEF2F6', shoe: '#D4B46A', base: '#6E7680', insulator: '#FFFFFF' }
  }
];

export const ROOF_PALETTE_SWATCHES = [
  { name: 'クーラー銀', hex: '#D0D6DC' },
  { name: '明灰', hex: '#B4BCC4' },
  { name: '標準灰', hex: '#8C949E' },
  { name: '濃灰', hex: '#5A626A' },
  { name: '暗鉄', hex: '#3E444A' },
  { name: '白(碍子)', hex: '#EEF2F6' },
  { name: '銅/真鍮', hex: '#D0A458' },
  { name: '茶/錆', hex: '#8A6048' }
];

// パンタグラフ1基分の 3D 線分・点ジオメトリを生成する（length=8基準で屋根長の15%、最大高さ4px）
export function buildPantographGeometry(panto, length = 8) {
  const kind = panto?.type || 'diamond';
  const raised = panto?.raised !== false;
  const u0 = Number(panto?.uNorm) || 0;
  const v0 = Number(panto?.vNorm) || 0;
  const f = Number(panto?.facing) === -1 ? -1 : 1;
  const scale = Math.max(0.6, Math.min(1.6, Number(panto?.scale) || 1.0));
  const maxH = Math.max(0.1, Math.min(4.0, Number(panto?.maxHeightPx) || 4.0));
  const hScale = maxH / 4.0;
  const wScale = 0.85 + 0.15 * scale;

  const presetCols = PANTOGRAPH_COLOR_PRESETS[0].colors;
  const cMap = { ...presetCols, ...(panto?.colors || {}) };
  const cBase = hexToRgb(cMap.base);
  const cIns = hexToRgb(cMap.insulator);
  const cFrm = hexToRgb(cMap.frame);
  const cFrmHi = hexToRgb(cMap.frameHi || cMap.frame);
  const cShoe = hexToRgb(cMap.shoe);

  // 簡素で視認性の高いシルエット生成（横幅+1.5px拡大、高さ+1.5px拡大、フレーム線細め）
  const lenNorm = 8.0 / Math.max(4.0, Number(length) || 8);
  const baseHalfV = (kind === 'diamond' ? 0.105 : 0.075) * scale * lenNorm;
  const du = (kind === 'diamond' ? 0.56 : 0.52) * scale;

  const segs = [];
  const pts = [];
  const pt = (lu, lv, z) => [u0 + lu, v0 + lv * f, z * hScale];

  const wBase = 0.72 * wScale;
  const wFrm = 0.75 * wScale;
  const wShoe = 0.85 * wScale;
  const zBase = 0.95;
  const zRoot = 1.15;

  // 簡素化した中央台座（ごちゃつきを防ぐため1本のみ）
  segs.push({ p0: pt(-du * 0.55, 0.0, zBase), p1: pt(du * 0.55, 0.0, zBase), rgb: cBase, width: wBase });

  const addShoe = (lv, z) => {
    segs.push({ p0: pt(-du * 0.92, lv, z), p1: pt(du * 0.92, lv, z), rgb: cShoe, width: wShoe });
  };

  if (kind === 'diamond') {
    const zh = raised ? 3.85 : 1.75;
    const zm = raised ? 2.5 : 1.45;
    const halfV = baseHalfV;
    for (const su of [-0.55 * du, 0.55 * du]) {
      segs.push({ p0: pt(su * 0.6, 0.0, zRoot), p1: pt(su, -halfV, zm), rgb: cFrm, width: wFrm });
      segs.push({ p0: pt(su * 0.6, 0.0, zRoot), p1: pt(su, halfV, zm), rgb: cFrm, width: wFrm });
      segs.push({ p0: pt(su, -halfV, zm), p1: pt(su * 0.72, 0.0, zh), rgb: cFrmHi, width: wFrm });
      segs.push({ p0: pt(su, halfV, zm), p1: pt(su * 0.72, 0.0, zh), rgb: cFrmHi, width: wFrm });
    }
    addShoe(0.0, zh);
  } else if (kind === 'cross') {
    const zh = raised ? 3.85 : 1.75;
    const zm = raised ? 2.45 : 1.45;
    const halfV = baseHalfV;
    for (const su of [-0.52 * du, 0.52 * du]) {
      segs.push({ p0: pt(su, -halfV * 0.5, zRoot), p1: pt(su * 0.9, halfV, zm), rgb: cFrm, width: wFrm });
      segs.push({ p0: pt(su, halfV * 0.5, zRoot), p1: pt(su * 0.9, -halfV, zm), rgb: cFrm, width: wFrm });
      segs.push({ p0: pt(su * 0.9, -halfV, zm), p1: pt(su * 0.68, 0.0, zh), rgb: cFrmHi, width: wFrm });
      segs.push({ p0: pt(su * 0.9, halfV, zm), p1: pt(su * 0.68, 0.0, zh), rgb: cFrmHi, width: wFrm });
    }
    addShoe(0.0, zh);
  } else if (kind === 'z_type') {
    const zh = raised ? 3.85 : 1.7;
    const zMid = raised ? 2.5 : 1.42;
    const halfV = baseHalfV;
    for (const su of [-0.46 * du, 0.46 * du]) {
      segs.push({ p0: pt(su, -halfV, zRoot), p1: pt(su, halfV, zMid), rgb: cFrm, width: wFrm });
      segs.push({ p0: pt(su, halfV, zMid), p1: pt(su, -halfV * 0.3, zh), rgb: cFrmHi, width: wFrm });
    }
    addShoe(-halfV * 0.3, zh);
  } else if (kind === 'bow') {
    const zh = raised ? 3.85 : 1.65;
    const halfV = baseHalfV;
    const vHinge = -halfV;
    const vTop = halfV * (raised ? 0.4 : 0.9);
    for (const su of [-0.6 * du, 0.6 * du]) {
      segs.push({ p0: pt(su * 0.6, vHinge, zRoot), p1: pt(su * 0.8, vTop, zh - 0.1), rgb: cFrm, width: wFrm });
    }
    addShoe(vTop, zh);
  } else {
    // single_arm: 極小サイズでも「く」の字シルエットが明確に分かる簡素モデル
    const zh = raised ? 3.85 : 1.7;
    const zm = raised ? 2.55 : 1.45;
    const halfV = baseHalfV;
    const vBase = -halfV;
    const vElbow = halfV;
    const vTop = raised ? -halfV * 0.2 : halfV * 0.75;
    for (const su of [-0.38 * du, 0.38 * du]) {
      segs.push({ p0: pt(su * 0.7, vBase, zRoot), p1: pt(su * 0.45, vElbow, zm), rgb: cFrm, width: wFrm });
      segs.push({ p0: pt(su * 0.45, vElbow, zm), p1: pt(su * 0.85, vTop, zh), rgb: cFrmHi, width: wFrm });
    }
    addShoe(vTop, zh);
  }

  return { segs, pts };
}

// 20 × (10*length) の平面マップへクリック配置できる一般屋上機器スタンプ定義
export const ROOF_EQUIPMENT_STAMPS = [
  {
    id: 'cooler_central',
    label: '集中式クーラー (AU75風)',
    buildCells() {
      const cells = [];
      for (let dy = -9; dy <= 9; dy++) {
        for (let dx = -6; dx <= 6; dx++) {
          const edge = Math.abs(dx) === 6 || Math.abs(dy) === 9;
          const grille = !edge && Math.abs(dx) <= 3 && (Math.abs(dy) >= 2 && Math.abs(dy) <= 6);
          const h = edge ? 110 : 145;
          const color = grille ? '#7E868E' : '#D0D6DC';
          cells.push({ dx, dy, h, color });
        }
      }
      return cells;
    }
  },
  {
    id: 'cooler_unit',
    label: '分散式クーラー (1基)',
    buildCells() {
      const cells = [];
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const grille = Math.abs(dx) <= 2 && Math.abs(dy) <= 1;
          cells.push({ dx, dy, h: 120, color: grille ? '#7A828A' : '#CED4DA' });
        }
      }
      return cells;
    }
  },
  {
    id: 'ventilator',
    label: '押込型ベンチレータ',
    buildCells() {
      const cells = [];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          cells.push({ dx, dy, h: 85, color: '#AAB2BA' });
        }
      }
      return cells;
    }
  },
  {
    id: 'resistor',
    label: '屋上抵抗器箱',
    buildCells() {
      const cells = [];
      for (let dy = -5; dy <= 5; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const slit = (dy % 2 === 0) && Math.abs(dx) <= 3;
          cells.push({ dx, dy, h: 105, color: slit ? '#50565E' : '#808890' });
        }
      }
      return cells;
    }
  },
  {
    id: 'antenna',
    label: '列車無線アンテナ',
    buildCells() {
      return [
        { dx: 0, dy: 0, h: 160, color: '#EAEFF4' },
        { dx: -1, dy: 0, h: 75, color: '#9098A2' },
        { dx: 1, dy: 0, h: 75, color: '#9098A2' }
      ];
    }
  },
  {
    id: 'fuse_box',
    label: '高圧ヒューズ/避雷器',
    buildCells() {
      const cells = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          cells.push({ dx, dy, h: 90, color: (dx === 0 && dy === 0) ? '#EEF2F6' : '#646C74' });
        }
      }
      return cells;
    }
  },
  {
    id: 'runboard',
    label: 'ランボード (片側縦5px)',
    buildCells() {
      const cells = [];
      for (let dy = -4; dy <= 4; dy++) {
        cells.push({ dx: 0, dy, h: 55, color: '#949CA4' });
      }
      return cells;
    }
  }
];
