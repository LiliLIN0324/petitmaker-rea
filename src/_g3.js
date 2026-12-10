(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;
  const settle = async (max) => {
    const t0 = Date.now();
    while (Date.now() - t0 < max) {
      const s = P.state.state;
      if (s !== 'thinking' && s !== 'building') return s;
      await sleep(200);
    }
    return P.state.state;
  };

  $('setProvider').value = 'local';
  $('saveSettings').click();
  await sleep(300);

  /* 1) 区域 8×8 里不许铺满整片街区 */
  window.__app.setRegion({ x: 12, y: 12, w: 8, h: 8 });
  P.sendOrder('铺满整个街区');
  await sleep(900);
  const s1 = await settle(9000);
  const t1 = P.state.active;
  console.log('A_STATE=' + s1 + ' kind=' + (t1.error && t1.error.kind) + ' plan=' + (t1.plan ? t1.plan.stages.length : '-'));
  console.log('A_BADGE=' + ((document.querySelector('.result-badge') || {}).textContent || '-').trim());
  console.log('A_TEXT=' + (t1.error ? t1.error.text.slice(0, 46) : '-'));

  /* 2) 清掉区域，同一订单应当能出计划 */
  window.__app.clearRegion();
  P.sendOrder('铺满整个街区');
  await sleep(900);
  const s2 = await settle(9000);
  console.log('B_STATE=' + s2 + ' plan=' + (P.state.active.plan ? P.state.active.plan.stages.length : '-'));

  /* 3) 按标注建 */
  window.__app.renderer.setZones([
    { label: '入口', x: 8, y: 8, w: 3, h: 2 },
    { label: '菜地', x: 20, y: 20, w: 4, h: 3 },
    { label: '保留', x: 30, y: 30, w: 2, h: 2 },
    { label: '凉亭', x: 14, y: 26, w: 2, h: 2 },
  ]);
  const it = window.Intent.route('按标注建', window.__app.world, window.__app.renderer.getZones());
  console.log('ROUTE=' + (it ? it.kind : 'null') + ' stages=' + (it && it.plan ? it.plan.stages.length : '-'));
  P.sendOrder('按标注建');
  await sleep(700);
  const s3 = await settle(6000);
  const t3 = P.state.active;
  console.log('C_STATE=' + s3 + ' title=' + (t3.plan ? t3.plan.title : '-') + ' stages=' + (t3.plan ? t3.plan.stages.length : '-'));
  console.log('C_SUM=' + (t3.plan ? t3.plan.summary : '-'));
  console.log('C_FOOT=' + (t3.plan ? t3.plan.footNote : '-'));
  console.log('C_ANNOT_BTN=' + (document.querySelector('[data-act="undo-annot"]') ? 'yes' : 'no'));

  /* 4) 区域 UI：切工具再切回来，区域还在 */
  window.__app.setTool('region');
  console.log('TOOL=' + window.__app.tool);
  window.__app.setTool('browse');
  console.log('REGION_KEPT=' + JSON.stringify(window.__app.getRegion()));
})();
