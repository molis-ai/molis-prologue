# ITEM-08 Agent Loop Control Plan

## 1. Outcome 与边界

交付唯一 Agent Run/Turn reducer 与 `start/continue/continuePending/steer/stop/pause/resume/retry` 控制面，统一模型轮次、Tool observation、预算与 public Agent events。Loop 只消费 ITEM-07 committed resolution、ITEM-10 Pending/Effect facts、ITEM-14 Tool broker 和 ITEM-04 Operation/Event kernel；不执 I/O，不建立第二审批、journal 或 Tool executor。

ITEM-08 也是 root `ExactRef<"agent-run">` 状态的既有 owner。root Run 的 authoritative current permission snapshot relation 必须内嵌在同一 durable Run aggregate / mutation owner 中：一个 root Run 恰有一个 current exact ref，并有只在 initial attach / replace 时推进的独立 relation revision。ITEM-12 仍唯一拥有 immutable permission snapshot value/hash/content，ITEM-07 只生产冻结 composition/candidate receipt，ITEM-04 只拥有通用 Operation/Attempt，ITEM-10 只消费 verified hash；这些边界都不能成为第二 current writer。

覆盖 `A-01/A-01b/A-02/A-02b/A-03/A-22/A-23/A-42`。TaskBoard/Goal/mode 由 ITEM-09，Subagent/worker 与 detached refinement 由 ITEM-17。

Nexus capability disposition：`NXC-001/NXC-003 = reshape`；保留 typed TaskCommand 的 exact start/continue/control 与恢复行为，排除 Nexus UI、Shell composition、按钮/view-model 和产品 DTO。

### 1.1 Foreign producer seams 复杂度必要性审查

| 结论 | 本轮范围 |
|---|---|
| **当前必须** | 用一份 JIT WO 实现 owner-bound exact Run-root 窄读面，复用既有 `agent-run-v1` authoritative row；采纳 ITEM-04 已冻 additive target，冻结 lifecycle 的唯一责任链 `Run same-CAS retained transition fact → ITEM-04 Operation fact → ITEM-04 canonical append`、稳定 identity 最小 binding 与 crash/response-loss 退出条件；明确 002/005 候选、004 排除、008 scripted-only |
| **可以延后** | public `runtime.agent.get`、list/history/subscribe 合并、TaskBoard DTO、SessionEnd production writer、lifecycle cause/status/payload registry、ITEM-15 hook mapping、retained transition fact 的 exact envelope key/capacity/read-drain Port 与 edge mapping；只有 source target 复核稳定后再冻 |
| **应当删除** | 用 activate-turn 冒充 Run get 或 SessionEnd；让 ITEM-09 deep import `agent/application/**` / `AGENT_RUN_STORE_CODEC`；把 008 duck-type `journal.append` 升格为 production lifecycle source；双 CAS 假原子、第二 event source/sequence、latest/list fallback、把 ACT-012 的 decode/get/freeze 拆成多份微 WO、spec/artifact/runner |

收缩后的最小完整设计只有两条：`CTR-ITEM-08-033` 由 `ACT/WO-ITEM-08-012` 单独实现 source，不捎带 ITEM-09 adapter/public get；`BLOCK-ITEM-08-LIFECYCLE-01` 采纳 ITEM-04 已冻的 source kind / event identity / Operation 对账拓扑，只冻结跨 owner 稳定不变量和下一轮退出条件，不猜 ITEM-08 尚未闭合的 fact envelope、capacity、drain 与 edge mapping。

### 1.2 迁移分类与现有参考

- Run-root read（ACT-012）：`适配复用` Prologue 既有 `AgentRunStoreEnvelopeV1` / `AGENT_RUN_STORE_CODEC` / owner-bound AtomicStore；Adeptify 没有可直接复制的 Prologue exact-ref surface。其 `client-core/ts/ai/execution-store` exact stream load 仅作 `借鉴`，vendor copy=`0`。
- Lifecycle recovery：`借鉴` Adeptify `client-core/ts/tests/ai/task-command-run-idempotency.test.ts` 的 durable `eventPublicationStatus=pending → restart replay → published` 恢复结果；Prologue 必须适配 Run / Operation / canonical event 三个既有 owner，不复制其 TaskBoard record、file store 或 projected `mark-published` 同版本写回，也不用第二次 Run CAS 伪装跨 owner 原子性，vendor copy=`0`。

## 2. 冻结前置

| 前置 | Version | 必需事实 |
|---|---:|---|
| CTR-ITEM-03-004～006 | 1 | model call handle、canonical stream、usage facts |
| CTR-ITEM-04-004/005 | 1 | Operation/Attempt/event journal/replay；canonical sequence owner |
| CTR-ITEM-07-001～006 | 1 | committed start/turn/execution-profile resolution；public owner 不可覆盖 |
| CTR-ITEM-10-001～005/007 | 1 | Pending/Effect states、unknown/reconcile、canonical event projection |
| CTR-ITEM-14-002/003/005 | 1 | Tool execute/observation/scheduler contract |

依赖顺序遵循 X-05：ITEM-10 先于 ITEM-14，二者 production contract 未就绪时只能注入 scripted ports，不能发布 production Tool path。

`CTR-ITEM-08-033` 只依赖 accepted ITEM-02 owner-bound AtomicStore与 accepted 002 `agent-run-v1` codec；`WO-ITEM-08-011` 已 accepted，其 optional sibling shape 是兼容输入、仍不是本 source 的直接行为前置。`ACT/WO-ITEM-08-012` 现已 `done/accepted`，只关闭 ITEM-09 exact Run-root foreign source implementation前置；consumer adapter仍归 ITEM-09。Lifecycle production source已有 ITEM-04 additive target设计，但该 source implementation尚未 accepted，且 ITEM-08 exact fact envelope/capacity/read-drain/writer mapping未冻；当前保持 `BLOCK-ITEM-08-LIFECYCLE-01`，不把 002/005/008历史完成态解释为该前置已完成。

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

全部 hand-authored/generated、无真实 prompt/secret/path，schema `item-08-fixture/1`；oracle 更新必须说明 Contract version 影响。

011-CUR 登记 `FX-ITEM-08-021`。011 整页登记 `FX-ITEM-08-022`。不得以 Run transition 或 ITEM-12 content fixture 代替 current-binding oracle。

## 6. Exact validation

`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-08-001 | `pnpm --filter @prologue/sdk test -- item-08` | 180s | CTR-ITEM-08-001～CTR-ITEM-08-008；BEH-ITEM-08-001～BEH-ITEM-08-016 | Git/CI test result |
| VAL-ITEM-08-002 | `pnpm --filter @prologue/sdk test:contract -- agent-loop` | 180s | scripted port/Mock parity、recovery | Git/CI test result |
| VAL-ITEM-08-003 | `pnpm --filter @prologue/sdk api-report` | 120s | start/continue/control/event API v1 | Git/CI test result |

ACT-011 实现门见 `WO-ITEM-08-011` §7 focused + 001/002/003/005-A/CUR 回归 + `ARCHITECTURE_VALID`。不得把 VAL-ITEM-08-001～003 或 12-009 通过解释为 loop / `revalidate` 已交付。

## 7. 失败、partial、crash、rollback、handoff

- Action 失败不允许发布新 reducer state/API；实现+fixture+tests 为同一提交边界，失败 `revert_patch`。
- Durable partial 只可能来自运行时 fence：使用 ITEM-04 journal 恢复到完整 Run/Turn；model/Tool dispatch 未知必须 `reconciliation_required`，不得以代码 rollback 模拟未发生。
- pause/stop 只在 safe boundary commit；不能证明外部结果时 handoff 到 ITEM-10 reconcile。预算 unknown 非 rollbackable，按 full reservation 记账并留下 receipt。
- root permission candidate publication后、Run attach前崩溃只留下 unattached historical content；Run owner CAS提交后响应丢失只 inspect/replay 同一 mutation。restart 只从 exact `agent-run` owner state恢复 current ref/relation revision，不从 ITEM-12 content、reference edge、receipt、Operation、event或 latest/live resolver猜 current。
- 需要新增 state/command、改变 retry eligibility、事件 sequence owner、unknown refund 或 Tool direct execution时停止并进入 `contract_review`。
- Handoff 必须包含 Action diff、三条 validation receipt、四组 fixture digest、Run/Turn transition coverage、external-call counters、API Report diff、ITEM-09/17 可消费 symbol list；未决项为空。

## 8. 退出门

一个 Run 同时最多一个 active Turn lease；全部 control transition 唯一；continuePending 不插伪 user message；steer 只在当前 Turn 的下一安全模型边界消费且不改变冻结解析；refinement=on 默认执行同 Run standard verification；预算默认有界且 unknown 不退款；stop/retry 不重放未知副作用；public events 只投影 ITEM-04 canonical facts；Mock 不冒充 Provider/Host 安全。root `agent-run` 还必须只有一个 owner-held current permission ref；relation revision不随无关Run变化推进，replace不删除旧ITEM-12 content，ITEM-12只有before/after只读复验权。WO-011 ready 后该 attach/inspect 退出门才可在实现验收后宣称；loop activate 仍归 004。
