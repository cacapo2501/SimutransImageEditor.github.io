/**
 * 鉄道車両プロジェクト別の「文字のみ仕様メモ」プレビュー状態管理モジュール
 * 画像データの埋め込みは一切行わず、1両（行）ごとのドア・トイレ・パンタグラフ・窓配置・妻面窓・
 * 判明している場合の海側/山側差異テキストのみを保持・プロジェクト保存/復元する。
 */
import { detectVehicleSheetLayout } from './paint-vehicle-mirror-math.js';
import { getExpandedRowEntries } from './vehicle-series-state.js';

const UNKNOWN_NOTE_RE = /^(?:不明|未確認|なし|特になし|特に差異なし|unknown|n\/a|none|-+)$/i;

/** 海側・山側の記載が実質的に不明・空欄かどうかを判定する（不明時は非表示） */
export function isBlankOrUnknownSideNote(text) {
  const s = String(text || '').trim();
  return !s || UNKNOWN_NOTE_RE.test(s);
}

function normalizeEntry(raw, fallbackIdx = 0) {
  return {
    rowIndex: Number.isFinite(Number(raw?.rowIndex)) ? Math.max(0, parseInt(raw.rowIndex, 10)) : fallbackIdx,
    formName: String(raw?.formName || `${fallbackIdx + 1}両目`).trim(),
    enId: String(raw?.enId || '').trim(),
    doorSpec: String(raw?.doorSpec || '').trim(),
    toiletSpec: String(raw?.toiletSpec || '').trim(),
    pantoSpec: String(raw?.pantoSpec || '').trim(),
    windowSpec: String(raw?.windowSpec || '').trim(),
    endWindowSpec: String(raw?.endWindowSpec || '').trim(),
    seaNote: isBlankOrUnknownSideNote(raw?.seaNote) ? '' : String(raw.seaNote).trim(),
    mountainNote: isBlankOrUnknownSideNote(raw?.mountainNote) ? '' : String(raw.mountainNote).trim()
  };
}

function hasAnyEntryText(item) {
  return Boolean(
    item?.doorSpec || item?.toiletSpec || item?.pantoSpec ||
    item?.windowSpec || item?.endWindowSpec || item?.seaNote || item?.mountainNote
  );
}

export class VehicleRefPreviewManager {
  constructor(app) {
    this.app = app;
    this.visible = true;
    this.userToggledVisibility = false;
    this.syncScroll = true;
    this.items = []; // { rowIndex, formName, enId, doorSpec, toiletSpec, pantoSpec, windowSpec, endWindowSpec, seaNote, mountainNote }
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
          doorSpec: (sameForm && prev.doorSpec) || f.doorSpec || '',
          toiletSpec: (sameForm && prev.toiletSpec) || f.toiletSpec || '',
          pantoSpec: (sameForm && prev.pantoSpec) || f.pantoSpec || '',
          windowSpec: (sameForm && prev.windowSpec) || f.windowSpec || '',
          endWindowSpec: (sameForm && prev.endWindowSpec) || f.endWindowSpec || '',
          seaNote: (sameForm && prev.seaNote) || f.seaNote || '',
          mountainNote: (sameForm && prev.mountainNote) || f.mountainNote || ''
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
          doorSpec: prev?.doorSpec || '',
          toiletSpec: prev?.toiletSpec || '',
          pantoSpec: prev?.pantoSpec || '',
          windowSpec: prev?.windowSpec || '',
          endWindowSpec: prev?.endWindowSpec || '',
          seaNote: prev?.seaNote || '',
          mountainNote: prev?.mountainNote || ''
        }, idx);
      });
      this.onChanged?.();
    }
  }

  /** 生成AIテンプレート作成プロジェクトか、または文字仕様が既に登録済みか判定 */
  isAiVehicleProject() {
    const forms = (this.app?.vehicleSeriesState?.forms || []).filter(f => f.enabled !== false);
    return forms.length > 0 || Boolean(this.app?.vehicleSeriesState?.seriesName);
  }

  hasAnyTexts() {
    return this.items.some(hasAnyEntryText);
  }

  /** ベース/マスク編集開始時に仕様メモパネルを表示すべきか判定 */
  shouldShowOnPaintOpen(targetType) {
    if (targetType !== 'base' && targetType !== 'mask') return false;
    if (this.userToggledVisibility) return Boolean(this.visible);
    return this.isAiVehicleProject() || this.hasAnyTexts();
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

  /** 指定行の文字仕様フィールドを更新する */
  updateRowSpecs(rowIndex, patch = {}) {
    const item = this.ensureItem(rowIndex);
    const fields = ['doorSpec', 'toiletSpec', 'pantoSpec', 'windowSpec', 'endWindowSpec', 'seaNote', 'mountainNote'];
    fields.forEach((k) => {
      if (patch[k] !== undefined) {
        const val = String(patch[k] || '').trim();
        item[k] = (k === 'seaNote' || k === 'mountainNote') && isBlankOrUnknownSideNote(val) ? '' : val;
      }
    });
    this.app?.markDirty?.();
    this.onChanged?.();
    return item;
  }

  reset() {
    this.visible = true;
    this.userToggledVisibility = false;
    this.syncScroll = true;
    this.items = [];
    this.onChanged?.();
  }

  /** 画像を一切含めずテキスト仕様のみをプロジェクト保存用JSONへ変換する */
  toProjectDict() {
    const hasData = this.hasAnyTexts();
    if (!hasData && !this.userToggledVisibility && this.syncScroll) return null;
    return {
      visible: Boolean(this.visible),
      user_toggled_visibility: Boolean(this.userToggledVisibility),
      sync_scroll: Boolean(this.syncScroll),
      items: this.items.map(it => ({
        row_index: it.rowIndex,
        form_name: it.formName,
        en_id: it.enId,
        door_spec: it.doorSpec,
        toilet_spec: it.toiletSpec,
        panto_spec: it.pantoSpec,
        window_spec: it.windowSpec,
        end_window_spec: it.endWindowSpec,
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
    const rawItems = Array.isArray(data.items) ? data.items : [];
    // 旧プロジェクトの埋め込み画像フィールド (sea_data_url/mountain_data_url) は無視して破棄
    this.items = rawItems.map((it, i) => normalizeEntry({
      rowIndex: it.row_index ?? i,
      formName: it.form_name,
      enId: it.en_id,
      doorSpec: it.door_spec,
      toiletSpec: it.toilet_spec,
      pantoSpec: it.panto_spec,
      windowSpec: it.window_spec,
      endWindowSpec: it.end_window_spec,
      seaNote: it.sea_note,
      mountainNote: it.mountain_note
    }, i));
    this.syncRowsFromApp();
  }
}
