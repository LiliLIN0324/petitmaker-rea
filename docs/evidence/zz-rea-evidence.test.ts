/**
 * REA evidence run (2026-12-17): drives the REAL PetitMaker agent loop (core/loop.ts),
 * real tool executor (exec/executor.ts) and real map/rule registry (core/commands + rules)
 * with a deterministic scripted model adapter, and dumps the resulting SessionEvent log
 * as evidence JSON. Headless, no network, no model key.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import { CommandExecutor } from '../../core/commands/command-executor';
import { EventBus } from '../../core/commands/event-bus';
import { createDefaultRegistry } from '../../rules';
import { roadLookup } from '../../state/object-index';
import { createScriptedAdapter, type ScriptedTurn } from '../../agent/eval/scripted-adapter';
import { append, createLog, eventsOf, type SessionLog } from '../../agent/core/log';
import { runJob, type LoopDeps } from '../../agent/core/loop';
import { deriveView } from '../../agent/core/project-view';
import { answerGate, pendingGate } from '../../agent/core/gates';
import { createExecutor, wireSchemas } from '../../agent/exec/executor';
import { buildSystemPrompt } from '../../agent/system-prompt';
import type { AgentToolDeps } from '../../agent/tools';
import { makeState } from '../rules/_helpers';

const OUT_DIR = process.env.REA_EVIDENCE_DIR || path.join(process.cwd(), 'rea-evidence');
fs.mkdirSync(OUT_DIR, { recursive: true });

function liveMap() {
  const state = makeState(24, 24);
  const bus = new EventBus<any>();
  const executor = new CommandExecutor(state as any, bus, createDefaultRegistry(), roadLookup(state as any));
  const deps: AgentToolDeps = { getState: () => state as any, getExecutor: () => executor as any, getRegion: () => [] };
  return { state, executor, deps };
}

function toolTurn(text: string, calls: { callId: string; name: string; args: Record<string, unknown> }[], stop: 'tool-calls' | 'length' = 'tool-calls'): ScriptedTurn {
  return {
    events: [
      ...(text ? [{ t: 'text' as const, delta: text }] : []),
      { t: 'done', stop, final: calls.map((c) => ({ callId: c.callId, name: c.name, args: c.args, rawArgs: JSON.stringify(c.args) })) },
    ],
  };
}

function textTurn(text: string): ScriptedTurn {
  return { events: [{ t: 'text', delta: text }, { t: 'done', stop: 'stop' }] };
}

function deps(over: Partial<LoopDeps> & { adapter: LoopDeps['adapter']; executor: LoopDeps['executor'] }): LoopDeps {
  return {
    model: 'scripted-regression-model',
    system: buildSystemPrompt(createDefaultRegistry()),
    tools: wireSchemas(),
    oversight: 'yolo',
    sameModel: true,
    budgetTokens: 120_000,
    signal: new AbortController().signal,
    undoStackSize: () => 0,
    ...over,
  };
}

function summarize(log: SessionLog) {
  return eventsOf(log).map((e: any) => {
    const base: any = { seq: e.seq, kind: e.kind };
    switch (e.kind) {
      case 'order': base.text = String(e.text || '').slice(0, 120); base.hasMapContext = !!e.mapContext; break;
      case 'assistant': base.parts = (e.parts || []).map((p: any) => p.kind + (p.kind === 'tool' ? ':' + (p.name || '') : '')); base.text = (e.parts || []).filter((p: any) => p.kind === 'text').map((p: any) => p.text || '').join('').slice(0, 120); base.stop = e.stop; break;
      case 'toolResult': base.callId = e.callId; base.isError = !!e.isError; base.content = String(e.content || '').slice(0, 220); break;
      case 'plan': base.stages = (e.stages || []).map((s: any) => (s.label || '') + (s.checkpoint ? ' ⏸' : '')); base.revision = e.revision; break;
      case 'stage': base.stage = e.index ?? e.stage ?? e.completed; break;
      case 'gateAsked': base.gateId = e.gateId; base.scope = e.scope; base.tool = e.tool || e.name; break;
      case 'gateAnswered': base.gateId = e.gateId; base.answer = e.answer; break;
      case 'systemNote': base.note = e.note; break;
      case 'retry': base.attempt = e.attempt; base.cls = e.cls; base.delayMs = e.delayMs; break;
      case 'compaction': base.summaryLen = String(e.summary || '').length; break;
      case 'incident': base.cls = e.cls; base.detail = String(e.detail || '').slice(0, 120); break;
      case 'checkpoint': base.undoIndex = e.undoIndex; base.label = e.label; break;
      case 'jobEnd': base.outcome = e.outcome; base.summary = String(e.summary || '').slice(0, 160); base.question = !!e.question; base.undoIndex = e.undoIndex; break;
      default:
        Object.keys(e).filter((k) => !['seq', 'at', 'kind'].includes(k)).slice(0, 5).forEach((k) => {
          const v = e[k];
          base[k] = v && typeof v === 'object' ? JSON.stringify(v).slice(0, 90) : String(v).slice(0, 90);
        });
    }
    return base;
  });
}

function viewSummary(log: SessionLog) {
  try {
    const view: any = deriveView(log);
    const job = view.jobs && view.jobs[0] ? view.jobs[0] : null;
    return {
      topKeys: Object.keys(view),
      vitals: view.vitals || null,
      jobKeys: job ? Object.keys(job) : null,
      jobPlan: job && job.plan ? { title: job.plan.title, stages: (job.plan.stages || []).map((s: any) => s.label) } : null,
    };
  } catch (e: any) {
    return { error: String(e && e.message || e) };
  }
}

function write(name: string, payload: any) {
  fs.writeFileSync(path.join(OUT_DIR, name), JSON.stringify(payload, null, 2), 'utf-8');
}

/** Answer every pending gate as it opens, with a scripted list of answers (default: allow). */
async function drive(promise: Promise<string>, log: SessionLog, answers: string[], gates: any[]) {
  let i = 0;
  let done = false;
  promise.then(() => { done = true; }, () => { done = true; });
  while (!done) {
    const g: any = pendingGate(log);
    if (g) {
      const a = answers[i] ?? 'allow';
      gates.push({ gateId: g.gateId, scope: g.scope, tool: g.tool || g.name || null, answer: a });
      i += 1;
      answerGate(log, g.gateId, a as any);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  return promise;
}

describe('REA evidence — real loop, real tools, scripted actor', () => {
  it('S1 full job (checkpoint oversight): inspect → plan → terrain → evaluate → place → close', async () => {
    const map = liveMap();
    const log = createLog();
    append(log, { kind: 'order', text: '在广场北边修一座梯田，顶上放一个瞭望台。', mapContext: '24x24，未选区域' });
    append(log, { kind: 'checkpoint', undoIndex: 0, label: 'job' });
    const adapter = createScriptedAdapter([
      toolTurn('先看一眼广场北边的地形。', [{ callId: 'a1', name: 'inspect_region', args: { x1: 6, y1: 2, x2: 16, y2: 10 } }]),
      toolTurn('地形平坦。三阶段：抬梯田 → 量形状 → 放瞭望台。', [{ callId: 'a2', name: 'update_plan', args: { stages: [{ label: '抬两级梯田' }, { label: '量一下形状与高差' }, { label: '在顶层放一座瞭望台', checkpoint: true }] } }]),
      toolTurn('开始抬梯田。', [{ callId: 'a3', name: 'paint_terrain', args: { rect: { x1: 8, y1: 3, x2: 18, y2: 10 }, terrain: 'mountain', elevation: 2 } }]),
      toolTurn('梯田立起来了，量一眼再放东西。', [{ callId: 'a4', name: 'evaluate_map', args: {} }, { callId: 'stage-2', name: 'update_plan', args: { completedStages: 2 } }]),
      toolTurn('顶层够放，离边退一格。', [{ callId: 'a5', name: 'place_object', args: { catalogId: 'building-myhouse', x: 10, y: 5 } }]),
      toolTurn('梯田两级，瞭望台在顶层。下层留白，以后可以修路上去。', [{ callId: 'stage-3', name: 'update_plan', args: { completedStages: 3 } }, { callId: 'a6', name: 'suggest_reply', args: { reply: '好的，再从广场修一条路上去' } }]),
      textTurn('梯田两级，瞭望台立在顶层。下层留白，之后可以修路上去。'),
    ]);
    const executor = createExecutor(map.deps);
    const gates: any[] = [];
    const outcome = await drive(runJob(log, deps({ adapter, executor, oversight: 'checkpoint' })), log, ['allow', 'allow', 'allow', 'allow'], gates);
    expect(outcome).toBe('done');
    write('s1-full-job.json', {
      scenario: 'S1 full job · checkpoint oversight · scripted actor over real loop/tools/map',
      outcome, modelRequests: adapter.requests.length,
      systemPromptChars: String((adapter.requests[0] as any)?.system || '').length,
      gates, events: summarize(log), view: viewSummary(log),
    });
    write('s1-events.json', summarize(log));
    expect(summarize(log)[summarize(log).length - 1]).toMatchObject({ kind: 'jobEnd', outcome: 'done' });
  }, 30000);

  it('S2 strict oversight: skip executes nothing, allow executes', async () => {
    const map = liveMap();
    const log = createLog();
    append(log, { kind: 'order', text: '在广场西侧抬一块山体。', mapContext: '' });
    const adapter = createScriptedAdapter([
      toolTurn('先抬第一块。', [{ callId: 'c1', name: 'paint_terrain', args: { rect: { x1: 3, y1: 3, x2: 4, y2: 4 }, terrain: 'mountain', elevation: 1 } }]),
      toolTurn('再抬第二块。', [{ callId: 'c2', name: 'paint_terrain', args: { rect: { x1: 6, y1: 3, x2: 7, y2: 4 }, terrain: 'mountain', elevation: 1 } }]),
      textTurn('两块都处理完了。'),
    ]);
    const executor = createExecutor(map.deps);
    const gates: any[] = [];
    const outcome = await drive(runJob(log, deps({ adapter, executor, oversight: 'strict' })), log, ['skip', 'allow'], gates);
    expect(outcome).toBe('done');
    write('s2-strict-gates.json', {
      scenario: 'S2 strict oversight · 2 write calls gated: first answered skip, second allow',
      outcome, modelRequests: adapter.requests.length, gates, events: summarize(log), view: viewSummary(log),
    });
    expect(gates.map((g) => g.answer)).toEqual(['skip', 'allow']);
  }, 30000);

  it('S3 retry: a network-class turn error is logged as retry and the next attempt succeeds', async () => {
    const map = liveMap();
    const log = createLog();
    append(log, { kind: 'order', text: '量一下这座岛现在的情况。', mapContext: '' });
    const adapter = createScriptedAdapter([
      { error: { cls: 'network', detail: 'simulated socket drop' } as any },
      toolTurn('先量一下。', [{ callId: 'e1', name: 'evaluate_map', args: {} }]),
      textTurn('量完了，岛上是空的。'),
      textTurn('岛上没有山体也没有物件，地势全平。'),
    ]);
    const executor = createExecutor(map.deps);
    const outcome = await runJob(log, deps({ adapter, executor, oversight: 'yolo' }));
    expect(outcome).toBe('done');
    write('s3-retry.json', {
      scenario: 'S3 retry · first adapter turn throws network error, loop logs a retry event and the next attempt succeeds',
      outcome, modelRequests: adapter.requests.length, events: summarize(log),
    });
  }, 30000);

  it('S4 close nets: a zero-write close earns a delivery systemNote, the next turn settles', async () => {
    const map = liveMap();
    const log = createLog();
    append(log, { kind: 'order', text: '在广场东侧种三棵树。', mapContext: '' });
    const adapter = createScriptedAdapter([
      toolTurn('先排三阶段。', [{ callId: 'p1', name: 'update_plan', args: { stages: [{ label: '选点' }, { label: '种树' }] } }]),
      textTurn('都弄好了。'),
      textTurn('种好了，广场东侧现在是三棵树。'),
      textTurn('计划先放着，等你想好再做。'),
    ]);
    const executor = createExecutor(map.deps);
    const outcome = await runJob(log, deps({ adapter, executor, oversight: 'yolo' }));
    write('s4-close-net.json', {
      scenario: 'S4 close net · plan filed, user-visible close arrives with zero writes → delivery systemNote, then settle',
      outcome, modelRequests: adapter.requests.length, events: summarize(log),
    });
    expect(outcome).toBe('done');
    expect(summarize(log).some((e: any) => e.kind === 'systemNote' && e.note === 'delivery')).toBe(true);
  }, 30000);
});