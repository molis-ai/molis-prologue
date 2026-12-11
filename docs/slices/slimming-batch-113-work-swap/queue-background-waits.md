# 编排：队列 / 后台 / 等待（113-7 R4-12a：`OM-O04` 余项、`OM-O08`、`OM-O09` 余项）

## A. 必须改

`HeldWait.deadlineMs` 现在可省略。Work 的 `AgentCollaborationWait.deadline_at` 也需改为可选，并让 `prologue-waits.ts` 只在有期限时调用 `toISOString()`。当前视图读取无期限等待会报 `RangeError: Invalid time value`。后台跟进登记时可省略 `deadlineMs`，用到调用方给定时长时才换算为绝对时刻。

## B. 行为变了

1. **取消正在跑的队列任务不再报错**：`LocalQueue.cancel(ref)` 叫到 `running` 的那一条时，触发它那一次执行的 `AbortSignal`（`QueueDeps.runner` 的第二个参数），当下回的仍是 `running`。执行器停下（抛错）之后记 `cancelled`、不再重试；照样跑完了记 `done`；抛 `EFFECT_RECONCILE_REQUIRED` 仍进 `reconcile-required`。原来报 `EFFECT_ALREADY_DISPATCHED`。重复取消、取消已结束的仍原样回。
   - Runtime 自带的队列（`runtime.queue`）同样：信号交给 `onQueuedWork(task, signal)` 的第二个参数。
2. **后台命令每个会话同时可跑的条数默认从 4 放宽到 16**（`config.background.maxPerSession`）。不是正数的配置回默认，小数向下取整、至少 1。
3. **等待与查看交回的后台命令新输出默认从 4,000 字放宽到 32,000 字**（新可选 `config.background.maxWaitOutputChars`），仍留最新一段、前面加 `…`。模型 `await-commands` 一次看到的输出也随之最多 32,000 字，上下文开销相应变大；要原来的量就设 `maxWaitOutputChars: 4000`。不是有限正数的（含 `Infinity`）回默认。
4. **等待条件 `command`（`until: "output"`）也看 stderr**：`BackgroundRegistry.peek` 现在把 stdout（从游标起）和 Host 仍留着的 stderr 合在一起匹配与交回，和 `wait` 一样。报错只写在 stderr 的命令，等「出现某行」时等得到了。给了 stdout 游标（`cursor`）的等待只看那一刻之后的 stderr（停泊等待登记时记进条件的 `errCursor`）；没给游标的从头算。
5. **外部条件的检查器连着 `maxErrors` 次 `unknown`，这一项记 `failed`，不再让整个等待进 `needs-reconciliation`**：停查照旧，观察带最后那次的 `checkerError`、`note` 写「no answer after N looks in a row」。整组按 `mode` / `until` 判定，失败按 `onFailure` 走（`block` 交人、`continue` 让步骤接着处理）；`mode: "any"` 时别的条件仍能让它满足。
6. **到期时外部条件最后一眼还是 `unknown`：等待记 `expired`**，不再记 `needs-reconciliation`（检查器只看不写，没有要对账的外部写）。别的条件（被截断的后台命令、待核对的步骤、消失的信封 / 问题）到期仍 `unknown` 的照旧要对账。App 复核不通过（`refused`）照旧停查并立刻要对账。
7. **等待条件 `pending` 可以指向副作用审批（`effect-approval`）**：原来登记时报 `WAIT_CONDITION_INVALID`。批准 → 满足；拒绝或调整 → 这一项 `failed`（`note: "denied"`），按 `onFailure` 走；答「稍后」→ 仍在等，跟着新开的那一笔审批；审批被取消或过期 → `failed`。
8. **清会话时等待那一页不再因「两次读之间同页别的行变了」整页报 `STORAGE_CONFLICT`**：每条身份仍核（外来的、坏的照旧 `STORAGE_RECONCILE_REQUIRED`），每行删除仍按它自己的版本号核。
9. **后台跟进可以持续等待**（2026-12-10）。Molis Work 可在 `runtime.waits.arm` 的 `arrangement` 中省略 `deadlineMs`。等待跨重启保留，条件到达后照常了结，也可以通过显式取消或停止所属 Run 来结束等待。已保存的有限期限按原时刻到期，显式传入 `Infinity` 仍报 `WAIT_CONDITION_INVALID`。

## C. 新增

- `LocalQueue.resolveReconcile(ref, decision: "retry" | "cancel"): Promise<QueuedTask>`：待对账那一条的出口。`retry` 再排一次、立刻到点（照常过执行器和副作用链）；`cancel` 作罢记 `cancelled`。只收 `reconcile-required`，别的状态报 `RUNTIME_OPTIONS_INVALID`（消息写明现在是什么状态）；已 `cancelled` 的再 `cancel` 原样回。SDK 从不自己选 `retry`。`runtime.queue` 上也有。
- 类型 `QueueReconcileDecision = "retry" | "cancel"`。
- `QueueDeps.runner(task, signal: AbortSignal)`：第二个参数是这一次执行的取消信号。只收一个参数的执行器照旧能用。
- `createRuntime({ onQueuedWork })` 的回调多一个参数 `(task, signal: AbortSignal)`。只收一个参数的回调照样能挂。
- `WaitSources.pending(id)` 的返回多一个可选字段 `denied?: true`：审批落定但没给（拒绝 / 调整）。自己实现 `WaitSources` 的不用改；要让审批等待分得清拒绝，就填它，并对审批顺着副作用当前的审批报状态。
- `LocalQueue.resolveReconcile` 的并发：同一条的两次裁定先到的算数，后到的按落定后的状态判；已再排（排着或在跑）的再叫 `retry` 原样回；`retry` 把 `attempts` 归零、`lastFailure` 清空；裁定落盘失败则照实报错、这一条仍待对账。
- `WaitCondition`（`kind: "command"`）的可选 `errCursor?: number`；`WaitSources.commandOutput(id, cursor, match?, errCursor?)` 的可选第四参与返回的可选 `errCursor`；`BackgroundRegistry.peek(id, cursor, match?, errCursor?)` 返回多 `errCursor`；`BackgroundWaitOutcome` 的 `output.errCursor?`；`BackgroundHost.read` 返回的可选 `stderrDroppedBytes`。自己实现 `WaitSources` / `BackgroundHost` 的不用改；不报 `errCursor` 的来源，带游标的等待照旧从头看 stderr。
- `BackgroundLimits.maxWaitOutputChars?: number`（`config.background.maxWaitOutputChars`）：默认 32,000。`DEFAULT_BACKGROUND_LIMITS` 现为 `{ outliveRun: false, maxPerSession: 16, maxWaitOutputChars: 32000 }`。

## D. 注意事项

- 执行器要用任务的 `key`（加载荷）推出稳定的副作用 `inputFingerprint`：`resolveReconcile(…, "retry")` 之后同一笔外部写在副作用链上回到原来那一笔（已完成、待对账的不会再派），不会重复写。
- 带 stdout 游标的 `await-commands`（进程内或 `park`）stderr 从这一次调用起算：上一次调用与这一次之间写进 stderr 的行看不到（stdout 不受影响，模型拿到的游标只管 stdout）。要连 stderr 一起不漏，用不带游标的等待。
- 后台命令的两个上限放在已有的 `config.background` 下（和 `outliveRun` 同一处），不另挂到 `config.orchestration` 下：同一组阈值只有一个入口。
