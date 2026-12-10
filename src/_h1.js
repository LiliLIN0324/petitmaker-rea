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

  /* A) 街区：主街/广场/入口/站位，以及 lead 分派 */
  const it = window.Intent.route('铺满整个街区', window.__app.world, []);
  if (it && it.plan) {
    const p = it.plan;
    console.log('A_TITLE=' + p.title + ' zones=' + p.zones.map((z) => z.label + ':' + (z.kind || 'zone')).join(','));
    const lead = p.stages.filter((s) => s.lead)[0];
    console.log('A_LEAD=' + (lead ? lead.children.length + ' 个 helper' : 'none'));
    console.log('A_STAGES=' + p.stages.map((s) => s.label).join(' / '));
    const counts = {};
    p.stages.forEach((s) => (s.ops || []).forEach((op) => {
      const k = op.t === 'objects' ? op.kind : op.t;
      counts[k] = (counts[k] || 0) + ((op.cells || []).length);
    }));
    console.log('A_OPS=' + JSON.stringify(counts));
  } else {
    console.log('A_ROUTE=null');
  }

  /* B) 真跑一遍，看 lead 派单与回执 */
  $('setProvider').value = 'local';
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('铺满整个街区');
  await sleep(1200);
  const s1 = await settle(['await', 'error'], 9000);
  console.log('B_PLAN=' + s1 + ' children=' + (P.state.active.plan ? P.state.active.plan.stages.filter((x) => x.children).length : '-'));
  const ok = document.querySelector('[data-act="approve"]');
  if (ok) ok.click();
  const s2 = await settle(['done', 'await-step', 'error'], 40000);
  console.log('B_BUILD=' + s2);
  if (s2 === 'await-step') {
    document.querySelector('[data-act="approve-step"]').click();
    const s3 = await settle(['done', 'error'], 40000);
    console.log('B_BUILD2=' + s3);
  }
  const res = (P.state.active.results || []).map((r) => r.detail).join(' | ');
  console.log('B_RESULTS=' + res.slice(0, 160));

  /* C) 蓝图库：删掉 → 待删 → 拿回来 */
  $('bpBtn').click();
  await sleep(200);
  const cards = document.querySelectorAll('.bp-card');
  console.log('C_CARDS=' + cards.length);
  const del = document.querySelector('[data-bp-del]');
  if (del) {
    del.click();
    await sleep(300);
    console.log('C_TRASH=' + document.querySelector('.bp-folder[data-folder^="待删"]') ? 'yes' : 'no');
    const back = document.querySelector('[data-bp-restore]');
    if (back) { back.click(); await sleep(300); }
    console.log('C_RESTORED=' + (document.querySelector('.bp-folder[data-folder="未分组"]') ? 'yes' : 'no'));
  }
})();
