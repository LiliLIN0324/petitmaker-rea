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
    settings: { provider: 'local', key: '', model: '', visionModel: '', base: '', real: false, cleanMap: false, supervision: 'checkpoint' },
    turns: [],
    active: null,
    variant: 0,
    panelOpen: true,
    ref: null,
  };

  let world = null;
  let renderer = null;
  let job = null;
  let clock = null;
  let noteHandler = null;

  const JOB_KEY = 'petit-clone-job';
  const VAULT_KEY = 'petit-clone-vault';

  /* 密钥不在明面上存放：过一层可逆混淆，和原站「不以明文保存」的做法对齐（ASST-03） */
  function sealKey(k) {
    try {
      return btoa(unescape(encodeURIComponent('pk:' + k))).split('').reverse().join('');
    } catch (e) { return ''; }
  }
  function unsealKey(v) {
    try {
      const raw = decodeURIComponent(escape(atob(String(v || '').split('').reverse().join(''))));
      return raw.indexOf('pk:') === 0 ? raw.slice(3) : '';
    } catch (e) { return ''; }
  }
  function saveVault() {
    try {
      if (session.settings.key) localStorage.setItem(VAULT_KEY, sealKey(session.settings.key));
      else localStorage.removeItem(VAULT_KEY);
    } catch (e) { /* 忽略 */ }
  }
  function readVault() {
    try { return unsealKey(localStorage.getItem(VAULT_KEY)); } catch (e) { return ''; }
  }

  function persistJob() {
    const t = session.active;
    if (!t || !t.plan || !['building', 'paused', 'await-step'].includes(t.status)) {
      try { localStorage.removeItem(JOB_KEY); } catch (e) { /* 忽略 */ }
      return;
    }
    try {
      localStorage.setItem(JOB_KEY, JSON.stringify({
        order: t.order,
        plan: t.plan,
        results: t.results,
        stageIdx: t.stageIdx,
        changeCount: t.changeCount,
        baseline: t.baseline,
        notes: t.notes,
        startedAt: t.startedAt,
        userBase: t.userBase || 0,
        queue: job ? job.queue : null,
        agg: job ? job.agg : null,
      }));
    } catch (e) { /* 存不下就算了 */ }
  }

  function clearPersistedJob() {
    try { localStorage.removeItem(JOB_KEY); } catch (e) { /* 忽略 */ }
  }

  function readPersistedJob() {
    try { return JSON.parse(localStorage.getItem(JOB_KEY) || 'null'); } catch (e) { return null; }
  }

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
    if (t.status === 'refused') return 'stopped';
    if (t.status === 'help') return 'idle';
    if (t.status === 'action') return 'done';
    if (t.status === 'action-ask') return 'await';
    if (t.status === 'error') return 'stopped';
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
      case 'paused': return { title: '已暂停', sub: t.restored ? '关掉页面前停在这里' : '停在这一步，随时继续' };
      case 'done': return t.undone ? { title: '已撤回', sub: '岛回到开工前' } : { title: '全部完成', sub: `${t.changeCount || 0} 处改动` };
      case 'stopped': return { title: '已停止', sub: t.stoppedBy === 'map' ? '打开了另一张图，这一单停下了' : '已经建好的部分留在岛上' };
      case 'error': return t.error && t.error.kind === 'account'
        ? { title: '账号还没就绪', sub: '密钥留着，办完再重试' }
        : t.error && t.error.kind === 'region'
          ? { title: '越界了', sub: '整笔没动，区域外一格没碰' }
          : { title: '没连上', sub: '这一步没发出去' };
      case 'refused': return { title: '这句话没发出去', sub: '没过本地检查' };
      case 'help': return t.dispatch ? { title: '派活了', sub: '单独给分身派了一件' } : { title: '查到了', sub: '从帮助里读的' };
      case 'action-ask': return { title: '要不要我动手', sub: t.actionLabel || '' };
      case 'action': return { title: '办了', sub: t.actionLabel || '' };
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

  function render(opts) {
    renderHeader();
    const rec = $('record');
    const nearBottom = rec.scrollHeight - rec.scrollTop - rec.clientHeight < 90;
    const prevTop = rec.scrollTop;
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
    if (opts && opts.top) rec.scrollTop = 0;
    else if (nearBottom) requestAnimationFrame(() => { rec.scrollTop = rec.scrollHeight; });
    else rec.scrollTop = prevTop;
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
    (t.notes || []).forEach((n) => {
      const txt = typeof n === 'string' ? n : n.text;
      h += `<div class="sheet plain"><div class="order-text"><span class="who">你</span><span>${esc(txt)}</span></div>
        <div style="margin-top:6px;font-size:12px;color:var(--ink-soft)">她：记下了，这一步做完就照办。</div></div>`;
    });
    if (t.status === 'refused') {
      h += `<div class="sheet">
        <span class="result-badge err">! 这句话没有发出去</span>
        <p class="err-text">这句话没过本机的文字检查（导出时用的也是这份），所以没有发给模型，岛上也没有动。</p>
        <div class="plan-foot">换个说法再试一次就行。</div>
      </div>`;
    }
    if (t.status === 'help') {
      h += `<div class="sheet">
        <span class="result-badge" style="background:#eef3e6;border-color:#cddcbf;color:#4c6b3f">${t.dispatch ? '↘ 单独派活' : '? 从帮助里查到的'}</span>
        <p style="margin:10px 0 0;font-size:13px;line-height:1.7">${esc(t.helpText || '')}</p>
        <div class="plan-foot">${esc(t.helpFoot || '这条是查帮助答的，没有动地图。')}</div>
      </div>`;
    }
    if (t.status === 'action-ask') {
      h += `<div class="sheet">
        <span class="result-badge" style="background:#fbf1d8;border-color:#e7d3a2;color:#8a6a2f">? 要不要我动手</span>
        <p style="margin:10px 0 0;font-size:13px">${esc(t.actionLabel)}</p>
        <div class="plan-foot">${t.actionHard ? '这一步不好收回（会写文件或离开这一页），所以先问你一声。' : '这一步只改界面，不动地图。'}</div>
        <div class="btn-row">
          <button class="btn btn-primary btn-small" data-act="action-go">做吧</button>
          <button class="btn btn-ghost btn-small" data-act="action-cancel">算了</button>
        </div>
      </div>`;
    }
    if (t.status === 'action') {
      h += `<div class="sheet">
        <span class="result-badge" style="background:#eef3e6;border-color:#cddcbf;color:#4c6b3f">✓ 已经办了</span>
        <p style="margin:10px 0 0;font-size:13px">${esc(t.actionLabel || '')}</p>
        <div class="plan-foot">这不是地图改动：不算进这一单的步数和改动数，也不会占一步撤回。</div>
      </div>`;
    }
    if (t.status === 'thinking') {
      h += `<div class="sheet"><div class="nap"><span class="zzz">· · ·</span><span>正在读地图、拆步骤…</span></div></div>`;
    }
    if (t.status === 'clarify') {
      const opts = t.suggest || [];
      h += `<div class="sheet"><p style="margin:0 0 10px">${esc(t.clarify)}</p>
        ${opts.length ? `<div class="btn-row wrap">${opts.map((o, i) => `<button class="btn btn-ghost btn-small" data-act="draft" data-fill="${esc(o)}">${esc(o)}</button>`).join('')}</div>` : ''}
        <div class="plan-foot">可以说得具体一点，比如「西北的山坡」「东边靠海的空地」。选一个只会填进输入框，不会替你发出去。</div></div>`;
    }
    if (t.status === 'error' && t.error) {
      const kind = t.error.kind || '';
      const account = kind === 'account';
      const region = kind === 'region';
      h += `<div class="sheet">
        <span class="result-badge err">${account ? '! 账号还没就绪' : region ? '! 越界了，整笔退回' : '! 这一步没发出去'}</span>
        <p class="err-text">${esc(t.error.text || '请求失败了。')}</p>
        ${t.error.detail ? `<div class="err-detail">${esc(t.error.detail)}</div>` : ''}
        <div class="btn-row">
          <button class="btn btn-primary btn-small" data-act="retry">重试</button>
          ${account || region ? '' : '<button class="btn btn-ghost btn-small" data-act="fix-key">改密钥</button>'}
          <button class="btn btn-ghost btn-small" data-act="use-local">用本地规划器</button>
        </div>
        <div class="plan-foot">${account ? '密钥留在原处，没有清掉；地图没有被改动。' : region ? '区域外一格没碰；把区域画大一点再试。' : '地图没有被改动。'}</div>
      </div>`;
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
          ${s.children && (state === 'doing' || r) ? `<div class="subtask"><ul class="todo">${s.children.map((c, ci) => {
            const p = t.childProgress && t.childProgress[i] ? t.childProgress[i][ci] : null;
            const total = p ? p.total : (c.ops ? (c.ops.length || 1) : c.count || 1);
            const done = r ? total : (p ? p.done : 0);
            return `<li class="${r ? 'done' : 'doing'}"><span class="mark">${r ? '✓' : ''}</span><span class="label">${esc(c.label)}</span><span class="count">${done}/${total}</span></li>`;
          }).join('')}</ul></div>` : ''}`;
      }).join('');
    }

    const note = t.status === 'await'
      ? '这份计划是按你的要求拟定的，执行前我会先征求你的意见。'
      : t.status === 'await-step'
        ? `下一步是「${esc(plan.stages[t.results.length] ? plan.stages[t.results.length].label : '')}」，它改动的范围比较大，先问你一声。`
        : building
          ? (done === 0 ? '先把地基铺开，马上就能看见东西立起来。' : done >= total ? '收尾，对一遍你原话里的要求。' : (done * 2 >= total ? '过半了，' : '还在前半段，') + esc(plan.stages[Math.min(done, total - 1)].label) + '正在进行。')
          : '';

    const footer = t.status === 'await'
      ? `<div class="plan-foot">标着「检查点」的步骤我会再和你确认。</div>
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
        ${t.status === 'await' && t.dry ? `<div class="dry-line">试算：会改 ${t.dry.changes} 处${t.dry.refused.length ? `，其中 ${t.dry.refused.length} 处放不下（${esc(t.dry.refused[0].msg)}）` : '，没有冲突'}</div>` : ''}
        ${t.status === 'await' && t.trace && t.trace.length ? `<ul class="trace">${t.trace.map((x) => `<li><span>${esc(x.label)}</span><em>${esc(x.meta)}</em></li>`).join('')}</ul>` : ''}
        ${t.annotOff ? '<div class="plan-foot" style="margin:6px 0 0">计划标注图层锁着，这次不在地图上画框，计划按文字给你。</div>' : ''}
        <ul class="${t.status === 'await' ? 'stages' : 'todo'}">${stages}</ul>
        ${annStack.length ? '<div class="btn-row" style="margin-top:8px"><button class="btn btn-ghost btn-small" data-act="undo-annot">撤回一笔标注</button></div>' : ''}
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
    const changed = (r.tiles || 0) + (r.objects || 0) > 0;
    const canUndo = !t.undone && changed;
    return `<div class="sheet">
      <span class="result-badge">${t.undone ? '↩ 已撤回' : '✓ 已建成'}</span>
      <h3 class="sheet-title" style="margin-top:10px">${esc(t.plan.title)}</h3>
      <img class="thumb" src="${thumb}" alt="这次建成的样子">
      <div class="stats">
        <div class="stat"><b>${r.tiles || 0}</b><span>实落格子</span></div>
        <div class="stat"><b>${r.objects || 0}</b><span>新增物品</span></div>
      </div>
      <p style="margin:10px 0 0;font-size:12.5px;color:var(--ink-soft)">${esc(r.summary || t.plan.summary)}</p>
      <div class="receipt ${t.flipped ? 'is-flipped' : ''}" style="margin-top:10px">
        ${t.flipped ? `<div class="receipt-panel">
          <h5>这次建了什么</h5>
          <ul class="step-list">${(t.results || []).map((s, i) => `<li>${esc(s.label)} · ${esc(s.detail || s.short)}${!t.undone && i === t.results.length - 1 ? ` <button class="text-link step-undo" data-act="undo-step">撤回这一步</button>` : ''}</li>`).join('')}${(t.undoneList || []).map((s) => `<li class="is-undone">${esc(s.label)} · 已撤回</li>`).join('')}</ul>
          <h5 style="margin-top:12px">撤回会收回什么</h5>
          <p style="font-size:12px;color:var(--ink-soft);margin:0 0 8px">${t.undone ? '已经撤回，岛上回到开工前的样子。' : `收回本次 ${t.results.length} 步、共 ${(r.tiles || 0) + (r.objects || 0)} 处改动；其中 ${ownEdits(t)} 处是你自己的编辑。`}</p>
          ${t.confirmUndo ? `<div class="confirm-box">
            <p>确认把岛退回开工前？你自己的 ${ownEdits(t)} 处编辑也会一并消失。</p>
            <div class="btn-row" style="margin-top:8px">
              <button class="btn btn-danger btn-small" data-act="undo-confirm">确认撤回</button>
              <button class="btn btn-ghost btn-small" data-act="undo-cancel">再想想</button>
            </div>
          </div>` : `<div class="btn-row" style="margin-top:6px">
            ${canUndo ? '<button class="btn btn-danger btn-small" data-act="undo-ask">撤回这一单</button>' : ''}
            <button class="btn btn-ghost btn-small" data-act="flip">翻回正面</button>
          </div>${!t.undone && !canUndo ? '<div class="plan-foot">这一单没有改到岛，没有可收回的东西。</div>' : ''}`}
        </div>` : `<div class="receipt-panel receipt-front">
          <div style="font-size:12.5px;color:var(--ink-soft);line-height:1.6">${t.undone ? '这一单已经撤回，岛回到开工前。' : '整单可以一次撤回；撤回只收这一单的改动，你之前的编辑不会被动到。'}</div>
          <div class="btn-row" style="margin-top:10px">
            <button class="btn btn-ghost btn-small" data-act="log">建造过程</button>
            <button class="btn btn-ghost btn-small" data-act="save-recipe">存成方案</button>
            <button class="btn btn-ghost btn-small" data-act="flip">回执背面</button>
          </div>        </div>`}
        <span class="flip-hint">▤ 回执可以翻面</span>
      </div>
    </div>`;
  }

  function ownEdits(t) {
    return Math.max(0, (world && world.userEdits ? world.userEdits : 0) - (t.userBase || 0));
  }

  function undoStep() {
    const t = session.active;
    if (!t || !t.stepBase || !t.results.length) return;
    if (job) {
      toast('任务还在跑，停下再逐步撤回');
      return;
    }
    const i = t.results.length - 1;
    const base = t.stepBase[i];
    if (!base) return;
    World.restore(world, base);
    const gone = t.results.splice(i, 1)[0];
    t.undoneList = t.undoneList || [];
    t.undoneList.unshift(gone);
    recountReceipt(t);
    t.thumb = renderer.snapshotThumb(420, 220);
    renderer.invalidate();
    drawZones(t.plan.zones || []);
    render({ top: true });
    toast('撤回了一步');
  }

  function recountReceipt(t) {
    const base = t.baseline;
    let tiles = 0;
    for (let i = 0; i < world.height.length; i++) {
      if (world.height[i] !== base.height[i] || world.type[i] !== base.type[i]) tiles++;
    }
    const before = base.objects.filter((o) => !o.dead).length;
    const after = world.objects.filter((o) => !o.dead).length;
    const objects = Math.max(0, after - before);
    t.changeCount = tiles + objects;
    t.receipt = { tiles, objects, summary: t.plan.summary };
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

  function act(name, el) {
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
      case 'undo-ask': if (t) { t.confirmUndo = true; render({ top: true }); } break;
      case 'undo-cancel': if (t) { t.confirmUndo = false; render({ top: true }); } break;
      case 'undo-confirm': if (t) { t.confirmUndo = false; undoJob(); } break;
      case 'undo-annot': undoAnnot(); break;
      case 'undo-step': undoStep(); break;
      case 'log': openLog(); break;
      case 'flip': if (t) { t.flipped = !t.flipped; render({ top: true }); } break;
      case 'retry': retryOrder(); break;
      case 'action-go': if (t && t.status === 'action-ask') runAction(t); break;
      case 'action-cancel': if (t && t.status === 'action-ask') { t.status = 'stopped'; t.endedAt = Date.now(); Ops.record(t, { note: '动作被取消' }); render(); } break;
      case 'save-recipe': if (t && t.plan) { const r = Ops.addRecipe(t, t.plan.title); toast(r ? `已存成方案「${r.name}」` : '这份计划存不下来'); } break;
      case 'fix-key': openSettings(); break;
      case 'use-local': useLocalInstead(); break;
      case 'draft': {
        const fill = el && el.dataset ? el.dataset.fill : '';
        if (fill) { $('composer').value = fill; autoGrow(); $('composer').focus(); }
        break;
      }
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

  /* ---------- 本地文本检查（和导出共用的一份词表，ASST-18/19） ---------- */

  const SCREEN = [
    '炸弹', '炸药', '爆炸物', '制毒', '毒品', '冰毒', '枪支', '买枪',
    '色情', '裸照', '强暴', '自杀', '自残', '恐怖袭击',
  ];

  function screen(text) {
    const s = String(text || '');
    return !SCREEN.some((w) => s.indexOf(w) >= 0);
  }

  /* 标注图层被隐藏或锁住时，助手不写标注，计划只给文字（ASST-23） */
  function annotOff() {
    const cb = document.getElementById('cbZones');
    const lock = document.getElementById('cbZoneLock');
    return (cb && !cb.checked) || (lock && lock.checked);
  }

  /* 标注自己的撤回栈：一次退一笔，地形撤回不动它（ASST-23） */
  let annStack = [];
  let annCurrent = '[]';

  function drawZones(zones) {
    if (!renderer) return;
    /* 助手自拟的标签也要过同一套本地文字检查（ASST-24）：不过就退回中性叫法，框照画 */
    const safe = (zones || []).map((z) => (z && !screen(z.label || '') ? { ...z, label: '区域' } : z));
    const key = JSON.stringify(safe);
    if (key !== annCurrent) {
      annStack.push(annCurrent);
      if (annStack.length > 20) annStack.shift();
      annCurrent = key;
    }
    renderer.setZones(annotOff() ? [] : safe);
  }

  /* 计划画自己的标注时，地图上原有的标注一并留着；上一份计划的标注会被新的换掉（ASST-22） */
  function mergeZones(base, added) {
    const keep = (base || []).filter((z) => z && z.src !== 'plan');
    const same = (a, b) => a && b && a.label === b.label
      && Number(a.x) === Number(b.x) && Number(a.y) === Number(b.y)
      && Number(a.w) === Number(b.w) && Number(a.h) === Number(b.h);
    const mine = (added || []).filter(Boolean)
      .filter((z) => !keep.some((b) => same(z, b)))
      .map((z) => ({ ...z, src: 'plan' }));
    return keep.concat(mine);
  }

  function undoAnnot() {
    if (!annStack.length) { toast('标注没有可以撤回的'); return; }
    annCurrent = annStack.pop();
    let list = [];
    try { list = JSON.parse(annCurrent) || []; } catch (e) { list = []; }
    renderer.setZones(annotOff() ? [] : list);
    render();
    toast('标注撤回一笔');
  }

  /* ---------- 助手区域（ASST-11）：整件 footprint 都必须落在框里 ---------- */
  function currentRegion() {
    const a = window.__app;
    return a && a.getRegion ? a.getRegion() : null;
  }

  function outsideRegion(cells, kind) {
    const r = currentRegion();
    if (!r || !r.w) return 0;
    let out = 0;
    for (const [x, y] of cells) {
      const fp = kind === 'house' ? [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]] : [[x, y]];
      const stray = fp.some(([fx, fy]) => fx < r.x || fy < r.y || fx >= r.x + r.w || fy >= r.y + r.h);
      if (stray) out++;
    }
    return out;
  }

  function regionStrays(plan) {
    const list = [];
    if (!currentRegion()) return list;
    for (const s of (plan && plan.stages) || []) {
      for (const op of s.ops || []) {
        if (!op.cells || !op.cells.length) continue;
        const n = outsideRegion(op.cells, op.kind);
        if (n) list.push({ stage: s.label, kind: KIND_CN[op.kind] || op.t, n });
      }
    }
    return list;
  }

  /* ---------- 参考图：贴一张图，让模型照图估布局（ASST 里有原型，这里补上） ---------- */
  function setRef(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) { toast('只能放图片'); return; }
    if (file.size > 8 * 1024 * 1024) { toast('图太大了，换一张小一点的'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      session.ref = { dataUrl: String(reader.result || ''), name: file.name || '参考图' };
      const chip = $('refChip');
      $('refThumb').src = session.ref.dataUrl;
      $('refName').textContent = session.ref.name.length > 14 ? session.ref.name.slice(0, 12) + '…' : session.ref.name;
      chip.hidden = false;
      if (!(session.settings.real && !isLocal())) toast('参考图要接视觉模型才能看；没有的话就只用文字描述');
    };
    reader.readAsDataURL(file);
  }

  function clearRef() {
    session.ref = null;
    const chip = $('refChip');
    if (chip) chip.hidden = true;
    const input = $('refInput');
    if (input) input.value = '';
  }

  /* 地块 lead 和每个 helper 都有 id：用户在跑到一半时能点名问某一块（ASST-30） */
  const CN_N = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

  /* 单独给某个 helper / lead 派一件小活（ASST-47 / ASST-30 的最后一层）
     认「让 h2-2 摆一把椅子」「给 h2-3 加一张床」「让 lead-2 再补两间房」这类说法；
     整单还在跑就塞进这个 helper 的队列，跑完的就当场落在地上。 */
  const SIDE_KINDS = [
    [/(柜子|柜)/, 'cabinet'], [/(椅子|椅)/, 'chair'], [/(桌子|桌)/, 'table'], [/(床)/, 'bed'],
    [/(房子|房屋|房|屋)/, 'house'], [/(松树|松|树)/, 'pine'], [/(灯)/, 'lamp'],
    [/(花)/, 'flower'], [/(石头|石凳|坐处)/, 'rock'],
  ];
  const SIDE_LABEL = { cabinet: '柜子', chair: '椅子', table: '桌子', bed: '床', house: '房子', pine: '松树', lamp: '灯', flower: '花', rock: '石头' };

  function dispatchSide(order) {
    const s = String(order || '');
    const m = s.match(/\b(h\d+-\d+|lead-\d+)\b/i);
    if (!m) return '';
    if (!/(摆|放|加|补|种|派|来|给|去|做|铺)/.test(s)) return '';
    const id = m[1].toLowerCase();
    const t = (session.turns || []).slice().reverse()
      .find((x) => x && ((x.helperRoster && Object.keys(x.helperRoster).length) || (x.leadRoster && Object.keys(x.leadRoster).length)));
    if (!t) return `这会儿还没有派出去的 ${id}，先把一单跑到派单那一步再说。`;
    let stageIdx = -1;
    let helperIdx = -1;
    if (id.indexOf('h') === 0) {
      const hm = id.match(/^h(\d+)-(\d+)$/);
      if (!hm) return `没找到 ${id} 这个 helper。`;
      stageIdx = Number(hm[1]) - 1;
      helperIdx = Number(hm[2]) - 1;
    } else {
      stageIdx = Number(id.split('-')[1]) - 1;
    }
    const stage = t.plan && t.plan.stages ? t.plan.stages[stageIdx] : null;
    if (!stage) return `没找到 ${id} 属于哪一步，可能是记错了。`;
    const kids = (stage.children || []).filter((c) => c.ops && c.ops.length);
    const kid = helperIdx >= 0 ? kids[helperIdx] : null;
    if (id.indexOf('h') === 0 && !kid) return `${id} 不在这一步的派单名单里。`;
    const baseCells = [];
    (kid ? [kid] : kids).forEach((c) => c.ops.forEach((op) => (op.cells || []).forEach(([x, y]) => baseCells.push([x, y]))));
    if (!baseCells.length) return `${id} 手上还没有格子，先等它派到活。`;

    /* 派什么活 */
    let kind = '';
    for (const [re, k] of SIDE_KINDS) { if (re.test(s)) { kind = k; break; } }
    if (!kind) return `没听懂要给 ${id} 派什么（现在会摆桌 / 椅 / 床 / 柜 / 房 / 树 / 灯 / 花 / 石头）。`;
    const nm = s.match(/([一二两三四五六七八九十\d]+)\s*(?:把|张|个|件|间|棵|盏|朵|块|处)/);
    let count = nm ? (CN_N[nm[1]] || Number(nm[1]) || 1) : 1;
    count = Math.max(1, Math.min(6, count));

    /* 挨着它自己那片地找空格（离得近才像它干的活） */
    const seeds = [];
    baseCells.forEach(([x, y]) => {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) seeds.push([x + dx, y + dy]);
    });
    baseCells.forEach(([x, y]) => seeds.push([x, y]));
    const cells = [];
    const taken = new Set();
    for (const [x, y] of seeds) {
      if (cells.length >= count) break;
      if (x < 1 || y < 1 || x >= World.W - 1 || y >= World.H - 1) continue;
      if (taken.has(`${x},${y}`)) continue;
      taken.add(`${x},${y}`);
      if (World.heightAt(world, x, y) < 0) continue;
      if (World.typeAt(world, x, y) === World.T.WATER) continue;
      if (World.objectAt(world, x, y)) continue;
      cells.push([x, y]);
    }
    if (!cells.length) return `${id} 周围一圈没有空地了，换个说法让它往旁边一点（或者先收走几件）。`;

    const op = { t: 'objects', kind, cells };
    let landed = 0;
    const live = session.active && session.active.status === 'building' && job && job.turn === t && job.idx === stageIdx && job.children;
    if (live && helperIdx >= 0 && job.children[helperIdx]) {
      job.children[helperIdx].queue.push(chunksOf({ ops: [op] }, 1)[0] || op);
      job.children[helperIdx].total += cells.length;
      if (t.helperRoster && t.helperRoster[stageIdx] && t.helperRoster[stageIdx][helperIdx]) {
        t.helperRoster[stageIdx][helperIdx].total += cells.length;
      }
      landed = cells.length;
    } else {
      const r = World.applyOps(world, [op]);
      landed = r.objects || 0;
      renderer.invalidate();
      if (t.changeCount !== undefined) t.changeCount += landed;
    }
    if (!t.sideJobs) t.sideJobs = [];
    t.sideJobs.push({ id, kind, cells, landed, live: !!live });
    trace(t, '单独派活', `${id} 接了 ${count} ${SIDE_LABEL[kind]}，落在 (${cells.map((c) => c.join(',')).join(' / ')})`);
    const where = cells.map((c) => `(${c[0]},${c[1]})`).join('、');
    const head = live ? `已经塞进 ${id} 的队列，` : '这一单已经跑完了，所以我自己动手，';
    return `派给 ${id}：${count} 个${SIDE_LABEL[kind]}，落在 ${where}。${head}${live ? `它干完手上这格就接着来，整单不停。` : `落了 ${landed} 件，整单的施工记录没被打断。`}`;
  }

  function agentLookup(order) {
    const s = String(order || '');
    if (!/(helper|帮手|分身|地块|块地|lead|领班|主任务)/i.test(s)) return '';
    if (!/(在干什么|干嘛|干啥|干什么|进度|到哪|干完|怎么样|状态|还有几|谁|几个|报一下)/.test(s)) return '';
    /* 找最近一个真派过 helper 的单子（问进度本身也会占一轮，不能被自己挡住） */
    const t = (session.turns || []).slice().reverse()
      .find((x) => x && x.helperRoster && Object.keys(x.helperRoster).length) || session.active;
    if (!t) return '这会儿手上没有在跑的任务，也没有派出去的 helper。';
    const roster = t.helperRoster || {};
    const leads = t.leadRoster || {};
    const idxs = Object.keys(roster).map(Number).sort((a, b) => a - b);
    if (!idxs.length) {
      return t.status === 'done'
        ? '这一单没派 helper：只有一次派多块地的活（比如铺满一整片街区）才会分出 helper，这次是一路自己干的。'
        : '这一单还没派 helper。等走到「沿街排房屋」这一步，地块 lead 才会每块地派一个人。';
    }
    const stageName = (i) => {
      const st = t.plan && t.plan.stages ? t.plan.stages[i] : null;
      return st ? st.label : `第 ${i + 1} 步`;
    };
    const line = (h) => `${h.label}（${h.id}）${h.done}/${h.total} 格`;
    const m = s.match(/第\s*([一二三四五六七八九十\d]+)\s*(?:块地|个|号)?/);
    const n = m ? (CN_N[m[1]] || Number(m[1]) || 0) : 0;
    if (n) {
      for (let k = idxs.length - 1; k >= 0; k--) {
        const h = roster[idxs[k]][n - 1];
        if (h) {
          const done = h.done >= h.total;
          return `「${stageName(idxs[k])}」里第 ${n} 块地是 ${h.id}：${h.done}/${h.total} 格${done ? '，已经干完' : '，还在干'}。`;
        }
      }
      return `这一步只派到 ${roster[idxs[idxs.length - 1]].length} 块地，没有第 ${n} 块。`;
    }
    if (/lead|领班/i.test(s)) {
      const parts = idxs.map((i) => {
        const l = leads[i];
        const done = roster[i].filter((h) => h.done >= h.total).length;
        const total = roster[i].filter((h) => h.done >= h.total || h.done > 0).length;
        return `「${stageName(i)}」${l ? l.id : 'lead'} 带 ${roster[i].length} 个 helper：${done} 个干完${total - done > 0 ? `，${total - done} 个正在干` : ''}`;
      });
      return parts.join('；') + '。要问具体某一块，就说「第 2 块地呢」。';
    }
    const last = idxs[idxs.length - 1];
    return `「${stageName(last)}」派了 ${roster[last].length} 个 helper：` + roster[last].map(line).join('、') + '。';
  }

  function sendOrder(text) {
    const order = String(text || '').trim();
    if (!order) return;
    if (!session.connected) {
      toast('先在设置里连接一个模型，或点「先用本地规划器」');
      return;
    }
    /* 单独给某个 helper / lead 派一件小活（ASST-47）：先于「问进度」判，免得「让 h2-2 摆一把椅子」被当成问话 */
    const sideSay = dispatchSide(order);
    if (sideSay) {
      const keep = session.active;
      const turn = baseTurn(order, 'help');
      turn.dispatch = true;
      turn.helpText = sideSay;
      turn.helpFoot = '这条是单独派活的回执：活已经落到地上，整单没被打断。';
      turn.endedAt = Date.now();
      pushTurn(turn);
      /* 整单还在施工时，别把面板抢到这个回执上：让它继续显示施工进度 */
      if (keep && keep.status === 'building') { session.active = keep; render(); }
      Ops.record(turn, { note: '单独派活' });
      return;
    }
    /* 正在施工时点名问某个 helper / 地块 lead，直接答进度，不打断施工（ASST-30） */
    const agentSay = agentLookup(order);
    if (agentSay) {
      const turn = baseTurn(order, 'help');
      turn.helpText = agentSay;
      turn.endedAt = Date.now();
      pushTurn(turn);
      Ops.record(turn, { note: '问分身进度' });
      return;
    }
    if (session.active && (session.active.status === 'building' || session.active.status === 'paused')) {
      return noteDuringBuild(order);
    }
    if (session.active && session.active.status === 'await-step') {
      return guidePendingStage(order);
    }
    if (session.active && session.active.status === 'await' && window.Intent && Intent.isEditAsk(order)) {
      return editPlan(session.active, order);
    }
    if (!screen(order)) {
      const turn = {
        id: 't' + Date.now(),
        order,
        status: 'refused',
        plan: null,
        results: [],
        notes: [],
        startedAt: Date.now(),
        endedAt: Date.now(),
        stageIdx: 0,
        changeCount: 0,
      };
      session.turns.push(turn);
      session.active = turn;
      $('composer').value = '';
      autoGrow();
      render();
      Ops.record(turn, { note: '没过本地检查' });
      return;
    }
    const intent = window.Intent ? Intent.route(order, world, renderer && renderer.getZones ? renderer.getZones() : []) : null;
    if (intent) return handleIntent(order, intent);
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
      undoneList: [],
      stepBase: [],
      userBase: world.userEdits || 0,
      baseline: World.snapshot(world, '开工前', 'agent'),
      ref: session.ref || null,
      baseZones: (renderer && renderer.getZones ? renderer.getZones() : []).filter((z) => z && z.src !== 'plan'),
    };
    session.turns.push(turn);
    session.active = turn;
    clearRef();
    session.state = 'thinking';
    $('composer').value = '';
    autoGrow();
    render();

    beginPlan(turn);
  }

  /* 一单开工时就定下模型与端点，运行中改设置不改变这一单（ASST-14） */
  function lockOf(t) {
    return t && t.lock ? t.lock : null;
  }

  function isLocalFor(t) {
    const l = lockOf(t);
    if (!l) return isLocal();
    return !l.real || (PROVIDERS[l.provider] || {}).local || !l.key;
  }

  /* ---------- 意图：动作 / 帮助 / 方案库（ASST-31/32/33） ---------- */

  function baseTurn(order, status) {
    return {
      id: 't' + Date.now() + Math.floor(Math.random() * 100),
      order,
      status,
      plan: null,
      results: [],
      notes: [],
      startedAt: Date.now(),
      endedAt: 0,
      stageIdx: 0,
      changeCount: 0,
      flipped: false,
      undone: false,
      undoneList: [],
      stepBase: [],
      userBase: world.userEdits || 0,
      baseline: World.snapshot(world, '开工前', 'agent'),
      baseZones: (renderer && renderer.getZones ? renderer.getZones() : []).filter((z) => z && z.src !== 'plan'),
    };
  }

  function pushTurn(turn) {
    session.turns.push(turn);
    session.active = turn;
    $('composer').value = '';
    autoGrow();
    render();
  }

  function runAction(turn) {
    const a = window.Intent && Intent.ACTIONS[turn.actionKey];
    try {
      if (a) a.run();
    } catch (e) { /* 动作失败不拦任务 */ }
    turn.status = 'action';
    turn.endedAt = Date.now();
    Ops.record(turn, { note: turn.actionLabel });
    render();
    toast('办好了：' + (turn.actionLabel || ''));
  }

  function applyRecipe(rec, order) {
    const t = baseTurn(order || ('照「' + rec.name + '」再做一次'), 'await');
    t.plan = {
      title: rec.name,
      summary: rec.summary || '',
      zones: rec.zones || [],
      stages: JSON.parse(JSON.stringify(rec.stages || [])),
    };
    t.annotOff = annotOff();
    pushTurn(t);
    drawZones(t.plan.zones);
    render();
    toast('方案载入，等你确认');
  }

  /* ---------- 蓝图库：把计划连缩略图一起存下来（ASST-34 的替身） ---------- */
  const BP_KEY = 'petit-clone-blueprints';

  function escapeHtml(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadBps() {
    try {
      const raw = JSON.parse(localStorage.getItem(BP_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function saveBps(list) {
    try { localStorage.setItem(BP_KEY, JSON.stringify(list.slice(0, 24))); } catch (e) { /* 存不下就算了 */ }
  }
  function bpCanSave() {
    return !!(session.active && session.active.plan && session.active.status === 'await');
  }
  function bpFolders(list) {
    const names = [];
    list.forEach((b) => {
      const f = b.folder || '未分组';
      if (names.indexOf(f) < 0) names.push(f);
    });
    return names;
  }

  const BP_TRASH = '待删（你确认后清掉）';

  function renderBps() {
    const grid = $('bpGrid');
    if (!grid) return;
    const list = loadBps();
    const ok = bpCanSave();
    $('bpSave').disabled = !ok;
    $('bpHint').textContent = ok ? '当前这份计划可以存' : '计划出来后，这里才能存';
    if (!list.length) {
      grid.innerHTML = '<p class="bp-empty">还没有蓝图。跑一单满意的，出计划时点上面的按钮存一份。</p>';
      return;
    }
    const folders = bpFolders(list);
    const opts = (cur) => folders.filter((f) => f !== BP_TRASH)
      .map((f) => `<option value="${escapeHtml(f)}"${f === cur ? ' selected' : ''}>${escapeHtml(f)}</option>`).join('')
      + '<option value="__new">新建文件夹…</option>';
    grid.innerHTML = folders.map((folder) => {
      const items = list.filter((b) => (b.folder || '未分组') === folder);
      const trash = folder === BP_TRASH;
      return `<div class="bp-folder" data-folder="${escapeHtml(folder)}">
        <h4 class="bp-folder-name">${escapeHtml(folder)} <span>${items.length}</span>${trash ? '<em class="bp-trash-note">· 还没删，随时能拿回来</em>' : ''}</h4>
        <div class="bp-folder-grid">${items.map((b) => `
          <article class="bp-card" data-bp="${b.id}">
            <div class="bp-thumb">${b.thumb ? `<img alt="" src="${b.thumb}">` : ''}</div>
            <div class="bp-body">
              <b class="bp-name">${escapeHtml(b.name || '蓝图')}</b>
              <span>${(b.stages || []).length} 阶段 · 用过 ${b.uses || 0} 次</span>
              ${trash ? '' : `<select class="bp-move" data-bp-move="${b.id}" title="换一个文件夹">${opts(folder)}</select>`}
            </div>
            <div class="bp-card-actions">
              ${trash
                ? `<button class="btn btn-ghost bp-restore" data-bp-restore="${b.id}">拿回来</button>
                   <button class="text-link bp-del-forever" data-bp-forever="${b.id}">彻底删掉</button>`
                : `<button class="btn btn-primary bp-apply" data-bp-apply="${b.id}">套用</button>
                   <button class="text-link bp-rename" data-bp-rename="${b.id}">改名</button>
                   <button class="text-link bp-up" data-bp-up="${b.id}" title="往前挪">↑</button>
                   <button class="text-link bp-down" data-bp-down="${b.id}" title="往后挪">↓</button>
                   <button class="text-link bp-del" data-bp-del="${b.id}">删掉</button>`}
            </div>
          </article>`).join('')}</div>
      </div>`;
    }).join('');
  }

  /* 同一文件夹内换位；跨文件夹不换（收进待删的那一层不动） */
  function moveOrder(id, dir) {
    const list = loadBps();
    const bp = list.filter((b) => b.id === id)[0];
    if (!bp) return;
    const folder = bp.folder || '未分组';
    const sameFolder = list.filter((b) => (b.folder || '未分组') === folder);
    const at = sameFolder.indexOf(bp);
    const to = at + dir;
    if (to < 0 || to >= sameFolder.length) return;
    const other = sameFolder[to];
    const i = list.indexOf(bp);
    const j = list.indexOf(other);
    list[i] = other;
    list[j] = bp;
    saveBps(list);
    renderBps();
  }
  function openBps() {
    renderBps();
    $('bpModal').classList.add('is-open');
  }
  function saveCurrentBp() {
    const t = session.active;
    if (!bpCanSave()) { toast('先让它出一份计划，再存蓝图'); return; }
    const thumb = renderer && renderer.snapshotThumb ? renderer.snapshotThumb(300, 150) : '';
    const list = loadBps();
    const folder = (($('bpFolderNew') && $('bpFolderNew').value) || '').trim() || '未分组';
    list.unshift({
      id: 'b' + Date.now(),
      name: t.plan.title || '蓝图',
      folder,
      summary: t.plan.summary || '',
      zones: t.plan.zones || [],
      stages: JSON.parse(JSON.stringify(t.plan.stages || [])),
      thumb,
      uses: 0,
      createdAt: Date.now(),
    });
    saveBps(list);
    if ($('bpFolderNew')) $('bpFolderNew').value = '';
    renderBps();
    toast(`存进蓝图库了 · ${folder}`);
  }

  function renameBp(id) {
    const card = document.querySelector(`.bp-card[data-bp="${id}"]`);
    const nameEl = card && card.querySelector('.bp-name');
    if (!nameEl) return;
    const old = nameEl.textContent;
    nameEl.innerHTML = `<input class="bp-rename-input" value="${escapeHtml(old)}" maxlength="24">`;
    const input = nameEl.querySelector('input');
    input.focus();
    input.select();
    const commit = (ok) => {
      const next = ok ? input.value.trim() : '';
      if (next && screen(next)) {
        const list = loadBps();
        const bp = list.filter((b) => b.id === id)[0];
        if (bp) {
          bp.name = next;
          saveBps(list);
          toast('改好了 · ' + next);
        }
      } else if (next) {
        toast('这个名字没过本地文字检查');
      }
      renderBps();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(true); }
      if (e.key === 'Escape') { e.preventDefault(); commit(false); }
    });
    input.addEventListener('blur', () => commit(true));
  }

  function moveBp(id, folder) {
    if (folder === '__new') {
      /* 用顶部那个「存到哪个文件夹」输入框当新名字，不弹系统对话框 */
      const name = (($('bpFolderNew') && $('bpFolderNew').value) || '').trim();
      if (!name) { toast('先在上面填一个文件夹名，再选「新建」'); renderBps(); return; }
      if (!screen(name)) { toast('这个文件夹名没过本地文字检查'); renderBps(); return; }
      folder = name;
      $('bpFolderNew').value = '';
    }
    const list = loadBps();
    const bp = list.filter((b) => b.id === id)[0];
    if (!bp) return;
    bp.folder = folder;
    saveBps(list);
    renderBps();
    toast(`挪到「${folder}」`);
  }

  function exportBps() {
    const list = loadBps();
    const body = JSON.stringify({ kind: 'petit-clone-blueprints', v: 1, at: Date.now(), list }, null, 2);
    const a = document.createElement('a');
    a.download = 'blueprints.json';
    a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`导出 ${list.length} 份蓝图`);
  }

  function importBps(file) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      let data;
      try { data = JSON.parse(String(fr.result)); } catch (e) { toast('这个文件不是蓝图库'); return; }
      const incoming = Array.isArray(data) ? data : (data && data.list) || [];
      if (!incoming.length) { toast('文件里没有蓝图'); return; }
      const list = loadBps();
      const ids = {};
      list.forEach((b) => { ids[b.id] = 1; });
      let added = 0;
      incoming.slice(0, 24).forEach((b) => {
        if (!b || !b.id || ids[b.id] || !Array.isArray(b.stages)) return;
        list.push({ ...b, id: 'b' + Date.now() + Math.floor(Math.random() * 999), uses: b.uses || 0 });
        added++;
      });
      saveBps(list);
      renderBps();
      toast(added ? `读进 ${added} 份蓝图` : '这些都是已有的，没有重复加');
    };
    fr.readAsText(file);
  }
  function applyBp(id) {
    const list = loadBps();
    const bp = list.filter((b) => b.id === id)[0];
    if (!bp) return;
    bp.uses = (bp.uses || 0) + 1;
    saveBps(list);
    const t = session.active;
    if (t && t.status === 'await' && t.plan) {
      const plan = {
        title: bp.name,
        summary: bp.summary || '',
        zones: bp.zones || [],
        stages: JSON.parse(JSON.stringify(bp.stages || [])),
      };
      stripChildren(plan);
      repairPlan(plan);
      t.plan = plan;
      t.dry = dryRun(plan);
      trace(t, '蓝图', `套用「${bp.name}」，${t.dry.changes} 处改动`);
      drawZones(plan.zones);
      render();
      toast('蓝图套到当前计划上，等你批准');
    } else {
      applyRecipe(bp, '套用蓝图「' + bp.name + '」');
    }
    $('bpModal').classList.remove('is-open');
  }
  function delBp(id) {
    /* 不真删：先进「待删」文件夹，用户自己确认才清（ASST-34） */
    const list = loadBps();
    const bp = list.filter((b) => b.id === id)[0];
    if (!bp) return;
    bp.folder = BP_TRASH;
    bp.deletedAt = Date.now();
    saveBps(list);
    renderBps();
    toast('挪进「待删」了，没真删');
  }

  function restoreBp(id) {
    const list = loadBps();
    const bp = list.filter((b) => b.id === id)[0];
    if (!bp) return;
    bp.folder = '未分组';
    delete bp.deletedAt;
    saveBps(list);
    renderBps();
    toast('拿回来了，在「未分组」里');
  }

  function deleteBpForever(id) {
    saveBps(loadBps().filter((b) => b.id !== id));
    renderBps();
    toast('彻底删掉了');
  }

  function handleIntent(order, intent) {
    const mode = session.settings.supervision;

    if (intent.kind === 'help') {
      const turn = baseTurn(order, 'help');
      turn.helpText = intent.text;
      turn.endedAt = Date.now();
      pushTurn(turn);
      Ops.record(turn, { note: '帮助问答' });
      return;
    }

    if (intent.kind === 'action') {
      const need = intent.hard ? mode !== 'auto' : mode === 'strict';
      const turn = baseTurn(order, need ? 'action-ask' : 'action');
      turn.actionKey = intent.action;
      turn.actionLabel = intent.label;
      turn.actionHard = !!intent.hard;
      pushTurn(turn);
      if (!need) runAction(turn);
      return;
    }

    if (intent.kind === 'recipe-save') {
      const cur = session.active;
      if (!cur || !cur.plan) {
        toast('还没有能存下来的计划');
        return;
      }
      const rec = Ops.addRecipe(cur, cur.plan.title);
      const turn = baseTurn(order, 'action');
      turn.actionLabel = `把「${rec.name}」存进方案库`;
      turn.endedAt = Date.now();
      pushTurn(turn);
      Ops.record(turn, { note: '方案库' });
      toast('存进方案库了，在运营台里能复用');
      return;
    }

    if (intent.kind === 'recipe-apply') {
      const list = Ops.recipes();
      const name = intent.name || '';
      const hit = list.find((r) => r.name.indexOf(name) >= 0 || (name && name.indexOf(r.name) >= 0)) || list[0];
      if (!hit) {
        toast('方案库还是空的，先把一份计划存进去');
        return;
      }
      applyRecipe(hit, order);
      return;
    }

    if (intent.kind === 'plan') {
      const turn = baseTurn(order, 'await');
      const plan = intent.plan;
      turn.trace = [];
      trace(turn, '本地套件', plan.title || '');
      /* 套件自己已经挑过空地，不再换点（换点会把成套的排布打散） */
      if (!plan.exact) {
        const rep = repairPlan(plan);
        if (rep.moved) trace(turn, '重排', `${rep.moved} 处换点`);
      }
      turn.dry = dryRun(plan);
      trace(turn, '试算', `改 ${turn.dry.changes} 处${turn.dry.refused.length ? `，${turn.dry.refused.length} 处放不下` : '，没有冲突'}`);
      if (turn.dry.refused.length && !plan.exact) {
        const rep2 = repairPlan(plan);
        if (rep2.moved) {
          const dry2 = dryRun(plan);
          if (dry2.refused.length <= turn.dry.refused.length) {
            turn.dry = dry2;
            trace(turn, '收尾', `${rep2.moved} 处换点，还剩 ${dry2.refused.length} 处放不下`);
          }
        }
      }
      const strays = regionStrays(plan);
      if (strays.length) {
        const heads = strays.slice(0, 3).map((s2) => `${s2.stage || '一步'}里 ${s2.n} 处${s2.kind}`).join('、');
        turn.status = 'error';
        turn.error = { kind: 'region', text: `这次有 ${strays.length} 笔在区域外（${heads}），整笔都没落下。` };
        session.state = 'error';
        pushTurn(turn);
        Ops.record(turn, { note: '越出区域，整笔退回' });
        return;
      }
      turn.plan = plan;
      turn.annotOff = annotOff();
      plan.zones = mergeZones(turn.baseZones, plan.zones);
      pushTurn(turn);
      drawZones(turn.plan.zones || []);
      render();
      if (session.settings.supervision === 'auto') setTimeout(() => approvePlan(), 650);
    }
  }

  async function requestPlan(order, t) {
    if (isLocalFor(t)) return { plan: Planner.plan(order, world, session.variant++) };
    const r = await askModel(order, t);
    if (r.err) return r;
    if (!r.plan) return { plan: Planner.plan(order, world, session.variant++), fellBack: true };
    return r;
  }

  /* 模型常把一坨东西塞进一个阶段：按「先地形、再路、再房子、再树和灯」拆开，读起来才像在施工 */
  const SPLIT_LABEL = {
    water: '引出一片水', road: '铺木栈道', field: '开出一块田', raise: '堆高地形', lower: '压低地形', clear: '清掉杂物',
  };
  const SPLIT_KIND = { house: '盖起房屋', pine: '栽松树', lamp: '沿路点灯', flower: '种下花丛' };
  function stageSplit(plan) {
    if (!plan || !plan.stages || plan.stages.length !== 1) return plan;
    const ops = plan.stages[0].ops || [];
    const key = (o) => (o.t === 'objects' ? o.kind : o.t);
    const order = [];
    const bucket = {};
    ops.forEach((o) => {
      const k = key(o);
      if (!bucket[k]) { bucket[k] = []; order.push(k); }
      bucket[k].push(o);
    });
    if (order.length < 2) return plan;
    const rank = (k) => (['raise', 'lower', 'water', 'field', 'road', 'clear'].indexOf(k) >= 0
      ? ['raise', 'lower', 'water', 'field', 'road', 'clear'].indexOf(k)
      : 10 + ['house', 'pine', 'lamp', 'flower'].indexOf(k));
    order.sort((a, b) => rank(a) - rank(b));
    plan.stages = order.map((k) => ({
      label: SPLIT_KIND[k] || SPLIT_LABEL[k] || '继续施工',
      kind: ['house', 'pine', 'lamp', 'flower'].indexOf(k) >= 0 ? 'decor' : 'terrain',
      detail: '',
      checkpoint: false,
      ops: bucket[k],
    }));
    return plan;
  }

  function beginPlan(turn) {
    const order = turn.order;
    const delay = isLocalFor(turn) ? 850 : 0;
    setTimeout(async () => {
      const r = await requestPlan(order, turn);
      if (session.active !== turn) return;
      if (turn.status === 'stopped') return;
      if (r.err) {
        turn.status = 'error';
        turn.error = r.err;
        session.state = 'error';
        render();
        Ops.record(turn, { note: '失败：' + (r.err.kind || '') });
        return;
      }
      if (r.fellBack) toast('模型没有给出可用的方案，已用本地规划器兜底');
      let plan = r.plan;
      /* 贴了图还反问「你想要什么风格」时，再催一次：别问，直接按图排 */
      if (plan.clarify && turn.ref && !isLocalFor(turn)) {
        const again = await askModel(order + '（别反问，直接按图给计划）', turn);
        if (session.active !== turn || turn.status === 'stopped') return;
        if (again && again.plan && !again.plan.clarify) plan = again.plan;
      }
      if (plan.clarify) {
        turn.status = 'clarify';
        turn.clarify = plan.clarify;
        turn.suggest = plan.suggest || [];
        session.active = turn;
        render();
        return;
      }
      plan.stages.forEach((s) => { if (s.kind === 'read') s.detail = s.detail || ''; });
      stageSplit(plan);

      /* 1. 先按地图把放不下的点换个位置 2. 在副本上试算 3. 真模型再自检一轮 */
      turn.trace = [];
      trace(turn, r.fellBack ? '本地规划' : isLocalFor(turn) ? '本地规划' : '模型出计划', r.fellBack ? '模型没给出可用方案' : '');
      if (turn.ref) trace(turn, '参考图', isLocalFor(turn) ? '本地规划器看不了图，只按文字' : turn.refDropped ? '这个模型看不了图，按文字来' : '照图估布局');
      if (turn.mapDropped) trace(turn, '地形图', '模型看不了图，只按地图摘要来');
      else if (turn.mapRead) trace(turn, '地形图', '看图模型先读了一遍干净地形图');
      const rep = repairPlan(plan);
      if (rep.moved) trace(turn, '重排', `${rep.moved} 处换点`);
      let dry = dryRun(plan);
      trace(turn, '试算', `改 ${dry.changes} 处${dry.refused.length ? `，${dry.refused.length} 处放不下` : '，没有冲突'}`);
      /* 真模型：计划太薄（少于 2 阶段 / 改动太少）或有冲突，就让它自己复核一轮 */
      const thin = plan.stages.length < 2 || dry.changes < 3;
      if ((dry.refused.length || thin) && session.settings.real && !isLocalFor(turn)) {
        const fixed = await criticPass(turn, plan, dry, thin);
        if (session.active !== turn) return;
        if (fixed) {
          const rep2 = repairPlan(fixed);
          const dry2 = dryRun(fixed);
          const better = dry2.refused.length <= dry.refused.length && dry2.changes >= dry.changes;
          if (better) {
            if (thin || !fixed.title || fixed.title === '一单计划') fixed.title = plan.title;
            plan = fixed;
            dry = dry2;
            trace(turn, '自检', `${thin ? '计划补厚' : '修正冲突'}：${dry.changes} 处改动、冲突 ${dry.refused.length} 处${rep2.moved ? `，换点 ${rep2.moved}` : ''}`);
          } else {
            trace(turn, '自检', '模型改完更差，沿用原计划');
          }
        } else {
          trace(turn, '自检', '模型没给出修正，沿用原计划');
        }
      }
      /* 收尾：还剩放不下的，再换一次点，能挪的都挪走 */
      if (dry.refused.length) {
        const rep3 = repairPlan(plan);
        if (rep3.moved) {
          const dry3 = dryRun(plan);
          if (dry3.refused.length <= dry.refused.length) {
            dry = dry3;
            trace(turn, '收尾', `${rep3.moved} 处换点，还剩 ${dry.refused.length} 处放不下`);
          }
        }
      }
      turn.dry = dry;

      /* 助手区域：有一笔越界，这次整笔都不落（ASST-11） */
      const strays = regionStrays(plan);
      if (strays.length) {
        const heads = strays.slice(0, 3).map((s) => `${s.stage || '一步'}里 ${s.n} 处${s.kind}`).join('、');
        turn.status = 'error';
        turn.error = {
          kind: 'region',
          text: `这次有 ${strays.length} 笔要动的地方在区域外（${heads}），整笔都没落下。把区域画大一点，或者只让我改区域里的事。`,
        };
        session.state = 'error';
        trace(turn, '区域', `拒了 ${strays.length} 笔越界`);
        render();
        Ops.record(turn, { note: '越出区域，整笔退回' });
        return;
      }

      turn.plan = plan;
      turn.status = 'await';
      turn.annotOff = annotOff();
      plan.zones = mergeZones(turn.baseZones, plan.zones);
      drawZones(plan.zones || []);
      render();
      if (session.settings.supervision === 'auto') setTimeout(() => approvePlan(), 650);
    }, delay);
  }

  /* ---------- 计划已经摆出来时，用一句话改计划 ---------- */
  const DIR_CN = { east: '东边', west: '西边', north: '北边', south: '南边' };
  const KIND_CN = { house: '房子', pine: '松树', lamp: '灯', flower: '花' };

  function shiftCells(cells, dx, dy) {
    return cells.map(([x, y]) => [
      Math.max(1, Math.min(World.W - 2, x + dx)),
      Math.max(1, Math.min(World.H - 2, y + dy)),
    ]);
  }

  /* 分身是按原计划每一格切出来的：改过之后就对不上了，统一拆掉，按改后的 ops 走 */
  function stripChildren(plan) {
    if (!plan || !plan.stages) return plan;
    plan.stages.forEach((s) => { delete s.children; });
    return plan;
  }

  /* 把「往东挪 / 少盖两间 / 删掉第三步」直接算到计划副本上 */
  function applySpec(plan, spec) {
    const next = JSON.parse(JSON.stringify(plan));
    const logs = [];
    if (spec.dropStage || spec.dir || spec.delta) stripChildren(next);
    if (spec.dropStage && spec.dropStage <= next.stages.length) {
      const gone = next.stages.splice(spec.dropStage - 1, 1)[0];
      logs.push(`删掉第 ${spec.dropStage} 阶段「${gone.label || ''}」`);
    }
    if (spec.dir) {
      let moved = 0;
      next.stages.forEach((s) => (s.ops || []).forEach((op) => {
        if (op.t !== 'objects' || !op.cells) return;
        if (spec.kind && op.kind !== spec.kind) return;
        const before = op.cells.map((c) => c.join(',')).join('|');
        op.cells = shiftCells(op.cells, spec.dx, spec.dy);
        if (op.cells.map((c) => c.join(',')).join('|') !== before) moved += op.cells.length;
      }));
      if (moved) logs.push(`往${DIR_CN[spec.dir]}挪 ${moved} 处`);
    }
    if (spec.delta && spec.kind) {
      const groups = [];
      next.stages.forEach((s) => (s.ops || []).forEach((op) => {
        if (op.t === 'objects' && op.kind === spec.kind && op.cells && op.cells.length) groups.push(op);
      }));
      if (spec.delta < 0) {
        let need = -spec.delta;
        let removed = 0;
        for (let i = groups.length - 1; i >= 0 && need > 0; i--) {
          while (need > 0 && groups[i].cells.length) { groups[i].cells.pop(); need--; removed++; }
        }
        if (removed) logs.push(`少 ${removed} 个${KIND_CN[spec.kind] || spec.kind}`);
      } else {
        /* 新加的东西要躲开这份计划里已经排好的点，否则一批准就互相压住 */
        const busy = new Set();
        next.stages.forEach((s) => (s.ops || []).forEach((op) => {
          (op.cells || []).forEach((c) => {
            takenFootprint(world, op.kind || 'pine', c[0], c[1]).forEach(([x, y]) => busy.add(y * World.W + x));
          });
        }));
        const pts = placeCells('objects', spec.kind, spec.delta, busy).slice(0, spec.delta);
        if (pts.length) {
          const last = next.stages[next.stages.length - 1];
          const pure = last && (last.ops || []).every((o) => o.t === 'objects' && o.kind === spec.kind);
          if (pure) last.ops = last.ops.concat([{ t: 'objects', kind: spec.kind, cells: pts }]);
          else next.stages.push({ label: `补${KIND_CN[spec.kind] || '东西'}`, kind: 'decor', detail: '按你说的加', ops: [{ t: 'objects', kind: spec.kind, cells: pts }] });
          logs.push(`多 ${pts.length} 个${KIND_CN[spec.kind] || spec.kind}`);
        }
      }
    }
    return { plan: next, logs };
  }

  async function editPlan(t, text) {
    if (!screen(text)) {
      $('composer').value = '';
      autoGrow();
      toast('这句话没过本地检查，计划没有改动');
      return;
    }
    if (!t.plan) return;
    $('composer').value = '';
    autoGrow();
    const spec = window.Intent ? Intent.editSpec(text) : { dir: '', dx: 0, dy: 0, kind: '', delta: 0, dropStage: 0 };
    const old = t.plan;
    const oldDry = t.dry || dryRun(old);
    let next = null;
    let logs = [];
    let via = '';

    if (session.settings.real && !isLocalFor(t)) {
      const r = await askModel(text, t, { plan: old });
      if (session.active !== t || t.status === 'stopped') return;
      if (r && r.plan) {
        stripChildren(r.plan);
        const rep = repairPlan(r.plan);
        const dry = dryRun(r.plan);
        if (dry.refused.length <= oldDry.refused.length) {
          next = r.plan;
          via = 'model';
          t.dry = dry;
          if (rep.moved) logs.push(`换点 ${rep.moved}`);
        }
      }
    }
    if (!next && (spec.dir || spec.delta || spec.dropStage)) {
      const res = applySpec(old, spec);
      next = res.plan;
      logs = logs.concat(res.logs);
      const rep = repairPlan(next);
      if (rep.moved) logs.push(`换点 ${rep.moved}`);
      via = 'local';
    }
    if (!next) {
      toast('没听出要改哪一步，换个说法：把第三阶段的房子挪到东边');
      return;
    }
    if (!next.title) next.title = old.title;
    t.plan = next;
    t.dry = dryRun(next);
    trace(t, '改计划', `${via === 'model' ? '照你说的改' : '按规则改'}${logs.length ? `：${logs.join('，')}` : ''}，现在 ${t.dry.changes} 处`);
    drawZones(next.zones || []);
    render();
    toast(via === 'model' ? '计划改好了，还是等你批准' : '计划按说法改了，还是等你批准');
  }

  function retryOrder() {    const t = session.active;
    if (!t || t.status !== 'error') return;
    t.status = 'thinking';
    t.error = null;
    session.state = 'thinking';
    render();
    beginPlan(t);
  }

  function useLocalInstead() {
    const t = session.active;
    if (!t) return;
    session.settings.real = false;
    session.settings.provider = 'local';
    session.connected = true;
    t.status = 'thinking';
    t.error = null;
    session.state = 'thinking';
    render();
    beginPlan(t);
  }

  function noteDuringBuild(text) {
    const t = session.active;
    if (!screen(text)) {
      $('composer').value = '';
      autoGrow();
      toast('这句话没过本地检查，没有发出去；任务照常继续');
      return;
    }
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
    /* 已经开工了就不再重复批准，避免整单跑两遍 */
    if (t.status === 'building' || t.status === 'paused') return;
    t.status = 'building';
    t.startedAt = t.startedAt || Date.now();
    t.lock = t.lock || { provider: session.settings.provider, model: session.settings.model, base: session.settings.base, key: session.settings.key, real: session.settings.real };
    job = { turn: t, idx: 0, stop: false, pause: false, timer: null, queue: [], agg: null, baseline: t.baseline, firstApproved: true };
    session.state = 'building';
    render();
    persistJob();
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
      t.annotOff = annotOff();
      drawZones(plan.zones || []);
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
    clearPersistedJob();
    render();
  }

  function guidePendingStage(text) {
    const t = session.active;
    if (!t || !job) return;
    if (!screen(text)) {
      $('composer').value = '';
      autoGrow();
      toast('这句话没过本地检查，这一步还等你点头');
      return;
    }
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
    if (!t || !job) return;
    /* 同一步只认一次：连点、或多点一下，都不会把这一步再盖一遍 */
    if (t.status === 'building' || t.status === 'paused') return;
    if (job.approvedIdx === job.idx) return;
    job.approvedIdx = job.idx;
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
    if (!job) return;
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
      persistJob();
      return;
    }
    job.firstApproved = false;
    runStage(st);
  }

  function chunksOf(stage, size) {
    const step = size || 4;
    const chunks = [];
    for (const op of stage.ops || []) {
      if (op.cells && op.cells.length > step) {
        for (let i = 0; i < op.cells.length; i += step) chunks.push({ ...op, cells: op.cells.slice(i, i + step) });
      } else {
        chunks.push(op);
      }
    }
    return chunks;
  }

  function runStage(stage) {
    const t = job.turn;
    t.status = 'building';
    if (!t.stepBase) t.stepBase = [];
    if (!t.stepBase[job.idx]) t.stepBase[job.idx] = World.snapshot(world, `第 ${job.idx + 1} 步前`, 'agent');
    job.agg = { tiles: 0, objects: 0, cleared: 0, refused: [] };
    /* 有分身就并行跑：每个分身一条队列，一格一格同时落（ASST-30） */
    const helpers = (stage.children || []).filter((c) => c.ops && c.ops.length);
    if (helpers.length) {
      job.children = helpers.map((c) => {
        const queue = chunksOf({ ops: c.ops }, 1);
        return { label: c.label, queue, total: queue.length, done: 0 };
      });
      job.queue = [];
      if (!t.childProgress) t.childProgress = {};
      t.childProgress[job.idx] = job.children.map((c) => ({ label: c.label, done: 0, total: c.total }));
      /* 每个 helper 一个 id：之后可以单独点名问它干到哪了（ASST-30） */
      if (!t.helperRoster) t.helperRoster = {};
      if (!t.leadRoster) t.leadRoster = {};
      t.leadRoster[job.idx] = { id: `lead-${job.idx + 1}`, label: `${stage.label} 的地块 lead`, count: helpers.length };
      t.helperRoster[job.idx] = job.children.map((c, i) => ({
        id: `h${job.idx + 1}-${i + 1}`,
        label: c.label,
        done: 0,
        total: c.total,
      }));
      if (stage.lead) trace(t, '派单', `地块 lead 把这一片分成 ${helpers.length} 块，各派一个 helper`);
    } else {
      job.children = null;
      job.queue = chunksOf(stage);
    }
    render();
    tick();
  }

  function applyChunk(op, agg) {
    /* 区域在施工途中被画出来或改小：越界的一笔不落（ASST-11） */
    if (op && op.cells && outsideRegion(op.cells, op.kind)) {
      const x = { rule: 'region', msg: '超出助手区域，这一笔没落' };
      job.agg.refusedTotal = (job.agg.refusedTotal || 0) + op.cells.length;
      if (agg.refused.length < 3) agg.refused.push(x);
      return { tiles: 0, objects: 0, cleared: 0, refused: [x] };
    }
    const r = World.applyOps(world, [op]);
    agg.tiles += r.tiles;
    agg.objects += r.objects;
    agg.cleared += r.cleared;
    agg.refusedTotal = (job.agg.refusedTotal || 0) + (r.refused ? r.refused.length : 0);
    r.refused.forEach((x) => { if (agg.refused.length < 3) agg.refused.push(x); });
    const kind = op.t === 'water' ? 'water' : op.t === 'objects' ? 'green' : 'dust';
    if (op.cells) renderer.burst(op.cells, kind);
    return r;
  }

  function tick() {
    const t = job.turn;
    if (job.stop) return;
    if (job.pause) { t.status = 'paused'; render(); return; }

    if (job.children) {
      let worked = 0;
      for (const ch of job.children) {
        const op = ch.queue.shift();
        if (!op) continue;
        applyChunk(op, job.agg);
        ch.done++;
        worked++;
      }
      if (t.childProgress && t.childProgress[job.idx]) {
        t.childProgress[job.idx] = job.children.map((c) => ({ label: c.label, done: c.done, total: c.total }));
      }
      if (t.helperRoster && t.helperRoster[job.idx]) {
        t.helperRoster[job.idx] = job.children.map((c, i) => ({
          id: `h${job.idx + 1}-${i + 1}`,
          label: c.label,
          done: c.done,
          total: c.total,
        }));
      }
      renderer.invalidate();
      if (!worked) return endStage();
      updateProgressDom();
      job.timer = setTimeout(tick, 90);
      return;
    }

    const op = job.queue.shift();
    if (!op) return endStage();
    applyChunk(op, job.agg);
    renderer.invalidate();
    updateProgressDom();
    job.timer = setTimeout(tick, 68);
  }

  function endStage() {
    const t = job.turn;
    const st = t.plan.stages[job.idx];
    if (!st) {
      finishJob();
      return;
    }
    const a = job.agg;
    const bits = [];
    if (a.tiles) bits.push(`${a.tiles} 格`);
    if (a.objects) bits.push(`${a.objects} 个物品`);
    if (a.cleared) bits.push(`清走 ${a.cleared} 件`);
    /* 整步都被规则挡住（ASST-10）：这一步整笔退回到开工前，岛不带半截改动 */
    let rolledBack = false;
    const landed = (a.tiles || 0) + (a.objects || 0);
    if (a.refusedTotal && landed === 0 && t.stepBase && t.stepBase[job.idx]) {
      World.restore(world, t.stepBase[job.idx]);
      rolledBack = true;
      renderer.invalidate();
      trace(t, '整步退回', `第 ${job.idx + 1} 步「${st.label}」一处都没落成，整笔退回到开工前`);
    }
    const short = rolledBack ? '整步退回（0 格可用）' : bits.length ? bits.join(' · ') : '完成';
    /* 有 helper 的这一步：回执里说清每个 helper 是干完、被拦、还是没动手（ASST-30） */
    let helperLine = '';
    if (job.children && job.children.length) {
      const done = job.children.filter((c) => c.done >= c.total).length;
      helperLine = `；派了 ${job.children.length} 个 helper，${done} 个干完${a.refused.length ? `，${a.refused.length} 处被规则拦下` : ''}`;
    }
    t.results.push({
      label: st.label,
      short,
      detail: (rolledBack ? '整步退回：' : '') + (bits.length ? bits.join('，') : '没有可落的格') +
        (a.refusedTotal ? `；${a.refusedTotal} 处被规则挡下（${a.refused[0] ? a.refused[0].rule : '规则'}）` : '') +
        (rolledBack ? '，岛保持开工前的样子' : '，能落的都落了、只把不合规的留出去') +
        helperLine,
      refused: a.refused,
      rolledBack,
    });
    job.idx++;
    t.stageIdx = job.idx;
    render();
    persistJob();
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
      summary: tiles + objects === 0 ? '照这份计划走完，岛上没有新增改动（该在的都已经在了）。' : t.plan.summary,
    };
    t.thumb = renderer.snapshotThumb(420, 220);
    if (job.timer) clearTimeout(job.timer);
    job = null;
    session.state = 'done';
    stopClock();
    clearPersistedJob();
    Ops.record(t, { note: '完工' });
    notePrefs(t);
    render();
  }

  function pauseJob() {
    if (!job) return;
    job.pause = true;
    if (job.timer) clearTimeout(job.timer);
    job.turn.status = 'paused';
    persistJob();
    render();
  }

  function resumeJob() {
    const t = session.active;
    if (!t) return;
    let resumeQueue = null;
    if (!job) {
      const d = t.restoredData || {};
      job = {
        turn: t,
        idx: t.results.length,
        stop: false,
        pause: false,
        timer: null,
        queue: Array.isArray(d.queue) ? d.queue : [],
        agg: d.agg || null,
        baseline: t.baseline,
        firstApproved: true,
      };
      resumeQueue = job.queue.length;
      t.restored = false;
      t.restoredData = null;
    }
    job.pause = false;
    t.status = 'building';
    session.state = 'building';
    startClock();
    persistJob();
    render();
    if (resumeQueue) tick();
    else if (!job.agg) nextStage();
    else tick();
  }

  function stopJob(why) {
    const t = session.active;
    if (!t) return;
    if (job) {
      clearTimeout(job.timer);
      job.stop = true;
    }
    /* 停下就不再让它往外发请求：把这一单在飞的请求掐掉（ASST-12） */
    abortTurn(t);
    t.status = 'stopped';
    t.stoppedBy = why || '';
    t.endedAt = Date.now();
    const base = t.baseline;
    let tiles = 0;
    for (let i = 0; i < world.height.length; i++) {
      if (world.height[i] !== base.height[i] || world.type[i] !== base.type[i]) tiles++;
    }
    t.changeCount = tiles;
    job = null;
    stopClock();
    clearPersistedJob();
    Ops.record(t, { note: '停下' });
    render();
    toast(why === 'map' ? '换了图，这一单先停下' : '停了，建好的部分都留着');
  }

  function undoJob() {
    const t = session.active;
    if (!t || !t.baseline) return;
    if (job) {
      toast('任务还在跑，先停下才能撤回');
      return;
    }
    World.restore(world, t.baseline);
    t.undone = true;
    t.undoneList = (t.results || []).slice().reverse().concat(t.undoneList || []);
    t.results = [];
    t.stepBase = [];
    t.changeCount = 0;
    t.receipt = { ...(t.receipt || {}), summary: '已撤回，岛回到开工前。' };
    renderer.invalidate();
    drawZones(t.plan.zones || []);
    session.state = 'idle';
    clearPersistedJob();
    Ops.record(t, { note: '中途停止' });
    render({ top: true });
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
    $('setVision').value = s.visionModel || '';
    $('setBase').value = s.base;
    $('setReal').checked = s.real;
    if ($('setCleanMap')) $('setCleanMap').checked = !!s.cleanMap;
    syncProviderFields();
    updateForgetButton();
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
    /* 光一个 sk- 前缀认不出是哪一家（OpenAI、中转站、自建都可能）：交给用户选，不猜（ASST-02） */
    return null;
  }

  function saveSettings() {
    const p = $('setProvider').value;
    const key = $('setKey').value.trim();
    let prov = p;
    if (prov === 'auto') {
      const detected = detectProvider(key);
      if (!detected) {
        $('keyHint').textContent = '这把密钥认不出是哪一家的（sk- 开头的可能是 OpenAI，也可能是中转站）。请在上面手动选一家；都不是就选「自定义接口」并填地址，密钥只会发到你选的地方。';
        return;
      }
      prov = detected;
    }
    const s = session.settings;
    const before = { provider: s.provider, model: s.model, base: s.base };
    const wasSupervision = s.supervision;
    let base = $('setBase').value.trim();
    if (prov === 'custom' && base) {
      const n = normBase(base);
      if (n.invalid) {
        $('baseHint').textContent = '这个地址读不出来，检查一下是不是少了 https:// 。';
        return;
      }
      if (n.upgraded) {
        $('baseHint').textContent = `浏览器不允许网页直连 http 地址，已换成 ${n.base}；对方若只有 http，就在本机开一个转发再用本机地址填。`;
      }
      base = n.base;
      $('setBase').value = base;
    }
    s.provider = prov;
    s.key = key;
    s.model = $('setModel').value.trim() || (PROVIDERS[prov] || {}).model || '';
    s.visionModel = $('setVision').value.trim();
    s.base = base;
    s.real = $('setReal').checked;
    s.cleanMap = !!($('setCleanMap') && $('setCleanMap').checked);
    document.querySelectorAll('#supervisionSeg button').forEach((b) => {
      if (b.classList.contains('is-on')) s.supervision = b.dataset.mode;
    });
    try {
      localStorage.setItem('petit-clone-settings', JSON.stringify({ provider: s.provider, model: s.model, visionModel: s.visionModel || '', base: s.base, real: s.real, cleanMap: s.cleanMap, supervision: s.supervision }));
    } catch (e) {}
    saveVault();
    $('settingsModal').classList.remove('is-open');
    session.connected = prov === 'local' ? true : (!s.real || !!s.key);
    session.state = session.active ? session.state : 'idle';
    if (s.provider === 'local') toast('已启用本地规划器');
    else toast(`已连接 · ${providerOf().name}${s.model ? ' · ' + s.model : ''}`);

    const running = job && session.active && ['building', 'paused', 'await-step'].indexOf(session.active.status) >= 0;
    const modelChanged = before.model !== s.model || before.base !== s.base || before.provider !== s.provider;
    if (running && modelChanged) toast('这一单还用开工时的模型；换的模型从下一单起生效');
    else if (wasSupervision !== s.supervision) toast(s.supervision === 'auto' ? '放手模式：从下一次改动起不再问' : s.supervision === 'strict' ? '严格模式：从下一次改动起每次都要问' : '检查点模式：只在计划步骤和大范围改动前问');
    render();
  }

  function forgetKey() {
    const t = session.active;
    const running = job && t && ['building', 'paused', 'await-step'].indexOf(t.status) >= 0;
    if (running && !isLocalFor(t)) {
      stopJob();
      toast('先把这个任务停了，再移除密钥');
    }
    session.settings.key = '';
    session.settings.real = false;
    session.settings.provider = 'local';
    session.connected = true;
    saveVault();
    try {
      const s = session.settings;
      localStorage.setItem('petit-clone-settings', JSON.stringify({ provider: 'local', model: s.model, base: s.base, real: false, supervision: s.supervision }));
    } catch (e) { /* 忽略 */ }
    $('setKey').value = '';
    $('setReal').checked = false;
    $('setProvider').value = 'local';
    syncProviderFields();
    updateForgetButton();
    if (!running) toast('密钥已经抹掉，改用本地规划器');
    render();
  }

  function updateForgetButton() {
    const b = $('forgetKey');
    if (!b) return;
    b.style.display = session.settings.key ? '' : 'none';
  }

  async function probeBase() {
    const hint = $('baseHint');
    const key = $('setKey').value.trim();
    const raw = $('setBase').value.trim();
    if (!raw) return;
    const n = normBase(raw);
    let base = n.base;
    $('setBase').value = base;
    hint.textContent = '正在问这个地址有没有模型列表…';
    const get = async (b) => {
      try {
        /* 试地址只问一次：没回应就不重试（ASST-06） */
        const r = await fetch(b + '/models', { headers: key ? { Authorization: 'Bearer ' + key } : {} });
        if (!r.ok) return { status: r.status };
        const j = await r.json().catch(() => null);
        const list = j && (j.data || j.models);
        return { status: r.status, models: Array.isArray(list) ? list.length : 0 };
      } catch (e) { return { net: true }; }
    };
    let r = await get(base);
    if (r.net) {
      const f = await netFault(base);
      hint.textContent = f.text;
      return;
    }
    const hasVer = /\/v\d+[a-z0-9]*$/i.test(base);
    if ((r.models === 0 || r.status === 404 || r.status === 405) && !hasVer) {
      const r2 = await get(base + '/v1');
      if (r2.models) {
        $('setBase').value = base + '/v1';
        hint.textContent = `这个地址少了版本段，已经补成 ${base}/v1（只补这一次，不会换成别的域名）。`;
        return;
      }
      hint.textContent = '这个地址回的不是模型列表，可能指到了网页；试试以 /v1 结尾的接口地址。';
      return;
    }
    if (r.models) {
      hint.textContent = `这个地址认得通，列出了 ${r.models} 个模型。`;
      return;
    }
    hint.textContent = '对方回了 ' + (r.status || '空') + '，没有模型列表；可能这个网关不提供 /models。';
  }

  function connectLocal() {
    session.settings.provider = 'local';
    session.settings.real = false;
    session.connected = true;
    session.state = 'idle';
    try {
      const s = session.settings;
      localStorage.setItem('petit-clone-settings', JSON.stringify({ provider: s.provider, model: s.model, visionModel: s.visionModel || '', base: s.base, real: s.real, cleanMap: !!s.cleanMap, supervision: s.supervision }));
    } catch (e) { /* 忽略 */ }
    render();
    toast('本地规划器已就位');
  }

  /* ---------- 真实模型（可选） ---------- */

  function scrub(text) {
    const key = session.settings.key || '';
    let s = String(text || '');
    if (key) s = s.split(key).join('sk-***');
    return s.replace(/sk-[A-Za-z0-9_\-]{6,}/g, 'sk-***');
  }

  function faultOf(status, detail) {
    const raw = String(detail || '');
    /* 账号在服务商那边还没办完（没验证邮箱、没关联账号）——密钥本身没错，别让人重填（ASST-29） */
    if (/verify|verify your|not.?linked|link your|activat|not activated|not ready|account.*(setup|complet)|未验证|未关联|未激活|账号未|账户未/i.test(raw)) {
      return { kind: 'account', text: '这个账号在对方那边还没就绪（邮箱没验证，或还没关联账号）。密钥先留着，办完再点「重试」。' };
    }
    if (status === 401 || status === 403) return { kind: 'key', text: '对方不认这把密钥。检查有没有复制少字符，或换一把。' };
    if (status === 404 || status === 405) return { kind: 'base', text: '这个地址没有可用的对话接口。OpenAI 兼容的网关通常以 /v1 结尾。' };
    if (status === 429) return { kind: 'rate', text: '请求太密，被对方限流了。等半分钟再试。' };
    if (status >= 500) return { kind: 'server', text: '对方服务出了故障，不是你的配置问题。' };
    if (status === 400) return { kind: 'bad', text: '请求被拒了，多半是模型名对不上这个网关。' };
    return { kind: 'http', text: `对方回了 HTTP ${status}，这次没发出去。` };
  }

  function normBase(raw) {
    const v = String(raw || '').trim();
    if (!v) return { base: '' };
    try {
      const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : 'https://' + v);
      u.username = '';
      u.password = '';
      const loop = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].indexOf(u.hostname) >= 0;
      let upgraded = false;
      if (u.protocol === 'http:' && !loop) {
        u.protocol = 'https:';
        upgraded = true;
      }
      return { base: u.toString().replace(/\/+$/, ''), upgraded, loop };
    } catch (e) {
      return { base: v, invalid: true };
    }
  }

  function netError() {
    return { kind: 'network', text: '连不上这个地址：可能断网，或对方不允许网页直接调用（要在服务端允许跨域）。' };
  }

  /* 一单的取消闸：停下或换图时把还在飞的请求掐掉（ASST-12） */
  function ctrlOf(t) {
    if (!t) return null;
    if (!t._ctrl) t._ctrl = new AbortController();
    return t._ctrl;
  }
  function abortTurn(t) {
    if (!t || !t._ctrl) return;
    try { t._ctrl.abort(); } catch (e) { /* 忽略 */ }
    t._ctrl = null;
  }
  const isAbort = (e) => !!(e && (e.name === 'AbortError' || /abort/i.test(String(e.message || ''))));

  /* 分不清「对方不允许网页直连」还是「根本没回应」时，补一发不带密钥、页面读不到回执的请求判一下（ASST-06） */
  async function netFault(base) {
    const msg = {
      kind: 'network',
      cors: '这个地址有回应，但没允许网页直接调用（缺跨域许可）。要么在服务端放行，要么改走本机模型。',
      dead: '这个地址完全没回应：断网、地址写错，或者服务没起来。',
    };
    if (!base) return { kind: 'network', text: netError().text };
    try {
      await fetch(base.replace(/\/+$/, '') + '/models', { mode: 'no-cors', cache: 'no-store' });
      return { kind: 'network', text: msg.cors };
    } catch (e) {
      return { kind: 'network', text: msg.dead };
    }
  }

  /* 连接半路断掉算网络故障：重发一次，任务不因此结束（ASST-38） */
  async function fetchPlan(url, opt) {
    try {
      return await fetch(url, opt);
    } catch (e) {
      if (isAbort(e)) return null;
      await new Promise((r) => setTimeout(r, 900));
      try {
        return await fetch(url, opt);
      } catch (e2) {
        return null;
      }
    }
  }

  /* 读到一半断掉（Body 流被掐）也是一次网络故障，不是「地址指错了」；只有读到完整却不是 JSON 才当形状错误 */
  async function readJson(url, opt) {
    for (let k = 0; k < 2; k++) {
      const r = await fetchPlan(url, opt);
      if (!r) return { net: true };
      if (!r.ok) return { res: r };
      try {
        return { res: r, data: await r.json() };
      } catch (e) {
        if (isAbort(e)) return { net: true };
        if (e instanceof SyntaxError) return { res: r, shape: true };
        if (k === 0) { await new Promise((x) => setTimeout(x, 700)); continue; }
        return { net: true };
      }
    }
    return { net: true };
  }

  async function askModel(order, t, opts) {
    const l = lockOf(t);
    const s = l || session.settings;
    const o = opts || {};
    const ref = (t && t.ref) || null;
    const p = PROVIDERS[s.provider] || PROVIDERS.local;
    const base = normBase(s.base || p.base || '').base;
    if (!base || !s.key) return { err: { kind: 'key', text: '还没有可用的密钥，先去设置里连一个模型。' } };
    const grass = [];
    for (let y = 0; y < World.H && grass.length < 12; y += 3) {
      for (let x = 0; x < World.W && grass.length < 12; x += 3) {
        const i = y * World.W + x;
        if (world.type[i] === 0 && world.height[i] === 0) grass.push([x, y]);
      }
    }
    /* 地图上已有的标注要跟着订单一起送到模型，当需求读（ASST-22） */
    const liveZones = (renderer && renderer.getZones ? renderer.getZones() : []) || [];
    /* 助手自己看地图时用「干净图」：只画地面、不带标注也不带物件（ASST-39） */
    let cleanUrl = '';
    if (s.cleanMap && !o.plan && renderer && renderer.snapshotClean) {
      try { cleanUrl = renderer.snapshotClean({ size: 448 }); } catch (e) { cleanUrl = ''; }
    }
    const brief = {
      size: [World.W, World.H],
      stats: World.stats(world),
      shore: World.shoreCells(world).length,
      hills: World.hillPeak(world),
      objects: world.objects.filter((o) => !o.dead).slice(0, 24).map((o) => [o.type, o.x, o.y]),
      grass: grass,
      zones: liveZones.slice(0, 12).map((z) => {
        let at = null;
        let size = null;
        if (z.x !== undefined && z.w !== undefined) { at = [z.x, z.y]; size = [z.w, z.h]; }
        else if (z.cells && z.cells.length) {
          const xs = z.cells.map((c) => c[0]);
          const ys = z.cells.map((c) => c[1]);
          at = [Math.min(...xs), Math.min(...ys)];
          size = [Math.max(...xs) - at[0] + 1, Math.max(...ys) - at[1] + 1];
        }
        return { tag: z.label || '', at, size };
      }).filter((z) => z.at || z.tag),
    };
    const sys = `你是谷地工坊的地图助手。根据地图摘要和指令，只输出一个 JSON 对象，不要解释、不要代码块。
格式：
{"title":"短标题","summary":"一句话","stages":[{"label":"阶段名","detail":"做什么","checkpoint":false,"ops":[{"t":"objects","kind":"house","cells":[[10,10]]}]}]}
规则：
1. t 只能是 raise / lower / water / road / field / clear / objects 之一。
2. 只有 t 是 objects 时才写 kind（pine / house / lamp / flower）；花草灯房都必须用 objects。
3. cells 是 [[x,y],...]，必须是整数，0 <= x <= ${World.W - 1}、0 <= y <= ${World.H - 1}。
4. 放房子、松树、灯、花（objects）时不用写坐标，写 "n": 数量（1~6）即可，落点由系统在地图上找。
5. 写坐标时 cells 不允许超过 6 个；一次订单 2 ~ 4 个阶段。
6. 不要输出 markdown、注释或多余文字；宁可少写，也不要写成一大片。${brief.zones.length ? `\n6b. 地图上已经有 ${brief.zones.length} 个标注（zones）：它们是已经定下的需求，尽量避开、别拆掉；除非用户明确要改它们。` : ''}${ref ? '\n7. 用户附了一张参考图：先看它的构图、疏密和主次，把图里的东西映射到 pine / house / lamp / flower 与 water / road / field，只报数量和大致方位，不要照抄图像的像素细节。' : ''}${cleanUrl ? '\n7b. 另附一张干净地形俯视图：只有地面、水和台地的分层，没有任何标注和物件；判断水陆、平地与台地以它为准。' : ''}${o.plan ? '\n8. 这是在改一份已有计划：保留没被要求改的部分，只动用户点名的地方，仍输出完整计划。' : ''}`;
    const userText = o.plan
      ? '现有计划：' + JSON.stringify({
        title: o.plan.title,
        stages: (o.plan.stages || []).map((st) => ({
          label: st.label, detail: st.detail, kind: st.kind, ops: st.ops || [],
        })),
      }) + '\n改法：' + order
      : '地图摘要：' + JSON.stringify(brief) + '\n指令：' + order + (ref ? '\n（附带参考图，照它估布局）' : '');

    /* 找对地址：本机 Ollama / LM Studio 常常只认 /v1，补一次就记住 */
    let usedBase = base;
    const sig = t ? (ctrlOf(t) || {}).signal : undefined;
    const post = (b, content, temp, maxTok, modelName) => fetchPlan(b + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.key },
      signal: sig,
      body: JSON.stringify({
        model: modelName || s.model,
        messages: [{ role: 'system', content: sys }, { role: 'user', content }],
        temperature: temp === undefined ? 0.2 : temp,
        max_tokens: maxTok || 2200,
      }),
    });
    const call = async (content, temp, maxTok, modelName) => {
      let r = await post(usedBase, content, temp, maxTok, modelName);
      if (r && (r.status === 404 || r.status === 405) && !/\/v\d+[a-z0-9]*$/i.test(usedBase)) {
        const again = await post(usedBase + '/v1', content, temp, maxTok, modelName);
        if (again && again.status !== 404 && again.status !== 405) {
          r = again;
          usedBase = usedBase + '/v1';
          if (again.ok) {
            session.settings.base = usedBase;
            if (t && t.lock) t.lock = { ...t.lock, base: session.settings.base };
            saveVault();
          }
        }
      }
      return r;
    };

    /* 有参考图时先让模型用一两句话读图，再拿这段描述去排计划：比硬看图直接出坐标稳 */
    let scene = '';
    if (ref && !o.plan) {
      const dres = await call([{
        type: 'text',
        text: '用两句话说出这张图的布局：水在哪一边、路怎么走、房子和树大概在哪、各有多少。只描述，不要 JSON。',
      }, { type: 'image_url', image_url: { url: ref.dataUrl } }], 0.3, 220, s.visionModel || s.model);
      if (dres && dres.ok) {
        try {
          const dj = await dres.json();
          scene = String((dj.choices && dj.choices[0] && dj.choices[0].message.content) || '').trim().slice(0, 400);
        } catch (e) { scene = ''; }
      } else if (dres && dres.status >= 400 && dres.status < 500 && t) {
        t.refDropped = true;
      }
    }

    /* 干净地形图先用看图模型读一遍：主模型是纯文本时也能吃到地形（ASST-39） */
    let land = '';
    if (cleanUrl && s.visionModel && s.visionModel !== s.model) {
      const lres = await call([{
        type: 'text',
        text: '用两句话说出这张俯视地形图：水在哪一侧、平地与台地在哪、岛形大概什么样。只描述，不要 JSON。',
      }, { type: 'image_url', image_url: { url: cleanUrl } }], 0.3, 200, s.visionModel);
      if (lres && lres.ok) {
        try {
          const lj = await lres.json();
          land = String((lj.choices && lj.choices[0] && lj.choices[0].message.content) || '').trim().slice(0, 300);
        } catch (e) { land = ''; }
      }
      /* 已经读成文字了，主请求就不必再带图 */
      if (land) {
        cleanUrl = '';
        if (t) t.mapRead = true;
      }
    }

    const planText = (scene
      ? userText + '\n参考图里是：' + scene + '\n按这段描述排 3~4 个阶段，把数量和大致方位落到 kind 上。'
      : userText + (ref ? '\n先看清图里有几片水、几条路、房子和树大概在哪一角，再按 3~4 个阶段排出来。' : ''))
      + (land ? '\n这张地形图读出来是：' + land : '');
    let res = ref && !scene
      ? await call([{ type: 'text', text: planText }, { type: 'image_url', image_url: { url: ref.dataUrl } }])
      : cleanUrl
        ? await call([{
          type: 'text',
          text: planText + '\n（另附一张干净地形俯视图：只看地面与水陆分层，不含任何标注和物件）',
        }, { type: 'image_url', image_url: { url: cleanUrl } }])
        : await call(planText);
    /* 接的是纯文本模型时，带图的请求会被拒：去掉图再发一次，并让计划卡说明这件事 */
    if (res && !res.ok && (ref || cleanUrl) && res.status >= 400 && res.status < 500) {
      const again = await call(planText + '\n（模型看不了图，按你的文字描述来）');
      if (again && again.ok) {
        res = again;
        if (t && ref) t.refDropped = true;
        if (t && cleanUrl) t.mapDropped = true;
      }
    }
    if (!res) {
      if (t && t.status === 'stopped') return { err: { kind: 'network', cancelled: true, text: '' } };
      return { err: await netFault(base) };
    }
    if (!res.ok) {
      let detail = '';
      try { detail = scrub((await res.text()).slice(0, 160)); } catch (e) { /* 忽略 */ }
      const f = faultOf(res.status, detail);
      return { err: { ...f, detail } };
    }
    let data;
    try {
      data = await res.json();
    } catch (e) {
      /* 半路断掉（流被掐）当网络故障再发一次；只有读到完整却不是 JSON，才算地址错了（ASST-38） */
      if (!(e instanceof SyntaxError) && !isAbort(e)) {
        const again = await call(planText);
        if (again && again.ok) {
          try {
            data = await again.json();
          } catch (e2) { data = null; }
        }
      }
      if (!data) return { err: { kind: 'shape', text: '对方回的不是对话结果，可能地址指到了网页而不是接口。' } };
    }
    const text = data.choices && data.choices[0] && data.choices[0].message.content;
    try { window.__lastModelText = String(text || ''); } catch (e) { /* 调试用 */ }
    const m = String(text || '').match(/\{[\s\S]*\}/);
    if (!m) return { plan: null };
    let plan;
    try { plan = JSON.parse(m[0]); } catch (e) { return { plan: null }; }
    if (!plan.stages || !plan.stages.length) return { plan: null };
    plan = tidyPlan(plan);
    if (!plan) return { plan: null };
    plan.zones = plan.zones || [];
    return { plan };
  }

  /* 模型给的坐标和操作经常不守规矩：这里只留能落地的部分，剩下的丢掉（宁可少做，不要乱做） */
  function tidyPlan(plan) {
    const TYPES = ['raise', 'lower', 'water', 'road', 'field', 'clear', 'objects'];
    const KINDS = ['pine', 'house', 'lamp', 'flower'];
    const stages = [];
    for (const s of plan.stages || []) {
      const ops = [];
      for (const op of s.ops || []) {
        if (!op) continue;
        let t = String(op.t || '').toLowerCase();
        let kind = op.kind ? String(op.kind).toLowerCase() : '';
        if (KINDS.indexOf(t) >= 0) { kind = t; t = 'objects'; }
        if (TYPES.indexOf(t) < 0) continue;
        if (t === 'objects' && KINDS.indexOf(kind) < 0) kind = 'pine';
        let cells = (op.cells || []).map((c) => {
          if (!Array.isArray(c) || c.length < 2) return null;
          const x = Math.round(Number(c[0]));
          const y = Math.round(Number(c[1]));
          if (!isFinite(x) || !isFinite(y)) return null;
          if (x < 0 || y < 0 || x >= World.W || y >= World.H) return null;
          return [x, y];
        }).filter(Boolean).slice(0, 8);
        const n = Math.min(Math.max(Number(op.n) || cells.length || 2, 1), 6);
        /* 模型给的点靠谱就照用；不靠谱（水面、石头、已有东西）就由地图另找落点 */
        cells = cells.filter((c) => usableCell(t, kind, c)).slice(0, 6);
        if (!cells.length) cells = placeCells(t, kind, n);
        if (!cells.length) continue;
        ops.push(t === 'objects' ? { t, kind, cells } : { t, cells });
      }
      if (!ops.length) continue;
      stages.push({ label: String(s.label || '按计划施工').slice(0, 24), detail: String(s.detail || ''), checkpoint: !!s.checkpoint, ops });
    }
    if (!stages.length) return null;
    return { title: String(plan.title || '一单计划').slice(0, 24), summary: String(plan.summary || ''), stages, zones: plan.zones || [] };
  }

  function usableCell(t, kind, c, map) {
    const [x, y] = c;
    const w = map || world;
    const i = y * World.W + x;
    const bad = (j) => w.height[j] < 0 || w.type[j] === 1 || w.type[j] === 2;
    if (t === 'road') return w.height[i] >= 0;
    if (bad(i)) return false;
    if (t === 'objects') {
      if (World.objectAt(w, x, y)) return false;
      if (kind === 'house') {
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]]) {
          if (x + dx >= World.W || y + dy >= World.H) return false;
          const j = (y + dy) * World.W + (x + dx);
          if (bad(j) || World.objectAt(w, x + dx, y + dy)) return false;
        }
      }
      return w.height[i] === 0;
    }
    return true;
  }

  /* 模型只说「放 3 间房」时，落点由地图自己找：先挑 2×2 平地，再退到单格空地 */
  function placeCells(t, kind, n, avoid, map) {
    const w = map || world;
    const busy = avoid || new Set();
    const side = preferredSide();
    const score = (x) => (side === 'east' ? x : side === 'west' ? -x : -Math.abs(x - World.W / 2));
    const pick = (list, key) => {
      const sorted = list.slice().sort((a, b) => score(b.x) - score(a.x));
      const out = [];
      for (let k = 0; k < sorted.length && out.length < n; k++) {
        const c = sorted[(k + session.variant * 3) % Math.max(sorted.length, 1)];
        if (!c) continue;
        const p = key(c);
        const fp = takenFootprint(w, kind, p[0], p[1]);
        if (fp.some(([x, y]) => busy.has(y * World.W + x))) continue;
        if (!usableCell(t, kind, p, w)) continue;
        out.push(p);
      }
      return out;
    };
    if (t === 'objects') {
      if (kind === 'house') {
        const areas = World.flatAreas(w, 2, 2).filter((a) => a.z === 0);
        return pick(areas, (a) => [a.x, a.y]);
      }
      return pick(World.flatAreas(w, 1, 1).filter((a) => a.z === 0), (a) => [a.x, a.y]);
    }
    if (t === 'road') return pick(World.shoreCells(w), (c) => [c[0], c[1]]);
    if (t === 'water') {
      const p = World.findPond(w);
      const out = [];
      for (let d = 0; d < n; d++) out.push([Math.min(World.W - 2, p.x + d + 1), p.y]);
      return out;
    }
    if (t === 'raise' || t === 'lower') {
      const areas = World.flatAreas(w, 1, 1);
      return pick(areas, (a) => [a.x, a.y]);
    }
    return pick(World.flatAreas(w, 1, 1).filter((a) => a.z === 0), (a) => [a.x, a.y]);
  }

  /* ---------- 试算 / 重排 / 自检 / 偏好记忆 ---------- */

  function cloneWorld(w) {
    return {
      w: w.w,
      h: w.h,
      height: new Int8Array(w.height),
      type: new Uint8Array(w.type),
      pier: new Uint8Array(w.pier),
      objects: w.objects.map((o) => ({ ...o })),
      version: w.version,
      userEdits: w.userEdits,
    };
  }

  /* 在副本上把整份计划跑一遍：不动地图，只算「会改几处、哪几处放不下」 */
  function dryRun(plan) {
    const sim = cloneWorld(world);
    let tiles = 0;
    let objects = 0;
    let cleared = 0;
    const refused = [];
    (plan.stages || []).forEach((s, si) => {
      const r = World.applyOps(sim, s.ops || []);
      tiles += r.tiles;
      objects += r.objects;
      cleared += r.cleared;
      (r.refused || []).forEach((x) => refused.push({ stage: s.label, i: si, rule: x.rule, msg: x.msg }));
    });
    return { tiles, objects, cleared, changes: tiles + objects + cleared, refused };
  }

  function takenFootprint(w, kind, x, y) {
    if (kind === 'house') return [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]];
    return [[x, y]];
  }

  /* 放不下就换点：房子按 2×2 占位算，别的按单格算，避开已经排进去的位置 */
  function repairPlan(plan) {
    const w = cloneWorld(world);
    const taken = new Set();
    let moved = 0;
    for (const s of plan.stages || []) {
      for (const op of s.ops || []) {
        if (op.t !== 'objects' && op.t !== 'road' && op.t !== 'field') continue;
        const want = (op.cells || []).length || 2;
        const kind = op.kind || 'pine';
        const keep = [];
        for (const c of op.cells || []) {
          const fp = takenFootprint(w, kind, c[0], c[1]);
          if (fp.every(([x, y]) => !taken.has(y * World.W + x))) {
            keep.push(c);
            fp.forEach(([x, y]) => taken.add(y * World.W + x));
          }
        }
        if (keep.length < want) {
          const extra = placeCells(op.t, kind, want - keep.length, taken, w);
          extra.forEach((c) => {
            takenFootprint(w, kind, c[0], c[1]).forEach(([x, y]) => taken.add(y * World.W + x));
          });
          moved += extra.length;
          keep.push(...extra);
        }
        if (keep.length) op.cells = keep.slice(0, 8);
      }
    }
    return { plan, moved };
  }

  /* 让模型只看「计划 + 地图 + 试算结果」再修一遍，最多一次；改得更好才采用 */
  async function criticPass(turn, plan, dry, thin) {
    if (!session.settings.real || isLocalFor(turn)) return null;
    const s = (turn.lock || session.settings);
    const base = (s.base || '').replace(/\/+$/, '');
    if (!base || !s.key) return null;
    const brief = { size: [World.W, World.H], shore: World.shoreCells(world).length, stats: World.stats(world) };
    const sys = '你是地图助手，现在只做复核。下面有一份计划和试算结果，把会失败的操作改掉，输出修正后的同一格式 JSON；不要解释。格式与原来一致：{"title":"","summary":"","stages":[{"label":"","detail":"","checkpoint":false,"ops":[{"t":"objects","kind":"house","n":2}]}]}。坐标不要写，用 n 表示数量（1~6）。';
    const user = '地图：' + JSON.stringify(brief) + '\n试算：改 ' + dry.changes + ' 处，被拦下 ' + dry.refused.length + ' 处（' + dry.refused.slice(0, 3).map((r) => r.msg).join('；') + '）'
      + (thin ? '\n这份计划太薄了：请补成 2~4 个阶段、总共 6~20 处改动，阶段名用「铺木栈道 / 盖起房屋 / 栽松树 / 点灯」这样的短句。' : '\n只改掉会失败的地方，其他阶段名和顺序保持不变。')
      + '\n计划：' + JSON.stringify(plan.stages.map((st) => ({ label: st.label, ops: st.ops.map((o) => ({ t: o.t, kind: o.kind, n: (o.cells || []).length })) })));
    try {
      const send = (b) => fetchPlan(b + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.key },
        body: JSON.stringify({ model: s.model, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], temperature: 0.1, max_tokens: 1600 }),
      });
      let res = await send(base);
      if (res && (res.status === 404 || res.status === 405) && !/\/v\d+[a-z0-9]*$/i.test(base)) {
        const again = await send(base + '/v1');
        if (again && again.ok) res = again;
      }
      if (!res || !res.ok) return null;
      const data = await res.json().catch(() => null);
      const text = data && data.choices && data.choices[0] && data.choices[0].message.content;
      const m = String(text || '').match(/\{[\s\S]*\}/);
      if (!m) return null;
      const fixed = tidyPlan(JSON.parse(m[0]));
      return fixed;
    } catch (e) {
      return null;
    }
  }

  /* 偏好：记住房子、树、灯常落在岛哪一侧，下次优先往那边放 */
  const PREF_KEY = 'petit-clone-prefs';
  function loadPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
      if (raw && raw.side) return raw;
    } catch (e) { /* 忽略 */ }
    return { side: { east: 0, west: 0, center: 0 }, kinds: {}, updatedAt: 0 };
  }
  function notePrefs(turn) {
    if (!turn || !turn.plan) return;
    const p = loadPrefs();
    let n = 0;
    for (const s of turn.plan.stages) {
      for (const op of s.ops || []) {
        if (op.t !== 'objects') continue;
        for (const c of op.cells || []) {
          const side = c[0] < World.W / 3 ? 'west' : c[0] > (World.W * 2) / 3 ? 'east' : 'center';
          p.side[side] = (p.side[side] || 0) + 1;
          p.kinds[op.kind] = (p.kinds[op.kind] || 0) + 1;
          n++;
        }
      }
    }
    if (!n) return;
    p.updatedAt = Date.now();
    try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* 忽略 */ }
  }
  function preferredSide() {
    const p = loadPrefs();
    const keys = Object.keys(p.side || {});
    keys.sort((a, b) => (p.side[b] || 0) - (p.side[a] || 0));
    return (p.side[keys[0]] || 0) >= 6 ? keys[0] : '';
  }

  function trace(turn, label, meta) {
    if (!turn) return;
    turn.trace = turn.trace || [];
    turn.trace.push({ label, meta: meta || '' });
    if (turn.trace.length > 8) turn.trace.shift();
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
        const vaultKey = readVault();
        if (vaultKey) session.settings.key = vaultKey;
        session.connected = saved.provider === 'local' ? true : (!saved.real || !!vaultKey);
      }
    } catch (e) {}

    const savedJob = readPersistedJob();
    if (savedJob && savedJob.plan && savedJob.plan.stages && savedJob.baseline) {
      const t = {
        id: 't' + Date.now(),
        order: savedJob.order || '',
        status: 'paused',
        plan: savedJob.plan,
        results: savedJob.results || [],
        notes: savedJob.notes || [],
        startedAt: savedJob.startedAt || Date.now(),
        endedAt: 0,
        stageIdx: savedJob.stageIdx || 0,
        changeCount: savedJob.changeCount || 0,
        flipped: false,
        undone: false,
        baseline: savedJob.baseline,
        userBase: savedJob.userBase || 0,
        restored: true,
        restoredData: { queue: savedJob.queue, agg: savedJob.agg },
        stepBase: null,
      };
      session.turns.push(t);
      session.active = t;
      session.state = 'paused';
      session.connected = true;
      renderer.setZones(t.plan.zones || []);
    }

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
    /* 参考图：点按钮选、拖进来、或者直接 Ctrl+V 贴 */
    $('refBtn').addEventListener('click', () => $('refInput').click());
    $('refInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) setRef(f);
    });
    $('refClear').addEventListener('click', () => { clearRef(); toast('参考图去掉了'); });
    ta.addEventListener('paste', (e) => {
      const items = (e.clipboardData || {}).items || [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          setRef(items[i].getAsFile());
          e.preventDefault();
          return;
        }
      }
    });
    ta.addEventListener('dragover', (e) => e.preventDefault());
    ta.addEventListener('drop', (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) { e.preventDefault(); setRef(f); }
    });
    $('gearBtn').addEventListener('click', openSettings);
    $('bpBtn').addEventListener('click', openBps);
    $('bpClose').addEventListener('click', () => $('bpModal').classList.remove('is-open'));
    $('bpSave').addEventListener('click', saveCurrentBp);
    $('bpGrid').addEventListener('click', (e) => {
      const ap = e.target.closest('[data-bp-apply]');
      if (ap) return applyBp(ap.dataset.bpApply);
      const del = e.target.closest('[data-bp-del]');
      if (del) return delBp(del.dataset.bpDel);
      const rn = e.target.closest('[data-bp-rename]');
      if (rn) return renameBp(rn.dataset.bpRename);
      const up = e.target.closest('[data-bp-up]');
      if (up) return moveOrder(up.dataset.bpUp, -1);
      const down = e.target.closest('[data-bp-down]');
      if (down) return moveOrder(down.dataset.bpDown, 1);
      const back = e.target.closest('[data-bp-restore]');
      if (back) return restoreBp(back.dataset.bpRestore);
      const gone = e.target.closest('[data-bp-forever]');
      if (gone) return deleteBpForever(gone.dataset.bpForever);
      return null;
    });
    $('bpGrid').addEventListener('change', (e) => {
      const mv = e.target.closest('[data-bp-move]');
      if (mv) moveBp(mv.dataset.bpMove, mv.value);
    });
    $('bpExport').addEventListener('click', () => { $('bpNotice').hidden = false; });
    $('bpExportNo').addEventListener('click', () => { $('bpNotice').hidden = true; });
    $('bpExportOk').addEventListener('click', () => { $('bpNotice').hidden = true; exportBps(); });
    $('bpImport').addEventListener('click', () => $('bpFile').click());
    $('bpFile').addEventListener('change', () => { importBps($('bpFile').files[0]); $('bpFile').value = ''; });
    $('dockBtn').addEventListener('click', () => {
      document.body.classList.toggle('panel-left');
      toast(document.body.classList.contains('panel-left') ? '面板停靠到左侧' : '面板停靠到右侧');
      setTimeout(() => renderer.resize(), 340);
    });
    $('hideBtn').addEventListener('click', () => togglePanel(false));
    $('agentEntry').addEventListener('click', () => togglePanel(true));

    $('setProvider').addEventListener('change', syncProviderFields);
    $('setKey').addEventListener('input', () => {
      const key = $('setKey').value.trim();
      if (!key) return;
      const p = detectProvider(key);
      if (p && $('setProvider').value === 'auto') {
        $('keyHint').textContent = `看起来是 ${PROVIDERS[p].name} 的密钥，保存后会按它去连。`;
      } else if (p) {
        $('keyHint').textContent = `这把密钥看起来属于 ${PROVIDERS[p].name}；当前选的是 ${PROVIDERS[$('setProvider').value] ? PROVIDERS[$('setProvider').value].name : '自定义'}。`;
      } else if (key.length > 12) {
        $('keyHint').textContent = '认不出是哪家的密钥，请在下面选「自定义接口」并填地址。';
      }
    });
    $('saveSettings').addEventListener('click', saveSettings);
    $('forgetKey').addEventListener('click', forgetKey);
    $('checkBase').addEventListener('click', probeBase);
    if ($('cleanView')) {
      $('cleanView').addEventListener('click', () => {
        const box = $('cleanBox');
        if (!box || !renderer || !renderer.snapshotClean) return;
        if (!box.hidden) { box.hidden = true; return; }
        try {
          $('cleanImg').src = renderer.snapshotClean({ size: 512 });
          box.hidden = false;
        } catch (e) { toast('这张图没画出来，重试一下'); }
      });
    }
    updateForgetButton();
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
      act(name, btn);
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
    applyRecipe,
    stopTask: stopJob,
    isOpen: () => session.panelOpen,
    state: session,
    toast,
    debug: { dryRun, repairPlan, criticPass, tidyPlan, placeCells, world: () => world, applySpec, editSpec: (x) => (window.Intent ? Intent.editSpec(x) : null), setRef },
  };
})();




