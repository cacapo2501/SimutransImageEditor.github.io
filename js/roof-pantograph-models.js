// 実車資料に基づくパンタグラフ6形式・台枠・新幹線流線型カバー・集電舟の3Dジオメトリ生成モジュール

// 集電舟（すり板＋両端ホーン）を追加（陰影なし noShade: true）
export function addCollectorShoe(segs, ptPx, du, lv, z, cShoe, cFrmHi, wShoe, wRod, hScale, isDouble = false) {
  const halfShoe = du * 0.88;
  const hornOut = du * 1.06;
  const hornDrop = 0.22 * hScale;
  if (isDouble) {
    // 2本すり板（PS16 / PS33 / 新幹線系）を極細でオフセット配置
    const dv = 0.010;
    segs.push({ p0: ptPx(-halfShoe, lv - dv, z), p1: ptPx(halfShoe, lv - dv, z), rgb: cShoe, width: wShoe * 0.78, noShade: true });
    segs.push({ p0: ptPx(-halfShoe, lv + dv, z), p1: ptPx(halfShoe, lv + dv, z), rgb: cShoe, width: wShoe * 0.78, noShade: true });
  } else {
    segs.push({ p0: ptPx(-halfShoe, lv, z), p1: ptPx(halfShoe, lv, z), rgb: cShoe, width: wShoe, noShade: true });
  }
  // 両端の下向きホーン（架線引っかけ防止）
  segs.push({ p0: ptPx(-halfShoe, lv, z), p1: ptPx(-hornOut, lv, z - hornDrop), rgb: cFrmHi, width: wRod, noShade: true });
  segs.push({ p0: ptPx(halfShoe, lv, z), p1: ptPx(hornOut, lv, z - hornDrop), rgb: cFrmHi, width: wRod, noShade: true });
}

// 在来線タイプ台座：実車に準じた台枠(矩形4点/三角3点)＋碍子台・磁器碍子＋主ばね・空気シリンダ
export function buildStandardBaseFrame(segs, ptPx, {
  isTriangular, du, baseHalfV, zGroundPx, zRootPx, cBase, cIns, wBase, wIns, hScale = 1.0
}) {
  const bw = du * 0.58;
  const bl = baseHalfV * 1.05;
  const insPts = isTriangular
    ? [[0.0, bl * 0.85], [-bw, -bl * 0.85], [bw, -bl * 0.85]]
    : [[-bw, -bl], [bw, -bl], [-bw, bl], [bw, bl]];
  const zInsBot = zGroundPx;
  const zStandTop = zGroundPx + (zRootPx - zGroundPx) * 0.35;

  // 屋根面の碍子台＋笠状支持碍子（下部を太く・上部を細くして碍子感を出す）
  for (const [iu, iv] of insPts) {
    segs.push({ p0: ptPx(iu, iv, zInsBot), p1: ptPx(iu, iv, zStandTop), rgb: cBase, width: wIns * 1.32 });
    segs.push({ p0: ptPx(iu, iv, zStandTop), p1: ptPx(iu, iv, zRootPx), rgb: cIns, width: wIns * 0.96 });
  }

  // 上部の台枠（4辺または3辺のオープンフレーム）
  if (isTriangular) {
    const pF = ptPx(0.0, bl * 0.85, zRootPx);
    const pRL = ptPx(-bw, -bl * 0.85, zRootPx);
    const pRR = ptPx(bw, -bl * 0.85, zRootPx);
    segs.push(
      { p0: pRL, p1: pRR, rgb: cBase, width: wBase },
      { p0: pRL, p1: pF, rgb: cBase, width: wBase },
      { p0: pRR, p1: pF, rgb: cBase, width: wBase }
    );
  } else {
    const fL = ptPx(-bw, bl, zRootPx);
    const fR = ptPx(bw, bl, zRootPx);
    const rL = ptPx(-bw, -bl, zRootPx);
    const rR = ptPx(bw, -bl, zRootPx);
    segs.push(
      { p0: fL, p1: fR, rgb: cBase, width: wBase },
      { p0: rL, p1: rR, rgb: cBase, width: wBase },
      { p0: fL, p1: rL, rgb: cBase, width: wBase },
      { p0: fR, p1: rR, rgb: cBase, width: wBase }
    );
  }

  // 台枠内側の主ばね／下降空気シリンダ（長手方向の中央機構）
  const cylLen = bl * 0.62;
  const cylZ = zRootPx - 0.04 * hScale;
  segs.push(
    { p0: ptPx(-bw * 0.30, -cylLen, cylZ), p1: ptPx(-bw * 0.30, cylLen * 0.45, cylZ), rgb: cBase, width: wBase * 1.25 },
    { p0: ptPx(bw * 0.28, -cylLen * 0.55, cylZ), p1: ptPx(bw * 0.28, cylLen * 0.55, cylZ), rgb: cBase, width: wBase * 1.15 }
  );
}

// 新幹線タイプ台座（PS207/PS208系）：小型流線型台枠カバー＋翼断面低騒音碍子＋接地レール（平らな板を避けた立体形状）
export function buildShinkansenCoverBase(segs, quads, worldPt, {
  isTriangular, du, baseHalfV, zGroundPx, scale, hScale, is128, cBase, cIns, wIns, wBase, facing = 1
}) {
  const s = Math.max(0.75, Math.min(1.25, scale));
  const f = facing === -1 ? -1 : 1;
  const zRoof = zGroundPx;
  const shroudH = (is128 ? 1.25 : 0.90) * s;
  const zShroudTop = zRoof + shroudH;
  const zRidge = zShroudTop + (is128 ? 0.30 : 0.20) * s;

  // 台座全体の接地フットプリント（細い金属台座フレーム＋低騒音碍子台）
  const fw = du * 0.66;
  const fl = baseHalfV * 1.28;
  const insPts = isTriangular
    ? [[0.0, fl * 0.72 * f], [-fw * 0.85, -fl * 0.70 * f], [fw * 0.85, -fl * 0.70 * f]]
    : [[-fw * 0.82, -fl * 0.72], [fw * 0.82, -fl * 0.72], [-fw * 0.82, fl * 0.72], [fw * 0.82, fl * 0.72]];

  // 流線型の小型台枠カバー（中央に寄せた低背カウル：前後に大きく傾斜したウェッジ形状）
  const cwB = du * 0.56;
  const clB = baseHalfV * 1.32;
  const cwT = du * 0.36;
  const clT = baseHalfV * 0.52;
  const vShift = -baseHalfV * 0.16 * f; // 根元・主ばね側へわずかに寄せた空力カウル

  const b0 = worldPt(-cwB, -clB + vShift, zRoof);
  const b1 = worldPt(cwB, -clB + vShift, zRoof);
  const b2 = worldPt(cwB, clB + vShift, zRoof);
  const b3 = worldPt(-cwB, clB + vShift, zRoof);
  const m0 = worldPt(-cwT, -clT + vShift, zShroudTop);
  const m1 = worldPt(cwT, -clT + vShift, zShroudTop);
  const m2 = worldPt(cwT, clT + vShift, zShroudTop);
  const m3 = worldPt(-cwT, clT + vShift, zShroudTop);
  const r0 = worldPt(0.0, -clT * 0.65 + vShift, zRidge);
  const r1 = worldPt(0.0, clT * 0.65 + vShift, zRidge);

  // 傾斜スロープ＋側壁スカートのカウル（天面は平らな板ではなく山形の空力リッジ）
  quads.push(
    { pts: [m0, r0, r1, m3], rgb: cBase, face: 'top' },
    { pts: [r0, m1, m2, r1], rgb: cBase, face: 'top' },
    { pts: [b3, b2, m2, m3], rgb: cBase, face: 'front' },
    { pts: [b0, b1, m1, m0], rgb: cBase, face: 'back' },
    { pts: [b1, b2, m2, m1], rgb: cBase, face: 'right' },
    { pts: [b0, b3, m3, m0], rgb: cBase, face: 'left' }
  );

  // 屋根上に固定される低騒音碍子（翼断面・テーパー柱）と台枠支持脚
  const zInsTop = zShroudTop + (is128 ? 0.55 : 0.36) * hScale;
  for (const [iu, iv] of insPts) {
    // 碍子基部スカート＋本体（テーパー）
    segs.push({ p0: worldPt(iu, iv, zRoof), p1: worldPt(iu, iv, zRoof + shroudH * 0.45), rgb: cBase, width: wIns * 1.45 });
    segs.push({ p0: worldPt(iu, iv, zRoof + shroudH * 0.45), p1: worldPt(iu, iv, zInsTop), rgb: cIns, width: wIns * 1.05 });
  }
  // 碍子頭部を結ぶ細い台枠サポートバー（カウルから独立した支持骨格を表現）
  if (isTriangular) {
    const [p0, p1, p2] = insPts.map(([u, v]) => worldPt(u, v, zInsTop));
    segs.push(
      { p0: p1, p1: p2, rgb: cBase, width: wBase },
      { p0: p1, p1: p0, rgb: cBase, width: wBase },
      { p0: p2, p1: p0, rgb: cBase, width: wBase }
    );
  } else {
    const [p0, p1, p2, p3] = insPts.map(([u, v]) => worldPt(u, v, zInsTop));
    segs.push(
      { p0, p1, rgb: cBase, width: wBase },
      { p0: p2, p1: p3, rgb: cBase, width: wBase },
      { p0, p1: p2, rgb: cBase, width: wBase },
      { p0: p1, p1: p3, rgb: cBase, width: wBase }
    );
  }
  return zInsTop;
}

// 1. 菱形 (PS16系): 台枠前後軸から伸びる下枠・中関節・上枠・水平バー・舟支え・ホーン付き集電舟
export function buildDiamondPanto(segs, ptPx, ctx) {
  const { du, baseHalfV, zRootPx, zMid, zh, cFrm, cFrmHi, cShoe, wFrm, wRod, wShoe, hScale, raised } = ctx;
  const pivotV = baseHalfV * 0.42;
  const midV = baseHalfV * (raised ? 1.18 : 1.38);
  const topV = baseHalfV * 0.14;
  const suL = -0.54 * du;
  const suR = 0.54 * du;
  const uMid = 0.60 * du;
  const uTop = 0.48 * du;

  for (const [su, sm, st] of [[suL, -uMid, -uTop], [suR, uMid, uTop]]) {
    // 下枠（前後2本）
    segs.push({ p0: ptPx(su, -pivotV, zRootPx), p1: ptPx(sm, -midV, zMid), rgb: cFrm, width: wFrm });
    segs.push({ p0: ptPx(su, pivotV, zRootPx), p1: ptPx(sm, midV, zMid), rgb: cFrm, width: wFrm });
    // 上枠（前後2本）
    segs.push({ p0: ptPx(sm, -midV, zMid), p1: ptPx(st, -topV, zh), rgb: cFrmHi, width: wFrm * 0.92 });
    segs.push({ p0: ptPx(sm, midV, zMid), p1: ptPx(st, topV, zh), rgb: cFrmHi, width: wFrm * 0.92 });
  }
  // 前後の中関節横管＋下枠横軸（剛性補強）
  segs.push({ p0: ptPx(-uMid, -midV, zMid), p1: ptPx(uMid, -midV, zMid), rgb: cFrm, width: wRod });
  segs.push({ p0: ptPx(-uMid, midV, zMid), p1: ptPx(uMid, midV, zMid), rgb: cFrm, width: wRod });
  // 上枠中央の斜め釣合補助（上昇時のみ視認性よく配置）
  if (raised) {
    segs.push({ p0: ptPx(suL, 0.0, zRootPx), p1: ptPx(uMid, midV * 0.85, zMid), rgb: cFrm, width: wRod * 0.85 });
  }
  addCollectorShoe(segs, ptPx, du, 0.0, zh, cShoe, cFrmHi, wShoe, wRod, hScale, true);
}

// 2. 下枠交差 (PS22系): 省スペース台枠上で下枠がX字交差＋釣合棒＋上枠絞り込み
export function buildCrossPanto(segs, ptPx, ctx) {
  const { du, baseHalfV, zRootPx, zMid, zh, cFrm, cFrmHi, cShoe, wFrm, wRod, wShoe, hScale, raised } = ctx;
  const pivotV = baseHalfV * 0.62;
  const crossV = baseHalfV * (raised ? 0.95 : 1.15);
  const uBase = 0.50 * du;
  const uMid = 0.54 * du;
  const uTop = 0.44 * du;

  for (const [sb, sm, st] of [[-uBase, -uMid, -uTop], [uBase, uMid, uTop]]) {
    // X字交差する下枠（前支点→後中関節、後支点→前中関節）
    segs.push({ p0: ptPx(sb, -pivotV, zRootPx), p1: ptPx(sm, crossV, zMid), rgb: cFrm, width: wFrm });
    segs.push({ p0: ptPx(sb, pivotV, zRootPx), p1: ptPx(sm, -crossV, zMid), rgb: cFrm, width: wFrm });
    // 上枠（中関節→舟支えへ絞り込み）
    segs.push({ p0: ptPx(sm, -crossV, zMid), p1: ptPx(st, 0.0, zh), rgb: cFrmHi, width: wFrm * 0.92 });
    segs.push({ p0: ptPx(sm, crossV, zMid), p1: ptPx(st, 0.0, zh), rgb: cFrmHi, width: wFrm * 0.92 });
  }
  // 交差部センター軸＋釣合棒（平行リンク）
  const zCross = (zRootPx + zMid) * 0.5;
  segs.push({ p0: ptPx(-uBase * 1.02, 0.0, zCross), p1: ptPx(uBase * 1.02, 0.0, zCross), rgb: cFrm, width: wRod });
  segs.push({ p0: ptPx(-uMid, -crossV, zMid), p1: ptPx(uMid, -crossV, zMid), rgb: cFrmHi, width: wRod * 0.9 });
  segs.push({ p0: ptPx(-uMid, crossV, zMid), p1: ptPx(uMid, crossV, zMid), rgb: cFrmHi, width: wRod * 0.9 });
  addCollectorShoe(segs, ptPx, du, 0.0, zh, cShoe, cFrmHi, wShoe, wRod, hScale, true);
}

// 3. Z型 (路面電車・機関車系): 明確なZ字折り返し＋平行リンク釣合棒＋前後横管
export function buildZTypePanto(segs, ptPx, ctx) {
  const { du, baseHalfV, zRootPx, zMid, zh, cFrm, cFrmHi, cShoe, wFrm, wRod, wShoe, hScale } = ctx;
  const vBase = -baseHalfV * 0.88;
  const vKnee = baseHalfV * 0.98;
  const vTop = -baseHalfV * 0.42;
  const uArm = 0.44 * du;
  const dzRod = 0.24 * hScale;

  for (const su of [-uArm, uArm]) {
    segs.push({ p0: ptPx(su, vBase, zRootPx), p1: ptPx(su, vKnee, zMid), rgb: cFrm, width: wFrm });
    segs.push({ p0: ptPx(su, vKnee, zMid), p1: ptPx(su, vTop, zh), rgb: cFrmHi, width: wFrm * 0.92 });
  }
  // 平行リンク用釣合棒（下枠の横・下に平行配置）
  segs.push({ p0: ptPx(-uArm * 0.45, vBase, zRootPx + dzRod), p1: ptPx(-uArm * 0.45, vKnee, zMid + dzRod * 0.6), rgb: cFrm, width: wRod * 0.85 });
  // 膝部クロスバー＋舟支えバー
  segs.push({ p0: ptPx(-uArm, vKnee, zMid), p1: ptPx(uArm, vKnee, zMid), rgb: cFrm, width: wRod });
  segs.push({ p0: ptPx(-uArm, vTop, zh), p1: ptPx(uArm, vTop, zh), rgb: cFrmHi, width: wRod });
  addCollectorShoe(segs, ptPx, du, vTop, zh, cShoe, cFrmHi, wShoe, wRod, hScale, false);
}

// 4. ビューゲル (弓形): 3分割アーチ状の双枠アーム＋補強横棒＋弓形集電舟
export function buildBowPanto(segs, ptPx, ctx) {
  const { du, baseHalfV, zRootPx, zh, cFrm, cFrmHi, cShoe, wFrm, wRod, wShoe, hScale, raised } = ctx;
  const vHinge = -baseHalfV * 0.95;
  const vTop = baseHalfV * (raised ? 0.35 : 0.88);
  const vMid1 = vHinge + (vTop - vHinge) * 0.42;
  const vMid2 = vHinge + (vTop - vHinge) * 0.78;
  const z1 = zRootPx + (zh - zRootPx) * 0.56;
  const z2 = zRootPx + (zh - zRootPx) * 0.90;
  const u0 = 0.42 * du;
  const u1 = 0.52 * du;
  const u2 = 0.58 * du;

  for (const s of [-1, 1]) {
    segs.push(
      { p0: ptPx(s * u0, vHinge, zRootPx), p1: ptPx(s * u1, vMid1, z1), rgb: cFrm, width: wFrm },
      { p0: ptPx(s * u1, vMid1, z1), p1: ptPx(s * u2, vMid2, z2), rgb: cFrmHi, width: wFrm * 0.92 },
      { p0: ptPx(s * u2, vMid2, z2), p1: ptPx(s * u2, vTop, zh), rgb: cFrmHi, width: wFrm * 0.90 }
    );
  }
  // ビューゲル特有の補強クロスバー
  segs.push({ p0: ptPx(-u1, vMid1, z1), p1: ptPx(u1, vMid1, z1), rgb: cFrm, width: wRod });
  segs.push({ p0: ptPx(-u2, vMid2, z2), p1: ptPx(u2, vMid2, z2), rgb: cFrmHi, width: wRod * 0.88 });
  addCollectorShoe(segs, ptPx, du, vTop, zh, cShoe, cFrmHi, wShoe, wRod, hScale, false);
}

// 5. シングルアーム並列2本枠 (欧州/標準くの字): 2本下枠＋中関節横管＋釣合棒＋2本上枠＋舟
export function buildSingleArmPanto(segs, ptPx, ctx) {
  const { du, baseHalfV, zRootPx, zMid, zh, cFrm, cFrmHi, cShoe, wFrm, wRod, wShoe, hScale, raised } = ctx;
  const vBase = -baseHalfV * 0.95;
  const vElbow = baseHalfV * 1.02;
  const vTop = raised ? -baseHalfV * 0.16 : baseHalfV * 0.35;
  const uBase = 0.34 * du;
  const uElbow = 0.28 * du;
  const uTop = 0.42 * du;
  const dzRod = 0.22 * hScale;

  for (const s of [-1, 1]) {
    segs.push({ p0: ptPx(s * uBase, vBase, zRootPx), p1: ptPx(s * uElbow, vElbow, zMid), rgb: cFrm, width: wFrm });
    segs.push({ p0: ptPx(s * uElbow, vElbow, zMid), p1: ptPx(s * uTop, vTop, zh), rgb: cFrmHi, width: wFrm * 0.90 });
  }
  // 水平維持用の釣合棒（下枠の内側平行リンク）＋肘部横管
  segs.push({ p0: ptPx(0.0, vBase, zRootPx + dzRod), p1: ptPx(0.0, vElbow, zMid + dzRod * 0.5), rgb: cFrm, width: wRod * 0.85 });
  segs.push({ p0: ptPx(-uElbow, vElbow, zMid), p1: ptPx(uElbow, vElbow, zMid), rgb: cFrm, width: wRod });
  addCollectorShoe(segs, ptPx, du, vTop, zh, cShoe, cFrmHi, wShoe, wRod, hScale, true);
}

// 6. 日本式シングルアーム (PS33/PT7113/PS207系): 中央1本主下枠＋平行釣合棒＋Y字分岐2本上枠＋スタビライザ
export function buildSingleArmJpPanto(segs, ptPx, ctx) {
  const { du, baseHalfV, zRootPx, zh, cFrm, cFrmHi, cShoe, wFrm, wRod, wShoe, hScale, raised } = ctx;
  const vBase = -baseHalfV * 0.92;
  const vElbow = baseHalfV * 1.05;
  const vTop = raised ? -baseHalfV * 0.14 : baseHalfV * 0.20;
  const zJpMid = zRootPx + (zh - zRootPx) * (raised ? 0.54 : 0.48);
  const uForkRoot = 0.26 * du;
  const uTop = 0.50 * du;
  const dzRod = 0.24 * hScale;

  // 後部主軸の左右根元ヨー（V字で中央主アームへ集合）
  segs.push(
    { p0: ptPx(-uForkRoot, vBase, zRootPx), p1: ptPx(0.0, vBase + baseHalfV * 0.26, zRootPx + 0.12 * hScale), rgb: cFrm, width: wRod },
    { p0: ptPx(uForkRoot, vBase, zRootPx), p1: ptPx(0.0, vBase + baseHalfV * 0.26, zRootPx + 0.12 * hScale), rgb: cFrm, width: wRod }
  );
  // 中央1本の主下枠＋平行配置の釣合棒（バランスロッド）
  segs.push({ p0: ptPx(0.0, vBase, zRootPx), p1: ptPx(0.0, vElbow, zJpMid), rgb: cFrm, width: wFrm * 1.16 });
  segs.push({ p0: ptPx(0.14 * du, vBase, zRootPx + dzRod), p1: ptPx(0.14 * du, vElbow, zJpMid + dzRod * 0.45), rgb: cFrm, width: wRod * 0.80 });
  // 肘関節から左右の舟支えへY字分岐する上枠＋中間クロスバー
  segs.push(
    { p0: ptPx(0.0, vElbow, zJpMid), p1: ptPx(-uTop, vTop, zh), rgb: cFrmHi, width: wFrm * 0.88 },
    { p0: ptPx(0.0, vElbow, zJpMid), p1: ptPx(uTop, vTop, zh), rgb: cFrmHi, width: wFrm * 0.88 },
    { p0: ptPx(-uTop * 0.52, (vElbow + vTop) * 0.5, (zJpMid + zh) * 0.5), p1: ptPx(uTop * 0.52, (vElbow + vTop) * 0.5, (zJpMid + zh) * 0.5), rgb: cFrmHi, width: wRod * 0.80 }
  );
  addCollectorShoe(segs, ptPx, du, vTop, zh, cShoe, cFrmHi, wShoe, wRod, hScale, true);
}
