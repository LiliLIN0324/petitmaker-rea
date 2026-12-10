(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;

  /* 地图上放两个标注，再看送进模型的请求里有没有带上（ASST-22） */
  if (window.__app && window.__app.renderer) {
    window.__app.renderer.setZones([
      { label: '入口', x: 4, y: 5, w: 3, h: 2 },
      { label: '菜地', x: 20, y: 18, w: 4, h: 3 },
    ]);
  }
  let body = '';
  const realFetch = window.fetch;
  window.fetch = function (u, o) {
    if (o && o.body && String(u).indexOf('/chat/completions') >= 0) body = String(o.body);
    return realFetch.apply(this, arguments);
  };

  $('setProvider').value = 'custom';
  $('setBase').value = 'http://127.0.0.1:11434';
  $('setKey').value = 'k';
  $('setModel').value = 'qwen2.5:1.5b';
  if (!$('setReal').checked) $('setReal').click();
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('在南边种几棵树');
  await sleep(2500);
  const has1 = body.indexOf('入口') >= 0 && body.indexOf('菜地') >= 0;
  console.log('ZONES_IN_REQ=' + (has1 ? 'yes' : 'no'));
  const m = body.match(/"zones":\[[^\]]*\]/);
  console.log('ZONES_JSON=' + (m ? m[0].slice(0, 120) : 'none'));
  console.log('STATE=' + P.state.state);
  window.fetch = realFetch;
})();

