# ITEM-08-agent-loop-control

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-08-001](./work-orders/WO-ITEM-08-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-08-002](./work-orders/WO-ITEM-08-002.md) | `ready` | `done` |
| 3 | [WO-ITEM-08-003](./work-orders/WO-ITEM-08-003.md) | `ready` | `done` |
| 4 | [WO-ITEM-08-004](./work-orders/WO-ITEM-08-004.md) | `ready` | `done` |
| 4A | [WO-ITEM-08-004-A](./work-orders/WO-ITEM-08-004-A.md) | `ready` | `done` |
| 5 | [WO-ITEM-08-005](./work-orders/WO-ITEM-08-005.md) | `ready` | `done` |
| 5A | [WO-ITEM-08-005-A](./work-orders/WO-ITEM-08-005-A.md) | `ready` | `done` |
| 6 | [WO-ITEM-08-006](./work-orders/WO-ITEM-08-006.md) | `incomplete` | `blocked` |
| 6A | [WO-ITEM-08-006-A](./work-orders/WO-ITEM-08-006-A.md) | `ready` | `done` |
| 6B | [WO-ITEM-08-006-B](./work-orders/WO-ITEM-08-006-B.md) | `ready` | `done` |
| 6C | [WO-ITEM-08-006-C](./work-orders/WO-ITEM-08-006-C.md) | `ready` | `done` |
| 7 | [WO-ITEM-08-007](./work-orders/WO-ITEM-08-007.md) | `ready` | `done` |
| 7A | [WO-ITEM-08-007-A](./work-orders/WO-ITEM-08-007-A.md) | `ready` | `done` |
| 7B | [WO-ITEM-08-007-B](./work-orders/WO-ITEM-08-007-B.md) | `ready` | `done` |
| 8 | [WO-ITEM-08-008](./work-orders/WO-ITEM-08-008.md) | `ready` | `done` |
| 9 | [WO-ITEM-08-009](./work-orders/WO-ITEM-08-009.md) | `ready` | `done` |
| 9A | [WO-ITEM-08-009-A](./work-orders/WO-ITEM-08-009-A.md) | `ready` | `done` |
| 9B | [WO-ITEM-08-009-B](./work-orders/WO-ITEM-08-009-B.md) | `ready` | `done` |
| 9C | [WO-ITEM-08-009-C](./work-orders/WO-ITEM-08-009-C.md) | `ready` | `done` |
| 10 | [WO-ITEM-08-010](./work-orders/WO-ITEM-08-010.md) | `ready` | `done` |
| 10A | [WO-ITEM-08-010-A](./work-orders/WO-ITEM-08-010-A.md) | `ready` | `done` |
| 10B | [WO-ITEM-08-010-B](./work-orders/WO-ITEM-08-010-B.md) | `ready` | `done` |
| 10C | [WO-ITEM-08-010-C](./work-orders/WO-ITEM-08-010-C.md) | `ready` | `done` |
| 11 | [WO-ITEM-08-011](./work-orders/WO-ITEM-08-011.md) | `ready` | `done` |
| 11CUR | [WO-ITEM-08-011-CUR](./work-orders/WO-ITEM-08-011-CUR.md) | `ready` | `done` |
| 12 | [WO-ITEM-08-012](./work-orders/WO-ITEM-08-012.md) | `ready` | `done` |
| 14 | [WO-ITEM-08-014](./work-orders/WO-ITEM-08-014.md) | `ready` | `done` |
| 15 | [WO-ITEM-08-015](./work-orders/WO-ITEM-08-015.md) | `ready` | `done` |
| 16 | [WO-ITEM-08-016](./work-orders/WO-ITEM-08-016.md) | `ready` | `done` |
| 17 | [WO-ITEM-08-017](./work-orders/WO-ITEM-08-017.md) | `ready` | `done` |
| 18 | [WO-ITEM-08-018](./work-orders/WO-ITEM-08-018.md) | `ready` | `done` |
| 19 | [WO-ITEM-08-019](./work-orders/WO-ITEM-08-019.md) | `ready` | `done` |
| 20 | [WO-ITEM-08-020](./work-orders/WO-ITEM-08-020.md) | `ready` | `done` |
| 21 | [WO-ITEM-08-021](./work-orders/WO-ITEM-08-021.md) | `ready` | `done` |
| 22 | [WO-ITEM-08-022](./work-orders/WO-ITEM-08-022.md) | `ready` | `done` |

`WO-ITEM-08-022` revision 2已`ready / done / accepted`：复用accepted `CTR-ITEM-07-008` / `BEH-ITEM-07-009`，two-pass mismatch error输入现为exact-optional-safe closed union；真实`m2-runtime.ts` Agent-owner diagnostics `1→0`，漂移ref仍精确为`skill.a@1`且freeze=0。focused `22/22`、ITEM-07/08 full `53 files / 591 tests`，typecheck、architecture、write-owner、API、docs与diff全绿。design与fresh C级implementation review均=`ACCEPT 0/0/0`；产品Contract/Behavior/public/Port/API/composition不变。

`WO-ITEM-08-021` 已 `ready / done / accepted` revision 3：Runtime Core attached control source。`CTR-ITEM-08-044` `createM3AttachedAgentControlSourceV1` leftover-pin 08-018 running 八键或 08-019 settled 九键，unique-consume `controlAgentRunV1` kind=`stop|pause|resume`。不 retry。不 public。不 wrapping 08-006 leftover。Contract r3 `ACCEPT 0/0/0`，implementation `ACCEPT 0/0/1`。

`WO-ITEM-08-020` 已 `ready / done / accepted` revision 2：Runtime Core attached continue source。`CTR-ITEM-08-043` `createM3AttachedAgentContinueSourceV1` leftover-pin 08-019 settled handle，unique-consume `continueAgentRunV1` kind=continue。不 pending。不 public。不 wrapping 08-006 leftover。Contract r2 `ACCEPT 0/0/0`，implementation `ACCEPT 0/0/0`。

`WO-ITEM-08-019` 已 `ready / done / accepted` revision 3：Runtime Core attached settle-turn。`CTR-ITEM-08-042` 新 `settleAgentTurnV1` + `createM3AttachedAgentSettleSourceV1` leftover-pin 08-018 running turn handle。completed 一次 CAS 释放 lease；Run 仍 running。不是 leftover-pin CTR-025 单命令。不 wrapping 08-008 leftover。不 continue。Contract r3 `ACCEPT 0/0/2`，implementation `ACCEPT 0/0/0`（P2 已关）。不把 08-006 leftover 标 ready。

`WO-ITEM-08-018` 已 `ready / done / accepted`：Runtime Core attached start + activate-turn。`CTR-ITEM-08-041` 新 factory `createM3AttachedAgentLoopSourceV1` unique-consume `startAgentRunWithPermissionCurrentV1` 与 `activateAgentTurnV1`。不改 08-016 六键 factory。不 import `policy/**`。Contract r2 `ACCEPT 0/0/3`，implementation `ACCEPT 0/0/0`（P2 已关）。不把 08-006 leftover 标 ready。后继 08-019 唯一 close-turn。

`WO-ITEM-08-017` 已 `ready / done / accepted`：Runtime Core run-key namespace。`CTR-ITEM-08-040` 派生 `startAgentRunV1` idempotencyKey，使 07-004 receipt 与 run commit 不共享 AtomicStore owner ledger。handleDigest 仍 leftover-pin 08-016 原 bootstrap key。Contract `ACCEPT 0/0/0`，implementation `ACCEPT 0/0/0`（P2 已关）。不得占用 CTR-ITEM-08-016 / 039。

`WO-ITEM-08-016` 已 `ready / done / accepted`，Contract `ACCEPT 0/0/4`，implementation `ACCEPT 0/0/0`。M3 production loop start source `createM3AgentLoopSourceV1` leftover-pin 07-011 bootstrap 与 14-013 tool-call，委托 `startAgentRunV1`。不跑 scripted driver、不 activate-turn、不写 composition。后继 08-017 唯一 supersede raw-key run commit。

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`CTR-ITEM-08-038` 只冻结可插拔 `AgentExecutionStrategyPortV1` 协议；尚无 implementation WO、standard/custom production attachment 或 public/composition 证据，不改变当前 Item/Runtime 成熟度，也不解冻 M3 执行。

WO-ITEM-08-001 已 `done / accepted`：纯 Run/Turn/control reducer + exhaustive oracle。focused 50/50，allowlist tsc 0。review Blocker/P1=`0/0`。不启动 loop、不 persist、不调 Tool/Model。011 current 不写入 001 Run 闭集。

WO-ITEM-08-002 已 `ready / done / accepted`：`startAgentRunV1` 消费 07-004 committed receipt + 04-004 `prepare(kind=agent_run)`，只 persist prepared Run + `turn-1`。focused 16/16，allowlist tsc 0，08-001 回归 50/50。review Blocker/P1=`0/0`。无 activate-turn、无 public facade、无 WO-011 attach、无 loop/Tool。fixture `FX-ITEM-08-007`。

WO-ITEM-08-003 已 `ready / done / accepted`：`continueAgentRunV1` 消费 001 `transitionAgentV1` + 002 同一 `AGENT_RUN_STORE_CODEC` + 07-006 `mergeContinueResolutionV1`。prepared 上 continue=`RUN_NOT_CONTINUABLE`（start-service-only，零 activate-turn）。continuable running 才新 `turn-N`（prepared、无 lease）。`continue-pending` 同 Turn 保 lease，ITEM-10 只脚本 fact，禁止伪 user message。focused 21/21，001/002 回归 66/66，allowlist tsc 0，fresh review Blocker/P1=`0/0`。不 persist turn-receipt，不发明第二 store。fixture `FX-ITEM-08-008`。

`WO-ITEM-08-004-A` 已 `ready / done / accepted`：纯 Domain `compileNextTurnObservationEnvelopeV1`（observation→next-turn 信封）。focused 17/17，001 回归 50/50，allowlist tsc 0。不调 Host / broker，不发网，不开放写/命令 Tool。fixture `FX-ITEM-08-020`。不得把 12-005 / 14-004 整页标 ready。

WO-ITEM-08-004 leftover 现为 `ready / done`：Application `activateAgentTurnV1`。002 同行 + 011 `currentBinding` → 001 `activate-turn` → 同 codec CAS。缺 sibling → `PERMISSION_CURRENT_NOT_FOUND`。focused 11/11，001 回归 50/50，011 回归 22/22，002/003/005-A 回归 45/45，isolated tsc 0，`ARCHITECTURE_VALID`。不覆盖 CTR-006 / model / broker / 14 dispatch。fixture `FX-ITEM-08-023` / `CTR-ITEM-08-025`。禁止 `004-B`。不得把 12-005 / 14-004 / 05-007 整页标 ready。这不是完整 loop orchestrator。

`WO-ITEM-08-005-A` 已 `ready / done / accepted`：`controlAgentRunV1` 读 002 同行 → 001 `transitionAgentV1` → 同 codec CAS。只 persist `stop` / `pause` / `resume`。focused 8/8，001/002/003 回归 87/87，allowlist tsc 0。review Blocker/P1=`0/0`。retry / loop / public=0。fixture `FX-ITEM-08-009`。

WO-ITEM-08-005 leftover 现为 `ready / done`：同一 `controlAgentRunV1` persist 001 `kind:"retry"`。duck-type 三枚 001 facts；`RETRY_NOT_SAFE` / `RETRY_RECONCILIATION_REQUIRED` 原样。focused 11/11，005-A 回归 8/8，`ARCHITECTURE_VALID`。fixture `FX-ITEM-08-025` / `CTR-ITEM-08-027`。禁止 `005-B`。不得占用 `FX-ITEM-08-002`。不得把 12-005 / 04-011 / 16-001 整页标 ready。这不是 public retry，也不是 loop。

`WO-ITEM-08-006-A` 已 `ready / done / accepted`：纯 Domain `transitionAgentBudgetV1`（reserve/commit/release）。focused 10/10，001 回归 50/50，allowlist tsc 0。review Blocker/P1=`0/0`。unknown 吃满 reservation 且 `accounting=uncertain`。fixture `FX-ITEM-08-010`。不得把 006 整页或 004 标 ready。

`WO-ITEM-08-006-B` 已 `ready / done / accepted`：Application `persistAgentBudgetV1`（第二 Atomic kind CAS）。focused 15/15，006-A 回归 10/10，002 回归 16/16，`ARCHITECTURE_VALID`。replay 原样交出 lastCommand.accounting。不改 002 codec。不 loop。fixture `FX-ITEM-08-003`。不得把 006 / 004 整页标 ready。

`WO-ITEM-08-006-C` 已 `ready / done / accepted`：Application `getAgentBudgetV1`（exact runRef → 006-B ledger）。focused 6/6，006-B 回归 15/15，`ARCHITECTURE_VALID`。fixture `FX-ITEM-08-018`。不得把 006 / 004 整页或 loop 标 ready。

WO-ITEM-08-006 leftover remaining unique **KEEP_BLOCKED**：wrapping leftover-pin 006-B persist / 006-C get / `driveScriptedAgentTurnV1` 当 loop 消费 **过薄**。03-017 仍 `incomplete/blocked`。`model.complete` 无 usage facts。wrapping leftover-pin 当 public facade / typed `T` / native ledger / loop orchestrator **过薄**。禁止 `006-D`。不得占用 `FX-ITEM-08-002`。页首保持 `incomplete/blocked`。不得把 08-006 / 07-009 / 04-011 / 03-019 / 05-012 整页标 ready。2026-08-24 M3 leftover-check：仍 KEEP_BLOCKED（loop 消费 + 03-017）。

`WO-ITEM-08-007-A` 已 `ready / done / accepted`：纯 Domain `projectAgentEventV1`（§5 闭集，无 pending / public / cursor）。focused 9/9，001 回归 50/50，allowlist tsc 0。review Blocker/P1=`0/0`。`pending` 与 forbidden `text` 拒绝。fixture `FX-ITEM-08-011`。不得把 007 整页或 004 / 10-002 标 ready。

`WO-ITEM-08-007-B` 已 `ready / done / accepted`：纯 Domain `validateAgentSubscribeWindowV1`（`limit` / `bufferSize` `1..1000`）。focused 7/7，007-A 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-08-014`。不得把 007 整页或 004 / 10-002 标 ready。

WO-ITEM-08-007 leftover 现为 `ready / done`：Application `subscribeProjectedAgentEventsV1`。必须调用 shipped 007-A/B。`sessionRef` leftover 钉 `event-stream` 身份。focused 9/9，007-A 9/9，007-B 7/7，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-08-028` / `CTR-ITEM-08-030`。禁止 `007-C`。不得占用 `FX-ITEM-08-002`。不得把 12-005 / 04-011 / 08-006 整页标 ready。这不是 public subscribe。

`WO-ITEM-08-009-A` 已 `ready / done / accepted`：纯 Domain `transitionSteerQueueV1`（enqueue/consume，无 raw message / persist）。focused 11/11，001 回归 50/50，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-08-012`。不得把 009 整页或 004 标 ready。

`WO-ITEM-08-009-B` 已 `ready / done`：Application `persistAgentSteerV1`（第二 Atomic kind CAS）。focused 17/17，009-A 回归 11/11，002 回归 16/16，`ARCHITECTURE_VALID`。replay 原样交出 lastCommand.receipt。不读 Run state。不 loop。fixture `FX-ITEM-08-015`。

`WO-ITEM-08-009-C` 已 `ready / done / accepted`：Application `getAgentSteerV1`（exact runRef → 009-B queue）。focused 6/6，009-B 回归 17/17，`ARCHITECTURE_VALID`。fixture `FX-ITEM-08-019`。

WO-ITEM-08-009 leftover 现为 `ready / done`：`consumeAgentSteerAtBoundaryV1` 读 002 Run 派生 facts 再调用 shipped persist consume。focused 10/10，009-A 11/11，009-B 17/17，009-C 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-08-026` / `CTR-ITEM-08-028`。禁止 `009-D`。不得占用 `FX-ITEM-08-002`。不得把 12-005 / 04-011 整页标 ready。这不是 public steer。

`WO-ITEM-08-010-A` 已 `ready / done / accepted`：纯 Domain `transitionVerificationV1`（on/off skip/pass/fail/repair/budget）。focused 11/11，001 回归 50/50，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-08-013`。不得把 010 整页或 004 标 ready。

`WO-ITEM-08-010-B` 已 `ready / done / accepted`：verification record AtomicStore CAS。focused 5/5，010-A 回归 11/11。不 Host verifier。不得把 010 / 004 整页标 ready。

`WO-ITEM-08-010-C` 已 `ready / done / accepted`：Application `getAgentVerificationV1`（exact runRef → 010-B record）。focused 6/6，010-B 回归 5/5，`ARCHITECTURE_VALID`。fixture `FX-ITEM-08-017`。不得把 010 / 004 整页或 Host verifier 标 ready。

WO-ITEM-08-010 leftover 现为 `ready / done`：`verifyAgentAtBoundaryV1` 读 002 Run 确认 active Turn，duck-type `verifier.verify`，再调用 shipped persist begin/settle。focused 12/12，010-A 11/11，010-B 5/5，010-C 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-08-027` / `CTR-ITEM-08-029`。禁止 `010-D`。不得占用 `FX-ITEM-08-002` / `FX-ITEM-08-006`。不得把 12-005 / 04-011 整页标 ready。这不是 Host verifier。

`WO-ITEM-08-011` 已 `ready / done / accepted`：root `agent-run` 是 current permission binding 的唯一 writer。initial attach 与 prepared Run + turn-1 同一 CAS；attach response-loss 先读 authoritative row再碰外部依赖。replace 只以 full fingerprint replay，accepted post-state 必须精确绑定 key、candidate/current、composition 与双 revision；`currentRef===lastCommand.candidateRef` 由 shared Domain decode统一 fail-closed。五组相关回归 `85/85`，isolated strict、architecture、diff-check通过，final review Blocker/P1/P2=`0/0/0`。不覆盖 child/Skill；不得把 08-004 / 12-009 / 10-002 / 07-010 整页标 ready。fixture `FX-ITEM-08-022` / `CTR-ITEM-08-009` + `CTR-ITEM-08-024`。

`WO-ITEM-08-011-CUR` 已 `ready / done / accepted`：Domain `validateRootPermissionContextRefV1`，闭集两键 `{schemaVersion,contextRef}`，leftover 钉 kind=`agent-run`。focused 12/12，`ARCHITECTURE_VALID`。fixture `FX-ITEM-08-021` / `CTR-ITEM-08-023`。独立复核 ACCEPT，Blocker/P1=`0/0`。不是 inspect。不得用 `011-A`。不得把 12-009 / 10-002 整页标 ready。

WO-ITEM-08-008 leftover tools.dispatch 已 `ready / done`：`kind=tools` duck-type `tools.dispatch`（CTR-ITEM-08-031 / FX-ITEM-08-029）。仍 wait-input。

WO-ITEM-08-008 leftover remaining unique 现为 `ready / done`：tools dispatched 后 duck-type `journal.append` 一次（CTR-ITEM-08-032 / FX-ITEM-08-030 / BEH-ITEM-08-024）。focused 20/20，activate 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。仍 wait-input。typed T / public / 04-011 仍后继。禁止 `008-A`。不得占用 `FX-ITEM-08-002`。不得把 04-011 / 03-019 整页标 ready。

## Foreign producer seams（2026-08-24）

- `WO-ITEM-08-014` 已 `ready / done / accepted`：R-C Agent module-core 收口。生产文件收入 `core/{domain,application,ports,index.ts}`；`file-port-input` / `freeze-capabilities` / `resolve-start-input` 归 adapters；ExactRef 走 Kernel decoder。fresh A级review=`ACCEPT 0/0/2`；当前scoped suite两轮`107/1284`、Type Errors 0，topology `3/3`、Kernel ExactRef `9/9`、API Report `18/18`、`ARCHITECTURE_VALID`。历史`128/1586`仅为multi-module checkpoint聚合数字。不创建 `WO-ITEM-08-013`，不解冻 lifecycle producer，不进入 M2。
- `WO-ITEM-08-015` 已 `ready / done`：R-F Host 经 Agent core index 消费 Domain compiler。Host Tauri grant/command/fence/patch 改走 `agent/core/index.js`。相关 suite 两次 `31/379`，Gate topology `4/4`，`ARCHITECTURE_VALID`。不创建 `WO-ITEM-08-013`，不解冻 lifecycle producer，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
- `WO-ITEM-08-012` 已 `ready / done / accepted`：owner-bound exact Run-root source捕获 Runtime-derived owner与 `store.get`，exact `runRef`只返回 fresh deep-frozen五键投影；absent/foreign/stale同形，corrupt/unavailable闭集归一。focused `12/12`、相关回归 `44/44`，strict/architecture/diff-check通过，fresh review `0/0/0`。它已满足 `BLOCK-09-002-01` 的 foreign source implementation前置，但 ITEM-09 adapter/composition仍未交付；它不是 public `runtime.agent.get`或 `WO-ITEM-08-004` activate-turn。
- Agent lifecycle production source 的 JIT 设计已冻结为 `ACT-ITEM-08-013` / `CTR-ITEM-08-034` / `BEH-ITEM-08-026/027`：Run envelope sibling `lifecycleFacts` 容量 `3`、整 envelope 上限 `1 MiB`，严格按 committed Run revision 排序；合法最大 trace 是 `SessionStart → Stop(cancellation_requested) → StopFailure`，第 4 条在 Operation binding/Clock/Run CAS 前 overflow。四个 exact hash tag中 `source-command` 逐 writer绑定全部 caller business字段、consumed facts fingerprints与 stable effect lineage，`operation-binding`绑定六类 edge、七个 strict outcome variant的完整 expectation；Stop requested只能引用 production exact running fact，commit-control绑定 retained Stop(requested) transition/command lineage。逐 edge strict projection/committed replay summary、exact Operation fact citation与 opaque binding receipt 随获胜 CAS 保留。legacy absent bytes保持原样，但 lifecycle read/drain稳定 gap而非成功空数组。commit throw/receipt unknown 先走 accepted hidden inspection；exact committed 才返回含 committed 的 `success|recovery_required`，exact absent 才能安全重试或给可证 pre-CAS `error`，conflict/unavailable/malformed 只返回不带 committed 的 `outcome_unknown`。event Port只暴露 closed opaque receipt，不泄露/复验 journal sequence/digest/cursor；不用 HookEvent 当 source，不建第二 fact store、projected marker或 retire CAS。
- `BLOCK-ITEM-08-LIFECYCLE-01` 已精确收窄：accepted `WO-ITEM-04-005-A` 只交付 generic `agent-run-transition-fact` union；现有 Operation aggregate 不能承载 sibling relation，也没有可消费的 exact Operation fact binding / opaque event adapter。ITEM-08 只冻结 local structural pre-CAS `AgentLifecycleOperationBindingPortV1`（六类 edge返回 exact fact citation + opaque binding receipt）、`AgentLifecycleEventPortV1.append(intent)` 与 visible closed postcondition；ITEM-04 完全拥有 command kind/payload、internal fact/storage/aggregate/revision/Clock/codec，ITEM-08 不按 latest 猜 command fact、不 deep import foreign application/domain。依赖顺序固定为 **ITEM-08 本 Contract → ITEM-04 binding/event adapters + typed public-internal composition design/WO accepted → ITEM-08-013**。当前不创建 013；`08-002/005` 的历史完成态不等于 production writer，`08-004` 仍排除 SessionEnd，`08-008` 仍 scripted-only。
