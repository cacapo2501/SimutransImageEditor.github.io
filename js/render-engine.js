import { hexToInt, hexToRgb } from './color-utils.js';
import { applyProtectedBlur } from './transform.js';
import { applyRandomWindowDarken } from './window-darken.js';

function compositeOverlayBuffer(outRgb, outAlpha, structureAppliedMask, sData, total, isBgMask, isBaseSpecialColor) {
  if (!sData) return;
  for (let i = 0; i < total; i++) {
    if (isBaseSpecialColor && isBaseSpecialColor[i]) continue;
    const sa = sData[i * 4 + 3];
    if (sa <= 0.001) continue;
    if (isBgMask[i] && structureAppliedMask[i] === 0) {
      outRgb[i * 3] = sData[i * 4];
      outRgb[i * 3 + 1] = sData[i * 4 + 1];
      outRgb[i * 3 + 2] = sData[i * 4 + 2];
      outAlpha[i] = sa;
    } else {
      outRgb[i * 3] = outRgb[i * 3] * (1.0 - sa) + sData[i * 4] * sa;
      outRgb[i * 3 + 1] = outRgb[i * 3 + 1] * (1.0 - sa) + sData[i * 4 + 1] * sa;
      outRgb[i * 3 + 2] = outRgb[i * 3 + 2] * (1.0 - sa) + sData[i * 4 + 2] * sa;
      outAlpha[i] = Math.min(1.0, outAlpha[i] + sa * (1.0 - outAlpha[i]));
    }
    structureAppliedMask[i] = 1;
  }
}

export class RenderEngine {
  static compute(app, { forceIncludeRoof = false, skipBlur = false, skipRoofLayers = false } = {}) {
    if (!app.baseRgb) return null;
    const total = app.baseW * app.baseH;
    const activeMaskId = app.maskMgr?.getActive()?.id ?? null;
    const roofOv = (!skipRoofLayers && app.roofHandLayer && (forceIncludeRoof ? app.roofHandLayer.hasDrawnPixels('any') : app.roofHandLayer.isActive()))
      ? app.roofHandLayer.buildRenderInputOverride({ forceIncludeRoof })
      : null;
    const baseRgb = roofOv ? roofOv.baseRgb : app.baseRgb;
    const baseAlpha = roofOv ? roofOv.baseAlpha : app.baseAlpha;
    const isBgMask = roofOv ? roofOv.isBgMask : app.isBgMask;
    const editableMask = roofOv ? roofOv.editableMask : app.editableMask;
    const isBaseSpecialColor = roofOv ? roofOv.isBaseSpecialColor : app.isBaseSpecialColor;
    const rawMaskRgb = roofOv ? roofOv.maskRgb : app.maskRgb;
    const maskRgb = (rawMaskRgb && rawMaskRgb.length >= total * 3) ? rawMaskRgb : null;
    let multAccum = new Float32Array(total).fill(1.0);

    // 1. 乗算テクスチャ積算（現在のマスク画像で有効なレイヤーのみ）
    app.layers.forEach(layer => {
      if (layer.visible && layer.layerType === 'multiply' && layer.isActiveForMask(activeMaskId)) {
        const mMap = layer.getMultiplierMap(app.baseW, app.baseH, maskRgb);
        for (let i = 0; i < total; i++) multAccum[i] *= mMap[i];
      }
    });

    const toneOverrideMap = new Map();
    if (app.maskToneOverrides && app.maskToneOverrides.size > 0) {
      app.maskToneOverrides.forEach((cfg, hex) => {
        if (cfg && cfg.enabled) {
          const [dr, dg, db] = hexToRgb(cfg.dark_color_hex);
          const [br, bg, bb] = hexToRgb(cfg.dodge_color_hex);
          toneOverrideMap.set(hexToInt(hex), {
            ...cfg,
            alpha_pct: cfg.alpha_pct !== undefined ? cfg.alpha_pct : 100.0,
            dr: dr / 255, dg: dg / 255, db: db / 255,
            br: br / 255, bg: bg / 255, bb: bb / 255
          });
        }
      });
    }

    const tintMap = new Map();
    if (app.enableMaskTint && app.maskTintColors && app.maskTintColors.size > 0) {
      app.maskTintColors.forEach((tintHex, maskHex) => {
        const targetHex = tintHex || maskHex;
        if (targetHex) {
          const [tr, tg, tb] = hexToRgb(targetHex);
          tintMap.set(hexToInt(maskHex), [tr / 255, tg / 255, tb / 255]);
        }
      });
    }

    const [gDr, gDg, gDb] = hexToRgb(app.globalTone.dark_color_hex);
    const [gBr, gBg, gBb] = hexToRgb(app.globalTone.dodge_color_hex);
    const globalCfg = {
      ...app.globalTone,
      alpha_pct: app.globalTone.alpha_pct !== undefined ? app.globalTone.alpha_pct : 100.0,
      dr: gDr / 255, dg: gDg / 255, db: gDb / 255,
      br: gBr / 255, bg: gBg / 255, bb: gBb / 255
    };

    const outRgb = new Float32Array(total * 3);
    const outAlpha = new Float32Array(total);

    // 2. ベース画像合成
    for (let i = 0; i < total; i++) {
      outAlpha[i] = baseAlpha[i] / 255.0;

      if ((isBaseSpecialColor && isBaseSpecialColor[i]) || (isBgMask && isBgMask[i])) {
        outRgb[i * 3] = baseRgb[i * 3] / 255.0;
        outRgb[i * 3 + 1] = baseRgb[i * 3 + 1] / 255.0;
        outRgb[i * 3 + 2] = baseRgb[i * 3 + 2] / 255.0;
        continue;
      }

      if (editableMask[i]) {
        const bg = baseRgb[i * 3] / 255.0;
        const mVal = multAccum[i];
        let cfg = globalCfg;
        let mInt = -1;

        if (maskRgb) {
          mInt = (maskRgb[i * 3] << 16) | (maskRgb[i * 3 + 1] << 8) | maskRgb[i * 3 + 2];
          const oCfg = toneOverrideMap.get(mInt);
          if (oCfg) cfg = oCfg;
        }

        const lMin = cfg.min_dark_pct / 100.0;
        let lMax = cfg.max_bright_pct / 100.0;
        if (lMax <= lMin) lMax = lMin + 0.001;

        const u = Math.min(1.0, Math.max(0.0, (bg - lMin) / (lMax - lMin)));
        let tr = ((1.0 - u) * cfg.dr + u) * mVal;
        let tg = ((1.0 - u) * cfg.dg + u) * mVal;
        let tb = ((1.0 - u) * cfg.db + u) * mVal;

        if (app.enableMaskTint && mInt !== -1) {
          const tCol = tintMap.get(mInt);
          if (tCol) {
            tr *= tCol[0];
            tg *= tCol[1];
            tb *= tCol[2];
          }
        }

        outRgb[i * 3] = tr;
        outRgb[i * 3 + 1] = tg;
        outRgb[i * 3 + 2] = tb;
      } else {
        outRgb[i * 3] = baseRgb[i * 3] / 255.0;
        outRgb[i * 3 + 1] = baseRgb[i * 3 + 1] / 255.0;
        outRgb[i * 3 + 2] = baseRgb[i * 3 + 2] / 255.0;
      }
    }

    // 3. ハイライトブレンド
    for (let i = 0; i < total; i++) {
      if (!editableMask[i]) continue;
      if ((isBaseSpecialColor && isBaseSpecialColor[i]) || (isBgMask && isBgMask[i])) continue;

      const bg = baseRgb[i * 3] / 255.0;
      let cfg = globalCfg;
      if (maskRgb) {
        const mInt = (maskRgb[i * 3] << 16) | (maskRgb[i * 3 + 1] << 8) | maskRgb[i * 3 + 2];
        const oCfg = toneOverrideMap.get(mInt);
        if (oCfg) cfg = oCfg;
      }

      if (cfg.enable_dodge) {
        const lMax = cfg.max_bright_pct / 100.0;
        if (lMax < 1.0 && bg > lMax) {
          const t = (bg - lMax) / (1.0 - lMax + 1e-6);
          const s = Math.min(1.0, Math.max(0.0, t * (cfg.dodge_max_strength / 100.0)));
          outRgb[i * 3] = (1.0 - s) * outRgb[i * 3] + s * cfg.br;
          outRgb[i * 3 + 1] = (1.0 - s) * outRgb[i * 3 + 1] + s * cfg.bg;
          outRgb[i * 3 + 2] = (1.0 - s) * outRgb[i * 3 + 2] + s * cfg.bb;
        }
      }
    }

    // 4. ストラクチャー上乗せ・3D屋上機器合成（ベース＋マスク後に合成し、ぼかしの前段に配置）
    const structureAppliedMask = new Uint8Array(total);
    app.layers.forEach(layer => {
      if (skipRoofLayers && String(layer.name || '').startsWith('roof_equip_')) return;
      if (layer.visible && layer.layerType === 'structure' && layer.isActiveForMask(activeMaskId)) {
        const sData = layer.getWarpedStructure(app.baseW, app.baseH, maskRgb);
        compositeOverlayBuffer(outRgb, outAlpha, structureAppliedMask, sData, total, isBgMask, isBaseSpecialColor);
      }
    });
    if (roofOv?.postMaskOverlayRgba) {
      compositeOverlayBuffer(outRgb, outAlpha, structureAppliedMask, roofOv.postMaskOverlayRgba, total, isBgMask, isBaseSpecialColor);
    }

    // 5. SpecialColor保護ぼかし
    if (!skipBlur && app.enableBlur && app.blurRadius > 0.001) {
      const invalid = new Uint8Array(total);
      const specialInts = new Set();
      if (app.specialColors) app.specialColors.forEach(hex => specialInts.add(hexToInt(hex)));

      for (let i = 0; i < total; i++) {
        if (isBaseSpecialColor && isBaseSpecialColor[i]) {
          invalid[i] = 1;
        } else if (isBgMask[i] && structureAppliedMask[i] === 0) {
          invalid[i] = 1;
        } else if (specialInts.size > 0) {
          const r = Math.round(outRgb[i * 3] * 255);
          const g = Math.round(outRgb[i * 3 + 1] * 255);
          const b = Math.round(outRgb[i * 3 + 2] * 255);
          if (specialInts.has((r << 16) | (g << 8) | b)) invalid[i] = 1;
        }
      }
      const blurred = applyProtectedBlur(outRgb, app.baseW, app.baseH, app.blurRadius, invalid);
      for (let i = 0; i < outRgb.length; i++) outRgb[i] = blurred[i];
    }

    // 6. ピクセルアルファ設定
    for (let i = 0; i < total; i++) {
      if (isBaseSpecialColor && isBaseSpecialColor[i]) continue;
      if (isBgMask && isBgMask[i] && structureAppliedMask[i] === 0) continue;

      let cfg = globalCfg;
      if (maskRgb) {
        const mInt = (maskRgb[i * 3] << 16) | (maskRgb[i * 3 + 1] << 8) | maskRgb[i * 3 + 2];
        const oCfg = toneOverrideMap.get(mInt);
        if (oCfg) cfg = oCfg;
      }

      const alphaFactor = Math.min(1.0, Math.max(0.0, cfg.alpha_pct / 100.0));
      outAlpha[i] *= alphaFactor;
    }

    const res = new Uint8ClampedArray(total * 4);
    const hasAlpha = Boolean(app.baseHasAlpha || roofOv?.forceAlpha32);
    const allAlphaFull = globalCfg.alpha_pct >= 100 && toneOverrideMap.size === 0;
    for (let i = 0; i < total; i++) {
      res[i * 4] = Math.round(outRgb[i * 3] * 255);
      res[i * 4 + 1] = Math.round(outRgb[i * 3 + 1] * 255);
      res[i * 4 + 2] = Math.round(outRgb[i * 3 + 2] * 255);
      // 32bitベース画像の場合はベース画像のアルファを引き継ぎ、24bit画像（かつ出力アルファ100%）の場合は0xFF(255)固定とする
      if (hasAlpha) {
        res[i * 4 + 3] = structureAppliedMask[i]
          ? Math.round(outAlpha[i] * 255)
          : (allAlphaFull ? baseAlpha[i] : Math.round(outAlpha[i] * 255));
      } else {
        res[i * 4 + 3] = allAlphaFull ? 255 : Math.round(outAlpha[i] * 255);
      }
    }

    // 7. 窓色ランダム暗転（SpecialColor一部解除）
    const winStats = applyRandomWindowDarken(res, app.baseW, app.baseH, app.windowDarken, app.specialColors);
    const winLbl = document.getElementById('lbl-window-darken-info');
    if (winLbl) {
      winLbl.textContent = (app.windowDarken && app.windowDarken.enabled)
        ? `対象窓グループ: ${winStats.darkenedGroups} / ${winStats.totalGroups} 箇所を暗転中`
        : '対象窓グループ: OFF';
    }

    return res;
  }

  static drawOverlay(ctx, layer, zoomLevel, panX, panY) {
    if (!layer) return;
    const pts = layer.corners.map(([x, y]) => [x * zoomLevel + panX, y * zoomLevel + panY]);

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = layer.layerType === 'structure' ? '#FF9900' : (layer.transformMode === 'affine' ? '#00FF66' : '#00E5FF');
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);

    const cols = ['#FF3366', '#FFCC00', '#00E5FF', '#00FF66'];
    pts.forEach(([hx, hy], i) => {
      ctx.fillStyle = cols[i];
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(hx, hy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  }

  static drawCheckerboard(ctx, x, y, w, h) {
    const step = 8;
    ctx.fillStyle = '#2A2A2A';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#383838';
    for (let py = y; py < y + h; py += step) {
      const rowEven = Math.floor((py - y) / step) % 2 === 0;
      for (let px = x + (rowEven ? 0 : step); px < x + w; px += step * 2) {
        ctx.fillRect(px, py, Math.min(step, x + w - px), Math.min(step, y + h - py));
      }
    }
  }
}