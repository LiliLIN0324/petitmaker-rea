(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;
  $('setProvider').value = 'local';
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('铺满整个街区');
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    if (P.state.active && P.state.active.status === 'await') break;
    await sleep(250);
  }
  console.log('STATE=' + (P.state.active && P.state.active.status) + ' zones=' + (window.__app.renderer.getZones() || []).length);
  console.log('KINDS=' + (window.__app.renderer.getZones() || []).map((z) => z.label + ':' + (z.kind || 'zone')).join(','));
})();
