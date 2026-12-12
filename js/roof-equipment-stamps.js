// 12 × (4*length) の平面マップへ配置できるクーラーおよび一般屋上機器スタンプ定義

function buildUnitCoolerCells(cyOffset = 0, height = 120) {
  const cells = [];
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const corner = Math.abs(dx) === 2 && Math.abs(dy) === 2;
      if (corner) continue;
      const grille = Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (dx === 0 || dy === 0);
      const edge = Math.abs(dx) === 2 || Math.abs(dy) === 2;
      cells.push({
        dx,
        dy: dy + cyOffset,
        h: edge ? Math.round(height * 0.85) : height,
        color: grille ? '#7A828A' : '#CED4DA'
      });
    }
  }
  return cells;
}

export const ROOF_EQUIPMENT_STAMPS = [
  {
    id: 'cooler_central',
    label: '集中式クーラー (AU75風・標準)',
    buildCells() {
      const cells = [];
      for (let dy = -5; dy <= 5; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const edge = Math.abs(dx) === 4 || Math.abs(dy) === 5;
          const grille = !edge && Math.abs(dx) <= 2 && (Math.abs(dy) >= 1 && Math.abs(dy) <= 3);
          cells.push({ dx, dy, h: edge ? 110 : 145, color: grille ? '#7E868E' : '#D0D6DC' });
        }
      }
      return cells;
    }
  },
  {
    id: 'cooler_au720',
    label: '薄型集中式 (AU720/通勤新車風)',
    buildCells() {
      const cells = [];
      for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const endSlope = Math.abs(dy) >= 5;
          const sideEdge = Math.abs(dx) === 4;
          const fan1 = (dx * dx + (dy + 2) * (dy + 2)) <= 3;
          const fan2 = (dx * dx + (dy - 2) * (dy - 2)) <= 3;
          const h = endSlope ? 72 : (sideEdge ? 92 : ((fan1 || fan2) ? 98 : 114));
          const color = (fan1 || fan2) ? '#6E767E' : (endSlope ? '#B8C0C8' : '#DCE2E8');
          cells.push({ dx, dy, h, color });
        }
      }
      return cells;
    }
  },
  {
    id: 'cooler_au712',
    label: '集中式ツインファン (AU712/205系風)',
    buildCells() {
      const cells = [];
      for (let dy = -5; dy <= 5; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const edge = Math.abs(dx) === 4 || Math.abs(dy) === 5;
          const fanA = Math.abs(dx) <= 2 && Math.abs(dy + 2) <= 1;
          const fanB = Math.abs(dx) <= 2 && Math.abs(dy - 2) <= 1;
          const h = edge ? 118 : ((fanA || fanB) ? 122 : 148);
          const color = (fanA || fanB) ? '#687078' : (edge ? '#B6BEC6' : '#D2D8DE');
          cells.push({ dx, dy, h, color });
        }
      }
      return cells;
    }
  },
  {
    id: 'cooler_private_slim',
    label: '私鉄・新型スリム集中式 (3連排気)',
    buildCells() {
      const cells = [];
      for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const tip = Math.abs(dy) >= 5;
          const slit = !tip && Math.abs(dx) <= 1 && (dy === 0 || Math.abs(dy) === 3);
          const h = tip ? 82 : (Math.abs(dx) === 3 ? 112 : 130);
          const color = slit ? '#747C84' : (tip ? '#BFC7CF' : '#DCE2E8');
          cells.push({ dx, dy, h, color });
        }
      }
      return cells;
    }
  },
  {
    id: 'cooler_unit',
    label: '分散式クーラー (AU13風・1基)',
    buildCells() {
      return buildUnitCoolerCells(0, 120);
    }
  },
  {
    id: 'cooler_unit_pair',
    label: '分散式クーラー (2基セット)',
    buildCells() {
      return [...buildUnitCoolerCells(-4, 120), ...buildUnitCoolerCells(4, 120)];
    }
  },
  {
    id: 'cooler_unit_4set',
    label: '分散式クーラー (1両4基一括)',
    buildCells() {
      return [
        ...buildUnitCoolerCells(-11, 120),
        ...buildUnitCoolerCells(-4, 120),
        ...buildUnitCoolerCells(4, 120),
        ...buildUnitCoolerCells(11, 120)
      ];
    }
  },
  {
    id: 'cooler_mushroom',
    label: 'きのこ型分散クーラー (AU12/特急風)',
    buildCells() {
      const cells = [];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const r2 = dx * dx + dy * dy;
          if (r2 > 5) continue;
          const h = r2 <= 1 ? 156 : 112;
          const slit = (dx === 0 || dy === 0) && r2 === 1;
          cells.push({ dx, dy, h, color: slit ? '#7E868E' : (r2 === 0 ? '#E4EAF0' : '#CBD2DA') });
        }
      }
      return cells;
    }
  },
  {
    id: 'cooler_streamlined',
    label: '流線形一体カバー型 (特急・新幹線風)',
    buildCells() {
      const cells = [];
      for (let dy = -7; dy <= 7; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const ady = Math.abs(dy);
          const adx = Math.abs(dx);
          if (ady >= 6 && adx >= 3) continue;
          let h = 148;
          if (ady >= 6) h = 66;
          else if (ady >= 5) h = 104;
          else if (adx === 4) h = 112;
          const vent = ady <= 4 && adx <= 1;
          cells.push({ dx, dy, h, color: vent ? '#9EA6AE' : '#DCE2E8' });
        }
      }
      return cells;
    }
  },
  {
    id: 'ventilator',
    label: '押込型ベンチレータ',
    buildCells() {
      const cells = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          cells.push({ dx, dy, h: 85, color: '#AAB2BA' });
        }
      }
      return cells;
    }
  },
  {
    id: 'ventilator_globe',
    label: 'グローブ型ベンチレータ (丸形)',
    buildCells() {
      const cells = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const r2 = dx * dx + dy * dy;
          if (r2 > 2) continue;
          cells.push({ dx, dy, h: r2 === 0 ? 115 : 88, color: r2 === 0 ? '#CFD6DC' : '#9AA2AA' });
        }
      }
      return cells;
    }
  },
  {
    id: 'resistor',
    label: '屋上抵抗器箱',
    buildCells() {
      const cells = [];
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const slit = (dy % 2 === 0) && Math.abs(dx) <= 2;
          cells.push({ dx, dy, h: 105, color: slit ? '#50565E' : '#808890' });
        }
      }
      return cells;
    }
  },
  {
    id: 'antenna',
    label: '列車無線アンテナ',
    buildCells() {
      return [
        { dx: 0, dy: 0, h: 160, color: '#EAEFF4' },
        { dx: -1, dy: 0, h: 75, color: '#9098A2' },
        { dx: 1, dy: 0, h: 75, color: '#9098A2' }
      ];
    }
  },
  {
    id: 'fuse_box',
    label: '高圧ヒューズ/避雷器',
    buildCells() {
      const cells = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          cells.push({ dx, dy, h: 90, color: (dx === 0 && dy === 0) ? '#EEF2F6' : '#646C74' });
        }
      }
      return cells;
    }
  },
  {
    id: 'runboard',
    label: 'ランボード (片側縦7セル)',
    buildCells() {
      const cells = [];
      for (let dy = -3; dy <= 3; dy++) {
        cells.push({ dx: 0, dy, h: 55, color: '#949CA4' });
      }
      return cells;
    }
  }
];
