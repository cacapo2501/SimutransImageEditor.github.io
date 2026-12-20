// 車両テンプレートモーダルのイベントバインドモジュール
export function bindVehicleTemplateModalEvents(ctrl) {
  const modal = document.getElementById('modal-vehicle-template');
  if (!modal || modal.dataset.bound === '1') return;
  modal.dataset.bound = '1';

  document.getElementById('btn-vt-close').onclick = () => modal.close();
  document.getElementById('btn-vt-cancel').onclick = () => modal.close();
  document.getElementById('btn-vt-apply').onclick = () => ctrl.applyToApp();

  document.getElementById('btn-vt-add-file').onclick = async () => {
    const files = ctrl.pickFilesFn ? await ctrl.pickFilesFn('.png,image/*') : [];
    if (files && files.length > 0) await ctrl.addLocalFiles(files);
  };
  document.getElementById('btn-vt-add-dir').onclick = async () => {
    const files = await ctrl.app?.storage?.pickLocalDirectory?.();
    if (files && files.length > 0) await ctrl.addLocalFiles(files);
  };
  document.getElementById('btn-vt-add-current').onclick = () => ctrl.addCurrentBaseTemplate();

  document.getElementById('sel-vt-pak')?.addEventListener('change', () => {
    const filtered = ctrl._getFilteredTemplates();
    const cur = ctrl._getSelectedTemplate();
    const pak = ctrl._getSelectedPakSize();
    if (ctrl.seriesMgr?.seriesState?.forms?.length > 0) {
      ctrl.seriesMgr.rematchTemplatesForPak(pak);
    } else if (ctrl.seriesMgr?.seriesState) {
      ctrl.seriesMgr.seriesState.pakSize = pak;
    }
    if ((!cur || (cur.sourceType !== 'custom' && (cur.pakSize || 'pak64') !== pak)) && filtered[0]) {
      ctrl.selectTemplate(filtered[0].id);
      return;
    }
    ctrl.renderLibraryList();
    ctrl.refreshConfigAndPreview();
  });
  ['sel-vt-category', 'sel-vt-length'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => ctrl.renderLibraryList());
  });
  document.getElementById('inp-vt-search')?.addEventListener('input', () => ctrl.renderLibraryList());

  const setCarCount = (val) => {
    if (ctrl.assignMode === 'series') return;
    const n = Math.max(1, Math.min(64, parseInt(val, 10) || 1));
    ctrl.carCount = n;
    const inp = document.getElementById('inp-vt-car-count');
    if (inp) inp.value = String(n);
    ctrl.refreshConfigAndPreview();
  };

  document.getElementById('btn-vt-cars-dec').onclick = () => setCarCount(ctrl.carCount - 1);
  document.getElementById('btn-vt-cars-inc').onclick = () => setCarCount(ctrl.carCount + 1);
  document.getElementById('inp-vt-car-count').oninput = (e) => setCarCount(e.target.value);
  document.querySelectorAll('.btn-vt-preset-cars').forEach(btn => {
    btn.onclick = () => setCarCount(btn.dataset.cars);
  });

  document.querySelectorAll('input[name="vt-assign-mode"]').forEach(r => {
    r.onchange = (e) => {
      ctrl.assignMode = e.target.value;
      ctrl.seriesMgr?.renderCandidatesUI();
      ctrl.refreshConfigAndPreview();
    };
  });

  document.getElementById('sel-vt-source-row').onchange = (e) => {
    ctrl.sourceRowIndex = parseInt(e.target.value, 10) || 0;
    const tpl = ctrl._getSelectedTemplate();
    if (ctrl.assignMode === 'custom' && ctrl.slots[ctrl.activeSlotIndex]) {
      ctrl.slots[ctrl.activeSlotIndex] = { template: tpl, rowIndex: ctrl.sourceRowIndex };
    } else if (ctrl.assignMode === 'series') {
      ctrl.seriesMgr?.assignTemplateToActiveForm(tpl, ctrl.sourceRowIndex);
    }
    ctrl.refreshConfigAndPreview();
  };

  const assignRange = (predicate) => {
    const tpl = ctrl._getSelectedTemplate();
    if (!tpl) return;
    ctrl.slots.forEach((_, i) => {
      if (predicate(i, ctrl.slots.length)) {
        ctrl.slots[i] = { template: tpl, rowIndex: ctrl.sourceRowIndex };
      }
    });
    ctrl.refreshConfigAndPreview();
  };
  document.getElementById('btn-vt-apply-head').onclick = () => assignRange(i => i === 0);
  document.getElementById('btn-vt-apply-mid').onclick = () => assignRange((i, n) => i > 0 && i < n - 1);
  document.getElementById('btn-vt-apply-tail').onclick = () => assignRange((i, n) => i === n - 1);
  document.getElementById('btn-vt-apply-all').onclick = () => assignRange(() => true);

  ['sel-vt-layout', 'sel-vt-sep-color'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => ctrl.refreshConfigAndPreview());
  });
  document.getElementById('inp-vt-out-name')?.addEventListener('input', (e) => {
    e.target.dataset.userEdited = e.target.value.trim() ? '1' : '';
  });

  document.getElementById('btn-vt-zoom-out').onclick = () => {
    ctrl.zoomAutoFit = false;
    ctrl.previewZoom = Math.max(0.5, ctrl.previewZoom / 1.25);
    ctrl._drawPreview();
  };
  document.getElementById('btn-vt-zoom-in').onclick = () => {
    ctrl.zoomAutoFit = false;
    ctrl.previewZoom = Math.min(8.0, ctrl.previewZoom * 1.25);
    ctrl._drawPreview();
  };
  document.getElementById('btn-vt-zoom-fit').onclick = () => {
    ctrl.zoomAutoFit = true;
    ctrl._drawPreview();
  };

  ctrl.seriesMgr?.bindEvents();
}
