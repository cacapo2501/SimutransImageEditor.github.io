// 車両の正面(赤)・側面(青)・屋根(緑)の目安オーバーレイ描画ヘルパー
export function drawVehicleRegionGuideOverlay(oCtx, layoutInfo, {
  activeGroup = null,
  rowMaps = null,
  classifyFallback = null
} = {}) {
  if (!oCtx || !layoutInfo) return;
  const COLORS = {
    front: 'rgba(255, 50, 50, 0.36)',
    side: 'rgba(40, 120, 255, 0.36)',
    roof: 'rgba(40, 210, 70, 0.32)'
  };
  const hasBrightness = rowMaps && [...(rowMaps.get(0)?.values() || [])].some(a => a.metrics?.hasBrightnessBoundary);

  for (let row = 0; row < layoutInfo.rows; row++) {
    const rowTop = row * layoutInfo.rowStep;
    const rMap = hasBrightness ? rowMaps.get(row) : null;
    for (const slot of layoutInfo.rects) {
      const a = rMap?.get(slot.dir);
      const h = a ? a.sh : (slot.bodyH || slot.h);
      const baseY = a ? a.sy : (layoutInfo.layout === 'compressed' ? rowTop : (rowTop + slot.y));
      const isHighlighted = Array.isArray(activeGroup) && activeGroup.includes(slot.dir);

      for (let ly = 0; ly < h; ly++) {
        for (let lx = 0; lx < slot.w; lx++) {
          const region = a
            ? a.regionGrid?.[ly]?.[lx]
            : classifyFallback?.(slot.dir, lx, ly, slot, layoutInfo.len);
          if (!region || region === 'none') continue;
          oCtx.fillStyle = COLORS[region];
          oCtx.fillRect(slot.x + lx, baseY + ly, 1, 1);
        }
      }

      if (isHighlighted) {
        oCtx.strokeStyle = 'rgba(255, 220, 40, 0.85)';
        oCtx.lineWidth = 0.5;
        oCtx.strokeRect(
          slot.x + 0.25,
          baseY + 0.25,
          slot.w - 0.5,
          (layoutInfo.layout === 'compressed' ? layoutInfo.rowHeight : slot.h) - 0.5
        );
      }
    }
  }
}
