# composition-misc（R4-13：`OM-C02`、`OM-C09`、`OM-C14`、`OM-C15`、`OM-C16`，另加后台钩子审计、开跑途中撤回的排队输入、取消通知 App 执行器三项跟进）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

- 对 `AuditKind` 做穷举 `switch` 的：多了 `hook-detached-failed`。
- 自己实现 `SubagentRegistry` 的：`claim` 的第一个参数删掉 `onParentUncertain`，接口删掉 `notifyUncertainAncestors`（孩子结果未知不再沿父链去标祖先）。
- 自己实现 `Session.startRun` 的：`options` 多一个可选 `onCarried?: (taken) => void`（装配根靠它知道真正带走了哪几条排队输入；不实现时，途中被撤回的那一条会照旧按开跑时那份进开场）。

## B. 行为变了

1. **自定义 `agent-loop` 也能带记忆**（`OM-C02`）：装了 `agent-loop` 槽、开跑又要召回记忆时不再 `RUNTIME_OPTIONS_INVALID`；召回的记忆照样以数据进循环拿到的配方。
2. **`await-subagents` 分页读回报**（`OM-C09`）：同一个孩子的同一次终态尝试，这一跑里只回放一次，后面的页直接读；`reportOffset` 大于等于全文长度时回空页（`text: ""`、`nextReportOffset: null`、`reportComplete: true`），原来报 `TOOL_ARGUMENTS_INVALID`。负数、非整数仍报 `TOOL_ARGUMENTS_INVALID`。
3. **权限快照**（`OM-C14`）：同一指纹在本进程只落一次盘，后面的 Run 零读零写；临时会话（`sessions.create({ ephemeral: true })`）的快照不落盘，本进程里 `loadPolicySnapshot` 照样取得回，重启后取不到（会话本身也不跨重启）。
4. **孩子结果未知不再连坐父 Run**（`OM-C15`）：以前一个孩子留下未知副作用时，父 Run 被标 `reconcile-required` 并以 `failed EFFECT_RECONCILE_REQUIRED` 收场、同一批后面的派出也不再派；现在只把那个孩子标成 `reconcile-required`（`runtime.subagents.get/list` 可见），父 Run 照常跑完。孩子子树里（含孙辈）只要还有结果未知的写，它的回报就带 `EFFECT_RECONCILE_REQUIRED`（即使它自己 `completed`），一路传到祖先。对账之前，这条会话（及其祖先）**派不出新的孩子**：换个幂等键再派报 `AGENT_CONTROL_INVALID`、什么都不派（同键重派仍回原来那个孩子）。**同一会话的下一次 `startAgentRun` 仍报 `EFFECT_RECONCILE_REQUIRED`**，要先对账；什么都不自动重做。
5. **孩子并发 / 深度上限按这一跑的配置链生效**（`OM-C15`）：场景包配的 `orchestration.subagent.maxDepth` / `maxConcurrent` 不再和 Runtime 那份取小；仍是 App 显式 config › 场景包 › 模块默认。
6. **批准时核原 Review**（`OM-C16`）：每次只查元数据，整份按块读通只在本进程第一次，读通的引用不再重读；读不通的仍判不可用、拒批准。
7. **模型寄信 / 注入不必先 `open()` 收件会话**（`OM-C16`）：`session-send` / `session-inject` 发给本进程还没打开、但盘上在（没清除）的会话时照常入队（原 `DELIVERY_RECIPIENT_INVALID`）。别的应用的、不存在的、已清除的照旧收不到；被拒的那次不会把收件会话留在本进程的名单里。App 直接调 `runtime.delivery.send` 的规则不变。
   - **模型寄出的每一种信都过作用域那一关**（C-11）：`inject`、`status`、`cancel-request` 也要收件会话同一棵会话树或同一张图（原来只核 `request` / `notice` / `reply` / `handoff`，跟着一封没带位置的信回话还能绕开）；跟着一封信回话只能回给它的发件会话（撤回请求只撤自己发给对方的那封）。不合的报 `DELIVERY_SCOPE_REFUSED`、零入队。
8. **开跑途中被撤回的排队输入**：开跑点名要带、在开跑过程中被 `withdrawQueuedInput` 撤回（或被别的一跑带走）的那一条，这一跑不带、不进模型、不算读到，开跑照常；原来整次 `STORAGE_CONFLICT`。开跑时就已不在队列里的点名，仍是 `AGENT_START_INVALID`。
9. **取消一跑时立刻通知 App 的执行器**：取消（含撤权停跑）时，正在执行的那一下工具的 `abort`（`ToolAbort`）立刻响，`signal` 也一起交给执行器；原来只有期限到了才响。执行器停下前交回的结果仍按原样记成那一下的回执，之后这一跑以 `cancelled` 收场、不再出网；终态之后交回的仍进不了 Run。内置 `run-command` 在这种停下时记 `stopReason: "cancelled"`（`exit cancelled`），只有登记的期限到了才是 `timed-out`。
10. **后台钩子出事进审计**：`D-52` 之后在后台跑的事后钩子挂了、超时了或说了 `deny`，Runtime 内置总线记一条 `hook-detached-failed`（`detail` 只有钩子 id、触发点和结果，超时带 `code: "HOOK_TIMED_OUT"`），进 `runtime.ledgerFailures` 与 audit sink / exporter；业务结果不变。同一条钩子、同一个触发点、同一种结果并成一条，`detail` 末尾带次数（`(N times)`）；audit sink / exporter 收到第一次和次数到 2、4、8……的那几次。App 经 `hook-transport` 槽装的自带总线不受影响。

## C. 新增

- `createHookBus({ onDetachedTrouble })` 与类型 `HookBusOptions`、`DetachedHookTrouble`（`{ id, event, outcome: "failed" | "timed-out" | "denied", code? }`）。
- `Session.startRun(…, { onCarried })`。

## D. 注意事项

- 主清单「App 自带的工具执行器要自己听取消信号（#178）」那一条：缺口已补，取消现在真的会响 `abort` / `signal`。建议照旧保留——Work 的 `runTool` 仍要自己听这两个信号并停下；SDK 只通知，不替它停，它不停的话这一跑要等它交回（或等期限）才收场。
- 孩子结果未知时，父 Run 现在会照常跑完：Work 若靠「父 Run 以 `failed EFFECT_RECONCILE_REQUIRED` 收场」来提示对账，改看 `runtime.subagents` 上那个孩子的 `reconcile-required` 或 `effects.readRecovery()`。
- 首字前其余几次串行写与 `onSteer` 刷盘合并（`OM-C14` 余项）、切模型时自动剥离不支持的 `reasoningEffort`（`OM-C15` 余项）、等待按条件索引精准唤醒（`OM-C16` 余项）未在这一刀做，见合入说明。
