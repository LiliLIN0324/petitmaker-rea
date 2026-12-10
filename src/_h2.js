(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const thumb = window.__app.renderer.snapshotThumb(300, 150);
  localStorage.setItem('petit-clone-blueprints', JSON.stringify([
    { id: 'b1', name: '甲', folder: '东岸', stages: [{ label: 'a', ops: [] }], thumb, uses: 0 },
    { id: 'b2', name: '乙', folder: '东岸', stages: [{ label: 'b', ops: [] }], thumb, uses: 0 },
    { id: 'b3', name: '丙', folder: '湾边', stages: [{ label: 'c', ops: [] }], thumb, uses: 0 },
  ]));
  $('bpBtn').click();
  await sleep(300);
  console.log('CARDS=' + document.querySelectorAll('.bp-card').length + ' FOLDERS=' + document.querySelectorAll('.bp-folder').length);

  /* 排序：把「乙」往前挪一位 */
  const down = document.querySelector('[data-bp-up="b2"]');
  if (down) down.click();
  await sleep(250);
  console.log('ORDER=' + Array.from(document.querySelectorAll('.bp-folder[data-folder="东岸"] .bp-name')).map((e) => e.textContent).join(','));

  /* 删掉 → 待删 → 拿回来 */
  document.querySelector('[data-bp-del="b1"]').click();
  await sleep(300);
  console.log('TRASH=' + (document.querySelector('.bp-folder[data-folder^="待删"]') ? 'yes' : 'no'));
  console.log('TRASH_ACTIONS=' + document.querySelectorAll('[data-bp-restore]').length + '/' + document.querySelectorAll('[data-bp-forever]').length);
  document.querySelector('[data-bp-restore]').click();
  await sleep(300);
  console.log('BACK=' + (document.querySelector('.bp-folder[data-folder="未分组"]') ? 'yes' : 'no'));
  console.log('COUNT=' + document.querySelectorAll('.bp-card').length);
})();
