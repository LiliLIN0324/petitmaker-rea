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
  };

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
  ];

  function actionOf(text) {
    const t = text;
    if (/2d/i.test(t) && /切|换|看|显示/.test(t)) return 'view-2d';
    if (/3d/i.test(t) && /切|换|看|显示/.test(t)) return 'view-3d';
    if (/网格/.test(t)) return /关|隐藏|去掉/.test(t) ? 'grid-off' : 'grid-on';
    if (/标注|计划框/.test(t)) return /关|隐藏|收/.test(t) ? 'zones-off' : 'zones-on';
    if (/面板/.test(t) && /左|右/.test(t)) return /左/.test(t) ? 'dock-left' : 'dock-right';
    if (/取景|对准|整座岛|适应/.test(t)) return 'fit';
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

  function courtyardPlan(w, text) {
    const spots = [];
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
        if (flat && !World.objectAt(w, x, y)) spots.push({ x, y, h });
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
      title: '铺一个院落套件',
      summary: `以 (${c.x}, ${c.y}) 的正屋为中心，左右各一盏灯、四角对称的花${leftOut.length ? `；${leftOut.length} 件位置被占，先让开` : ''}。`,
      read: `找了一块高 ${c.h} 的平地，院子按正屋与开门的轴线镜像对称。`,
      zones: [{
        label: '院落',
        color: '#B99A6A',
        cells: [],
        box: [c.x - 2, c.y - 2, c.x + 2, c.y + 2],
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

  function route(text, w) {
    const order = String(text || '').trim();
    if (!order) return null;

    if (/存成方案|保存成方案|存成模板|记住这份计划/.test(order)) {
      return { kind: 'recipe-save' };
    }
    const apply = order.match(/照(.{2,16}?)再做|用方案(.{2,16}?)$/);
    if (apply) return { kind: 'recipe-apply', name: (apply[1] || apply[2] || '').trim() };

    const a = actionOf(order);
    if (a) return { kind: 'action', action: a, ...ACTIONS[a] };

    const h = helpOf(order);
    if (h) return { kind: 'help', text: h };

    if (/套件|院落|院子/.test(order)) {
      const plan = courtyardPlan(w, order);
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
