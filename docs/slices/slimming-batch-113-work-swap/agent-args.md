# Agent 工具入参与运行控制（113-7 `A-02`、`A-04`（余项）、`A-05`、`A-10`（余项）、`A-11`（control / handoff）、`HP-03`）

## A. 必须改

- 删除导出 `MAX_TODO_ITEMS`（根入口）、`MAX_TODO_CHARS`（`@prologue/sdk/experimental`）。换成 `DEFAULT_TODO_LIMITS`（`{ maxItems: 100, maxChars: 1000 }`）与类型 `TodoLimits` / `TodoTrim`；上限归 `config.agent.todo`。
- 删除错误码 `MODEL_TOOL_NOT_DECLARED`、`AGENT_STEER_NOT_FOUND`、`AGENT_STEER_ALREADY_APPLIED`。旧账本里的这些码不做读回映射（零迁移）。
- `model-response-repair` 的 `reason` 去掉 `"tool-not-declared"`，只剩 `"output-truncated" | "stop-held"`。
- `AgentControl.withdrawSteer(steerId)` 返回 `Promise<SteerWithdrawal>`（`{ steerId, outcome: "withdrawn" | "already-applied" | "not-found" }`），原来是 `Promise<void>` 加两个错误码。
- `AgentControl.sleep(ms)` 返回 `Promise<SleepReceipt>`（`{ untilMs, ms }`），多了 `ms`（实际睡多久）。
- `TodoList.replace(...)` 返回 `TodoTrim`（`{ droppedItems, shortenedItems }`），原来是 `void`。
- `freezeStart` 入参 `defaultMode?: AgentMode` 改为 `planFirst?: boolean`；`available` 多了可选 `searchableSources`。直接调 `freezeStart` 的才受影响。
- 新错误码 `GUARDRAIL_NOT_FOUND`：开始输入点名了没装的护栏（原来是 `AGENT_START_WIDENS_ACCESS`）。

## B. 行为变了

1. **`AgentStartInput.idempotencyKey` 可选、收任意非空文字。** 内部规整成一个寻址片段：本来合法的（`[A-Za-z0-9][A-Za-z0-9._~-]{0,127}`）原样用，别的换成 `h-` 加 32 位十六进制摘要；同一串永远规整成同一个键。`runtime.findAgentStart(key)` 给开跑时那一串就找得回来（`FrozenStart.idempotencyKey` 是规整后的）。不给由装配根现铸一个（`run-…`），那一次就没有「重发同一个请求」可言。空串仍是 `AGENT_START_INVALID`。原来非法片段报 `AGENT_START_INVALID`。接续（`collaboration`）按规整后的键比请求键。
2. **不给 `mount.sources` / `mount.artifacts` = 这台 Runtime 上登记的全部。** 资料源只算开跑那一刻搜得了的（有就绪索引、没撤销）；资产全部。给了照旧只能是登记过的几个，点了没登记的照旧 `AGENT_START_WIDENS_ACCESS`。原来不给就是一个都不挂。子任务不点名时拿的是**父亲这一跑冻住的那份**，不是「登记的全部」。开始指纹随之变化。
3. **`skillNames` 点了这一跑用不了的 Skill：滤掉照跑**，`ledgerFailures` 记一条 `tool-names-ignored`。原来是 `AGENT_START_WIDENS_ACCESS`。`guardrailNames` 点了没装的护栏仍拒，码换成 `GUARDRAIL_NOT_FOUND`。
4. **没点名 `mode` 的跑行为变了。** 会话装的包要先计划（`planning.planFirst`）就 `read-only`；否则看冻住的沙箱：可写（`workspace-write` / `danger-full-access`）就 `build`，只读就 `read-only`。原来没装包时一律 `read-only`、装了不先计划的包一律 `build`。
5. **`AgentRunGrants.paths` 收根内任意规范化相对子目录**（`"src/app"`、`"./src//app/"` 规整成 `src/app`）。绝对路径、`..`、反斜杠、盘符照旧 `AGENT_START_INVALID`；没有根时任何路径授权照旧拒。硬敏感地板（`.git`、真 `.env`、私钥……）在任何授权下照旧拒写。原来只收 `[]` / `["."]`。
6. **待办（`update-todo`）**：`items[].id` 收任意非空文字（原来 1–40 个 `[A-Za-z0-9._-]`）；可以同时几条 `in-progress`；`done` / `abandoned` 可以重开；超过 `config.agent.todo.maxItems`（默认 100）的条数丢掉、超过 `maxChars`（默认 1000）的截短，工具结果里写明截了几条，不报错（原来 20 条 / 200 字、超了整次 `AGENT_CONTROL_INVALID`）。
7. **`control.sleep(ms)` 超上限夹到上限**（`config.agent.sleep.maxMs`），回执 `ms` 是实际睡多久；模型的 `sleep` 工具结果里说明夹过。原来超上限 `AGENT_CONTROL_INVALID`。没接定时器的跑照旧 `AGENT_CONTROL_INVALID`。
8. **`control.withdrawSteer` 不抛错**，按结果回 `outcome`：
   - `withdrawn`：还排着，已移出、不入模、账上一笔 `steer-withdrawn`；同一编号再撤一次也回它；
   - `already-applied`：已放进模型上下文，撤不回（要改口再发一条）；
   - `not-found`：这一跑没有这一条还排着（编号不对）。
   - **跑已经结束时**不再改账，也不回此前的撤回回执：读到过的回 `already-applied`，其余一律 `not-found`（不再抛 `RUN_NOT_RUNNING`）——没读到的那几条已回到会话排队里，去会话那一层撤。
   - 落账失败照旧拒绝（Promise 失败）。
9. **`control.resume()` 对正在跑的是空操作**（原来 `AGENT_CONTROL_INVALID`）；已结束的报 `RUN_NOT_RUNNING`（原来 `AGENT_CONTROL_INVALID`）。
10. **`hand-off` 点名现在这个角色**：回 `{ to, dropped: [], unchanged: true }`，工具结果写「already the current character; nothing changed」，**不发 `handed-off` 事件**。原来 `HANDOFF_TARGET_UNAVAILABLE`。公开的 `prepareHandoff` 本身不变（交给自己仍拒）。
11. **模型点了这一次请求没摆出来的工具名**（编的、名单里有但角色没给的、接管前旧角色的、只在历史里出现的）：那一条**不执行**，回一条失败的 `tool-result`（`errorCode: "AGENT_TOOL_NOT_ALLOWED"`）进历史，不算工具次数；同一批里合法的照跑，下一轮照常。原来 Model 层整批以 `MODEL_TOOL_NOT_DECLARED` 拒、发 `model-response-repair`（`tool-not-declared`）、只纠正一次、再错整跑失败。单次模型调用（`startModelCall` 等非 Agent 路径）现在把模型点的名字原样交给调用方（线上名能翻回规范名就翻），不再失败。
12. **`fetch-page` 收 `http://`**：明文放不放由 Host 出网闸定——公网明文、回环（没开 `loopback`）、私网、云元数据照旧 `NETWORK_TARGET_DENIED`；开了 `loopback` 的本机服务、App 点名的局域网主机可以走明文。原来工具这一层只收 `https://`（`TOOL_ARGUMENTS_INVALID`）。
13. **`find-skills` 命中一个词也列**，按命中词数排序，理由里写「n of m words」。原来要每个词都命中。
14. **写后检查（`after-write-check`）**：执行器回答里多出来的键（顶层、`command` 里的 `grants` / `escalate` / `envAllowlist` 等）忽略、一样都不带过去；`timeoutMs` 超过 `config.tool.maxTimeoutMs` 夹到上限（非正整数照旧「没跑」）。原来多余键与超时都写成「not checked」。

## C. 新增

- `config.agent.todo?: { maxItems?: number; maxChars?: number }`（默认 100 / 1000）。
- `config.tool.surface?: { maxTextChars?: number; maxPathChars?: number }`（`surface-act` 一次打字 / 上传下载路径的上限，默认 8192 / 1024）。数值写坏的夹到至少一，不拒装配。
- 导出：`DEFAULT_TODO_LIMITS`、类型 `TodoLimits`、`TodoTrim`、`SteerWithdrawal`、`SleepReceipt`。
- 错误码 `GUARDRAIL_NOT_FOUND`。

## D. 注意事项

- 不该看见已登记资料源 / 资产的跑，显式给 `mount: { sources: [], artifacts: [] }`；要带固定文本资料就一起写：`mount: { sources: [], artifacts: [], textResources: [{ ref, as: "original" }] }`（`AgentStartInput.mount` 的形状是 `{ sources?: readonly string[]; artifacts?: readonly string[]; textResources?: readonly ResourceBinding[] }`，三项各管各的，只给 `textResources` 等于前两项取「登记的全部」）。
- 一台 Runtime 上托管多个空间的 App **必须每次显式给 `mount`**，不要依赖省略——省略会挂上别的空间登记的资料源与资产（跨空间，C-11）。
- **没点名 `mode` 的跑行为变了**（见 B4）：可写沙箱上默认 `build`。要只读就点名 `mode: "read-only"` 或给 `sandbox: "read-only"`。
- Work 的 `withdrawSteer` 调用方原来按 `AGENT_STEER_ALREADY_APPLIED` / `AGENT_STEER_NOT_FOUND` / `RUN_NOT_RUNNING` 分支，换成读 `outcome`：`withdrawn` = 撤成了；`already-applied` = 已进上下文、撤不回；`not-found` = 去撤会话排队里那一条（跑已结束时也是这个结果，不再抛 `RUN_NOT_RUNNING`）。
- Work 把 `model-response-repair`（`reason: "tool-not-declared"`）投影成一条活动行，并在测试与时间线正则里断言 `MODEL_TOOL_NOT_DECLARED`：这个 reason 与这个码都没了。点了没摆出来的工具，现在就是一次普通的失败工具调用（`tool-result`，`errorCode: "AGENT_TOOL_NOT_ALLOWED"`）。删掉那条投影，从断言与正则里去掉这个码。
- 幂等键里原来为满足 ASCII 片段规则做的转义 / 哈希可以删掉，直接传原文；但 `findAgentStart` 查询要用同一串原文。
- 依赖「超过 20 条待办报错」「同时只有一条进行中」的界面逻辑要改：可能同时几条进行中、做完的可能重开。
