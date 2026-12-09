/* 谷地工坊 Agent 复刻 —— 助手面板与任务引擎 */
(function () {
  const $ = (id) => document.getElementById(id);

  const PROVIDERS = {
    local: { name: '本地规划器', model: '谷地规则引擎', local: true },
    openrouter: { name: 'OpenRouter', model: 'openai/gpt-4o-mini', base: 'https://openrouter.ai/api/v1' },
    openai: { name: 'OpenAI', model: 'gpt-4o-mini', base: 'https://api.openai.com/v1' },
    anthropic: { name: 'Anthropic', model: 'claude-3-5-haiku', base: 'https://api.anthropic.com/v1' },
    deepseek: { name: 'DeepSeek', model: 'deepseek-chat', base: 'https://api.deepseek.com/v1' },
    moonshot: { name: 'Moonshot', model: 'moonshot-v1-8k', base: 'https://api.moonshot.cn/v1' },
    custom: { name: '自定义接口', model: '', base: '' },
  };

  const session = {
    state: 'offline',
    connected: false,
    settings: { provider: 'local', key: '', model: '', base: '', real: false, supervision: 'checkpoint' },
    turns: [],
    active: null,
    variant: 0,
    panelOpen: true,
  };

  let world = null;
  let renderer = null;
  let job = null;
  let clock = null;
  let noteHandler = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmtTime(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function providerOf() {
    return PROVIDERS[session.settings.provider] || PROVIDERS.local;
  }

  function isLocal() {
    return !session.settings.real || providerOf().local || !session.settings.key;
  }

  /* ---------- 顶部状态卡 ---------- */

  function visualState() {
    const t = session.active;
    if (!session.connected) return 'offline';
    if (!t) return 'idle';
    if (t.status === 'thinking') return 'thinking';
    if (t.status === 'await') return 'await';
    if (t.status === 'await-step') return 'await';
    if (t.status === 'building') return 'building';
    if (t.status === 'paused') return 'paused';
    if (t.status === 'done') return 'done';
    if (t.status === 'stopped') return 'stopped';
    if (t.status === 'clarify') return 'idle';
    return 'idle';
  }

  function headerInfo() {
    const t = session.active;
    if (!session.connected) return { title: '在桌前打盹', sub: '还没有连接模型' };
    if (!t) return { title: '等待指令', sub: '地图在旁边，随时开工' };
    const plan = t.plan;
    const total = plan ? plan.stages.length : 0;
    switch (t.status) {
      case 'thinking': return { title: '正在理解', sub: '把你的话对照地图看一遍' };
      case 'await': return { title: '等你确认', sub: `${total} 步` };
      case 'await-step': return { title: '等你点头', sub: `第 ${(t.stageIdx || 0) + 1} 步，共 ${total} 步` };
      case 'building': return { title: '正在施工', sub: `第 ${Math.min(total, (t.stageIdx || 0) + 1)} 步，共 ${total} 步` };
      case 'paused': return { title: '已暂停', sub: '停在这一步，随时继续' };
      case 'done': return t.undone ? { title: '已撤回', sub: '岛回到开工前' } : { title: '全部完成', sub: `${t.changeCount || 0} 处改动` };
      case 'stopped': return { title: '已停止', sub: '已经建好的部分留在岛上' };
      case 'clarify': return { title: '想确认一下', sub: '还差一点信息' };
      default: return { title: '等待指令', sub: '' };
    }
  }

  function renderHeader() {
    const card = $('stateCard');
    const vs = visualState();
    card.dataset.state = vs;
    const info = headerInfo();
    $('stateTitle').textContent = info.title;
    $('stateSub').textContent = info.sub;
    card.classList.toggle('thinking', vs === 'thinking');
    $('mascotWrap').classList.toggle('is-working', vs === 'building' || vs === 'thinking');
    drawMascot($('mascot'), vs === 'offline' || vs === 'paused');
    drawMascot($('entryMascot'), false);
    updateClock();
  }

  function updateClock() {
    const t = session.active;
    const node = $('stateTime');
    if (!t) {
      node.textContent = '--:--';
      return;
    }
    if (t.status === 'thinking' || t.status === 'await' || t.status === 'await-step' || t.status === 'building' || t.status === 'paused') {
      node.textContent = fmtTime(Date.now() - t.startedAt);
    } else if (t.endedAt) {
      node.textContent = fmtTime(t.endedAt - t.startedAt);
    } else {
      node.textContent = '--:--';
    }
  }

  /* ---------- 记录区 ---------- */

  function render() {
    renderHeader();
    const rec = $('record');
    const t = session.active;
    let html = '';
    if (!session.connected && !session.turns.length) {
      html = offlineSheet();
    } else if (!t) {
      html = idleSheet();
    } else {
      const history = session.turns.filter((x) => x !== t && x.status === 'done').slice(-2);
      html = history.map(historySheet).join('') + turnHtml(t);
    }
    rec.innerHTML = html;
    renderComposer();
    const scroller = rec;
    if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 260) {
      requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });
    }
    updateProgressDom();
  }

  function offlineSheet() {
    return `
      <div class="sheet">
        <div class="nap"><span class="zzz">z z</span><span>她在桌前打了个盹，等一个模型把她叫醒。</span></div>
        <div class="board">
          <h4>她能替你做的事</h4>
          <div class="board-chips">
            <span>塑地形</span><span>引水系</span><span>铺路种树</span><span>盖房与摆设</span>
          </div>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" data-act="settings">连接模型</button>
          <button class="btn btn-ghost" data-act="local">先用本地规划器</button>
        </div>
        <div class="plan-foot">本地规划器不联网、不花钱，先跑通整套流程；接入自己的密钥后，计划会由模型来拟。</div>
      </div>`;
  }

  function idleSheet() {
    const s = Planner.sketch(world);
    const thumb = renderer ? renderer.snapshotThumb(140, 140) : '';
    return `
      <div class="sheet">
        <div class="plan-note">${esc(Planner.readLine(world))}</div>
        <div class="sketch" data-act="sketch" data-fill="${esc(s.fill)}">
          <img src="${thumb}" alt="">
          <p><b>描图纸上的一个提议</b>${esc(s.text)}</p>
        </div>
        <div class="plan-foot">按一下这张草图，会把话填进输入框，不会替你发出去。</div>
      </div>`;
  }

  function turnHtml(t) {
    let h = '';
    h += `<div class="sheet plain"><div class="order-text"><span class="who">你</span><span>${esc(t.order)}</span></div></div>`;
    if (t.plan && t.plan.read && t.status !== 'thinking') {
      h += `<div class="sheet plain"><div class="order-text"><span class="who">她</span><span style="color:var(--ink-soft)">${esc(t.plan.read)}</span></div></div>`;
    }
    if (t.status === 'thinking') {
      h += `<div class="sheet"><div class="nap"><span class="zzz">· · ·</span><span>正在读地图、拆步骤…</span></div></div>`;
    }
    if (t.status === 'clarify') {
      h += `<div class="sheet"><p style="margin:0 0 10px">${esc(t.clarify)}</p>
        <div class="plan-foot">可以说得具体一点，比如「西北的山坡」「东边靠海的空地」。</div></div>`;
    }
    if (t.plan && (t.status === 'await' || t.status === 'await-step' || t.status === 'building' || t.status === 'paused' || t.status === 'stopped')) {
      h += planSheet(t);
    }
    if (t.status === 'done') h += receiptSheet(t);
    if (t.status === 'stopped' && t.plan) h += stoppedSheet(t);
    return h;
  }

  function planSheet(t) {
    const plan = t.plan;
    const total = plan.stages.length;
    const done = t.results.length;
    const checkpoints = plan.stages.filter((s) => s.checkpoint).length;
    const pct = t.status === 'await' ? 0 : Math.round((done / total) * 100);
    const building = t.status === 'building' || t.status === 'paused';
    const awaitingStep = t.status === 'await-step';
    const progressText = t.status === 'await' ? '等你确认' : building ? (t.status === 'paused' ? '已暂停' : '正在施工') : awaitingStep ? '这一步等你点头' : '进行中';

    let stages = '';
    if (t.status === 'await') {
      stages = plan.stages.map((s, i) => `
        <li class="stage-item ${s.checkpoint ? 'is-checkpoint' : ''}">
          <span class="stage-no">${i + 1}</span>
          <span class="stage-name">${esc(s.label)}</span>
          ${s.checkpoint ? '<span class="flag">检查点</span>' : ''}
        </li>`).join('');
    } else {
      stages = plan.stages.map((s, i) => {
        const r = t.results[i];
        const state = r ? 'done' : i === t.results.length && (building || awaitingStep) ? 'doing' : '';
        return `
          <li class="todo ${state}">
            <span class="mark">${r ? '✓' : state === 'doing' ? '●' : ''}</span>
            <span class="label">${esc(s.label)}</span>
            ${r ? `<span class="count">${esc(r.short)}</span>` : ''}
          </li>
          ${s.children && (state === 'doing' || r) ? `<div class="subtask"><ul class="todo">${s.children.map((c) => `<li class="${r ? 'done' : 'doing'}"><span class="mark">${r ? '✓' : ''}</span><span class="label">${esc(c.label)}</span><span class="count">${c.count}</span></li>`).join('')}</ul></div>` : ''}`;
      }).join('');
    }

    const note = t.status === 'await'
      ? '这份计划是按你的要求拟定的，执行前我会先征求你的意见。'
      : t.status === 'await-step'
        ? `下一步是「${esc(plan.stages[t.results.length] ? plan.stages[t.results.length].label : '')}」，它改动的范围比较大，先问你一声。`
        : building
          ? (done === 0 ? '先把地基铺开，马上就能看见东西立起来。' : done >= total ? '收尾，对一遍你原话里的要求。' : '过半了，' + esc(plan.stages[Math.min(done, total - 1)].label) + '正在进行。')
          : '';

    const footer = t.status === 'await'
      ? `<div class="plan-foot">标记 ⚑ 的步骤我会再和你确认。</div>
         <div class="btn-row">
           <button class="btn btn-primary" data-act="approve">批准</button>
           <button class="btn btn-ghost" data-act="replan">换一份计划</button>
         </div>
         <div style="margin-top:8px"><button class="text-link" data-act="cancel">取消任务</button></div>`
      : awaitingStep
        ? `<div class="btn-row">
             <button class="btn btn-primary" data-act="approve-step">同意</button>
             <button class="btn btn-ghost" data-act="skip-step">跳过这步</button>
           </div>
           <div class="plan-foot">也可以直接在下面回一句话，那句话会当作指引发出去，这次调用先取消。</div>`
        : `<div class="btn-row">
             <button class="btn btn-ghost btn-small" data-act="${t.status === 'paused' ? 'resume' : 'pause'}">${t.status === 'paused' ? '继续' : '暂停'}</button>
             <button class="btn btn-ghost btn-small" data-act="stop">停止</button>
           </div>`;

    return `
      <div class="sheet">
        <h3 class="sheet-title">${esc(plan.title)}</h3>
        <div class="striped ${t.status === 'await' ? 'on-amber' : ''}"><i style="width:${pct}%"></i></div>
        <div class="progress-line"><span>${progressText}</span><span>${done} / ${total}</span></div>
        <div class="plan-head">
          <span class="plan-label">▦ 计划</span>
          <span class="plan-meta">${total} 个阶段${checkpoints ? `、${checkpoints} 个检查点` : ''}</span>
        </div>
        <div class="plan-note">${note || esc(plan.summary)}</div>
        <ul class="${t.status === 'await' ? 'stages' : 'todo'}">${stages}</ul>
        ${footer}
      </div>`;
  }

  function stoppedSheet(t) {
    return `<div class="sheet">
      <div class="result-badge" style="background:#e2d9bd;border-color:#cfc49a;color:#6b5c3f">■ 已停止</div>
      <p style="margin:10px 0 0;font-size:13px;color:var(--ink-soft)">已经建好的 ${t.changeCount || 0} 处改动留在岛上，不会自己消失。你可以继续下一条指令，或者撤回这一单。</p>
      <div class="btn-row"><button class="btn btn-ghost btn-small" data-act="undo">撤回这一单</button></div>
    </div>`;
  }

  function receiptSheet(t) {
    const r = t.receipt || {};
    const thumb = t.thumb || '';
    return `<div class="sheet">
      <span class="result-badge">${t.undone ? '↩ 已撤回' : '✓ 已建成'}</span>
      <h3 class="sheet-title" style="margin-top:10px">${esc(t.plan.title)}</h3>
      <img class="thumb" src="${thumb}" alt="这次建成的样子">
      <div class="stats">
        <div class="stat"><b>${r.tiles || 0}</b><span>格子</span></div>
        <div class="stat"><b>${r.objects || 0}</b><span>物品</span></div>
      </div>
      <p style="margin:10px 0 0;font-size:12.5px;color:var(--ink-soft)">${esc(r.summary || t.plan.summary)}</p>
      <div class="receipt ${t.flipped ? 'is-flipped' : ''}" style="margin-top:10px">
        ${t.flipped ? `<div class="receipt-panel">
          <h5>这次建了什么</h5>
          <ul>${(t.results || []).map((s) => `<li>${esc(s.label)} · ${esc(s.detail || s.short)}</li>`).join('')}</ul>
          <h5 style="margin-top:12px">撤回会收回什么</h5>
          <p style="font-size:12px;color:var(--ink-soft);margin:0 0 8px">${t.undone ? '已经撤回，岛上回到开工前的样子。' : `收回本次 ${t.results.length} 步、共 ${r.tiles + r.objects} 处改动；其中 0 处是你自己的编辑。`}</p>
          <div class="btn-row" style="margin-top:6px">
            <button class="btn btn-danger btn-small" data-act="undo" ${t.undone ? 'disabled' : ''}>${t.undone ? '已撤回' : '撤回这一单'}</button>
            <button class="btn btn-ghost btn-small" data-act="flip">翻回正面</button>
          </div>
        </div>` : `<div class="receipt-panel receipt-front">
          <div style="font-size:12.5px;color:var(--ink-soft);line-height:1.6">${t.undone ? '这一单已经撤回，岛回到开工前。' : '整单可以一次撤回；撤回只收这一单的改动，你之前的编辑不会被动到。'}</div>
          <div class="btn-row" style="margin-top:10px">
            <button class="btn btn-ghost btn-small" data-act="log">建造过程</button>
            <button class="btn btn-ghost btn-small" data-act="flip">回执背面</button>
          </div>
        </div>`}
        <span class="flip-hint">▤ 回执可以翻面</span>
      </div>
    </div>`;
  }

  function historySheet(t) {
    return `<div class="sheet plain">
      <div class="order-text"><span class="who">你</span><span style="color:var(--ink-soft)">${esc(t.order)}</span></div>
      <div style="margin-top:4px;font-size:12px;color:var(--ink-faint)">✓ ${esc(t.plan ? t.plan.title : '已完成')} · ${t.changeCount || 0} 处改动</div>
    </div>`;
  }

  function bindRecord(rec) {
    rec.querySelectorAll('[data-act]').forEach((b) => {
      b.addEventListener('click', () => act(b.dataset.act, b));
    });
  }

  function act(name) {
    const t = session.active;
    switch (name) {
      case 'settings': openSettings(); break;
      case 'local': connectLocal(); break;
      case 'approve': approvePlan(); break;
      case 'replan': replan(); break;
      case 'cancel': cancelPlan(); break;
      case 'approve-step': approveStep(); break;
      case 'skip-step': skipStep(); break;
      case 'pause': pauseJob(); break;
      case 'resume': resumeJob(); break;
      case 'stop': stopJob(); break;
      case 'undo': undoJob(); break;
      case 'log': openLog(); break;
      case 'flip': if (t) { t.flipped = !t.flipped; render(); const s = $('record'); if (s) s.scrollTop = 0; } break;
    }
  }

  /* ---------- 输入 ---------- */

  function renderComposer() {
    const ta = $('composer');
    const t = session.active;
    if (t && (t.status === 'building' || t.status === 'paused')) {
      ta.placeholder = '为下一步添加备注，或直接说下一步要什么';
    } else if (!session.connected) {
      ta.placeholder = '先连接模型，或直接用本地规划器';
    } else {
      ta.placeholder = '输入你要建的东西，比如「在山坡上建一个带溪流的小村」';
    }
    $('disclaimer').style.visibility = t && (t.status === 'building' || t.status === 'await-step') ? 'hidden' : 'visible';
  }

  function autoGrow() {
    const ta = $('composer');
    ta.style.height = 'auto';
    ta.style.height = Math.min(84, ta.scrollHeight) + 'px';
  }

  function sendOrder(text) {
    const order = String(text || '').trim();
    if (!order) return;
    if (!session.connected) {
      toast('先在设置里连接一个模型，或点「先用本地规划器」');
      return;
    }
    if (session.active && (session.active.status === 'building' || session.active.status === 'paused')) {
      return noteDuringBuild(order);
    }
    if (session.active && session.active.status === 'await-step') {
      return guidePendingStage(order);
    }
    const turn = {
      id: 't' + Date.now(),
      order,
      status: 'thinking',
      plan: null,
      results: [],
      notes: [],
      startedAt: Date.now(),
      endedAt: 0,
      stageIdx: 0,
      changeCount: 0,
      flipped: false,
      undone: false,
      baseline: World.snapshot(world, '开工前', 'agent'),
    };
    session.turns.push(turn);
    session.active = turn;
    session.state = 'thinking';
    $('composer').value = '';
    autoGrow();
    render();

    const delay = isLocal() ? 850 : 600;
    setTimeout(async () => {
      let plan = null;
      if (!isLocal()) {
        plan = await askModel(order);
        if (!plan) toast('模型没有给出可用的方案，已用本地规划器兜底');
      }
      if (!plan) plan = Planner.plan(order, world, session.variant++);
      if (plan.clarify) {
        turn.status = 'clarify';
        turn.clarify = plan.clarify;
        session.active = turn;
        render();
        return;
      }
      plan.stages.forEach((s) => { if (s.kind === 'read') s.detail = s.detail || ''; });
      turn.plan = plan;
      turn.status = 'await';
      renderer.setZones(plan.zones || []);
      render();
      if (session.settings.supervision === 'auto') setTimeout(() => approvePlan(), 650);
    }, delay);
  }

  function noteDuringBuild(text) {
    const t = session.active;
    t.notes.push(text);
    const st = Planner.noteStage(text, world);
    if (st) {
      st.label = st.label + '（你的备注）';
      t.plan.stages.splice(Math.max(t.results.length, t.stageIdx + 1), 0, st);
      toast('已排到下一步');
    } else {
      toast('记下了，做完这一步就按它改');
    }
    $('composer').value = '';
    autoGrow();
    render();
  }

  /* ---------- 审批与执行 ---------- */

  function approvePlan() {
    const t = session.active;
    if (!t || !t.plan) return;
    t.status = 'building';
    t.startedAt = t.startedAt || Date.now();
    job = { turn: t, idx: 0, stop: false, pause: false, timer: null, queue: [], agg: null, baseline: t.baseline, firstApproved: true };
    session.state = 'building';
    render();
    nextStage();
    startClock();
  }

  function replan() {
    const t = session.active;
    if (!t) return;
    t.status = 'thinking';
    render();
    setTimeout(() => {
      const plan = Planner.plan(t.order, world, session.variant++);
      t.plan = plan;
      t.results = [];
      t.status = 'await';
      renderer.setZones(plan.zones || []);
      render();
    }, 700);
  }

  function cancelPlan() {
    const t = session.active;
    if (!t) return;
    t.status = 'stopped';
    t.endedAt = Date.now();
    t.changeCount = 0;
    if (job) { clearTimeout(job.timer); job = null; }
    renderer.setZones([]);
    session.state = 'stopped';
    render();
  }

  function guidePendingStage(text) {
    const t = session.active;
    if (!t || !job) return;
    t.notes.push(text);
    const st = Planner.noteStage(text, world);
    if (st) {
      st.label = st.label + '（你的指引）';
      t.plan.stages.splice(job.idx, 0, st);
    } else {
      t.plan.stages[job.idx].detail = '按你的回话调整';
      Panel.toast('这次调用按你的话调整');
    }
    t.status = 'building';
    $('composer').value = '';
    autoGrow();
    render();
    nextStage();
  }

  function approveStep() {
    const t = session.active;
    if (!t) return;
    t.status = 'building';
    render();
    runStage(t.plan.stages[job.idx]);
  }

  function skipStep() {
    const t = session.active;
    if (!t || !job) return;
    t.results.push({ label: t.plan.stages[job.idx].label, short: '跳过', detail: '按你的意思跳过' });
    job.idx++;
    t.status = 'building';
    render();
    setTimeout(nextStage, 260);
  }

  function needsApproval(stage) {
    const mode = session.settings.supervision;
    if (mode === 'auto') return false;
    if (mode === 'strict') return true;
    return !!stage.checkpoint;
  }

  function nextStage() {
    const t = job.turn;
    if (job.stop) return;
    if (job.idx >= t.plan.stages.length) return finishJob();
    const st = t.plan.stages[job.idx];
    t.stageIdx = job.idx;
    if (st.kind === 'read') {
      t.results.push({ label: st.label, short: '已读', detail: st.detail || '看过了' });
      job.idx++;
      job.firstApproved = false;
      render();
      job.timer = setTimeout(nextStage, 420);
      return;
    }
    if (needsApproval(st) && !job.firstApproved) {
      t.status = 'await-step';
      render();
      return;
    }
    job.firstApproved = false;
    runStage(st);
  }

  function chunksOf(stage) {
    const chunks = [];
    for (const op of stage.ops || []) {
      if (op.cells && op.cells.length > 4) {
        for (let i = 0; i < op.cells.length; i += 4) chunks.push({ ...op, cells: op.cells.slice(i, i + 4) });
      } else {
        chunks.push(op);
      }
    }
    return chunks;
  }

  function runStage(stage) {
    const t = job.turn;
    t.status = 'building';
    job.queue = chunksOf(stage);
    job.agg = { tiles: 0, objects: 0, cleared: 0, refused: [] };
    render();
    tick();
  }

  function tick() {
    const t = job.turn;
    if (job.stop) return;
    if (job.pause) { t.status = 'paused'; render(); return; }
    const op = job.queue.shift();
    if (!op) return endStage();
    const r = World.applyOps(world, [op]);
    job.agg.tiles += r.tiles;
    job.agg.objects += r.objects;
    job.agg.cleared += r.cleared;
    r.refused.forEach((x) => { if (job.agg.refused.length < 3) job.agg.refused.push(x); });
    const kind = op.t === 'water' ? 'water' : op.t === 'objects' ? 'green' : 'dust';
    if (op.cells) renderer.burst(op.cells, kind);
    renderer.invalidate();
    updateProgressDom();
    job.timer = setTimeout(tick, 68);
  }

  function endStage() {
    const t = job.turn;
    const st = t.plan.stages[job.idx];
    const a = job.agg;
    const bits = [];
    if (a.tiles) bits.push(`${a.tiles} 格`);
    if (a.objects) bits.push(`${a.objects} 个物品`);
    if (a.cleared) bits.push(`清走 ${a.cleared} 件`);
    const short = bits.length ? bits.join(' · ') : '完成';
    t.results.push({ label: st.label, short, detail: bits.join('，') + (a.refused.length ? `；有 ${a.refused.length} 处被规则拦下：${a.refused[0].rule}` : ''), refused: a.refused });
    job.idx++;
    t.stageIdx = job.idx;
    render();
    job.timer = setTimeout(nextStage, 380);
  }

  function finishJob() {
    const t = job.turn;
    t.status = 'done';
    t.endedAt = Date.now();
    const base = job.baseline;
    let tiles = 0;
    for (let i = 0; i < world.height.length; i++) {
      if (world.height[i] !== base.height[i] || world.type[i] !== base.type[i]) tiles++;
    }
    const before = base.objects.filter((o) => !o.dead).length;
    const after = world.objects.filter((o) => !o.dead).length;
    const objects = Math.max(0, after - before);
    t.changeCount = tiles + objects;
    t.receipt = {
      tiles,
      objects,
      summary: t.plan.summary,
    };
    t.thumb = renderer.snapshotThumb(420, 220);
    job = null;
    session.state = 'done';
    stopClock();
    render();
  }

  function pauseJob() {
    if (!job) return;
    job.pause = true;
    if (job.timer) clearTimeout(job.timer);
    job.turn.status = 'paused';
    render();
  }

  function resumeJob() {
    if (!job) return;
    job.pause = false;
    job.turn.status = 'building';
    render();
    tick();
  }

  function stopJob() {
    const t = session.active;
    if (!t) return;
    if (job) {
      clearTimeout(job.timer);
      job.stop = true;
    }
    t.status = 'stopped';
    t.endedAt = Date.now();
    const base = t.baseline;
    let tiles = 0;
    for (let i = 0; i < world.height.length; i++) {
      if (world.height[i] !== base.height[i] || world.type[i] !== base.type[i]) tiles++;
    }
    t.changeCount = tiles;
    job = null;
    stopClock();
    render();
    toast('停了，建好的部分都留着');
  }

  function undoJob() {
    const t = session.active;
    if (!t || !t.baseline) return;
    World.restore(world, t.baseline);
    t.undone = true;
    t.changeCount = 0;
    t.receipt = { ...(t.receipt || {}), summary: '已撤回，岛回到开工前。' };
    renderer.invalidate();
    renderer.setZones([]);
    session.state = 'idle';
    render();
    toast('撤回完成，岛回到开工前');
  }

  function openLog() {
    const t = session.active;
    if (!t) return;
    const body = (t.results || []).map((r, i) => `<li><b>${i + 1}. ${esc(r.label)}</b><br><span style="color:var(--ink-soft)">${esc(r.detail || r.short)}</span></li>`).join('');
    $('logBody').innerHTML = `<ol style="padding-left:18px;font-size:13px;line-height:1.8">${body}</ol>`;
    $('logModal').classList.add('is-open');
  }

  /* ---------- 时钟 ---------- */

  function startClock() {
    stopClock();
    clock = setInterval(() => {
      updateClock();
      const t = session.active;
      if (!t) return;
      const node = document.querySelector('.progress-line span:last-child');
      const total = t.plan ? t.plan.stages.length : 0;
      if (node) node.textContent = `${t.results.length} / ${total}`;
    }, 1000);
  }

  function stopClock() {
    if (clock) clearInterval(clock);
    clock = null;
  }

  function updateProgressDom() {
    const t = session.active;
    if (!t || !t.plan) return;
    const bar = document.querySelector('.striped i');
    if (bar) bar.style.width = Math.round((t.results.length / t.plan.stages.length) * 100) + '%';
  }

  /* ---------- 设置 ---------- */

  function openSettings() {
    const s = session.settings;
    $('setProvider').value = s.provider;
    $('setKey').value = s.key;
    $('setModel').value = s.model || providerOf().model;
    $('setBase').value = s.base;
    $('setReal').checked = s.real;
    syncProviderFields();
    document.querySelectorAll('#supervisionSeg button').forEach((b) => b.classList.toggle('is-on', b.dataset.mode === s.supervision));
    $('settingsModal').classList.add('is-open');
  }

  function syncProviderFields() {
    const p = $('setProvider').value;
    const custom = p === 'custom';
    const local = p === 'local';
    document.querySelectorAll('.only-custom').forEach((n) => { n.style.display = custom ? '' : 'none'; });
    document.querySelectorAll('.only-real').forEach((n) => { n.style.display = local ? 'none' : ''; });
    if (!local && !$('setModel').value) $('setModel').value = (PROVIDERS[p] || {}).model || '';
    $('keyHint').textContent = local
      ? '本地规划器不需要密钥，所有计算都在这个页面里。'
      : '密钥只存在本机浏览器里，不会经过任何中转服务器。';
  }

  function detectProvider(key) {
    if (key.startsWith('sk-or-')) return 'openrouter';
    if (key.startsWith('sk-ant-')) return 'anthropic';
    if (key.startsWith('sk-proj-')) return 'openai';
    if (key.startsWith('sk-')) return 'openai';
    return null;
  }

  function saveSettings() {
    const p = $('setProvider').value;
    let key = $('setKey').value.trim();
    let prov = p;
    if (prov === 'auto') {
      const detected = detectProvider(key);
      prov = detected || 'custom';
    }
    const s = session.settings;
    s.provider = prov;
    s.key = key;
    s.model = $('setModel').value.trim() || (PROVIDERS[prov] || {}).model || '';
    s.base = $('setBase').value.trim();
    s.real = $('setReal').checked;
    document.querySelectorAll('#supervisionSeg button').forEach((b) => {
      if (b.classList.contains('is-on')) s.supervision = b.dataset.mode;
    });
    try {
      localStorage.setItem('petit-clone-settings', JSON.stringify({ provider: s.provider, model: s.model, base: s.base, real: s.real, supervision: s.supervision }));
    } catch (e) {}
    $('settingsModal').classList.remove('is-open');
    session.connected = true;
    session.state = 'idle';
    if (s.provider === 'local') toast('已启用本地规划器');
    else toast(`已连接 · ${providerOf().name}${s.model ? ' · ' + s.model : ''}`);
    render();
  }

  function connectLocal() {
    session.settings.provider = 'local';
    session.settings.real = false;
    session.connected = true;
    session.state = 'idle';
    try {
      const s = session.settings;
      localStorage.setItem('petit-clone-settings', JSON.stringify({ provider: s.provider, model: s.model, base: s.base, real: s.real, supervision: s.supervision }));
    } catch (e) { /* 忽略 */ }
    render();
    toast('本地规划器已就位');
  }

  /* ---------- 真实模型（可选） ---------- */

  async function askModel(order) {
    const s = session.settings;
    const p = providerOf();
    const base = (s.base || p.base || '').replace(/\/$/, '');
    if (!base || !s.key) return null;
    const brief = {
      size: [World.W, World.H],
      stats: World.stats(world),
      shore: World.shoreCells(world).length,
      hills: World.hillPeak(world),
      objects: world.objects.filter((o) => !o.dead).slice(0, 24).map((o) => [o.type, o.x, o.y]),
    };
    const sys = `你是谷地工坊的地图助手。根据用户指令和地图摘要，输出严格 JSON：
{"title":"","summary":"","stages":[{"label":"","detail":"","checkpoint":false,"ops":[{"t":"raise|lower|water|road|field|clear|objects","kind":"pine|house|lamp|flower","cells":[[x,y]]}]}]}
只允许这些操作；坐标系 ${World.W}x${World.H}，x 向右，y 向下；不要输出解释。`;
    try {
      const res = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.key },
        body: JSON.stringify({
          model: s.model,
          messages: [{ role: 'system', content: sys }, { role: 'user', content: '地图摘要：' + JSON.stringify(brief) + '\n指令：' + order }],
          temperature: 0.4,
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const text = data.choices && data.choices[0] && data.choices[0].message.content;
      const m = String(text || '').match(/\{[\s\S]*\}/);
      if (!m) return null;
      const plan = JSON.parse(m[0]);
      if (!plan.stages || !plan.stages.length) return null;
      plan.zones = plan.zones || [];
      return plan;
    } catch (e) {
      return null;
    }
  }

  /* ---------- 吉祥物 ---------- */

  const SPRITE = [
    '........................',
    '....oo..........oo......',
    '...offo........offo.....',
    '...offffooooofffffo.....',
    '...offfffffffffffffo....',
    '..offfffffffffffffffo...',
    '..offfffffffffffffffo...',
    '..offeoffffffffeofffo...',
    '..offfffffnnffffffffo...',
    '...offfffwwwwfffffo.....',
    '...offffwwwwwwfffo......',
    '....offfwwwwwwffo.......',
    '.....ooooooooooo........',
    '...dddddddddddddddd.....',
    '...dDDDDDDDDDDDDDDd.....',
    '...dDppppppppppppDd.....',
    '...dDpwwwwwwwwwwpDd.....',
    '...dDpwwwwwwwwwwpDd.....',
    '...dDppppppppppppDd.....',
    '...dddddddddddddddd.....',
    '........................',
    '........................',
  ];

  const PAL = {
    o: '#3f3626', f: '#e8b276', F: '#c98f55', w: '#fff8e4', e: '#3f3626',
    n: '#4a3a2c', d: '#b08050', D: '#8e6238', p: '#fffdf0',
  };

  function drawMascot(canvas, asleep) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const scale = 4;
    canvas.width = 24 * scale;
    canvas.height = 22 * scale;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < SPRITE.length; y++) {
      for (let x = 0; x < SPRITE[y].length; x++) {
        let ch = SPRITE[y][x];
        if (asleep && ch === 'e') ch = 'f';
        if (asleep && y === 7 && (x === 5 || x === 6 || x === 14 || x === 15)) ch = 'e';
        if (ch === '.') continue;
        ctx.fillStyle = PAL[ch] || '#000';
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    if (asleep) {
      ctx.fillStyle = 'rgba(120,100,70,0.5)';
      ctx.font = '9px sans-serif';
      ctx.fillText('z', 19 * scale, 3 * scale);
      ctx.fillText('z', 21 * scale, 1.4 * scale);
    } else {
      ctx.fillStyle = '#3f3626';
      ctx.fillRect(5 * scale, 7 * scale, scale, scale);
      ctx.fillRect(15 * scale, 7 * scale, scale, scale);
    }
  }

  /* ---------- 对外 ---------- */

  function init(opts) {
    world = opts.world;
    renderer = opts.renderer;
    try {
      const saved = JSON.parse(localStorage.getItem('petit-clone-settings') || 'null');
      if (saved) {
        Object.assign(session.settings, saved);
        session.connected = saved.provider === 'local' ? true : !!saved.key;
      }
    } catch (e) {}
    render();

    const ta = $('composer');
    ta.addEventListener('input', autoGrow);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendOrder(ta.value);
      }
    });
    $('sendBtn').addEventListener('click', () => sendOrder(ta.value));
    $('gearBtn').addEventListener('click', openSettings);
    $('dockBtn').addEventListener('click', () => {
      document.body.classList.toggle('panel-left');
      toast(document.body.classList.contains('panel-left') ? '面板停靠到左侧' : '面板停靠到右侧');
      setTimeout(() => renderer.resize(), 340);
    });
    $('hideBtn').addEventListener('click', () => togglePanel(false));
    $('agentEntry').addEventListener('click', () => togglePanel(true));

    $('setProvider').addEventListener('change', syncProviderFields);
    $('saveSettings').addEventListener('click', saveSettings);
    document.querySelectorAll('#supervisionSeg button').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#supervisionSeg button').forEach((x) => x.classList.remove('is-on'));
        b.classList.add('is-on');
      });
    });
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => {
      b.closest('.modal-mask').classList.remove('is-open');
    }));

    // 记录区的事件委托（data-act 在重渲染后仍有效）
    $('record').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const name = btn.dataset.act;
      if (name === 'sketch') {
        $('composer').value = btn.dataset.fill || '';
        $('composer').focus();
        autoGrow();
        return;
      }
      act(name);
    });
  }

  function togglePanel(open) {
    session.panelOpen = open;
    $('panel').classList.toggle('is-hidden', !open);
    $('agentEntry').classList.toggle('is-active', open);
    setTimeout(() => renderer.resize(), 360);
  }

  let toastTimer = null;
  function toast(msg) {
    const node = $('toast');
    node.textContent = msg;
    node.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('is-on'), 2200);
  }

  window.Panel = {
    init,
    render,
    sendOrder,
    togglePanel,
    isOpen: () => session.panelOpen,
    state: session,
    toast,
  };
})();
