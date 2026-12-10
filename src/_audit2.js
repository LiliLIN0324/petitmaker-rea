(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;
  const errText = () => { const el = document.querySelector('.err-text'); return el ? el.innerText.slice(0, 80) : 'none'; };

  /* A) 死端口：应判「完全没回应」 */
  $('setProvider').value = 'custom';
  $('setBase').value = 'http://127.0.0.1:9';
  $('setKey').value = 'k';
  if (!$('setReal').checked) $('setReal').click();
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('在岛上摆三间房子');
  await sleep(6000);
  console.log('A_DEAD=' + errText());

  /* B) 挂起不回的地址：停下应当掐掉请求，3 秒后不该出错误卡 */
  $('setBase').value = 'http://10.255.255.1:11434';
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('沿着水边铺一条路');
  await sleep(1200);
  const t = P.state.active;
  console.log('B_BEFORE=' + (t && t.status) + ' ctrl=' + (t && t._ctrl ? 'live' : 'missing'));
  P.stopTask();
  await sleep(6000);
  console.log('B_AFTER=' + (P.state.active && P.state.active.status) + ' ctrl=' + (P.state.active && P.state.active._ctrl ? 'live' : 'cleared'));
  console.log('B_ERRTEXT=' + errText());
  console.log('B_TITLE=' + $('stateTitle').textContent);
})();
