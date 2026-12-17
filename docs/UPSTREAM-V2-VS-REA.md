# 上游 PetitMaker v2.5.882 实跑与 Agent 对照（rea 的猜测 vs 源码实际）

> 2026-12-17。基线：本仓库 rea 复刻基于 2026-10-04 的 v1.5.557 快照，报告 v1–v3 也写的是 v1.5.557。
> 这次把上游拉到本机 `C:\幕景\upstream-references\PetitMaker`，切到 `main` @ `b334d02`（tag / Release `v2.5.882`，2026-12-16），跑通后逐项对账。
> 对账结论也写进了报告第 16 节（`docs/petitmaker-agent-rea-2026-12-17.html`）。

## 1. 本机实跑记录

| 步骤 | 做法 | 结果 |
|---|---|---|
| 拉取 | 既有 clone 从 detached `4e120e5`（v1.5.557）`git fetch --depth 1 origin main` → `checkout -B main FETCH_HEAD` | `b334d02` v2.5.882；跨版本 diff 8,053 files，+471,169 / −650,337 行 |
| 安装 | Node v26.2.0（`C:\Program Files\nodejs\node.exe`，package.json engines 要求 ≥24；系统默认 node 22 不够）；`npm ci --ignore-scripts`，registry npmmirror | 514 包装完，约 9 分钟 |
| Agent 单测 | `npm run test:run -- src/__tests__/agent`（跑两遍，133s / 140s） | Test Files 2 failed \| 70 passed (72)；Tests **2 failed \| 1208 passed (1210)** |
| 失败归因 | `exec/runner.test.ts:1098`、`exec/delegate.test.ts:428` 期望英文 `Drawing an area`，实得 `帮手：绘制区域`；根因本机 `navigator.language=zh-CN` → `platform/storage/prefs.ts:18 browserLocale()` → store locale=zh，而 `translate()` 读 store locale（设 `LANG` 对 Node 26 的 `navigator.language` 无效） | 环境 locale 问题，不是逻辑失败；英文 CI 应过 |
| dev server | `npm run dev -- --port 5199 --strictPort --host 127.0.0.1` | `http://127.0.0.1:5199/` HTTP 200，VITE v8.3.8，待机中 |
| 首页走查 | 无头 Chrome 打开：title `PetitMaker - Petit Planet Map Editor & Planet Planner`，lang `zh-CN` | 0 console error / 0 failed 请求；欢迎弹窗「欢迎使用谷地工坊…跳过 下一步」；工具条：物品 / 路面 / 山体 / 水体 / 蓝图 / 生成 / 智能体 / 保存与分享 / 打开菜单 / 图层 |
| 智能体面板文案 | 无头点「跳过」→「智能体」 | 「智能体 · 尚未连接 · 连接服务商后，你可以这样向智能体发送指令…」；入口三选：**登录 OpenRouter / 使用 API 密钥 / 连接外部智能体**；起始地形「从原有地形开始 / 从平地开始」 |
| 构建 | `npm run build`（`tsc -p tsconfig.json && npm run build:web`：tsc + vite build + build-legal-pages） | **exit 0**，耗时 255.6s；dist 825 files + legal pages + sitemap/robots，产物约 **1.85 GB**（models 分包单文件数 MB 级，vite 提示 chunk > 500 kB）；检查后已清掉 dist 释放磁盘 |

## 2. Agent 体量与结构：v1.5.557 → v2.5.882

| 指标 | 报告基线（v1.5.557） | 上游现版（v2.5.882） |
|---|---|---|
| `src/agent` 文件 / 行 | 87 文件 / 12,718 行（62 个 `.ts` 占 11,593 行） | **187 文件 / 27,270 行**（163 个 `.ts` 占 26,189 行；23 个 `.md` 450 行；1 个 `.json` 631 行） |
| 工具数 | 39（23 写 · 5 wide · 4 仅父级，子代理 35） | **45**（access：`read` 19 / `write` 24 / `wide` 2：`delegate_task`、`clear_area`） |
| 模型在 wire 上看到的工具 | 39 个 schema 按执行深度删减 | **lead 只看到 11 个**：`run_script`、`update_plan`、`ask_user`、`suggest_reply`、`list_skills`、`load_skill`、`delegate_task`、`list_app_actions`、`run_app_action`、`undo`、`redo`。`district` 4 个（`run_script`/`update_plan`/`list_skills`/`load_skill`），`helper` 3 个（`run_script`/`list_skills`/`load_skill`）。其余 34 个地图工具全部改在 `run_script` 里以 `tools.<name>()` 或 kit 函数调用 |
| 新增工具（相对 v1.5.557） | — | `draw_area`、`carve_river`、`sculpt_terrace`、`sculpt_wall`、`sink_pool`、`raise_platform`、`copy_area`、`replace_objects`、`mirror_area`、`place_set`、`check_build`、`clear_area`、`find_speckle`、`find_bridge_sites`、`find_ramp_sites`、`build_road`、`lay_route`、`ask_user`、`suggest_reply`、`run_script` 等（以 `tools/names.ts` 的 `TOOL_NAMES` 为准） |
| SessionEvent kind | 20 种 | **23 种**：order / assistant / toolResult / steer / steerRecalled / steerDelivered / gateAsked / gateAnswered / noteRefused / plan / stage / checkpoint / pauseRequested / paused / resumed / systemNote / retry / compaction / incident / replySuggested / jobEnd / rewound / annotationsLayer |
| 监督档 | strict / checkpoint / yolo | 仍是 strict / checkpoint / yolo，规则重写（见 §3） |
| GateAnswer | `allow \| allow-always \| skip \| words` | **`allow \| allow-rest \| allow-always \| skip \| words`**；`allow-always` 注释为旧日志遗留、不再写入 |
| GateScope | tool / plan | `tool / plan / ask`（新增 `ask`：模型主动反问，带 `quickAnswers`） |
| 子代理 | helper 一个角色 | **helper + district 两级**：helper 18 个工具（无 undo）；district lead 24 个（helper 18 + 注解 3 + `update_plan` + `mirror_area`/`copy_area`）；`helpersAtOnce = 4`；同回合派的 helper 并发，一轮耗时约等于最慢那个 |
| 回合预算 | 40（子代理 20） | `MAX_TURNS_DEFAULT = 40`、`SUBAGENT_MAX_TURNS = 20`、`BUDGET_WARN_AT = 5`；review beat 要 ≥3 次落地写且剩 ≥6 回合 |
| 上下文压缩 | compaction event = assistant 写的 recaps | 同思路；`COMPACTION_RESERVE = 16000` tokens，`KEEP_RECENT = 8000` tokens；压不下去变 incident 而不是重试循环 |
| 技能（skills/） | 13 | 10 个 md playbook：build-from-plan、figure-landscape、furnishing、layout-patterns、neighbors、plan-island、plan-on-map、pro-terraforming、region-kinds、terrain-shaping |
| 提示词（prompts/） | — | 14 个 md，`01-identity.md` 硬规则「用户用什么语言打字就用什么语言思考/回复」；`07-trust.md` 指令/数据边界；system prompt 由 live `RuleRegistry.getRules()` + 目录重建，静态按会话缓存给 Anthropic `cache_control` |
| Provider | 11 | **12**：claude、openai、deepseek、gemini、openrouter、zhipu、qwen、moonshot、doubao、perplexity、modelscope、custom；适配器按 dialect 分 `providers/anthropic.ts` 与 `providers/openai.ts`（含 `openai-responses.ts`、`chat-reasoning.ts`），SDK 首次请求才动态加载 |
| 登录 | 仅 API 密钥 | + **OpenRouter 登录**：`providers/sign-in.ts`（PKCE challenge/state、$5 上限、30 天 key）、`connection/sign-in-round.ts`、站点 `edge/sign-in.js` 做换 key 的服务端交换 |
| i18n | — | 9 语：en / fr / id / ja / ko / ru / th / vi / zh，各一份主表（127–218 KB）+ 本地化 help 文档 |
| 脚本沙箱 | 无 | `tools/script/` 12 文件，QuickJS WASM（`quickjs-emscripten-core` + `@jitl/quickjs-wasmfile-release-sync`），`membrane.ts` 602 行，`prompts/14-script.md` 30.8 KB |
| 外部智能体 | 无 | MCP：`scripts/mcp/` 10 文件，`server-core.mts:createMcpServer`、`file.mts`（文件模式）、`live.mts`（本机 MCP ↔ 打开着的页面，npm 包 `petitmaker-mcp`）；页面 `exec/live-link.ts` 只朝本机 loopback HTTP 发请求，配对码双端证明，`exec/runner.ts:outside` + `exec/outside-seat.ts` 把外部调用者安置成面板里的一单（受同一监督档、区域约束、可整单撤回）；`seatTaken` 在 app 内 job 占着地图时拒绝外部调用 |
| 其它产品面（README 中文） | — | 绘制自己的星球、分享图片直接导入、把规划图变成插画、生成器建图、多星球（`state/.../planet-session.ts`、`planet-canvas.ts`、commands `planets.*`） |

## 3. 三处最关键的机制变化

### 3.1 从「模型逐次发 JSON 工具调用」改成「模型写一份 JS 脚本」
- `core/loop/loop.ts:runJob` 仍然「日志即状态」，但 wire 上的 lead 工具只有 11 个；真正改地图的在 `run_script` 里。
- `prompts/14-script.md` 写明：脚本是「函数体」，无 await / import；`S` 在同一个 job 的多次 run 之间持久；坐标、尺寸、合法性由脚本和地图算，**不让模型在脑中算**（「Never work out or check a coordinate, a size, a count or a load in your thoughts」）。
- kit 里是一组语义化「pieces」：`lake(r)`、`stop(r)`、`home(r,id)`、`cascade(r)`、`court(r)`、`cross(r)`、`approach()`、`road(r)`、`terrace()`、`pond()`、`hedge()`、`plaza()`、`mere()`、`parts(r,n)`、`site()`、`paths()`、`furnish()`、`grove()`、`centred()`、`pair()`、`flank()`、`stand()` 等；`look(r)` / `view(r)` / `check(r)` 是读图与验收。
- 读和写可以放在同一段脚本里（先 `fits()` / `sites()` 再 `put()`），一次 run 干完；单次工具调用仍归成一个 undo step，崩溃或 region-lock 违例整次回滚（`docs/ARCHITECTURE.md:1441-1455`）。

### 3.2 审批：`allow-rest` 取代会话级 `allow-always`
- `core/loop/input/gates.ts`：`shouldGate(level, oversight, restApproved)`：`always` 永远问；`restApproved` / `none` / `yolo` 不问；`strict` 全问；`checkpoint` 只问 `wide`。
- `shouldGatePlan`：除 yolo 外都等批准，除非已 restApproved。
- `offersRest`：只有 `scope === 'tool'`、`oversight === 'strict'` 且 `level !== 'always'` 时才提供「本单余下全放行」。
- `answerGate` 遇到 `approvesRest` 的答案，会把当前 job 里仍 open 的 gate 一并回答（`keepsOwn` 除外：不提供 rest 的 tool gate 保留自己的答案）。
- `helperOversight`：checkpoint 下 helper 直接按 yolo 跑（lead 的 hand-over 批准覆盖它在自己区域里的 plan 与 wide 调用）；strict 下 helper 跟 lead 一样问，直到 lead 的 rest 被批准。
- `mayAsk`：除 yolo 外都允许模型用 `ask_user` 反问（每单一次、首次编辑前）。
- App 动作：`tools/defs/app-actions.ts` 按命令 effect 定 gate：`answer→none`、`change→write`、`outward→wide`；`discardsHistory` 的命令（如 `planets.switch`）一律 `always`。所以 checkpoint 下仍会问的是：两个 wide 工具（`delegate_task` / `clear_area`）、`plan` 的批准、`outward` 级动作（如 `blueprints.export`）。

### 3.3 编排提示词：先画计划、再派工
- 大单先 `load_skill plan-on-map` / `plan-island`，用 `set_annotation`（zone / route / chip）把计划画在地图上，再 `update_plan` 按 zone 编号立阶段；**提交 plan 就是让用户批准这张图**。
- `09-workflow.md`：一个地方约三次 run（探底、整建、修正）；同一回合把 ≥3 个地方打包给 helper 并发（最多 4 个），只有 1–2 个就自己建；helper 的 brief 不给计数、尺寸、间距、坐标。
- 提示词明确：不要为了凑 review 制造缺陷，不要追 score；每轮结果行说清什么落地、什么被跳过。

## 4. 对账表：rea 当时怎么猜 → 上游实际

| # | rea 当时的口径（README / GAPS / 旧报告） | 上游 v2.5.882 实际 | 判定 |
|---|---|---|---|
| 1 | OAuth 登录（ASST-27/28）「没做；要注册 OAuth 应用、走 PKCE 回调，单文件页面无法自洽完成」 | 做了 OpenRouter 登录：页面做 PKCE challenge/state，站点 `edge/sign-in.js` 做 code→key 的交换；key 有 $5 上限 / 30 天期限 | **猜偏一半**：PKCE 前端能起，只是换 key 要一个很小的边缘函数；不是「不可能」 |
| 2 | 真模型只走 OpenAI 兼容 `/chat/completions`，没适配 Anthropic / Gemini 原生协议，没做 OAuth | 12 家 provider，SDK 适配器分 anthropic 与 openai（含 Responses / reasoning 变体），按 `QUIRKS` 表分方言；OpenRouter 登录已上 | 缺的是大工程但路线已铺好，不是协议不可做 |
| 3 | 全站 i18n「没做（骨架双语）」；GAPS 建议顺序第 2 | 9 语完整主表 + 9 语 help 文档（en/fr/id/ja/ko/ru/th/vi/zh） | **确实是大工程，但上游已做**，非不做 |
| 4 | 瀑布规则「内容域不做」；本版地形没有瀑布规则 | 有：`src/rules/terrain/waterfall-uniformity.ts`、`water-containment.ts`（rules/core/tools 里 78 处 waterfall）；agent 侧有 `carve_river` 工具、kit 的 `fall()`、`cascade()` 整块、`sink_pool` / `raise_platform` | **判错了**：瀑布是地图规则的一部分，不是内容域；而且 v2 把它做成 piece 级能力 |
| 5 | 街区级城市规划「只做规则网格，依赖原站地块与派单系统」 | 有 `plan-on-map` / `plan-island` 两个 playbook + 地图注解（zone/route/chip）画计划 + `update_plan` 文件 + `district` lead 角色（可 `set_annotation` / `update_plan` / `mirror_area` / `copy_area`，再派 helper） | **不是看不见的派单系统**，而是「注解 = 计划 + plan 文件 = 批准 + district/helper = 派工」这套显式结构；rea 当时猜成了依赖某个未见的服务端模块 |
| 6 | 分身「同一页面并行队列，不是真多进程，颗粒到一格；lead 是两级结构但 lead 不能单独下指令」 | helper 是真的独立子任务：从对话 fork、独立 turn 预算 20、自己的工具子集 18 个（没有 undo、没有写计划/注解）；district lead 是 fresh 的独立子任务（只有 brief，会自己 plan-on-map）；同回合最多 4 个并发；一轮耗时=最慢 helper | **「非多进程」猜对了**（都在同一页面事件循环里跑 turn），但低估成「按格切的队列」；实际是独立上下文 + 独立工具面 + 独立监督 |
| 7 | 监督档「严格档每次问；检查点只问不好收回的导出」 | strict 全问，但给 `allow-rest` 一次放行本单余下；checkpoint 问 wide 级（`delegate_task`、`clear_area`）、plan、outward 级 App 动作（如 `blueprints.export`）；`discardsHistory` 动作（`planets.switch`）在**所有**档都问；helper 在 checkpoint 下不问 | 方向对（三档 + 检查点只卡少数），细节粗：wide 工具和 plan 也卡，不只是导出 |
| 8 | （旧报告 / rea）`allow-always` 会话级：`hasAllowAlways` 扫整本日志，只要出过一次就全放行 | v2 改写为 `allow-rest`：只管**当前 job**；`allow-always` 只是读旧日志的遗留值，不再写入；`callApproved` 仍只认该 callId 自己那条 gate 的 `allow` | 对 v1.5.557 没错；**照旧实现就落后一版**，rea 的会话级放行口径要改 |
| 9 | 地图「一座固定种子 20261209 岛，没有多地图工作台」 | 多星球：planet-session、planet-canvas、`planets.switch` 等命令；README 中文有「绘制自己的星球 / 分享图片直接导入 / 用生成器创建地图」 | 当时确实没做；上游现在有 |
| 10 | 模型每轮发 JSON 工具调用，全部 39 个 schema 直接给模型；按 ASST 规格猜「逐步加格、计划卡逐步执行」 | **变了形态**：lead wire 只见 11 个工具，地图操作全在 `run_script` 的 JS 脚本里；kit 是语义化 pieces；「模型只决定用哪块积木、放哪、朝哪」，算术与合法性外包给脚本和地图 | **没猜到**：这是 v2 最大结构变化；旧报告对 v1.5.557 的描述仍准确 |
| 11 | 提示词/规格给人的印象是「模型能力不够所以要简化规则规划器」 | `09-workflow.md` 明文禁止在脑中算坐标/尺寸/数量/读图后不预测拒绝；「Never draft a script in your thoughts first」；读、写、`check`、`view` 都在同一次 run 里完成 | 对 rea 的启发：原站不是「模型算不准所以简化」，而是把算术和规则外包给代码与地图，模型只管意图与选件 |
| 12 | 子代理/审批：「lead 不能单独下指令」「检查点只问导出」等按 v1.5 结论 | 新增 `ask_user`（GateScope=`ask`，每单一次、首次编辑前、quickAnswers）、`suggest_reply`（同回合建议一句回复）、`draft plan` systemNote、`annotationsLayer` 事件、`rewound`、`steerRecalled`/`steerDelivered`、`noteRefused` | 新交互面：反问、建议回复、画在图层上的计划、回退 |

## 5. 被证实的猜测（没白猜）

- **日志即状态**：`docs/ARCHITECTURE.md:1443` 仍是一句「the log is the state, and everything else is a projection of it」；`project-view`（面板）与 `project-messages`（发给模型的上下文）读同一本日志。
- **BYOK 浏览器直连**：无自有模型后端；SDK 首次请求才加载。
- **同一套规则 + 同一条 undo 管线**：agent 的写调用与手动编辑走同一个 `CommandExecutor`，单次工具调用成一个 undo step；pre-command 拒绝带规则证据，post-stroke 只回滚到合法所需（合法前缀可保留），崩溃/越界整次回滚。
- **三档监督 + 计划要批准**，且导出类动作在检查点档仍会问。
- **同一时间一单占地图**：外部 MCP 调用者在 app 内 job 运行时被 `seatTaken` 拒绝。
- **子代理不是多进程**：都是 runner 在页面事件循环里驱动的 turn。
- **体积感**：agent 单测 1,210 例，v2 更重（1208 通过，2 例 locale 环境失败）。

## 6. 如果 rea 要往 v2.5.882 对齐，建议顺序

- **P0（低成本，口径先对齐）**：`allow-rest` 本单放行替代会话级 `allow-always`；checkpoint 档规则按 `shouldGate` 对齐（wide + plan + outward），`discardsHistory` 动作永远问；helperOversight 口径（strict 问 / checkpoint 不问）。
- **P1（补能力）**：plan 注解（zone/route/chip）画在地图上 + `update_plan` 文件即批准；瀑布规则与 `carve_river`/`fall`/`cascade`；Anthropic 协议 + OpenRouter PKCE 登录（要一个小 edge 交换）；多地图/换星球。
- **P2（核心差距）**：脚本化编排——让模型写受限 JS/宏，页面在沙箱里执行 kit（QuickJS 太重，可先做 worker + 受限 API）；`district` lead + helper fork 的子任务。
- **P3**：MCP 外部智能体接入（本机 loopback 配对）、9 语 i18n、模型目录与视觉探针。

## 7. 出处索引（均在 `C:\幕景\upstream-references\PetitMaker`，b334d02）

- `docs/ARCHITECTURE.md:1441-1455`（The Agent Harness）
- `src/agent/core/types.ts`（SessionEvent 23 种、OVERSIGHTS、GateAnswer、ToolAccess、JobOutcome/StopCause）
- `src/agent/tools/registry.ts`（TOOLS 45、LEAD_WIRE/DISTRICT_WIRE/HELPER_WIRE、HELPER_TOOLS、scriptReach、offeredBy/hostTools）
- `src/agent/core/loop/input/gates.ts`（shouldGate / shouldGatePlan / helperOversight / offersRest / answerGate）
- `src/agent/core/loop/job/governor.ts`（MAX_TURNS_DEFAULT=40、SUBAGENT_MAX_TURNS=20、review beat 阈值）
- `src/agent/core/loop/request/compaction.ts`（COMPACTION_RESERVE=16000、KEEP_RECENT=8000）
- `src/agent/prompts/01-identity.md`、`07-trust.md`、`09-workflow.md`、`12-place-builder.md`、`13-district-lead.md`、`14-script.md`
- `src/agent/providers/defaults.ts`（PROVIDER_IDS 12）、`connect.ts`、`sign-in.ts`、`connection/sign-in-round.ts`
- `src/agent/exec/outside-seat.ts`、`exec/tool-host.ts`、`scripts/mcp/server-core.mts` / `file.mts` / `live.mts`
- `src/agent/tools/defs/app-actions.ts`（EFFECT_GATE / gateOf）、`src/editor/commands/*`（`outward` 命令、`planets.switch`）
- `src/rules/terrain/waterfall-uniformity.ts`、`water-containment.ts`
- `src/i18n/locales/*.ts`（9 语）
- 本机实跑输出：`%TEMP%\upstream-agent-tests.txt`、`%TEMP%\upstream-dev.log`、`%TEMP%\upstream-build.log`
---

## 附：v2.5.882 本机真机实跑（2026-12-17，OpenRouter 真模型）

- 环境：本机上游 `C:\幕景\upstream-references\PetitMaker`（main @ b334d02，tag v2.5.882，Node v26.2.0），`npm run dev -- --port 5199`；无头 Chrome 1440×900（CDP）走真 UI：跳过欢迎 → 开始建造 → 智能体 → 使用 API 密钥（自动识别 OpenRouter）→ 选择模型 → 监督方式「关键节点」→ 完成 → 发订单。
- 模型：`deepseek/deepseek-v4.1-flash-1214`（OpenRouter，$0.03/$0.46 per M）。为什么不是 Claude/GPT/Qwen：本机所在地调 anthropic/openai/google 返回 403「This model is not available in your region」（页面显示「密钥被拒绝」）；Qwen3.8 Max Prime 因账号余额约 $0.03 撑不起 65536 max_tokens 预授权返回 402（页面显示「余额不足」）。此前用 `z-ai/glm-5.3:free` 试同一单，第 1 轮思考到 2:34 仍在校对地图图例、页面随后无响应未跑完（`docs/run/live-2026-12-17/glm-free-thinking.png`）。
- 订单：「在地图中间建一个小广场，中间放一座喷泉，四角种几棵树」。
- 结果：页面「已完成」；任务记录「5 轮、4 步」；1:58（18:01:15 下单 → 18:03:18 完成）；374 处改动、374 个物品、1 步失败（第一段 run_script 的 centred() 抛错，已落地的 7 个写入被整段回滚，改脚本重发成功）；全程 0 次审批闸（模型没调 update_plan、没碰 wide 工具）。
- 结论：真机坐实了 v2.5 的三个核心机制——模型写 run_script 编排语义积木（court/centred）、同一 undo step 的整段回滚、checkpoint 只拦声明触点（plan/wide/outward）；代价是第 1 轮推理 53 秒。
- 证据：`docs/run/live-2026-12-17/`（1-connected.png、4b-record.png、4-done.png、5-3d.png、7-clean.png、glm-free-thinking.png、run-log-clean.txt）。
