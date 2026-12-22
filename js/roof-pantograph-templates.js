// パンタグラフテンプレート(6種×昇降2姿×台座3種・接地面高さ指定)の定義およびエントリポイント
import { hexToRgb } from './color-utils.js';
import {
  buildStandardBaseFrame,
  buildShinkansenCoverBase,
  buildDiamondPanto,
  buildCrossPanto,
  buildZTypePanto,
  buildBowPanto,
  buildSingleArmPanto,
  buildSingleArmJpPanto
} from './roof-pantograph-models.js';

export const PANTOGRAPH_TYPES = [
  { id: 'diamond',       label: '菱形 (PS16系)',               desc: '4点支持台枠＋前後下枠・中関節横管の伝統的ひし形' },
  { id: 'cross',         label: '下枠交差 (PS22系)',           desc: '省スペース台枠＋X字交差下枠・センター軸の下枠交差形' },
  { id: 'z_type',        label: 'Z型 (ジグザグ)',              desc: '路面電車・機関車等の平行リンク付きZ字型' },
  { id: 'bow',           label: 'ビューゲル (弓形)',            desc: '3分割アーチ枠＋補強横棒の弓形集電装置' },
  { id: 'single_arm',    label: 'シングルアーム (く字)',         desc: '並列2本枠＋釣合棒＋ホーン付の標準シングルアーム' },
  { id: 'single_arm_jp', label: 'シングルアーム日本式 (PS33系)', desc: '3点支持碍子＋中央1本の下枠・釣合棒＋1本上枠＋舟支えの日本式' }
];

export const PANTOGRAPH_BASE_TYPES = [
  { id: 'standard',   label: '在来線タイプ (台枠・碍子・ばね)' },
  { id: 'shinkansen', label: '新幹線タイプ (流線型カバー・低騒音碍子)' },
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
    colors: { frame: '#8E98A4', frameHi: '#B8C2CC', shoe: '#D4B46A', base: '#D0D6DC', insulator: '#FFFFFF' }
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

// パンタグラフのデフォルト台座種別（pak64: 台座なし / pak128: 在来線タイプ）
export function getDefaultPantoBaseType(pakSize = 'pak64') {
  return pakSize === 'pak128' ? 'standard' : 'none';
}

// パンタグラフの実効接地面高さ(px)を算出する（未指定時は台座種別に応じた既定値）
export function resolvePantoGroundZ(panto, pakSize = 'pak64', maxHeightPx = null) {
  const is128 = pakSize === 'pak128';
  const maxAllowed = is128 ? 6.0 : 4.0;
  const maxH = Math.max(0.1, Math.min(maxAllowed, Number(maxHeightPx) || maxAllowed));
  const hScale = maxH / 4.0;
  const baseType = panto?.baseType || getDefaultPantoBaseType(pakSize);
  const raw = panto?.groundZ;
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return Math.max(-2.0, Math.min(maxAllowed, Math.round(n * 10) / 10));
  }
  return baseType === 'none' ? Math.round(0.95 * hScale * 10) / 10 : 0.0;
}

// パンタグラフ1基分の 3D 線分・点・面(新幹線カバー台座)ジオメトリを生成する
export function buildPantographGeometry(panto, length = 8, pakSize = 'pak64') {
  const is128 = pakSize === 'pak128';
  const maxAllowed = is128 ? 6.0 : 4.0;
  const kind = panto?.type || 'diamond';
  const baseType = panto?.baseType || getDefaultPantoBaseType(pakSize);
  const raised = panto?.raised !== false;
  const u0 = Number(panto?.uNorm) || 0;
  const v0 = Number(panto?.vNorm) || 0;
  const f = Number(panto?.facing) === -1 ? -1 : 1;
  const scale = Math.max(0.6, Math.min(1.6, Number(panto?.scale) || 1.0));
  const maxH = Math.max(0.1, Math.min(maxAllowed, Number(panto?.maxHeightPx) || maxAllowed));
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
  const baseHalfV = (kind === 'diamond' ? 0.115 : (kind === 'cross' ? 0.095 : 0.082)) * scale * lenNorm;
  // pak128 の SE/NW スロット幅(11px)内に集電舟・ホーンが綺麗に収まるよう横幅係数を調整
  const duBase = kind === 'diamond' ? 0.56 : 0.52;
  const du = (is128 ? duBase * 0.78 : duBase) * scale;

  const segs = [];
  const pts = [];
  const quads = [];
  const ptPx = (lu, lv, zPx) => [u0 + lu, v0 + lv * f, zPx];
  const worldPt = (lu, lv, zPx) => [u0 + lu, v0 + lv, zPx];

  const wBase = 0.48 * wScale;
  const wIns = 0.46 * wScale;
  const wFrm = 0.50 * wScale;
  const wRod = 0.42 * wScale;
  const wShoe = 0.54 * wScale;
  const isTriangular = kind === 'single_arm_jp';

  const hasExplicitGround = panto?.groundZ !== undefined && panto?.groundZ !== null && panto?.groundZ !== '';
  const zGroundPx = hasExplicitGround
    ? Math.max(-2.0, Math.min(maxAllowed, Number(panto.groundZ) || 0))
    : (baseType === 'none' ? 0.95 * hScale : 0.0);

  let zRootPx = zGroundPx;
  if (baseType === 'standard') {
    zRootPx = zGroundPx + (is128 ? 0.95 : 0.65) * hScale;
    buildStandardBaseFrame(segs, ptPx, {
      isTriangular, du, baseHalfV, zGroundPx, zRootPx, cBase, cIns, wBase, wIns, hScale
    });
  } else if (baseType === 'shinkansen') {
    zRootPx = buildShinkansenCoverBase(segs, quads, worldPt, {
      isTriangular, du, baseHalfV, zGroundPx, scale, hScale, is128, cBase, cIns, wIns, wBase, facing: f
    });
  }

  // 上げ時は架線高さ(pak64:3.85 / pak128:5.94)、下げ時は実車畳み高さ相当へ自然に折り畳む
  const zWirePx = (is128 ? 3.96 : 3.85) * hScale;
  const zhUp = Math.max(zRootPx + 0.55 * hScale, zWirePx);
  const zhDown = Math.min(zhUp, zRootPx + (kind === 'cross' ? 0.48 : 0.58) * hScale);
  const zh = raised ? zhUp : zhDown;
  const zMid = zRootPx + (zh - zRootPx) * 0.52;

  const ctx = { du, baseHalfV, zRootPx, zMid, zh, cFrm, cFrmHi, cShoe, wFrm, wRod, wShoe, hScale, raised };
  if (kind === 'diamond') buildDiamondPanto(segs, ptPx, ctx);
  else if (kind === 'cross') buildCrossPanto(segs, ptPx, ctx);
  else if (kind === 'z_type') buildZTypePanto(segs, ptPx, ctx);
  else if (kind === 'bow') buildBowPanto(segs, ptPx, ctx);
  else if (kind === 'single_arm_jp') buildSingleArmJpPanto(segs, ptPx, ctx);
  else buildSingleArmPanto(segs, ptPx, ctx);

  return { segs, pts, quads };
}

export { ROOF_EQUIPMENT_STAMPS } from './roof-equipment-stamps.js';
