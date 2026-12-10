/* 谷地工坊 Agent 复刻 —— 本地规划器
   读地图、拟计划、拆阶段；不联网也能跑完整流程。 */
(function () {
  const W = World.W;
  const H = World.H;
  const T = World.T;

  const ZONE = {
    house: { label: '住宅区', color: '#C97B5A' },
    dock: { label: '木栈道', color: '#5A9BC4' },
    grove: { label: '松林', color: '#6BA05A' },
    field: { label: '农田', color: '#A8B84E' },
    water: { label: '水系', color: '#66B6D6' },
    path: { label: '小径', color: '#C2A05E' },
    plaza: { label: '广场', color: '#B99A6A' },
    clear: { label: '清空范围', color: '#B0745C' },
  };

  const CN = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 几: 3, 半: 1 };

  function numOf(text, fallback) {
    const m = text.match(/(\d+)/);
    if (m) return Math.max(1, Math.min(12, parseInt(m[1], 10)));
    const c = text.match(/([一二两三四五六七八九十几])\s*(个|座|间|栋|棵|片|排|条|盏|块)/);
    if (c) return CN[c[1]] || fallback;
    return fallback;
  }

  function has(text, words) {
    return words.some((w) => text.includes(w));
  }

  /* ---------- 选址 ---------- */

  function spotList(w, minGap) {
    const spots = [];
    const used = [];
    for (let y = 1; y < H - 2; y++) {
      for (let x = 1; x < W - 2; x++) {
        let ok = true;
        for (let dy = 0; dy < 2 && ok; dy++) {
          for (let dx = 0; dx < 2 && ok; dx++) {
            const i = World.at(w, x + dx, y + dy);
            if (i < 0) ok = false;
            else if (w.height[i] < 0 || w.type[i] === T.WATER) ok = false;
            else if (World.objectAt(w, x + dx, y + dy)) ok = false;
          }
        }
        if (!ok) continue;
        const z0 = w.height[World.idx(x, y)];
        if (z0 !== w.height[World.idx(x + 1, y)] || z0 !== w.height[World.idx(x, y + 1)] || z0 !== w.height[World.idx(x + 1, y + 1)]) continue;
        if (used.some((u) => Math.abs(u.x - x) < minGap && Math.abs(u.y - y) < minGap)) continue;
        used.push({ x, y });
        spots.push({ x, y, z: w.height[World.idx(x, y)] });
      }
    }
    return spots;
  }

  function pickShoreRun(w, count) {
    // 伸进水里的那几格：海面紧挨着陆地，适合铺木栈道
    const cells = [];
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (World.heightAt(w, x, y) >= 0) continue;
        let near = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (World.heightAt(w, x + dx, y + dy) >= 0) near = true;
        }
        if (near && y > 18) cells.push([x, y]);
      }
    }
    cells.sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const chosen = [];
    for (const c of cells) {
      if (chosen.every((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) <= 2)) chosen.push(c);
      if (chosen.length >= count) break;
    }
    return chosen.slice(0, count);
  }

  function freeCell(w, x, y) {
    const i = World.at(w, x, y);
    if (i < 0 || w.height[i] < 0 || w.type[i] === T.WATER) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (World.objectAt(w, x + dx, y + dy)) return false;
    return true;
  }

  function pickGrass(w, count, near) {
    const cells = [];
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = World.idx(x, y);
        if (w.height[i] < 0 || w.type[i] !== T.GRASS) continue;
        if (World.objectAt(w, x, y)) continue;
        if (w.height[i] !== (near ? near.z : w.height[i])) continue;
        let score = Math.random();
        if (near) score = -(Math.abs(x - near.x) + Math.abs(y - near.y)) + Math.random() * 2;
        cells.push({ x, y, score });
      }
    }
    cells.sort((a, b) => b.score - a.score);
    return cells.slice(0, count).map((c) => [c.x, c.y]);
  }

  function zoneOf(cells, tag) {
    if (!cells.length) return null;
    const xs = cells.map((c) => (Array.isArray(c) ? c[0] : c.x));
    const ys = cells.map((c) => (Array.isArray(c) ? c[1] : c.y));
    const x = Math.max(0, Math.min(...xs) - 1);
    const y = Math.max(0, Math.min(...ys) - 1);
    const x2 = Math.min(W, Math.max(...xs) + 2);
    const y2 = Math.min(H, Math.max(...ys) + 2);
    return { x, y, w: x2 - x, h: y2 - y, label: tag.label, color: tag.color };
  }

  function cluster(cells, radius) {
    if (!cells.length) return cells;
    const seed = cells[0];
    const sx = Array.isArray(seed) ? seed[0] : seed.x;
    const sy = Array.isArray(seed) ? seed[1] : seed.y;
    const out = cells.filter((c) => {
      const x = Array.isArray(c) ? c[0] : c.x;
      const y = Array.isArray(c) ? c[1] : c.y;
      return Math.abs(x - sx) + Math.abs(y - sy) <= radius;
    });
    return out.length >= 2 ? out : cells.slice(0, 2);
  }

  function readLine(w) {
    const s = World.stats(w);
    const shore = World.shoreCells(w).length;
    const spots = spotList(w, 3).length;
    return `先看了一遍地图：陆地 ${s.land} 格、可用岸线 ${shore} 格，村里还有 ${spots} 处 2×2 空地。`;
  }

  /* ---------- 计划模板 ---------- */

  function shoreVillage(w, order, variant) {
    const houses = Math.min(8, Math.max(3, numOf(order, 5)));
    const shore = pickShoreRun(w, 5);
    const anchor = shore[0] || [24, 24];
    const dist = (s) => Math.abs(s.x - anchor[0]) + Math.abs(s.y - anchor[1]);
    let spots = spotList(w, 2)
      .filter((s) => s.y > 14 && dist(s) <= 11)
      .sort((a, b) => dist(a) - dist(b));
    if (spots.length < 3) spots = spotList(w, 2).filter((s) => s.y > 14).sort((a, b) => dist(a) - dist(b));
    if (!spots.length) spots = spotList(w, 2);
    const houseCells = spots.slice(0, houses).map((s) => [s.x, s.y]);
    const treeNear = houseCells[0] ? { x: houseCells[0][0], y: houseCells[0][1], z: 0 } : null;
    const trees = pickGrass(w, 8, treeNear);
    const lampCells = [];
    for (const [hx, hy] of houseCells) {
      if (lampCells.length >= 3) break;
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [2, 0], [0, 2]]) {
        const x = hx + dx, y = hy + dy;
        if (freeCell(w, x, y) && lampCells.every((c) => c[0] !== x || c[1] !== y)) { lampCells.push([x, y]); break; }
      }
    }
    const zones = [
      zoneOf(houseCells, ZONE.house),
      zoneOf(shore, ZONE.dock),
      zoneOf(trees, ZONE.grove),
    ].filter(Boolean);
    return {
      title: has(order, ['海']) ? '在海湾边建一座渔村' : '在岸线旁建一座渔村',
      summary: `木栈道落 ${shore.length} 格，房屋 ${houseCells.length} 间，屋后补一片松林。`,
      read: readLine(w),
      zones,
      stages: [
        { label: '查看海岸线', kind: 'read', detail: `沿海 ${World.shoreCells(w).length} 格可以落脚`, ops: [] },
        {
          label: '铺设木栈道', kind: 'road', detail: `${shore.length} 格栈道伸到水边`,
          ops: [{ t: 'road', cells: shore, pier: true }],
        },
        {
          label: '盖起房屋', kind: 'build', checkpoint: true, detail: `${houseCells.length} 间，沿栈道排开`,
          ops: [{ t: 'objects', kind: 'house', cells: houseCells }],
          children: houseCells.map((c, i) => ({ label: `第 ${i + 1} 间`, kind: 'house', count: 1, ops: [{ t: 'objects', kind: 'house', cells: [c] }] })),
        },
        {
          label: '栽种松树', kind: 'plant', detail: `${trees.length} 棵，挡住海风`,
          ops: [{ t: 'objects', kind: 'pine', cells: trees }],
          children: [
            { label: '东侧松林', count: Math.ceil(trees.length / 2), ops: [{ t: 'objects', kind: 'pine', cells: trees.filter((_, i) => i % 2 === 0) }] },
            { label: '西侧松林', count: Math.floor(trees.length / 2), ops: [{ t: 'objects', kind: 'pine', cells: trees.filter((_, i) => i % 2 === 1) }] },
          ],
        },
        {
          label: '沿栈道点灯', kind: 'decor', detail: `${lampCells.length} 盏灯`,
          ops: [{ t: 'objects', kind: 'lamp', cells: lampCells }],
        },
      ],
    };
  }

  function hillVillage(w, order, variant) {
    const peak = World.hillPeak(w);
    const ridge = [];
    for (let y = peak.y - 2; y <= peak.y + 3; y++) {
      for (let x = peak.x - 3; x <= peak.x + 3; x++) {
        if (!World.inside(x, y)) continue;
        const i = World.idx(x, y);
        if (w.height[i] < 0 || w.type[i] === T.WATER) continue;
        if (w.height[i] >= 3) continue;
        ridge.push([x, y]);
      }
    }
    const stream = [];
    const pond = World.findPond ? World.findPond(w) : { x: 11, y: 25 };
    let sx = pond.x;
    let sy = pond.y + 1;
    for (let step = 0; step < 18; step++) {
      if (!World.inside(sx, sy)) break;
      const i = World.idx(sx, sy);
      if (w.height[i] < 0) break;
      if (w.height[i] > 1) break;
      if (w.type[i] !== T.WATER) stream.push([sx, sy]);
      sy += 1;
    }
    const bankCells = [];
    const terrace = ridge.filter(([x, y]) => Math.abs(x - peak.x) < 2 && Math.abs(y - peak.y) < 2);
    const spots = spotList(w, 2)
      .filter((s) => s.x > 5 && s.x < W - 6 && s.y > 4 && s.y < H - 5)
      .filter((s) => s.y > peak.y + 1 && s.y < peak.y + 9 && Math.abs(s.x - peak.x) < 7)
      .sort((a, b) => Math.abs(a.x - peak.x) + Math.abs(a.y - peak.y) - (Math.abs(b.x - peak.x) + Math.abs(b.y - peak.y)))
      .slice(0, 4);
    const houseCells = cluster((spots.length >= 3 ? spots : spotList(w, 2).filter((s) => s.x > 5 && s.x < W - 6 && s.y > 6 && s.y < H - 6).slice(-4)).map((s) => [s.x, s.y]), 8);
    const trees = pickGrass(w, 10, { x: peak.x, y: peak.y + 4, z: 0 });
    const zones = [
      zoneOf(ridge, { label: '山脊台地', color: '#9C8A5E' }),
      zoneOf(stream, ZONE.water),
      zoneOf(houseCells, ZONE.house),
      zoneOf(trees, ZONE.grove),
    ].filter(Boolean);
    return {
      title: stream.length ? '建一座带溪流的山坡村落' : '建一座山坡村落',
      summary: stream.length ? '塑山脊、引溪入湾，沿台地安置房屋，最后铺巷种树。' : '塑山脊、沿台地安置房屋，最后铺巷种树。',
      read: readLine(w) + ` 主峰在(${peak.x}, ${peak.y})，高 ${peak.z} 层。`,
      zones,
      stages: [
        { label: '塑出山脊', kind: 'terrain', checkpoint: true, detail: `垫高 ${terraced(ridge).length} 格台地`, ops: [{ t: 'raise', cells: terraced(ridge) }] },
        ...(bankCells.length ? [{ label: '削出溪岸', kind: 'terrain', detail: `${bankCells.length} 格坡脚削成河岸`, ops: [{ t: 'lower', cells: bankCells }, { t: 'lower', cells: bankCells }] }] : []),
        ...(stream.length ? [{ label: '引溪入湾', kind: 'water', detail: `${stream.length} 格水道，从水塘通向海边`, ops: [{ t: 'water', cells: stream }] }] : []),
        {
          label: '沿台地安置房屋', kind: 'build', checkpoint: true, detail: `${houseCells.length} 间，门口朝南`,
          ops: [{ t: 'objects', kind: 'house', cells: houseCells }],
          children: [{ label: '放置房屋', kind: 'house', count: houseCells.length }],
        },
        { label: '铺巷种树', kind: 'plant', detail: `${trees.length} 棵树沿巷道`, ops: [{ t: 'objects', kind: 'pine', cells: trees }] },
      ],
    };
  }

  function terraced(cells) {
    return cells.slice(0, 14);
  }

  function fieldPlan(w, order) {
    let areas = World.flatAreas(w, 6, 4);
    if (!areas.length) areas = [{ x: 6, y: 28, w: 6, h: 4, z: 0 }];
    if (areas.length > 1) {
      const wantE = has(order, ['东', '右']);
      const wantS = has(order, ['南', '下']);
      const wantN = has(order, ['北', '上']);
      const wantW = has(order, ['西', '左']);
      const score = (a) => (wantE ? a.x : 0) - (wantW ? a.x : 0) + (wantS ? a.y : 0) - (wantN ? a.y : 0);
      areas = areas.slice().sort((a, b) => score(b) - score(a));
    }
    const area = areas[0];
    const cells = [];
    for (let y = area.y; y < area.y + area.h; y++) {
      for (let x = area.x; x < area.x + area.w; x++) cells.push([x, y]);
    }
    const rows = cells.filter(([x, y]) => (x + y) % 2 === 0);
    const trees = pickGrass(w, 6, { x: area.x, y: area.y, z: 0 });
    const high = cells.filter(([x, y]) => (w.height[World.idx(x, y)] || 0) > 0);
    const low = cells.filter(([x, y]) => (w.height[World.idx(x, y)] || 0) < 0);
    const flatten = [];
    if (high.length) flatten.push({ t: 'lower', cells: high });
    if (low.length) flatten.push({ t: 'raise', cells: low });
    return {
      title: '把这块空地改成梯田',
      summary: `${cells.length} 格田地，围边补 6 棵树。`,
      read: readLine(w),
      zones: [zoneOf(cells, ZONE.field), zoneOf(trees, ZONE.grove)].filter(Boolean),
      stages: [
        { label: '平整土地', kind: 'terrain', checkpoint: true, detail: flatten.length ? `${high.length + low.length} 格要垫平` : '这块地本来就是平的', ops: flatten },
        { label: '开垦农田', kind: 'field', detail: `${rows.length} 格田垄`, ops: [{ t: 'field', cells: rows }] },
        { label: '围边种树', kind: 'plant', detail: '6 棵', ops: [{ t: 'objects', kind: 'pine', cells: trees }] },
      ],
    };
  }

  function streamPlan(w) {
    const peak = World.hillPeak(w);
    const path = [];
    let sx = peak.x;
    let sy = peak.y + 1;
    for (let i = 0; i < 18; i++) {
      if (!World.inside(sx, sy)) break;
      const idx = World.idx(sx, sy);
      if (w.height[idx] < 0 || w.type[idx] === T.WATER) break;
      path.push([sx, sy]);
      if (i % 3 === 0) sx += 1;
      sy += 1;
    }
    return {
      title: '从山上引一条溪流下来',
      summary: `${path.length} 格水道，顺着山势落到山脚。`,
      read: readLine(w),
      zones: [zoneOf(path, ZONE.water)].filter(Boolean),
      stages: [
        { label: '找一条下山的线', kind: 'read', detail: `从主峰 (${peak.x}, ${peak.y}) 往下`, ops: [] },
        { label: '开出水道', kind: 'water', checkpoint: true, detail: `${path.length} 格`, ops: [{ t: 'water', cells: path }] },
        { label: '岸边点几丛花', kind: 'decor', detail: '4 丛', ops: [{ t: 'objects', kind: 'flower', cells: path.slice(0, 4).map(([x, y]) => [x + 1, y]) }] },
      ],
    };
  }

  function treePlan(w, order) {
    const n = Math.min(14, Math.max(4, numOf(order, 8)));
    const cells = pickGrass(w, n, { x: 18, y: 18, z: 0 });
    return {
      title: `在空地种 ${n} 棵树`,
      summary: '一排松树，留出走路的位置。',
      read: readLine(w),
      zones: [zoneOf(cells, ZONE.grove)].filter(Boolean),
      stages: [{ label: '种下树苗', kind: 'plant', detail: `${cells.length} 棵`, ops: [{ t: 'objects', kind: 'pine', cells }] }],
    };
  }

  function roadPlan(w) {
    const path = [];
    for (let x = 21; x <= 33; x++) path.push([x, 24]);
    for (let y = 24; y <= 28; y++) path.push([33, y]);
    return {
      title: '修一条从广场到海边的小路',
      summary: `${path.length} 格路面，接到东侧岸边。`,
      read: readLine(w),
      zones: [zoneOf(path, ZONE.path)].filter(Boolean),
      stages: [{ label: '铺出路面', kind: 'road', detail: `${path.length} 格`, ops: [{ t: 'road', cells: path }] }],
    };
  }

  function housePlan(w, order) {
    const n = Math.min(6, Math.max(2, numOf(order, 3)));
    const cells = spotList(w, 3).slice(0, n).map((s) => [s.x, s.y]);
    const trees = pickGrass(w, 4, { x: cells[0] ? cells[0][0] : 18, y: cells[0] ? cells[0][1] : 18, z: 0 });
    return {
      title: `盖 ${n} 间小屋`,
      summary: '挑平一点的地，门口留出院子的位置。',
      read: readLine(w),
      zones: [zoneOf(cells, ZONE.house)].filter(Boolean),
      stages: [
        { label: '找平地', kind: 'read', detail: `${cells.length} 处`, ops: [] },
        { label: '立起房屋', kind: 'build', checkpoint: true, detail: `${cells.length} 间`, ops: [{ t: 'objects', kind: 'house', cells }] },
        { label: '院子种树', kind: 'plant', detail: `${trees.length} 棵`, ops: [{ t: 'objects', kind: 'pine', cells: trees }] },
      ],
    };
  }

  function clearPlan(w, order) {
    const region = has(order, ['东南']) ? { x: 26, y: 27, w: 5, h: 4 } : { x: 3, y: 3, w: 5, h: 4 };
    const cells = [];
    for (let y = region.y; y < region.y + region.h; y++) {
      for (let x = region.x; x < region.x + region.w; x++) if (World.inside(x, y)) cells.push([x, y]);
    }
    return {
      title: `清空${has(order, ['东南']) ? '东南角' : '这块地'}`,
      summary: `${cells.length} 格的物件与高差一起收回。`,
      read: readLine(w),
      zones: [zoneOf(cells, ZONE.clear)].filter(Boolean),
      stages: [
        { label: '清空地面', kind: 'clear', checkpoint: true, detail: `${cells.length} 格`, ops: [{ t: 'clear', cells }] },
        { label: '铺回草地', kind: 'terrain', detail: '收拾平整', ops: [{ t: 'lower', cells }] },
      ],
    };
  }

  function plan(order, w, variant) {
    const text = String(order || '');
    if (!text.trim()) return { clarify: '说说你想在岛上做什么？比如「在山坡上建一个带溪流的小村」。', suggest: ['在湾边建一座渔村', '在山坡上建一个小村，带溪流', '把一块空地改成梯田'] };
    if (has(text, ['清空', '拆掉', '移除', '删掉', '铲平'])) return clearPlan(w, text);
    if (has(text, ['渔村', '栈道', '码头', '海岸', '海边'])) return shoreVillage(w, text, variant);
    if (has(text, ['山坡', '山村', '溪流', '村落', '山谷', '山脊'])) return hillVillage(w, text, variant);
    if (has(text, ['梯田', '农田', '田', '菜地', '耕地'])) return fieldPlan(w, text);
    if (has(text, ['溪', '河', '水道', '引水'])) return streamPlan(w, text);
    if (has(text, ['路', '小径', '街道', '栈道'])) return roadPlan(w, text);
    if (has(text, ['树', '林', '绿化', '松'])) return treePlan(w, text);
    if (has(text, ['房', '屋', '家', '建筑'])) return housePlan(w, text);
    return {
      clarify: '这件事我想先确认一下：你是想动地形（山、水），还是铺路、盖房、种树？也可以直接说个范围，比如「西北山坡」。',
      suggest: ['在湾边建一座渔村', '在山坡上建一个小村，带溪流', '把一块空地改成梯田', '清空西南角的地面'],
    };
  }

  /* 施工中追加的备注 → 一个小阶段 */
  function noteStage(note, w) {
    const text = String(note || '');
    if (has(text, ['树', '林', '松'])) {
      const cells = pickGrass(w, 5, { x: 20, y: 20, z: 0 });
      return { label: '按备注补树', kind: 'plant', detail: `${cells.length} 棵`, ops: [{ t: 'objects', kind: 'pine', cells }] };
    }
    if (has(text, ['灯'])) {
      const cells = pickGrass(w, 3, null);
      return { label: '按备注点灯', kind: 'decor', detail: '3 盏', ops: [{ t: 'objects', kind: 'lamp', cells }] };
    }
    if (has(text, ['房', '屋'])) {
      const cells = spotList(w, 2).slice(0, 2).map((s) => [s.x, s.y]);
      return { label: '按备注加建', kind: 'build', detail: '2 间', ops: [{ t: 'objects', kind: 'house', cells }] };
    }
    if (has(text, ['水', '溪', '池'])) {
      const cells = [];
      for (let y = 20; y < 24; y++) for (let x = 15; x < 18; x++) cells.push([x, y]);
      return { label: '按备注加水', kind: 'water', detail: `${cells.length} 格`, ops: [{ t: 'water', cells }] };
    }
    if (has(text, ['路'])) {
      const cells = [];
      for (let x = 18; x < 25; x++) cells.push([x, 18]);
      return { label: '按备注铺路', kind: 'road', detail: `${cells.length} 格`, ops: [{ t: 'road', cells }] };
    }
    return null;
  }

  /* 空闲时的草图建议 */
  function sketch(w) {
    const shore = World.shoreCells(w);
    const spots = spotList(w, 4);
    const s = World.stats(w);
    const options = [
      {
        icon: 'path',
        text: '东侧岸边还有一段空着的岸线，画一条小路接到水边？',
        fill: '从广场往东修一条小路，一直通到岸边',
      },
      {
        icon: 'water',
        text: '山脚这块洼地空着，挖一个小水塘，边上种两棵树？',
        fill: '在山脚挖一个小水塘，岸边种几棵树',
      },
      {
        icon: 'house',
        text: `村里还剩 ${spots.length} 处 2×2 空地，再盖两间小屋试试？`,
        fill: '在村里的空地再盖两间小屋',
      },
      {
        icon: 'tree',
        text: '南坡光秃秃的，种一排松树会好看很多。',
        fill: '在南坡种一排松树',
      },
    ];
    return options[Math.floor(Math.random() * options.length)];
  }

  window.Planner = { plan, noteStage, sketch, readLine, ZONE };
})();
