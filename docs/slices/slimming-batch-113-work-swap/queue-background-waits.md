# 编排：队列 / 后台 / 等待（113-7 R4-12a：`OM-O04` 余项、`OM-O08`、`OM-O09` 余项）

## A. 必须改

（无。没有删除或改名的导出、错误码，没有新增必填参数。`LocalQueue` 多了一个方法、`QueueDeps.runner` 多了一个参数、`BackgroundLimits` 多了一个可选字段，见 C。）

## B. 行为变了

1. **取消正在跑的队列任务不再报错**：`LocalQueue.cancel(ref)` 叫到 `running` 的那一条时，触发它那一次执行的 `AbortSignal`（`QueueDeps.runner` 的第二个参数），当下回的仍是 `running`。执行器停下（抛错）之后记 `cancelled`、不再重试；照样跑完了记 `done`；抛 `EFFECT_RECONCILE_REQUIRED` 仍进 `reconcile-required`。原来报 `EFFECT_ALREADY_DISPATCHED`。重复取消、取消已结束的仍原样回。
   - Runtime 自带的队列（`runtime.queue`）同样：信号交给 `onQueuedWork(task, signal)` 的第二个参数。
2. **后台命令每个会话同时可跑的条数默认从 4 放宽到 16**（`config.background.maxPerSession`）。不是正数的配置回默认，小数向下取整、至少 1。
3. **等待与查看交回的后台命令新输出默认从 4,000 字放宽到 32,000 字**（新可选 `config.background.maxWaitOutputChars`），仍留最新一段、前面加 `…`。
4. **等待条件 `command`（`until: "output"`）也看 stderr**：`BackgroundRegistry.peek` 现在把 stdout（从游标起）和 Host 仍留着的 stderr 合在一起匹配与交回，和 `wait` 一样。报错只写在 stderr 的命令，等「出现某行」时等得到了。stderr 没有游标：等待登记之前已经写进 stderr、仍在 Host 窗口里的行也会匹配。
5. **外部条件的检查器连着 `maxErrors` 次 `unknown`，这一项记 `failed`，不再让整个等待进 `needs-reconciliation`**：停查照旧，观察带最后那次的 `checkerError`、`note` 写「no answer after N looks in a row」。整组按 `mode` / `until` 判定，失败按 `onFailure` 走（`block` 交人、`continue` 让步骤接着处理）；`mode: "any"` 时别的条件仍能让它满足。
6. **到期时外部条件最后一眼还是 `unknown`：等待记 `expired`**，不再记 `needs-reconciliation`（检查器只看不写，没有要对账的外部写）。别的条件（被截断的后台命令、待核对的步骤、消失的信封 / 问题）到期仍 `unknown` 的照旧要对账。App 复核不通过（`refused`）照旧停查并立刻要对账。
7. **等待条件 `pending` 可以指向副作用审批（`effect-approval`）**：原来登记时报 `WAIT_CONDITION_INVALID`。批准 → 满足；拒绝或调整 → 这一项 `failed`（`note: "denied"`），按 `onFailure` 走；答「稍后」→ 仍在等，跟着新开的那一笔审批；审批被取消或过期 → `failed`。
8. **清会话时等待那一页不再因「两次读之间同页别的行变了」整页报 `STORAGE_CONFLICT`**：每条身份仍核（外来的、坏的照旧 `STORAGE_RECONCILE_REQUIRED`），每行删除仍按它自己的版本号核。

## C. 新增

- `LocalQueue.resolveReconcile(ref, decision: "retry" | "cancel"): Promise<QueuedTask>`：待对账那一条的出口。`retry` 再排一次、立刻到点（照常过执行器和副作用链）；`cancel` 作罢记 `cancelled`。只收 `reconcile-required`，别的状态报 `RUNTIME_OPTIONS_INVALID`（消息写明现在是什么状态）；已 `cancelled` 的再 `cancel` 原样回。SDK 从不自己选 `retry`。`runtime.queue` 上也有。
- 类型 `QueueReconcileDecision = "retry" | "cancel"`。
- `QueueDeps.runner(task, signal: AbortSignal)`：第二个参数是这一次执行的取消信号。只收一个参数的执行器照旧能用。
- `createRuntime({ onQueuedWork })` 的回调多一个参数 `(task, signal: AbortSignal)`。只收一个参数的回调照样能挂。
- `WaitSources.pending(id)` 的返回多一个可选字段 `denied?: true`：审批落定但没给（拒绝 / 调整）。自己实现 `WaitSources` 的不用改；要让审批等待分得清拒绝，就填它，并对审批顺着副作用当前的审批报状态。
- `BackgroundLimits.maxWaitOutputChars?: number`（`config.background.maxWaitOutputChars`）：默认 32,000。`DEFAULT_BACKGROUND_LIMITS` 现为 `{ outliveRun: false, maxPerSession: 16, maxWaitOutputChars: 32000 }`。

## D. 注意事项

- 后台命令的两个上限放在已有的 `config.background` 下（和 `outliveRun` 同一处），不另挂到 `config.orchestration` 下：同一组阈值只有一个入口。
