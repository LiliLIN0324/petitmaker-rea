(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;

  $('setProvider').value = 'local';
  $('saveSettings').click();
  await sleep(300);

  /* A) 区域笔：拖一个框出来（合成指针事件） */
  window.__app.setTool('region');
  const cv = $('map');
  const r = cv.getBoundingClientRect();
  const fire = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 1 }));
  fire('pointerdown', r.width * 0.4, r.height * 0.4);
  fire('pointermove', r.width * 0.55, r.height * 0.55);
  fire('pointerup', r.width * 0.55, r.height * 0.55);
  await sleep(300);
  console.log('DRAWN=' + JSON.stringify(window.__app.getRegion()));
  console.log('TOOL=' + window.__app.tool);

  /* B) 出计划（本地规划器），看越界回执 */
  P.sendOrder('在南边种几棵树');
  await sleep(1600);
  const t = P.state.active;
  console.log('B_STATUS=' + (t && t.status) + ' kind=' + (t && t.error && t.error.kind));

  /* C) 区域内的订单应当放行：先把区域放大到全岛 */
  window.__app.setRegion({ x: 1, y: 1, w: 36, h: 36 });
  P.sendOrder('在东边种两棵树');
  await sleep(2000);
  const t2 = P.state.active;
  console.log('C_STATUS=' + (t2 && t2.status) + ' plan=' + (t2 && t2.plan ? t2.plan.stages.length : '-'));

  /* D) 蓝图库：存一份 → 改名 → 挪文件夹 → 导出 → 导入 */
  $('bpBtn').click();
  await sleep(200);
  if (t2 && t2.status === 'await') {
    $('bpFolderNew').value = '东岸';
    $('bpSave').click();
    await sleep(300);
  }
  console.log('BP_CARDS=' + document.querySelectorAll('.bp-card').length + ' folders=' + document.querySelectorAll('.bp-folder').length);
  const ren = document.querySelector('[data-bp-rename]');
  if (ren) {
    ren.click();
    await sleep(100);
    const inp = document.querySelector('.bp-rename-input');
    inp.value = '东岸两棵松';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(300);
  }
  console.log('BP_NAME=' + (document.querySelector('.bp-name') || {}).textContent);
  const mv = document.querySelector('[data-bp-move]');
  if (mv) {
    mv.value = '__new';
    mv.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(200);
  }
  console.log('BP_MOVE_OPTIONS=' + (document.querySelectorAll('[data-bp-move] option').length));

  /* E) 导出前先看说明 */
  $('bpExport').click();
  await sleep(150);
  console.log('NOTICE_SHOWN=' + (!$('bpNotice').hidden));
})();
