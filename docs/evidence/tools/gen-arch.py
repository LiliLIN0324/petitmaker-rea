# -*- coding: utf-8 -*-
"""Generate the 谷地工坊 / PetitMaker Agent architecture diagram as a standalone SVG (v2 layout)."""
import html, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else "arch.svg"
W, H = 1600, 1118
BG = "#f7f5f0"; INK = "#14171e"; MUTE = "#6b6f78"; LINE = "#b9b2a2"
CARD = "#fffdf9"
GREEN = "#2f6f5e"; GREEN_B = "#e9f1ed"; GREEN_D = "#1f4f43"
AMBER = "#b56b2e"; AMBER_B = "#f9efe2"
ROSE = "#a24f55"; ROSE_B = "#f8ebeb"
NAVY = "#2c3d5c"; NAVY_B = "#ebeff6"
SAND = "#8a6d3b"; SAND_B = "#f5efdf"
PURP = "#4b4f86"; PURP_B = "#eef0f8"

parts = []
def add(s): parts.append(s)
def esc(s): return html.escape(str(s), quote=True)

def rect(x, y, w, h, fill=CARD, stroke=LINE, rx=12, sw=1.2, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ''
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')

def txt(x, y, s, size=12.5, fill=INK, weight=400, anchor="start", mono=False, ls=0):
    fam = "'Consolas','SFMono-Regular',monospace" if mono else "'Microsoft YaHei','Noto Sans SC','PingFang SC',sans-serif"
    add(f'<text x="{x}" y="{y}" font-family="{fam}" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}" letter-spacing="{ls}">{esc(s)}</text>')

def cw(ch, size):
    o = ord(ch)
    if o < 128:
        return size * (0.33 if ch in "ilI.,:;'| " else 0.62)
    if o in (0x00B7, 0x2192, 0x2194, 0x2022, 0x2014, 0x2026, 0x00D7, 0x2260, 0x2264, 0x2265, 0x2190, 0x2191, 0x2193, 0xFF0C, 0x3002):
        return size * (1.0 if o in (0xFF0C, 0x3002) else 0.62)
    return size * 1.02

def tw(s, size): return sum(cw(c, size) for c in s)

def wrap(s, size, maxpx):
    lines, cur = [], ""
    for ch in s:
        if cur and tw(cur + ch, size) > maxpx:
            lines.append(cur); cur = ""
        cur += ch
    if cur: lines.append(cur)
    return lines

def chips(x, y, items, size=10.5, h=19, padx=7, gap=5, fill="#ffffff", stroke=LINE, color=INK, maxw=None, line_h=None):
    cx = x; cy = y; rows = 1
    for it in items:
        w = tw(it, size) + padx * 2
        if maxw is not None and cx + w > x + maxw + 0.5 and cx > x:
            cx = x; cy += (line_h or (h + 5)); rows += 1
        add(f'<rect x="{cx:.1f}" y="{cy:.1f}" width="{w:.1f}" height="{h}" rx="{h/2:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="0.9"/>')
        add(f'<text x="{cx + w/2:.1f}" y="{cy + h/2 + size*0.36:.1f}" font-family="\'Consolas\',\'Microsoft YaHei\',monospace" font-size="{size}" fill="{color}" text-anchor="middle">{esc(it)}</text>')
        cx += w + gap
    return cx, cy + h, rows

def arrow(x1, y1, x2, y2, color="#7d786c", sw=1.4, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ''
    add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="{sw}" marker-end="url(#ah)"{d}/>')

def path(d, color="#7d786c", sw=1.4, dash=None):
    ds = f' stroke-dasharray="{dash}"' if dash else ''
    add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{sw}" marker-end="url(#ah)"{ds}/>')

add('<defs><marker id="ah" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="7.5" markerHeight="7.5" orient="auto-start-reverse"><path d="M 0 1 L 9 5 L 0 9 z" fill="#6f6a5e"/></marker></defs>')

# ---------------- header ----------------
txt(36, 34, "REVERSE ENGINEERING · ARCHITECTURE MAP · 档案 GG-AGENT-20261217", 11.5, MUTE, 600, ls=1.6)
txt(36, 68, "谷地工坊 Agent 逆向架构：三个角色、一本日志、39 个工具", 27, INK, 800)
txt(36, 92, "原站 Stry233/PetitMaker v1.5.557（commit 151004f）src/agent · 87 文件 12,718 行 · 全量源码精读 + 谷地工坊 rea 实跑取证（2026-12-17）", 12.5, MUTE)
txt(1564, 34, "BROWSER-SIDE AGENT · 循环在浏览器 · 远端只有一次流式请求", 11, MUTE, 500, anchor="end")

# ---------------- column L ----------------
LX, LW = 36, 300
rect(LX, 126, LW, 112, "#ffffff", GREEN, 12, 1.4)
txt(LX + 14, 148, "① 面板输入 · ui/agent", 14, GREEN_D, 700)
txt(LX + 14, 168, "订单 order = text + mapContext", 11.8, INK)
txt(LX + 14, 186, "（标注 / 选区 / 概览）+ region + mapId", 11.8, INK)
txt(LX + 14, 208, "runner.send(text) → composerRoute(phase)", 11, MUTE, mono=True)
txt(LX + 14, 224, "新订单 / 插话 steer / 带备注恢复", 11, MUTE)

rect(LX, 254, LW, 142, "#ffffff", ROSE, 12, 1.4)
txt(LX + 14, 276, "② 面板投影 · deriveView", 14, ROSE, 700)
txt(LX + 14, 297, "core/project-view.ts · 624 行", 11, MUTE, mono=True)
txt(LX + 14, 317, "纯投影：从 SessionLog 读出 10 种 sessionPhase", 11.5, INK)
txt(LX + 14, 335, "对话流 · 计划卡 · 闸门卡 · 回执 · 阶段进度", 11.5, INK)
txt(LX + 14, 357, "live 流式事件只在内存，不写日志", 11, MUTE)
txt(LX + 14, 377, "面板自己不改状态，只读日志再渲染", 11, MUTE)

rect(LX, 412, LW, 112, "#ffffff", ROSE, 12, 1.2, dash="4 3")
txt(LX + 14, 434, "③ 面板收到的三张卡", 13.5, ROSE, 700)
txt(LX + 14, 454, "计划卡：stages[]（label + 可选 checkpoint）", 11.3, INK)
txt(LX + 14, 472, "闸门卡：allow / allow-always / skip / words", 11.3, INK)
txt(LX + 14, 490, "回执：outcome · summary · question · undoIndex", 11.3, INK)
txt(LX + 14, 510, "（全部由 jobEnd / plan / gateAsked 等事件投影而来）", 10.6, MUTE)

rect(LX, 540, LW, 428, GREEN_B, GREEN, 12, 1.5)
txt(LX + 14, 563, "谷地工坊 rea 复刻（单文件 HTML）", 14, GREEN_D, 700)
txt(LX + 14, 582, "实跑 2026-12-17 · Chrome 无头 CDP · 0 console error", 10.6, MUTE)
rows = [
    ("panel.js", "状态机 / 计划卡 / 闸门 / 回执 ↔ loop+gates+view"),
    ("planner.js", "读图 · 计划模板 · 施工顺序"),
    ("intent.js", "意图路由 · 改计划规则（挪 / 少 / 删第 n 步）"),
    ("world.js", "网格 · 地形 · 物件 + 快照 / 回滚（baseline / stepBase）"),
    ("ops.js", "任务台账 · 指标 · 方案库"),
    ("render.js / main.js", "等距渲染 · 相机 · 导入导出 · 分享"),
    ("本地规划器 | OpenAI 兼容网关", "↔ providers 适配层（真模型只走 /chat/completions）"),
]
yy = 606
for name, desc in rows:
    add(f'<circle cx="{LX + 18}" cy="{yy - 3.5}" r="2.6" fill="{GREEN}"/>')
    txt(LX + 28, yy, name, 11.3, GREEN_D, 700, mono=True)
    txt(LX + 28, yy + 15, desc, 10.8, INK)
    yy += 47.5
txt(LX + 14, 954, "对照原站：一个状态机 + 一条轨迹（trace）+ 一张台账", 10.6, MUTE)

# ---------------- column M ----------------
MX, MW = 360, 640
rect(MX, 126, MW, 108, "#ffffff", GREEN, 12, 1.5)
txt(MX + 14, 148, "④ exec/runner.ts · 386 行 · 生命周期唯一入口", 14, GREEN_D, 700)
chips(MX + 14, 158, ["send", "suspend", "stop", "pause", "resume", "setSide", "retryNow"], size=10.5, h=19, fill=GREEN_B, stroke=GREEN, color=GREEN_D)
txt(MX + 14, 198, "一单一把 AbortController；开工时冻结 LiveConnection(provider · model · base)", 11.4, INK)
txt(MX + 14, 216, "inflight 承诺：同一时刻只有一单；途中新订单被无条件转成 steer 入队", 11.4, INK)

# M2 runJob — text first to compute height, then rect
M2_Y = 252
steps = [
    ("① 接单", "buildSystemPrompt · createExecutor · 组 LoopOps 交给 runJob；composerRoute(phase) 判新单 / 插话 / 恢复"),
    ("② 续跑尾巴", "resumeLeftoverCalls：上轮没结束的调用先跑完；中断的 delegate_task 不重放，让模型自己看地图重画"),
    ("③ 第一轮前 screen()", "reviewText（≤8s）；命中就写一条文本 assistant 并 jobEnd(done) —— 一次模型请求都不发"),
    ("④ 回合边界", "append → pause → deliverSteers → syncStageCheckpoints → needsCompaction → 轮数上限 → 空转 3 次 / 连续 length 3 次 → 追加本轮 systemNote（对话顶 / length / 预算 / 空转 / pacing）"),
    ("⑤ 发请求", "runAdapterTurn → streamOnce（子 Abort + 空闲超时）→ 落 assistant 事件；overflow 先压缩再重连；rate-limit / overloaded / network 记 retry 事件后按退避重试（≤5 次尝试），其余直接 incident"),
    ("⑥ 落调用", "question 判定（结尾问号 stop × length）→ processCalls 逐个过闸、执行、写 toolResult → answerClose() → 三张拦网 → 继续或 settle('done')"),
    ("⑦ 收单", "jobEnd 写 outcome(done/capped/aborted/incident) · summary · question · 当前 undoIndex"),
]
STEP_SIZE, STEP_LH, STEP_GAP = 10.6, 13.4, 5.6
step_layout = []
yy = M2_Y + 38
for k, v in steps:
    lines = wrap(v, STEP_SIZE, 512)
    step_layout.append((k, lines, yy))
    yy += len(lines) * STEP_LH + STEP_GAP
bar_y = yy - 1
M2_H = (bar_y + 26 + 10) - M2_Y
rect(MX, M2_Y, MW, M2_H, "#ffffff", GREEN, 12, 1.8)
txt(MX + 14, M2_Y + 22, "⑤ core/loop.ts · runJob · 698 行 · 回合循环本体", 14.5, GREEN_D, 700)
for k, lines, ly in step_layout:
    txt(MX + 14, ly, k, 10.9, GREEN_D, 700, mono=True)
    for i, ln in enumerate(lines):
        txt(MX + 104, ly + i * STEP_LH, ln, STEP_SIZE, INK)
rect(MX + 10, bar_y, MW - 20, 26, AMBER_B, AMBER, 8, 1.0)
txt(MX + 20, bar_y + 17, "收尾三张拦网（systemNote，kind 同单至多一次）：delivery · plan-close · review（写 ≥3 且剩余 ≥6 轮）", 10.6, "#7a4a1c", 600)
M2_BOT = M2_Y + M2_H

# M3 executor
M3_Y = M2_BOT + 14
rect(MX, M3_Y, MW, 100, "#ffffff", AMBER, 12, 1.5)
txt(MX + 14, M3_Y + 22, "⑥ exec/executor.ts · createExecutor · 238 行 · 39 工具分发器", 14, "#7a4a1c", 700)
txt(MX + 14, M3_Y + 41, "execute · invoke · inspect · describe —— 按调用深度发 schema，子代理 35 个", 11.2, INK)
chips(MX + 14, M3_Y + 48, ["39 工具 = TOOL_SCHEMAS 36 + ANNOTATION 3", "写工具 23", "WIDE 5 · PARENT_ONLY 4", "子代理可见 35"], size=10.3, h=18, fill=AMBER_B, stroke=AMBER, color="#7a4a1c", maxw=604)
txt(MX + 14, M3_Y + 88, "delegate_task 在内部再跑一个深度 1 的 runJob（SUBAGENT_MAX_TURNS 20）", 10.8, MUTE)

# M4 tools + world
M4_Y = M3_Y + 100 + 20
rect(MX, M4_Y, 344, 92, "#ffffff", AMBER, 12, 1.4)
txt(MX + 14, M4_Y + 22, "⑦ tools/ · 10 文件 · 3,044 行", 13.5, "#7a4a1c", 700)
txt(MX + 14, M4_Y + 42, "39 个工具的 schema 与 handler；tools-annotations.ts 单列 3 个", 10.9, INK)
txt(MX + 14, M4_Y + 60, "写世界：地形 · 物件 · 标注 · 计划 / 阶段 · checkpoint · undo/redo …", 10.9, INK)
txt(MX + 14, M4_Y + 78, "clear_area ≤25 件 / 400 格；build_road ≤400 格", 10.6, MUTE)
rect(MX + 360, M4_Y, MW - 360, 92, "#ffffff", SAND, 12, 1.4)
txt(MX + 374, M4_Y + 22, "世界（地图 / 地形 / 物件 / 标注）", 13.5, "#6d5527", 700)
txt(MX + 374, M4_Y + 42, "被工具改写；对模型只给序列化摘要", 10.9, INK)
txt(MX + 374, M4_Y + 60, "REGION_CAP 45（区域截断）", 10.9, INK)
txt(MX + 374, M4_Y + 78, "checkpoint 记 undoIndex；撤回靠快照水位", 10.6, MUTE)
arrow(MX + 344, M4_Y + 46, MX + 360, M4_Y + 46, "#7d786c", 1.4)

# M5 prompts & skills
M5_Y = M4_Y + 92 + 20
rect(MX, M5_Y, MW, 170, "#ffffff", PURP, 12, 1.4)
txt(MX + 14, M5_Y + 22, "⑧ prompts/ 与 skills/ —— 每单 ① 接单时由 buildSystemPrompt 注入", 13.5, "#3f4370", 700)
txt(MX + 14, M5_Y + 42, "prompts/ · 11 篇 .md · 23,590 B（主 system prompt 用其中 9 篇），文件名：", 10.9, INK)
chips(MX + 14, M5_Y + 48, ["01-identity", "02-rules", "03-traits", "04-catalog", "05-design-principles", "06-workflow", "07-recipes", "08-trust", "09-summary", "10-content-policy", "11-reply-suggestion"], size=9.8, h=17, fill=PURP_B, stroke=PURP, color="#33375f", maxw=604, line_h=20)
txt(MX + 14, M5_Y + 98, "skills/ · 13 篇 · 40,199 B = 8 个方法 + 5 个风格；load_skill 按需取（不进主 system prompt）", 11.0, INK)
chips(MX + 14, M5_Y + 104, ["8 方法 + 5 风格", "load_skill 按需取", "system-prompt.ts", "skills.ts", "serialize.ts（REGION_CAP 45）"], size=10.0, h=17.5, fill=PURP_B, stroke=PURP, color="#33375f")
txt(MX + 14, M5_Y + 144, "例：site-analysis · composition · street-grammar · terraced-hill-park · water-garden · pro-terraforming · design-review …", 10.2, MUTE)
txt(MX + 14, M5_Y + 160, "上游测试 64 文件 1303 用例：1298 过 · 1 例 5s 超时单跑 7/7 过 · 4 skipped（live 按设计跳过）", 10.4, MUTE)

# ---------------- column R ----------------
RX, RW = 1024, 540
rect(RX, 126, RW, 158, "#ffffff", ROSE, 12, 1.8)
txt(RX + 14, 148, "⑨ SessionLog · core/log.ts · 唯一状态", 14.5, ROSE, 700)
txt(RX + 14, 167, "append-only SessionEvent[]：seq 从 1 单调递增 · deepFreeze（raw 除外）· 通知订阅者", 10.8, INK)
txt(RX + 14, 184, "20 种 kind：", 10.8, MUTE, 700)
chips(RX + 14, 190, ["order", "assistant", "toolResult", "steer", "steerRecalled", "steerDelivered", "gateAsked", "gateAnswered", "plan", "stage", "checkpoint", "pauseRequested", "paused", "resumed", "systemNote", "retry", "compaction", "incident", "replySuggested", "jobEnd"], size=9.8, h=16.5, padx=5.5, gap=4, fill=ROSE_B, stroke=ROSE, color="#6e3036", maxw=512, line_h=20)
txt(RX + 14, 276, "没有会话对象持有状态：闸门、计数、checkpoint、计划全部从日志数出来", 10.6, MUTE)

rect(RX, 300, RW, 104, "#ffffff", ROSE, 12, 1.4)
txt(RX + 14, 322, "⑩ 模型消息投影 · deriveMessages · 207 行", 13.8, ROSE, 700)
txt(RX + 14, 342, "从日志切回窗口 → 分组 → 按预置策略取舍 → 只留最近一张图 → 末尾追加 systemNote", 10.9, INK)
txt(RX + 14, 360, "发给模型的每一轮消息都是重新投影出来的，不维护增量上下文", 10.9, INK)
txt(RX + 14, 384, "→ 输出给 providers adapter（每轮调用前现算）", 10.6, MUTE, mono=True)

rect(RX, 420, RW, 92, "#ffffff", NAVY, 12, 1.3)
txt(RX + 14, 442, "⑪ 持久化与安全壳 · session/ + security/", 13.5, NAVY, 700)
txt(RX + 14, 460, "store.ts 218（Zustand）· persist.ts 128（落盘）· validate-log.ts 102（外来日志校验）", 10.8, INK)
txt(RX + 14, 476, "key-storage.ts 227：vault 封存 sealSecret / openSecret（无 vault 退 base64 可逆混淆）", 10.8, INK)
txt(RX + 14, 494, "redact.ts 30：错误文本进日志前抹掉密钥", 10.8, INK)

rect(RX, 528, RW, 184, "#ffffff", AMBER, 12, 1.5)
txt(RX + 14, 550, "⑫ 治理层 · governor / gates / retry / compaction", 13.8, "#7a4a1c", 700)
gov = [
    ("governor.ts", "MAX_TURNS_DEFAULT 40 · SUBAGENT_MAX_TURNS 20 · BUDGET_WARN_AT 5 · MAX_PLAN_FILINGS 2 · BUILD_BEAT_MS 420 · REVIEW_MIN_WRITES 3 · REVIEW_MIN_TURNS_LEFT 6；空转 3 次 / 连续 length 3 次"),
    ("gates.ts", "三档监督 strict / checkpoint / yolo；shouldGate() 决定这一次工具调用要不要先问人（scope: tool | plan）"),
    ("retry.ts", "MAX_TURN_RETRIES 5 次尝试 · 退避 1s·2^n 封顶 30s · 抖动 0.75–1 · retryAfterMs 原样照搬 · rate-limit 后 3–15s 节拍"),
    ("compaction.ts", "DEFAULT_CONTEXT_TOKENS 128,000 · COMPACTION_RESERVE 16,000 · KEEP_RECENT 8,000；压成一条 compaction 事件（summary + retainedDropped）"),
]
yy = 568
for k, v in gov:
    txt(RX + 14, yy, k, 10.9, "#7a4a1c", 700, mono=True)
    for i, ln in enumerate(wrap(v, 10.3, 430)):
        txt(RX + 96, yy + i * 12.6, ln, 10.3, INK)
    yy += len(wrap(v, 10.3, 430)) * 12.6 + 5.2

rect(RX, 728, RW, 240, "#ffffff", NAVY, 12, 1.6)
txt(RX + 14, 750, "⑬ providers/ · 12 文件 · 2,047 行 · 11 家 provider", 13.8, NAVY, 700)
txt(RX + 14, 769, "两套 adapter：Anthropic 原生 | OpenAI 兼容（其余 10 家走 /chat/completions）；reasoning 档", 10.8, INK)
chips(RX + 14, 776, ["claude", "openai", "deepseek", "gemini", "openrouter", "zhipu", "qwen", "moonshot", "doubao", "perplexity", "custom"], size=9.8, h=16.5, padx=6, gap=4, fill=NAVY_B, stroke=NAVY, color="#23324d", maxw=512, line_h=20)
txt(RX + 14, 842, "streamOnce：子 AbortController + 空闲超时（总 300s / 空闲 120s）；11 类 ErrorClass 决定重试还是 incident", 10.6, INK)
txt(RX + 14, 860, "每轮：deriveMessages 现算消息 → adapter 发一轮 → raw 原样回执落 assistant 事件（不 deepFreeze）", 10.6, INK)
rect(RX + 14, 874, RW - 28, 36, "#eef1f7", NAVY, 9, 1.2)
txt(RX + 28, 897, "→ 远端模型 API（流式）：整个 src/agent 唯一的出网动作 = adapter 的 fetch", 11.3, "#23324d", 700)
txt(RX + 14, 932, "密钥：security/key-storage.ts 封进浏览器 vault；错误文本经 redact 抹密钥后进日志", 10.4, MUTE)
txt(RX + 14, 950, "没有后端代理、没有云端会话：刷新页面后由 SessionLog 重算一切", 10.4, MUTE)

# ---------------- connectors ----------------
arrow(336, 182, 360, 182, GREEN, 1.6)
arrow(680, 234, 680, 252, GREEN, 1.6)
arrow(680, M2_BOT, 680, M3_Y, GREEN, 1.6)
arrow(530, M3_Y + 100, 530, M4_Y, AMBER, 1.6)
arrow(1000, 270, 1024, 270, ROSE, 1.6)
txt(1012, 263, "append", 9.5, ROSE, 600, anchor="middle")
arrow(1294, 284, 1294, 300, ROSE, 1.6)
arrow(1024, 350, 1002, 350, ROSE, 1.4)
txt(1012, 343, "msg", 9.5, ROSE, 600, anchor="middle")
arrow(1024, 534, 1002, 534, AMBER, 1.5)
txt(1013, 528, "⑤", 9.0, "#7a4a1c", 700, anchor="middle")
path("M 1000 525 L 1012 525 L 1012 820 L 1024 820", NAVY, 1.3, dash="5 3")
add('<text transform="rotate(-90 1017 672)" x="1017" y="672" font-family="\'Consolas\',monospace" font-size="9.2" fill="#2c3d5c" text-anchor="middle">runAdapterTurn</text>')

# ---------------- bottom strip ----------------
BY = 988
rect(36, BY, 1528, 104, "#fffdf9", LINE, 12, 1.2)
txt(52, BY + 22, "读图说明", 12.5, INK, 700)
txt(52, BY + 42, "· 左列（绿）= 入口与面板投影；中列（绿→琥珀）= 一次 run 的编排主线；右列（红）= 唯一状态与两路投影；右列（琥珀 / 蓝）= 治理与模型接入。", 10.8, INK)
txt(52, BY + 60, "· 实线 = 调用 / 数据流；虚线 = 由循环在每轮内部发起（adapters）。所有持久状态只在 SessionLog；断线重连 / 刷新后从日志重算闸门、计数与计划。", 10.8, INK)
txt(52, BY + 78, "· 口径：行数 / 字节来自 src/agent 全量静态统计（2026-12-17）；机制描述逐条对到文件与常量；左下列「谷地工坊 rea」为 Chrome 无头实跑对应的复刻模块。", 10.8, MUTE)
txt(52, BY + 96, "· 图例：实心框 = 本轮读到源码的模块；虚线框 = 仅文本说明不单独成模块；括号内数字 = 文件行数或常量取值。", 10.8, MUTE)

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<rect x="0" y="0" width="{W}" height="{H}" fill="{BG}"/>
{''.join(parts)}
</svg>'''
with open(OUT, "w", encoding="utf-8") as f:
    f.write(svg)
print("wrote", OUT, len(svg), "M2_BOT=", M2_BOT, "bar_y=", bar_y)