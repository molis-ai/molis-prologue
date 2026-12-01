# agent-loop-defaults（R4-02：`A-06`、`A-08`、`A-11`（zone / 护栏超时）、`D-46`（压缩失败默认接着跑））

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

（无。公开类型、导出、错误码都没变。）

## B. 行为变了

1. **提前压缩失败默认接着跑**（`D-46`）。超过 `compactAboveTokens` 的那次压缩失败（摘要器抛错、交回空白或超限摘要）时，旧历史在窗口里还放得下，这一跑就用它接着发，照样发 `compaction-failed`，再攒一个 `compactAboveTokens` 后再压；原来默认当场以那次压缩的错误失败。`context.continueWhenCompactionFails: false` 回到原来的当场失败。放不下窗口的、对方报溢出且有界的溢出压缩用完的、压缩前的记忆复核被拒或记忆投影刷新失败的（原来的历史本身已不能再发），仍然失败。子代理照父亲这一跑的取值。
2. **轮次用完的消息说清用了几轮**（`A-08`）。码仍是 `TOOL_FAILED`；消息从 "The agent stopped after too many tool turns." 改为 "This run used all N of its turns and stopped before another model call; raise budget.maxTurns or config.agent.maxTurns to let it go further."。按消息文字匹配的要改匹配。
3. **没点名轮次时默认 20 轮**（`D-50` / `A-08`）。`config.agent.maxTurns` 默认从 8 改为 20（装配根 `composition/core/config.ts` 的模块默认）；App 显式配的、开始输入 `budget.maxTurns` 给的不受影响，没给的跟着变。Work 若依赖默认值，一次跑最多可多 12 轮模型调用；token / 费用 / 墙钟 / 工具次数预算不变。
4. **护栏默认等 30 秒，取消不再等它**（`D-46` / `A-11`）。没给 `timeoutMs` 的护栏默认等 `DEFAULT_GUARDRAIL_TIMEOUT_MS`，从 5 秒（`5_000`）改为 30 秒（`30_000`）；护栏自己给了 `timeoutMs` 的不受影响，没给的跟着变。到点没答和原来一样算它挂了、按 `guardrailOnError` 走：默认 `trip`（`tripped`，`railFailed: true`，零后续模型调用），配成 `allow` 才跳过这一条、接着核下一条。这一跑在护栏还没答时被取消：立刻收成 `cancelled`，不再等到超时，也不写成绊停（输出护栏那一头原来核完才看取消）。`runGuardrails` 多收一个可选 `signal`，见 C。
5. **消息上的 `zone` 只在 `system` 上算数**（`A-11`、`S-09`）。`user` / `assistant` 消息带 `zone`、或 `system` 带认不出的 `zone`：`session.startRun`、`startAgentRun` 的开始消息和协议线路一律忽略（认不出的按静态），照常开跑；原来报 `MODEL_REQUEST_INVALID`、零出网。带 `zone` 的人话仍是人话（`user` 角色、`source: "user"`），不会被放进 system 块。App 自己装的协议 adapter（`slots["model-protocol"]`）在 `buildBody` 里收到的 `messages` 与 `transcript` 也已规整：`zone` 只留在 system 消息上，认不出的值为 `"static"`。
6. **挂载的固定文本资料不再在 2 万字处整份拒**（`A-06`）。`mount.textResources` 单份只受 `config.resource.publish.maxBytes` 约束；超过单条不可信上限（2 万字）的按序切成几段必需数据进包，出处是 `resource:<id>@<revision>#<第几段>/<共几段>`（一段放得下时出处不变）。原来超 2 万字或超 8 万字节报 `RESOURCE_LIMIT_EXCEEDED`。放不下窗口仍是 `CONTEXT_BUDGET_EXCEEDED`、零出网。按出处在包里找资料的代码，长文要按前缀 `resource:<id>@<revision>#` 收齐几段。

## C. 新增

- `runGuardrails({ …, signal?: AbortSignal })`：可选；给了的话，护栏还没答时信号一到就按未通过收（`tripped`，理由是这一跑被取消），不等它的表。只有自己调 `runGuardrails` 的才用得上。

## D. 注意事项

- 护栏超时被 `allow` 跳过时没有任何记录：专门的跳过信号（一种审计 kind 或事件）是下一批接口变更的候选。
- 轮次用完的码改为 `AGENT_BUDGET_EXCEEDED`（与其余预算同一类终态，`A-08`）是下一批接口变更的候选；这一刀仍报 `TOOL_FAILED`。
- 开始消息带了被忽略的 `zone` 时不记诊断（不新增告警字段）。
- 重采样（2 次）、续写（8 次）、对方报溢出时的压缩（2 次）三个上界仍写死：它们管的是不扣轮次的重试，是防跑飞的界；改成可配要给 `ResolvedConfig` 加必填字段（A 类），这一刀没做。
- 默认模型超时（60 秒 → 180 秒）归模型切片（`D-50`），不在这一刀。`guardrailOnError` 的默认值归 R4-09，不在这一刀。
