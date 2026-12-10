/* 谷地工坊 Agent 复刻 —— 编辑器与舞台 */
(function () {
  const $ = (id) => document.getElementById(id);
  const canvas = $('map');
  const world = World.loadState(readSave());
  const renderer = new Renderer(canvas);
  renderer.setWorld(world);
  autosave();

  let tool = 'browse';
  let undoStack = [];
  let redoStack = [];
  let strokeSnapshot = null;
  let drag = null;
  let lastCellKey = '';
  let scene = 'day';
  /* 助手区域（ASST-11）：整笔编辑必须落在这个框里；框选本身也进撤回栈 */
  let region = null;
  let regionStack = [];

  function setRegion(r) {
    region = r || null;
    renderer.setRegion(region);
    if (window.Panel && Panel.render) Panel.render();
  }

  function clearRegion() {
    if (!region) return;
    regionStack.push(region);
    setRegion(null);
    if (window.Panel && Panel.toast) Panel.toast('区域清掉了，助手可以动全图');
  }

  const TOOL_HINT = {
    browse: '<b>拖动</b>平移 · <b>滚轮</b>缩放 · <b>右键</b>转视角',
    raise: '<b>按住拖动</b>堆高地面 · 最高三层',
    water: '<b>按住拖动</b>画出水塘与溪流',
    road: '<b>按住拖动</b>铺出小径与广场',
    tree: '<b>点一下</b>种一棵树',
    house: '<b>点一下</b>放一间房 · 需要平地',
    erase: '<b>点一下</b>收走物件或削低地面',
    furniture: '<b>点一下地图</b>放一件 · 小条里换家具 · <b>R</b> 换朝向',
    region: '<b>按住拖</b>框出助手能动的范围 · 整笔越界会被拒',
  };

  const TOOL_NAMES = { browse: '浏览', raise: '山体', water: '水体', road: '路面', tree: '种树', house: '房屋', erase: '橡皮', furniture: '家具', region: '助手区域' };

  const SAVE_KEY = 'petit-clone-world';
  function readSave() {
    try { return JSON.parse(localStorage.getItem('petit-clone-world') || 'null'); } catch (e) { return null; }
  }
  function autosave() {
    let last = -1;
    setInterval(() => {
      if (world.version === last) return;
      last = world.version;
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(World.saveState(world))); } catch (e) { /* 存不下就算了 */ }
    }, 1200);
  }

  function setTool(next) {
    tool = next;
    document.querySelectorAll('#tools .tool').forEach((b) => b.classList.toggle('is-active', b.dataset.tool === next));
    canvas.classList.toggle('is-painting', next !== 'browse');
    $('hint').innerHTML = TOOL_HINT[next] || TOOL_HINT.browse;
    const bar = $('furBar');
    if (bar) {
      bar.hidden = next !== 'furniture';
      if (!bar.hidden) placeFurBar();
    }
  }

  /* 家具小条钉在「家具」按钮正下方，换窗口宽度时跟着走 */
  function placeFurBar() {
    const bar = $('furBar');
    const btn = document.querySelector('[data-tool="furniture"]');
    if (!bar || !btn) return;
    const wrap = btn.closest('.shelf-wrap') || btn.parentElement;
    const rb = btn.getBoundingClientRect();
    const rw = wrap.getBoundingClientRect();
    bar.style.left = Math.max(12, Math.round(rb.left - rw.left)) + 'px';
    bar.style.top = Math.round(rb.bottom - rw.top + 8) + 'px';
  }
  window.addEventListener('resize', () => { if (!$('furBar').hidden) placeFurBar(); });

  /* 手动摆家具：小条里选一件，点地图落件，R 换朝向 */
  let furKind = 'table';
  let furRot = 0;
  (function bindFurBar() {
    const bar = $('furBar');
    if (!bar) return;
    bar.querySelectorAll('[data-fur]').forEach((b) => {
      b.addEventListener('click', () => {
        furKind = b.dataset.fur;
        bar.querySelectorAll('[data-fur]').forEach((q) => q.classList.toggle('is-on', q === b));
        setTool('furniture');
      });
    });
  })();

  document.querySelectorAll('#tools .tool').forEach((b) => {
    b.addEventListener('click', (e) => {
      if (b.dataset.tool === 'region') {
        if (e.shiftKey) { clearRegion(); return; }
        /* 再点一下退回浏览，区域留着（ASST-11：选别的模式不丢区域） */
        setTool(tool === 'region' ? 'browse' : 'region');
        return;
      }
      setTool(b.dataset.tool);
    });
  });

  /* ---------- 指针 ---------- */

  function localPoint(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function cellAt(e) {
    const p = localPoint(e);
    return renderer.hitTest(p.x, p.y);
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件没有真实指针，忽略 */ }
    const p = localPoint(e);
    const cell = cellAt(e);
    if (e.button === 2 || e.button === 1 || (tool === 'browse' && e.altKey)) {
      drag = { mode: 'orbit', x: p.x, y: p.y };
      canvas.classList.add('is-orbit');
      return;
    }
    if (tool === 'browse' || e.button === 1 || e.shiftKey) {
      drag = { mode: 'pan', x: p.x, y: p.y };
      return;
    }
    if (tool === 'region') {
      if (!cell) return;
      drag = { mode: 'region', x0: cell.x, y0: cell.y, rect: { x: cell.x, y: cell.y, w: 1, h: 1 } };
      renderer.setRegion(drag.rect);
      return;
    }
    if (!cell) return;
    pushUndo();
    strokeSnapshot = World.snapshot(world, '手动编辑', 'user');
    drag = { mode: 'paint' };
    paint(cell);
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = localPoint(e);
    if (!drag) {
      const cell = cellAt(e);
      renderer.setHover(cell);
      return;
    }
    if (drag.mode === 'pan') {
      const dx = p.x - drag.x;
      const dy = p.y - drag.y;
      drag.x = p.x;
      drag.y = p.y;
      renderer.goal.ox += dx;
      renderer.goal.oy += dy;
      renderer.cam.ox += dx;
      renderer.cam.oy += dy;
      renderer.invalidate();
      return;
    }
    if (drag.mode === 'orbit') {
      const dx = p.x - drag.x;
      const dy = p.y - drag.y;
      drag.x = p.x;
      drag.y = p.y;
      renderer.goal.yaw += dx * 0.008;
      renderer.goal.pitch = Math.max(0.34, Math.min(1.28, renderer.goal.pitch + dy * 0.004));
      return;
    }
    if (drag.mode === 'region') {
      const cell = cellAt(e);
      if (!cell) return;
      const x = Math.min(drag.x0, cell.x);
      const y = Math.min(drag.y0, cell.y);
      const w = Math.abs(cell.x - drag.x0) + 1;
      const h = Math.abs(cell.y - drag.y0) + 1;
      drag.rect = { x, y, w, h };
      renderer.setRegion(drag.rect);
      return;
    }
    if (drag.mode === 'paint') {
      const cell = cellAt(e);
      if (!cell) return;
      const key = cell.x + ',' + cell.y;
      if (key === lastCellKey) return;
      lastCellKey = key;
      paint(cell);
    }
  });

  function endDrag() {
    if (drag && drag.mode === 'region' && drag.rect) {
      regionStack.push(region);
      setRegion(drag.rect);
      if (window.Panel && Panel.toast) Panel.toast(`区域 ${drag.rect.w}×${drag.rect.h} 格 · 助手只在这里动`);
    }
    if (drag && drag.mode === 'paint' && strokeSnapshot) {
      undoStack.push(strokeSnapshot);
      redoStack.length = 0;
      strokeSnapshot = null;
      if (Panel.state.state === 'idle' || !Panel.state.active) Panel.render();
    }
    drag = null;
    lastCellKey = '';
    canvas.classList.remove('is-orbit');
  }

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => { if (!drag) renderer.setHover(null); });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = localPoint(e);
    renderer.zoomAt(e.deltaY < 0 ? 1.1 : 0.9, p.x, p.y);
  }, { passive: false });

  /* ---------- 手动编辑 ---------- */

  function pushUndo() {
    undoStack.push(World.snapshot(world, '手动编辑', 'user'));
    if (undoStack.length > 24) undoStack.shift();
    redoStack.length = 0;
  }

  function paint(cell) {
    const { x, y } = cell;
    const i = World.at(world, x, y);
    if (i < 0) return;
    const h = world.height[i];
    if (tool === 'raise') {
      if (h < 0 || h >= 3) { Panel.toast(h >= 3 ? '这里已经是最高一层' : '水面上不能堆山'); return; }
      world.height[i] = h + 1;
      if (world.type[i] === World.T.WATER) { Panel.toast('先用水体工具把水改掉'); return; }
      if (world.type[i] === World.T.ROAD || world.type[i] === World.T.FIELD) world.type[i] = World.T.GRASS;
    } else if (tool === 'water') {
      if (h < 0) return;
      if (World.objectAt(world, x, y)) { Panel.toast('这里有个物件挡着'); return; }
      world.height[i] = 0;
      world.type[i] = World.T.WATER;
      world.pier[i] = 0;
    } else if (tool === 'road') {
      if (h < 0 || world.type[i] === World.T.WATER) { Panel.toast('路要铺在陆地上'); return; }
      world.type[i] = World.T.ROAD;
    } else if (tool === 'tree') {
      if (!World.addObject(world, { type: 'pine', x, y, rot: 0 })) { Panel.toast('这里放不下'); return; }
    } else if (tool === 'house') {
      if (!World.addObject(world, { type: 'house', x, y, rot: 0 })) { Panel.toast('房屋要放在 2×2 的平地上'); return; }
    } else if (tool === 'furniture') {
      if (!World.addObject(world, { type: furKind, x, y, rot: furRot })) { Panel.toast('这里放不下这件家具'); return; }
    } else if (tool === 'erase') {
      const o = World.objectAt(world, x, y);
      if (o) {
        world.objects = world.objects.filter((q) => q !== o);
      } else if (h > 0) {
        world.height[i] = h - 1;
      } else if (world.type[i] !== World.T.GRASS && world.type[i] !== World.T.WATER) {
        world.type[i] = World.T.GRASS;
      }
    }
    world.version++;
    world.userEdits = (world.userEdits || 0) + 1;
    renderer.invalidate();
    renderer.addPuff(x, y, tool === 'water' ? 'water' : tool === 'tree' || tool === 'house' ? 'green' : 'dust');
  }

  /* ---------- 界面偏好：字号 / 动效 / 光标 / 键位（ASST-31 的一部分） ---------- */

  const UI_KEY = 'petit-clone-ui';
  const KEY_ACTIONS = [
    { id: 'grid', name: '网格开关', def: 'g' },
    { id: 'view', name: '2D / 3D', def: 'v' },
    { id: 'fit', name: '取景', def: 'f' },
    { id: 'immersive', name: '沉浸模式', def: 'h' },
    { id: 'tips', name: '欢迎提示', def: '?' },
  ];
  const UI_DEFAULTS = {
    scale: 'md',
    motion: true,
    cursor: 'default',
    quality: 'high',
    cellNums: false,
    lang: 'zh',
    illu: 'none',
    keys: {},
    tipsSeen: false,
    shotFooter: '',
    shotStats: true,
    shotThumb: true,
  };
  let ui = loadUi();

  function loadUi() {
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem(UI_KEY) || '{}') || {}; } catch (e) { raw = {}; }
    const out = { ...UI_DEFAULTS, ...raw };
    out.keys = Object.assign({}, raw.keys || {});
    return out;
  }
  function saveUi() {
    try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) { /* 存不下就算了 */ }
  }
  function keyOf(action) {
    return ui.keys[action] !== undefined ? ui.keys[action] : (KEY_ACTIONS.find((a) => a.id === action) || {}).def || '';
  }
  const EN_TOOLS = { browse: 'Pan', raise: 'Hill', water: 'Water', road: 'Road', tree: 'Tree', house: 'House', erase: 'Eraser', furniture: 'Furniture', region: 'Region' };
  const EN_HINT = {
    browse: '<b>Drag</b> to pan · <b>Wheel</b> to zoom · <b>Right-drag</b> to orbit',
    raise: '<b>Hold & drag</b> to raise the ground · up to 3 levels',
    water: '<b>Hold & drag</b> to paint ponds and streams',
    road: '<b>Hold & drag</b> to lay paths and plazas',
    tree: '<b>Click</b> to plant a tree',
    house: '<b>Click</b> to place a house · needs flat ground',
    erase: '<b>Click</b> to remove an object or lower the ground',
    furniture: '<b>Click</b> to place furniture · <b>R</b> to turn · pick table / chair / bed / cabinet above',
    region: '<b>Drag</b> to box the area the assistant may touch · a whole order outside it gets refused',
  };

  function applyUi() {
    document.body.dataset.uiscale = ui.scale || 'md';
    document.body.classList.toggle('no-motion', !ui.motion);
    document.body.classList.toggle('cursor-cross', ui.cursor === 'cross');
    if (renderer.setMotion) renderer.setMotion(!!ui.motion);
    if (renderer.setQuality) renderer.setQuality(ui.quality || 'high');
    if (renderer.setCellNums) renderer.setCellNums(!!ui.cellNums);
    applyLang();
    if (tool) $('hint').innerHTML = (ui.lang === 'en' ? EN_HINT[tool] : TOOL_HINT[tool]) || TOOL_HINT.browse;
  }

  /* 语言：只换界面骨架的文案（工具条 + 底部提示），地图与助手的话照旧 */
  function applyLang() {
    const en = ui.lang === 'en';
    document.querySelectorAll('#tools .tool').forEach((b) => {
      const span = b.querySelector('span');
      if (!span) return;
      if (!b.dataset.zh) b.dataset.zh = span.textContent;
      span.textContent = en ? EN_TOOLS[b.dataset.tool] || b.dataset.zh : b.dataset.zh;
    });
    document.documentElement.lang = en ? 'en' : 'zh-CN';
  }

  let immersive = false;
  function setImmersive(on) {
    immersive = on;
    document.body.classList.toggle('is-immersive', on);
    // 面板让位后地图变宽，画布要重新量一次尺寸并取景
    setTimeout(() => {
      renderer.resize();
      renderer.fit(0.92);
    }, 380);
    if (on) Panel.toast('沉浸模式 · 按 ' + (keyOf('immersive') || 'H').toUpperCase() + ' 或 Esc 回来');
  }

  function stepBack() {
    const s = undoStack.pop();
    if (!s) { Panel.toast('没有可以撤回的编辑'); return; }
    redoStack.push(World.snapshot(world, '重做前', 'user'));
    World.restore(world, s);
    renderer.invalidate();
    Panel.render();
    Panel.toast('撤回一步');
  }

  function stepForward() {
    if (!redoStack.length) { Panel.toast('没有可以重做的编辑'); return; }
    /* Checkpoint / Strict 档：重做也要点头（ASST-16） */
    const mode = Panel.state && Panel.state.settings ? Panel.state.settings.supervision : 'auto';
    if (mode !== 'auto') {
      $('redoModal').classList.add('is-open');
      return;
    }
    doForward();
  }

  function doForward() {
    const s = redoStack.pop();
    if (!s) { Panel.toast('没有可以重做的编辑'); return; }
    undoStack.push(World.snapshot(world, '再撤回', 'user'));
    World.restore(world, s);
    renderer.invalidate();
    Panel.render();
    Panel.toast('又做回来了');
  }

  function runKey(id) {
    if (id === 'grid') $('gridBtn').click();
    else if (id === 'view') $('viewBtn').click();
    else if (id === 'fit') { renderer.fit(0.92); Panel.toast('取景回来了'); }
    else if (id === 'immersive') setImmersive(!immersive);
    else if (id === 'tips') showTips(true);
  }

  $('redoOk').addEventListener('click', () => {
    $('redoModal').classList.remove('is-open');
    doForward();
  });

  window.addEventListener('keydown', (e) => {
    if (listening) return;
    const inField = /input|textarea|select/i.test(document.activeElement && document.activeElement.tagName);
    const key = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === 'z' && !inField) {
      e.preventDefault();
      if (tool === 'region' && regionStack.length) {
        setRegion(regionStack.pop());
        Panel.toast('撤回一次框选');
        return;
      }
      if (e.shiftKey) stepForward(); else stepBack();
      return;
    }
    if (e.key === 'Escape') {
      const open = document.querySelectorAll('.modal-mask.is-open');
      if (open.length) open.forEach((m) => m.classList.remove('is-open'));
      else if (immersive) setImmersive(false);
      return;
    }
    if (inField || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!key) return;
    /* 家具工具下 R 换朝向，免得和键位自定义抢 */
    if (key === 'r' && tool === 'furniture') {
      furRot = (furRot + 1) % 4;
      Panel.toast('换朝向 · 朝' + ['南', '东', '北', '西'][furRot]);
      return;
    }
    const hit = KEY_ACTIONS.find((a) => String(keyOf(a.id)).toLowerCase() === key);
    if (hit) runKey(hit.id);
  });

  /* ---------- 「外观与操作」弹窗 ---------- */

  let listening = '';
  function renderKeymap() {
    const row = $('keymapRow');
    if (!row) return;
    row.innerHTML = KEY_ACTIONS.map((a) => {
      const k = keyOf(a.id);
      const label = k ? (k.length === 1 ? k.toUpperCase() : k) : '空';
      return `<div class="keymap-item${listening === a.id ? ' is-listening' : ''}" data-key-item="${a.id}">
        <span>${a.name}</span>
        <button type="button" data-key-edit="${a.id}">${listening === a.id ? '按键…' : label}</button>
      </div>`;
    }).join('');
  }
  function openUi() {
    $('uiScaleSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('is-on', b.dataset.scale === ui.scale));
    $('cursorSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('is-on', b.dataset.cursor === ui.cursor));
    $('qualitySeg').querySelectorAll('button').forEach((b) => b.classList.toggle('is-on', b.dataset.quality === ui.quality));
    $('langSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('is-on', b.dataset.lang === ui.lang));
    $('illuSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('is-on', b.dataset.illu === ui.illu));
    $('cbCellNums').checked = !!ui.cellNums;
    $('cbMotion').checked = !!ui.motion;
    renderKeymap();
    $('uiModal').classList.add('is-open');
  }

  $('openUi').addEventListener('click', openUi);

  $('uiScaleSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-scale]');
    if (!b) return;
    ui.scale = b.dataset.scale;
    saveUi();
    applyUi();
    $('uiScaleSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x === b));
    Panel.toast(ui.scale === 'sm' ? '界面小一点' : ui.scale === 'lg' ? '界面大一点' : '界面回到标准大小');
  });

  $('cursorSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cursor]');
    if (!b) return;
    ui.cursor = b.dataset.cursor;
    saveUi();
    applyUi();
    $('cursorSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x === b));
  });

  $('cbMotion').addEventListener('change', () => {
    ui.motion = $('cbMotion').checked;
    saveUi();
    applyUi();
    Panel.toast(ui.motion ? '动效打开了' : '动效关掉了，施工不再有粒子');
  });

  $('qualitySeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-quality]');
    if (!b) return;
    ui.quality = b.dataset.quality;
    saveUi();
    applyUi();
    $('qualitySeg').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x === b));
    Panel.toast(ui.quality === 'low' ? '画质低：影子与飘动都关了' : ui.quality === 'mid' ? '画质中：影子留个大概' : '画质高：全画');
  });

  $('cbCellNums').addEventListener('change', () => {
    ui.cellNums = $('cbCellNums').checked;
    saveUi();
    applyUi();
    Panel.toast(ui.cellNums ? '每 5 格标了坐标' : '坐标收起来了');
  });

  $('langSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-lang]');
    if (!b) return;
    ui.lang = b.dataset.lang;
    saveUi();
    applyUi();
    $('langSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x === b));
    Panel.toast(ui.lang === 'en' ? 'Toolbar labels switched to English' : '工具条换回中文');
  });

  $('illuSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-illu]');
    if (!b) return;
    ui.illu = b.dataset.illu;
    saveUi();
    $('illuSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x === b));
    Panel.toast(ui.illu === 'none' ? '导图不放插画了' : '导图右下角会画一枚小插画');
  });

  $('keymapRow').addEventListener('click', (e) => {
    const b = e.target.closest('[data-key-edit]');
    if (!b) return;
    listening = listening === b.dataset.keyEdit ? '' : b.dataset.keyEdit;
    renderKeymap();
  });

  window.addEventListener('keydown', (e) => {
    if (!listening) return;
    e.preventDefault();
    e.stopPropagation();
    const which = listening;
    if (e.key === 'Escape') { listening = ''; renderKeymap(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      ui.keys[which] = '';
      listening = '';
      saveUi();
      renderKeymap();
      Panel.toast('这一项先空着');
      return;
    }
    const k = String(e.key || '').toLowerCase();
    if (!k || k.length > 8) return;
    const clash = KEY_ACTIONS.find((a) => a.id !== which && String(keyOf(a.id)).toLowerCase() === k);
    ui.keys[which] = k;
    if (clash) ui.keys[clash.id] = '';
    listening = '';
    saveUi();
    renderKeymap();
    Panel.toast(clash ? `「${k.toUpperCase()}」从「${clash.name}」挪过来了` : `改成「${k.toUpperCase()}」`);
  }, true);

  $('keymapReset').addEventListener('click', () => {
    ui.keys = {};
    saveUi();
    renderKeymap();
    Panel.toast('键位恢复出厂');
  });

  $('keymapExport').addEventListener('click', () => {
    const map = {};
    KEY_ACTIONS.forEach((a) => { map[a.id] = keyOf(a.id); });
    const blob = new Blob([JSON.stringify({ app: 'petit-clone', keys: map }, null, 2)], { type: 'application/json' });
    download('谷地工坊-键位-' + Date.now() + '.json', URL.createObjectURL(blob), true);
    Panel.toast('键位文件存到下载文件夹了');
  });

  $('keymapImport').addEventListener('click', () => $('keymapFile').click());
  $('keymapFile').addEventListener('change', () => {
    const f = $('keymapFile').files && $('keymapFile').files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const got = parseKeymap(text);
      if (!got) { Panel.toast('这份文件里没读出键位'); return; }
      ui.keys = Object.assign({}, ui.keys, got);
      saveUi();
      renderKeymap();
      Panel.toast(`读了 ${Object.keys(got).length} 个键位`);
    };
    reader.readAsText(f);
    $('keymapFile').value = '';
  });

  /* 支持两种：本页导出的 JSON，或一行一条的「action = key」文本 */
  function parseKeymap(text) {
    const out = {};
    try {
      const j = JSON.parse(text);
      const src = j && j.keys ? j.keys : j;
      if (src && typeof src === 'object') {
        Object.keys(src).forEach((k) => {
          if (KEY_ACTIONS.some((a) => a.id === k)) out[k] = String(src[k] || '').toLowerCase();
        });
        return Object.keys(out).length ? out : null;
      }
    } catch (e) { /* 不是 JSON，按文本读 */ }
    String(text || '').split(/\r?\n/).forEach((line) => {
      const m = line.match(/^\s*([a-z-]+)\s*[=:]\s*(\S+)\s*$/i);
      if (!m) return;
      const id = m[1].toLowerCase();
      if (KEY_ACTIONS.some((a) => a.id === id)) out[id] = m[2].toLowerCase();
    });
    return Object.keys(out).length ? out : null;
  }

  /* ---------- 欢迎提示 ---------- */

  function showTips(force) {
    if (!force && ui.tipsSeen) return;
    $('tipCard').hidden = false;
  }
  function hideTips() {
    $('tipCard').hidden = true;
  }
  $('tipClose').addEventListener('click', () => {
    ui.tipsSeen = true;
    saveUi();
    hideTips();
  });
  $('tipMore').addEventListener('click', () => {
    ui.tipsSeen = true;
    saveUi();
    hideTips();
    openUi();
  });

  applyUi();
  setTimeout(() => showTips(false), 700);

  /* ---------- 视图 ---------- */

  let view3d = true;
  function applyView() {
    renderer.setView(view3d ? '3d' : '2d');
    $('viewLabel').textContent = view3d ? '3D' : '2D';
    $('viewBtn').classList.toggle('is-on', view3d);
    setTimeout(() => renderer.fit(0.9), 80);
  }

  $('viewBtn').addEventListener('click', () => {
    view3d = !view3d;
    applyView();
    Panel.toast(view3d ? '把星球立起来看' : '摊平看整张图');
  });

  $('fitBtn').addEventListener('click', () => renderer.fit(0.92));

  const SCENES = [
    { id: 'day', label: '正午', color: '#7EA83F' },
    { id: 'dusk', label: '黄昏', color: '#D9A850' },
    { id: 'night', label: '夜里', color: '#6B7C96' },
  ];
  let sceneIdx = 0;
  $('sceneBtn').addEventListener('click', () => {
    sceneIdx = (sceneIdx + 1) % SCENES.length;
    scene = SCENES[sceneIdx].id;
    renderer.setScene(scene);
    $('sceneBtn').innerHTML = `<span class="chip-dot" style="background:${SCENES[sceneIdx].color}"></span>${SCENES[sceneIdx].label}`;
  });

  $('layerBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    const pop = $('layersPop');
    const r = $('layerBtn').getBoundingClientRect();
    pop.style.left = Math.max(12, r.left - 210) + 'px';
    pop.style.top = r.top + 'px';
    pop.classList.toggle('is-open');
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#layersPop') && !e.target.closest('#layerBtn')) $('layersPop').classList.remove('is-open');
  });

  function syncLayers() {
    renderer.setLayers({
      grid: $('cbGrid').checked,
      objects: $('cbObjects').checked,
      zones: $('cbZones').checked,
      labels: $('cbLabels').checked,
    });
    $('gridBtn').classList.toggle('is-on', $('cbGrid').checked);
  }
  ['cbGrid', 'cbObjects', 'cbZones', 'cbLabels'].forEach((id) => $(id).addEventListener('change', syncLayers));
  $('gridBtn').addEventListener('click', () => {
    $('cbGrid').checked = !$('cbGrid').checked;
    syncLayers();
  });

  /* ---------- 分享 ---------- */

  $('shareBtn').addEventListener('click', () => {
    $('shotFooter').value = ui.shotFooter || '';
    $('cbShotStats').checked = !!ui.shotStats;
    $('cbShotThumb').checked = !!ui.shotThumb;
    $('shareModal').classList.add('is-open');
  });

  $('shotFooter').addEventListener('input', () => {
    ui.shotFooter = $('shotFooter').value.slice(0, 60);
    saveUi();
  });
  $('cbShotStats').addEventListener('change', () => {
    ui.shotStats = $('cbShotStats').checked;
    saveUi();
  });
  $('cbShotThumb').addEventListener('change', () => {
    ui.shotThumb = $('cbShotThumb').checked;
    saveUi();
  });

  function download(name, url, revoke) {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (revoke) setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /* 分享图：把脚注与 3D 小样画在导出的那张图上（ASST-31 里示范图选项的简化版） */
  function shootPicture() {
    renderer.draw();
    const w = canvas.width;
    const h = canvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const g = out.getContext('2d');
    g.drawImage(canvas, 0, 0);

    const scale = Math.min(2, window.devicePixelRatio || 1);
    const footer = String(ui.shotFooter || '').trim();
    const stats = ui.shotStats
      ? `${World.W}×${World.H} 格 · ${world.objects.filter((o) => !o.dead).length} 件物件 · ${new Date().toLocaleDateString('zh-CN')}`
      : '';
    const line = [footer, stats].filter(Boolean).join('  ·  ');

    const pad = Math.round(18 * scale);
    const barH = line ? Math.round(34 * scale) : 0;
    if (barH) {
      const grad = g.createLinearGradient(0, h - barH - 30 * scale, 0, h);
      grad.addColorStop(0, 'rgba(253,251,224,0)');
      grad.addColorStop(1, 'rgba(253,251,224,0.94)');
      g.fillStyle = grad;
      g.fillRect(0, h - barH - 30 * scale, w, barH + 30 * scale);
      g.fillStyle = '#43413F';
      g.font = `500 ${Math.round(13 * scale)}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
      g.textBaseline = 'middle';
      g.fillText(line.length > 68 ? line.slice(0, 67) + '…' : line, pad, h - barH / 2);
    }

    if (ui.illu && ui.illu !== 'none') drawIllu(g, w, h, scale, barH);

    if (ui.shotThumb) {
      const tw = Math.round(196 * scale);
      const th = Math.round(110 * scale);
      const x = w - tw - pad;
      const y = pad;
      g.save();
      g.shadowColor = 'rgba(60,48,26,0.18)';
      g.shadowBlur = 14 * scale;
      g.fillStyle = 'rgba(255,253,242,0.94)';
      roundRectPath(g, x, y, tw, th, 12 * scale);
      g.fill();
      g.restore();
      const thumb = renderer.snapshotThumb(tw, th);
      if (thumb) {
        g.save();
        roundRectPath(g, x + 4 * scale, y + 4 * scale, tw - 8 * scale, th - 8 * scale, 9 * scale);
        g.clip();
        const img = new Image();
        img.onload = () => {
          g.drawImage(img, x + 4 * scale, y + 4 * scale, tw - 8 * scale, th - 8 * scale);
          finish();
        };
        img.onerror = () => finish();
        img.src = thumb;
        return;
      }
    }
    finish();

    function finish() {
      download('谷地工坊-复刻-' + Date.now() + '.png', out.toDataURL('image/png'));
      $('shareModal').classList.remove('is-open');
      Panel.toast('图片已存到下载文件夹');
    }
  }

  /* 导图插画（ASST-31 的「挑一张插画放进导出图」）：三枚矢量小图，画在右下角 */
  function drawIllu(g, w, h, scale, barH) {
    const s = 74 * scale;
    const pad = Math.round(18 * scale);
    const x = w - s - pad;
    const y = h - s - pad - (barH || 0);
    g.save();
    g.translate(x, y);
    g.scale(s / 100, s / 100);
    g.fillStyle = 'rgba(253,251,224,0.92)';
    roundRectPath(g, 0, 0, 100, 100, 22 * (100 / s));
    g.fill();
    g.lineWidth = 4;
    if (ui.illu === 'cat') {
      g.fillStyle = '#E5BD78';
      g.beginPath(); g.arc(50, 56, 27, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(26, 40); g.lineTo(33, 18); g.lineTo(46, 32); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(74, 40); g.lineTo(67, 18); g.lineTo(54, 32); g.closePath(); g.fill();
      g.fillStyle = '#43413F';
      g.beginPath(); g.arc(41, 54, 3.4, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(59, 54, 3.4, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#967654'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(50, 62); g.lineTo(46, 66); g.moveTo(50, 62); g.lineTo(54, 66); g.stroke();
      g.strokeStyle = '#967654'; g.lineWidth = 2.4;
      for (const dx of [-1, 0, 1]) {
        g.beginPath(); g.moveTo(32 + dx * 4, 66); g.lineTo(14 + dx * 4, 62 + dx * 4); g.stroke();
        g.beginPath(); g.moveTo(68 + dx * 4, 66); g.lineTo(86 + dx * 4, 62 + dx * 4); g.stroke();
      }
    } else if (ui.illu === 'leaf') {
      g.fillStyle = '#8BC6C5';
      g.beginPath();
      g.moveTo(50, 18);
      g.bezierCurveTo(82, 34, 82, 70, 50, 84);
      g.bezierCurveTo(18, 70, 18, 34, 50, 18);
      g.fill();
      g.strokeStyle = '#4F8B8A'; g.lineWidth = 3.4;
      g.beginPath(); g.moveTo(50, 28); g.lineTo(50, 78); g.stroke();
      g.lineWidth = 2.2;
      for (let i = 0; i < 4; i++) {
        const yy = 36 + i * 12;
        g.beginPath(); g.moveTo(50, yy); g.lineTo(37 - i, yy + 6); g.stroke();
        g.beginPath(); g.moveTo(50, yy); g.lineTo(63 + i, yy + 6); g.stroke();
      }
    } else {
      g.fillStyle = '#DA8EAA';
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 34 : 15;
        const px = 50 + Math.cos(a) * r;
        const py = 52 + Math.sin(a) * r;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath(); g.fill();
    }
    g.restore();
  }

  function roundRectPath(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  $('exportPng').addEventListener('click', shootPicture);

  $('exportJson').addEventListener('click', () => {
    renderer.draw();
    const data = {
      app: 'petit-clone',
      version: 1,
      size: [World.W, World.H],
      height: Array.from(world.height),
      type: Array.from(world.type),
      pier: Array.from(world.pier),
      objects: world.objects.filter((o) => !o.dead),
      savedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    download('谷地工坊-复刻-' + Date.now() + '.json', URL.createObjectURL(blob), true);
    $('shareModal').classList.remove('is-open');
    Panel.toast('存档已存到下载文件夹');
  });

  $('importJson').addEventListener('click', () => $('importFile').click());

  /* 一条链接：整座岛编进 #，点开就还原（不带任何密钥） */
  $('exportLink').addEventListener('click', async () => {
    renderer.draw();
    const code = World.packWorld(world);
    const base = location.href.split('#')[0];
    const url = base + '#island=' + code;
    $('linkField').value = url;
    $('linkBox').hidden = false;
    try {
      await navigator.clipboard.writeText(url);
      Panel.toast('链接已复制，发给谁都能打开这座岛');
    } catch (e) {
      $('linkField').focus();
      $('linkField').select();
      Panel.toast('链接已生成，手动复制一下');
    }
    $('linkField').addEventListener('change', () => {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(World.saveState(world))); } catch (err) { /* 忽略 */ }
    });
  });

  $('linkCopy').addEventListener('click', async () => {
    const v = $('linkField').value;
    if (!v) return;
    try {
      await navigator.clipboard.writeText(v);
      Panel.toast('已复制');
    } catch (e) {
      $('linkField').focus();
      $('linkField').select();
    }
  });

  /* 换一座岛：先把正在跑的活儿停下，再换地形（ASST-26：换图即停） */
  $('newIsland').addEventListener('click', () => {
    if (Panel.stopTask) Panel.stopTask('map');
    const seed = (Date.now() % 1000000) + 1;
    const next = World.makeWorld(seed);
    World.restore(world, {
      height: Array.from(next.height),
      type: Array.from(next.type),
      pier: Array.from(next.pier),
      objects: [],
    });
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(World.saveState(world))); } catch (e) { /* 忽略 */ }
    renderer.setZones && renderer.setZones([]);
    renderer.invalidate();
    renderer.fit(0.9);
    renderer.draw();
    Panel.render();
    $('shareModal').classList.remove('is-open');
    Panel.toast('换了一座岛 · 种子 ' + seed);
  });

  $('importFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.height) || data.height.length !== World.W * World.H) throw new Error('bad');
      World.restore(world, {
        height: data.height,
        type: data.type,
        pier: data.pier || new Array(World.W * World.H).fill(0),
        objects: data.objects || [],
      });
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(World.saveState(world))); } catch (err) { /* 忽略 */ }
      renderer.invalidate();
      renderer.fit(0.9);
      renderer.draw();
      $('shareModal').classList.remove('is-open');
      Panel.toast('存档已打开');
    } catch (err) {
      Panel.toast('这份存档读不了');
    }
    e.target.value = '';
  });

  $('resetWorld').addEventListener('click', () => {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* 忽略 */ }
    location.reload();
  });

  /* ---------- 启动 ---------- */
  function boot() {
    /* 打开带 #island= 的链接：先按链接还原，再交给后续存档 */
    try {
      const m = String(location.hash || '').match(/island=([A-Za-z0-9\-_]+)/);
      if (m) {
        const st = World.unpackWorld(m[1]);
        if (st) {
          World.restore(world, st);
          try { localStorage.setItem(SAVE_KEY, JSON.stringify(World.saveState(world))); } catch (e) { /* 忽略 */ }
        }
      }
    } catch (e) { /* 链接坏了就当没带 */ }
    renderer.resize();
    renderer.fit(0.9);
    renderer.draw();
    Panel.init({ world, renderer });
    Ops.init({ onApplyRecipe: (rec) => Panel.applyRecipe(rec) });
    setTool('browse');
    applyView();
    $('viewBtn').classList.add('is-on');

    const ro = new ResizeObserver(() => {
      renderer.resize();
      renderer.draw();
    });
    ro.observe($('stage'));

    // 开局先让地图动一下，像刚打开
    setTimeout(() => renderer.fit(0.9), 60);
  }

  renderer.attach(canvas);
  boot();

  /* 给意图路由用的一层薄壳：助手改界面偏好都走这里（ASST-31/33） */
  window.Prefs = {
    get: () => ({ ...ui, keys: { ...ui.keys } }),
    set(patch) {
      Object.assign(ui, patch || {});
      saveUi();
      applyUi();
      if ($('uiModal').classList.contains('is-open')) {
        $('uiScaleSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('is-on', b.dataset.scale === ui.scale));
        $('cursorSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('is-on', b.dataset.cursor === ui.cursor));
        $('cbMotion').checked = !!ui.motion;
        renderKeymap();
      }
    },
    setImmersive: (on) => setImmersive(!!on),
    resetKeys() {
      ui.keys = {};
      saveUi();
      renderKeymap();
      Panel.toast('键位恢复出厂');
    },
    showTips: (force) => showTips(!!force),
    openUi,
  };

  window.__app = { world, renderer, get tool() { return tool; }, setTool, undoStack, redoStack, getRegion: () => region, setRegion, clearRegion, drawIllu, shootPicture, ui: () => ui, geomAudit: (w0) => World.geomAudit(w0 || world) };
})();



