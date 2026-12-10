(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const thumb = window.__app.renderer.snapshotThumb(300, 150);
  localStorage.setItem('petit-clone-blueprints', JSON.stringify([
    { id: 'b1', name: '东岸两棵松', folder: '东岸', summary: '', zones: [], stages: [{ label: '栽松树', ops: [] }, { label: '点灯', ops: [] }], thumb, uses: 2 },
    { id: 'b2', name: '湾边小渔村', folder: '湾边', summary: '', zones: [], stages: [{ label: '铺路', ops: [] }], thumb, uses: 0 },
    { id: 'b3', name: '院落套件', folder: '东岸', summary: '', zones: [], stages: [{ label: '铺开套件', ops: [] }], thumb, uses: 1 },
  ]));
  $('bpBtn').click();
  await sleep(400);
  $('bpFolderNew').value = '新的一块地';
  console.log('FOLDERS=' + document.querySelectorAll('.bp-folder').length + ' CARDS=' + document.querySelectorAll('.bp-card').length);
})();
