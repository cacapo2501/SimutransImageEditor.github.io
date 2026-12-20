// 3D屋上機器ツール用 pak128 投影座標・レイアウト寸法・UI同期・下敷きテンプレートヘルパー
import {
  PAK128_STD_WIDTH,
  PAK128_TILE_SIZE,
  PAK128_ROOF_EQUIP_MAX_PX,
  getPak128CompressedUnitSize,
  getPak128DirectionRectsMap
} from './pak128-vehicle-layout.js';

// pak128 車両の屋根上3Dローカル座標 (u∈[-0.5,0.5], v∈[-0.5,0.5], z∈[0,6]) をスクリーン座標へ投影する
// 添付 len80 (275×42 / bodyY=7 / 屋根高12px / 集電板18px) の実測画素境界に準拠
export function projectPak128RoofPoint(dirName, u, v, z, length, rect, baseOffset = -0.4) {
  const { x: rx, y: ry, w: rw, h: rh } = rect;
  const len = Math.max(1, Number(length) || 8);

  if (dirName === 'S' || dirName === 'N') {
    const L_dx = Math.max(2.0, 4.0 * len - 2.0);
    const L_dy = Math.max(1.0, 2.0 * len - 1.0);
    const W_dx = 8.0;
    const W_dy = 4.0;
    const cx = rx + rw * 0.5;
    // 実測屋根4隅の中心(dy=9.5)を丸屋根上端基準へ寄せ、pak64互換の微調整オフセット(-0.4)を適用
    const cy = ry + 1.5 + len * 1.0 + baseOffset;
    const sign = dirName === 'S' ? 1.0 : -1.0;
    return {
      x: cx + sign * (-v * L_dx - u * W_dx),
      y: cy + sign * (v * L_dy - u * W_dy) - z,
      depth: sign * (v * 10.0 - u * 5.0) + z * 0.25
    };
  }

  if (dirName === 'E' || dirName === 'W') {
    const L_dx = Math.max(2.0, 4.0 * len - 2.0);
    const L_dy = Math.max(1.0, 2.0 * len - 1.0);
    const W_dx = 8.0;
    const W_dy = 4.0;
    const cx = rx + rw * 0.5;
    const cy = ry + 1.5 + len * 1.0 + baseOffset;
    const sign = dirName === 'E' ? 1.0 : -1.0;
    return {
      x: cx + sign * (v * L_dx - u * W_dx),
      y: cy + sign * (v * L_dy + u * W_dy) - z,
      depth: sign * (v * 10.0 + u * 5.0) + z * 0.25
    };
  }

  if (dirName === 'SE' || dirName === 'NW') {
    // 縦向き(SE/NW): 実測全幅11px、屋根範囲 dy=1..rh-11 (len=8でdy=1..23)
    const cx = rx + rw * 0.5;
    const roofBackY = ry + 1.5;
    const roofFrontY = ry + Math.max(6.5, rh - 10.8);
    const roofLenV = Math.max(4.0, roofFrontY - roofBackY);
    const cy = (roofBackY + roofFrontY) * 0.5 + baseOffset;
    const sign = dirName === 'SE' ? 1.0 : -1.0;
    return {
      x: cx + sign * (-u * Math.max(6.0, rw - 0.6)),
      y: cy + sign * (v * roofLenV) - z,
      depth: sign * (v * 10.0 - u * 2.0) + z * 0.25
    };
  }

  // 横向き(SW/NE): 実測左右1px余白を除く全幅(rw-2)、丸屋根 dy=0..6.5 (中央稜線 dy=3.5)
  const cx = rx + rw * 0.5;
  const cy = ry + 3.8 + baseOffset;
  const roofLenH = Math.max(4.0, rw - 2.0);
  const roofWidthV = 6.2;
  const sign = dirName === 'SW' ? 1.0 : -1.0;
  return {
    x: cx + sign * (-v * roofLenH),
    y: cy + sign * (-u * roofWidthV) - z,
    depth: sign * (-u * 10.0 - v * 0.5) + z * 0.25
  };
}

// 規格・レイアウトに応じた1両寸法と行ステップY(px)を返す
export function getRoofLayoutMetrics(length, layoutMode = 'standard', pakSize = 'pak64', getPak64UnitSize = null) {
  if (pakSize === 'pak128') {
    if (layoutMode === 'compressed') {
      const sz = getPak128CompressedUnitSize(length);
      return { outW: sz.w, outH: sz.h, stepY: sz.h + 1, stdW: PAK128_STD_WIDTH, stdH: PAK128_TILE_SIZE, topPad: sz.topPad };
    }
    return { outW: PAK128_STD_WIDTH, outH: PAK128_TILE_SIZE, stepY: PAK128_TILE_SIZE, stdW: PAK128_STD_WIDTH, stdH: PAK128_TILE_SIZE, topPad: 0 };
  }
  if (layoutMode === 'compressed') {
    const sz = getPak64UnitSize ? getPak64UnitSize(length) : { w: 153, h: 22 };
    return { outW: sz.w, outH: sz.h, stepY: sz.h + 1, stdW: 512, stdH: 64, topPad: 0 };
  }
  return { outW: 512, outH: 64, stepY: 64, stdW: 512, stdH: 64, topPad: 0 };
}

// 車体長とpak規格から下敷きテンプレートPNGのURLを解決する
export function getRoofUnderlayUrl(length, pakSize = 'pak64') {
  const n = Math.max(3, Math.min(12, parseInt(length, 10) || 8));
  const tag = n === 10 ? 'A' : (n === 11 ? 'B' : (n === 12 ? 'C' : String(n)));
  if (pakSize === 'pak128') {
    return `./templates/body128/pak128_zairai_len${tag}0_0nowin_c${tag}def.png`;
  }
  const pak64Map = {
    '3': './templates/body/zairai_len30_0nowin_c3def.png',
    '4': './templates/body/loco_len40_0nowin_c4def.png',
    '5': './templates/body/zairai_len50_0nowin_c5def.png',
    '6': './templates/body/zairai_len60_0nowin_c6def.png',
    '7': './templates/body/zairai_len70_0nowin_c7def.png',
    '8': './templates/body/zairai_len80_0nowin_c8def.png',
    '9': './templates/body/zairai_len90_0nowin_c9def.png',
    '10': './templates/body/bullet_lenA0_0nowin_cAdef.png',
    '11': './templates/body/zairai_lenB0_0nowin_cBdef.png',
    '12': './templates/body/zairai_lenC0_0nowin_cCdef.png'
  };
  return pak64Map[String(n)] || pak64Map['8'];
}

// 現在のpak規格に応じた屋上機器最大高さ(px)を返す (pak64: 4.0px / pak128: 6.0px)
export function getMaxRoofEquipHeight(pakSize = 'pak64') {
  return pakSize === 'pak128' ? PAK128_ROOF_EQUIP_MAX_PX : 4.0;
}

// 3D屋上機器モーダルのUI上限・ラベルを pak64 / pak128 に合わせて同期する
export function syncRoofModalPakUI(pakSize = 'pak64', resetMaxHeight = false) {
  const is128 = pakSize === 'pak128';
  const maxH = getMaxRoofEquipHeight(pakSize);
  const selPak = document.getElementById('sel-re-pak');
  if (selPak && selPak.value !== pakSize) selPak.value = pakSize;

  const titleEl = document.getElementById('re-modal-title');
  if (titleEl) {
    titleEl.textContent = is128
      ? '🔌 3D鉄道車両 屋上機器作成ツール [pak128] (屋根12px→集電板18px / 最大高6px)'
      : '🔌 3D鉄道車両 屋上機器作成ツール [pak64] (幅12 × 奥行4×length / 最大高4px)';
  }

  const maxInp = document.getElementById('inp-re-max-h');
  if (maxInp) {
    maxInp.max = maxH.toFixed(1);
    const cur = parseFloat(maxInp.value);
    if (resetMaxHeight || !Number.isFinite(cur) || cur > maxH || (is128 && cur === 4.0) || (!is128 && cur === 6.0)) {
      maxInp.value = maxH.toFixed(1);
    }
  }

  const rngH = document.getElementById('rng-re-height');
  const inpH = document.getElementById('inp-re-height');
  if (rngH) rngH.max = maxH.toFixed(1);
  if (inpH) inpH.max = maxH.toFixed(1);

  const pantoUpLbl = document.getElementById('lbl-re-panto-up');
  if (pantoUpLbl) pantoUpLbl.textContent = `上げ (${maxH.toFixed(0)}px)`;

  const stdOpt = document.querySelector?.('#sel-re-layout option[value="standard"]');
  if (stdOpt) stdOpt.textContent = is128 ? '標準配置 (1024×128)' : '標準配置 (512×64)';

  const presetWrap = document.getElementById('re-hpreset-wrap');
  if (presetWrap) {
    const presets = is128 ? ['0.5', '1.0', '2.0', '3.0', '4.5', '6.0'] : ['0.5', '1.0', '1.5', '2.0', '3.0', '4.0'];
    presetWrap.querySelectorAll('.btn-re-hpreset').forEach((btn, i) => {
      if (presets[i]) {
        btn.dataset.hpx = presets[i];
        btn.textContent = `${presets[i]}px`;
      }
    });
  }
}

export { getPak128DirectionRectsMap };
