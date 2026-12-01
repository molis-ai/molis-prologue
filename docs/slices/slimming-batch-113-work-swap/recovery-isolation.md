# 恢复与坏行隔离（113-7 R4-10：`S-02` 坏记录部分、`E-04`、`OM-C17`、`OM-C18`，以及 R4-11 余项）

## A. 必须改

（无。没有删除或改名的导出、错误码、事件种类、`AuditKind`，没有新增必填参数；已有类型只多了可选字段与可选方法。）

## B. 行为变了

1. **一条坏的 Run 记录不再让整次读失败**（`S-02`）。`runtime.listOpenWork()` 的 `runs` 不再因为一条元数据读不出的 Run 记录整类进 `unavailable`：别的照常列，那一条单独列成 `run`（`why` 说「could not be read; whether it ended is unknown」，`id` 是读得出的跑编号，读不出时是盘上的记录编号；这一进程里正跑着的那一跑照常按它列一次）。重启时那一跑按「没结束」算（孩子与板上的尝试按被截断收，子树里有未知写照样进对账），`runtime.ledgerFailures` 多一条 `stored-row-skipped`；不再因此让每条会话开跑都报 `SESSION_HISTORY_UNAVAILABLE`。只有 Run 记录整种列不出来时才那样。
2. **一条坏的效果 / 等待记录不再是全局毒丸**（`E-04`）。
   - 原来：一条读不出的效果记录让 `effects.effectRecoveryIssue` 有值，于是**每一次** `startAgentRun` 报 `EFFECT_RECONCILE_REQUIRED`、`listOpenWork` 的 `effect` 整类 `unavailable`、所有孩子投影成对账、所有会话的 `recoverRun` 都被挡；一条读不出的等待记录让 `pendingRecoveryIssue` 有值，`listOpenWork` 的 `pending` 整类 `unavailable`，`readByOrigin` 对每条会话都抛错。
   - 现在：那一条单独跳过（记 `stored-row-skipped`），别的照常读回、照常可用。`effectRecoveryIssue` / `pendingRecoveryIssue` 只在整种列不出来时才有。
   - 跳过的效果记录按元数据判：记着已了结、没派出过、或是读的，不挡任何东西；其余（含元数据读不出）按「可能是一笔已派出、结果未知的写」处理——它所在的会话树停写（读、提问、回答照常，改写与新派出报 `EFFECT_PAUSED_FOR_RECONCILE`，说给模型的话是「effect … (its stored record could not be read)」），子任务投影与板上的尝试按有未知写收；说不出归属的停每一棵树。`effects.get(那一笔)` 与同指纹的 `effects.find` 报 `STORAGE_RECONCILE_REQUIRED`，不当成没有。
   - 那几条出现在：`effects.unreadableRecords()`、`effects.readRecovery().unavailable`（带 `id` / `session` / `run`）、`listOpenWork` 的 `effect`（只列可能是未知写的）与 `pending` 项里。
3. **开跑不再因效果账读不全整机拒跑**（`E-04`）。`startAgentRun` 不再报「This session's side-effect ledger could not be recovered」那一条 `EFFECT_RECONCILE_REQUIRED`；整本效果账读不出时每一棵会话树停写（同第 2 条那两道门），读与回答照常。
4. **缺原审查的待审不再让整本账读不出**（`E-04`「缺预览按需重建」）。启动时不再整读原审查；那道审批照样在待办里，批准那一下现查、读不通照旧拒（`EFFECT_NOT_AUTHORIZED`），拒绝与取消照常；同一件事在新的一跑里再提，会带着新生成的审查成为新的一笔。`listOpenWork().unavailable` 不再因它有值。
5. **等它的审批题没了的那一笔、批的那一笔没了的审批题**：前者照旧收成拒，后者照旧不装回可批的集合，但都不再让整类来源 `unavailable`；后者作为坏行列在 `unreadableRecords()` 里。
6. **`recoverRun`（`sessions.recovery.inspect / close`）只被本会话的坏行挡**（`E-04`、`OM-C18`）。整类读不出照旧挡每一跑；单条坏行只挡它那条会话（那一跑，或说不出是哪一跑时整条会话），说不出归属的效果坏行挡每一跑。别的会话里的坏行不再挡这里。`close` 复用查看那一次读到的账与等待，只有真取消 / 收口了什么才再查看一次。
7. **板上「Run 其实已有终态」的尝试也看子树**（R4-11 余项 1，底线 #3）。终态落盘了、收场那一笔没写的尝试，子树里（派出的孩子、孙辈、模型建出的会话）还开着未知写时：节点还在 `running` 就进 `needs-reconciliation`，尝试记 `needs-reconciliation`（`RUN_INTERRUPTED`），**不交还**派出方，`retry` 被拒（原来照样交还、尝试 `settled`）。没有未知写时与原来相同。
8. **登记表投影按两种边认子树**（R4-11 余项 2）。`runtime.subagents.list()/get()` 的 `reconcile-required` 投影现在也认模型经 `session-create` / `session-fork` 建出的会话（原来只认派出边）：孩子底下模型建的会话里有未知写，孩子投影成 `reconcile-required`，收口后回到它自己的终态。
9. **会话树一行坏了不再静默少一条边、也不再让启动失败**（R4-11 余项 3）。原来：形状不对的那一行静默跳过；某一行正文读不出时整张表读不出、`createRuntime` 失败。现在：都不拦启动，记一条 `stored-row-skipped`；那条会话（读不出是哪条时为全部）的未知写算进每一棵会话树——停写与板上 / 停放的尝试判定都按有处理（收紧，不扩作用域：寄信、注入、分叉够得着谁不变）。
10. **两次恢复之间判断翻转**（R4-11 余项 4，部分）。上一次恢复已把节点转进 `needs-reconciliation`、尝试没收就断了的，这一次尝试跟着节点收成 `needs-reconciliation`、不交还（原来按此刻的判断可能收成 `settled` 并交还）。
11. **停放那道题读不出**：重启时那一跑不再按停放挡着这条会话（记 `stored-row-skipped`，板上按被截断收），原来整个 `createRuntime` 失败。

## C. 新增

- `EffectChain.unreadableRecords?(): readonly UnreadableRecord[]`（`runtime.effects` 上总是有）：启动读回时单独跳过、还没清掉的坏行。
- `EffectChain.clearUnreadable?(ref: ExactRef<"effect"> | ExactRef<"pending">, proof?: DispatchProof): Promise<void>`（`runtime.effects` 上总是有）：收口一条坏行，从盘上墓碑它，挂着的停写随之解除。`unknownOutcome` 的那一条要 `known-not-happened` 或 `person-confirmed-happened`（App 担保，同 `reconcile`），否则 `EFFECT_RECONCILE_REQUIRED`；别的不要证明。不是坏行就什么都不做（幂等）。审计记一条 `effect-reconciled`（`… (unreadable): <proof> -> cleared` / `-> refused`）。
- 类型 `UnreadableRecord { kind: "effect" | "pending"; id; session?; run?; unknownOutcome }`（从 `@prologue/sdk` 导出）。
- `EffectRecoveryReport.unavailable[]` 多了可选 `id` / `session` / `run`（单条坏行时有，整类读不出时没有）。
- `createSubagentRegistry` 入参多了可选 `treeEdges?: () => readonly SessionTreeEdge[]`（登记表之外的会话树边）。

## D. 注意事项

- Work 展示「哪条记录坏了」：读 `effects.readRecovery().unavailable` 里带 `id` 的那几条，或 `effects.unreadableRecords()`；处理按钮调 `effects.clearUnreadable(ref, proof)`。可能是未知写的那一条要人确认「确实没发生 / 确实已发生」再清。
- 清掉的是 SDK 这一侧的记录；Host 派出栅栏里按指纹记着的那一行（若有）不动——坏行的指纹读不出，核不了。
- 说不出归属（元数据都读不出）的那一条可能是未知写时，**每一棵**会话树停写，直到清掉。
- 整种列不出来（存储读不了）时：效果账让每一棵树停写；Run 记录列不出来时照旧每条会话开跑都报 `SESSION_HISTORY_UNAVAILABLE`。这两种没有清掉的出口，修好存储后重启。
