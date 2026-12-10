(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;

  $('setProvider').value = 'local';
  $('saveSettings').click();
  await sleep(350);

  window.__app.setRegion({ x: 12, y: 12, w: 8, h: 8 });
  P.sendOrder('铺满整个街区');
  await sleep(2400);
  console.log('A=' + P.state.state + ' kind=' + (P.state.active.error && P.state.active.error.kind));

  window.__app.clearRegion();
  console.log('REGION_NOW=' + JSON.stringify(window.__app.getRegion()));
  P.sendOrder('铺满整个街区');
  await sleep(2600);
  const t = P.state.active;
  console.log('B=' + P.state.state + ' kind=' + (t.error && t.error.kind) + ' text=' + (t.error ? t.error.text.slice(0, 60) : '-'));
  console.log('B_PLAN=' + (t.plan ? t.plan.stages.length : '-'));

  window.__app.renderer.setZones([{ label: '入口', x: 8, y: 8, w: 3, h: 2 }, { label: '菜地', x: 20, y: 20, w: 4, h: 3 }]);
  try {
    const it = window.Intent.route('按标注建', window.__app.world, window.__app.renderer.getZones());
    console.log('ROUTE=' + (it ? it.kind : 'null') + ' stages=' + (it && it.plan ? it.plan.stages.length : '-') + ' sum=' + (it && it.plan ? it.plan.summary : '-'));
  } catch (e) {
    console.log('ROUTE_ERR=' + e.message);
  }
  P.sendOrder('按标注建');
  await sleep(2200);
  console.log('C=' + P.state.state + ' kind=' + (P.state.active.error && P.state.active.error.kind) + ' plan=' + (P.state.active.plan ? P.state.active.plan.stages.length : '-'));
})();
