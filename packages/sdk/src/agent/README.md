# agent

连续整理沿用 App 的 compactAboveTokens：首次按完整上下文触发，实际整理后按新增量再次触发，避免保护内容引起逐工具调用。窗口硬检查和 Provider 溢出不等待新增量；无新槽、持久状态或用户设置。见 [消费触发合同](../../../../docs/slices/model-facing-gaps.md)。

> 层：引擎层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/engines/agent/`](../../../../docs/product/requirements/engines/agent.md)
> 进入队列：第 9 段

## 唯一职责

单 Agent 怎么从开始跑到停：开始输入与冻结、执行模式、轮次编排、观察屏障、停止转向排队。

## 不拥有

不直接读文件、不持有密钥、不自己批准写入。真正执行在 `workspace/` 与 `effect-policy/`。

原问题等待、持久答案、独立Run输入事件与取消/重启的现役消费合同见 [AskUser](../../../../docs/slices/ask-user.md)。该合同不把UI或第二套等待状态搬入模块。

## 可配与可换

- **槽（可换执行逻辑）：** `agent-loop`——一轮怎么编排：轮次、观察屏障、停止转向；`guardrail`——**放不放行**这一段输入/输出（合同在 `core/guardrail.ts`）。
  - **可用性：** `agent-loop` ✅ 已建（`slots["agent-loop"].impl` 收一份 `AgentLoop`）；`guardrail` ✅ 已建（`slots.guardrail.impl` 收一组 `Guardrail`）。**SDK 不内置任何一条具体规则**——内置规则会变成产品判断，所以没挂就照实报 `unavailable`，而不是给一条「默认放行」的假护栏。入参分五组之后它才当得了合同——平铺二十个字段时读的人分不出哪几个是配方、哪几个是内部接线。**别读成「今天就能换」**——判据和整张表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（`config.<模块>`）：** `config.agent.maxTurns`（默认 8）；`config.agent.sleep.maxMs`（一次自节奏休眠最长多久，默认 10 分钟）。模式名单 `KNOWN_MODE_NAMES` 是闭集。
- **不可配（硬边界）：** 冻结后的配方不可改；观察屏障不可绕。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 指令归属

内置循环不替消费 App 设定本地代码检查人格或 `list/search/read` 等固定流程。
本次配方来自原 Context/Character/项目与 App 指令；工具可用性来自冻结名单和实际规格。
没有 Character 时仍可运行，但不暗加另一个角色。提示不是授权，Host、工具名单和审批继续强制执行。
范围与消费验收见 [模型可见能力](../../../../docs/slices/model-facing-gaps.md)。

## 循环为什么这么长

`runAgentLoop` 415 行。量下来是：入口护栏 ~35、历史 ~10、事件路由 ~31、**目标链 ~180**、工具执行 ~60，其余是轮次骨架。

那 180 行是**一个算法**：依次试每个目标，每个目标内部带重试，中间穿着前缀指纹失效和「停下来等人」。里面该抽的已经抽了——`readRetrySignal`、`planWait`、`sleepUnlessCancelled`、`runGuardrails` 各自成名。剩下的部分靠 `break targets` / `continue targets` 表达「放弃这个目标、换下一个」，**拆开会把这条控制流打散成几个互相回调的函数**，那比长更难读。

**不拆的判据**：一段长代码如果是一个不可分的算法、而且它的每个可命名子步骤都已经命名了，那它就该是一段。见 [AGENTS.md §3.2](../../../../AGENTS.md)。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `agent` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **Run 和 Turn。** agent-run 绑 session / operation：prepared → running，可 waiting-input / paused，终态 completed / failed / cancelled 或 reconciliation-required。Turn 是一圈「叫模型 → 收流 → 等工具 → 提交」，内部还有 activate-turn、settle-turn 节拍。公开命令 start / continue / steer / pause / resume / stop / retry。
- **副作用先记账再动手。** 读写文件、跑命令、调工具都先变成一条 effect：prepared → 可能 awaiting-approval → authorized → dispatching → 终态。Host 执行前要 dispatch-fence 把 effect 版本和输入哈希钉死；撤销或对不上就不能执行。
- **等人拍板。** pending 可以是文本、单选、确认，或「这个副作用能不能干」。用户可以允许、拒绝、改输入、或 later。批准和 effect 成对落下，不能只改一边。
- **跑完可以验证。** verification 是独立的过/不过/跳过/可修/预算耗尽，**不是 Agent 自己宣布成功**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 同 Session 显式续聊

startAgentRun 显式选择会话历史时，由装配层从 Session 公开投影取已提交双方文本，按原角色加入同一循环；不让 App 拼接第二份聊天账、不重放历史工具。未选择仍维持独立 Run 起跑语义。本轮事件只记录新 prompt，历史不再次记作用户新说的话。见 [补充合同](../../../../docs/slices/agent-session-continuation.md)。

## 压缩原文与来源合同

本 Run 用户原话与已生效 steer 在同一份当前上下文中原序保留。Agent 维护历史来源与原子候选，Context 校验摘录，Runtime 提供真实 ContextPack 来源及窗口预算；不改 Provider 消息协议或执行账。失败/取消不提交。见 [压缩保留合同](../../../../docs/slices/compaction-retention.md)。

Runtime 返回的 `control.steer(input)` 是异步接收回执：持久 Session 在原 Run 保存用户 prompt 后才成功，调用方应 await 后确认收到。下一模型边界依提交顺序消费，并发出 `steer-applied`；只表示加入上下文，不表示模型已遵循。收工前检查排队要求，失败和停止不复活旧 Run。独立 `createAgentControl` 未装接收 hook 时仍同步排队并返回已完成 Promise；使用异步 hook 时，直接消费方先 `waitForSteers()`。见 [恢复与补充要求合同](../../../../docs/slices/run-recovery.md)。

## 同 Run 原生响应历史

Agent 通过 Model 窄口保留当前 Run 完整原生响应，并仅向原协议、地址和模型续接。工具执行仍只走原 Tool/Effect 链；签名不发公开事件、不入便携事实历史。原生块按实际内容计入预算，与工具批次一并压缩或保留。跨 Run 沿 Session 事实投影。见 [消费修复合同](../../../../docs/slices/model-native-continuation.md)。

上下文整理器可通过既有输入的 reportUsage 转交同 Runtime 已结算调用；父 Run 只记录归属与本轮预算，不重复记录 Runtime 总预算。硬边界、可替换摘要器、App 模型选择及失败/取消/恢复见 [整理用量合同](../../../../docs/slices/compaction-usage.md)。无新增阈值或用户设置。

### Explicit workspace-free runs

`Runtime.startAgentRun` accepts `workspace: "none"` with explicit `agent.toolNames: []`. It preserves the same Character, text resources, history, loop, control, budget and Session ledger while rejecting workspace access and tools. Rooted runs keep their required-root behavior. See [bounded Agent scopes](../../../../docs/slices/bounded-inference.md).
