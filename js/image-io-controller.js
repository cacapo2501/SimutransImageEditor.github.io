import { parseSpecialColorsCsv } from './color-utils.js';
import { ProjectIO, loadImageAsync } from './project-io.js';
import { MaskGenerator } from './mask-generator.js';
import { renderSubModalsUI } from './ui-sub-modals.js';
import { resetFullProjectState, updateProjectStatusUI } from './project-reset.js';

function pickFilesInternal(accept = '.png', multiple = false) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = Boolean(multiple);
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);

    let settled = false;
    const finish = (files) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onFocus);
      if (input.parentNode) document.body.removeChild(input);
      resolve(files);
    };

    const onFocus = () => {
      setTimeout(() => {
        if (settled) return;
        const picked = input.files ? Array.from(input.files) : [];
        finish(picked);
      }, 800);
    };

    input.onchange = (e) => {
      const picked = e.target.files ? Array.from(e.target.files) : [];
      finish(picked);
    };
    input.addEventListener('cancel', () => finish([]), { once: true });
    window.addEventListener('focus', onFocus, { once: true });

    input.click();
  });
}

// 単一ファイル選択ダイアログを開く
export function safePickFile(accept = '.png') {
  return pickFilesInternal(accept, false).then(files => files[0] || null);
}

// 複数ファイル選択ダイアログを開く
export function safePickFiles(accept = '.png') {
  return pickFilesInternal(accept, true);
}

export class ImageIOController {
  constructor(app, pickFileFn = safePickFile, pickFilesFn = safePickFiles) {
    this.app = app;
    this.pickFileFn = pickFileFn;
    this.pickFilesFn = pickFilesFn;
  }

  // 複数のマスク画像ファイルを一括で読み込み、マスクコレクションへ追加反映する
  async loadMaskFiles(files, { addAsNew = true } = {}) {
    const app = this.app;
    const list = Array.from(files || []).filter(Boolean);
    if (list.length === 0) return 0;
    if (!app.baseImage) {
      alert('先にベース画像を開くか、新規作成してください。');
      return 0;
    }

    const loaded = [];
    for (const file of list) {
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImageAsync(url);
        loaded.push({ img, name: file.name });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (loaded.length === 0) return 0;

    loaded.forEach(({ img, name }, idx) => {
      const shouldAdd = idx === 0 ? addAsNew : true;
      if (app.maskMgr) {
        app.maskMgr.registerAnalyzedMask(img, name, { addAsNew: shouldAdd });
      } else {
        MaskGenerator.analyzeMaskImage(app, img, name);
      }
    });

    app.toneTintCtrl?.updateMaskCombos?.();
    app.toneTintCtrl?.updateTintTable?.();
    app.markDirty();
    app.render();

    const sb = document.getElementById('status-bar');
    if (sb && loaded.length > 1) {
      sb.textContent = `マスク画像を ${loaded.length} 件同時に読み込みました`;
    }
    return loaded.length;
  }

  bindAll() {
    this._bindNewImageModalEvents();
    this._bindDragAndDrop();
    this._bindFileAndProjectEvents();
  }

  async loadDefaultSpecialColors() {
    const app = this.app;
    const candidateFiles = [
      'special_colors.csv',
      'SpecialColor.csv',
      'SpecialColors.csv',
      'special_color.csv',
      'data/special_colors.csv',
      'csv/special_colors.csv'
    ];
    const infoLabel = document.getElementById('lbl-csv-info');

    for (const filename of candidateFiles) {
      try {
        const response = await fetch(`./${filename}`, { cache: 'no-cache' });
        if (response.ok) {
          const text = await response.text();
          if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) continue;

          const parsed = parseSpecialColorsCsv(text);
          if (parsed.size > 0) {
            app.specialColors = parsed;
            if (infoLabel) {
              infoLabel.textContent = `特殊色: ${app.specialColors.size}件登録済 (${filename} 1列目)`;
            }
            app.paletteManager.generateBasePalette();
            MaskGenerator.recomputeBaseSpecialColors(app);
            app.render();
            return;
          }
        }
      } catch (err) {}
    }

    if (infoLabel && app.specialColors.size === 0) {
      infoLabel.textContent = '特殊色: 0件登録済 (ルートに special_colors.csv 未検出 / 手動選択可)';
    }
  }

  openNewImageModal() {
    renderSubModalsUI();
    this._bindNewImageModalEvents();
    const modal = document.getElementById('modal-new-image');
    if (!modal) return;
    if (typeof modal.showModal === 'function') {
      modal.showModal();
    } else {
      modal.setAttribute('open', '');
    }
  }

  _bindNewImageModalEvents() {
    const modal = document.getElementById('modal-new-image');
    if (!modal || modal.dataset.bound === '1') return;
    modal.dataset.bound = '1';

    document.querySelectorAll('.btn-preset-size').forEach(btn => {
      btn.onclick = () => {
        document.getElementById('inp-new-width').value = btn.dataset.w;
        document.getElementById('inp-new-height').value = btn.dataset.h;
      };
    });

    document.getElementById('btn-new-img-ok').onclick = () => {
      const w = parseInt(document.getElementById('inp-new-width').value, 10) || 64;
      const h = parseInt(document.getElementById('inp-new-height').value, 10) || 96;
      const openPaint = document.getElementById('chk-new-open-paint').checked;
      modal.close();
      this.app.createNewBlankBaseImage(w, h, openPaint);
    };

    document.getElementById('btn-new-img-cancel').onclick = () => modal.close();
    const btnVt = document.getElementById('btn-new-from-vehicle-template');
    if (btnVt) {
      btnVt.onclick = () => {
        modal.close();
        this.app.vehicleTemplateCtrl?.open();
      };
    }
  }

  _bindDragAndDrop() {
    const app = this.app;
    app.viewport.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    app.viewport.addEventListener('drop', async (e) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length === 0) return;
      const maskQueue = [];
      for (const file of files) {
        if (file.name.endsWith('.proj.json') || file.name.endsWith('.json')) {
          ProjectIO.load(app, file);
        } else if (/bp\d{3}h\d{3}/i.test(file.name) && app.aircraftCtrl) {
          // ★追加1: ドラッグ＆ドロップ時に bpXXXhYYY なら平面定義画像として読込
          await app.aircraftCtrl.loadPlanFromFile(file);
        } else if (file.name.includes('mask') || file.name.includes('paint')) {
          maskQueue.push(file);
        } else if (file.type.startsWith('image/')) {
          await app.loadBaseFromFile(file);
        }
      }
      if (maskQueue.length > 0) {
        await this.loadMaskFiles(maskQueue, { addAsNew: true });
      }
    });
  }

  _bindFileAndProjectEvents() {
    const app = this.app;

    document.getElementById('btn-new-base')?.addEventListener('click', () => this.openNewImageModal());
    document.getElementById('btn-open-deftile-builder')?.addEventListener('click', () => app.deftileBuilder.open());
    document.getElementById('btn-open-vehicle-template')?.addEventListener('click', () => app.vehicleTemplateCtrl?.open());
    document.getElementById('btn-open-roof-equipment')?.addEventListener('click', () => app.roofEquipCtrl?.open());
    document.getElementById('btn-tool-open-roof-equipment')?.addEventListener('click', () => app.roofEquipCtrl?.open());

    document.getElementById('btn-load-base').onclick = async () => {
      const f = await this.pickFileFn('.png');
      if (f) app.loadBaseFromFile(f);
    };
    document.getElementById('btn-load-mask').onclick = async () => {
      if (!app.baseImage) {
        alert('先にベース画像を開くか、新規作成してください。');
        return;
      }
      const files = await this.pickFilesFn('.png');
      if (files && files.length > 0) await this.loadMaskFiles(files, { addAsNew: true });
    };
    document.getElementById('btn-regen-mask').onclick = () => {
      app.regenerateMaskFromBase();
    };
    document.getElementById('btn-save-base').onclick = () => ProjectIO.exportBasePng(app);
    document.getElementById('btn-save-mask').onclick = () => ProjectIO.exportMaskPng(app);

    document.getElementById('btn-paint-base').onclick = () => {
      if (!app.baseImage) {
        this.openNewImageModal();
        return;
      }
      app.paintEditor.open('base');
    };

    document.getElementById('btn-paint-mask').onclick = () => {
      if (!app.baseImage) {
        alert('先にベース画像を開くか、新規作成してください。');
        return;
      }
      if (!app.maskImage) {
        MaskGenerator.generateFromBase(app);
      }
      app.paintEditor.open('mask');
    };

    document.getElementById('btn-load-folder').onclick = async () => {
      const files = await app.storage.pickLocalDirectory();
      if (files && files.length > 0) {
        const base = files.find(f => f.name.includes('def') || f.name.includes('base')) || files[0];
        const masks = files.filter(f => f !== base && (f.name.includes('paint') || f.name.includes('mask')));
        await app.loadBaseFromFile(base);
        if (masks.length > 0) await this.loadMaskFiles(masks, { addAsNew: true });
      }
    };

    document.getElementById('btn-google-drive').onclick = async () => {
      const apiKey = document.getElementById('gdrive-api-key').value.trim();
      const clientId = document.getElementById('gdrive-client-id').value.trim();
      const res = await app.storage.openGoogleDrivePicker(apiKey, clientId);
      if (res) {
        const file = new File([res.blob], res.name, { type: res.blob.type });
        if (res.name.endsWith('.proj.json') || res.name.endsWith('.json')) ProjectIO.load(app, file);
        // ★追加2: Google Drive 読込時も bpXXXhYYY なら平面定義画像として読込
        else if (/bp\d{3}h\d{3}/i.test(res.name) && app.aircraftCtrl) await app.aircraftCtrl.loadPlanFromFile(file);
        else if (res.name.includes('mask') || res.name.includes('paint')) app.loadMaskFromFile(file);
        else app.loadBaseFromFile(file);
      }
    };

    document.getElementById('file-csv').onchange = (e) => {
      const file = e.target.files[0];
      if (file) {
        const r = new FileReader();
        r.onload = () => {
          app.specialColors = parseSpecialColorsCsv(r.result);
          document.getElementById('lbl-csv-info').textContent = `特殊色: ${app.specialColors.size}件登録済 (1列目読込)`;
          app.paletteManager.generateBasePalette();
          MaskGenerator.recomputeBaseSpecialColors(app);
          app.markDirty();
          app.render();
        };
        r.readAsText(file);
      }
    };

    document.getElementById('btn-save-proj').onclick = () => ProjectIO.save(app, { saveAs: false });
    document.getElementById('btn-save-proj-as').onclick = () => ProjectIO.save(app, { saveAs: true });
    document.getElementById('btn-load-proj').onclick = async () => {
      const f = await this.pickFileFn('.json');
      if (f) ProjectIO.load(app, f);
    };
    const chkExcludeRef = document.getElementById('chk-save-exclude-ref-preview');
    if (chkExcludeRef) {
      chkExcludeRef.onchange = (e) => {
        if (!app.vehicleRefPreview) return;
        app.vehicleRefPreview.excludeImagesOnSave = Boolean(e.target.checked);
        const refChk = document.getElementById('chk-paint-ref-exclude-save');
        if (refChk) refChk.checked = app.vehicleRefPreview.excludeImagesOnSave;
      };
    }
    document.getElementById('btn-save-png').onclick = () => ProjectIO.exportPng(app);

    const btnResetProj = document.getElementById('btn-reset-project');
    if (btnResetProj) {
      btnResetProj.onclick = () => {
        if (!confirm('現在のプロジェクト設定（レイヤー・マスク・トーン・タイルカッター・dat編集内容・保存先ファイルの紐付け）をすべて初期状態にリセットしますか？\n（ベース画像が開かれている場合は初期マスクを再生成します）')) {
          return;
        }
        const chkKeep = document.getElementById('chk-keep-state-on-base-load');
        if (chkKeep) chkKeep.checked = false;
        if (app.baseImage) {
          app.applyBaseImage(app.baseImage, app.baseName, { resetMask: true, resetDat: true, reason: '手動完全リセット' });
          app.render();
        } else {
          resetFullProjectState(app, { reason: '手動完全リセット', resetBase: true });
          app.render();
        }
      };
    }

    const chkKeepState = document.getElementById('chk-keep-state-on-base-load');
    if (chkKeepState) {
      chkKeepState.onchange = (e) => {
        if (e.target.checked) {
          updateProjectStatusUI(app, {
            title: '⚠️ 設定維持モード ON (リセット無効中)',
            detail: '別のベース画像を読み込んでも現在のマスク・レイヤー・dat設定を維持します（保存先ファイル紐付けは誤上書き防止のため解除されます）',
            mode: 'warning'
          });
        } else {
          updateProjectStatusUI(app, {
            title: app.currentProjectName ? `📂 プロジェクト: ${app.currentProjectName}` : `🖼️ 編集中ベース: ${app.baseName}`,
            detail: '新しいベース画像を読み込むと前のプロジェクト設定・保存先は自動リセットされます',
            mode: 'normal'
          });
        }
      };
    }
  }
}