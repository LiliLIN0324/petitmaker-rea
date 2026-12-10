(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;

  $('setProvider').value = 'local';
  $('saveSettings').click();
  await sleep(350);
  console.log('CONN=' + P.state.connected + ' prov=' + P.state.settings.provider);

  /* 1) 区域：画一个 8×8 的小框，再让它铺满整片街区 */
  window.__app.setRegion({ x: 12, y: 12, w: 8, h: 8 });
  $('setProvider').value = 'local';
  P.sendOrder('铺满整个街区');
  await sleep(2600);
  const t1 = P.state.active;
  console.log('REGION_STATE=' + P.state.state + ' kind=' + (t1.error && t1.error.kind));
  console.log('REGION_TITLE=' + $('stateTitle').textContent + ' / ' + $('stateSub').textContent);
  console.log('REGION_TEXT=' + (t1.error ? t1.error.text.slice(0, 50) : '-'));
  console.log('REGION_BADGE=' + ((document.querySelector('.result-badge') || {}).textContent || '-').trim());
  console.log('MAP_UNCHANGED=' + (window.__app.world.objects.filter((o) => !o.dead).length));

  /* 2) 清掉区域后，同一个订单应当能出计划 */
  window.__app.clearRegion();
  P.sendOrder('铺满整个街区');
  await sleep(2600);
  console.log('NOREGION_STATE=' + P.state.state + ' stages=' + (P.state.active.plan ? P.state.active.plan.stages.length : '-'));

  /* 3) 按标注建 */
  window.__app.renderer.setZones([
    { label: '入口', x: 8, y: 8, w: 3, h: 2 },
    { label: '菜地', x: 20, y: 20, w: 4, h: 3 },
    { label: '保留', x: 30, y: 30, w: 2, h: 2 },
    { label: '凉亭', x: 14, y: 26, w: 2, h: 2 },
  ]);
  P.sendOrder('按标注建');
  await sleep(2600);
  const p = P.state.active.plan;
  console.log('ZPLAN=' + P.state.state + ' stages=' + (p ? p.stages.length : '-') + ' title=' + (p ? p.title : '-'));
  console.log('ZSUM=' + (p ? p.summary : '-'));
  console.log('ZFOOT=' + (p ? p.footNote : '-'));
  console.log('ANNOT_BTN=' + (document.querySelector('[data-act="undo-annot"]') ? 'yes' : 'no'));

  /* 4) 标注撤回：点一次应当退到上一版 */
  const before = window.__app.renderer.getZones().length;
  const btn = document.querySelector('[data-act="undo-annot"]');
  if (btn) btn.click();
  await sleep(300);
  console.log('ANNOT_UNDO=' + before + '->' + window.__app.renderer.getZones().length);

  /* 5) 重做审批：Strict 档下点重做应当先弹窗 */
  P.state.settings.supervision = 'strict';
  window.__app.undoStack.push(JSON.parse(JSON.stringify({ height: window.__app.world.height.slice(), type: window.__app.world.type.slice(), objects: [] })));
  window.__app.redoStack.push(JSON.parse(JSON.stringify(window.__app.world)));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true }));
  await sleep(200);
  console.log('REDO_MODAL=' + ($('redoModal').classList.contains('is-open') ? 'open' : 'closed'));
})();
