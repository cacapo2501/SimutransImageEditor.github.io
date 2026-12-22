// DAT編集起動時・種別切替時に圧縮配置の鉄道車両 / CityCar 画像を標準配置へ自動変換するヘルパーモジュール
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { detectCityCarBlackSegments } from './citycar-layout.js';

// 現在の読み込み画像から鉄道車両の圧縮レイアウトを検出し、標準配置（512×64倍数）へ展開する
function tryAutoExpandVehicle(app) {
  const refImg = app.baseImage || app.maskImage;
  const refW = app.baseImage ? app.baseW : app.maskW;
  const refH = app.baseImage ? app.baseH : app.maskH;
  const refName = app.baseImage ? app.baseName : app.maskName;
  if (!refImg || !refW || !refH) {
    return { converted: false, objType: 'vehicle', reason: 'no-image' };
  }

  // 既に標準幅(512px)の画像は再変換しない
  const detected = detectVehicleSheetLayout(refW, refH, refName || '', 'auto');
  if (!detected || detected.layout !== 'compressed') {
    return { converted: false, objType: 'vehicle', reason: 'not-compressed' };
  }

  if (!app.vehicleCtrl || typeof app.vehicleCtrl.convertBoth !== 'function') {
    return { converted: false, objType: 'vehicle', reason: 'no-controller' };
  }

  // 検出した車体長をセレクタへ同期してから標準配置展開を実行する
  const lenEl = typeof document !== 'undefined' ? document.getElementById('inp-vehicle-length') : null;
  if (lenEl) lenEl.value = String(detected.len);

  app.vehicleCtrl.convertBoth('expand');
  const outW = app.baseImage ? app.baseW : app.maskW;
  const outH = app.baseImage ? app.baseH : app.maskH;
  return {
    converted: outW === 512 || outW === 1024,
    objType: 'vehicle',
    len: detected.len,
    width: outW,
    height: outH,
    message: `圧縮配置の鉄道車両画像を標準配置 (${outW}×${outH}) に自動変換しました`
  };
}

// 現在の読み込み画像から CityCar の圧縮レイアウト（8分割の黒区切り）を検出し、標準配置（512×64）へ展開する
function tryAutoExpandCityCar(app) {
  if (!app.baseImage || !app.baseW || !app.baseH) {
    return { converted: false, objType: 'citycar', reason: 'no-image' };
  }
  // 既に512px以上の標準キャンバスは変換不要
  if (app.baseW >= 512) {
    return { converted: false, objType: 'citycar', reason: 'already-standard' };
  }
  if (!app.citycarCtrl || typeof app.citycarCtrl.convertLoadedImages !== 'function') {
    return { converted: false, objType: 'citycar', reason: 'no-controller' };
  }

  // CityCar以外の一般小画像を開いた際に alert を出さないよう事前に黒枠8分割を無音検証する
  try {
    detectCityCarBlackSegments(app.baseImage);
  } catch {
    return { converted: false, objType: 'citycar', reason: 'not-citycar-compressed' };
  }

  app.citycarCtrl.convertLoadedImages('expand');
  return {
    converted: app.baseW === 512 && app.baseH === 64,
    objType: 'citycar',
    width: app.baseW,
    height: app.baseH,
    message: `圧縮配置のCityCar画像を標準配置 (${app.baseW}×${app.baseH}) に自動変換しました`
  };
}

// 指定オブジェクト種別に応じて圧縮画像を標準配置へ自動変換する
export function autoExpandCompressedAddonIfNeeded(app, objType) {
  if (!app) return { converted: false, objType, reason: 'no-app' };
  if (objType === 'vehicle') return tryAutoExpandVehicle(app);
  if (objType === 'citycar') return tryAutoExpandCityCar(app);
  return { converted: false, objType, reason: 'unsupported-type' };
}

// DATジェネレータに対して圧縮→標準の自動変換と Image 指定名（imgPrefix）の再同期をまとめて実行する
export function runAutoExpandForDat(gen, objType) {
  if (!gen || !gen.app) return { converted: false, objType, reason: 'no-generator' };

  const prevDerivedPrefix = typeof gen._deriveImagePrefixFromApp === 'function'
    ? gen._deriveImagePrefixFromApp()
    : '';

  const res = autoExpandCompressedAddonIfNeeded(gen.app, objType);
  if (res.converted) {
    // 変換前の自動生成名と一致していた場合に限り、変換後の標準名(_s...)へ引き継ぐ
    const hasCollectionMatch = Array.isArray(gen.collectionMgr?.items)
      && gen.collectionMgr.items.some((it) => it?.common?.imgPrefix === prevDerivedPrefix);
    if (prevDerivedPrefix && (gen.common?.imgPrefix === prevDerivedPrefix || hasCollectionMatch || !gen._lastAutoPrefix)) {
      gen._lastAutoPrefix = prevDerivedPrefix;
    }
    if (typeof gen.syncImagePrefixWithApp === 'function') {
      gen.syncImagePrefixWithApp();
    }
    const statusEl = typeof document !== 'undefined' ? document.getElementById('lbl-dat-mode-status') : null;
    if (statusEl && res.message) {
      statusEl.textContent = res.message;
    }
  }
  return res;
}
