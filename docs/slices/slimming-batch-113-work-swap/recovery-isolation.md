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
12. **信封整个读不出的 Run 记录也按没结束算**（评审 M1）。Host 列表报进 `damaged` 的那一条（只有盘上编号 `<会话>.<跑>`）不再被静默当成已结束：按编号对上板上的尝试与子任务行，尝试按被截断收（节点 `blocked` 并交还，或有未知写时进对账），不再「交还 `settled`、节点留 `running`」；`listOpenWork` 按盘上编号列它，记一条 `stored-row-skipped`。
13. **会话查看不再因一条读不出的 Run 记录整条抛错**（评审 M2）。`sessions.inspectRecovery(session)` 原来遇到本会话任一读不出 / 归属对不上的 Run 记录整条报 `SESSION_HISTORY_UNAVAILABLE`，别的中断跑也收不了；现在那一条单列在报告的 `unreadable` 里（拦截照算：活着的执行者、读不全的账、结果未知的那几笔），别的照常列、照常收。出口：`sessions.recoverRun(session, 那一跑, 那个版本)` 收掉它名下还在等的效果与等待并墓碑掉那一条；信封读不出时版本是 `0`、整条删掉。清除会话时信封读不出的 Run 记录整条删掉。
14. **清除会话不再被会话树的坏行挡住**（评审 M3）。原来会话树表里一行正文坏了，`session.purge` 整体失败；现在逐行读，坏行不拦清除；那条会话自己的那一行随它清除删掉；清完按盘上此刻的样子复位「说不清挂在哪儿」（整表读不出那一次留下的「全部」也随之收回）。启动时也逐行读：一行坏了只那条会话说不清挂在哪儿，不再把每一条会话都算进去。
15. **运行期一时读不通不再把活记录改判成坏行**（评审 M4）。`effects.readRecovery()` 读盘时这台 Runtime 手里活着的效果 / 等待读不通，不再记成坏行（原来会让它整棵树停写，App 清掉时还会墓碑一条好记录）；`effects.clearUnreadable` 对活着的记录报 `STORAGE_CONFLICT`。启动读回时正文读不了是存储或钥匙的事（`STORAGE_UNAVAILABLE` 一类，或每一条带正文的都因钥匙解不开）按整本读不出算（每一棵树停写，修好后重启照常读回），不再逐条标坏。
16. **子任务投影与板上那一道对齐一半**。整本效果账读不出、读不出的那一条说不出归属、会话树表整张读不出时还开着未知写：每一个孩子都投影成 `reconcile-required`（原来只看各自会话）。
17. **停写对称**：挂在哪儿说不清的会话（会话树那一行坏了），开着的任何一笔未知写都停它的写。
18. **App 按「人确认已经发生」清掉一条读不出的效果**时，那棵树（说不出归属时每一棵）里正在跑的 Run 跟着下一次工具结果收到一句「别再做一遍」，同 `reconcile`。
19. **小项**：已过期的审批题、它批的那一笔没了，不再列成坏行；同指纹的 `find` 只被可能是未知写的坏行挡（记着已了结 / 没派出过的不挡）。
20. **钥匙解不开分得更细**（复评中-1）。正文报 `STORAGE_ENCRYPTION_UNAVAILABLE`（Host 对坏密文和拿不到钥匙报同一个码）时先在同一次里重读一遍，重读通过的照常装回（钥匙先拒后允不再把好记录标坏）。仍解不开的：这一类里别的正文解开了，就是这几条坏了（单条坏行，可清）；一条都没解开（包括只有这一条），整本按读不出（每一棵树停写），但这几条照样带编号列在 `unreadableRecords()` 里，并带 `whole: true`（复评第三轮中-B：分不清坏密文和钥匙不在，**可能是健康记录**）——App 先修钥匙 / 重启，确认是真坏的密文再 `clearUnreadable`，清掉它们之后整本当场放行，不用等重启；钥匙回来了重启照常读回。运行期 `readRecovery` 一次没解开的不记成坏行（只报这一次），下一次重读。
21. **清除会话复位前先装回边**（复评中-2）。启动时会话树表整张列不出、之后一次清除读通了：先把读到的边装回，再收回「每一棵树」，模型建的会话不会因此变成树根、它的未知写照旧停建它的那棵树。
22. **子任务登记表一行坏了：收紧并有出口**（复评中-3）。只有这一行自己坏了（信封、元数据、正文 JSON；钥匙解不开时按第 20 条同样的规矩）才单独跳过；存储读不了这类源级错误照旧让 `createRuntime` 失败（和改动前同一个安全方向）。跳过时：那个孩子挂在谁底下不知道，所以每一笔未知写算进每一棵会话树（停写、板上的尝试、子任务投影）；没有派出谱系、也不是模型建的会话开跑时按孩子挂父级沙箱天花板（底线 #4，不按根放宽）。出口：`runtime.subagents.unreadable()` 列出、`runtime.subagents.clearUnreadable(record)` 清掉（可能属于那个孩子的未知写还开着时拒，先对账；按树根判，见第 24 条）。会话树表也走同一套分法。
23. **读不出的 Run 记录删得更稳**（复评 L1–L3）。`recoverRun(…, 0)` 只在这一条信封确实坏了（`STORAGE_RECONCILE_REQUIRED`）时整条删，存储一时读不了照实报错、不删；删 Run 记录时这一跑的过程块一起删；已经删掉的再 `recoverRun(…, 0)` 按已清处理（回报告，不报 `RUN_NOT_REPLAYABLE`）。
24. **复评第三轮收紧**。
    - `runtime.subagents.clearUnreadable(record)` 按树根判未知写（中-A）：丢了记录的那个孩子底下，孙子那一行还读得出、自己谱系说得清，可它的树根正是那个说不清的孩子；原来按孙子自己判、放行了清除，清掉之后孩子和孙子自成一棵树，父树恢复写（底线 #3 变弱）。现在任何一笔未知写所在会话的树根说不清，就拒（`EFFECT_RECONCILE_REQUIRED`），对账后再清。App 建的根会话里开着未知写时也一样拒——保守，先对账。
    - `UnreadableRecord.whole: true`（中-B）：见第 20 条。
    - `recoverRun(…, 0)` 只在那一跑既不在 `unreadable`、也不在 `runs` 时按已清处理（L3）；还读得出的那一跑传 `0` 报 `RUN_NOT_REPLAYABLE`（第 23 条之前的写法会把它当已清、什么都不做地回报告）。
    - 删读不出的 Run 记录时连带删过程块，元数据读不出的块只认编号 `<会话>.<跑>.<序号>` 整个对上的（L2）；原来按前缀，跑编号带点的另一跑（`r1` 与 `r1.x`）的块会被误删。

## C. 新增

- `EffectChain.unreadableRecords?(): readonly UnreadableRecord[]`（`runtime.effects` 上总是有）：启动读回时单独跳过、还没清掉的坏行。
- `EffectChain.clearUnreadable?(ref: ExactRef<"effect"> | ExactRef<"pending">, proof?: DispatchProof): Promise<void>`（`runtime.effects` 上总是有）：收口一条坏行，从盘上墓碑它，挂着的停写随之解除。`unknownOutcome` 的那一条要 `known-not-happened` 或 `person-confirmed-happened`（App 担保，同 `reconcile`），否则 `EFFECT_RECONCILE_REQUIRED`；别的不要证明。不是坏行就什么都不做（幂等）。审计记一条 `effect-reconciled`（`… (unreadable): <proof> -> cleared` / `-> refused`）。
- 类型 `UnreadableRecord { kind: "effect" | "pending"; id; session?; run?; unknownOutcome; whole?: true }`（从 `@prologue/sdk` 导出）。`whole: true`：这一条的正文钥匙解不开，而这一类里别的正文也一条都没解开，分不清坏密文和钥匙不在（复评第三轮中-B）。
- `EffectRecoveryReport.unavailable[]` 多了可选 `id` / `session` / `run`（单条坏行时有，整类读不出时没有）。
- `createSubagentRegistry` 入参多了可选 `treeEdges?: () => readonly SessionTreeEdge[]`（登记表之外的会话树边）。
- `SessionRecoveryReport.unreadable?: readonly UnreadableRunView[]` 与类型 `UnreadableRunView { ref; version; why; blockers; canClose }`（从 `@prologue/sdk` 导出）。没有读不出的 Run 记录时不带这一项。
- `sessions.recoverRun(session, run, expectedVersion)` 的 `expectedVersion` 允许 `0`：只给 `unreadable` 里信封读不出、版本报 `0` 的那一条。
- `RegistryStore.list(scope, options?)` 多了可选 `{ onUnreadable?(rowId, recordId) }`：给了就逐行容错（只对单行坏了，源级错误照旧失败）。
- `runtime.subagents.unreadable?(): readonly { id?: string; record: string }[]` 与 `runtime.subagents.clearUnreadable?(record): Promise<void>`（复评中-3 的出口）。
- `UnreadablePolicyRow.whole?: true`（存储侧的行类型；这一条连带整本读不出）。

## D. 注意事项

- Work 展示「哪条记录坏了」：读 `effects.readRecovery().unavailable` 里带 `id` 的那几条，或 `effects.unreadableRecords()`；处理按钮调 `effects.clearUnreadable(ref, proof)`。可能是未知写的那一条要人确认「确实没发生 / 确实已发生」再清。读不出的 Run 记录在 `inspectRecovery(session).unreadable` 里，`canClose` 时按那一项的 `ref` / `version` 调 `recoverRun`。
- Work 若按 `inspectRecovery` 抛 `SESSION_HISTORY_UNAVAILABLE` 判「这条会话有坏记录」，现在要改看 `unreadable`（不抛了）。
- **带 `whole: true` 的那几条可能是健康记录**（钥匙串锁着、换了机器、钥匙一时拿不到）：清掉就是墓碑，钥匙回来也读不回来（已了结的效果、待审、还开着的审批 / 提问都在其中）。Work 先提示修钥匙或重启再看；重启后还在、且确认是真坏的密文，再清。不带这个标记的是单条坏行（同一类里别的正文解开了）。
- 清掉的是 SDK 这一侧的记录；Host 派出栅栏里按指纹记着的那一行（若有）不动——坏行的指纹读不出，核不了。
- 说不出归属（元数据都读不出）的那一条可能是未知写时，**每一棵**会话树停写，直到清掉。
- 整种列不出来（存储读不了）时：效果账让每一棵树停写；Run 记录列不出来时照旧每条会话开跑都报 `SESSION_HISTORY_UNAVAILABLE`。这两种没有清掉的出口，修好存储后重启。
