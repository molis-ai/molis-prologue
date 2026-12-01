# 编排：子任务登记与恢复（113-7 R4-11：`OM-O02`、`OM-O03`、`OM-O07`、`OM-O10`、`OM-O11`）

## A. 必须改

（无。没有删除或改名的导出、错误码、事件种类，没有新增必填参数；已有类型只多了可选字段。）

## B. 行为变了

1. **重启后没有可靠终态的子任务收成失败，不再一律对账**（`OM-O02`）。进程没了时还没走完的孩子（那一跑被截断、它的会话已经不在、历史读不出来）在 `runtime.subagents.list()` / `get()` 上是 `failed`，回报带 `error.code: "RUN_INTERRUPTED"`（读历史出错时是那次的错误码），原来是 `reconcile-required`。父会话不再被一个没人能收口的孩子挡住；`continue` 可以直接续它（原来报 `STORAGE_RECONCILE_REQUIRED`），`cancel` 是空操作（原来报 `SUBAGENT_NOT_RUNNING`）。
   - 仍是 `reconcile-required` 的：孩子的子树里还开着结果未知的写（效果链上 `reconcile-required`、不是读的那几笔）；效果账读不全（`effects.effectRecoveryIssue`）说不清有没有；孩子停放在一道题上、等回答交出。
   - 落盘时已经记下终态的孩子照它的终态收，会话没了或历史读不出来也不改判。
   - 只读的未知效果不再让孩子（以及持有它目录的祖先）停在 `reconcile-required`。
2. **重启后板上被截断、没有结果未知的写的尝试不进对账**（`OM-O10`）。尝试记 `settled`、`reason.code: "RUN_INTERRUPTED"`，节点还在 `running` 就回 `blocked`（原来尝试与节点都进 `needs-reconciliation`）；孩子的步骤交还派出方（`handed-over` 事件、进展里多一条交接）。`blocked` 的步骤 `retry` / 改派直接收。那一跑带着结果未知的写、或效果账读不全时，照旧 `needs-reconciliation`。
3. **停放在题上的跑不再等它的题时**（题过期、被取消、或不带答案 `recoverRun` 关掉）同第 2 条的「没有未知写」那一支：尝试 `settled`（`RUN_INTERRUPTED`）、节点 `blocked`、孩子的步骤交还派出方。原来节点进 `needs-reconciliation`。只有一笔只读的未知效果的跑现在也能停放。
4. **只读子代理同根共享**（`OM-O03`）：派出时冻住 `sandbox: "read-only"` 的孩子（只读分叉、只读根）可以和别的只读孩子同时拿同一个分配目录；会写的仍独占，两边任一方是会写的照旧 `SUBAGENT_ROOT_OCCUPIED`。
5. **转向超长截断，不再拒**（`OM-O03`）：`steer-subagent` 与 `registry.steer` 的话超过上限时留前面那段、以 `…` 收尾照样送到（原来报 `AGENT_CONTROL_INVALID`）。上限默认仍是 `MAX_STEER_CHARS`（2000），可配（见 C）。空话照旧 `AGENT_CONTROL_INVALID`。
6. **`await-subagents` / `registry.wait` 由事件叫醒**（`OM-O03`）：不再每 25 ms 看一眼；孩子一收场立刻返回，超时只挂一个定时器并在返回时收掉。超时与结果的语义不变。
7. **孩子新建的那一步跟着派出方那一步的失败策略**（`OM-O07`）：`dispatch-subagent` 不点名 `node` 时新建的 `<父步骤>.<键>` 的 `onFailure` 取父步骤的（原来写死 `block-for-human`）。
8. **续跑子代理只在相关的板改动上核任务凭据**（`OM-O07`）：只看自己那块板上自己那一步、它上面几步的改动和整板取消；别的板、别的步骤的改动不再触发核对。被改派 / 换代时照旧当场取消。
9. **App 协作口的答复超长截断，不改判**（`OM-O11`）：`admitDispatch` 拒绝时的 `code` 超过 64 字留前 64 字、`note` 超过 200 字截断以 `…` 收尾，照样按 App 给的码拒（原来整条改判 `HOST_FAILED`）；同意带的 `reservation` 超过 200 字截断后记在尝试上、照样派出（原来改判拒绝）；`reservation` 不是非空字符串就当没带、照样同意。`startContinuation` 的 `refused` / `later` 同样截断（原来码超长改判 `HOST_FAILED`、说明超长丢掉）。认不出是同意还是拒绝（不是对象、`admit` 不是布尔、拒绝不带码）仍是 `HOST_FAILED`。
10. **接续的材料放失败不再永久卡住**（`OM-O11`）：那一次照实失败（错误码不变），同一个请求键下一次 push / 开跑重新放；每一笔按键只放一次，不会放两份。

## C. 新增

- `SubagentLimits.maxSteerChars?: number`，`config.orchestration.subagent.maxSteerChars`：一条转向留多长，默认 `MAX_STEER_CHARS`（2000）；小于 1 按默认。`DEFAULT_SUBAGENT_LIMITS` 多了这一项。
- `createSubagentRegistry` 的入参：可选 `maxSteerChars`；`sleep(ms, signal?)` 多了可选的 `AbortSignal`（等待返回时中止那一觉；只收一个参数的旧实现照样可用，只是定时器挂到时候）。

## D. 注意事项

- App 拿 `reservation` 回来核对时，让它不超过 200 字（`MAX_DISPATCH_RESERVATION_CHARS`）；超过的记在尝试上的是截断后的。
- `running → ready` 不是板允许的转换，所以被截断的步骤回的是 `blocked`，不是 `ready`；要接着干用 `retry`（回到 `not-started`，依赖满足即 `ready`）。
- 停放在题上的孩子重启后仍是 `reconcile-required`，回答交出、那一跑关掉之后有终态；题过期时步骤按第 3 条收，孩子要 `recoverRun` 关掉那一跑之后才有终态（与原来相同）。
