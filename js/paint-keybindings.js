// ペイントエディタのツール・車両同時編集ショートカットキー既定値およびアクション実行モジュール

export const PAINT_KEYBINDINGS_STORAGE_KEY = 'paint_keybindings_v2';

// ツールアイコン左順(Q,W,E,R...)および同時編集選択肢左順(A,S,D,F,G)の既定キー割り当て
export const DEFAULT_PAINT_KEYBINDINGS = {
  hand: 'KeyQ',
  pencil: 'KeyW',
  line: 'KeyE',
  rectFill: 'KeyR',
  bucket: 'KeyT',
  picker: 'KeyY',
  rectSelect: 'KeyU',
  polySelect: 'KeyI',
  wand: 'KeyO',
  colorSelect: 'KeyP',
  moveSel: 'BracketLeft',
  text: 'BracketRight',
  mirrorOff: 'KeyA',
  mirror2way: 'KeyS',
  mirror4way: 'KeyD',
  mirrorSameColor: 'KeyF',
  mirrorGuide: 'KeyG'
};

export const PAINT_KEYBINDING_LABELS = {
  hand: '✋ スクロール',
  pencil: '✏️ ドットブラシ',
  line: '📏 直線 (連続)',
  rectFill: '⬛ 矩形塗りつぶし',
  bucket: '🪣 塗りつぶし',
  picker: '🎯 スポイト (色取得)',
  rectSelect: '🔲 矩形選択',
  polySelect: '📐 多角形選択',
  wand: '🪄 自動選択 (Magic Wand)',
  colorSelect: '🎯 同色選択',
  moveSel: '↔️ 選択移動',
  text: '🔤 テキスト挿入',
  mirrorOff: '🚃 同時編集: OFF',
  mirror2way: '🚃 同時編集: 2面同時',
  mirror4way: '🚃 同時編集: S↔E↔N↔W(4面)',
  mirrorSameColor: '🚃 同時編集: 描画中の同色 切替',
  mirrorGuide: '🚃 同時編集: 面ガイド 切替'
};

const MIRROR_MODE_BY_ACTION = {
  mirrorOff: 'off',
  mirror2way: '2way',
  mirror4way: 'S-E-N-W'
};

// キー設定コードに対応するペイントツール／同時編集アクションを実行する
export function executePaintKeybinding(editor, keybindings, code) {
  if (!editor || !keybindings || !code) return false;

  for (const [action, boundCode] of Object.entries(keybindings)) {
    if (boundCode !== code) continue;

    if (MIRROR_MODE_BY_ACTION[action]) {
      const nextMode = MIRROR_MODE_BY_ACTION[action];
      if (editor.vehicleMirror) {
        editor.vehicleMirror.mode = nextMode;
        if (nextMode !== 'off' && !editor.vehicleMirror.getLayoutInfo()) {
          editor._showHint('⚠️ 現在の画像幅は標準(512px)/圧縮車両フォーマットと一致しないため同時編集は無効です');
        }
      }
      document.querySelectorAll('input[name="paint-vehicle-mirror-mode"]').forEach((r) => {
        r.checked = r.value === nextMode;
      });
      editor._drawOverlay();
      editor._updateStatus();
      return true;
    }

    if (action === 'mirrorSameColor') {
      if (editor.vehicleMirror) {
        const key = editor.vehicleMirror._targetKey();
        const nextVal = !editor.vehicleMirror.sameColorByTarget[key];
        editor.vehicleMirror.sameColorByTarget[key] = nextVal;
        editor.vehicleMirror.syncForTargetType();
      }
      editor._updateStatus();
      return true;
    }

    if (action === 'mirrorGuide') {
      if (editor.vehicleMirror) {
        const nextVal = !editor.vehicleMirror.showGuide;
        editor.vehicleMirror.showGuide = nextVal;
        const chk = document.getElementById('chk-paint-vehicle-guide');
        if (chk) chk.checked = nextVal;
      }
      editor._drawOverlay();
      return true;
    }

    editor.selectTool(action);
    return true;
  }
  return false;
}
