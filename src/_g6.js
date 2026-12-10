(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;
  const settle = async (want, max) => {
    const t0 = Date.now();
    while (Date.now() - t0 < max) {
      const s = P.state.active && P.state.active.status;
      if (want.indexOf(s) >= 0) return s;
      await sleep(250);
    }
    return P.state.active && P.state.active.status;
  };

  $('setProvider').value = 'local';
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('在岛上种三棵树');
  const s1 = await settle(['await', 'error', 'clarify'], 8000);
  console.log('PLAN=' + s1 + ' stages=' + (P.state.active.plan ? P.state.active.plan.stages.length : '-'));
  console.log('ZONES_ON_MAP=' + (window.__app.renderer.getZones() || []).length);
  const ok = document.querySelector('[data-act="approve"]');
  if (ok) ok.click();
  const s2 = await settle(['done', 'error'], 20000);
  console.log('DONE=' + s2 + ' changes=' + (P.state.active.receipt ? P.state.active.receipt.tiles + P.state.active.receipt.objects : '-'));
  console.log('ZONES_AFTER=' + (window.__app.renderer.getZones() || []).length);
  console.log('RECEIPT=' + ((document.querySelector('.sheet') || {}).innerText || '').slice(0, 40).replace(/\n/g, ' '));
})();
