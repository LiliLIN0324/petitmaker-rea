(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;
  const cv = $('map');
  const r = cv.getBoundingClientRect();
  const cx = r.width / 2;
  const cy = r.height / 2;

  window.__app.setTool('region');
  const hit = window.__app.renderer.hitTest(cx, cy);
  console.log('HIT=' + JSON.stringify(hit));
  const fire = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 1 }));
  fire('pointerdown', cx - 30, cy - 30);
  fire('pointermove', cx + 30, cy + 30);
  await sleep(80);
  console.log('PREVIEW=' + JSON.stringify(window.__app.getRegion()));
  fire('pointerup', cx + 30, cy + 30);
  await sleep(300);
  console.log('DRAWN=' + JSON.stringify(window.__app.getRegion()));
  console.log('REGION_NODES=' + document.body.dataset.region);

  /* 区域内的订单 */
  $('setProvider').value = 'local';
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('在南边种两棵树');
  await sleep(1800);
  console.log('ORDER=' + (P.state.active && P.state.active.status) + ' kind=' + (P.state.active && P.state.active.error && P.state.active.error.kind));
})();
