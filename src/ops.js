/* 谷地工坊 Agent 复刻 —— 运营台：任务台账、方案库、花费估算 */
(function () {
  const $ = (id) => document.getElementById(id);
  const KEY = 'petit-clone-ops';

  const PRICE = {
    'gpt-4o-mini': [0.15, 0.6],
    'gpt-4o': [2.5, 10],
    'deepseek-chat': [0.27, 1.1],
    'moonshot-v1-8k': [1.7, 1.7],
    'claude-3-5-haiku': [0.8, 4],
  };

  let ledger = { jobs: [], recipes: [] };
  let onApplyRecipe = null;
  let getSession = null;

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (raw && Array.isArray(raw.jobs)) ledger = { jobs: raw.jobs, recipes: raw.recipes || [] };
    } catch (e) { /* 忽略 */ }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(ledger)); } catch (e) { /* 忽略 */ }
  }

  function estimateTokens(turn) {
    const plan = turn.plan ? JSON.stringify(turn.plan) : '';
    return Math.max(60, Math.round((String(turn.order || '').length + plan.length) / 3));
  }

  function costOf(model, tokens, local) {
    if (local) return 0;
    const p = PRICE[model] || [0.5, 1.5];
    return (tokens / 1e6) * (p[0] + p[1]);
  }

  function record(turn, extra) {
    if (!turn || !turn.id) return;
    const local = !(turn.lock ? turn.lock.real && turn.lock.key : false);
    const model = turn.lock ? turn.lock.model || '本地规则引擎' : '本地规则引擎';
    const tokens = estimateTokens(turn);
    const row = {
      id: turn.id,
      order: turn.order || '',
      title: turn.plan ? turn.plan.title : (turn.helpText ? '帮助：「' + String(turn.order || '').slice(0, 14) + '」' : (turn.actionLabel || '就直接做了')),
      model,
      local,
      status: turn.status,
      steps: (turn.results || []).length,
      total: turn.plan ? turn.plan.stages.length : 0,
      changes: turn.changeCount || 0,
      startedAt: turn.startedAt || Date.now(),
      endedAt: turn.endedAt || Date.now(),
      tokens,
      cost: costOf(model, tokens, local),
      note: (extra && extra.note) || turn.failNote || '',
    };
    const i = ledger.jobs.findIndex((j) => j.id === row.id);
    if (i >= 0) ledger.jobs[i] = row;
    else ledger.jobs.unshift(row);
    if (ledger.jobs.length > 60) ledger.jobs.length = 60;
    save();
  }

  function addRecipe(turn, name) {
    if (!turn || !turn.plan) return null;
    const rec = {
      id: 'r' + Date.now(),
      name: String(name || turn.plan.title || '没起名的方案').slice(0, 40),
      order: turn.order || '',
      stages: turn.plan.stages,
      zones: turn.plan.zones || [],
      summary: turn.plan.summary || '',
      createdAt: Date.now(),
    };
    ledger.recipes.unshift(rec);
    if (ledger.recipes.length > 30) ledger.recipes.length = 30;
    save();
    return rec;
  }

  function metrics() {
    const jobs = ledger.jobs;
    const runs = jobs.filter((j) => j.status === 'done' || j.status === 'stopped' || j.status === 'error' || j.status === 'building' || j.status === 'paused');
    const done = jobs.filter((j) => j.status === 'done').length;
    const failed = jobs.filter((j) => j.status === 'error' || j.status === 'stopped').length;
    const refused = jobs.filter((j) => j.status === 'refused').length;
    const dur = runs.filter((j) => j.endedAt > j.startedAt).map((j) => j.endedAt - j.startedAt);
    const avg = dur.length ? Math.round(dur.reduce((a, b) => a + b, 0) / dur.length / 1000) : 0;
    const cost = jobs.reduce((a, j) => a + (j.cost || 0), 0);
    const tokens = jobs.reduce((a, j) => a + (j.tokens || 0), 0);
    return {
      total: jobs.length,
      runs: runs.length,
      rate: runs.length ? Math.round((done / runs.length) * 100) : 0,
      done, failed, refused, avg, cost, tokens,
    };
  }

  function fmtTime(ms) {
    const d = new Date(ms);
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const STATUS_TEXT = {
    done: ['已完成', 'ok'],
    stopped: ['已停止', 'warn'],
    error: ['失败', 'err'],
    refused: ['未发送', 'warn'],
    await: ['等你确认', 'warn'],
    building: ['施工中', 'warn'],
    paused: ['已暂停', 'warn'],
    action: ['已执行', 'ok'],
    help: ['已回答', 'ok'],
    clarify: ['待澄清', 'warn'],
  };

  function render() {
    const m = metrics();
    $('opsMetrics').innerHTML = `
      <div class="ops-metric"><b>${m.total}</b><span>任务</span></div>
      <div class="ops-metric"><b>${m.rate}%</b><span>完成率</span></div>
      <div class="ops-metric"><b>${m.avg}s</b><span>平均耗时</span></div>
      <div class="ops-metric"><b>$${m.cost.toFixed(3)}</b><span>估算花费</span></div>
      <div class="ops-metric"><b>${(m.tokens / 1000).toFixed(1)}k</b><span>tokens</span></div>
      <div class="ops-metric"><b>${m.failed + m.refused}</b><span>失败/未发送</span></div>`;

    if (!ledger.jobs.length) {
      $('opsJobs').innerHTML = '<li class="ops-empty">还没有任务。回面板下一条指令，这里会自动记一笔。</li>';
    } else {
      $('opsJobs').innerHTML = ledger.jobs.map((j) => {
        const st = STATUS_TEXT[j.status] || [j.status, ''];
        return `<li class="ops-row">
          <div class="ops-row-main">
            <b>${esc(j.title)}</b>
            <span class="ops-tag ${st[1]}">${st[0]}</span>
            ${j.local ? '<span class="ops-tag">本地</span>' : `<span class="ops-tag">${esc(j.model)}</span>`}
          </div>
          <div class="ops-row-meta">${fmtTime(j.startedAt)} · ${j.steps}/${j.total} 步 · ${j.changes} 处改动 · ${j.tokens} tok · $${(j.cost || 0).toFixed(4)}</div>
          <div class="ops-row-order">${esc(j.order).slice(0, 60)}</div>
        </li>`;
      }).join('');
    }

    if (!ledger.recipes.length) {
      $('opsRecipes').innerHTML = '<li class="ops-empty">回执背面点「存成方案」，这条计划就能在这里被下一单直接复用。</li>';
    } else {
      $('opsRecipes').innerHTML = ledger.recipes.map((r) => `<li class="ops-row">
        <div class="ops-row-main"><b>${esc(r.name)}</b><span class="ops-tag">${r.stages.length} 步</span></div>
        <div class="ops-row-meta">${fmtTime(r.createdAt)} · 来自「${esc(r.order).slice(0, 24)}」</div>
        <div class="btn-row" style="margin-top:8px">
          <button class="btn btn-ghost btn-small" data-recipe="${r.id}">照这个再做一次</button>
          <button class="text-link" data-recipe-del="${r.id}">删掉</button>
        </div>
      </li>`).join('');
    }
  }

  function open() {
    render();
    $('opsModal').classList.add('is-open');
  }

  function close() {
    $('opsModal').classList.remove('is-open');
  }

  function exportJson() {
    const data = JSON.stringify({ exportedAt: new Date().toISOString(), metrics: metrics(), ...ledger }, null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'petit-agent-ops-' + Date.now() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function init(opts) {
    getSession = opts.getSession;
    onApplyRecipe = opts.onApplyRecipe;
    load();
    $('opsBtn').addEventListener('click', open);
    $('opsClose').addEventListener('click', close);
    $('opsExport').addEventListener('click', exportJson);
    document.addEventListener('click', (e) => {
      const apply = e.target.closest('[data-recipe]');
      if (apply) {
        const rec = ledger.recipes.find((r) => r.id === apply.dataset.recipe);
        if (rec && onApplyRecipe) { close(); onApplyRecipe(rec); }
        return;
      }
      const del = e.target.closest('[data-recipe-del]');
      if (del) {
        ledger.recipes = ledger.recipes.filter((r) => r.id !== del.dataset.recipeDel);
        save();
        render();
      }
    });
  }

  window.Ops = { init, record, addRecipe, open, render, metrics, recipes: () => ledger.recipes };
})();
