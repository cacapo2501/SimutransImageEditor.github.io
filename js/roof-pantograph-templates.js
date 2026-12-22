// パンタグラフテンプレート(6種×昇降2姿×台座3種・接地面高さ指定)の 3D ジオメトリ生成および一般屋上機器スタンプ定義
import { hexToRgb } from './color-utils.js';

export const PANTOGRAPH_TYPES = [
  { id: 'diamond',       label: '菱形 (PS16系)',               desc: '伝統的なひし形枠のパンタグラフ' },
  { id: 'cross',         label: '下枠交差 (PS22系)',           desc: '下枠が中央でX字交差するパンタグラフ' },
  { id: 'z_type',        label: 'Z型 (ジグザグ)',              desc: '路面電車・機関車等のZ字型パンタグラフ' },
  { id: 'bow',           label: 'ビューゲル (弓形)',            desc: '弓形アーチフレームの集電装置' },
  { id: 'single_arm',    label: 'シングルアーム (く字)',         desc: '片持ちくの字型シングルアーム（並列2本枠）' },
  { id: 'single_arm_jp', label: 'シングルアーム日本式 (PS33系)', desc: '中央1本下枠＋Y字分岐上枠・碍子付きの日本式シングルアーム' }
];

export const PANTOGRAPH_BASE_TYPES = [
  { id: 'standard',   label: '標準台座 (細バー)' },
  { id: 'shinkansen', label: '新幹線台座 (カバー付)' },
  { id: 'none',       label: '台座なし' }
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
    colors: { frame: '#C8D0D8', frameHi: '#EEF2F6', shoe: '#D4B46A', base: '#B8C0C8', insulator: '#FFFFFF' }
  },
  {
    id: 'ac_green_insulator',
    label: '交流電機 (緑碍子・標準枠)',
    colors: { frame: '#8E98A4', frameHi: '#B8C0CA', shoe: '#D6A454', base: '#484E56', insulator: '#3FA36C' }
  }
];

export const ROOF_PALETTE_SWATCHES = [
  { name: 'クーラー銀', hex: '#D0D6DC' },
  { name: '明灰', hex: '#B4BCC4' },
  { name: '標準灰', hex: '#8C949E' },
  { name: '濃灰', hex: '#5A626A' },
  { name: '暗鉄', hex: '#3E444A' },
  { name: '白(碍子)', hex: '#EEF2F6' },
  { name: '交流碍子(緑)', hex: '#3FA36C' },
  { name: '交流碍子(淡緑)', hex: '#74C69D' },
  { name: '交流碍子(濃茶)', hex: '#6C3B2A' },
  { name: '銅/真鍮', hex: '#D0A458' },
  { name: '茶/錆', hex: '#8A6048' }
];

// パンタグラフの実効接地面高さ(px)を算出する（未指定時は台座種別に応じた既定値）
export function resolvePantoGroundZ(panto, pakSize = 'pak64', maxHeightPx = null) {
  const is128 = pakSize === 'pak128';
  const maxAllowed = is128 ? 6.0 : 4.0;
  const maxH = Math.max(0.1, Math.min(maxAllowed, Number(maxHeightPx) || maxAllowed));
  const hScale = maxH / 4.0;
  const baseType = panto?.baseType || 'standard';
  const raw = panto?.groundZ;
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return Math.max(-2.0, Math.min(maxAllowed, Math.round(n * 10) / 10));
  }
  return baseType === 'shinkansen' ? 0.0 : Math.round(0.95 * hScale * 10) / 10;
}

// パンタグラフ1基分の 3D 線分・点・面(新幹線台座)ジオメトリを生成する
// pak64: 屋根上最大高4.0px / pak128: 屋根12px→集電板18px (屋根上最大高6.0px)
export function buildPantographGeometry(panto, length = 8, pakSize = 'pak64') {
  const is128 = pakSize === 'pak128';
  const maxAllowed = is128 ? 6.0 : 4.0;
  const kind = panto?.type || 'diamond';
  const baseType = panto?.baseType || 'standard';
  const raised = panto?.raised !== false;
  const u0 = Number(panto?.uNorm) || 0;
  const v0 = Number(panto?.vNorm) || 0;
  const f = Number(panto?.facing) === -1 ? -1 : 1;
  const scale = Math.max(0.6, Math.min(1.6, Number(panto?.scale) || 1.0));
  const maxH = Math.max(0.1, Math.min(maxAllowed, Number(panto?.maxHeightPx) || maxAllowed));
  // 基準形状(0..4.0)を pak規格の最大高 (pak64:4px, pak128:6px) へスケーリングする
  const hScale = maxH / 4.0;
  // フレームが太く潰れないよう細身のスケールを採用
  const wScale = (0.85 + 0.15 * scale) * (is128 ? 1.0 : 0.90);

  const presetCols = PANTOGRAPH_COLOR_PRESETS[0].colors;
  const cMap = { ...presetCols, ...(panto?.colors || {}) };
  const cBase = hexToRgb(cMap.base);
  const cIns = hexToRgb(cMap.insulator);
  const cFrm = hexToRgb(cMap.frame);
  const cFrmHi = hexToRgb(cMap.frameHi || cMap.frame);
  const cShoe = hexToRgb(cMap.shoe);

  const lenNorm = 8.0 / Math.max(3.0, Number(length) || 8);
  const baseHalfV = (kind === 'diamond' ? 0.105 : 0.075) * scale * lenNorm;
  // pak128 の SE/NW スロット幅(11px)内に集電舟が綺麗に収まるよう横幅係数を調整
  const duBase = kind === 'diamond' ? 0.56 : 0.52;
  const du = (is128 ? duBase * 0.80 : duBase) * scale;

  const segs = [];
  const pts = [];
  const quads = [];
  // zPx は実 px 座標（接地面高さ groundZ や台座高さを直感的に反映）
  const ptPx = (lu, lv, zPx) => [u0 + lu, v0 + lv * f, zPx];
  const worldPt = (lu, lv, zPx) => [u0 + lu, v0 + lv, zPx];

  const wBase = 0.52 * wScale;
  const wFrm = 0.46 * wScale;
  const wShoe = 0.58 * wScale;

  // 接地面高さと台座高さを実 px で解決（未指定時は従来互換 zBase=0.95*hScale / 新幹線は 0.0px）
  const hasExplicitGround = panto?.groundZ !== undefined && panto?.groundZ !== null && panto?.groundZ !== '';
  const zGroundPx = hasExplicitGround
    ? Math.max(-2.0, Math.min(maxAllowed, Number(panto.groundZ) || 0))
    : (baseType === 'shinkansen' ? 0.0 : 0.95 * hScale);

  let zRootPx = zGroundPx;
  if (baseType === 'standard') {
    segs.push({ p0: ptPx(-du * 0.55, 0.0, zGroundPx), p1: ptPx(du * 0.55, 0.0, zGroundPx), rgb: cBase, width: wBase });
    zRootPx = zGroundPx + 0.20 * hScale;
  } else if (baseType === 'shinkansen') {
    // 新幹線カバー・台座（底面→上面へわずかに絞った立体台座＋上面碍子ピン）
    const pedH = (is128 ? 1.8 : 1.2) * Math.max(0.75, Math.min(1.25, scale));
    const zTop = zGroundPx + pedH;
    const pwB = du * 0.86;
    const plB = baseHalfV * 1.48;
    const pwT = du * 0.70;
    const plT = baseHalfV * 1.15;

    const b0 = worldPt(-pwB, -plB, zGroundPx);
    const b1 = worldPt(pwB, -plB, zGroundPx);
    const b2 = worldPt(pwB, plB, zGroundPx);
    const b3 = worldPt(-pwB, plB, zGroundPx);
    const t0 = worldPt(-pwT, -plT, zTop);
    const t1 = worldPt(pwT, -plT, zTop);
    const t2 = worldPt(pwT, plT, zTop);
    const t3 = worldPt(-pwT, plT, zTop);

    quads.push(
      { pts: [t0, t1, t2, t3], rgb: cBase, face: 'top' },
      { pts: [b3, b2, t2, t3], rgb: cBase, face: 'front' },
      { pts: [b0, b1, t1, t0], rgb: cBase, face: 'back' },
      { pts: [b1, b2, t2, t1], rgb: cBase, face: 'right' },
      { pts: [b0, b3, t3, t0], rgb: cBase, face: 'left' }
    );

    const insZ1 = zTop + 0.18 * hScale;
    const insU = pwT * 0.56;
    const insV = plT * 0.52;
    for (const [iu, iv] of [[-insU, -insV], [insU, -insV], [-insU, insV], [insU, insV]]) {
      segs.push({ p0: worldPt(iu, iv, zTop), p1: worldPt(iu, iv, insZ1), rgb: cIns, width: 0.42 * wScale });
    }
    zRootPx = insZ1;
  } else {
    // baseType === 'none': 台座なし（指定された接地面高さ zGroundPx へ直接接地）
    zRootPx = zGroundPx;
  }

  // 上げ時は架線高さ(pak64:3.85 / pak128:5.94)、下げ時は根元直上へ自然に折り畳む
  const zWirePx = (is128 ? 3.96 : 3.85) * hScale;
  const zhUp = Math.max(zRootPx + 0.55 * hScale, zWirePx);
  const zhDown = Math.min(zhUp, zRootPx + 0.58 * hScale);
  const zh = raised ? zhUp : zhDown;
  const zMid = zRootPx + (zh - zRootPx) * 0.52;

  const addShoe = (lv, z) => {
    // 集電シューには陰影をかけない (noShade: true)
    segs.push({ p0: ptPx(-du * 0.92, lv, z), p1: ptPx(du * 0.92, lv, z), rgb: cShoe, width: wShoe, noShade: true });
  };

  if (kind === 'diamond') {
    const halfV = baseHalfV;
    for (const su of [-0.55 * du, 0.55 * du]) {
      segs.push({ p0: ptPx(su * 0.6, 0.0, zRootPx), p1: ptPx(su, -halfV, zMid), rgb: cFrm, width: wFrm });
      segs.push({ p0: ptPx(su * 0.6, 0.0, zRootPx), p1: ptPx(su, halfV, zMid), rgb: cFrm, width: wFrm });
      segs.push({ p0: ptPx(su, -halfV, zMid), p1: ptPx(su * 0.72, 0.0, zh), rgb: cFrmHi, width: wFrm });
      segs.push({ p0: ptPx(su, halfV, zMid), p1: ptPx(su * 0.72, 0.0, zh), rgb: cFrmHi, width: wFrm });
    }
    addShoe(0.0, zh);
  } else if (kind === 'cross') {
    const halfV = baseHalfV;
    for (const su of [-0.52 * du, 0.52 * du]) {
      segs.push({ p0: ptPx(su, -halfV * 0.5, zRootPx), p1: ptPx(su * 0.9, halfV, zMid), rgb: cFrm, width: wFrm });
      segs.push({ p0: ptPx(su, halfV * 0.5, zRootPx), p1: ptPx(su * 0.9, -halfV, zMid), rgb: cFrm, width: wFrm });
      segs.push({ p0: ptPx(su * 0.9, -halfV, zMid), p1: ptPx(su * 0.68, 0.0, zh), rgb: cFrmHi, width: wFrm });
      segs.push({ p0: ptPx(su * 0.9, halfV, zMid), p1: ptPx(su * 0.68, 0.0, zh), rgb: cFrmHi, width: wFrm });
    }
    addShoe(0.0, zh);
  } else if (kind === 'z_type') {
    const halfV = baseHalfV;
    for (const su of [-0.46 * du, 0.46 * du]) {
      segs.push({ p0: ptPx(su, -halfV, zRootPx), p1: ptPx(su, halfV, zMid), rgb: cFrm, width: wFrm });
      segs.push({ p0: ptPx(su, halfV, zMid), p1: ptPx(su, -halfV * 0.3, zh), rgb: cFrmHi, width: wFrm });
    }
    addShoe(-halfV * 0.3, zh);
  } else if (kind === 'bow') {
    const halfV = baseHalfV;
    const vHinge = -halfV;
    const vTop = halfV * (raised ? 0.4 : 0.9);
    for (const su of [-0.6 * du, 0.6 * du]) {
      segs.push({ p0: ptPx(su * 0.6, vHinge, zRootPx), p1: ptPx(su * 0.8, vTop, Math.max(zRootPx, zh - 0.1 * hScale)), rgb: cFrm, width: wFrm });
    }
    addShoe(vTop, zh);
  } else if (kind === 'single_arm_jp') {
    // 日本式シングルアーム (PS33/PT7113系): 中央1本の太い下枠＋肘からY字に分岐する2本上枠
    const halfV = baseHalfV;
    const vBase = -halfV * 0.92;
    const vElbow = halfV * 0.98;
    const vTop = raised ? -halfV * 0.18 : halfV * 0.18;
    const zJpMid = zRootPx + (zh - zRootPx) * (raised ? 0.56 : 0.46);
    if (baseType === 'standard') {
      // 標準台座時は根元の左右碍子を控えめに配置
      for (const iu of [-0.44 * du, 0.44 * du]) {
        segs.push({ p0: ptPx(iu, vBase * 0.5, zGroundPx), p1: ptPx(iu, vBase * 0.5, zRootPx), rgb: cIns, width: 0.40 * wScale });
      }
    }
    // 中央下枠（1本やや太枠）＋左右の舟支えへY字分岐する上枠（2本細枠）
    segs.push({ p0: ptPx(0.0, vBase, zRootPx), p1: ptPx(0.0, vElbow, zJpMid), rgb: cFrm, width: wFrm * 1.18 });
    segs.push({ p0: ptPx(0.0, vElbow, zJpMid), p1: ptPx(-0.56 * du, vTop, zh), rgb: cFrmHi, width: wFrm * 0.90 });
    segs.push({ p0: ptPx(0.0, vElbow, zJpMid), p1: ptPx(0.56 * du, vTop, zh), rgb: cFrmHi, width: wFrm * 0.90 });
    addShoe(vTop, zh);
  } else {
    // single_arm: 並列2本枠のくの字シングルアーム
    const halfV = baseHalfV;
    const vBase = -halfV;
    const vElbow = halfV;
    const vTop = raised ? -halfV * 0.2 : halfV * 0.75;
    for (const su of [-0.38 * du, 0.38 * du]) {
      segs.push({ p0: ptPx(su * 0.7, vBase, zRootPx), p1: ptPx(su * 0.45, vElbow, zMid), rgb: cFrm, width: wFrm });
      segs.push({ p0: ptPx(su * 0.45, vElbow, zMid), p1: ptPx(su * 0.85, vTop, zh), rgb: cFrmHi, width: wFrm });
    }
    addShoe(vTop, zh);
  }

  return { segs, pts, quads };
}

export { ROOF_EQUIPMENT_STAMPS } from './roof-equipment-stamps.js';
