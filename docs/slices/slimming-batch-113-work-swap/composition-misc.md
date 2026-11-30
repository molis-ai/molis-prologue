# composition-misc（R4-13：`OM-C02`、`OM-C09`、`OM-C14`、`OM-C15`、`OM-C16`，另加后台钩子审计、开跑途中撤回的排队输入、取消通知 App 执行器三项跟进）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

- 对 `AuditKind` 做穷举 `switch` 的：多了 `hook-detached-failed` 与 `effect-reconciled`（每次 `reconcile` 记一笔：哪一笔、哪种证明、收成了什么，人确认的标 `(confirmed by person)`）。
- 自己实现 `SubagentRegistry` 的：`claim` 的第一个参数删掉 `onParentUncertain`，接口删掉 `notifyUncertainAncestors`（孩子结果未知不再沿父链去标祖先）。
- 自己实现 `Session.startRun` 的：`options` 多一个可选 `onCarried?: (taken) => void`（装配根靠它知道真正带走了哪几条排队输入；不实现时，途中被撤回的那一条会照旧按开跑时那份进开场）。

## B. 行为变了

1. **自定义 `agent-loop` 也能带记忆**（`OM-C02`）：装了 `agent-loop` 槽、开跑又要召回记忆时不再 `RUNTIME_OPTIONS_INVALID`；召回的记忆照样以数据进循环拿到的配方。
2. **`await-subagents` 分页读回报**（`OM-C09`）：同一个孩子的同一次终态尝试，这一跑里只回放一次，后面的页直接读；`reportOffset` 大于等于全文长度时回空页（`text: ""`、`nextReportOffset: null`、`reportComplete: true`），原来报 `TOOL_ARGUMENTS_INVALID`。负数、非整数仍报 `TOOL_ARGUMENTS_INVALID`。
3. **权限快照**（`OM-C14`）：同一指纹在本进程只落一次盘，后面的 Run 零读零写；临时会话（`sessions.create({ ephemeral: true })`）的快照不落盘，本进程里 `loadPolicySnapshot` 照样取得回，重启后取不到（会话本身也不跨重启）。
4. **孩子结果未知不再连坐父 Run**（`OM-C15`）：以前一个孩子留下未知副作用时，父 Run 被标 `reconcile-required` 并以 `failed EFFECT_RECONCILE_REQUIRED` 收场、同一批后面的派出也不再派；现在只把那个孩子标成 `reconcile-required`（`runtime.subagents.get/list` 可见），父 Run 照常跑完。孩子收场那一刻子树里（含孙辈）还有结果未知的写，它的回报另带 `reconcileRequired: true`（说给模型的那几行带 `EFFECT_RECONCILE_REQUIRED`），它自己的 `state` / `error` 照旧；这只是收场那一刻的快照。**同一会话的下一次 `startAgentRun` 仍报 `EFFECT_RECONCILE_REQUIRED`**，要先对账；什么都不自动重做（之后已改为照常开跑、写停住，见 [behaviour-tail](./behaviour-tail.md)）。
   - **一笔未知，整棵树停写**（113-7 H1，方案 A）：一棵会话树（按树根认：那条会话、它的祖先、祖先派出的其他孩子）里有一笔结果未知的写（派出去了、没有结果；明确失败、执行前被拒的不算；只认效果链上真正结果未知的那几笔（`reconcile-required`，重启时按 Host 派出栅栏重新分类）；一个崩掉、没有回报却也没有未知写的孩子不让树停）时，树里每条会话的改写类调用（`read` 之外）与新派出都停在门口，报 `EFFECT_PAUSED_FOR_RECONCILE`：执行器零调用、不吃工具次数、不把 Run 推进失败或对账态，重复撞上只得到常规的重复提醒；读、提问、会话之间的投递（`session-send` 的回信 / 通知 / 请求与 `session-inject`：只写进投递队列，不是外部写；只认内置执行器答的、`local_write` 那一档的这两样——App 另登记的更严同名工具或 App 自己的执行器答它时算外部写，照停）与给人的最后一段话照常。出现时往树里每一条正在跑的 Run 发 `effect-unknown`（`effectRef`、`session`、`rootSession`、`effectKind`、`summary`）；没有 Run 在跑时没人收到它，App 按 `effects.readRecovery()` 看。人批完、派出之前再查一次，那时树已停写的那一笔撤成 `cancelled`、什么都不派。说给模型的话只带工具名（或动作类别）与副作用档，不带参数或命令行。App 经 `runtime.effects.reconcile` 收口之后同一跑里当场恢复，不重启、不重派；别的会话树不受影响。换个幂等键再派同一件事同样被停住（同键重派仍回原来那个孩子）。权威的那一道在效果链派出前（写链里、落 `dispatching` 之前）：钩子跑得慢、等人批、排队等文件租约之后才派的那一笔，都在那里撤成 `cancelled`、Host 那边一行都不开（这样撤掉的不作数：收口之后同一跑里同样的写是新的一笔；人或 App 撤掉的照旧不复活）；工具调用器门口那一道只是提前停（不进执行器、不吃次数）。停写只管这一棵会话树：同一张任务图上、却不在这棵树里的会话（图上的同伴）不停，停着的会话照样能给它们发信（方案 A 的范围）。开跑那一道门也只看这条会话往下的子树里有没有开着的未知写：一个崩掉、没有可靠终态却没有未知写的孩子不再把父会话的下一次开跑永远挡在门外。
   - **三种收口证明**（`runtime.effects.reconcile(ref, proof)`，都只收口、不再做）：`host-receipt`（Host 回执）；`known-not-happened`（带理由，这一笔收成 `failed`）；`person-confirmed-happened`（新增，人确认已经发生，`why` 可选，收成 `completed`、没有 Host 回执，`Effect.confirmedBy` 记 `{ by: "person", why? }`（只在这份证明真把它收了口时才记；Host 那边没有这一行时也照人说的收成 `completed`）；树里正在跑的 Run 在下一次工具结果后面读到一句确定性提醒「人确认已经做完，别再做」）。SDK 不核是不是真人，由 App 担保；模型与工具够不着这个入口。
5. **孩子并发 / 深度上限按这一跑的配置链生效**（`OM-C15`）：场景包配的 `orchestration.subagent.maxDepth` / `maxConcurrent` 不再和 Runtime 那份取小；仍是 App 显式 config › 场景包 › 模块默认。
6. **批准时核原 Review**（`OM-C16`）：每次只查元数据，整份按块读通只在本进程第一次，读通的引用不再重读；读不通的仍判不可用、拒批准。
7. **模型寄信 / 注入不必先 `open()` 收件会话**（`OM-C16`）：`session-send` / `session-inject` 发给本进程还没打开、但盘上在（没清除）的会话时照常入队（原 `DELIVERY_RECIPIENT_INVALID`）。别的应用的、不存在的、已清除的照旧收不到；被拒的那次不会把收件会话留在本进程的名单里。注意：模型经 `session-create` / `session-fork` 建出来的会话不在子任务那棵会话树里，`session-inject` / `session-send` 发给它们报 `DELIVERY_SCOPE_REFUSED`，除非双方在同一张图上持有步骤。App 直接调 `runtime.delivery.send` 的规则不变。
   - **模型寄出的每一种信都过作用域那一关**（C-11）：`inject`、`status`、`cancel-request` 也要收件会话同一棵会话树或同一张图（原来只核 `request` / `notice` / `reply` / `handoff`，跟着一封没带位置的信回话还能绕开）；跟着一封信回话只能回给它的发件会话（撤回请求只撤自己发给对方的那封）；原信带位置时，那一步现在的持有者也算（父步骤换手之后，孩子的回信由新持有者收到）。不合的报 `DELIVERY_SCOPE_REFUSED`、零入队。
8. **开跑途中被撤回的排队输入**：开跑点名要带、在开跑过程中被 `withdrawQueuedInput` 撤回（或被别的一跑带走）的那一条，这一跑不带、不进模型、不算读到，开跑照常；原来整次 `STORAGE_CONFLICT`。开跑时就已不在队列里的点名，仍是 `AGENT_START_INVALID`。
9. **取消一跑时立刻通知 App 的执行器**：取消（含撤权停跑）时，正在执行的那一下工具的 `abort`（`ToolAbort`）立刻响，`signal` 也一起交给执行器；原来只有期限到了才响。执行器停下前交回的结果仍按原样记成那一下的回执，之后这一跑以 `cancelled` 收场、不再出网；终态之后交回的仍进不了 Run。内置 `run-command` 在这种停下时记 `stopReason: "cancelled"`（`exit cancelled`），只有登记的期限到了才是 `timed-out`。
10. **后台钩子出事进审计**：`D-52` 之后在后台跑的事后钩子挂了、超时了或说了 `deny`，Runtime 内置总线记一条 `hook-detached-failed`（`detail` 只有钩子 id、触发点和结果，超时带 `code: "HOOK_TIMED_OUT"`），进 `runtime.ledgerFailures` 与 audit sink / exporter；业务结果不变。同一条钩子、同一个触发点、同一种结果按次数抽样：第 1、2、4、8……次各记一条（各自新的 `seq`，数字 `count` 是到这一次为止的次数），其余只计数，N 次失败只留下约 log₂N 条。App 经 `hook-transport` 槽装的自带总线不受影响。

## C. 新增

- `createHookBus({ onDetachedTrouble })` 与类型 `HookBusOptions`、`DetachedHookTrouble`（`{ id, event, outcome: "failed" | "timed-out" | "denied", code? }`）。
- `Session.startRun(…, { onCarried })`。
- `SubagentReport.reconcileRequired?: true`（孩子收场那一刻子树里还有结果未知的写）。
- `DispatchProof` 多一种 `{ kind: "person-confirmed-happened"; why?: string }`；`Effect.confirmedBy?: EffectConfirmation`（`{ by: "person"; why?: string }`），类型 `EffectConfirmation`。三台 Host（Node / 内存 / Tauri，Rust `DispatchProof::PersonConfirmedHappened`）把这一笔的派出栅栏收成「已派出、成功、无回执 id」。
- 事件 `effect-unknown`（`effectRef`、`session`、`rootSession`、`effectKind`、`summary`），发到那棵会话树里每一条正在跑的 Run。
- 错误码 `EFFECT_PAUSED_FOR_RECONCILE`（改写类调用 / 新派出因树里有未知写而停住；不是失败、不推进对账态）。
- `ToolInvoker.pausedFor?(name)`：循环在记工具次数之前问它。自己实现 `ToolInvoker` 的可以不实现它，那样暂停的调用照样在 `invoke` 里被停住（报同一个码、执行器零调用），只是会先记一次工具次数。
- `AuditEntry.count?: number`：`hook-detached-failed` 第 1、2、4、8……次各记一条（各自新的 `seq`），`count` 是到这一次为止的次数。

## D. 注意事项

- 主清单「App 自带的工具执行器要自己听取消信号（#178）」那一条：缺口已补，取消现在真的会响 `abort` / `signal`。建议照旧保留——Work 的 `runTool` 仍要自己听这两个信号并停下；SDK 只通知，不替它停，它不停的话这一跑要等它交回（或等期限）才收场。
- **Work 的对账入口要覆盖孩子留下的未知写**：未知写可能出在孩子会话里，而停写的是整棵树。按 `effect-unknown.rootSession` 在根会话下挂对账卡，收口走 `runtime.effects.reconcile`（三种证明之一）；不收口，整棵树一直停写（读照常）。
- 对 `PrologueErrorCode` 或 `ModelEvent.type` 做穷举 `switch` 的：多了 `EFFECT_PAUSED_FOR_RECONCILE` 与 `effect-unknown`。
- 孩子结果未知时，父 Run 现在会照常跑完：Work 若靠「父 Run 以 `failed EFFECT_RECONCILE_REQUIRED` 收场」来提示对账，改看 `runtime.subagents` 上那个孩子的 `reconcile-required` 或 `effects.readRecovery()`。
- 首字前其余几次串行写与 `onSteer` 刷盘合并（`OM-C14` 余项）、切模型时自动剥离不支持的 `reasoningEffort`（`OM-C15` 余项）、等待按条件索引精准唤醒（`OM-C16` 余项）未在这一刀做，见合入说明。
- ~~已知缺口（本刀未修，原有行为）：模型的 `session-archive` / `session-fork` 可以指向这台 Runtime 盘上任何一条会话，不过作用域那一关。~~ 已修，见 [behaviour-tail](./behaviour-tail.md)。
