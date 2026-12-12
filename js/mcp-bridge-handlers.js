// ブラウザ側 MCP ブリッジのツール実行ハンドラ集（リアルタイムでエディタ状態を操作・取得）
import { resolveSpecialColorConflicts, parseHexColor, normalizeColorHex } from './color-utils.js';
import {
  detectVehicleSheetLayout,
  classifyVehicleRegion,
  computeMirrorTargets,
  computeMirroredPixelColor,
  resolveSourceRegionColor
} from './paint-vehicle-mirror-math.js';
import {
  normalizeVehicleSeriesState,
  reindexEnabledForms,
  getExpandedRowEntries,
  syncVehicleSeriesName
} from './vehicle-series-state.js';
import { matchTemplateForCandidate } from './vehicle-series-ai.js';
import { buildConsistBaseCanvas, suggestConsistBaseName } from './vehicle-template-builder.js';
import { buildDefaultBasePalette } from './palette-manager.js';
import { parseAiDatResponse } from './dat-ai-service.js';
import { collectJaTabEntries, buildJaTabText, parseDatObjectsSummary, deriveSinglePakFilename } from './ja-tab-helper.js';
import { runMakeobjCompile } from './makeobj-service.js';
import { parsePakArgSize } from './dat-icon-generator.js';
import { getVehicleRegionsForMcp, drawVehicleFeaturesViaMcp } from './mcp-bridge-vehicle-draw.js';

function canvasToBase64Png(canvas) {
  return canvas.toDataURL('image/png').split(',')[1] || '';
}

function drawSourceToCanvas(srcImg, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(srcImg, 0, 0, w, h);
  return { canvas: c, ctx };
}

function buildCombinedCanvasForMcp(app, target = 'composite') {
  if (!app?.baseImage || !app.baseW || !app.baseH) {
    throw new Error('ベース画像が読み込まれていません。');
  }
  const w = app.baseW;
  const h = app.baseH;
  if (target === 'base') {
    return drawSourceToCanvas(app.baseImage, w, h).canvas;
  }
  if (target === 'mask') {
    if (!app.maskImage) throw new Error('マスク画像が読み込まれていません。');
    return drawSourceToCanvas(app.maskImage, w, h).canvas;
  }
  const pixels = app.computeFinalImage();
  if (!pixels) throw new Error('合成画像の生成に失敗しました。');
  const copy = new Uint8ClampedArray(pixels);
  resolveSpecialColorConflicts(copy, w, h, app.specialColors, app.isBaseSpecialColor, app.isBgMask);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').putImageData(new ImageData(copy, w, h), 0, 0);
  return c;
}

export async function dispatchMcpBrowserCall(app, method, params = {}) {
  switch (method) {
    case 'get_editor_status': {
      const gen = app.datGenerator;
      const colLen = gen?.collectionMgr?.items?.length || 0;
      return {
        appVersion: document.getElementById('app-version')?.textContent || '',
        hasBaseImage: Boolean(app.baseImage),
        baseName: app.baseName,
        baseW: app.baseW,
        baseH: app.baseH,
        baseHasAlpha: app.baseHasAlpha,
        maskCount: app.maskMgr?.items?.length || (app.maskImage ? 1 : 0),
        activeMaskName: app.maskMgr?.getActive()?.name || (app.maskImage ? app.maskName : ''),
        layerCount: app.layers?.length || 0,
        isPaintEditorOpen: Boolean(app.paintEditor?.modal?.open),
        vehicleSeriesState: app.vehicleSeriesState || null,
        datObjType: gen?.currentObjType || 'building',
        datObjectCount: colLen > 0 ? colLen : 1,
        datActiveName: gen?.common?.name || ''
      };
    }

    case 'get_canvas_image': {
      const target = params.target || 'composite';
      const c = buildCombinedCanvasForMcp(app, target);
      return {
        target,
        width: c.width,
        height: c.height,
        base64Png: canvasToBase64Png(c)
      };
    }

    case 'get_vehicle_layout_info': {
      if (!app.baseImage) throw new Error('ベース画像が読み込まれていません。');
      if (params.includeRegionMap !== false) {
        return getVehicleRegionsForMcp(app, params);
      }
      const layoutInfo = detectVehicleSheetLayout(
        app.baseW, app.baseH, app.baseName, params.overrideLen || 'auto'
      );
      return {
        baseName: app.baseName,
        width: app.baseW,
        height: app.baseH,
        detected: Boolean(layoutInfo),
        layoutInfo
      };
    }

    case 'create_new_base_image': {
      const w = Math.max(1, Math.min(2048, parseInt(params.width, 10) || 64));
      const h = Math.max(1, Math.min(2048, parseInt(params.height, 10) || 96));
      app.createNewBlankBaseImage(w, h, false);
      if (params.name) app.setBaseName(params.name, { updateInput: true });
      return { ok: true, baseName: app.baseName, width: app.baseW, height: app.baseH };
    }

    case 'load_vehicle_template_series': {
      const vt = app.vehicleTemplateCtrl;
      if (!vt) throw new Error('VehicleTemplateController が初期化されていません。');
      const seriesState = normalizeVehicleSeriesState({
        seriesName: params.seriesName,
        seriesIdAscii: params.seriesIdAscii || 'RailSeries',
        liverySummary: params.liverySummary || '',
        forms: Array.isArray(params.forms) ? params.forms : []
      });
      seriesState.forms = reindexEnabledForms(seriesState.forms.map((f) => {
        const matched = matchTemplateForCandidate(f, vt.templates);
        if (matched) {
          f.templateId = matched.id;
          f.templateFile = matched.name;
        }
        return f;
      }));

      const expanded = getExpandedRowEntries(seriesState.forms);
      if (expanded.length === 0) throw new Error('有効な形式候補が0件です。');

      const slots = [];
      for (const entry of expanded) {
        const f = entry.form;
        const tpl = vt.templates.find(t => t.id === f.templateId) || matchTemplateForCandidate(f, vt.templates);
        if (!tpl) throw new Error(`テンプレートが見つかりません: ${f.formName}`);
        await vt._ensureTemplateLoaded(tpl);
        slots.push({
          template: tpl,
          rowIndex: Math.max(0, Math.min((tpl.rows || 1) - 1, f.templateRowIndex || 0)),
          isReverseRow: entry.isReverseRow,
          form: f
        });
      }

      const layoutMode = params.layoutMode === 'standard' ? 'standard' : 'compressed';
      const defaultPalette = app?.paletteManager?.getDefaultBasePalette?.()
        || buildDefaultBasePalette(app?.specialColors);
      const canvas = buildConsistBaseCanvas(slots, {
        layoutMode,
        separatorColor: '#000000',
        quantizePalette: defaultPalette,
        specialColors: app?.specialColors
      });
      if (!canvas) throw new Error('車両テンプレート画像の構築に失敗しました。');

      const outName = seriesState.seriesIdAscii
        ? `${seriesState.seriesIdAscii}_${slots.length}rows_${layoutMode === 'standard' ? 's' : 'c'}${slots[0].form.length}def.png`
        : suggestConsistBaseName(slots, layoutMode);

      app.applyBaseImage(canvas, outName, {
        resetMask: true,
        resetDat: true,
        reason: `MCP車両形式生成 (${slots.length}行)`
      });
      app.vehicleSeriesState = seriesState;
      syncVehicleSeriesName(app, seriesState.seriesName, seriesState);
      app.datGenerator?.applyVehicleSeriesContext?.(seriesState);
      app.isDirty = true;
      app.zoomFit();
      app.render();

      return {
        ok: true,
        baseName: app.baseName,
        width: app.baseW,
        height: app.baseH,
        rows: slots.length,
        seriesName: seriesState.seriesName
      };
    }

    case 'edit_base_pixels': {
      const target = params.target === 'mask' ? 'mask' : 'base';
      const srcImg = target === 'mask' ? app.maskImage : app.baseImage;
      if (!srcImg || !app.baseW || !app.baseH) {
        throw new Error(`${target === 'mask' ? 'マスク' : 'ベース'}画像が読み込まれていません。`);
      }

      const w = app.baseW;
      const h = app.baseH;
      const { canvas, ctx } = drawSourceToCanvas(srcImg, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const baseline = new Uint8ClampedArray(d);

      const mirrorMode = params.mirrorMode || 'off';
      const sameColor = params.sameColor !== undefined ? Boolean(params.sameColor) : (target === 'mask');
      const shadowMode = params.shadowMode || (target === 'mask' ? 'direct' : 'wall_diff');
      const shadowStrengthPct = params.shadowStrengthPct ?? 100;
      const windowMode = params.windowMode || 'swap';
      const layout = mirrorMode !== 'off' ? detectVehicleSheetLayout(w, h, app.baseName, 'auto') : null;

      let written = 0;
      const setPx = (px, py, rgba) => {
        if (px < 0 || px >= w || py < 0 || py >= h) return;
        const idx = (py * w + px) * 4;
        d[idx] = rgba[0]; d[idx + 1] = rgba[1]; d[idx + 2] = rgba[2]; d[idx + 3] = rgba[3];
        written++;
      };

      for (const item of (params.pixels || [])) {
        const px = parseInt(item.x, 10);
        const py = parseInt(item.y, 10);
        if (!Number.isFinite(px) || !Number.isFinite(py) || px < 0 || px >= w || py < 0 || py >= h) continue;
        const norm = normalizeColorHex(item.color);
        if (!norm) continue;
        const rgba = parseHexColor(norm);

        if (layout && mirrorMode !== 'off') {
          const mapped = computeMirrorTargets(layout, px, py, mirrorMode, { width: w, height: h });
          if (mapped) {
            const srcRegion = classifyVehicleRegion(mapped.srcDir, mapped.lx, mapped.ly, mapped.srcSlot, layout.len);
            const srcOut = resolveSourceRegionColor(rgba, mapped.srcDir, srcRegion, windowMode, sameColor);
            setPx(px, py, srcOut);

            const sIdx = (py * w + px) * 4;
            const srcBase = [baseline[sIdx], baseline[sIdx + 1], baseline[sIdx + 2], baseline[sIdx + 3]];
            for (const t of mapped.targets) {
              const tIdx = (t.y * w + t.x) * 4;
              const dstBase = [baseline[tIdx], baseline[tIdx + 1], baseline[tIdx + 2], baseline[tIdx + 3]];
              const dstRegion = classifyVehicleRegion(t.dir, t.lx, t.ly, t.dstSlot, layout.len);
              const out = computeMirroredPixelColor({
                drawRgba: rgba,
                srcBaseRgba: srcBase,
                dstBaseRgba: dstBase,
                srcDir: mapped.srcDir,
                dstDir: t.dir,
                srcRegion,
                dstRegion,
                swapWindowColors: t.swapWindowColors,
                windowMode,
                shadowMode,
                shadowStrengthPct,
                avoidSpecial: target === 'base',
                specialColors: app.specialColors,
                sameColor
              });
              setPx(t.x, t.y, out);
            }
            continue;
          }
        }
        setPx(px, py, rgba);
      }

      ctx.putImageData(imgData, 0, 0);
      if (target === 'base') {
        app.applyBaseImage(canvas, app.baseName, { resetMask: false, resetDat: false, isTransform: true });
      } else {
        app.applyMaskImage(canvas, app.maskName);
      }
      if (app.paintEditor?.modal?.open && app.paintEditor.targetType === target) {
        app.paintEditor.ctx.clearRect(0, 0, w, h);
        app.paintEditor.ctx.drawImage(canvas, 0, 0);
      }
      app.markDirty();
      app.render();

      return { ok: true, target, width: w, height: h, writtenPixels: written };
    }

    case 'set_paint_palette': {
      const target = params.target === 'base' ? 'base' : 'mask';
      const mode = params.mode === 'replace' ? 'replace' : 'append';
      const pm = app.paletteManager;
      const valid = [];
      for (const c of (params.colors || [])) {
        const hex = normalizeColorHex(c?.hex);
        if (!hex) continue;
        valid.push(hex);
        if (c?.role) pm.setColorLabel(hex, c.role);
      }
      if (mode === 'replace') pm.replacePalette(target, valid);
      else pm.appendPalette(target, valid);
      if (app.paintEditor?.modal?.open && app.paintEditor.targetType === target) {
        app.paintEditor._renderPaletteUI();
      }
      return { ok: true, target, mode, count: valid.length };
    }

    case 'set_mask_tint_and_tone': {
      if (typeof params.enableMaskTint === 'boolean') {
        app.enableMaskTint = params.enableMaskTint;
      }
      if (params.tintMap && typeof params.tintMap === 'object') {
        Object.entries(params.tintMap).forEach(([k, v]) => {
          const mk = normalizeColorHex(k)?.slice(0, 7);
          const tv = normalizeColorHex(v)?.slice(0, 7);
          if (mk && tv) app.maskTintColors.set(mk, tv);
        });
      }
      app.toneTintCtrl?.updateTintTable?.();
      app.markDirty();
      app.render();
      return { ok: true, enableMaskTint: app.enableMaskTint, tintCount: app.maskTintColors.size };
    }

    case 'get_dat_and_jatab': {
      const mk = app.datGenerator?.makeobjModalCtrl;
      const datText = mk?._buildInitialDatFromApp() || app.datGenerator?.buildCurrentText() || '';
      const known = mk?._collectKnownJaNames() || new Map();
      const jaTabText = buildJaTabText(collectJaTabEntries(datText, known));
      return {
        datFilename: document.getElementById('inp-dat-filename')?.value || `${app.datGenerator?.common?.name || 'addon'}.dat`,
        datText,
        jaTabText,
        objects: parseDatObjectsSummary(datText)
      };
    }

    case 'update_dat_state': {
      const gen = app.datGenerator;
      if (!gen) throw new Error('DatGeneratorController がありません。');
      gen._ensureInitialized();
      if (Array.isArray(params.objects) && params.objects.length > 0) {
        const parsed = parseAiDatResponse(
          JSON.stringify({ objects: params.objects }),
          gen.currentObjType,
          gen.common
        );
        gen.applyAiResult(parsed);
      } else if (typeof params.rawDatText === 'string') {
        const txt = document.getElementById('txt-dat-output');
        if (txt) txt.value = params.rawDatText;
        gen.autoSync = false;
        gen._updateSyncBadge('MCP編集中');
      }
      if (params.datFilename) {
        const inp = document.getElementById('inp-dat-filename');
        if (inp) { inp.value = params.datFilename; inp.dataset.userEdited = '1'; }
      }
      gen.makeobjModalCtrl?.syncFromDatEditor?.({ keepUserNames: true });
      const datText = document.getElementById('txt-dat-output')?.value || gen.buildCurrentText();
      const known = gen.makeobjModalCtrl?._collectKnownJaNames() || new Map();
      const jaTabText = buildJaTabText(collectJaTabEntries(datText, known));
      return { ok: true, datText, jaTabText };
    }

    case 'compile_pak': {
      const gen = app.datGenerator;
      if (!gen) throw new Error('DatGeneratorController がありません。');
      gen._ensureInitialized();
      const mk = gen.makeobjModalCtrl;
      const datText = mk?._buildInitialDatFromApp() || document.getElementById('txt-dat-output')?.value || '';
      if (!datText.trim()) throw new Error('コンパイルする dat テキストが空です。');

      const pakArg = params.pakArg || document.getElementById('sel-dat-makeobj-pak')?.value || 'pak';
      const datFilename = params.datFilename || document.getElementById('inp-dat-filename')?.value || 'addon.dat';
      const pakFilename = params.pakFilename || deriveSinglePakFilename(datFilename, app.baseName, parseDatObjectsSummary(datText));
      const pakSize = parsePakArgSize(pakArg);
      const files = await gen.makeobjBridge._collectReferencedPngFiles(datText, { pakSize });
      const res = await runMakeobjCompile({ pakArg, pakFilename, datFilename, datText, files });

      if (params.downloadInBrowser && res.ok && res.pakBlob) {
        const url = URL.createObjectURL(res.pakBlob);
        const a = document.createElement('a');
        a.href = url; a.download = res.pakFilename;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      return {
        ok: res.ok,
        exitCode: res.exitCode,
        pakFilename: res.pakFilename,
        pakSizeBytes: res.pakBlob ? res.pakBlob.size : 0,
        passedFiles: files.map(f => f.name),
        log: res.log
      };
    }

    case 'draw_vehicle_features':
      return await drawVehicleFeaturesViaMcp(app, params);

    default:
      throw new Error(`未対応のMCPメソッドです: ${method}`);
  }
}
