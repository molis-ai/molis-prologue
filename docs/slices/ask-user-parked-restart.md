# 等人回答的那一跑活过正常关机

> 状态：done（2026-10-17）。消费侧（Molis 交互线 BL-156，Molis `specs/ai-interaction-experience` §15.9）点名的缺口，不是队列上的新项，不改 [`requirement-order.md`](./requirement-order.md) 的勾选。接着 [Run 恢复](./run-recovery.md) 与 [待审文件操作的关闭收口](./effect-wait-shutdown.md)：前者只能关掉中断的一跑，后者让关机取消所有活的等待。

## 完成后能做什么

1. 正常关机时，一跑若只在等人回答一道题（`ask-user` 的文字或问卷题），不结束：执行者封口，题在盘上仍开着，Run 记录多一个停放标记（题号，和这一跑当时绑着的板上一步：板、节点、代次）。
2. 重开后 `inspectRecovery` 列出它：`parked` 指着那道题，`canAnswer` 说现在能不能回答。
3. `sessions.answerInterrupted(session, run, expectedVersion, pending, answer, { assertBeforeAnswer })` 回答它：这一跑以 `RUN_INTERRUPTED` 收场，那道题在 `run-recovered` 里记成 `answered: true`，答案以人的身份、以 `answer.<题号>` 为键排进这条会话。SDK 不开跑；App 用 `queued: "carry"` 开下一跑，模型看到「你问了什么、人答了什么」，作为数据，不是工具结果。
4. 停放期间这条会话不开新的一跑（`SESSION_RUN_PARKED`）；答案已收下、还没交出时也不开（`SESSION_RECOVERY_BUSY`）。题过期或被取消后不再挡着，它绑着的板上那一步和强杀留下的一样收（113-7 `OM-O10`）：子树里没有结果未知的写，尝试 `settled`（`RUN_INTERRUPTED`）、节点回 `blocked`、孩子的步骤交还派出方；有（或效果账读不全）就进 `needs-reconciliation`，等人裁定。
5. 没有停放标记的崩溃孤儿与原来逐字相同。

## 当前问题与证据

- Molis AC-07：问题卡片等人回答时宿主重启，回来后这道题只能关掉，人答不了（Molis `tests/interaction-recovery.test.ts` 的重启用例因此从 #659 拿掉）。
- 原因（Prologue `d2b3daa3` 读源码）：题落盘、重启后还在；但等它的是内存里挂着的工具调用，关机时 `endLiveWaits` 把它取消，跑以 `cancelled` 结束；强杀时留下孤儿，只能 `recoverRun` 关掉。

## 调用链与写主人

```text
关机 runtimeShutdown
→ parkWaitingRuns（run-parking.ts）：逐个活的跑判定够不够格（见「四层」的硬边界），够格的
  → 封口（Run 的 onSealable：之后 emit / cancel / 进展写入都不做；驱动器经 onSeal 收到通知后立刻返回，
    finally 清掉这一跑在本进程里的墙钟定时器、网络边界与订阅，进程不再被它拖住）
  → parkRunRecord：Run 记录同一份正文、元数据多 parked: { pending, step?: { board, node, generation } }（step 取自 boards.attemptOf）
  → 从 live / liveRuns 拿掉，记进 ParkedRuns
→ endLiveWaits({ park })：park 里的题摘下等待者（不唤醒、清期限定时器与取消监听），其余照旧取消

重开 restoreDurableState
→ listUnfinishedRuns 带出 parkedOn → ParkedRuns；读不出就 ParkedRuns.unknown（所有开跑 SESSION_HISTORY_UNAVAILABLE）
→ recoverAttempts 跳过停放的跑（它的尝试仍 running）
→ 句柄发布前对有停放跑的会话 inspectRecovery 一次（补做，见下）

开跑 Session.startRun / startAgentRun（claimAtStart 之前）
→ parkedRunCheck：这条会话有停放的跑时先按 Host 的钟 sweep，题开着 SESSION_RUN_PARKED，已结算 SESSION_RECOVERY_BUSY

回答 sessions.answerInterrupted（session-recovery.ts，按会话独占，忙就 SESSION_RECOVERY_BUSY）
→ 会话现在是 active（SESSION_NOT_ACTIVE）
→ 题是这一跑问的（RUN_NOT_REPLAYABLE）；已结算 → 先补做再 PENDING_ALREADY_SETTLED；过期 PENDING_EXPIRED
→ 这一跑停放在这道题上（RUN_NOT_REPLAYABLE）、版本没变（SESSION_HISTORY_UNAVAILABLE）、没有拦截（EFFECT_RECONCILE_REQUIRED）
→ 第 1 笔 pendings.answer(…, { assertBeforeAnswer })：在等待账的临界区里、落盘的正前方同步核，和写入之间不让出事件循环：
    标记里的那一步还在、没结束（TASKBOARD_CONFLICT）、代次没变（TASKBOARD_STALE_GENERATION）
    App 的 assertBeforeAnswer()（抛什么就是什么；返回 Promise 是 RUN_NOT_REPLAYABLE）
  → 都过了才写：题结算，答案在等待账里
→ 第 2 笔 closeInterruptedRun({ answered })：Run 终态、会话目录、排队的答案同一个 commitBatch；然后那次尝试收成 settled
```

写主人不变：题与答案归等待账，Run 终态与会话排队归 Session，尝试归任务板。停放标记是 Run 记录上的一个字段，交出或关掉时随终态写入去掉。

**补做（幂等）。** 第 1 笔落了、第 2 笔没落（两次写之间崩了），等待账里有答案，Run 记录还停放着。`inspectRecovery`、`answerInterrupted`（得 `PENDING_ALREADY_SETTLED` 之前）、`recoverRun` 和重开时，凡停放的题已结算而这一跑没交出，就从等待账里的答案再做第 2 笔。答案以题号为键进排队，同键已在就不再排，所以无论补几次，排队里只有一条。

第 2 笔是一个 `commitBatch`：写失败时整笔回滚，但进程可能死在它的几次写之间（Node 与 Tauri 的 Host 按顺序写）。所以交出答案时排队那一条排在最前：死在中间，答案已在排队、Run 仍停放，补做收场时同键不再排；不会出现 Run 已收场而答案丢了、又没有谁再来补的情形。

## 四层

- **硬边界：** 只停放唯一在飞的是这一道题的跑：本进程里这一跑只有这一个活的等待，是文字或问卷题；没有结果未知的操作；没有还在跑的后代子任务或后台命令；落盘（非临时会话）。`ask-user` 不提前开跑、同一批工具顺序执行，所以等它时其余都已结束。标记写不下去，这道题照原规则取消，这一跑留成崩溃那样的孤儿，记 `run-park-failed`。停放标记只记题号和当时是哪一步、哪一代；谁能回答在回答那一刻按当时的事实判断，标记不授予任何权。App 要等的检查（项目、插件、网关）在调 `answerInterrupted` 之前做完，`assertBeforeAnswer` 只按版本或令牌同步再核一次，和写入在同一个临界区里，撤权落不进检查与写入之间。拒绝时（`SESSION_RUN_PARKED`、`SESSION_RECOVERY_BUSY` 及回答前的每一项核对）什么都不写。
- **可替换：** 无。
- **App 可配：** `answerInterrupted` 的 `assertBeforeAnswer`：App 的最后一道同步核对（同 `switchModel` 的 `beforeAccept`：返回 Promise 算违约），在 SDK 的核对之后、第一笔写的正前方；它抛错就什么都不写。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：关机停放与封口、`endLiveWaits({ park })`、`PendingLedger.readSettlement`、停放标记、启动扫描与开跑拦截、`answerInterrupted`、补做、`recoverRun` 对停放跑的处理（已答则交出，未答则同孤儿关掉、尝试进 `needs-reconciliation`）、两个错误码、恢复事实里的 `answeredQuestions`、审计种类 `run-park-failed` / `run-park-delivery-failed`。
- 不包含：替 App 开下一跑；接着原来那次工具调用往下跑（跑已经结束，下一跑是新的一跑）；停放命令、审批或别的等待；强杀时的停放（没有关机这一步，照旧是孤儿）。
- 调用方看得见的变化：会话正在被恢复时，`recoverRun`、开跑与 Agent 准入（`admitAgentStart`）原来报 `EFFECT_RECONCILE_REQUIRED`，现在报 `SESSION_RECOVERY_BUSY`；`startAgentRun` 与会话开跑新增两种拒绝：`SESSION_RUN_PARKED`，以及重开时读不出哪些跑停放着时的 `SESSION_HISTORY_UNAVAILABLE`；`inspectRecovery` 现在会写盘（按 Host 的钟定死过期的题、交出已回答的答案、收过期停放跑的板上账）。有未知操作、版本过期等真要对账的情形仍是 `EFFECT_RECONCILE_REQUIRED`。

## 允许修改路径

`packages/sdk/src/composition/core/{agent-run-drive,run-parking,session-recovery,runtime-lifecycle,runtime-facades,runtime-scope,runtime,session-surface,assemble-orchestration,assemble-domains,assemble-recovery,attempt-recovery,start-agent-run,agent-run-admission,system-tools-agent}.ts`、`packages/sdk/src/session/core/{records,run-journal,run,session,recovery,input-queue,conversation,index}.ts`、`packages/sdk/src/effect-policy/core/{pending,pending-wait,chain,index}.ts`、`packages/sdk/src/effect-policy/api/index.ts`、`packages/sdk/src/index.ts`、`packages/sdk/src/kernel/core/error.ts`、`packages/sdk/src/model/core/types.ts`、`packages/sdk/src/observability/core/audit.ts`、`packages/sdk/src/session/README.md`、`packages/sdk/src/effect-policy/README.md`、`packages/sdk/test/ask-user-parked-restart.live.test.ts`、`packages/sdk/test/fixtures/run-recovery-child.mjs`（`park` 模式）、`packages/sdk/test/run-recovery.live.test.ts`（忙时的码）、本文件与切片 README。

## 正常 / 失败 / 取消 / 恢复

- 正常：关机 → 重开 → `inspectRecovery` 见 `canAnswer` → `answerInterrupted` → App 带着排队开下一跑。
- 失败：停放标记写不下 → 照原规则取消，记 `run-park-failed`；第 2 笔写不下 → 答案已收下，`answerInterrupted` 照常返回（报告里这道题 `answered`、跑仍停放），记 `run-park-delivery-failed`，由补做接着做完，其间开跑得 `SESSION_RECOVERY_BUSY`。
- 取消：封口之后旧执行者的 `cancel` 不写任何东西；题过期或被取消后，这一跑与孤儿相同，可 `recoverRun` 关掉，不再挡开跑。板上的账由 `releaseParkedRun` 收（尝试与节点进 `needs-reconciliation`，从停放里去掉），一处写、三处调：停机期间过期的在重开时（等待账读回并按 Host 的钟 sweep 之后，只把题还开着或已回答、还没交出的留作停放，其余落到尝试对账，与强杀相同）；运行中过期的在下一次开跑前的检查里或下一次查看里；不带答案关掉的在 `recoverRun` 里。
- 恢复：补做见上。重开时读不出哪些跑停放着，所有开跑 `SESSION_HISTORY_UNAVAILABLE`，不当成没有。

## 验证与完成标准

`ask-user-parked-restart.live.test.ts`（真实 Node Host、真实磁盘、本机回环的真实 HTTP 模型流；崩溃孤儿用真实子进程强杀）：

1. 正常关机后旧执行者再 `cancel` 一次也不写盘、不发终态；重开后题仍开着、`canAnswer`；回答一次只排一条（键 `answer.<题号>`、人的身份、来自那一跑）；再答 `PENDING_ALREADY_SETTLED` 且仍是一条；下一跑的真实请求体里有题、答案和 `answered-after-interruption`。
2. 两次写之间崩溃（第 2 笔的 `commitBatch` 注入失败）：题已结算、排队为空，开跑 `SESSION_RECOVERY_BUSY` 且零写入；分别由重开、`inspectRecovery`、再答补做，排队里只有一条，再查看不增加，下一跑带着答案。第 2 笔写到一半（排队那一条已落、Run 终态没落）：开跑仍 `SESSION_RECOVERY_BUSY`，重开时收场，排队里仍只有一条。
3. `assertBeforeAnswer` 抛错：原样拒绝，零写入，题仍开着、没排队，之后同一道题照常答得了。返回 Promise：`RUN_NOT_REPLAYABLE`，零写入。它和第一笔写之间不让出事件循环：在它里面用 `setImmediate` 排下的撤权落地时，结算那一笔已经发出（在两者之间加一次计时器等待就变红）。会话已归档：`SESSION_NOT_ACTIVE`，`assertBeforeAnswer` 没被调用，零写入。
4. `SESSION_RUN_PARKED`：题开着时这条会话开跑被拒、零写入、零模型请求；别的会话不受影响。`SESSION_RECOVERY_BUSY`：两处同时回答，一处收下、一处 `SESSION_RECOVERY_BUSY`，排队里只有收下的那一条。
5. 过期：停放的题过期后回答得 `PENDING_EXPIRED`，不排队，这条会话能开新的一跑。绑着板上一步时：停机期间过期，重开后那一步回 `blocked`、尝试 `settled`（`RUN_INTERRUPTED`，与强杀那条同样的断言；子树里有结果未知的写时仍进 `needs-reconciliation`，113-7 `OM-O10`）；运行中过期，过期前开跑得 `SESSION_RUN_PARKED`，过期后能开跑、那一步同样收。
6. 绑着板上一步：重开后那次尝试仍 `running`（去掉跳过就变红），交出后收成 `settled`；标记里记着停放时的板、节点与代次；那一步换手后回答得 `TASKBOARD_STALE_GENERATION`，`assertBeforeAnswer` 没被调用，零写入。
7. 崩溃孤儿（强杀时在等题）：`parked` 为空、`canAnswer` 为假，回答得 `RUN_NOT_REPLAYABLE` 且零写入，`recoverRun` 照旧关掉、题取消、不排队。
8. 停放之后进程自己退出：子进程里一跑问了题（走到题时写一行 `asked`，限时 30 秒，由机器负载决定）、正常关机停放，子进程不靠强杀、关机后 5 秒内以 0 退出（墙钟预算是默认的 15 分钟），重开后这一跑确实停放在题上、`canAnswer`。去掉驱动器里的封口返回，子进程走到题 20 秒后仍活着、变红。子进程不带 `NODE_USE_SYSTEM_CA`：带着它，Node 退出时要等载入系统证书的线程，负载下要几秒，那是 Node 自己的退出，不是这一跑的句柄。

另跑了相关的既有用例（`run-recovery.live`、`attempt-recovery*`、`pending*`、`ask-user*`、`input-queue*`、`session-*`、`taskboard-waits*`、`effect-*`、`subagent-recovery*`，以及所有用到 `shutdown()`、`recoverRun`、`inspectRecovery`、`ask-user` 的文件）。唯一的预期变化是 `run-recovery.live` 里会话正在开跑时的 `recoverRun`：`EFFECT_RECONCILE_REQUIRED` → `SESSION_RECOVERY_BUSY`。

2026-11-17 子代理补口：持久子 Run 同样可按唯一问题、无活跃后代或后台命令、无未知副作用及可封口条件停放；原先排除子代理的范围由[可信子输入合同](subagent-user-input.md)扩展。恢复回答只交给原 child Session，当前父子/任务权限保持，父 Run 不自启。
