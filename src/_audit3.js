(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const P = window.Panel;
  const errText = () => { const el = document.querySelector('.err-text'); return el ? el.innerText.slice(0, 90) : 'none'; };

  $('setProvider').value = 'custom';
  $('setBase').value = 'http://127.0.0.1:8899';
  $('setKey').value = 'k';
  if (!$('setReal').checked) $('setReal').click();
  $('saveSettings').click();
  await sleep(300);
  P.sendOrder('在岛上摆三间房子');
  await sleep(6000);
  console.log('CORS_TEXT=' + errText());
})();
