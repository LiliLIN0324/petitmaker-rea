/* 谷地工坊 Agent 复刻 —— 意图路由：App 动作、帮助问答、方案库、院落套件、邻居住宅
   在地图规划器之前先过一遍；都不是地图改动的，交给助理用「动作」或「回答」收尾（ASST-31/32/33）。 */
(function () {
  const W = World.W;
  const H = World.H;
  const T = World.T;

  const ACTIONS = {
    'view-2d': { label: '把视图切成 2D', hard: false, run: () => click('viewBtn') },
    'view-3d': { label: '把视图切回 3D', hard: false, run: () => click('viewBtn') },
    'grid-on': { label: '打开网格', hard: false, run: () => setCheck('cbGrid', true) },
    'grid-off': { label: '关掉网格', hard: false, run: () => setCheck('cbGrid', false) },
    'dock-left': { label: '把面板停到左边', hard: false, run: () => dock('left') },
    'dock-right': { label: '把面板停回右边', hard: false, run: () => dock('right') },
    fit: { label: '把镜头对准整座岛', hard: false, run: () => click('fitBtn') },
    'export-png': { label: '导出这张岛的图片', hard: true, run: () => shareThen('exportPng') },
    'export-json': { label: '存一份存档', hard: true, run: () => shareThen('exportJson') },
    'zones-off': { label: '隐藏计划标注图层', hard: false, run: () => setCheck('cbZones', false) },
    'zones-on': { label: '显示计划标注图层', hard: false, run: () => setCheck('cbZones', true) },
    'motion-off': { label: '把动效关掉', hard: false, run: () => prefs({ motion: false }) },
    'motion-on': { label: '把动效打开', hard: false, run: () => prefs({ motion: true }) },
    'ui-sm': { label: '界面改小一点', hard: false, run: () => prefs({ scale: 'sm' }) },
    'ui-md': { label: '界面回到标准大小', hard: false, run: () => prefs({ scale: 'md' }) },
    'ui-lg': { label: '界面改大一点', hard: false, run: () => prefs({ scale: 'lg' }) },
    'cursor-cross': { label: '光标换成准星', hard: false, run: () => prefs({ cursor: 'cross' }) },
    'cursor-default': { label: '光标换回默认', hard: false, run: () => prefs({ cursor: 'default' }) },
    immersive: { label: '进沉浸模式', hard: false, run: () => prefs({ immersive: true }) },
    'immersive-off': { label: '退出沉浸模式', hard: false, run: () => prefs({ immersive: false }) },
    'keys-reset': { label: '把快捷键恢复出厂', hard: false, run: () => prefs({ resetKeys: true }) },
    'tips-again': { label: '再看一次欢迎提示', hard: false, run: () => prefs({ tips: true }) },
    'ui-open': { label: '打开外观与操作', hard: false, run: () => click('openUi') },
    'keys-open': { label: '打开快捷键设置', hard: false, run: () => click('openUi') },
  };

  /* 界面偏好由 main.js 的 Prefs 负责落地；没接上就当没听见 */
  function prefs(spec) {
    const p = window.Prefs;
    if (!p) return;
    if (spec.immersive !== undefined) p.setImmersive(spec.immersive);
    if (spec.resetKeys) p.resetKeys();
    if (spec.tips) p.showTips(true);
    const merge = { ...spec };
    delete merge.immersive;
    delete merge.resetKeys;
    delete merge.tips;
    if (Object.keys(merge).length) p.set(merge);
  }

  function click(id) {
    const el = document.getElementById(id);
    if (el) el.click();
  }
  function setCheck(id, on) {
    const el = document.getElementById(id);
    if (!el) return;
    el.checked = on;
    el.dispatchEvent(new Event('change'));
  }
  function dock(side) {
    const left = document.body.classList.contains('panel-left');
    if ((side === 'left') !== left) click('dockBtn');
  }
  function shareThen(id) {
    document.getElementById('shareModal').classList.add('is-open');
    setTimeout(() => click(id), 60);
  }

  const HELP = [
    { keys: ['撤回', '撤销'], a: '回执背面有「撤回这一单」，会先问你要收回几步、其中几处是你自己的编辑；只想退最后一步，点那一步后面的「撤回这一步」。' },
    { keys: ['暂停', '停一下', '继续'], a: '施工中面板上有「暂停 / 继续」，暂停会停在这一步；关掉页面再打开也是暂停态，点「继续」接着做。' },
    { keys: ['换模型', '换一个模型', '接模型', '密钥', 'key'], a: '右上角齿轮里换。密钥只存在你自己的浏览器里，过一层混淆保存，不会经过任何中转；点「移除这把密钥」会把连接一并断掉。' },
    { keys: ['拖动', '平移', '缩放', '视角', '旋转', '快捷键'], a: '左键拖动平移，滚轮缩放，右键拖动转视角；右侧竖排按钮可以切 2D/3D、开图层、对准整座岛。' },
    { keys: ['导出', '保存', '分享', '图片', '存档'], a: '右侧上传按钮打开「保存与分享」：一张图片（PNG）、一份存档（JSON），也能打开之前的存档接着改。' },
    { keys: ['监督', '审批', '批准', '放手', '严格'], a: '设置里三档：每次都问、只在大范围改动前问、放手让它做。改档从下一次改动起生效。' },
    { keys: ['方案', '复用', '刚才那版'], a: '回执背面点「存成方案」，之后在运营台（右侧量杯按钮）里点「照这个再做一次」就能复用整份计划。' },
    { keys: ['动效', '动画', '字号', '光标', '外观', '界面'], a: '设置面板最下面「外观与操作…」能改界面字号、动效、光标和键位，只动界面不动岛；也可以直接跟我说「把动效关掉」。' },
  ];

  function actionOf(text) {
    const t = text;
    if (/2d/i.test(t) && /切|换|看|显示/.test(t)) return 'view-2d';
    if (/3d/i.test(t) && /切|换|看|显示/.test(t)) return 'view-3d';
    if (/网格/.test(t)) return /关|隐藏|去掉/.test(t) ? 'grid-off' : 'grid-on';
    if (/标注|计划框/.test(t)) return /关|隐藏|收/.test(t) ? 'zones-off' : 'zones-on';
    if (/面板/.test(t) && /左|右/.test(t)) return /左/.test(t) ? 'dock-left' : 'dock-right';
    if (/取景|对准|整座岛|适应/.test(t)) return 'fit';
    /* 外观与操作：只动界面，不动岛（ASST-31/33） */
    if (/快捷键|键位/.test(t)) {
      if (/恢复|默认|出厂/.test(t)) return 'keys-reset';
      if (/设置|改|换|导/.test(t)) return 'keys-open';
    }
    if (/动效|动画|粒子/.test(t) && /关|停|不要|别/.test(t)) return 'motion-off';
    if (/动效|动画|粒子/.test(t) && /开|打开|恢复/.test(t)) return 'motion-on';
    if (/字号|字大|字小|界面.*(大|小)|缩放界面/.test(t)) {
      if (/小/.test(t)) return 'ui-sm';
      if (/大/.test(t)) return 'ui-lg';
      if (/标准|正常|默认/.test(t)) return 'ui-md';
    }
    if (/光标|鼠标指针/.test(t)) return /准星|十字/.test(t) ? 'cursor-cross' : 'cursor-default';
    if (/沉浸/.test(t)) return /退出|出来|离开/.test(t) ? 'immersive-off' : 'immersive';
    if (/欢迎|新手|提示/.test(t) && /再|看|显示/.test(t)) return 'tips-again';
    if (/外观|设置面板|界面设置/.test(t)) return 'ui-open';
    if (/导出|存成图片|截图|发我一张/.test(t)) return /存档|json|备份/i.test(t) ? 'export-json' : 'export-png';
    if (/存一份|备份|存档/.test(t)) return 'export-json';
    return null;
  }

  function helpOf(text) {
    if (!/怎么|如何|在哪|能不能|可以吗|帮我查|是什么/.test(text)) return null;
    let best = null;
    let score = 0;
    for (const h of HELP) {
      const s = h.keys.filter((k) => text.includes(k)).length;
      if (s > score) { score = s; best = h; }
    }
    return best && score > 0 ? best.a : null;
  }

  /* ---------- 院落套件（ASST-42 ~ 46 的简化版） ---------- */

  function courtyardPlan(w, text, zones) {
    const spots = [];
    const reserved = reservedOf(zones);
    for (let y = 2; y < H - 3; y++) {
      for (let x = 2; x < W - 3; x++) {
        const h = World.heightAt(w, x, y);
        if (h < 0 || World.typeAt(w, x, y) === T.WATER) continue;
        let flat = true;
        for (let dy = -1; dy <= 1 && flat; dy++) {
          for (let dx = -1; dx <= 1 && flat; dx++) {
            if (World.heightAt(w, x + dx, y + dy) !== h) flat = false;
          }
        }
        if (flat && !World.objectAt(w, x, y) && !reserved.has(`${x},${y}`)) spots.push({ x, y, h });
      }
    }
    if (!spots.length) return null;
    const c = spots[Math.floor(spots.length / 2)];
    const pieces = [];
    const leftOut = [];
    const put = (kind, dx, dy) => {
      const x = c.x + dx;
      const y = c.y + dy;
      if (World.objectAt(w, x, y)) { leftOut.push(`${kind}(${dx},${dy})`); return; }
      pieces.push({ t: 'objects', kind, cells: [[x, y]] });
    };
    put('house', 0, 0);
    put('lamp', -2, 0);
    put('lamp', 2, 0);
    put('flower', -1, 2);
    put('flower', 1, 2);
    put('flower', -1, -2);
    put('flower', 1, -2);
    return {
      exact: true,
      title: '铺一个院落套件',
      summary: `以 (${c.x}, ${c.y}) 的正屋为中心，左右各一盏灯、四角对称的花${leftOut.length ? `；${leftOut.length} 件位置被占，先让开` : ''}。`,
      read: `找了一块高 ${c.h} 的平地，院子按正屋与开门的轴线镜像对称。`,
      zones: [{
        label: '院落',
        color: '#B99A6A',
        cells: [],
        x: c.x - 2,
        y: c.y - 2,
        w: 5,
        h: 5,
      }, {
        label: '门口',
        color: '#7FA9A8',
        kind: 'entrance',
        x: c.x,
        y: c.y + 3,
        w: 1,
        h: 1,
      }, {
        label: '正屋',
        color: '#967654',
        kind: 'chip',
        x: c.x,
        y: c.y,
        w: 1,
        h: 1,
      }],
      stages: [{ label: '按轴线铺开套件', kind: 'decor', detail: '正屋、灯与花按轴线对称铺开', ops: pieces }],
    };
  }

  /* ---------- 邻居住宅（ASST-41 的简化版） ---------- */

  const NEIGHBOURS = {
    阿海: { like: '花和灯', house: 'house' },
    阿绫: { like: '松树和花', house: 'house' },
    小满: { like: '灯和水', house: 'house' },
  };

  function neighbourPlan(w, text) {
    const name = Object.keys(NEIGHBOURS).find((n) => text.includes(n));
    if (!name) return null;
    const want = NEIGHBOURS[name];
    const spot = [];
    for (let y = 2; y < H - 3; y++) {
      for (let x = 2; x < W - 3; x++) {
        const h = World.heightAt(w, x, y);
        if (h < 0 || World.typeAt(w, x, y) !== T.GRASS) continue;
        if (World.objectAt(w, x, y)) continue;
        spot.push({ x, y, z: h });
      }
    }
    if (spot.length < 4) return null;
    const base = spot[Math.floor(spot.length / 2)];
    const pick = (kind, list) => list.splice(0, Math.min(list.length, 1))[0];
    const flowers = spot.slice(0, 6);
    return {
      title: `给${name}盖一个家`,
      summary: `${name}喜欢${want.like}，所以屋里留一间正屋，门前摆花、屋侧点灯。`,
      read: `按${name}的喜好选了一处草地，先把正屋立起来，再补他喜欢的东西。`,
      zones: [],
      stages: [
        { label: '选中一块草地', kind: 'read', detail: `${name}喜欢${want.like}`, ops: [] },
        { label: '盖上正屋', kind: 'build', ops: [{ t: 'objects', kind: 'house', cells: [[base.x, base.y]] }] },
        { label: `补${want.like}`, kind: 'decor', ops: [
          { t: 'objects', kind: 'flower', cells: flowers.slice(0, 4).map((s) => [s.x, s.y]) },
          { t: 'objects', kind: 'lamp', cells: flowers.slice(4, 6).map((s) => [s.x, s.y]) },
        ] },
      ],
    };
  }

  /* 计划已经摆出来、还没批准时，用户说「把第三阶段的房子挪到东边」这类话，是在改计划 */
  function isEditAsk(text) {
    const s = String(text || '');
    if (!/(挪|移|搬|换到|改到|改成|少|减|多|加|删|去掉|取消|别|不要|第.{1,3}(阶段|步))/.test(s)) return false;
    return /(房|屋|树|松|灯|花|路|田|水|草|阶段|步|计划|它)/.test(s);
  }

  /* 把一句改法拆成能直接算的动作：往哪挪、要几个、删掉哪一步 */
  function editSpec(text) {
    const s = String(text || '');
    const spec = { dir: '', dx: 0, dy: 0, kind: '', delta: 0, dropStage: 0 };
    if (/东/.test(s)) { spec.dir = 'east'; spec.dx = 4; }
    else if (/西/.test(s)) { spec.dir = 'west'; spec.dx = -4; }
    else if (/北|上/.test(s)) { spec.dir = 'north'; spec.dy = -4; }
    else if (/南|下/.test(s)) { spec.dir = 'south'; spec.dy = 4; }
    if (/房|屋/.test(s)) spec.kind = 'house';
    else if (/松|树|林/.test(s)) spec.kind = 'pine';
    else if (/灯/.test(s)) spec.kind = 'lamp';
    else if (/花/.test(s)) spec.kind = 'flower';
    const num = s.match(/([一两二三四五六七八九十\d]+)\s*(间|座|棵|盏|朵|栋)/);
    const cn = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
    const n = num ? (cn[num[1]] || Number(num[1]) || 0) : 0;
    if (/(少|减|去掉|别|不要|删)/.test(s)) spec.delta = -(n || 1);
    else if (/(多|加|再盖|再来)/.test(s) && n) spec.delta = n;
    const st = s.match(/第\s*([一二三四五六七八九十\d]+)\s*(?:个)?\s*(阶段|步)/);
    if (st) {
      const k = cn[st[1]] || Number(st[1]) || 0;
      if (k > 0 && /(删|去掉|不要|取消)/.test(s)) spec.dropStage = k;
    }
    return spec;
  }

  /* ---------- 按街区铺满（ASST-48 的简化版） ---------- */

  /* 一个标注实际占的格子：有 cells 就按形状算，没有才回落到矩形（ASST-25） */
  function cellsOfZone(z) {
    const out = [];
    if (!z) return out;
    if (Array.isArray(z.cells) && z.cells.length) {
      z.cells.forEach((c) => {
        if (Array.isArray(c) && c.length >= 2) out.push([Number(c[0]), Number(c[1])]);
      });
      return out;
    }
    const x0 = Number(z.x) || 0;
    const y0 = Number(z.y) || 0;
    const zw = Number(z.w) || 0;
    const zh = Number(z.h) || 0;
    for (let y = y0; y < y0 + zh; y++) for (let x = x0; x < x0 + zw; x++) out.push([x, y]);
    return out;
  }

  /* 之前几单 / 用户自己画的标注占的格子：新计划画框时让开，不去占（ASST-22） */
  function reservedOf(zones) {
    const s = new Set();
    (zones || []).forEach((z) => {
      if (!z) return;
      cellsOfZone(z).forEach(([x, y]) => s.add(`${x},${y}`));
    });
    return s;
  }

  function blockPlan(w, text, prevZones, spanTry) {
    const span = spanTry || (/一整片|整片|全岛|整座|铺满/.test(text) ? 13 : 9);
    /* 这块地排不出街：往小一档退（13→11→9、9→7），再不行就把理由交给上层的帮手说明 */
    const smaller = () => (span > 9 ? blockPlan(w, text, prevZones, span - 2) : span > 7 ? blockPlan(w, text, prevZones, 7) : null);
    const x0 = 1, y0 = 1;
    let best = null;
    for (let y = y0; y <= H - span - 1; y++) {
      for (let x = x0; x <= W - span - 1; x++) {
        let free = 0;
        let z = null;
        let even = true;
        for (let dy = 0; dy < span; dy++) {
          for (let dx = 0; dx < span; dx++) {
            const cx = x + dx;
            const cy = y + dy;
            if (World.heightAt(w, cx, cy) < 0) continue;
            const tp = World.typeAt(w, cx, cy);
            if (tp === T.WATER || tp === T.SAND) continue;
            if (World.objectAt(w, cx, cy)) continue;
            free++;
            if (z === null) z = World.heightAt(w, cx, cy);
            else if (World.heightAt(w, cx, cy) !== z) even = false;
          }
        }
        const score = free * (even ? 1 : 0.72);
        if (!best || score > best.score) best = { x, y, free, z: z === null ? 0 : z, even, score };
      }
    }
    if (!best || best.free < span * span * 0.28) return smaller();

    const bx = best.x;
    const by = best.y;
    /* 已有标注占住的格子：这次画框要绕开（ASST-22） */
    const reserved = reservedOf(prevZones);
    const usable = (x, y) => {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
      if (reserved.has(`${x},${y}`)) return false;
      if (World.heightAt(w, x, y) < 0) return false;
      const tp = World.typeAt(w, x, y);
      if (tp === T.WATER || tp === T.SAND) return false;
      return !World.objectAt(w, x, y);
    };

    const road = [];
    const houses = [];
    const trees = [];
    const lamps = [];
    const flowers = [];
    const taken = new Set();
    const take = (x, y) => {
      const k = `${x},${y}`;
      if (taken.has(k)) return false;
      taken.add(k);
      return true;
    };

    // 主干道：每 4 格一条街，横竖各拉一遍（街区内部留出 3 格：房子占 2 格、剩 1 格种树点灯）
    // 每 8 格那一条再加宽一格：主街 / 支路分两级，先有连通的主路，再往下分（ASST-21 的路径次序）
    const STEP = 4;
    const mainLines = [];
    for (let i = 0; i <= span; i += STEP) {
      const main = i % 8 === 0;
      if (main) mainLines.push(i);
      for (let k = 0; k <= span; k++) {
        const ax = bx + k;
        const ay = by + i;
        if (usable(ax, ay) && take(ax, ay)) road.push([ax, ay]);
        const bx2 = bx + i;
        const by2 = by + k;
        if (usable(bx2, by2) && take(bx2, by2)) road.push([bx2, by2]);
        if (main) {
          if (usable(ax, ay + 1) && take(ax, ay + 1)) road.push([ax, ay + 1]);
          if (usable(bx2 + 1, by2) && take(bx2 + 1, by2)) road.push([bx2 + 1, by2]);
        }
      }
    }

    /* 广场：街区中心 3×3 铺成一块硬地，主路都收在这里 */
    const px = bx + Math.floor(span / 2);
    const py = by + Math.floor(span / 2);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const gx = px + dx;
        const gy = py + dy;
        if (usable(gx, gy) && take(gx, gy)) road.push([gx, gy]);
      }
    }

    // 街区里排房：房子占 2×2，四面都得空着、还在同一层；摆不下就换一格起手
    for (let i = 1; i < span; i += STEP) {
      for (let k = 1; k < span; k += STEP) {
        const fits = (cx, cy) => {
          const z0 = World.heightAt(w, cx, cy);
          for (let dy = 0; dy < 2; dy++) {
            for (let dx = 0; dx < 2; dx++) {
              if (!usable(cx + dx, cy + dy)) return false;
              if (World.heightAt(w, cx + dx, cy + dy) !== z0) return false;
              if (taken.has(`${cx + dx},${cy + dy}`)) return false;
            }
          }
          return true;
        };
        const spot = [[0, 0], [1, 0], [0, 1], [1, 1]]
          .map(([dx, dy]) => [bx + k + dx, by + i + dy])
          .find(([cx, cy]) => cx < W - 2 && cy < H - 2 && fits(cx, cy));
        if (!spot) continue;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) taken.add(`${spot[0] + dx},${spot[1] + dy}`);
        }
        houses.push(spot);
      }
    }

    /* 连通：从入口沿路广搜，每块地都要接得到；接不上就从地块边上一格一格开路补到最近的路（ASST-21） */
    const keyOf = (x, y) => `${x},${y}`;
    const houseCells = new Set();
    houses.forEach(([hx, hy]) => {
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) houseCells.add(keyOf(hx + dx, hy + dy));
    });
    const roadSet = new Set(road.map(([x, y]) => keyOf(x, y)));
    const openFor = (x, y) => usable(x, y) && !houseCells.has(keyOf(x, y));
    /* 入口那格要是本来就不可用（水上 / 岛边），就从路网里挑一格当起点 */
    const gateX0 = bx + (mainLines.length ? mainLines[0] : 0);
    const gateY0 = by + span;
    const seed = roadSet.has(keyOf(gateX0, gateY0))
      ? [gateX0, gateY0]
      : (road[0] || [bx, by]);
    const reachFrom = (start) => {
      const seen = new Set();
      const q = [];
      if (roadSet.has(keyOf(start[0], start[1]))) { seen.add(keyOf(start[0], start[1])); q.push(start); }
      while (q.length) {
        const [x, y] = q.shift();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          const k = keyOf(nx, ny);
          if (seen.has(k) || !roadSet.has(k)) continue;
          seen.add(k);
          q.push([nx, ny]);
        }
      }
      return seen;
    };
    let carved = 0;
    let unlinked = 0;
    let doors = 0;
    for (const [hx, hy] of houses) {
      const around = [];
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const cx = hx + dx;
          const cy = hy + dy;
          for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + ax;
            const ny = cy + ay;
            if (houseCells.has(keyOf(nx, ny))) continue;
            if (!openFor(nx, ny)) continue;
            if (!around.some((c) => c[0] === nx && c[1] === ny)) around.push([nx, ny]);
          }
        }
      }
      if (around.some(([x, y]) => reachFrom(seed).has(keyOf(x, y)))) { doors++; continue; }
      /* 还没接上：从地块边上的空格广搜，碰到已有路网就沿来路把空格补成路 */
      const seen = reachFrom(seed);
      const prev = new Map();
      const q = [];
      around.forEach(([x, y]) => {
        const k = keyOf(x, y);
        if (roadSet.has(k) || prev.has(k)) return;
        prev.set(k, null);
        q.push([x, y]);
      });
      let hit = null;
      while (q.length && !hit) {
        const [x, y] = q.shift();
        if (seen.has(keyOf(x, y))) { hit = [x, y]; break; }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          const k = keyOf(nx, ny);
          if (prev.has(k)) continue;
          if (!roadSet.has(k) && !openFor(nx, ny)) continue;
          prev.set(k, [x, y]);
          q.push([nx, ny]);
        }
      }
      if (!hit) { unlinked++; continue; }
      doors++;
      let cur = hit;
      while (cur) {
        const k = keyOf(cur[0], cur[1]);
        if (!roadSet.has(k) && take(cur[0], cur[1])) {
          road.push(cur);
          roadSet.add(k);
          carved++;
        }
        cur = prev.get(k) || null;
      }
    }

    // 街区剩余那格：一间点灯、一间种树，交替着来
    let corner = 0;
    for (let i = 1; i < span; i += STEP) {
      for (let k = 1; k < span; k += STEP) {
        const gx = bx + k + 2;
        const gy = by + i + 2;
        if (!usable(gx, gy) || !take(gx, gy)) continue;
        if (corner % 2 === 0 && lamps.length < 6) lamps.push([gx, gy]);
        else if (trees.length < 12) trees.push([gx, gy]);
        corner++;
      }
    }

    /* 长凳：主街两侧每 3 格一张（这一版没有长凳件，用石头当坐处） */
    const benches = [];
    mainLines.forEach((i) => {
      for (let k = 1; k <= span; k += 3) {
        const spots = [[bx + k, by + i - 1], [bx + k, by + i + 2], [bx + i - 1, by + k], [bx + i + 2, by + k]];
        const hit = spots.find(([gx, gy]) => usable(gx, gy) && !taken.has(`${gx},${gy}`));
        if (hit && take(hit[0], hit[1])) benches.push(hit);
      }
    });

    if (road.length < 8 || houses.length < 3) return smaller();

    /* 密度配额（ASST-48）：整岛按「千格 25~30 件」核算，低于下限就在街区周围和岛上空地里补点缀 */
    const totalCells = W * H;
    const wantLow = Math.round((totalCells / 1000) * 25);
    const wantHigh = Math.round((totalCells / 1000) * 30);
    let islandObjects = w.objects.filter((o) => !o.dead).length + houses.length + trees.length + lamps.length + benches.length;
    let topped = 0;
    const beforeTop = islandObjects;
    if (islandObjects > wantHigh) {
      /* 已经很密了：不再加，免得糊成一片 */
    } else if (islandObjects < wantLow) {
      const need = wantLow - islandObjects;
      /* 候选格子：先街区外圈两格，再铺满整座岛，够数就停 */
      const spots = [];
      for (let y = by - 2; y < by + span + 3; y++) for (let x = bx - 2; x < bx + span + 3; x++) spots.push([x, y]);
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) spots.push([x, y]);
      const seen = new Set();
      for (const [x, y] of spots) {
        if (topped >= need) break;
        const key = `${x},${y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!usable(x, y) || !take(x, y)) continue;
        if (topped % 3 === 2) lamps.push([x, y]);
        else if (topped % 3 === 1) trees.push([x, y]);
        else flowers.push([x, y]);
        topped++;
      }
      islandObjects += topped;
    }
    const perK = Math.round((islandObjects / totalCells) * 1000);
    const quotaNote = islandObjects > wantHigh
      ? `岛上已经有 ${islandObjects} 件 ≈ ${perK} 件/千格，超过 ${wantHigh} 的上限，这次不再往里塞点缀`
      : topped
        ? `原本 ${beforeTop} 件，不到 ${wantLow} 的下限，补了 ${topped} 件点缀`
        : `刚好落在 25~30 之间，不用额外补`;

    /* 入口定在南边那条主街上，广场落在街区中心（ASST-21：入口 / 路线 / 焦点三类标注） */
    const gateX = Math.min(W - 2, Math.max(1, gateX0));
    const gateY = Math.min(H - 2, Math.max(1, gateY0));
    const zones = [{
      label: '街区',
      color: '#9DB0C9',
      cells: [],
      x: bx,
      y: by,
      w: span + 1,
      h: span + 1,
    }, {
      label: '主街',
      color: '#7FA9A8',
      kind: 'route',
      x: bx + (mainLines.length ? mainLines[0] : 0),
      y: by,
      w: 1,
      h: span + 1,
    }, {
      label: '入口',
      color: '#7FA9A8',
      kind: 'entrance',
      x: gateX,
      y: gateY,
      w: 1,
      h: 1,
    }, {
      label: '广场',
      color: '#B99A6A',
      kind: 'chip',
      x: px,
      y: py,
      w: 1,
      h: 1,
    }];

    const stages = [
      { label: '先拉主街再铺支路', kind: 'path', detail: `${span + 1}×${span + 1} 的街区，主街加宽、每 4 格一条支路，都收到广场${carved ? `；另有 ${carved} 格是给地块补的连路` : ''}${unlinked ? `；${unlinked} 块地地形断了，接不上` : ''}`, ops: [{ t: 'road', cells: road }] },
      { label: '沿街排房屋', kind: 'build', detail: `${houses.length} 块地各派一个 helper，每间房都朝街开口`, ops: [{ t: 'objects', kind: 'house', cells: houses }] },
      { label: '种树点灯摆坐处', kind: 'decor', ops: [
        { t: 'objects', kind: 'pine', cells: trees },
        { t: 'objects', kind: 'lamp', cells: lamps },
        { t: 'objects', kind: 'flower', cells: flowers },
        { t: 'objects', kind: 'rock', cells: benches },
      ] },
    ];

    /* 地块 lead：这一片比一个地点大，于是按「每块地一个 helper」分派（ASST-30 的两级） */
    stages[1].lead = true;
    stages[1].children = houses.map((h, i) => ({
      label: `第 ${i + 1} 块地`,
      ops: [{ t: 'objects', kind: 'house', cells: [h] }],
    }));

    const items = houses.length + trees.length + lamps.length + flowers.length + benches.length;
    return {
      exact: true,
      title: span >= 13 ? '把一整片街区铺满' : '铺一条小街',
      summary: `从 (${bx}, ${by}) 起铺 ${span}×${span} 的街区：${road.length} 格路（含一块 3×3 广场）、${houses.length} 间房（${doors} 间已朝街开口）、${trees.length} 棵树、${lamps.length} 盏灯、${flowers.length} 朵花、${benches.length} 处坐处，共 ${items} 件；岛上物件 ${islandObjects} 件 ≈ ${perK} 件/千格，${quotaNote}。`,
      read: best.even
        ? `找到一块高 ${best.z} 的完整平地；先把主街和广场拉通，再从南边入口往每块地补连路，房子排在支路之间、门口朝街。`
        : `这块地高差有点碎，主路先顺着能走的地方拉，连不上的地块就从边上一格格开路补过去。`,
      zones,
      stages,
    };
  }

  /* ---------- 按标注施工（ASST-25） ---------- */

  const ZONE_RULES = [
    { re: /保留|留空|别动|不建|空着/, kind: 'keep' },
    { re: /入口|门口|门前|大门/, kind: 'road' },
    { re: /广场|平台|铺地|路面|道路|小径|路|街|道/, kind: 'road' },
    { re: /水|池|河|溪|塘|湾/, kind: 'water' },
    { re: /田|菜地|耕地|农地/, kind: 'field' },
    { re: /花|花园|花坛/, kind: 'flower' },
    { re: /灯|路灯/, kind: 'lamp' },
    { re: /床/, kind: 'bed' },
    { re: /桌/, kind: 'table' },
    { re: /椅|凳/, kind: 'chair' },
    { re: /柜|橱/, kind: 'cabinet' },
    { re: /林|树|松|绿化|公园/, kind: 'pine' },
    { re: /房|屋|宅|院|家|住处|人家/, kind: 'house' },
  ];

  function kindOfZone(label) {
    const s = String(label || '');
    for (const r of ZONE_RULES) if (r.re.test(s)) return r.kind;
    return '';
  }

  const CN_NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

  /* 「第 2 个标注」「3 号区域」只建那一块；不说就整片一起建（ASST-25） */
  function pickZones(zones, order) {
    /* 只认用户 / 模型留下的标注；助手自己上一份计划画的那些不算需求（ASST-22） */
    const src = (zones || []).filter((z) => z && z.src !== 'plan'
      && ((Number(z.w) > 0 && Number(z.h) > 0) || (z.cells && z.cells.length)));
    const s = String(order || '');
    const m = s.match(/(?:第|按|只要|单独|只)\s*([一二三四五六七八九十\d]+)\s*(?:个|块|处|号)?\s*(?:标注|区域|框|zone)?/);
    if (!m) return { list: src, only: 0 };
    const n = CN_NUM[m[1]] || Number(m[1]) || 0;
    if (!n || n > src.length) return { list: src, only: 0 };
    return { list: [src[n - 1]], only: n };
  }

  function zonePlan(w, zones, order) {
    const pick = pickZones(zones, order);
    const list = pick.list;
    if (!list.length) return null;
    const stages = [];
    const kept = [];
    const unknown = [];
    const named = (zones || []).filter((z) => z && z.src !== 'plan' && ((Number(z.w) > 0 && Number(z.h) > 0) || (z.cells && z.cells.length)));
    list.forEach((z) => {
      /* 计划自己落的结构标注（街区框 / 主街 / 入口 / 焦点）不是要施工的面，跳过 */
      if (z.kind && z.kind !== 'zone') return;
      const kind = kindOfZone(z.label);
      if (kind === 'keep') { kept.push(z.label || '一块地'); return; }
      if (!kind) { unknown.push(z.label || `(${z.x},${z.y}) 那块`); return; }
      /* 有 cells 就严格按形状来，没有才回到矩形（区域笔画出来的就是矩形，模型画的可能是任意形） */
      const area = cellsOfZone(z);
      const x0 = Number(z.x) || 0;
      const y0 = Number(z.y) || 0;
      const gap = kind === 'house' ? 3 : kind === 'lamp' ? 3 : kind === 'pine' || kind === 'flower' ? 2 : OBJ_KINDS.indexOf(kind) >= 0 ? 2 : 1;
      const cells = area.filter(([x, y]) => {
        if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
        if (World.heightAt(w, x, y) < 0) return false;
        if (gap > 1) return (x - x0) % gap === 0 && (y - y0) % gap === 0;
        return true;
      });
      if (!cells.length) return;
      const op = OBJ_KINDS.indexOf(kind) >= 0 ? { t: 'objects', kind, cells } : { t: kind, cells };
      const idx = named.indexOf(z) + 1;
      stages.push({
        label: `按标注铺「${z.label || kind}」`,
        kind: OBJ_KINDS.indexOf(kind) >= 0 ? 'decor' : 'terrain',
        detail: `第 ${idx} 个标注 · ${cells.length} 格，按标签当${ZONE_CN[kind] || kind}铺`,
        checkpoint: false,
        ops: [op],
      });
    });
    if (!stages.length) return null;
    const foot = [];
    if (kept.length) foot.push(`保留 ${kept.join('、')} 不动`);
    if (unknown.length) foot.push(`看不懂「${unknown.join('、')}」要建什么，先留空`);
    if (pick.only) foot.push(`这次只动第 ${pick.only} 个标注，别的标注原样留着`);
    else foot.push('别的标注没点名，不动');
    return {
      title: '按标注施工',
      summary: pick.only
        ? `只照第 ${pick.only} 个标注（${list[0].label || '没写名字'}）铺，别的标注留着。`
        : `照地图上 ${named.length} 个标注铺：${stages.length} 个能建，${kept.length + unknown.length} 个先留着。`,
      read: '读标注：按形状和标签把每块地当成路 / 水 / 田 / 房 / 林 / 花 / 灯，保留区留空。',
      zones: list,
      stages,
      unbuilt: unknown.concat(kept),
      footNote: foot.join('；'),
      order,
    };
  }

  const ZONE_CN = {
    road: '路面', water: '水面', field: '田地', house: '房屋', pine: '林子', flower: '花丛', lamp: '路灯',
    table: '桌子', chair: '椅子', bed: '床', cabinet: '柜子',
  };

  /* 这些类目落成「放一个物件」，其余是按格改地形 */
  const OBJ_KINDS = ['house', 'pine', 'flower', 'lamp', 'table', 'chair', 'bed', 'cabinet'];

  /* ---------- 家具套件（ASST-42~46）：焦点件居中，其余按焦点镜像，摆不下就降一档 ---------- */

  const KITS = {
    living: {
      cn: '客厅',
      focus: 'table',
      pieces: (L) => [
        { k: 'chair', dx: -L, dy: 0 }, { k: 'chair', dx: L, dy: 0 },
        { k: 'chair', dx: 0, dy: -L }, { k: 'chair', dx: 0, dy: L },
        { k: 'cabinet', dx: -L, dy: -L }, { k: 'lamp', dx: L, dy: L },
      ],
    },
    dining: {
      cn: '餐厅',
      focus: 'table',
      pieces: (L) => [
        { k: 'chair', dx: -L, dy: 0 }, { k: 'chair', dx: L, dy: 0 },
        { k: 'chair', dx: 0, dy: -L }, { k: 'chair', dx: 0, dy: L },
        { k: 'lamp', dx: -L, dy: L }, { k: 'lamp', dx: L, dy: -L },
      ],
    },
    bedroom: {
      cn: '卧室',
      focus: 'bed',
      pieces: (L) => [
        { k: 'cabinet', dx: -L, dy: 0 }, { k: 'cabinet', dx: L, dy: 0 },
        { k: 'chair', dx: 0, dy: L }, { k: 'flower', dx: 0, dy: -L },
      ],
    },
    study: {
      cn: '书房',
      focus: 'table',
      pieces: (L) => [
        { k: 'chair', dx: 0, dy: L }, { k: 'chair', dx: 0, dy: -L },
        { k: 'cabinet', dx: -L, dy: 0 }, { k: 'cabinet', dx: L, dy: 0 },
        { k: 'lamp', dx: L, dy: L },
      ],
    },
    garden: {
      cn: '花园',
      focus: 'flower',
      pieces: (L) => [
        { k: 'lamp', dx: -L, dy: 0 }, { k: 'lamp', dx: L, dy: 0 },
        { k: 'chair', dx: 0, dy: -L }, { k: 'chair', dx: 0, dy: L },
        { k: 'rock', dx: -L, dy: -L }, { k: 'rock', dx: L, dy: L },
      ],
    },
  };

  function kitOf(label) {
    const s = String(label || '');
    if (/客厅|起居|会客/.test(s)) return 'living';
    if (/餐/.test(s)) return 'dining';
    if (/卧|睡/.test(s)) return 'bedroom';
    if (/书|办公|工作间/.test(s)) return 'study';
    if (/花园|花房|园子|庭院花/.test(s)) return 'garden';
    return '';
  }

  function kitPlan(w, text, zones) {
    const s = String(text || '');
    /* 有「客厅 / 卧室 / 餐厅 / 书房 / 花园」这类标注就按框来；没有就自己挑一块平地 */
    let frames = (zones || []).filter((z) => z && z.src !== 'plan' && kitOf(z.label));
    if (!frames.length) {
      const taken = reservedOf(zones);
      const want = /卧/.test(s) ? 'bedroom' : /餐/.test(s) ? 'dining' : /书|办公/.test(s) ? 'study' : /花园|花房/.test(s) ? 'garden' : 'living';
      let best = null;
      for (let y = 2; y < H - 4; y++) {
        for (let x = 2; x < W - 4; x++) {
          const h = World.heightAt(w, x, y);
          if (h < 0 || World.typeAt(w, x, y) === T.WATER || World.objectAt(w, x, y)) continue;
          let flat = 0;
          for (let dy = -3; dy <= 3; dy++) {
            for (let dx = -3; dx <= 3; dx++) {
              if (World.heightAt(w, x + dx, y + dy) !== h) continue;
              if (taken.has(`${x + dx},${y + dy}`)) continue;
              if (World.objectAt(w, x + dx, y + dy)) continue;
              flat++;
            }
          }
          if (!best || flat > best.flat) best = { x, y, h, flat };
        }
      }
      if (!best) return null;
      frames = [{ label: KITS[want].cn, color: '#B99A6A', x: best.x - 3, y: best.y - 3, w: 7, h: 7, kit: want }];
    }

    /* 别的标注占的格子要绕开；这几块套件自己的框不算占位，否则自己把自己挡住 */
    const reserved = reservedOf((zones || []).filter((z) => frames.indexOf(z) < 0));
    const stages = [];
    const skippedAll = [];
    const usedZones = [];
    frames.forEach((f, fi) => {
      const kind = kitOf(f.label) || 'living';
      const kit = KITS[kind];
      const area = cellsOfZone(f);
      const boxW = Number(f.w) || 7;
      const boxH = Number(f.h) || 7;
      const cx0 = (Number(f.x) || 0) + Math.floor(boxW / 2);
      const cy0 = (Number(f.y) || 0) + Math.floor(boxH / 2);
      const inside = new Set(area.map(([x, y]) => `${x},${y}`));
      const fitsAt = (cx, cy, L) => {
        const base = World.heightAt(w, cx, cy);
        if (base < 0 || World.typeAt(w, cx, cy) === T.WATER) return null;
        if (World.objectAt(w, cx, cy)) return null;
        if (inside.size && !inside.has(`${cx},${cy}`)) return null;
        const list = [{ k: kit.focus, dx: 0, dy: 0 }].concat(kit.pieces(L));
        const ok = [];
        const out = [];
        for (const p of list) {
          const x = cx + p.dx;
          const y = cy + p.dy;
          const bad = (inside.size && !inside.has(`${x},${y}`))
            || x < 1 || y < 1 || x >= W - 1 || y >= H - 1
            || World.heightAt(w, x, y) !== base
            || World.typeAt(w, x, y) === T.WATER
            || World.objectAt(w, x, y)
            || reserved.has(`${x},${y}`);
          if (bad) out.push(p); else ok.push({ ...p, x, y });
        }
        return { ok, out };
      };
      /* 从大形态往小试：先用 3 格外的排布，摆不下缩到 2、1（ASST-45 取最大形态） */
      let chosen = null;
      let tier = 0;
      for (const L of [3, 2, 1]) {
        for (const [ox, oy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
          const got = fitsAt(cx0 + ox, cy0 + oy, L);
          if (!got) continue;
          if (!got.ok.length) continue;
          const win = !chosen || got.ok.length > chosen.ok.length;
          if (win) { chosen = got; tier = L; }
          if (win && got.out.length === 0) break;
        }
        if (chosen && chosen.out.length === 0) break;
      }
      if (!chosen) { skippedAll.push(`${f.label || '这块'}整块摆不下`); return; }
      const groups = {};
      chosen.ok.forEach((p) => {
        (groups[p.k] = groups[p.k] || []).push([p.x, p.y]);
      });
      const ops = Object.keys(groups).map((k) => ({ t: 'objects', kind: k, cells: groups[k] }));
      const spare = Math.max(0, (boxW * boxH) - chosen.ok.length);
      stages.push({
        label: `给「${f.label || kit.cn}」配一套家具`,
        kind: 'decor',
        detail: `${kit.cn} · 焦点外 ${tier} 格的形态（焦点 ${World.labelOf(kit.focus)} 居中，其余按它镜像）· ${chosen.ok.length} 件${chosen.out.length ? `，${chosen.out.length} 件让位` : ''}${spare ? `，框里还剩 ${spare} 格空着` : ''}`,
        checkpoint: false,
        ops,
        children: ops.map((op, i) => ({ label: `${World.labelOf(op.kind)} ${i + 1}`, ops: [op] })),
      });
      usedZones.push(f);
      if (chosen.out.length) skippedAll.push(`${f.label || kit.cn} 让位 ${chosen.out.length} 件`);
    });
    if (!stages.length) return null;
    const total = stages.reduce((n, st) => n + st.ops.reduce((m, op) => m + op.cells.length, 0), 0);
    const foot = [];
    if (skippedAll.length) foot.push(`被占 / 高差挡住的部分没硬塞：${skippedAll.join('、')}`);
    foot.push('每件都由一个 helper 放，清单对齐后一起落');
    return {
      title: '按服务类型配一套家具',
      summary: `按焦点件居中镜像摆 ${stages.length} 套（共 ${total} 件）：${stages.map((st) => st.label.replace('给「', '').replace('」配一套家具', '')).join('、')}。`,
      read: '先看框里最完整的那一档形态：焦点件居中，椅子 / 柜子 / 灯按它左右上下镜像；挡住或高差不对的件不硬塞，报出来。',
      zones: usedZones,
      stages,
      footNote: foot.join('；'),
      order: s,
    };
  }

  function route(text, w, zones) {
    const order = String(text || '').trim();
    if (!order) return null;

    if (/存成方案|保存成方案|存成模板|记住这份计划/.test(order)) {
      return { kind: 'recipe-save' };
    }
    const apply = order.match(/照(.{2,16}?)再做|用方案(.{2,16}?)$/);
    if (apply) return { kind: 'recipe-apply', name: (apply[1] || apply[2] || '').trim() };

    /* 照着地图上的标注建（ASST-25）：先于动作识别，免得「建」被判成开窗口一类的动作 */
    if (/按.{0,6}(标注|框图|框|区域)(建|铺|做|盖)|照.{0,8}(标注|框图|框)(建|铺|做|盖)|照标注建|按标注建|(?:建|铺)\s*第\s*[一二三四五六七八九十\d]+\s*(?:个|块|处|号)?\s*(?:标注|区域|框)/.test(order)) {
      const plan = zonePlan(w, zones, order);
      if (plan) return { kind: 'plan', plan };
      return { kind: 'help', text: '地图上还没有标注。先用计划画几个框（或者让我先出计划），再说「按标注建」。' };
    }

    /* 家具套件（ASST-42~46）：先于动作识别与街区识别，「配一套客厅」别被当成开窗口或铺街 */
    if (/家具|客厅|卧室|餐厅|书房|起居|摆一套|配一套|配家具/.test(order)) {
      const plan = kitPlan(w, order, zones);
      if (plan) return { kind: 'plan', plan };
    }

    const a = actionOf(order);
    if (a) return { kind: 'action', action: a, ...ACTIONS[a] };

    const h = helpOf(order);
    if (h) return { kind: 'help', text: h };

    if (/铺满|铺一条街|铺一条小街|一条街|整个街区|一片街区|街区|街道|路网/.test(order)) {
      const plan = blockPlan(w, order, zones);
      if (plan) return { kind: 'plan', plan };
      return { kind: 'help', text: '这座岛挤不出一条能连通的街（连 3 间房的地都排不满）。换座岛，或先把中间挡路的树和石头清掉再试。' };
    }
    if (/套件|院落|院子/.test(order)) {
      const plan = courtyardPlan(w, order, zones);
      if (plan) return { kind: 'plan', plan };
    }
    if (/阿海|阿绫|小满|邻居|住户/.test(order)) {
      const plan = neighbourPlan(w, order);
      if (plan) return { kind: 'plan', plan };
    }
    return null;
  }

  window.Intent = { route, editSpec, isEditAsk, ACTIONS, HELP };
})();


