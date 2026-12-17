# -*- coding: utf-8 -*-
"""Build report v2 (谷地工坊 · Agent 逆向架构报告) from v1 sections + new hero/00/01/12/14/A."""
import base64, io, os, re, sys

WS = os.path.dirname(os.path.abspath(__file__))
V1 = r"C:\谷地工坊rea\docs\petitmaker-agent-rea-2026-12-17.html"
OUT = r"C:\谷地工坊rea\docs\petitmaker-agent-rea-2026-12-17.html"
os.makedirs(os.path.join(WS, "build_v2"), exist_ok=True)
TMP = os.path.join(WS, "build_v2", "index.html")

v1 = io.open(V1, encoding="utf-8").read()

# ---------- split v1 ----------
head_end = v1.index("<header class=\"hero\">")
head = v1[:head_end]
foot_idx = v1.index("<footer>")
body = v1[head_end:foot_idx]

markers = list(re.finditer(r"<!-- =+ ([0-9A-Z]+) =+ -->", body))
chunks = {}
for i, m in enumerate(markers):
    key = m.group(1)
    start = m.start()
    end = markers[i + 1].start() if i + 1 < len(markers) else len(body)
    chunks[key] = body[start:end].rstrip() + "\n"

def reno(key, new_id, new_no):
    c = chunks[key]
    c = re.sub(r'<section class="sec" id="[^"]+">', '<section class="sec" id="%s">' % new_id, c, count=1)
    c = re.sub(r'<div class="no">[^<]+</div>', '<div class="no">%s</div>' % new_no, c, count=1)
    return c

# ---------- head ----------
head = head.replace("<title>PetitMaker · Agent 架构 REA 报告</title>", "<title>谷地工坊 · Agent 逆向架构报告</title>")
extra_css = """
  .figure{margin:18px 0 10px;background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:10px 10px 6px}
  .figure svg{width:100%;height:auto;display:block;border-radius:8px}
  .figcap{font-size:12px;color:var(--muted);padding:8px 6px 2px;line-height:1.6}
  .shots{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0 6px}
  .shot{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px;margin:0}
  .shot img{width:100%;height:auto;display:block;border-radius:6px;border:1px solid var(--line-soft)}
  .shot figcaption{font-size:12px;color:var(--muted);padding:6px 4px 2px;line-height:1.55}
  .shot.wide{grid-column:1 / -1}
  .kv{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0 14px}
  .kv div{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
  .kv b{display:block;font-family:var(--mono);font-size:19px;color:var(--primary);line-height:1.3}
  .kv span{font-size:12px;color:var(--muted);line-height:1.5}
  @media(max-width:760px){.shots{grid-template-columns:1fr}.kv{grid-template-columns:1fr 1fr}}
"""
head = head.replace("</style>", extra_css + "</style>")
head = head.replace('<div class="page">', '<div class="page">')

# ---------- hero ----------
hero = u'''<header class="hero">
  <div class="eyebrow">Reverse Engineering Analysis · 档案 GG-AGENT-20261217 · 独立报告</div>
  <h1>谷地工坊 · Agent<br>逆向架构报告</h1>
  <p class="sub">谷地工坊（PetitMaker v1.5.557 · Apache-2.0）· Agent 循环、事件日志、工具分发表与三档监督 —— 全量源码精读 + 无头实跑</p>

  <div class="lede">
    <p><strong>结论先行：谷地工坊的 Agent 不在云端。</strong>循环、工具执行、审批闸、上下文压缩、重试全部跑在浏览器里；远端只有模型的一次流式请求。</p>
    <p>骨架是三样东西叠在一起：<strong>一本只追加的事件日志</strong>（20 种 <code>SessionEvent</code>，面板与发给模型的消息都从它推导）、<strong>一条可恢复的回合循环</strong>（<code>runJob</code>，默认 40 轮，收尾三道拦网）、<strong>一组会写 <code>systemNote</code> 的阻尼器</strong>（同一调用原样重发就直接不执行；零改动收尾前补一句 delivery nudge）。</p>
    <p>这一版不只读源码：把原站的 <code>src/agent</code> 原样搬进无头 Node 跑真循环（上游 64 个测试文件、1,303 个用例），另写 4 个剧本模型场景抓下完整 <code>SessionEvent</code> 日志，又在无头 Chrome 里把谷地工坊 rea 复刻按真人操作走完两轮——<strong>架构图、事件序列与截图都来自真跑</strong>。</p>
  </div>

  <div class="meta">
    <span>取证日期 <b>2026-12-17</b></span>
    <span>源码 <b>Stry233/PetitMaker @ v1.5.557（151004f）</b></span>
    <span>方法 <b>REA 7.0.0（源码向）+ 全量源码精读 + Chrome CDP 无头实跑 + vitest 无头实跑 + 字符串/元数据挖掘</b>（对象是 TypeScript 源码，非二进制，未用 Ghidra 12.2 headless）</span>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="n">12,718</div><div class="l">行 · <code>src/agent</code> 87 个文件（62 个 .ts 占 11,593 行）</div></div>
    <div class="kpi"><div class="n">39</div><div class="l">工具 · 23 个写工具 · 5 个 wide · 4 个仅父级（子代理 35）</div></div>
    <div class="kpi"><div class="n">20</div><div class="l">种 <code>SessionEvent</code> · append-only，重启不丢闸门与计划</div></div>
    <div class="kpi amber"><div class="n">1,303</div><div class="l">用例实跑 · 64 个测试文件：1,298 过 / 1 例超时单跑通过 / 4 skipped</div></div>
    <div class="kpi amber"><div class="n">4 + 9</div><div class="l">实跑场景 · 原环剧本 4 场（真 <code>SessionEvent</code> 日志）+ rea 真机 9 个操作段</div></div>
    <div class="kpi rose"><div class="n">11</div><div class="l">家 Provider · claude 走 Anthropic 原生，其余 10 家走 OpenAI 兼容</div></div>
  </div>

  <nav class="toc">
    <a href="#s00"><b>00</b>方法与取证路径</a>
    <a href="#s01"><b>01</b>架构总览（架构图）</a>
    <a href="#s02"><b>02</b>系统拓扑</a>
    <a href="#s03"><b>03</b>日志即状态</a>
    <a href="#s04"><b>04</b>一次 run 的时序</a>
    <a href="#s05"><b>05</b>工具分发表</a>
    <a href="#s06"><b>06</b>三档监督</a>
    <a href="#s07"><b>07</b>上下文与压缩</a>
    <a href="#s08"><b>08</b>提示词与技能</a>
    <a href="#s09"><b>09</b>模型接入</a>
    <a href="#s10"><b>10</b>子代理</a>
    <a href="#s11"><b>11</b>测试与评测</a>
    <a href="#s12"><b>12</b>实跑证据</a>
    <a href="#s13"><b>13</b>证据索引</a>
    <a href="#s14"><b>14</b>方法与局限</a>
    <a href="#sa"><b>A</b>rea 资产体检</a>
  </nav>
</header>
'''

# ---------- section 00 ----------
s00 = u'''<!-- ===================== 00 ===================== -->
<section class="sec" id="s00">
  <div class="sec-head">
    <div class="no">00</div>
    <h2>方法与取证路径：先跑起来，再下结论</h2>
    <div class="kicker">REA 7.0.0（源码向）· 5 路取证 · 2026-12-17</div>
  </div>

  <p>参考档案（E3 客户端逆向）走的路线是「REA 7.0.0 + Ghidra 12.2 headless + 字符串/元数据挖掘」。谷地工坊是浏览器端 TypeScript 工程，没有可反编译的二进制，所以本报告保留 <strong>REA 7.0.0</strong> 的证据口径（版本锚定、全量面清点、运行期状态取证、证据可复核），把 Ghidra 那一步换成两套「真跑」：原站 <code>src/agent</code> 在无头 Node 里跑真循环，本地 rea 复刻在无头 Chrome 里跑真流程。下面每个数字都能在 <code>docs/run/</code> 与 <code>docs/evidence/</code> 的文件里对上。</p>

  <div class="tbl-wrap">
  <table>
    <thead><tr><th>路径</th><th>做法</th><th>结果</th><th>产物</th></tr></thead>
    <tbody>
      <tr><td><b>A · 全量源码精读</b></td><td>逐文件读 <code>src/agent</code> 87 个文件、12,718 行；node 脚本做行数 / 字节 / 工具名 / provider id / 常量静态统计</td><td>20 种事件、39 工具、11 provider、13 技能与全部阈值出处</td><td>第 02–11 节 · <code>docs/evidence/analyze-petitmaker.js</code></td></tr>
      <tr><td><b>B · 上游原环测试实跑</b></td><td>上游仓 <code>npm ci</code> 后 <code>npx vitest run src/__tests__/agent</code>（jsdom 无头）</td><td>64 文件、1,303 用例：1,298 过、1 例 5s 超时（单文件重跑 7/7 过）、4 skipped（live 文件缺 API key，按设计跳过）；42.8s</td><td>12.1 节 · <code>docs/run/vitest-agent.txt</code></td></tr>
      <tr><td><b>C · 剧本模型跑真环</b></td><td>新增 <code>zz-rea-evidence.test.ts</code>，用 eval 的 scripted / played adapter 驱动真 <code>runJob</code> + 真 <code>createExecutor</code> + 真地图；4 个场景</td><td>4/4 通过：S1 完整一单 7 次模型请求、24 条事件、system prompt 31,920 字符；S2 两闸 skip / allow；S3 一次 network 重试；S4 两条收尾拦网</td><td><code>docs/evidence/s1–s4.json</code></td></tr>
      <tr><td><b>D · rea 复刻真机走查</b></td><td>Chrome headless + CDP 打开 <code>index.html</code>，按真人操作点按钮；两轮共 9 个操作段</td><td>全部走通；console 0 error、failed requests 0；截图 17 张</td><td>12.6 节 · <code>docs/run/</code></td></tr>
      <tr><td><b>E · 真模型链路尝试</b></td><td>上游 <code>contracts.live.test.ts</code> 指向本机 Ollama（OpenAI 兼容口 <code>127.0.0.1:11434/v1</code>），无云端 key</td><td><code>qwen2.5vl:3b</code>：0.2s 返回 400 does not support tools → incident；<code>qwen2.5:7b</code>：跑完 3 次工具调用、0 处落图 → 断言失败（模型能力不达标，环本身正常收单）</td><td>12.5 节</td></tr>
    </tbody>
  </table>
  </div>

  <div class="note"><p>边界说清楚：未使用云端付费模型（没有 key）；未改动上游任何源码，只新增一个测试文件与安装依赖；rea 复刻真机走查用的是复刻内置的本地规则规划器（0 token、离线），不是模型；真模型那一路单独记在 12.7，结论按实际输出写。</p></div>
</section>

'''

# ---------- section 01 with inline svg ----------
arch_svg = io.open(os.path.join(WS, "arch.svg"), encoding="utf-8").read()
arch_svg = re.sub(r'\s(width|height)="(1600|1118)"', '', arch_svg, count=2)

s01 = u'''<!-- ===================== 01 ===================== -->
<section class="sec" id="s01">
  <div class="sec-head">
    <div class="no">01</div>
    <h2>架构总览：一张图看全</h2>
    <div class="kicker">面板 → runner → runJob → 工具 → 日志 → 投影</div>
  </div>

  <p>图按「数据往哪流」排三列。左列是浏览器面板：输入框进，三张卡（订单 / 计划 / 回执）出，全部由 <code>deriveView</code> 投影；中列是运行核：<code>runner</code> 起一单，<code>runJob</code> 的 7 步循环调 <code>createExecutor</code> 分发 39 个工具、改世界，再把结果写回；右列是记录与安全：20 种 <code>SessionEvent</code> 的日志既是面板状态源也是模型上下文源，旁边是持久化 / 密钥 / 治理层与 11 家 provider。图底部两行对照：上排是原站 <code>src/agent</code> 的真实模块名，下排（点线）是谷地工坊 rea 复刻里对应的自写模块。</p>

  <div class="figure">
''' + arch_svg + u'''
    <div class="figcap">图 1 · 谷地工坊 Agent 架构总览（1600 × 1118 矢量图，源码见 <code>docs/figures/arch.svg</code>，PNG 版 <code>docs/figures/arch.png</code>）</div>
  </div>

  <div class="tbl-wrap">
  <table>
    <thead><tr><th>层</th><th>原站模块（src/agent）</th><th>rea 复刻对应（src/）</th><th>关键事实</th></tr></thead>
    <tbody>
      <tr><td>入口 / 面板</td><td><code>ui/agent</code> + <code>project-view.ts</code></td><td><code>panel.js</code> · <code>index.html</code></td><td>10 种 phase；三张卡：订单、计划（await / await-step）、回执（正面 / 背面）</td></tr>
      <tr><td>运行核</td><td><code>exec/runner.ts</code> → <code>core/loop.ts</code> → <code>exec/executor.ts</code></td><td><code>main.js</code> 状态机（对应 runner / runJob）</td><td>runJob 7 步；39 工具；默认 40 轮</td></tr>
      <tr><td>工具 / 世界</td><td><code>tools/tools.ts</code> · <code>serialize.ts</code></td><td><code>ops.js</code> · <code>world.js</code> · <code>render.js</code></td><td>23 写工具 / 5 wide；<code>REGION_CAP 45</code>；96×64 岛</td></tr>
      <tr><td>日志</td><td><code>core/log.ts</code> · <code>project-messages.ts</code></td><td><code>Panel.state</code> + <code>localStorage</code></td><td>20 种事件；日志即状态</td></tr>
      <tr><td>持久化 / 安全 / 治理</td><td><code>session/*</code> · <code>security/*</code> · <code>governor.ts</code> · <code>gates.ts</code> · <code>retry.ts</code></td><td><code>panel.js</code> 的闸门与撤回水位</td><td>三档监督；收尾三拦网；撤回水位 <code>undoIndex</code></td></tr>
      <tr><td>模型接入</td><td><code>providers/*</code>（11 家）</td><td><code>planner.js</code>（离线规则规划器，<code>provider: local</code>）</td><td>Claude 原生 + 10 家 OpenAI 兼容；rea 另有「接真模型」入口</td></tr>
    </tbody>
  </table>
  </div>
</section>

'''

# ---------- remapped old sections ----------
s02 = reno("01", "s02", "02")
s03 = reno("02", "s03", "03")
s04 = reno("03", "s04", "04")
s05 = reno("04", "s05", "05")
s06 = reno("05", "s06", "06")
s07 = reno("06", "s07", "07")
s08 = reno("07", "s08", "08")
s09 = reno("08", "s09", "09")
s10 = reno("09", "s10", "10")
s11 = reno("10", "s11", "11")
s13 = reno("12", "s13", "13")

# extra rows for 证据索引
s13 = s13.replace(
    "      <tr><td>密钥</td><td><code>security/key-storage.ts:1–5</code></td><td>vault 封装，无 vault 时 base64 可逆混淆</td></tr>",
    "      <tr><td>密钥</td><td><code>security/key-storage.ts:1–5</code></td><td>vault 封装，无 vault 时 base64 可逆混淆</td></tr>\n"
    "      <tr><td><b>实跑 · 原环测试</b></td><td><code>docs/run/vitest-agent.txt</code></td><td>64 文件 1,303 用例；1,298 过 / 1 超时单跑通过 / 4 skipped</td></tr>\n"
    "      <tr><td><b>实跑 · S1 完整一单</b></td><td><code>docs/evidence/s1-full-job.json</code> · <code>s1-events.json</code></td><td>24 条 SessionEvent、7 次模型请求、system prompt 31,920 字符</td></tr>\n"
    "      <tr><td><b>实跑 · S2–S4</b></td><td><code>docs/evidence/s2-strict-gates.json</code> · <code>s3-retry.json</code> · <code>s4-close-net.json</code></td><td>两闸 skip/allow · network 重试 · delivery + plan-close</td></tr>\n"
    "      <tr><td><b>实跑 · rea 真机</b></td><td><code>docs/run/run-log.json</code> · <code>run-log-2.json</code> · <code>*.png</code></td><td>两轮 9 个操作段，17 张截图，console 0 error</td></tr>\n"
    "      <tr><td><b>架构图</b></td><td><code>docs/figures/arch.svg</code> · <code>arch.png</code></td><td>1600 × 1118 · 三列 · 原站模块与 rea 复刻模块对照</td></tr>"
)

# ---------- images ----------
def b64img(name, caption, cls=""):
    path = os.path.join(WS, "thumbs", name + ".jpg")
    data = base64.b64encode(open(path, "rb").read()).decode("ascii")
    return ('<figure class="shot %s"><img alt="%s" src="data:image/jpeg;base64,%s"><figcaption>%s</figcaption></figure>'
            % (cls, caption, data, caption))

img_village = b64img("04-done-village", "P1 渔村：5 阶段全部完成，回执正面显示「3 实落格子 · 13 新增物品 · 5 步」")
img_receipt = b64img("05-receipt-back", "回执背面：可翻面，逐步列出「这次建了什么」，每步后跟「撤回这一步」")
img_edit = b64img("11d-edit-plan-done", "第二轮改计划：挪房子 + 删第 2 步后的 4 阶段计划与 13 处实落")
img_undo = b64img("13-after-undo-step", "回执背面「撤回这一步」：改动 13 → 10，结果 4 → 3，undoneList 记 1")
img_ops = b64img("09-ops-ledger", "运营台 Ops.metrics()：4 单全成、0 拒绝、avg 3 步、tokens 1023（本地规划器 cost 0）")

# ---------- section 12 ----------
s12 = u'''<!-- ===================== 12 ===================== -->
<section class="sec" id="s12">
  <div class="sec-head">
    <div class="no">12</div>
    <h2>实跑证据：原环 1,303 用例 + 4 个真事件场景 + rea 真机两轮</h2>
    <div class="kicker">docs/run · docs/evidence · Chrome CDP · vitest 5.0.0</div>
  </div>

  <p>上一版只有静态精读；这一版把三条路都真跑了一遍：<strong>B</strong> 上游原环测试套件、<strong>C</strong> 自写剧本模型场景（拿真事件日志）、<strong>D</strong> 谷地工坊 rea 复刻的真机走查，外加 <strong>E</strong> 本机 Ollama 的真模型尝试。下面按路径列原始结果，不做美化。</p>

  <h3>12.1 上游原环：64 个测试文件、1,303 个用例在无头 Node 里跑</h3>
  <div class="tbl-wrap">
  <table>
    <thead><tr><th>项</th><th>结果</th></tr></thead>
    <tbody>
      <tr><td>命令</td><td><code>npx vitest run src/__tests__/agent --reporter=dot</code>（上游 PetitMaker 仓库本地快照，Node 22.23.2，vitest 5.0.0，jsdom）</td></tr>
      <tr><td>范围</td><td>64 个测试文件（16,275 行，上游自带）</td></tr>
      <tr><td>用例结果</td><td><b>1,298 passed · 1 failed · 4 skipped</b>（合计 1,303）；耗时 42.78s</td></tr>
      <tr><td>那 1 个 failed</td><td><code>src/__tests__/agent/providers/endpoint-truth.test.ts</code>（5,000ms 超时，全量并行时抖动）；<b>单独重跑 7/7 passed</b></td></tr>
      <tr><td>那 4 个 skipped</td><td>2 个 live 测试文件（含 <code>contracts.live.test.ts</code>）缺 API key，按设计 skip</td></tr>
      <tr><td>折合</td><td><b>1,299 / 1,303 通过，4 skipped</b>；原环能在无头环境里整本跑起来</td></tr>
    </tbody>
  </table>
  </div>

  <h3>12.2 S1 完整一单：24 条真实 SessionEvent</h3>
  <p>自写测试 <code>zz-rea-evidence.test.ts</code>（新增在上游测试目录，不改任何源码）：订单「<strong>在广场北边修一座梯田，顶上放一个瞭望台。</strong>」，checkpoint 监督，剧本模型按真实协议发 tool call，走的是真 <code>runJob</code>、真 <code>createExecutor</code>、真地图。</p>
  <div class="kv">
    <div><b>7</b><span>次模型请求</span></div>
    <div><b>31,920</b><span>字符 system prompt（实时拼装）</span></div>
    <div><b>gate-6</b><span>唯一审批：scope=plan · answer=allow</span></div>
    <div><b>88 / 1</b><span>落地：cells / objects（deriveView vitals）</span></div>
  </div>
  <div class="tbl-wrap">
  <table>
    <thead><tr><th class="num">seq</th><th>kind</th><th>内容摘要（来自 s1-events.json）</th></tr></thead>
    <tbody>
      <tr><td class="num">1</td><td><code>order</code></td><td>订单「在广场北边修一座梯田，顶上放一个瞭望台。」+ mapContext</td></tr>
      <tr><td class="num">2</td><td><code>checkpoint</code></td><td>undoIndex 0 · label <code>job</code>（开工水位）</td></tr>
      <tr><td class="num">3</td><td><code>assistant</code></td><td>text「先看一眼广场北边的地形。」+ <code>tool:inspect_region</code></td></tr>
      <tr><td class="num">4</td><td><code>toolResult</code></td><td>a1 读图：11×10 区域格子图</td></tr>
      <tr><td class="num">5</td><td><code>assistant</code></td><td>text「地形平坦。三阶段：抬梯田 → 量形状 → 放瞭望台。」+ <code>tool:update_plan</code></td></tr>
      <tr><td class="num">6</td><td><code>gateAsked</code></td><td><b>gate-6 · scope=plan</b></td></tr>
      <tr><td class="num">7</td><td><code>gateAnswered</code></td><td><b>gate-6 · allow</b></td></tr>
      <tr><td class="num">8</td><td><code>plan</code></td><td>3 阶段，revision 1；第 3 阶段带 checkpoint 标记</td></tr>
      <tr><td class="num">9</td><td><code>toolResult</code></td><td>a2「Plan set.」</td></tr>
      <tr><td class="num">10</td><td><code>assistant</code></td><td>text「开始抬梯田。」+ <code>tool:paint_terrain</code></td></tr>
      <tr><td class="num">11</td><td><code>toolResult</code></td><td>a3「Painted mountain elev 2 on 88/88 requested cell(s).」</td></tr>
      <tr><td class="num">12</td><td><code>assistant</code></td><td>text + <code>tool:evaluate_map</code> + <code>tool:update_plan</code></td></tr>
      <tr><td class="num">13</td><td><code>toolResult</code></td><td>a4 质量分卡：OVERALL 2/10；connectivity 8/10（88 格孤立）</td></tr>
      <tr><td class="num">14</td><td><code>stage</code></td><td>stage 2 完成</td></tr>
      <tr><td class="num">15</td><td><code>toolResult</code></td><td>stage-2「Plan progress: 2/3 stages complete.」</td></tr>
      <tr><td class="num">16</td><td><code>checkpoint</code></td><td>undoIndex 0 · label <code>stage</code>（阶段水位）</td></tr>
      <tr><td class="num">17</td><td><code>assistant</code></td><td>text「顶层够放，离边退一格。」+ <code>tool:place_object</code></td></tr>
      <tr><td class="num">18</td><td><code>toolResult</code></td><td>a5「Placed … building-myhouse at (10,5) rot=0 elev=2」</td></tr>
      <tr><td class="num">19</td><td><code>assistant</code></td><td>text + <code>tool:update_plan</code> + <code>tool:suggest_reply</code></td></tr>
      <tr><td class="num">20</td><td><code>stage</code></td><td>stage 3 完成</td></tr>
      <tr><td class="num">21</td><td><code>toolResult</code></td><td>stage-3「Plan progress: 3/3 stages complete.」</td></tr>
      <tr><td class="num">22</td><td><code>toolResult</code></td><td>a6「Noted.」（suggest_reply）</td></tr>
      <tr><td class="num">23</td><td><code>assistant</code></td><td>text「梯田两级，瞭望台立在顶层。下层留白，之后可以修路上去。」stop=stop</td></tr>
      <tr><td class="num">24</td><td><code>jobEnd</code></td><td>outcome=done · summary 同 seq 23 · question=false · undoIndex 0</td></tr>
    </tbody>
  </table>
  </div>
  <p class="muted" style="font-size:13px">deriveView 的 vitals 落到 <b>cells 88、objects 1、reverts 0、jobs 1</b>；job 卡里有 6 个 op、1 个 ask、2 个 checkpoint。读图 → 计划 → 审批 → 施工 → 量图 → 收尾，每一步都在日志里留下对应事件，没有内存里的隐藏状态。</p>

  <h3>12.3 S2–S4：两闸、重试、收尾拦网各跑一遍</h3>
  <div class="tbl-wrap">
  <table>
    <thead><tr><th>场景</th><th>条件</th><th>真实事件序列（节选）</th><th>结果</th></tr></thead>
    <tbody>
      <tr><td><b>S2 两闸</b><br>strict 监督</td><td>订单「在广场西侧抬一块山体。」</td><td>seq3 gateAsked gate-3 → seq4 gateAnswered <b>skip</b>（<b>不写 toolResult、不执行</b>）→ 模型换 <code>c2</code> 再来 → seq6 gateAsked gate-6 → seq7 <b>allow</b> → seq8 checkpoint(job) → seq9 toolResult 落 <b>4 格</b></td><td>outcome done；3 次模型请求；vitals cells 4；只有 c2 的写被执行</td></tr>
      <tr><td><b>S3 重试</b><br>第一发 network</td><td>订单「量一下这座岛现在的情况。」</td><td>seq2 <b>retry{attempt:1, cls:'network', delayMs≈1900.4}</b> → 下一发成功 <code>evaluate_map</code> → 收尾 seq6 <b>systemNote delivery</b> → 重发最终文本 → seq8 jobEnd</td><td>outcome done；4 次模型请求；重试事件进日志、可回放</td></tr>
      <tr><td><b>S4 收尾拦网</b><br>零改动 + 计划未完</td><td>订单「在广场东侧种三棵树。」只排 plan、不写图</td><td>seq3 plan(2 阶段) → seq5 assistant「都弄好了。」→ seq6 <b>systemNote delivery</b> → 再收 → seq8 <b>systemNote plan-close</b> → 再收 → seq10 jobEnd</td><td>outcome done；4 次模型请求；<b>每条 note 各出现一次</b>，不重发</td></tr>
    </tbody>
  </table>
  </div>

  <h3>12.4 谷地工坊 rea 复刻：无头 Chrome 按真人操作跑两轮</h3>
  <p>Chrome headless + CDP 打开 <code>C:\\谷地工坊rea\\index.html</code>（file://，1440×900），每个动作都是点面板里真实的按钮、等状态机自己走完再读 <code>Panel.state</code>；两轮结束 <b>console 0 error、failed requests 0</b>。</p>
  <div class="tbl-wrap">
  <table>
    <thead><tr><th>操作段</th><th>输入 / 动作</th><th>盘上观测</th><th>判定</th></tr></thead>
    <tbody>
      <tr><td>P1 渔村</td><td>输入「在湾边建一座带木栈道的小渔村」→ await 批准 → 到阶段检查点 await-step → 继续批准</td><td>5 阶段，试算 17 处；实落 16 处（回执 tiles 3 · objects 13）；6 次 phase 迁移 thinking → await → building → await-step(stage 2) → building → done；派 3 个 helper 盖房、2 个 helper 种树，1 处被规则挡下</td><td>通过</td></tr>
      <tr><td>P2b 暂停 / 恢复</td><td>输入「给阿海盖一个家」→ building 中点暂停 → resume</td><td>暂停快照 paused 且保持 paused；恢复后走完 3 阶段，done 7 处改动</td><td>通过</td></tr>
      <tr><td>P3 改计划（规则）</td><td>「在岛北边种一片松林」→ 输入计划修改</td><td>dry 4 处；trace 追加「改计划 · 按规则改，现在 4 处」，但 plan 阶段未变——规则命中范围有限，如实记录</td><td>记录缺口</td></tr>
      <tr><td>P4 回执撤回（首轮）</td><td>正面直接找撤销按钮</td><td>返回 <code>no undo button</code>：撤销入口在回执背面，需先翻面</td><td>定位到设计</td></tr>
      <tr><td>P5 运营台</td><td>打开运营台读 <code>Ops.metrics()</code></td><td><code>{total:4, runs:4, rate:100, done:4, failed:0, refused:0, avg:3, cost:0, tokens:1023}</code></td><td>通过</td></tr>
      <tr><td>P6 刷新持久化</td><td>building 中 reload 页面 → 恢复</td><td>刷新后状态 <b>paused</b>（改为暂停待命）→ resume → done 16 处改动</td><td>通过</td></tr>
      <tr><td>R2-1 改计划两步</td><td>「把房子挪到西边，少盖一间」→「删掉第 2 步」</td><td>dry 17 → 16 → 13；trace「往西边挪 3 处，少 1 个房子，现在 16 处」「删掉第 2 阶段「铺设木栈道」，现在 13 处」；阶段变 4 个 [查看海岸线, 盖起房屋, 栽种松树, 沿栈道点灯]；批准后 await-step（stage 1）→ done 13 处</td><td>通过</td></tr>
      <tr><td>R2-2 回执背面「撤回这一步」</td><td>回执翻面 → 点第 4 步的「撤回这一步」</td><td>changeCount 13 → 10，results 4 → 3，undoneList 1；确认框「收回本次 3 步、共 10 处改动」</td><td>通过</td></tr>
      <tr><td>R2-3「撤回这一单」</td><td>点「撤回这一单」→ 确认撤回</td><td>undone=true，undoneList 4，changeCount 0；面板显示「已撤回 · 岛回到开工前」</td><td>通过</td></tr>
    </tbody>
  </table>
  </div>

  <div class="shots">
    ''' + img_village + u'''
    ''' + img_receipt + u'''
    ''' + img_edit + u'''
    ''' + img_undo + u'''
    ''' + img_ops + u'''
  </div>
  <p class="muted" style="font-size:12.5px">图 2–6 · 原始截图（1440×900 PNG）在 <code>docs/run/</code>：00-boot、03-building-stage、04-done-village、05-receipt-back、06-paused、07a/07b-plan-edit、09-ops-ledger、10-after-reload、11a–11d-edit-plan、12-receipt-back、13-after-undo-step、14-undo-confirm、15-after-undo-job，共 17 张。</p>

  <h3>12.5 真模型链路尝试：本机 Ollama 两家小模型</h3>
  <p>没有云端 API key，改用本机 Ollama 的 OpenAI 兼容口 <code>http://127.0.0.1:11434/v1</code> 跑上游的 <code>contracts.live.test.ts</code>（它走真 adapter、真 runJob、真工具）。两次结果都如实写：</p>
  <div class="tbl-wrap">
  <table>
    <thead><tr><th>模型</th><th>跑法</th><th>实际输出</th><th>怎么读</th></tr></thead>
    <tbody>
      <tr><td><code>qwen2.5vl:3b</code></td><td>同一 live 测试</td><td>228ms：HTTP 400 <code>does not support tools</code> → 环记 <code>incident</code> 收单</td><td>模型不支持 tool calling；链路把 400 判成终止类 incident，不重试</td></tr>
      <tr><td><code>qwen2.5:7b</code></td><td><code>AGENT_LIVE_TURNS=8</code>，超时 360s，跑 226.1s</td><td><code>[live] … done in 3 ops (0 cells, 0 objects, 0 reverts)</code>；随后断言 <code>the job wrote something to the map</code> 失败（0 not &gt; 0）</td><td>真模型把循环跑完并正常收单（<code>jobEnd</code>），但 3 次工具调用没把参数用对、没有一处落图——<b>环本身是通的，7B 模型写图能力不达标</b>；要拿到有效写图结果需要更强的模型（需云端 key），本轮没做</td></tr>
    </tbody>
  </table>
  </div>
</section>

'''

# ---------- section 14 ----------
s14 = u'''<!-- ===================== 14 ===================== -->
<section class="sec" id="s14">
  <div class="sec-head">
    <div class="no">14</div>
    <h2>方法与局限</h2>
    <div class="kicker">read-only 源码 · 实跑取证 · 2026-12-17</div>
  </div>

  <ul class="plain">
    <li><strong>方法口径</strong>：REA 7.0.0（源码向）+ 全量源码精读 + vitest 无头实跑 + Chrome CDP 无头实跑 + 字符串 / 元数据挖掘（行数、字节、工具名、provider id、常量）。对象是 TypeScript 源码，<strong>没有二进制，也没用 Ghidra 12.2 headless</strong>。</li>
    <li><strong>行号与字节数</strong>来自本地快照 <code>Stry233/PetitMaker</code> v1.5.557（commit 151004f）；上游更新后会漂。</li>
    <li><strong>上游测试</strong>全量跑时 1 例（<code>endpoint-truth.test.ts</code>）5s 超时，单文件重跑 7/7 通过；4 例 skipped 是 live 文件缺 API key。折合 1,299 / 1,303。</li>
    <li><strong>真模型只测了本机 Ollama 的 <code>qwen2.5vl:3b</code> 与 <code>qwen2.5:7b</code></strong>，没有云端大模型结果；7b 没能产出有效写图调用，这是模型能力结论，不是环的缺陷。</li>
    <li><strong>rea 复刻的真机走查</strong>用复刻内置的离线规则规划器（0 token、cost 0），验证的是状态机、闸门、回执、撤回与持久化，不代表模型效果。</li>
    <li><strong>架构图下排的 rea 映射</strong>是人工对照（自写模块按职责对应到原站模块），不是逐行等价。</li>
    <li><strong>没覆盖</strong>：<code>ui/agent</code> 面板的渲染细节、i18n 与界面层其余源码；这些不在 <code>src/agent</code> 统计口径内。</li>
  </ul>
</section>

'''

# ---------- appendix A ----------
sa = u'''<!-- ===================== A ===================== -->
<section class="sec" id="sa">
  <div class="sec-head">
    <div class="no">A</div>
    <h2>附录：rea 复刻与资产体检（2026-12-17）</h2>
    <div class="kicker">C:\\谷地工坊rea · github.com/LiliLIN0324/petitmaker-rea</div>
  </div>

  <div class="tbl-wrap">
  <table>
    <thead><tr><th>项</th><th>现状</th></tr></thead>
    <tbody>
      <tr><td>仓库 / 线上</td><td><code>github.com/LiliLIN0324/petitmaker-rea</code>（public，默认分支 <code>main</code>）· <code>https://lililin0324.github.io/petitmaker-rea/</code></td></tr>
      <tr><td>复刻形态</td><td>单文件 HTML：<code>index.html</code> ≡ <code>谷地工坊-Agent复刻.html</code>；<code>build.mjs</code> 由 <code>src/</code>（index.html / main.js / panel.js / intent.js / planner.js / ops.js / world.js / render.js / styles.css）拼出；无 package.json，离线可开</td></tr>
      <tr><td>本报告的资产</td><td><code>docs/petitmaker-agent-rea-2026-12-17.html</code>（本报告）· <code>docs/figures/arch.svg</code> / <code>arch.png</code> · <code>docs/run/</code>（17 张真机截图 + run-log）· <code>docs/evidence/</code>（vitest 输出 + s1–s4 证据 JSON + 自写证据测试）</td></tr>
      <tr><td>对照规格</td><td>原站公开规格 <code>docs/spec/assistant.md</code> 的 ASST-01 ~ ASST-48；<code>docs/VERIFY.md</code> 走查 83 条；<code>docs/GAPS.md</code> 记剩余缺口</td></tr>
      <tr><td>还差的（GAPS）</td><td>ASST-27/28 OAuth 登录没做 · 全站 i18n 未做（只有工具条与提示双语）· ASST-40 瀑布（内容域）· 家具贴图未做 · 星球 / 街区级城市规划只做规则网格版</td></tr>
      <tr><td>本轮已跑通</td><td>渔村 5 阶段 + 阶段检查点 · 暂停 / 恢复 · 改计划（规则命中与缺口各记一条）· 回执翻面 · 撤回一步 · 撤回一单 · 运营台指标 · 刷新持久化（12.4 节）</td></tr>
      <tr><td>git 记录</td><td>报告 v1 提交 <code>a972136</code> 已推 <code>origin/main</code>；本轮 v2 与本报告资产（docs/run、docs/evidence、docs/figures）同批普通 push 到 main（不 force、不 tag、不部署）</td></tr>
    </tbody>
  </table>
  </div>

  <div class="note"><p><strong>结论：</strong>rea 复刻（<code>C:\\谷地工坊rea</code>）完整可开、可跑、已上线；本报告与 17 张截图、5 份证据 JSON、架构图一并进 <code>docs/</code>，供复核。</p></div>
</section>

'''

# ---------- footer ----------
footer = u'''<footer>
  谷地工坊 · Agent 逆向架构报告 · 档案 GG-AGENT-20261217 · 2026-12-17 · 源码 Stry233/PetitMaker v1.5.557（151004f）· docs/petitmaker-agent-rea-2026-12-17.html
</footer>

</div>
</body>
</html>
'''

out = head + hero + "\n" + s00 + s01 + s02 + s03 + s04 + s05 + s06 + s07 + s08 + s09 + s10 + s11 + s12 + s13 + s14 + sa + footer

# sanity checks
bad = [w for w in ("幕景", "Scendance", "scendance") if w in out]
print("bad words:", bad)
print("len:", len(out))
io.open(TMP, "w", encoding="utf-8", newline="\n").write(out)
print("written", TMP)