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
  let strokeSnapshot = null;
  let drag = null;
  let lastCellKey = '';
  let scene = 'day';

  const TOOL_HINT = {
    browse: '<b>拖动</b>平移 · <b>滚轮</b>缩放 · <b>右键</b>转视角',
    raise: '<b>按住拖动</b>堆高地面 · 最高三层',
    water: '<b>按住拖动</b>画出水塘与溪流',
    road: '<b>按住拖动</b>铺出小径与广场',
    tree: '<b>点一下</b>种一棵树',
    house: '<b>点一下</b>放一间房 · 需要平地',
    erase: '<b>点一下</b>收走物件或削低地面',
  };

  const TOOL_NAMES = { browse: '浏览', raise: '山体', water: '水体', road: '路面', tree: '种树', house: '房屋', erase: '橡皮' };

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
  }

  document.querySelectorAll('#tools .tool').forEach((b) => {
    b.addEventListener('click', () => setTool(b.dataset.tool));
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
    canvas.setPointerCapture(e.pointerId);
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
    if (drag && drag.mode === 'paint' && strokeSnapshot) {
      undoStack.push(strokeSnapshot);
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

  /* ---------- 快捷键（ASST-31 的一部分） ---------- */

  let immersive = false;
  function setImmersive(on) {
    immersive = on;
    document.body.classList.toggle('is-immersive', on);
    // 面板让位后地图变宽，画布要重新量一次尺寸并取景
    setTimeout(() => {
      renderer.resize();
      renderer.fit(0.92);
    }, 380);
    if (on) Panel.toast('沉浸模式 · 按 H 或 Esc 回来');
  }

  window.addEventListener('keydown', (e) => {
    const inField = /input|textarea|select/i.test(document.activeElement && document.activeElement.tagName);
    const key = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === 'z' && !inField) {
      e.preventDefault();
      const s = undoStack.pop();
      if (s) {
        World.restore(world, s);
        renderer.invalidate();
        Panel.render();
        Panel.toast('撤回一步');
      }
      return;
    }
    if (e.key === 'Escape') {
      const open = document.querySelectorAll('.modal-mask.is-open');
      if (open.length) open.forEach((m) => m.classList.remove('is-open'));
      else if (immersive) setImmersive(false);
      return;
    }
    if (inField || e.ctrlKey || e.metaKey || e.altKey) return;

    if (key === 'g') { $('gridBtn').click(); }
    else if (key === 'v') { $('viewBtn').click(); }
    else if (key === 'f') { renderer.fit(0.92); Panel.toast('取景回来了'); }
    else if (key === 'h') { setImmersive(!immersive); }
  });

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

  $('shareBtn').addEventListener('click', () => $('shareModal').classList.add('is-open'));

  function download(name, url, revoke) {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (revoke) setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  $('exportPng').addEventListener('click', () => {
    renderer.draw();
    const url = canvas.toDataURL('image/png');
    download('谷地工坊-复刻-' + Date.now() + '.png', url);
    $('shareModal').classList.remove('is-open');
    Panel.toast('图片已存到下载文件夹');
  });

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
    if (Panel.stopTask) Panel.stopTask();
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

  window.__app = { world, renderer, get tool() { return tool; }, setTool, undoStack };
})();

