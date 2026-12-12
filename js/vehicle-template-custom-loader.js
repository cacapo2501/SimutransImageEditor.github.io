// 車両テンプレートの遅延読込・ローカルPNG追加・現ベース画像取込ヘルパー
import { loadImageAsync } from './project-io.js';
import { describeVehicleTemplate } from './vehicle-template-catalog.js';
import { analyzeVehicleTemplateLayout } from './vehicle-template-builder.js';
import { drawTemplateCardThumbnail } from './vehicle-template-view.js';

/** 画像ロードが完了していないテンプレートを遅延読み込みする */
export async function ensureTemplateLoaded(tpl) {
  if (!tpl || tpl.img) return tpl;
  if (tpl._loadingPromise) return tpl._loadingPromise;
  if (!tpl.url) return tpl;

  tpl._loadingPromise = loadImageAsync(tpl.url)
    .then((img) => {
      tpl.img = img;
      const meta = analyzeVehicleTemplateLayout(
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        tpl.name,
        tpl.length
      );
      tpl.width = meta.width;
      tpl.height = meta.height;
      tpl.unitH = meta.unitH;
      tpl.rows = meta.rows;
      tpl.length = meta.length;
      return tpl;
    })
    .catch(() => tpl)
    .finally(() => {
      tpl._loadingPromise = null;
    });
  return tpl._loadingPromise;
}

/** 組み込みテンプレートサムネイルをバックグラウンドで順次ロードする */
export async function preloadBuiltinThumbnails(ctrl) {
  for (const tpl of ctrl.templates) {
    if (tpl.img) continue;
    await ensureTemplateLoaded(tpl);
    drawTemplateCardThumbnail(tpl);
    if (ctrl.slots.some(s => s.template?.id === tpl.id)) {
      ctrl.refreshConfigAndPreview();
    }
  }
}

/** ローカル画像ファイルをテンプレート一覧へ追加する */
export async function addLocalTemplateFiles(ctrl, files) {
  const list = Array.from(files || []).filter(f => /\.(png|bmp|gif|webp)$/i.test(f.name) || f.type?.startsWith('image/'));
  if (list.length === 0) return;

  let firstAddedId = null;
  for (const file of list) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageAsync(url);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const meta = analyzeVehicleTemplateLayout(w, h, file.name);
      const id = `custom:${ctrl.customCountSeq++}:${file.name}`;
      ctrl.templates.unshift({
        id,
        sourceType: 'custom',
        url: null,
        name: file.name,
        displayLabel: `引用 / ${describeVehicleTemplate(file.name)}`,
        category: 'custom',
        length: meta.length,
        width: meta.width,
        height: meta.height,
        unitH: meta.unitH,
        rows: meta.rows,
        img
      });
      if (!firstAddedId) firstAddedId = id;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  if (firstAddedId) {
    const catSel = document.getElementById('sel-vt-category');
    if (catSel && catSel.value !== 'all' && catSel.value !== 'custom') catSel.value = 'all';
    await ctrl.selectTemplate(firstAddedId);
  } else {
    ctrl.renderLibraryList();
  }
}

/** 現在エディタで開いているベース画像をテンプレートとして一覧先頭へ追加する */
export function addCurrentBaseAsTemplate(ctrl) {
  const app = ctrl.app;
  if (!app?.baseImage) {
    alert('現在開いているベース画像がありません。');
    return;
  }
  const w = app.baseW || app.baseImage.naturalWidth || app.baseImage.width;
  const h = app.baseH || app.baseImage.naturalHeight || app.baseImage.height;
  const name = app.baseName || 'current_base.png';
  const meta = analyzeVehicleTemplateLayout(w, h, name);
  const id = `custom:${ctrl.customCountSeq++}:${name}`;
  ctrl.templates.unshift({
    id,
    sourceType: 'custom',
    url: null,
    name,
    displayLabel: '現在のベース画像',
    category: 'custom',
    length: meta.length,
    width: meta.width,
    height: meta.height,
    unitH: meta.unitH,
    rows: meta.rows,
    img: app.baseImage
  });
  ctrl.selectTemplate(id);
}
