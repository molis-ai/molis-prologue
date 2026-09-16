# 工具身份与模型协议名称往返

日期：2026-09-12。状态：Accepted；Main 已完成独立验收、范围审查、集成与原 SDK 构建。消费方是 Flyleaf 当前 [Skill/MCP 本项](/Users/yijunwang/code/flyleaf/specs/flyleaf-v01/work-items/skill-mcp/spec.md)。本刀达到 SDK 协议边界功能可用，真实 Provider / WebView 由消费方完成门验证，不把受控模型当成真实模型。

## 目标与证据

MCP 工具能经内置 OpenAI-compatible / Anthropic-compatible 协议被模型选择，并回到原 SDK 工具、同一权限与副作用链；同一 Run 的后续模型回合不丢工具身份；重启后工具事件账保持规范身份，续聊仍按已有合同恢复双方文本。

Main 通过公开 Runtime 连接真实 Node Host/stdio 服务、adopt 工具并 startAgentRun，捕获生产请求体：两种协议均发送 `mcp:wire/wait`，包含 Provider 不允许的冒号和斜杠。完整名称/历史验收同样失败，未向真实 Provider 发送此请求。证据在 `/private/tmp/flyleaf-skill-mcp-preflight/mcp-model-wire-{before,acceptance-before}.log`。依据为 [OpenAI Chat API](https://platform.openai.com/docs/api-reference/chat/create)、[Claude 工具定义](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools) 和 [现有协议需求](../product/requirements/kernel/model/protocol.md)。

调用链：`App → startAgentRun / Session → model.prepareWire → 选定的 ProtocolAdapter → Host → Provider`；返回时先由同一请求的名称映射还原，再进入既有 Tool/Agent 门。Model 拥有协议翻译，MCP/Tool 保持内部身份、连接归属和版本，Session 只保存规范事件，Flyleaf 不为命名另建工具目录或执行入口。

## 冻结行为与最小窄口

- 保留 SDK 原工具名、MCP 连接名、shapeFingerprint、角色名单、允许名单、Approval、Effect 和 Session 事件中的名称。只翻译线上协议中的工具名位置，绝不修改调用方对象。
- `ProtocolAdapter` 增加可选 `mapToolNames(names: readonly string[]): ReadonlyMap<string, string>`，返回规范名到线上名的只读映射。该口只负责名字，不允许变换任意消息或参数。未提供时维持现有行为；两个内置适配器显式提供，即使自定义适配器使用相同 protocol 字符串，也不能强制给它套入内置格式。
- `prepareWire` 从当前 tools 及 transcript 中的工具名得到实际名称集合，按请求创建一次映射；工具声明、历史 assistant-tools / tool-result 与本次 parser 返回共用它。映射不落盘、不全局缓存、不改变已运行 Session。buildBody / createParser 的现有调用口保留。
- 内置命名实现放在 `model/plugin/`，core 不依赖内置实现。内置结果满足 `[A-Za-z0-9_-]{1,64}`；原本合法的名字保持。所有规范名有唯一映射，预留原本合法名字，标点差异、多个服务器和长名字不能碰撞。确定性按本次名称集合生成；不使用 hash、持久表、全局计数或截断后当作相同工具。
- 此处 transcript 是模型请求已经携带的规范工具历史。跨 Run 的 `history: "session"` 仍服从 [已验收续聊合同](./agent-session-continuation.md)：恢复双方文本，工具调用/结果只在 Session.replay 读。不得为本次线上命名改变 Session 投影、预算或重新引入工具回执。
- 历史中已经不在当前 tools 的名字也合法翻译，且不会与当前声明混淆。每一回合重新翻译规范历史，不能沿用上轮别名猜工具。线上名不写入 Session、Effect 或产品引用。
- `MODEL_RESPONSE_INVALID` 必须进入既有 kernel 公共错误码 union 与识别集合；公共 `isPrologueError` 能识别，Session 失败记录落盘/回放保持同一码。不能用类型断言伪装已登记错误，也不新增错误子系统。
- parser 拼完完整工具调用后再还原，不能逐个流片段猜名字。本次当前未声明的线上名、原内部非法名、仅历史中出现的工具名或未知别名，产生一个安全稳定的 `MODEL_RESPONSE_INVALID`；不发合法 tool-call、不再发 completed 或迟到调用。错误不包含原始帧/参数。既有 Tool/Agent 门继续独立核工具和权限，不能靠名字映射扩大它们。
- 流式文本、推理、usage、缓存、附件、结构化输出、取消、超时和审批/Effect 结算维持原语义。不自动重试、不切换协议。

四层：内部身份、冻结权限与单链执行是硬边界；协议规则由既有 model-protocol adapter 可替换；App 选择协议与本次工具子集；终端用户在消费 App 选择工具并批准实际操作。64 字符是所选内置线上格式约束，不是 Flyleaf 的配置阈值。

## 文件边界

允许：

- `packages/sdk/src/model/core/adapter.ts`；必要的类型公开出口 `model/core/index.ts`、`model/api/index.ts`、`packages/sdk/src/index.ts`。
- `packages/sdk/src/model/plugin/registry.ts`，新增一个完整职责文件 `model/plugin/tool-names.ts`。不拆成多个小 helper 文件。
- `packages/sdk/src/kernel/core/error.ts` 仅登记上述一个错误码。Main 审查发现初始合同漏列此文件：当前代码集合不含该码，直接构造后 `isPrologueError` 为 false，`errorFromUnknown` 会变成 `HOST_RESPONSE_INVALID`；必须完成这一既有错误边界的登记。
- 新增 `packages/sdk/test/model-tool-names.test.ts`、`mcp-model-wire.live.test.ts` 和 `fixtures/mcp-model-wire-server.mjs`；如旧测试确实受本次可选口影响，可改 `model-params.test.ts`、`slot-injection.test.ts`。`mcp-lifecycle.live.test.ts`、`mcp-http.live.test.ts` 仅可把受控模型回复改为读取实际请求声明的线上名，保留取消/未知/进程副作用断言；不改 MCP 生产语义。

不改 Agent、Tool、Effect、Session、MCP、Host、Flyleaf、依赖或锁文件，也不重写两个协议的原流解析。共享模块 Contract、需求与队列仅 Main 更新。缺口或超范围先报告事实，不能写兼容壳绕过。

## 验收与命令

两种内置协议都要通过：实际生产请求中的声明与历史符合格式；普通合法名字保持；名称碰撞/长名/多服务器不串线；模型返回实际观察到的线上名后，真实 stdio 服务各执行一次；工具结果、SDK 事件与落盘 ledger 保留规范身份；重启的 Session.replay 保持规范工具身份，history: session 正向验证原 user/assistant 文本与角色且不重放已完成工具；不在本次声明中的名字零目标副作用；同名自定义适配器保持自己的格式。Main 脚本独立生成 expected，不使用生产映射算法，服务端根据实际请求回名。

命令：`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`；`./node_modules/.bin/vitest run packages/sdk/test/model-tool-names.test.ts packages/sdk/test/mcp-model-wire.live.test.ts packages/sdk/test/model-params.test.ts packages/sdk/test/s1-openai-compatible.test.ts packages/sdk/test/s1-anthropic-compatible.test.ts packages/sdk/test/s2-readonly-agent.test.ts packages/sdk/test/slot-injection.test.ts packages/sdk/test/mcp-lifecycle.live.test.ts packages/sdk/test/mcp-http.live.test.ts`。Main 随后以候选 dist 运行独立 `accept-mcp-model-wire.mjs`，审查完整 scoped diff 后集成。旧 MCP 生命周期脚本中的受控模型已由 Main 更新为读取真实 advertised name；不为保旧 fixture 放宽新协议合同。

非目标：Provider 新协议、模型选择/费用、MCP 新能力、自动连接、别名展示/持久配置、通用请求变换插件、追加安全系统或无关重构。


2026-09-12 Main 范围补正：正在运行的初次 writer 仍只有原 13 文件权限；公共错误登记会在其完成并审查后，以同一候选的串行补正执行。其余未改的测试与实现先继续，无新并行 writer。


2026-09-12 历史验收澄清：Main 首次独立脚本要求重启后请求含工具 transcript，实际失败后回查 `agent-session-continuation.md`，该已验收合同明确最小续聊只带双方文本，工具账仍可 replay。本刀保留这条既有语义：同 Run 多轮验证工具声明/历史名称一致；跨重启验证旧工具账规范名称、原 user/assistant 文本和角色、外部执行计数无增加。直接 prepareWire 的当前/退役历史名称测试继续保留，不能仅用空数组 every 作为历史验证。此次澄清不改任何 Session 生产代码。


## Main 验收结果（2026-09-12）

- 通过：候选 SDK 构建；原合同九文件 84 项中 82 项直接通过，两项旧 s2 用默认 HOME 存储被环境禁止。Main 在临时副本仅将这两项 createNodeHost 改用公开 storageRoot 参数后，两项原行为断言通过；其余三项此前通过。没有更改生产语义、原测试或 HOME。记录见 mcp-model-s2-isolated.log / isolation.md。
- 通过：公共错误身份与正向续聊断言补正后的两个受影响文件共 14 项；Main 完整审查初始差异与最终四文件补正。
- 通过：Main 独立公开入口五组验收，两种内置协议各验证名称格式/碰撞/完整调用还原及真实双 stdio 执行、规范事件落盘、重启文本续聊与未选零调用；同协议名自定义 adapter 保持自己的规则。日志为 /private/tmp/flyleaf-skill-mcp-preflight/mcp-model-main-final.log。
- 通过：仅八个实际变化文件集成，原文件无并发漂移、候选无范围外生产代码变化；原仓 SDK 构建完成。
- 未运行：真实 Provider / Flyleaf WebView 消费；这些保留在父 Skill/MCP 产品完成门。

本合同在 SDK 协议边界达到功能可用，不推进新场景或宣称 Flyleaf 已内部完整。

## 2026-09-15 补一处：这一次一个工具名都没有时不套还原层

**不是改这一刀的意图，是补一个它没照顾到的路径。**

`restoreToolNames` 原来只要 `mapping !== undefined` 就套上，而内置适配器
总有 `mapToolNames`——于是**一次没声明任何工具的请求**（`session.startRun`
那条原始路径根本没有 `tools` 字段）也被套进来，`declared` 是空集，模型
只要提到工具就整轮 `MODEL_RESPONSE_INVALID`。

代价不只是丢掉那一笔调用：真实端点会把 `</think>` 那截正文和第一个
`tool_calls` 放在**同一帧**里（MiniMax 就是），整轮失败连那段正文也一起
没了，而调用方看到的是一次没有解释的失败。

`model-stream-shape.test.ts` 里三条在 HEAD 上是绿的，被这条路径弄红了。
它们守的是真东西——「续帧不发 unknown」和「同一帧里正文和工具请求都要
出来」，后者的注释里写着那个 MiniMax 的坑。

改法：**空映射就不套**。空映射意味着 `tools` 和整段历史里都没出现过任何
工具名，没有名字要翻，也就没有「靠改名把一把工具塞进来」这件事可防。
未声明的工具照旧拦得住——拦在 Tool/Agent 那道门上，本文上面也写着那两道
门继续独立核工具和权限。

三条关键断言各做过变异测试：回到修之前红；有工具时不套还原层红；未声明
的工具名不再被拒也红。**两个方向都还钉着。**
