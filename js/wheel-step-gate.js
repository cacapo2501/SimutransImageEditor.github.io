// wheel イベントの連続発火を最小インターバルのみで抑え、±1 ステップを返す共通ゲート
export function createWheelStepGate({ minIntervalMs = 80 } = {}) {
  let lastTriggerAt = -Infinity;
  let prevDir = 0;

  return function consumeWheelStep(e, now = Date.now()) {
    if (!e || !e.deltaY) return 0;
    const dir = e.deltaY > 0 ? 1 : -1;

    // 同一方向の連続発火はインターバル未満を抑制し、方向反転時は即座に反応させる
    if (prevDir === dir && (now - lastTriggerAt < minIntervalMs)) {
      return 0;
    }

    lastTriggerAt = now;
    prevDir = dir;
    return dir;
  };
}
