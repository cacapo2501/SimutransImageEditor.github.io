// 高解像度ホイールやスムーズスクロールでの連続 wheel イベント発火を抑え、一定デルタ・最小間隔ごとに ±1 ステップを返す共通ゲート
export function createWheelStepGate({ threshold = 80, minIntervalMs = 60, resetIdleMs = 240 } = {}) {
  let accum = 0;
  let lastEventAt = 0;
  let lastTriggerAt = -Infinity;
  let prevDir = 0;

  return function consumeWheelStep(e, now = Date.now()) {
    if (!e || !e.deltaY) return 0;
    const scale = e.deltaMode === 1 ? 40 : (e.deltaMode === 2 ? 120 : 1);
    const dy = e.deltaY * scale;
    const dir = dy > 0 ? 1 : -1;

    if (prevDir !== 0 && dir !== prevDir) {
      // 方向反転時は蓄積とクールダウンをリセットして即座に逆方向へ反応させる
      accum = 0;
      lastTriggerAt = -Infinity;
    } else if (now - lastEventAt > resetIdleMs) {
      accum = 0;
    }

    lastEventAt = now;
    prevDir = dir;

    if (now - lastTriggerAt < minIntervalMs) {
      return 0;
    }

    accum += dy;
    if (Math.abs(accum) >= threshold) {
      accum = 0;
      lastTriggerAt = now;
      return dir;
    }
    return 0;
  };
}
