// Headless-Chrome E2E smoke for the rea replica: local planner full job + pause / reload / resume.
// Usage: node rea_e2e.mjs <outDir>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE_URL = 'file:///C:/%E8%B0%B7%E5%9C%B0%E5%B7%A5%E5%9D%8Area/index.html';
const outDir = process.argv[2] || '.';
fs.mkdirSync(outDir, { recursive: true });
const port = 9455;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rea-e2e-'));
const proc = spawn(CHROME, [
  '--headless=new', '--force-device-scale-factor=1', '--no-first-run', '--disable-extensions',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--hide-scrollbars',
  '--window-size=1440,900', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, PAGE_URL,
], { stdio: 'ignore' });
process.on('exit', () => { try { proc.kill('SIGKILL'); } catch {} });

const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);

let targets = null;
for (let i = 0; i < 60; i++) {
  try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); targets = await r.json(); if (targets.some(t => t.type === 'page' && t.url.startsWith('file:'))) break; } catch {}
  await sleep(300);
}
const page = targets && targets.find(t => t.type === 'page' && t.url.startsWith('file:')) || (targets || []).find(t => t.type === 'page');
if (!page) { console.error('no page target'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pend = new Map(); const errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(m.params.type)) {
    errors.push({ t: 'console.' + m.params.type, text: (m.params.args || []).map(a => String(a.description || a.value || '')).join(' ').slice(0, 300) });
  } else if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails || {}; errors.push({ t: 'pageerror', text: String((d.exception && (d.exception.description || d.exception.value)) || d.text || '').slice(0, 300) });
  } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
    errors.push({ t: 'log.error', text: String(m.params.entry.text || '').slice(0, 300) });
  }
};
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');

async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result && r.result.exceptionDetails) throw new Error('JS: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result && r.result.result ? r.result.result.value : undefined;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  if (r.result && r.result.data) fs.writeFileSync(path.join(outDir, name), Buffer.from(r.result.data, 'base64'));
}
const SNAP = `(() => { try {
  const P = window.Panel; const a = P && P.state && P.state.active;
  const t = (id) => (document.getElementById(id) || {}).textContent || '';
  const base = { title: t('stateTitle'), sub: t('stateSub'), hasApprove: !!document.querySelector('[data-act="approve"]'), hasStep: !!document.querySelector('[data-act="approve-step"]'), hasResume: !!document.querySelector('[data-act="resume"]'), hasPause: !!document.querySelector('[data-act="pause"]'), hasUndo: !!document.querySelector('[data-act="undo"]') };
  if (!a) return { base, status: 'none' };
  return { base, status: a.status, stageIdx: a.stageIdx || 0, planTitle: a.plan ? (a.plan.title || '') : '', stages: a.plan ? (a.plan.stages || []).length : 0,
    dry: a.dry ? { changes: a.dry.changes, refused: (a.dry.refused || []).length } : null,
    changeCount: a.changeCount || 0, results: (a.results || []).length, undone: !!a.undone, confirmUndo: !!a.confirmUndo,
    error: a.error ? String(a.error.kind || a.error) : null, trace: (a.trace || []).length };
} catch (e) { return { err: String(e) }; } })()`;
const snap = () => ev(SNAP);
const click = (act) => ev(`(() => { const b = document.querySelector('[data-act="${act}"]'); if (!b) return false; b.click(); return true; })()`);
const sendText = (text) => ev(`(() => { const ta = document.getElementById('composer'); if (!ta) return 'no-composer'; ta.value = ${JSON.stringify(text)}; ta.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return 'sent'; })()`);
const waitFor = async (fn, n = 40, ms = 400) => { for (let i = 0; i < n; i++) { if (await fn()) return true; await sleep(ms); } return false; };
const waitReady = () => waitFor(() => ev(`document.readyState === 'complete' && !!window.Panel && !!document.getElementById('composer')`), 40, 300);

async function runJob(text, label, { pauseAfterMs = null, resumeAfterReload = false } = {}) {
  await click('local'); await sleep(250);
  const sent = await sendText(text);
  const gotPlan = await waitFor(async () => (await snap()).base && (await snap()).base.hasApprove, 50, 400);
  const planSnap = await snap();
  log(label, 'sent:', sent, '| plan ready:', gotPlan, '| plan:', planSnap.planTitle, 'stages:', planSnap.stages, 'dry:', JSON.stringify(planSnap.dry));
  if (!gotPlan) return { ok: false, stage: 'no-plan', planSnap };
  await click('approve');
  let paused = false;
  if (pauseAfterMs != null) {
    await sleep(pauseAfterMs);
    const clicked = await click('pause'); await sleep(500);
    const s1 = await snap(); log(label, 'pause clicked:', clicked, '| title:', s1.base.title, '| sub:', s1.base.sub, '| status:', s1.status);
    paused = !!s1.base.title.includes('已暂停');
    if (resumeAfterReload) {
      await send('Page.reload'); await sleep(600);
      const ready = await waitReady(); await sleep(400);
      const s2 = await snap(); log(label, 'after reload ready:', ready, '| title:', s2.base.title, '| sub:', s2.base.sub, '| resume btn:', s2.base.hasResume);
      const resumed = await click('resume'); await sleep(300);
      log(label, 'resume clicked:', resumed);
    }
  }
  let done = false;
  for (let i = 0; i < 150; i++) {
    await sleep(400);
    if (await ev(`!!document.querySelector('[data-act="approve-step"]')`)) await click('approve-step');
    const s = await snap();
    if (s.base.title.includes('全部完成') || s.base.title.includes('已停止') || s.base.title.includes('已撤回')) { done = true; break; }
    if (i % 10 === 0 && i) log(label, 'progress:', s.base.title, 'stageIdx', s.stageIdx, '/', s.stages);
  }
  const fin = await snap();
  log(label, 'done:', done, '| title:', fin.base.title, '| sub:', fin.base.sub, '| changeCount:', fin.changeCount, '| results:', fin.results, '| undo btn:', fin.base.hasUndo);
  return { ok: done && fin.base.title.includes('全部完成'), paused, planSnap, final: fin };
}

await waitReady();
log('ready; title:', (await snap()).base.title || '(empty)');
const saved = await ev(`(() => { const o = {}; for (const k of Object.keys(localStorage)) if (k.startsWith('petit-clone-')) o[k] = (localStorage.getItem(k) || '').length; return o; })()`);
log('localStorage before:', JSON.stringify(saved));

const r1 = await runJob('建一座带溪流的山坡村落', 'J1');
await shot('rea-e2e-1-done.png');

const r2 = await runJob('在湾边建一座带木栈道的小渔村', 'J2', { pauseAfterMs: 700, resumeAfterReload: true });
await shot('rea-e2e-2-done.png');

const keys = await ev(`(() => { const o = {}; for (const k of Object.keys(localStorage)) if (k.startsWith('petit-clone-')) o[k] = (localStorage.getItem(k) || '').length; return o; })()`);
const summary = { j1: { ok: r1.ok, title: r1.final.base.title, sub: r1.final.base.sub, changeCount: r1.final.changeCount, stages: r1.planSnap.stages, dry: r1.planSnap.dry }, j2: { ok: r2.ok, paused: r2.paused, title: r2.final.base.title, sub: r2.final.base.sub, changeCount: r2.final.changeCount, stages: r2.planSnap.stages, dry: r2.planSnap.dry }, consoleErrors: errors, storageKeys: Object.keys(keys) };
fs.writeFileSync(path.join(outDir, 'rea-e2e-summary.json'), JSON.stringify(summary, null, 2));
console.log('SUMMARY ' + JSON.stringify(summary));
ws.close(); proc.kill('SIGKILL'); process.exit(0);