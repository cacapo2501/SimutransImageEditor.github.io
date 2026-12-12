/**
 * 鉄道車両プロジェクト別の「海側・山側」参考画像プレビュー状態管理モジュール
 * 各両（テンプレート行）ごとに海側・山側のDataURL画像を保持し、プロジェクト保存/復元と同期する。
 */
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { getExpandedRowEntries } from './vehicle-series-state.js';

const MAX_REF_WIDTH = 960;
const MAX_REF_HEIGHT = 480;

/** 画像オブジェクトまたはFileをリサイズ済みPNG/WebP DataURLへ変換する */
export function imageElementToDataUrl(img, maxW = MAX_REF_WIDTH, maxH = MAX_REF_HEIGHT) {
  const sw = img.naturalWidth || img.width || 1;
  const sh = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxW / sw, maxH / sh);
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const c = document.createElement('canvas');
  c.width = dw;
  c.height = dh;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, dw, dh);
  try {
    const webp = c.toDataURL('image/webp', 0.88);
    if (webp && webp.startsWith('data:image/webp')) return webp;
  } catch (e) { /* PNGへフォールバック */ }
  return c.toDataURL('image/png');
}

/** 選択/ドロップされた画像ファイル・BlobをDataURLへ変換する */
export function fileOrBlobToRefDataUrl(fileOrBlob) {
  return new Promise((resolve, reject) => {
    if (!fileOrBlob) return reject(new Error('画像データがありません。'));
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => {
      try {
        resolve(imageElementToDataUrl(img));
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('画像の読み込みに失敗しました。'));
    };
    img.src = url;
  });
}

function normalizeEntry(raw, fallbackIdx = 0) {
  return {
    rowIndex: Number.isFinite(Number(raw?.rowIndex)) ? Math.max(0, parseInt(raw.rowIndex, 10)) : fallbackIdx,
    formName: String(raw?.formName || `${fallbackIdx + 1}両目`).trim(),
    enId: String(raw?.enId || '').trim(),
    seaDataUrl: typeof raw?.seaDataUrl === 'string' && raw.seaDataUrl.startsWith('data:image/') ? raw.seaDataUrl : '',
    mountainDataUrl: typeof raw?.mountainDataUrl === 'string' && raw.mountainDataUrl.startsWith('data:image/') ? raw.mountainDataUrl : '',
    seaNote: String(raw?.seaNote || '').trim(),
    mountainNote: String(raw?.mountainNote || '').trim()
  };
}

export class VehicleRefPreviewManager {
  constructor(app) {
    this.app = app;
    this.visible = true;
    this.userToggledVisibility = false;
    this.syncScroll = true;
    this.excludeImagesOnSave = false;
    this.items = []; // { rowIndex, formName, enId, seaDataUrl, mountainDataUrl, seaNote, mountainNote }
    this.onChanged = null;
  }

  /** 生成AIテンプレートまたは手動複数両ベース画像に応じて行リストを同期する */
  syncRowsFromApp() {
    const app = this.app;
    const prevByRow = new Map(this.items.map(it => [it.rowIndex, it]));
    const expanded = getExpandedRowEntries(app?.vehicleSeriesState?.forms || []);

    if (expanded.length > 0) {
      this.items = expanded.map((entry) => {
        const f = entry.form;
        const idx = entry.rowIndex;
        const displayTitle = `${f.formName || f.jaName || `${idx + 1}両目`}${entry.labelSuffix}`;
        const prev = prevByRow.get(idx);
        const sameForm = prev && (!prev.enId || !f.enId || prev.enId === f.enId) && (!prev.formName || prev.formName.startsWith(f.formName || ''));
        return normalizeEntry({
          rowIndex: idx,
          formName: displayTitle,
          enId: f.enId || '',
          seaDataUrl: sameForm ? prev.seaDataUrl : '',
          mountainDataUrl: sameForm ? prev.mountainDataUrl : '',
          seaNote: (f.seaNote || (sameForm ? prev?.seaNote : '') || f.notes || ''),
          mountainNote: (f.mountainNote || (sameForm ? prev?.mountainNote : '') || f.notes || '')
        }, idx);
      });
      this.onChanged?.();
      return;
    }

    if (app?.baseW && app?.baseH) {
      const layout = detectVehicleSheetLayout(app.baseW, app.baseH, app.baseName || '', 'auto');
      const rows = layout?.rows || 1;
      this.items = Array.from({ length: rows }, (_, idx) => {
        const prev = prevByRow.get(idx);
        return normalizeEntry({
          rowIndex: idx,
          formName: prev?.formName || `${idx + 1}両目`,
          seaDataUrl: prev?.seaDataUrl || '',
          mountainDataUrl: prev?.mountainDataUrl || '',
          seaNote: prev?.seaNote || '',
          mountainNote: prev?.mountainNote || ''
        }, idx);
      });
      this.onChanged?.();
    }
  }

  /** 生成AIテンプレート作成プロジェクトか、または参考画像が既に登録済みか判定 */
  isAiVehicleProject() {
    const forms = (this.app?.vehicleSeriesState?.forms || []).filter(f => f.enabled !== false);
    return forms.length > 0 || Boolean(this.app?.vehicleSeriesState?.seriesName);
  }

  hasAnyImages() {
    return this.items.some(it => Boolean(it.seaDataUrl || it.mountainDataUrl));
  }

  /** ベース/マスク編集開始時に参考画像プレビューパネルを表示すべきか判定 */
  shouldShowOnPaintOpen(targetType) {
    if (targetType !== 'base' && targetType !== 'mask') return false;
    if (this.userToggledVisibility) return Boolean(this.visible);
    return this.isAiVehicleProject() || this.hasAnyImages();
  }

  setVisible(val, { byUser = false } = {}) {
    this.visible = Boolean(val);
    if (byUser) this.userToggledVisibility = true;
    this.onChanged?.();
  }

  ensureItem(rowIndex) {
    const idx = Math.max(0, parseInt(rowIndex, 10) || 0);
    let found = this.items.find(it => it.rowIndex === idx);
    if (!found) {
      found = normalizeEntry({ rowIndex: idx, formName: `${idx + 1}両目` }, idx);
      this.items.push(found);
      this.items.sort((a, b) => a.rowIndex - b.rowIndex);
    }
    return found;
  }

  setSideImage(rowIndex, side, dataUrl, note = null) {
    const item = this.ensureItem(rowIndex);
    if (side === 'mountain') {
      item.mountainDataUrl = dataUrl || '';
      if (note !== null) item.mountainNote = String(note || '').trim();
    } else {
      item.seaDataUrl = dataUrl || '';
      if (note !== null) item.seaNote = String(note || '').trim();
    }
    this.app?.markDirty?.();
    this.onChanged?.();
  }

  clearSideImage(rowIndex, side) {
    this.setSideImage(rowIndex, side, '');
  }

  reset() {
    this.visible = true;
    this.userToggledVisibility = false;
    this.syncScroll = true;
    this.excludeImagesOnSave = false;
    this.items = [];
    this.onChanged?.();
  }

  toProjectDict({ excludeImages = null } = {}) {
    const omitImg = excludeImages !== null ? Boolean(excludeImages) : Boolean(this.excludeImagesOnSave);
    const hasImageData = !omitImg && this.items.some(it => it.seaDataUrl || it.mountainDataUrl);
    const hasMeta = this.items.some(it => it.seaNote || it.mountainNote);
    if (!hasImageData && !hasMeta && !this.userToggledVisibility && this.syncScroll && !omitImg) return null;
    return {
      visible: Boolean(this.visible),
      user_toggled_visibility: Boolean(this.userToggledVisibility),
      sync_scroll: Boolean(this.syncScroll),
      exclude_images_on_save: omitImg,
      items: this.items.map(it => ({
        row_index: it.rowIndex,
        form_name: it.formName,
        en_id: it.enId,
        sea_data_url: omitImg ? '' : it.seaDataUrl,
        mountain_data_url: omitImg ? '' : it.mountainDataUrl,
        sea_note: it.seaNote,
        mountain_note: it.mountainNote
      }))
    };
  }

  fromProjectDict(data) {
    if (!data || typeof data !== 'object') {
      this.reset();
      this.syncRowsFromApp();
      return;
    }
    this.visible = data.visible !== undefined ? Boolean(data.visible) : true;
    this.userToggledVisibility = Boolean(data.user_toggled_visibility);
    this.syncScroll = data.sync_scroll !== undefined ? Boolean(data.sync_scroll) : true;
    this.excludeImagesOnSave = Boolean(data.exclude_images_on_save);
    const rawItems = Array.isArray(data.items) ? data.items : [];
    this.items = rawItems.map((it, i) => normalizeEntry({
      rowIndex: it.row_index ?? i,
      formName: it.form_name,
      enId: it.en_id,
      seaDataUrl: it.sea_data_url,
      mountainDataUrl: it.mountain_data_url,
      seaNote: it.sea_note,
      mountainNote: it.mountain_note
    }, i));
    this.syncRowsFromApp();
  }
}
