# ITEM-08 Agent Loop Control Plan

## 1. Outcome 与边界

交付唯一 Agent Run/Turn reducer 与 `start/continue/continuePending/steer/stop/pause/resume/retry` 控制面，统一模型轮次、Tool observation、预算与 public Agent events。Loop 只消费 ITEM-07 committed resolution、ITEM-10 Pending/Effect facts、ITEM-14 Tool broker 和 ITEM-04 Operation/Event kernel；不执 I/O，不建立第二审批、journal 或 Tool executor。

ITEM-08 也是 root `ExactRef<"agent-run">` 状态的既有 owner。root Run 的 authoritative current permission snapshot relation 必须内嵌在同一 durable Run aggregate / mutation owner 中：一个 root Run 恰有一个 current exact ref，并有只在 initial attach / replace 时推进的独立 relation revision。ITEM-12 仍唯一拥有 immutable permission snapshot value/hash/content，ITEM-07 只生产冻结 composition/candidate receipt，ITEM-04 只拥有通用 Operation/Attempt，ITEM-10 只消费 verified hash；这些边界都不能成为第二 current writer。

覆盖 `A-01/A-01b/A-02/A-02b/A-03/A-09/A-22/A-23/A-42`。单 Agent execution 通过 frozen `agent-loop-driver` strategy 可替换，但 Run/Turn/Operation、Policy/Effect/Receipt/Recovery owner不可替换。GoalPlanner/TaskPlanner/TaskBoard/mode由ITEM-09，Subagent/worker/collaboration与detached refinement由ITEM-17。

Nexus capability disposition：`NXC-001/NXC-003 = reshape`；保留 typed TaskCommand 的 exact start/continue/control 与恢复行为，排除 Nexus UI、Shell composition、按钮/view-model 和产品 DTO。

### 1.1 Foreign producer seams 复杂度必要性审查

| 结论 | 本轮范围 |
|---|---|
| **当前必须** | 保持 `ACT/WO-ITEM-08-012` accepted Run-root read 不变；冻结一个不可再拆的 `ACT-ITEM-08-013`：`AgentRunStoreEnvelopeV1.lifecycleFacts` 同 CAS 保留、容量 `3`、按 committed Run revision 递增；四个 hash tag以 exact source-command preimage绑定 caller/facts/effect lineage，并以六类 edge、七个 strict outcome variant的完整 expectation绑定 Operation citation/opaque receipt；owner-bound source-local read/drain对 legacy absent稳定 gap；四类 writer、local structural pre-CAS Operation binding Port、opaque event Port，以及 accepted hidden inspection 区分 known committed / known absent / unknown 的唯一恢复链 |
| **可以延后** | public `runtime.agent.get`、list/history/subscribe 合并、TaskBoard DTO、ITEM-15 source→Hook mapping/delivery、background auto scan；它们不改变 lifecycle business fact 的 ITEM-08 owner，也不成为 `ACT-013` Contract 冻结的前置 |
| **应当删除** | 用 activate-turn 冒充 SessionEnd；把 008 duck-type `journal.append` 升格为 production lifecycle source；让 HookEvent 反向生产 canonical event；第二 outbox/journal/sequence/cursor、`published` marker、retire CAS、双 CAS 假原子、latest/list fallback、把 fact/reader/drain/writer 拆成微 WO、spec/artifact/checksum |

收缩后的最小完整方案是一个 Action，不是四个 writer 微切片：四类 writer 必须共用同一 fact codec、identity 算法、容量/整信封大小门、hidden commit inspection 和 drain 恢复组合测试，否则无法独立证明不丢事件或不谎报 committed。`CTR-ITEM-08-034` / `BEH-ITEM-08-026/027` 现已冻结 ITEM-08 边界；但 accepted ITEM-04 当前 Operation aggregate 不能承载 sibling relation，且没有可注入的 exact Operation fact binding / opaque event adapter。当前 blocker 仍在 **foreign adapter + typed composition selection**，不能直接写 implementation-ready ITEM-04 WO；因此本轮不创建 `WO-ITEM-08-013`，也不把候选页伪标 `ready / ready`。

### 1.2 迁移分类与现有参考

- Run-root read（ACT-012）：`适配复用` Prologue 既有 `AgentRunStoreEnvelopeV1` / `AGENT_RUN_STORE_CODEC` / owner-bound AtomicStore；Adeptify 没有可直接复制的 Prologue exact-ref surface。其 `client-core/ts/ai/execution-store` exact stream load 仅作 `借鉴`，vendor copy=`0`。
- Lifecycle source（ACT-013）：`适配复用` Prologue 已验收的 Run envelope/codec、`RecoveryInspectableAtomicStore` hidden commit inspection、ITEM-04 `agent-run-transition-fact` closed union 与 retained journal identity；`new Date`/file outbox/TaskBoard record 都不迁入。`借鉴` Adeptify `run-command-receipts.ts`、`run-control-delivery.ts` 和 `task-command-run-idempotency.test.ts` 的 durable pending fact→restart replay 结果以及 changed fingerprint fail-closed；明确不复制 `eventPublicationStatus` 与 `markEventPublished` 第二次 business write，vendor copy=`0`。

## 2. 冻结前置

| 前置 | Version | 必需事实 |
|---|---:|---|
| CTR-ITEM-03-004～006 | 1 | model call handle、canonical stream、usage facts |
| CTR-ITEM-04-004/005 | 1 | Operation/Attempt/event journal/replay；canonical sequence owner |
| CTR-ITEM-07-001～006 | 1 | committed start/turn/execution-profile resolution；public owner 不可覆盖 |
| CTR-ITEM-10-001～005/007 | 1 | Pending/Effect states、unknown/reconcile、canonical event projection |
| CTR-ITEM-14-002/003/005 | 1 | Tool execute/observation/scheduler contract |

依赖顺序遵循 X-05：ITEM-10 先于 ITEM-14，二者 production contract 未就绪时只能注入 scripted ports，不能发布 production Tool path。

`CTR-ITEM-08-033` 只依赖 accepted ITEM-02 owner-bound AtomicStore与 accepted 002 `agent-run-v1` codec；`WO-ITEM-08-011` 已 accepted，其 optional sibling shape 是兼容输入、仍不是本 source 的直接行为前置。`ACT/WO-ITEM-08-012` 现已 `done/accepted`，只关闭 ITEM-09 exact Run-root foreign source implementation前置；consumer adapter仍归 ITEM-09。

`CTR-ITEM-08-034` 依赖 accepted 001 reducer、002/005/011 Run writer/codec、012 owner-bound source pattern、accepted ITEM-02 `RecoveryInspectableAtomicStore` hidden inspection和 accepted `WO-ITEM-04-005-A` generic source union。Generic union 前置已关闭，但 ITEM-04 尚未交付对六类 edge 的 exact Operation fact citation/opaque binding receipt adapter、只暴露 visible closed receipt 的 `AgentLifecycleEventPortV1` adapter与 typed public-internal composition seam。ITEM-04 现有 Operation aggregate invariant 不允许 sibling relation；ITEM-04 仍完全拥有 command kind/payload、internal fact/storage/aggregate/revision/commit Clock/codec，ITEM-08 不按 latest 猜 command fact、不 deep import foreign application/domain。依赖顺序固定为 `08 Contract → 04 binding/event adapters + composition design/WO accepted → 08-013`；关闭前 `ACT-013` 只是已冻设计，不存在 lifecycle producer WO。

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | 覆盖 BEH |
|---|---|---|---|---|
| ACT-ITEM-08-001 | frozen lifecycle table、Operation/Attempt states | Run/Turn/control pure reducer + exhaustive transition oracle | CTR-ITEM-04-002 | BEH-ITEM-08-003、BEH-ITEM-08-004、BEH-ITEM-08-006、BEH-ITEM-08-008、BEH-ITEM-08-010 |
| ACT-ITEM-08-002 | committed Start resolution、Session get、Operation `prepare` | start service 只创建一个 prepared Run/first Turn；无 activate-turn、无 Tool happy path terminal | CTR-ITEM-07-008；CTR-ITEM-04-002（WO-004 `prepare`；非 CTR-ITEM-04-004 subscription） | BEH-ITEM-08-001/006/007 的 start-creation 切片 |
| ACT-ITEM-08-003 | continuable Run（非 prepared）、07-006 merge、脚本 ITEM-10 facts | continue service；无伪 user message；active-turn lease CAS；不 persist turn-receipt | CTR-ITEM-07-009；CTR-ITEM-08-001/002 codec；ITEM-10 production 非前置 | BEH-ITEM-08-003、BEH-ITEM-08-006、BEH-ITEM-08-009 的 continue-CAS 切片 |
| ACT-ITEM-08-004 | model canonical events、Tool calls、broker observations | loop orchestrator；model→broker→observation→next turn 稳定 transcript | CTR-ITEM-03-004；CTR-ITEM-14-002；CTR-ITEM-14-003 | BEH-ITEM-08-001、BEH-ITEM-08-002、BEH-ITEM-08-003 |
| ACT-ITEM-08-005 | exact Run ref、control command、dispatch facts | control service；stop/pause/resume/retry 每状态结果唯一 | CTR-ITEM-10-005；CTR-ITEM-04-004 | BEH-ITEM-08-004、BEH-ITEM-08-006、BEH-ITEM-08-010 |
| ACT-ITEM-08-006 | AgentBudget、virtual clock、known/unknown usage | reservation ledger；unknown 按 full reservation commit，不退款 | CTR-ITEM-03-005；CTR-ITEM-04-004 | BEH-ITEM-08-005、BEH-ITEM-08-007、BEH-ITEM-08-008 |
| ACT-ITEM-08-007 | canonical ITEM-04 event facts、privacy projection | Agent event projector；不写 sequence/cursor owner | CTR-ITEM-04-005；CTR-ITEM-10-007 | BEH-ITEM-08-001、BEH-ITEM-08-002、BEH-ITEM-08-011 |
| ACT-ITEM-08-008 | FX-ITEM-08-001～FX-ITEM-08-004、production reducers/ports | 写 `packages/sdk/src/agent/application/recover-agent.ts`、`packages/sdk/src/testing/scripted-agent-driver.ts`、`packages/sdk/src/testing/loop-fixtures.ts`、`packages/sdk/test/item-08/recovery.test.ts`、`packages/sdk/test/item-08/scripted-conformance.test.ts`、`examples/minimal-agent/basic-loop.ts`；terminal/reconcile 不重放；禁止目录 glob | CTR-ITEM-08-001～CTR-ITEM-08-006 | BEH-ITEM-08-001～BEH-ITEM-08-012 |
| ACT-ITEM-08-009 | A-02b、active Turn frozen resolution、safe-boundary cursor、ITEM-04 journal | durable bounded steer queue + `steer` command；不新建 Turn、不重解析当前 Turn | CTR-ITEM-07-002/006；CTR-ITEM-04-004/005 | BEH-ITEM-08-013、BEH-ITEM-08-014 |
| ACT-ITEM-08-010 | A-42、committed candidate result/evidence、frozen refinement strategy | 同 Run verification phase；默认 `standard`，可确定跳过或返回修复 continuation | CTR-ITEM-07-006；CTR-ITEM-01-010；CTR-ITEM-09-008/009 | BEH-ITEM-08-015、BEH-ITEM-08-016 |
| ACT-ITEM-08-011 | root `agent-run`、published candidate get、`ExactRef<"agent-resolution-receipt">` composition locator、observed Run/relation revisions、idempotency key | root owner 同一 `agent-run` CAS 写入 sibling `currentBinding`；attach/replace/inspect；独立 `relationRevision` `1..2147483647`；response-loss replay；restart `store.get`；ITEM-12 只读四键 view | CTR-ITEM-08-009；CTR-ITEM-08-024；CTR-ITEM-08-023 kind；CTR-ITEM-07-019 locator；CTR-ITEM-12-011 inspect consume | BEH-ITEM-08-017～BEH-ITEM-08-022 |
| ACT-ITEM-08-012 | verified `RuntimeIdentity`、owner-bound AtomicStore、exact `runRef` | `bindAgentRunRootReadSourceV1` 捕获 owner；单次 exact get 返回 frozen 五键 Run-root view 或四码闭集；无 public/TaskBoard adapter | CTR-ITEM-08-033；accepted ITEM-02 AtomicStore；accepted 002 `AGENT_RUN_STORE_CODEC`；accepted 011 optional sibling只作兼容输入、非直接行为前置 | BEH-ITEM-08-025 |
| ACT-ITEM-08-013 | exact closed start/finalize/control inputs、captured Runtime owner、production proof Ports、`RecoveryInspectableAtomicStore`、local structural `AgentLifecycleOperationBindingPortV1` + opaque `AgentLifecycleEventPortV1` | validation→pre-CAS exact Operation binding→Clock→同 Run CAS；最多 3 条 strict fact/replay summary/binding 且整 `agent-run-v1` ≤1 MiB；unknown commit receipt 先 hidden inspect；source-local drain 只 append retained immutable intent；same retry在后继 Run/currentBinding mutation 后仍 byte-equivalent 返回原 committed result，不重做 binding/reducer/Clock/effect | CTR-ITEM-08-034；accepted WO-04-005-A generic seam；**blocked：ITEM-04 exact binding/event adapters + typed composition design/WO 未验收** | BEH-ITEM-08-026/027 |
| ACT-ITEM-08-014 | frozen `agent-loop-driver` resolution、exact Run/Turn/Context/Model/Tool/Budget/Control facts | `AgentExecutionStrategyPortV1` 适配现有 LoopDriverPort，只产 typed execution intent；Application验证后才调Model/Tool/Effect并提交Run | CTR-ITEM-08-038、CTR-ITEM-08-006、CTR-ITEM-01-010 | BEH-ITEM-08-029/030 |
| ACT-ITEM-08-022 | 真实`m2-runtime.ts` private root、accepted `CTR-ITEM-07-008` two-pass freeze behavior | Agent-owned TS2379 `1→0`；mismatch error exact optional输入纠偏且safeContext/calls/output不变 | `WO-ITEM-08-014`、`WO-ITEM-03-040` accepted；revision 2 design review=`ACCEPT 0/0/0` | 复用`BEH-ITEM-07-009`，不新增产品Behavior |

ACT-001 只消费 ITEM-04 Operation/Attempt **词表**（CTR-ITEM-04-002）。不要把 ITEM-07-006 persist、ITEM-09、ITEM-10 production、ITEM-14 broker、CTR-ITEM-04-004 subscription 做成 001 执行前置。

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/agent/domain/run.ts`、`turn.ts`、`lifecycle.ts`、`control-command.ts`、`packages/sdk/test/fixtures/item-08/run-transitions.v1.json`、`packages/sdk/test/item-08/p0/run-transitions.test.ts` |
| 002 | `packages/sdk/src/agent/application/start-agent.ts`、`packages/sdk/test/fixtures/item-08/start-agent.v1.json`、`packages/sdk/test/item-08/p0/start-agent.test.ts` |
| 003 | `packages/sdk/src/agent/application/continue-agent.ts`、`packages/sdk/test/fixtures/item-08/continue-agent.v1.json`、`packages/sdk/test/item-08/p0/continue-agent.test.ts` |
| 004 | `packages/sdk/src/agent/application/agent-loop.ts`、`packages/sdk/src/agent/ports/model-caller.ts`、`tool-broker.ts`、`pending-owner.ts` |
| 005 | `packages/sdk/src/agent/application/control-agent.ts` |
| 006 | `packages/sdk/src/agent/domain/budget-accounting.ts`、`packages/sdk/src/agent/application/budget-ledger.ts`；`AgentBudget` value object只读消费 ITEM-07 owner |
| 007 | `packages/sdk/src/agent/domain/event.ts`、`packages/sdk/src/agent/application/project-agent-event.ts`、`packages/sdk/src/public/agent/event.ts` |
| 008 | `packages/sdk/src/agent/application/recover-agent.ts`、`packages/sdk/src/testing/scripted-agent-driver.ts`、`loop-fixtures.ts`、`packages/sdk/test/item-08/**`、`examples/minimal-agent/basic-loop.ts` |
| 009 | `packages/sdk/src/agent/domain/steer.ts`、`packages/sdk/src/agent/application/steer-agent.ts`、`packages/sdk/test/item-08/steer.test.ts` |
| 010 | `packages/sdk/src/agent/domain/refinement.ts`、`packages/sdk/src/agent/application/run-verification.ts`、`packages/sdk/test/item-08/refinement.test.ts` |
| 011-CUR | `packages/sdk/src/agent/domain/permission-current-context.ts`、`packages/sdk/test/fixtures/item-08/permission-current-context.v1.json`、`packages/sdk/test/item-08/p0/permission-current-context.test.ts`。不实现 inspect / attach / leftover 钉 relationRevision |
| 011 | `packages/sdk/src/agent/domain/permission-current.ts`、`packages/sdk/src/agent/application/permission-current.ts`、`packages/sdk/src/agent/ports/permission-current-binding-read.ts`、`packages/sdk/src/agent/application/start-agent.ts`（3-key codec + `startAgentRunWithPermissionCurrentV1` + `copyAgentRunStoreValueV1`）、`packages/sdk/src/agent/application/continue-agent.ts` 与 `control-agent.ts`（只 round-trip `currentBinding`）、`packages/sdk/test/fixtures/item-08/permission-current.v1.json`、`packages/sdk/test/item-08/p0/permission-current.test.ts`。禁止改 `run.ts` 闭集。禁止 `011-A` |
| 012 | `packages/sdk/src/agent/ports/run-root-read-source.ts`、`packages/sdk/src/agent/application/get-run-root.ts`、`packages/sdk/test/fixtures/item-08/run-root-read-source.v1.json`、`packages/sdk/test/item-08/p0/run-root-read-source.test.ts`。只读复用 002/011 codec/envelope，禁止 public/barrel/composition/TaskBoard/Host |
| 013（候选，未建 WO） | `packages/sdk/src/agent/domain/lifecycle-transition-fact.ts`、`permission-current.ts`、`control-command.ts`、`lifecycle.ts`；`packages/sdk/src/agent/application/start-agent.ts`、`control-agent.ts`、`permission-current.ts`、`finalize-agent-run.ts`、`drain-agent-lifecycle.ts`；`packages/sdk/src/agent/ports/agent-lifecycle-source.ts`；`packages/sdk/test/fixtures/item-08/agent-lifecycle-source.v1.json`、`run-transitions.v1.json`；`packages/sdk/test/item-08/p0/agent-lifecycle-source.test.ts`、`run-transitions.test.ts`。一份 WO 共有一个组合验收；不允许 ITEM-04/15/Host/public/barrel/composition 文件 |
| 022 | `packages/sdk/src/agent/adapters/freeze-capabilities.ts`、`packages/sdk/test/item-07/p0/resolve-start.test.ts`、`packages/sdk/test/item-08/m2-agent-private-root-strict.test.ts`；只做exact optional与真实root strict correction，不改ITEM-07 Contract/fixture |

Shared public runtime facade/barrel、composition、ITEM-04 event journal、ITEM-10 Effect、ITEM-14 executor/scheduler、Host/provider adapters 为 deny scope。全部 Action还禁止修改 requirements/architecture/SSOT/其他 Item docs、未登记 vendor 或 Adeptify path。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-08-001 | `packages/sdk/test/fixtures/item-08/run-transitions.v1.json` | 每个 state×typed `AgentCommandIntent` 得到精确 next state/error；未知 kind/product DTO dispatch=0；无未枚举 transition |
| FX-ITEM-08-002 | `packages/sdk/test/fixtures/item-08/scripted-loop.v1.json` | no-tool、single-tool、multi-tool logical order、waiting-input transcript snapshot |
| FX-ITEM-08-003 | `packages/sdk/test/fixtures/item-08/budget-ledger.v1.json` | reserve/known commit/refund；unknown commit full reservation；下一调用 count=0 on exhausted |
| FX-ITEM-08-004 | `packages/sdk/test/fixtures/item-08/crash-fences.v1.json` | model/tool/observation/terminal 每 fence 的 restart state、dispatch count、reconcile result |
| FX-ITEM-08-005 | `packages/sdk/test/fixtures/item-08/steer-races.v1.json` | enqueue/replay/overflow/stop/pause/Pending 竞态；仅下一 safe model boundary 消费，Turn/model/cwd/output schema 不变 |
| FX-ITEM-08-006 | `packages/sdk/test/fixtures/item-08/refinement.v1.json` | on/off、verification pass/fail/repair-budget-exhausted/crash 的唯一同 Run 结果 |
| FX-ITEM-08-007 | `packages/sdk/test/fixtures/item-08/start-agent.v1.json` | committed receipt → 一个 prepared Run/turn-1；同 key replay；异 input conflict；start-commit response-loss；零 activate-turn |
| FX-ITEM-08-008 | `packages/sdk/test/fixtures/item-08/continue-agent.v1.json` | prepared → `RUN_NOT_CONTINUABLE`；continuable → 新 prepared `turn-N` 无 lease；pending 同 Turn 无伪 user message；同 key replay；CAS 一个 winner |
| FX-ITEM-08-021 | `packages/sdk/test/fixtures/item-08/permission-current-context.v1.json` | 011-CUR：两键 contextRef kind=`agent-run`；extra currentRef/relationRevision/runRef 拒绝；不证明 inspect / attach |
| FX-ITEM-08-022 | `packages/sdk/test/fixtures/item-08/permission-current.v1.json` | 011：attach 同 CAS；get 失败 fail-closed；replace winner/loser；inspect 四键；continue round-trip；response-loss replay；in-process restart inspect |
| FX-ITEM-08-023 | `packages/sdk/test/fixtures/item-08/activate-agent-turn.v1.json` | 004 leftover：prepared+binding → running lease；缺 currentBinding 拒绝；relationRevision 不推进；零 model/Tool |
| FX-ITEM-08-024 | `packages/sdk/test/fixtures/item-08/scripted-agent-turn.v1.json` | 008 leftover：scripted complete → terminal/wait-input/reconcile；14 invoke=0；不得占用 FX-002 |
| FX-ITEM-08-025 | `packages/sdk/test/fixtures/item-08/retry-agent.v1.json` | 005 leftover 已 done：retry persist 001 applyRetry；RETRY_NOT_SAFE 零写；不得占用 FX-002 |
| FX-ITEM-08-026 | `packages/sdk/test/fixtures/item-08/consume-agent-steer.v1.json` | 009 leftover 已 done：读 Run 派生 facts 再 persist consume；prepared persist=0；不得占用 FX-002 |
| FX-ITEM-08-027 | `packages/sdk/test/fixtures/item-08/verify-agent-boundary.v1.json` | 010 leftover 已 done：duck-type verify 再 persist begin/settle；prepared persist=0；不得占用 FX-002 / FX-006 |
| FX-ITEM-08-028 | `packages/sdk/test/fixtures/item-08/subscribe-agent-events.v1.json` | 007 leftover 已 done：Run.sessionRef 钉 event-stream；CanonicalEvent 经 007-A；不得占用 FX-002 |
| FX-ITEM-08-029 | `packages/sdk/test/fixtures/item-08/scripted-agent-turn-dispatch.v1.json` | 008 leftover tools.dispatch 已 done：kind=tools dispatch=1 仍 wait-input；不得占用 FX-002 |
| FX-ITEM-08-030 | `packages/sdk/test/fixtures/item-08/scripted-agent-turn-persist.v1.json` | 008 leftover observation persist 已 done：tools dispatched append=1；text append=0；不得占用 FX-002 |
| FX-ITEM-08-031 | `packages/sdk/test/fixtures/item-08/run-root-read-source.v1.json` | 012：owner-bound exact Run-root read 的 ok/invalid/absent/foreign/stale/corrupt/unavailable、currentBinding physical revision、concurrency/restart/identity mutation |
| FX-ITEM-08-032 | `packages/sdk/test/fixtures/item-08/agent-lifecycle-source.v1.json` | 013 候选：四类 lifecycle type/六类 edge/七个 binding expectation literal、四 tag exact canonical hash独立复算、stop exact running citation、commit-control retained Stop lineage restart、capacity=3/order、整信封 1 MiB / +1、legacy absent bytes + read/drain gap、same replay/changed fingerprint、binding/Run-CAS/hidden-inspection/append fences、Store/Clock fault matrix、poison/foreign owner/terminal recovery、`success/recovery_required/outcome_unknown/error`；只在 ITEM-04 binding/event blocker 关闭并创建唯一 013 WO 时落盘 |

全部 hand-authored/generated、无真实 prompt/secret/path，schema `item-08-fixture/1`；oracle 更新必须说明 Contract version 影响。

011-CUR 登记 `FX-ITEM-08-021`。011 整页登记 `FX-ITEM-08-022`。不得以 Run transition 或 ITEM-12 content fixture 代替 current-binding oracle。

## 6. Exact validation

`cwd=/Users/oreal/adeptify-home/repos/prologue`；下表 VAL 命令 expected exit `[0]`，ACT-013 的全仓 `check-docs` 例外见本节末。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-08-001 | `pnpm --filter @prologue/sdk test -- item-08` | 180s | CTR-ITEM-08-001～CTR-ITEM-08-008；BEH-ITEM-08-001～BEH-ITEM-08-016 | Git/CI test result |
| VAL-ITEM-08-002 | `pnpm --filter @prologue/sdk test:contract -- agent-loop` | 180s | scripted port/Mock parity、recovery | Git/CI test result |
| VAL-ITEM-08-003 | `pnpm --filter @prologue/sdk api-report` | 120s | start/continue/control/event API v1 | Git/CI test result |

ACT-011 实现门见 `WO-ITEM-08-011` §7 focused + 001/002/003/005-A/CUR 回归 + `ARCHITECTURE_VALID`。不得把 VAL-ITEM-08-001～003 或 12-009 通过解释为 loop / `revalidate` 已交付。

`ACT-013` 候选实现命令已冻结，但不得在 `BLOCK-ITEM-08-LIFECYCLE-01` 关闭前运行实现或写结论：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/agent-lifecycle-source.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-transitions.test.ts packages/sdk/test/item-08/p0/start-agent.test.ts packages/sdk/test/item-08/p0/permission-current.test.ts packages/sdk/test/item-08/p0/agent-control.test.ts packages/sdk/test/item-08/p0/continue-agent.test.ts packages/sdk/test/item-08/p0/activate-agent-turn.test.ts packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts packages/sdk/test/item-08/p0/run-root-read-source.test.ts packages/sdk/test/item-08/p0/budget-ledger.test.ts packages/sdk/test/item-08/p0/consume-agent-steer.test.ts packages/sdk/test/item-08/p0/get-budget.test.ts packages/sdk/test/item-08/p0/get-steer.test.ts packages/sdk/test/item-08/p0/get-verification.test.ts packages/sdk/test/item-08/p0/retry-agent.test.ts packages/sdk/test/item-08/p0/steer-ledger.test.ts packages/sdk/test/item-08/p0/subscribe-agent-events.test.ts packages/sdk/test/item-08/p0/verification-ledger.test.ts packages/sdk/test/item-08/p0/verify-agent-boundary.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/domain/lifecycle-transition-fact.ts packages/sdk/src/agent/domain/permission-current.ts packages/sdk/src/agent/domain/control-command.ts packages/sdk/src/agent/domain/lifecycle.ts packages/sdk/src/agent/application/start-agent.ts packages/sdk/src/agent/application/control-agent.ts packages/sdk/src/agent/application/permission-current.ts packages/sdk/src/agent/application/finalize-agent-run.ts packages/sdk/src/agent/application/drain-agent-lifecycle.ts packages/sdk/src/agent/application/continue-agent.ts packages/sdk/src/agent/application/activate-agent-turn.ts packages/sdk/src/agent/application/scripted-agent-turn.ts packages/sdk/src/agent/application/get-run-root.ts packages/sdk/src/agent/application/budget-ledger.ts packages/sdk/src/agent/application/consume-agent-steer.ts packages/sdk/src/agent/application/project-agent-event.ts packages/sdk/src/agent/application/steer-agent.ts packages/sdk/src/agent/application/verification-ledger.ts packages/sdk/src/agent/application/verify-agent-boundary.ts packages/sdk/src/agent/ports/agent-lifecycle-source.ts packages/sdk/test/item-08/p0/agent-lifecycle-source.test.ts packages/sdk/test/item-08/p0/run-transitions.test.ts packages/sdk/test/item-08/p0/start-agent.test.ts packages/sdk/test/item-08/p0/permission-current.test.ts packages/sdk/test/item-08/p0/agent-control.test.ts packages/sdk/test/item-08/p0/continue-agent.test.ts packages/sdk/test/item-08/p0/activate-agent-turn.test.ts packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts packages/sdk/test/item-08/p0/run-root-read-source.test.ts packages/sdk/test/item-08/p0/budget-ledger.test.ts packages/sdk/test/item-08/p0/consume-agent-steer.test.ts packages/sdk/test/item-08/p0/get-budget.test.ts packages/sdk/test/item-08/p0/get-steer.test.ts packages/sdk/test/item-08/p0/get-verification.test.ts packages/sdk/test/item-08/p0/retry-agent.test.ts packages/sdk/test/item-08/p0/steer-ledger.test.ts packages/sdk/test/item-08/p0/subscribe-agent-events.test.ts packages/sdk/test/item-08/p0/verification-ledger.test.ts packages/sdk/test/item-08/p0/verify-agent-boundary.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/agent/domain/lifecycle-transition-fact.ts packages/sdk/src/agent/domain/permission-current.ts packages/sdk/src/agent/domain/control-command.ts packages/sdk/src/agent/domain/lifecycle.ts packages/sdk/src/agent/application/start-agent.ts packages/sdk/src/agent/application/control-agent.ts packages/sdk/src/agent/application/permission-current.ts packages/sdk/src/agent/application/finalize-agent-run.ts packages/sdk/src/agent/application/drain-agent-lifecycle.ts packages/sdk/src/agent/ports/agent-lifecycle-source.ts packages/sdk/test/fixtures/item-08/agent-lifecycle-source.v1.json packages/sdk/test/fixtures/item-08/run-transitions.v1.json packages/sdk/test/item-08/p0/agent-lifecycle-source.test.ts packages/sdk/test/item-08/p0/run-transitions.test.ts
```

上面的 strict `tsc` roots 明确覆盖每个读取/回写共享 Run envelope 的 application source 与对应 focused regression，不能只编译新 codec/writer。`check-docs` 是全仓历史边界报告，不写不可达的固定错误数或 `expected=0`。在既有治理债关闭前，候选 013 只要求本次四份设计文档与新 013 不新增诊断；其余冻结命令必须 exit `0`。

## 7. 失败、partial、crash、rollback、handoff

- Action 失败不允许发布新 reducer state/API；实现+fixture+tests 为同一提交边界，失败 `revert_patch`。
- Durable partial 只可能来自运行时 fence：使用 ITEM-04 journal 恢复到完整 Run/Turn；model/Tool dispatch 未知必须 `reconciliation_required`，不得以代码 rollback 模拟未发生。
- pause/stop 只在 safe boundary commit；不能证明外部结果时 handoff 到 ITEM-10 reconcile。预算 unknown 非 rollbackable，按 full reservation 记账并留下 receipt。
- root permission candidate publication后、Run attach前崩溃只留下 unattached historical content；Run owner CAS提交后响应丢失只 inspect/replay 同一 mutation。restart 只从 exact `agent-run` owner state恢复 current ref/relation revision，不从 ITEM-12 content、reference edge、receipt、Operation、event或 latest/live resolver猜 current。
- Lifecycle writer 在 CAS 前先通过注入 Port 取得 exact Operation fact citation/opaque binding receipt，再把 binding、transition fact与 replay summary 随获胜 Run CAS 一起保留；这不是 Operation sibling 或第二事实源。CAS throw/receipt unknown 必须用同一 command/fingerprint 调 accepted hidden inspection：exact committed 才可返回含 byte-equivalent committed 的 `success|recovery_required`，exact absent 才可安全重试或返回可证 pre-CAS error，conflict/inspection unavailable、throw、malformed或 unknown 只可 `outcome_unknown` 且不携带 committed。known committed 后 source/event failure 才是 `recovery_required`；restart 从 retained facts从头幂等 append，无 retire/marker/第二 Run CAS。
- 需要新增 state/command、改变 retry eligibility、事件 sequence owner、unknown refund 或 Tool direct execution时停止并进入 `contract_review`。
- Handoff 必须包含 Action diff、相关 validation 结果、fixture 场景覆盖、Run/Turn transition coverage、external-call counters、API Report diff、ITEM-09/17 可消费 symbol list；不生成独立 evidence/artifact/checksum，未决项为空。

## 8. 退出门

一个 Run 同时最多一个 active Turn lease；全部 control transition 唯一；continuePending 不插伪 user message；steer 只在当前 Turn 的下一安全模型边界消费且不改变冻结解析；refinement=on 默认执行同 Run standard verification；预算默认有界且 unknown 不退款；stop/retry 不重放未知副作用；public events 只投影 ITEM-04 canonical facts；Mock 不冒充 Provider/Host 安全。root `agent-run` 还必须只有一个 owner-held current permission ref；relation revision不随无关Run变化推进，replace不删除旧ITEM-12 content，ITEM-12只有before/after只读复验权。Lifecycle source 只从同 CAS capacity-3 retained fact/binding 开始，按 Run revision 通过注入的 opaque event Port 重放唯一 journal retained identity；event receipt 不暴露 sequence/digest/cursor，且不建 projected marker或第二事实源。CAS outcome 只能由 accepted receipt或 hidden inspection证明；但在 ITEM-04 binding/event adapter + composition WO accepted 前，这仍只是已冻设计，不是工程交付。loop activate 仍归 004。

## ACT-ITEM-08-016 — M3 production Agent loop source

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-08-016` | `CTR-ITEM-08-039` M3 loop start source | 07-011 + 04-032 + 14-013 + M2 Model accepted → 本页 `ready/done/accepted` → 01-027 |
| `ACT-ITEM-08-017` | `CTR-ITEM-08-040` M3 Agent run-key namespace | 08-016 + 01-029 accepted → 本页 `ready/done/accepted`；派生 run-key；不改 handleDigest 预像 |
| `ACT-ITEM-08-018` | `CTR-ITEM-08-041` attached start + activate-turn | 08-017 + 08-011 + 08-004 leftover accepted → 本页 `ready/done/accepted`；不改 08-016 六键 factory |
| `ACT-ITEM-08-019` | `CTR-ITEM-08-042` attached settle-turn | 08-018 + 08-004 leftover + 08-001 accepted → 本页 `ready/done/accepted`；不 wrapping 08-008 leftover；不 continue |
| `ACT-ITEM-08-020` | `CTR-ITEM-08-043` attached continue source | 08-019 + 08-003 accepted → 本页 `ready/done/accepted`；leftover-pin settled handle；不 pending；不 wrapping 08-006 leftover |
| `ACT-ITEM-08-021` | `CTR-ITEM-08-044` attached control source | 08-005-A + 08-018 + 08-019 + 01-031 accepted → 本页 `ready/done/accepted`；leftover-pin running 或 settled handle；不 retry；不 public；不 wrapping 08-006 leftover |

## ACT-ITEM-08-022 — Agent private-root exact optional correction

真实`m2-runtime.ts` strict program在Agent owner只剩`freeze-capabilities.ts`一条TS2379：two-pass mismatch错误输入把可空`changed?.ref.*`作为显式undefined optional keys传入factory。本Action不改变accepted `CTR-ITEM-07-008` / `BEH-ITEM-07-009`；只在changed absent时省略ref trio、present时传三个确定值，并以真实root Agent diagnostics=0与existing two-pass exact safeContext/call-count回归验收。revision 1 review=`REJECT 0/1/0`的唯一前置状态P1已由08-014 fresh A级accepted关闭；revision 2 design review=`ACCEPT 0/0/0`，现可执行。

ITEM-08保留 M3 production Run start handle 的唯一owner。本页包装 `startAgentRunV1`；scripted driver 不是 production evidence。不 activate-turn、不 Model/Tool execute。
