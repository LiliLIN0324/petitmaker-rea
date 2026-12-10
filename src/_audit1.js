(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;

  /* 1) ASST-02：光一个 sk- 前缀不许猜 */
  $('setProvider').value = 'auto';
  $('setKey').value = 'sk-abcdef123456';
  $('saveSettings').click();
  await sleep(200);
  console.log('ASST02_HINT=' + $('keyHint').textContent.slice(0, 40));
  console.log('ASST02_PROV=' + (P.state.settings.provider || 'none'));

  /* 2) ASST-06：地址完全没回应时的判定 */
  $('setProvider').value = 'custom';
  $('setBase').value = 'http://127.0.0.1:9';
  $('setKey').value = 'k';
  if (!$('setReal').checked) $('setReal').click();
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('在岛上摆三间房子');
  await sleep(5000);
  const card = document.querySelector('.error-card');
  console.log('ASST06_KIND=' + (card ? card.dataset.kind || '' : 'nocare') + ' | ' + (card ? card.innerText.replace(/\s+/g, ' ').slice(0, 90) : ''));
  console.log('ASST06_STATE=' + P.state.state);

  /* 3) ASST-12：停下后不再有请求，也不该冒出错误卡 */
  const t = P.state.active;
  console.log('ASST12_CTRL=' + (t && t._ctrl ? 'live' : 'missing'));
  if (t) {
    P.stopTask();
    await sleep(3000);
    console.log('ASST12_AFTER=' + P.state.state + '/' + (P.state.active && P.state.active.status) + ' ctrl=' + (P.state.active && P.state.active._ctrl ? 'live' : 'cleared'));
    console.log('ASST12_CARD=' + (document.querySelector('.error-card') ? 'error-card!' : 'none'));
  }

  /* 4) ASST-26：换岛停下来的说法 */
  $('newIsland').click();
  await sleep(400);
  console.log('ASST26_TOAST=' + (document.querySelector('.toast, #toast') ? document.querySelector('.toast, #toast').innerText : ''));
  console.log('ASST26_SUB=' + $('stateSub').textContent);
})();
