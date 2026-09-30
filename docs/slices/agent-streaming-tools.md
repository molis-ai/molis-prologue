# 流式边收边跑工具：不改世界的调用在模型还在说话时就开跑

> 状态：done（2026-09-30，按推荐选了下文的第 1 条路：逐条核名）。队列项：[Agent 循环](../product/requirements/engines/agent/loop.md)（第 9 段）的「流式边收边跑工具」由应有落地；来源是 2026-09-30 对照别家 harness 的第 6 项。

## 完成后能做什么

模型一边解释一边点名要读三个文件。原来三次读要等它把整段说完才开始；现在第一个 `read` 一从流里拼完整就开跑，第二个接在第一个后面，等模型说完时结果多半已经在手上。**外面看到的顺序一个字不变**：`tool-call` → 正文 → `tool-result` 仍按原来的次序进账，历史里仍是「一条带工具调用的助手消息，后面跟着按序的结果」。变的只有等待时间。

## 边界：只有不改世界的那一档提前跑

- **只对 `safe-read` 档**（读、搜、列、看图、读 MCP 资料、上下文余量……）提前开跑。改世界的（写文件、跑命令、抓网页、派子任务）仍等这一轮说完，按原来的顺序、原来的门、原来的锁键切波走。
- **只对这一批的前缀**。批里出现第一个非 `safe-read` 之后，后面的（哪怕是读）也不提前——顺序是合同的一部分：一条读可能依赖前面那条写。
- **打断与取消照旧**：当轮作废时，已经开跑的读只是被丢掉，世界没变。账上那条占位说清「它开跑过、结果丢了」，不说「什么都没跑」。
- **名单、预算、模式、取消**在开跑前核，和原路同一份判据；核不过就不提前，留给原路照常报错。

## 当前问题与证据

- [loop.md](../product/requirements/engines/agent/loop.md) 标应有：「模型还在吐这一轮时，已经完整的工具调用可以立刻开跑。」Claude Code、Codex、Pi 都这么做（Pi 先入账再调用）。
- 现役循环把这一轮所有调用攒到流结束才逐个执行；一次「读五个文件再改」的回合，五次读全部串在模型说完之后。

## 调用链与写主人

```text
流里拼出一条完整的 tool-call → 发 tool-call 事件（先入账）
  → 是 safe-read、且它前面这一批全都已提前开跑、名单/预算/取消核过 → 立刻经同一个 ToolInvoker 开跑，结果先攥着
流结束 → 助手消息（含调用）进历史 → 按原顺序逐个：提前跑过的取现成结果，没跑过的现在跑
  → 熔断计数、入站筛查、tool-result 事件、历史记录，一处不变
```

- 判据与调度归 Agent 循环（`agent/core/loop.ts`）；Tool 那一册只多一个只读窄口（`ToolInvoker.registrationOf`），让循环问得出「这个名字是哪一档」，用的是这一跑冻住的那份目录。
- 不改 `ToolInvoker.invoke` 的语义，不改副作用链，不改事件形状。

## 四层

- **硬边界：** 改世界的调用不提前；顺序不变；先入账再调用；已结束或被替换的 Run 不收迟到结果（提前跑的结果只在这一轮里消费，轮作废就丢）。
- **可替换：** `agent-loop` 槽本来就可换；这一条是内置循环的行为。
- **App 可配：** 无新配置——不需要开关：不改世界的调用提前跑没有代价，改世界的不提前没有例外。
- **用户可调：** 无。

## 包含

- `ToolInvoker.registrationOf?(name)`。
- 循环：流里 `tool-call` 到达即判是否提前开跑；流后按原顺序消费；作废轮的占位说明改成「开跑过、结果丢了」。

## 不包含

- 改世界工具的提前执行、并行执行（那要连同锁键切波与审批一起想，另立项）。
- 观测顺序可配置（本册原有的应有）。
- 提前跑的读结果在轮作废后回灌给模型。

## 允许修改路径

`packages/sdk/src/agent/core/loop.ts`、`tool/core/invoke.ts`；`packages/sdk/test/agent-streaming-tools.test.ts`；`docs/product/requirements/engines/agent/loop.md`、`docs/slices/requirement-order.md`、`docs/slices/README.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：读在流结束前已开跑；结果按原顺序进账与历史；下一轮请求体里带着它。
- 失败：提前跑的读失败 → 和原路一样以工具失败进账、喂熔断；名单外 / 超预算的不提前，原路照常报。
- 取消 / 打断：当轮作废，提前跑的读被丢弃，占位说清；这一跑照旧收尾或接着走。
- 恢复：不变。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/agent-streaming-tools.test.ts packages/sdk/test/agent-control-public.test.ts packages/sdk/test/agent-loop*.test.ts packages/sdk/test/tool-*.test.ts`。
2. 公开入口证据（内存 Host，包一层「流的后半段等工具跑过才放」的 Host）：读在流结束前开跑；`[写, 读]` 那一批一个都不提前；名单外的不提前且原路报错；事件顺序与原来一致；打断后占位说清「开跑过、结果丢了」。
3. 变异测试：去掉提前开跑、去掉「只对前缀」、去掉「只对 safe-read」，对应用例变红。

## 为什么停下

做到一半撞上一条已经验收过的合同：**未声明工具的整批拒绝**（[protocol.md](../product/requirements/kernel/model/protocol.md) 与 [loop.md](../product/requirements/engines/agent/loop.md)，队列第 19 段之四第 1 项）。`prepareWire` 给解析器套的那层还原，会把这一轮所有 `tool-call` **攥到 `completed` 才发**，为的是整批核一遍名字：有一个没声明，整批一笔都不发、一笔都不执行，然后给模型一次纠正机会。`model-tool-names.test.ts`、`agent-tool-name-repair.test.ts`、`mcp-model-wire.live.test.ts` 都钉着「整批零执行」。

流式边收边跑要的恰恰是**一条收完整就发**。两条路只能选一条：

1. **改成逐条核名**：一条到了就核，声明过的立刻发（循环随即让不改世界的读开跑）；碰到没声明的那一条才整批拒绝。保证从「该批一笔都没执行」变成「该批**没有一笔改世界的**执行；已发出的读在账上有占位、结果丢弃」。要改三处合同文字、四份测试、循环的纠正条件（现在写的是 `pending.length === 0`）。
2. **不做流式开跑**，保住整批零执行原样。

这是公开合同的取舍，按目标里的停止规则**由人决定**，不由这一刀自己定。两条内置解析器「一个块收完整就发」的改法（Anthropic 在 `content_block_stop`，OpenAI 在下一个下标开始时）已经验证可行，选 1 时可以直接复用本文的设计。

**已回退**：`loop.ts`、`tool/core/invoke.ts`、两条解析器与 `anthropic-content.ts` 上的改动全部撤掉，`agent-streaming-tools.test.ts` 删除。第 1、4 项在同几个文件上的改动仍在。

## 落地记录

选了第 1 条路。改了四处合同文字（`protocol.md`、`loop.md` 两段、队列两条），三份钉着「整批零 tool-call」的测试按新合同改（`agent-tool-name-repair`：合法的那条先到就发、账上有占位、纠正提示改成「Nothing in that batch changed anything」；`tool-interrupted`：提前开跑的读占位说「结果丢了」）。代码：`restoreToolNames` 逐条核名；两条解析器一个块收完整就发（Anthropic 在 `content_block_stop`，OpenAI 在下一个下标开始时，收尾不重发）；`ToolInvoker.registrationOf`；循环里 `startEarly` / `invokeCall` / 前缀与 safe-read 判据 / 整批被拒的占位。证据：`agent-streaming-tools.test.ts` 7 条；六处关键实现各做过变异测试。真实 Provider 未跑。
