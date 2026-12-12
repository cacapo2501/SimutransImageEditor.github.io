/**
 * 鉄道車両 1両分の海側・山側側面リファレンス図レンダラ
 * ドア隙間を厳密計算して窓が扉に重ならないよう配置し、先頭/中間M/中間T/2階建/海側/山側を描き分ける。
 */

/** 扉配列の空き区間から扉と重ならない窓座標リストを生成する */
export function buildNonOverlappingWindows(doors, passStart, passEnd, {
  style = 'commuter',
  isDoubleDeck = false,
  toiletEnd = 'none',
  sashColor = '#94a3b8'
} = {}) {
  const sortedDoors = [...(doors || [])].sort((a, b) => a.xPct - b.xPct);
  const boundaries = [passStart];
  for (const d of sortedDoors) {
    boundaries.push(d.xPct);
    boundaries.push(d.xPct + d.wPct);
  }
  boundaries.push(passEnd);

  const windows = [];
  const pad = 0.014;
  for (let i = 0; i < boundaries.length; i += 2) {
    const rawL = boundaries[i];
    const rawR = boundaries[i + 1];
    let bayL = rawL + pad;
    let bayR = rawR - pad;
    let bayW = bayR - bayL;
    if (bayW < 0.028) continue;

    // 端部のトイレ窓塞ぎ指定（狭い車端区画は全体、広い主客室では端0.075のみトイレ窓にし客室窓を残す）
    const isFirstBay = i === 0;
    const isLastBay = i + 2 >= boundaries.length;
    if ((toiletEnd === 'rear' && isLastBay) || (toiletEnd === 'front' && isFirstBay)) {
      if (bayW <= 0.14) {
        windows.push({ xPct: bayL + bayW * 0.25, wPct: Math.min(0.032, bayW * 0.5), yPct: 0.24, hPct: 0.22, frosted: true, sashColor });
        continue;
      }
      if (toiletEnd === 'rear') {
        windows.push({ xPct: bayR - 0.048, wPct: 0.028, yPct: 0.24, hPct: 0.22, frosted: true, sashColor });
        bayR -= 0.075;
      } else {
        windows.push({ xPct: bayL + 0.020, wPct: 0.028, yPct: 0.24, hPct: 0.22, frosted: true, sashColor });
        bayL += 0.075;
      }
      bayW = bayR - bayL;
      if (bayW < 0.028) continue;
    }

    if (isDoubleDeck) {
      const cols = Math.max(2, Math.floor(bayW / 0.048));
      const unit = bayW / cols;
      const pw = Math.max(0.022, unit - 0.01);
      for (let k = 0; k < cols; k++) {
        const wx = bayL + k * unit + (unit - pw) * 0.5;
        windows.push({ xPct: wx, wPct: pw, yPct: 0.14, hPct: 0.24, sashColor });
        windows.push({ xPct: wx, wPct: pw, yPct: 0.56, hPct: 0.24, sashColor });
      }
      continue;
    }

    if (style === 'bullet' || style === 'express') {
      const pitch = style === 'bullet' ? 0.042 : 0.056;
      const cols = Math.max(1, Math.floor(bayW / pitch));
      const unit = bayW / cols;
      const pw = Math.max(0.024, unit - 0.012);
      for (let k = 0; k < cols; k++) {
        windows.push({
          xPct: bayL + k * unit + (unit - pw) * 0.5,
          wPct: pw,
          yPct: style === 'bullet' ? 0.26 : 0.20,
          hPct: style === 'bullet' ? 0.26 : 0.34,
          sashColor
        });
      }
    } else if (style === 'loco') {
      // 機関車は中央側面に点検窓・採光窓＋通風ルーバー
      const cols = Math.min(4, Math.max(2, Math.floor(bayW / 0.12)));
      const unit = bayW / cols;
      for (let k = 0; k < cols; k++) {
        const wx = bayL + k * unit + unit * 0.18;
        if (k % 2 === 1) {
          windows.push({ xPct: wx, wPct: unit * 0.55, yPct: 0.24, hPct: 0.28, louver: true, sashColor });
        } else {
          windows.push({ xPct: wx, wPct: unit * 0.45, yPct: 0.22, hPct: 0.26, sashColor });
        }
      }
    } else {
      // 通勤・近郊形：中間広ギャップは2〜3分割、車端狭ギャップは1〜2枚窓
      const panes = bayW >= 0.145 ? 2 : (bayW >= 0.095 ? 2 : 1);
      const pillar = 0.008;
      const pw = (bayW - pillar * (panes - 1)) / panes;
      for (let k = 0; k < panes; k++) {
        windows.push({
          xPct: bayL + k * (pw + pillar),
          wPct: pw,
          yPct: 0.19,
          hPct: 0.34,
          splitBar: style === 'suburban',
          sashColor
        });
      }
    }
  }
  return windows;
}

/** 指定座標の窓が扉と重なっていないか検証し、重なる窓を除去・回避する */
export function sanitizeWindowsAgainstDoors(windows = [], doors = []) {
  const margin = 0.004;
  return (windows || []).filter((w) => {
    const wl = w.xPct ?? 0;
    const wr = wl + (w.wPct ?? 0.04);
    return !(doors || []).some((d) => {
      const dl = (d.xPct ?? 0) - margin;
      const dr = (d.xPct ?? 0) + (d.wPct ?? 0.05) + margin;
      return wl < dr && wr > dl;
    });
  });
}

/** 1両分の側面スペックを680×184 PNG DataURLに描画（facing==='right'時は車体全体を左右対称反転） */
export function renderSideDiagramToDataUrl(spec, sideLabel, carLabel) {
  const W = 680;
  const H = 184;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const flipR = spec.facing === 'right';

  const bx = 28;
  const by = 52;
  const bw = W - 56;
  const bh = 88;
  // 論理座標 (0=先頭側 .. 1=後位側) を画面X座標へ変換
  const mapRect = (xPct, wPct) => {
    const w = Math.max(2, Math.round(wPct * bw));
    const x = flipR
      ? bx + bw - Math.round((xPct + wPct) * bw)
      : bx + Math.round(xPct * bw);
    return { x, w };
  };
  const mapPointX = (xPct) => flipR ? (bx + bw - Math.round(xPct * bw)) : (bx + Math.round(xPct * bw));

  // 背景とヘッダ
  ctx.fillStyle = '#141821';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = sideLabel.includes('海') ? '#1d4ed8' : '#15803d';
  ctx.fillRect(10, 8, 58, 20);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(sideLabel, 17, 22);

  ctx.fillStyle = '#e5e7eb';
  ctx.font = 'bold 12px sans-serif';
  const dirText = flipR ? '← 後位 ｜ 先頭(前) →' : '← 先頭(前) ｜ 後位 →';
  ctx.fillText(`${carLabel}   ${dirText}`, 76, 22);

  // 屋根と屋根上機器
  ctx.fillStyle = spec.roofColor || '#7a8088';
  ctx.fillRect(bx, by - 9, bw, 9);

  (spec.roofEquip || []).forEach((eq) => {
    const ex = mapPointX(eq.xPct ?? 0.5);
    const ew = Math.max(18, Math.round((eq.wPct ?? 0.08) * bw));
    if (eq.type === 'panto') {
      ctx.strokeStyle = '#f3f4f6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex - Math.round(ew * 0.35), by - 9);
      ctx.lineTo(ex, by - 23);
      ctx.lineTo(ex + Math.round(ew * 0.35), by - 9);
      ctx.moveTo(ex - Math.round(ew * 0.45), by - 23);
      ctx.lineTo(ex + Math.round(ew * 0.45), by - 23);
      ctx.stroke();
    } else if (eq.type === 'antenna') {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(ex - 3, by - 14, 6, 5);
    } else {
      ctx.fillStyle = eq.color || '#b4bcc6';
      ctx.fillRect(ex - Math.round(ew / 2), by - 16, ew, 7);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.strokeRect(ex - Math.round(ew / 2), by - 16, ew, 7);
    }
  });

  // 車体本体
  ctx.fillStyle = spec.bodyColor || '#c8ced4';
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bx, by, bw, bh);

  // 帯・ツートン塗装
  (spec.stripes || []).forEach((st) => {
    const sx = st.xPct !== undefined ? mapRect(st.xPct, st.wPct ?? 1).x : bx;
    const sw = st.wPct !== undefined ? mapRect(st.xPct ?? 0, st.wPct).w : bw;
    const sy = by + Math.round((st.yPct ?? 0.55) * bh);
    const sh = Math.max(3, Math.round((st.hPct ?? 0.12) * bh));
    ctx.fillStyle = st.color || '#f15a22';
    ctx.fillRect(sx, sy, sw, sh);
  });

  // 先頭運転台表現 (cabEnd: 'front' | 'rear' | 'both' | 'none')
  const drawCabNose = (atFront) => {
    const cxPct = atFront ? 0.0 : 0.925;
    const { x, w } = mapRect(cxPct, 0.075);
    const noseLeft = (atFront && !flipR) || (!atFront && flipR);
    // 乗務員扉 + 乗務員窓
    const crewDoor = mapRect(atFront ? 0.056 : 0.914, 0.030);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(crewDoor.x, by + 10, crewDoor.w, bh - 12);
    ctx.strokeStyle = '#1e293b';
    ctx.strokeRect(crewDoor.x, by + 10, crewDoor.w, bh - 12);
    const crewWin = mapRect(atFront ? 0.022 : 0.946, 0.032);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(crewWin.x, by + 17, crewWin.w, 26);
    // 前面ガラス・前照灯・スカート
    const frontX = noseLeft ? x : x + w - 8;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(frontX, by + 14, 8, 28);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(frontX + 2, by + bh - 18, 5, 5);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(frontX - (noseLeft ? 2 : 0), by + bh, 12, 12);
  };
  if (spec.cabEnd === 'front' || spec.cabEnd === 'both') drawCabNose(true);
  if (spec.cabEnd === 'rear' || spec.cabEnd === 'both') drawCabNose(false);

  // 貫通幌 (非運転台側端)
  if (spec.cabEnd !== 'front' && spec.cabEnd !== 'both') {
    const g = mapRect(0, 0.014);
    ctx.fillStyle = '#334155';
    ctx.fillRect(g.x - (flipR ? 0 : 4), by + 10, g.w + 2, bh - 14);
  }
  if (spec.cabEnd !== 'rear' && spec.cabEnd !== 'both') {
    const g = mapRect(0.986, 0.014);
    ctx.fillStyle = '#334155';
    ctx.fillRect(g.x + (flipR ? -2 : 2), by + 10, g.w + 2, bh - 14);
  }

  // 窓描画（扉と非重複）
  const cleanWins = sanitizeWindowsAgainstDoors(spec.windows, spec.doors);
  cleanWins.forEach((win) => {
    const { x, w } = mapRect(win.xPct ?? 0.1, win.wPct ?? 0.06);
    const wy = by + Math.round((win.yPct ?? 0.19) * bh);
    const wh = Math.max(10, Math.round((win.hPct ?? 0.34) * bh));
    ctx.fillStyle = win.frosted ? '#cbd5e1' : '#283446';
    ctx.fillRect(x, wy, w, wh);
    ctx.strokeStyle = win.sashColor || '#94a3b8';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, wy, w, wh);
    if (win.splitBar) {
      ctx.fillStyle = win.sashColor || '#cbd5e1';
      ctx.fillRect(x + 1, wy + Math.round(wh * 0.45), w - 2, 2);
    }
    if (win.louver) {
      ctx.fillStyle = '#64748b';
      for (let ly = wy + 3; ly < wy + wh - 2; ly += 4) ctx.fillRect(x + 2, ly, w - 4, 2);
    }
  });

  // 扉描画
  (spec.doors || []).forEach((door) => {
    const { x, w } = mapRect(door.xPct ?? 0.2, door.wPct ?? 0.055);
    ctx.fillStyle = door.color || '#a4adb8';
    ctx.fillRect(x, by + 6, w, bh - 6);
    ctx.strokeStyle = '#1e293b';
    ctx.strokeRect(x, by + 6, w, bh - 6);
    ctx.fillStyle = '#283446';
    const paneW = Math.max(4, Math.floor((w - 8) / 2));
    ctx.fillRect(x + 3, by + 13, paneW, Math.round(bh * 0.34));
    ctx.fillRect(x + w - 3 - paneW, by + 13, paneW, Math.round(bh * 0.34));
  });

  // 側面LED表示器・ステッカー差別化（海側/山側差）
  (spec.badges || []).forEach((bg) => {
    const { x, w } = mapRect(bg.xPct, bg.wPct);
    const ly = by + Math.round((bg.yPct ?? 0.10) * bh);
    ctx.fillStyle = bg.color || '#111827';
    ctx.fillRect(x, ly, Math.max(8, w), Math.max(4, Math.round((bg.hPct ?? 0.06) * bh)));
  });

  // 台車＆床下機器（車両役割別＆海/山別）
  ctx.fillStyle = '#0b101b';
  ctx.fillRect(bx + 26, by + bh, 72, 16);
  ctx.fillRect(bx + bw - 98, by + bh, 72, 16);
  (spec.underfloorBoxes || [{ xPct: 0.25, wPct: 0.14 }, { xPct: 0.46, wPct: 0.18 }, { xPct: 0.68, wPct: 0.09 }]).forEach((ub) => {
    const { x, w } = mapRect(ub.xPct, ub.wPct);
    ctx.fillStyle = ub.color || '#1e293b';
    ctx.fillRect(x, by + bh, w, ub.hPx || 12);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, by + bh, w, ub.hPx || 12);
  });

  ctx.fillStyle = '#fde68a';
  ctx.font = '11px sans-serif';
  ctx.fillText(String(spec.featuresText || '').slice(0, 74), 14, H - 8);
  return c.toDataURL('image/png');
}
