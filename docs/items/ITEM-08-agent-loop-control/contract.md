# ITEM-08 Agent Loop Control Contracts

Contract version `1`. Public surface is `runtime.agent` / `@prologue/sdk/agent`. ITEM-04 remains the only Operation/Attempt/event journal owner; ITEM-08 stores Agent Run/Turn projections and commands，并唯一拥有 root `agent-run` aggregate 内的 current permission binding。CTR-ITEM-08-009 冻结 root attach/replace/inspect 的 exact surface；`contextRef` kind 由 CTR-ITEM-08-023 leftover 钉 `agent-run`。public `AgentRunSnapshot` / facade 仍不含 current 字段。

## 1. States and public commands

```ts
type AgentRunState =
  | "prepared" | "running" | "waiting-input" | "paused"
  | "completed" | "failed" | "cancelled" | "reconciliation-required";

type AgentTurnState =
  | "prepared" | "model-dispatched" | "receiving"
  | "awaiting-tools" | "committing"
  | "completed" | "failed" | "cancelled" | "reconciliation-required";

interface AgentRuntimeFacade {
  start(input: AgentStartInput, options?: { signal?: AbortSignal }): Promise<AgentRunHandle>;
  continue(input: AgentContinueInput, options?: { signal?: AbortSignal }): Promise<AgentRunHandle>;
  continuePending(input: ContinuePendingCommand): Promise<AgentRunHandle>;
  steer(input: AgentSteerCommand): Promise<AgentSteerReceipt>;
  stop(input: AgentControlCommand): Promise<AgentControlReceipt>;
  pause(input: AgentControlCommand): Promise<AgentControlReceipt>;
  resume(input: AgentControlCommand): Promise<AgentControlReceipt>;
  retry(input: AgentRetryCommand): Promise<AgentControlReceipt>;
  get(runRef: ExactRef<"agent-run">): Promise<AgentRunSnapshot>;
  subscribe(input: AgentEventSubscriptionInput): AsyncIterable<AgentEvent>;
}

interface AgentControlCommand {
  runRef: ExactRef<"agent-run">;
  expectedRevision: number;
  idempotencyKey: string;
  reasonCode?: string;
}

interface AgentSteerCommand {
  runRef: ExactRef<"agent-run">;
  expectedRevision: number;
  idempotencyKey: string;
  message: TextOrResourceInput;
}

interface AgentSteerReceipt {
  runRef: ExactRef<"agent-run">;
  acceptedForTurnRef: ExactRef<"agent-turn">;
  queueOrdinal: number;
  state: "queued" | "consumed";
  fingerprint: string;
}

type ContinuePendingCommand =
  | { kind: "resolved-input"; runRef: ExactRef<"agent-run">; expectedRevision: number; idempotencyKey: string; responseReceiptRef: ExactRef<"response-receipt"> }
  | { kind: "committed-observations"; runRef: ExactRef<"agent-run">; expectedRevision: number; idempotencyKey: string; observationRefs: readonly ExactRef<"tool-observation">[] };

interface AgentRetryCommand extends AgentControlCommand {
  failedTurnRef: ExactRef<"agent-turn">;
  narrowerOverrides?: AgentContinueOverrides;
}

interface AgentRunHandle {
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  activeTurnRef?: ExactRef<"agent-turn">;
  state: AgentRunState;
  revision: number;
}

interface AgentControlReceipt {
  ref: ExactRef<"agent-control-receipt">;
  runRef: ExactRef<"agent-run">;
  command: "stop" | "pause" | "resume" | "retry";
  previousState: AgentRunState;
  state: AgentRunState;
  runRevision: number;
  attemptRef?: ExactRef<"attempt">;
  reconciliationEffectRefs: readonly ExactRef<"effect">[];
}

interface AgentRunSnapshot extends AgentRunHandle {
  resolutionReceiptRef: ExactRef<"agent-resolution-receipt">;
  mode: AgentExecutionMode;
  turnRefs: readonly ExactRef<"agent-turn">[];
  pendingRefs: readonly ExactRef<"pending">[];
  budgetReceiptRef: ExactRef<"agent-budget-receipt">;
  terminalResultRef?: ExactRef<"result-resource">;
}

interface AgentEventSubscriptionInput {
  runRef: ExactRef<"agent-run">;
  afterCursor?: string;
  limit: number; // 1..1000 — P1 Domain validateAgentSubscribeWindowV1({ limit, bufferSize })；decode/越界 EVENT_INPUT_INVALID
  bufferSize: number; // 1..1000 — 同上；不发 SUBSCRIPTION_OVERFLOW
  signal?: AbortSignal;
}

type AgentEventPayload =
  | { kind: "run-state"; runRef: ExactRef<"agent-run">; state: AgentRunState; revision: number }
  | { kind: "turn-state"; turnRef: ExactRef<"agent-turn">; state: AgentTurnState; revision: number }
  | { kind: "text-delta"; turnRef: ExactRef<"agent-turn">; resourceRef: ExactRef<"result-resource">; ordinal: number }
  | { kind: "reasoning-metadata"; turnRef: ExactRef<"agent-turn">; summaryCode: string }
  | { kind: "tool-call" | "tool-observation"; ref: ExactRef<"tool-call"> | ExactRef<"tool-observation">; logicalIndex: number }
  | { kind: "pending"; pendingRef: ExactRef<"pending">; pendingKind: PendingKind; state: PendingState }
  | { kind: "budget"; receiptRef: ExactRef<"agent-budget-receipt"> }
  | { kind: "result-ref"; resultRef: ExactRef<"result-resource"> }
  | { kind: "source-event-unknown"; sourceType: string; safeTypeHash: string };
type AgentEvent = EventEnvelope<AgentEventPayload>;

type AgentCommandIntent =
  | { kind: "start"; input: AgentStartInput }
  | { kind: "continue"; input: AgentContinueInput }
  | { kind: "continue-pending"; input: ContinuePendingCommand }
  | { kind: "steer"; input: AgentSteerCommand }
  | { kind: "stop" | "pause" | "resume"; input: AgentControlCommand }
  | { kind: "retry"; input: AgentRetryCommand };
```

Runtime 从 Run/Session 派生 owner。所有 command refs 使用 lower-kebab kinds `agent-run`、`agent-turn`、`tool-observation`。
`AgentCommandIntent` 是 Nexus/legacy TaskCommand 的唯一 headless reshape：序列化 transport 必须按 `kind` 路由到同一 `AgentRuntimeFacade` 方法，不得建立第二 command handler、repository 或产品 DTO。

### 1.1 CTR-ITEM-08-003 Domain reducer（WO-001）

WO-ITEM-08-001 实现本条。纯 Domain：无 I/O、无 persist、无 CAS。Application persist/CAS 仍归 002/003/005。

```ts
createAgentRunV1(input: unknown): AgentLoopDomainResultV1<AgentRunRecordV1>;
decodeAgentRunRecordV1(input: unknown): AgentLoopDomainResultV1<AgentRunRecordV1>;
projectAgentRunV1(input: unknown): AgentLoopDomainResultV1<AgentRunProjectionV1>;
decodeAgentTurnRecordV1(input: unknown): AgentLoopDomainResultV1<AgentTurnRecordV1>;
projectAgentTurnV1(input: unknown): AgentLoopDomainResultV1<AgentTurnProjectionV1>;
decodeAgentDomainCommandV1(input: unknown): AgentLoopDomainResultV1<AgentDomainCommandV1>;
transitionAgentV1(input: unknown): AgentLoopDomainResultV1<
  | { status: "applied" | "no_change"; write: boolean; beforeRef: ExactRef<"agent-run"> | null; after: AgentRunRecordV1 }
  | { status: "steer-eligible"; write: false; beforeRef: ExactRef<"agent-run">; turnRef: ExactRef<"agent-turn"> }
>;
```

**Run 闭集键：** `schemaVersion, ref, sessionRef, operationRef, resolutionReceiptRef, mode, state, revision, turns, activeTurnId?, controlRequest?, waitingInputKey?, lastCommand?, createdAtMs, updatedAtMs`。禁止 `pendingRefs`、`budgetReceiptRef`、`terminalResultRef`、任何 `permission*` / `current` / `relationRevision`。root current binding 是 002 store envelope 的 optional sibling `currentBinding`（CTR-ITEM-08-009），不是本条 Domain 键。

**Turn 闭集键（embedded）：** `schemaVersion, id, revision, ordinal, state, resolutionCommitted, retryEligible?, createdAtMs, updatedAtMs`。

**不变量：** 最多一个非终态 Turn；`activeTurnId` 若在必须指向它；`waiting-input` 必须持有 lease；终态 Run 无 `activeTurnId` / `controlRequest`；`controlRequest` 只允许在 `running`；turns ordinal 从 1 连续，最多 256；revision `1..2147483647`；时间整数且不回退。

**create-run：** `resolutionCommitted=true` 时 Run=`prepared` + turn-1=`prepared`，无 lease。`activate-turn` 才变为 `running` 并持有 lease。

**steer 资格：** 仅 `running` + active Turn ∈ `{receiving, awaiting-tools}` → `steer-eligible`，不改 Run/Turn/revision。其它 running 变体 → `TURN_NOT_ACTIVE`。队列/overflow 归 WO-009。

**facts 闭集：** `nowMs, commandFingerprint, expectedRevision, resolutionCommitted, externalOutcome, openRequestMatched?, observationsCommitted?, revalidationPassed?, retryable?, allEffectsKnownTerminal?, budgetReservable?, operationState?, attemptState?`。`externalOutcome` = `none|not-dispatched|known-in-flight|unknown`。Turn 已过 prepared 时该字段必填。001 只比较 `commandFingerprint`，不 hash 正文。

**错误优先级：** decode → missing record → revision → idempotency → alignment → 表查找。

**对齐词表（可选 facts，冲突即拒）：** Run `prepared`↔Operation `prepared`；`running|waiting-input|paused`↔`running`；`completed|failed|cancelled` 同名；`reconciliation-required`↔`reconciliation_required`。Turn `prepared`↔Attempt `prepared`；`model-dispatched`↔`dispatched`；`receiving|awaiting-tools|committing`↔`receiving`；`completed`↔`committed`；`failed|cancelled` 同名；`reconciliation-required`↔`unknown`。

公开 8×8 与 lifecycle 边以 WO-ITEM-08-001 与本节矩阵为准；未列边一律 `INVALID_RUN_TRANSITION`。001 **不**实现 reconcile-run。`settle-turn completed` 不自动把 Run 标 completed。

### 1.2 CTR-ITEM-08-001 Application start（WO-002）

WO-ITEM-08-002 实现本条的 Application 切片。纯编排：不进 `@prologue/sdk/agent`、不改 public `AgentRuntimeFacade` / `AgentRunHandle` 字段。create-run 语义以 §1.1 为准，本切片 **只 persist prepared**，不调用 `activate-turn`，不 `prepareAttempt`。本切片 `startAgentRunV1` 仍写两键 `{schemaVersion,run}`。root current 由 CTR-ITEM-08-009 以 **同一 kind/codec 的 sibling** `currentBinding` 写入，不改本条 Domain record。

```ts
startAgentRunV1(input: unknown): Promise<
  | { status: "started"; handle: AgentStartHandleV1 }
  | { status: "rejected"; error: AgentStartError }
>;
```

**输入：** 已 committed 的 CTR-ITEM-07-008 `AgentResolutionReceipt` envelope（`receipt.ref` 是 composition locator），外加 Runtime owner、Session `get`、ITEM-04 `prepare`、AtomicStore、Clock、start `idempotencyKey`。不是 public `AgentStartInput`，不重跑 `resolveStartInputV1`。

**出生：** `createAgentRunV1` 是唯一 Run birth。`resolutionCommitted=true` → Run=`prepared` + turn-1=`prepared`，无 lease、无 `activeTurnRef`。`turnId` 固定 `turn-1`。禁止手写 record。CTR-ITEM-08-009 的 attach 入口必须调用本函数，不得另开 Domain birth。

**持久化：** ITEM-04 `prepare({kind:"agent_run"})` 是 durable 幂等篱笆。ITEM-08 把 `{schemaVersion:1,run:AgentRunRecordV1}` 写到 generic AtomicStore `kind="agent-run"` / `codecId="agent-run-v1"`。CTR-ITEM-08-009 可在同一 codec 增加 optional sibling `currentBinding`；`startAgentRunV1` 仍写两键。不发明 Host command 或 reserved kind。同 key + 同 canonical start input 返原 handle；异 input → `IDEMPOTENCY_CONFLICT`。

**本切片错误：** `AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT`。

### 1.3 CTR-ITEM-08-002 Application continue（WO-003）

WO-ITEM-08-003 实现本条的 Application 切片。纯编排：不进 `@prologue/sdk/agent`、不改 public `AgentRuntimeFacade` / `AgentRunHandle` 字段。transition 语义以 §1.1 为准。

```ts
continueAgentRunV1(input: unknown): Promise<
  | { status: "continued"; handle: AgentContinueHandleV1 }
  | { status: "rejected"; error: AgentContinueRunError }
>;
```

**不是 start 第二段。** `prepared` 上 continue / continuePending = start service only（002）。本切片 **不**调用 `activate-turn`。缺行或非 continuable → `RUN_NOT_CONTINUABLE`。

**同一 Run。** 只 `store.get/commit` 002 的 generic `kind="agent-run"` / `AGENT_RUN_STORE_CODEC`。禁止第二 store、禁止 persist `AgentTurnResolutionReceipt`。07-006 `mergeContinueResolutionV1` 只作 in-process gate；effective lists/mode 不写进 Run。

**新 Turn vs lease。** `continue`（仅 `user-input`）在 `running` + 零非终态 Turn 时追加 `turn-N`=`prepared`，清除 `activeTurnId`。`continue-pending` 只从 `waiting-input` 回到 `running`，**同一** `activeTurnId`；`committed-observations` 不得带 user message 字段。`retry-boundary` 归 005。

**ITEM-10。** production Pending 不是本切片前置。只消费脚本 `openRequestMatched` / `observationsCommitted`，不得伪造 Pending row。

**CAS。** Domain `expectedRevision` = Run `record.revision`；Atomic `expectedRevision` = `row.ref.revision`。同 key 同 fingerprint 返原 handle；异 fingerprint → `IDEMPOTENCY_CONFLICT`。并发 loser → `RUN_REVISION_CONFLICT`，不 silent rebase。不使用 Host `leaseKey`。

**本切片错误：** `CONTINUE_INPUT_INVALID`、`RUN_NOT_CONTINUABLE`、`TURN_ALREADY_ACTIVE`、`RESOLUTION_DENIED`、`OBSERVATION_NOT_COMMITTED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`、`AGENT_CONTINUE_TIMEOUT`。

### 1.4 CTR-ITEM-08-033 Owner-bound exact Run-root read（WO-ITEM-08-012 ready）

本条是 ITEM-08 authoritative Run aggregate 的 source-local 窄读能力，不是 CTR-ITEM-08-004 public `get/subscribe`，也不是 CTR-ITEM-08-025 `activateAgentTurnV1`。唯一事实源仍是 owner namespace 下 `kind="agent-run"` / `codecId="agent-run-v1"` 的 `AgentRunStoreEnvelopeV1.run`；`currentBinding`、budget、steer、verification、ITEM-04 event 与 TaskBoard 都不是 Run-root existence/state 的替代来源。

```ts
interface AgentRunRootReadInputV1 {
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
}

interface AgentRunRootViewV1 {
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: AgentRunState;
}

type AgentRunRootReadResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AgentRunRootViewV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code:
        | "AGENT_INPUT_INVALID"
        | "RUN_NOT_FOUND"
        | "STORAGE_CORRUPT"
        | "STORAGE_UNAVAILABLE";
    }>;

interface AgentRunRootReadSourceV1 {
  get(input: AgentRunRootReadInputV1): Promise<AgentRunRootReadResultV1>;
}

bindAgentRunRootReadSourceV1(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  store: AtomicStorePort;
}>): AgentRunRootReadSourceV1;
```

- **Owner / surface：** `WO-ITEM-08-012` 实现 source-local factory `bindAgentRunRootReadSourceV1`。composition 只能传入已验证 `RuntimeIdentity`；factory 立即复制并冻结 `{appId,ownerSubjectId}`、捕获 `store.get`，后续 caller identity/store method mutation 不得换 owner 或读路径。factory 不新建 bind-error 事实源；`get` 的全部可观察结果仍只是上述四码闭集。public input 与 TaskBoard Port 都不能传入/覆盖 owner。ITEM-09 的真实 consumer 是其后续 taskboard-owned `RunRootReadPort` adapter；它不得 import `agent/application/**`、codec 或 store。
- **Exact read：** 输入闭集恰好 `{schemaVersion,runRef}`。source 只做一次 owner-bound Atomic `get(kind="agent-run", id=runRef.id, codec=agent-run-v1)`。非空 row 必须同时满足：`row.ref.kind/id` 与 requested `kind/id` 全等；`row.ownerDigest===deriveOwnerNamespaceDigest(capturedOwner)`；`row.codecVersion===1`；decoded `run.ref.kind/id` 与 row/request key 全等；`run.revision===run.ref.revision`；physical `row.ref.revision>=run.ref.revision`。只有 decoded current `run.ref.revision===input.runRef.revision` 才成功。不得要求 `row.ref.revision===run.ref.revision`：accepted 011 optional `currentBinding` sibling 的合法 sibling-only CAS 可以推进同一 physical row revision而不推进 Run domain revision；本 source只消费该 codec shape，不消费 attach/replace/inspect 行为。输出是 copied/deep-frozen 五键 view，不返回 Turn、resolution receipt、mode、permission current、lastCommand、owner digest、physical row revision 或 raw envelope。
- **稳定错误：** 结果始终走上述 closed discriminated union，不以 undocumented throw 作为业务载体。malformed/extra/forged owner field → `{status:"error",code:"AGENT_INPUT_INVALID"}` 且 store read=0；missing、foreign owner、或合法 current row 中 decoded Run revision 与输入 exact revision 不同统一 `RUN_NOT_FOUND`，不泄露 current/physical revision；store 返回 row 但 physical key/owner digest/codec version、decoded closed record、Run kind/id、自身 ref↔revision 或 physical revision lower-bound 任一异常，或 accepted Atomic decode fault，统一 `STORAGE_CORRUPT`；accepted unavailable fault 与其他未识别的 store rejection 都安全归一为 `STORAGE_UNAVAILABLE`。所有失败 write/CAS/Clock/Lease/Operation/Journal/list/latest 调用=0。
- **并发 / 恢复：** 单次 get 只观察完整 preimage 或 postimage；只有并发 **Run-domain mutation** 推进 decoded `run.ref.revision` 后，旧 exact Run ref 才返回 `RUN_NOT_FOUND`，不得 silent rebase 到 latest。只修改 `currentBinding` 的 sibling CAS 即使推进 physical row revision，也不改变 exact Run 结果，原 `runRef` 仍成功。它是 read-only，idempotency/CAS/rollback=`N/A`；restart 后同 exact ref 重读同样规则，不扫描历史、不修复、不激活 Turn。
- **版本 / Mock：** schema `1`。增加字段、返回 latest/current revision、接受 caller owner 或改变 absent/foreign/stale 等价类均需 Contract review。Mock 必须运行同一 closed decode / exact-ref relation。`WO-ITEM-08-012` 已分配 source allowlist 与 `FX-ITEM-08-031`；页首 `ready / ready` 仅授权实现，不等于 accepted source。

### 1.5 BLOCK-ITEM-08-LIFECYCLE-01 Production lifecycle fact/event handoff

需要生产的 lifecycle 闭集是 `SessionStart | SessionEnd | Stop | StopFailure`。ITEM-04 core docs 已冻结 additive target `source.kind="agent-run-transition-fact"`、`eventId="evt_run_" + transitionId hex` 与 Run→Operation fact→canonical append 拓扑；当前实现尚未接受该分支。ITEM-08 本轮只冻结下面这些依赖稳定的跨 owner 不变量，**尚无可消费的 exact producer Contract**：

1. ITEM-08 的 authoritative durable business fact 是 lifecycle transition 的 committed Run postimage，以及在使该 transition 获胜的 **同一次 Run CAS** 中保留的 bounded immutable transition fact。它不是 final `CanonicalEventIntentV1`。不能先写 Run、再凭 process memory 现造 fact，也不能把 Run CAS、Operation CAS 与 event append 称为一个原子事务。
2. retained transition identity 的 canonical preimage 必须绑定 Runtime-derived owner namespace、exact Run before/committed-after ref、lifecycle kind、source command id / idempotency key 与 command fingerprint、accepted occurrence time / safe projection inputs，以及 deterministic ITEM-04 Operation command ID/fingerprint。`transitionId` 与 `transitionFingerprint` 均为 canonical `sha256:<64 lowercase hex>`；same binding 重试只 replay/inspect，任一 binding 改变必须冲突。final Operation fact ref 由 ITEM-04 command commit/replay 后确定，不能在 Run CAS 时伪造。
3. 唯一路径固定为 `Run CAS + retained transition fact → ITEM-04 replay/commit exact Operation command fact → ITEM-04 从两个 durable facts 编译 CanonicalEventIntentV1 → ITEM-04 journal append/receipt`。final source 必须绑定 exact committed Run ref、transition ID/fingerprint 与 exact Operation fact ref/command ID/fingerprint；sequence/cursor/event append 始终由 ITEM-04 分配。ITEM-08 不建立 lifecycle journal/outbox/event source，也不在 Operation fact 对齐前构造 final intent。
4. crash/response-loss 必须只有一条恢复路：Run CAS 前 crash=无事实；Run CAS 后而 Operation fact 前=从 retained fact 补交同一 Operation command；Operation fact 后而 append 前=用两个 durable facts 重建同一 intent 后补 append；append 后响应丢失=按 journal retained identity inspect/replay 原 receipt。任一阶段都不得重跑 Run reducer/CAS 或重复外部 effect；Operation conflict/malformed/unknown 必须 `RECONCILIATION_REQUIRED` 且 append=0。
5. ITEM-04 append/projector 不回写 authoritative Run。Journal identity 是 publication truth；不得复制 projected `mark-published`，也不得用第二次 Run CAS 伪装跨 owner 原子提交。未 append transition fact 的有界保留、按 committed Run revision 排序与 read/drain/retire exact 协议仍属 blocker。

**Writer map：** 08-002 只是 `SessionStart` 候选，08-005 只是 `Stop | StopFailure` 候选；二者当前 CAS 都不保留 transition fact，不能宣称 production source。08-004 只做 prepared→running activate-turn，明确排除 `SessionEnd`。08-008 是无 public export 的 scripted driver；它的 duck-type observation `journal.append` 不是 lifecycle transition fact/Operation fact，是否重写复用待裁决。08-007 只读投影 canonical event，也不是 producer。

**精确 blocker：** ITEM-04 已冻结 additive source target，但当前 runtime source union / writer 尚未实现和验收 `agent-run-transition-fact`。ITEM-08 的 `AgentRunStoreEnvelopeV1` 也没有 accepted transition-fact sibling/codec；四类 Run edge、fact exact keys/capacity、同 Run ordered retention、owner-only read/drain Port、Operation command与 lifecycle payload/cause/status mapping、SessionEnd writer 都未冻结。把这些塞入 001 closed Run keys、只覆盖 `lastCommand`、直接复用 008 append，或现在把 002/005 标为 ready，都会制造丢事实或第二 source。

**退出条件：** ITEM-04 generic additive source union/closed decode/event-ID/fingerprint 分支可以先以独立 JIT WO 实现并做跨 Item scoped acceptance；它不等待本 blocker，也不交付 lifecycle producer。随后由 ITEM-08 冻结 exact fact envelope/capacity/order/read-drain、四类 edge→Operation command/event payload mapping、production writers 与 recovery entry，并通过 fresh scoped review；ITEM-04 再以独立 Agent relation-adapter WO 验收 retained Run fact + Operation fact relation，相关 ITEM-08 producer WO 才可写 allowlist/fixture/组合测试并进入 ready 判断。退出前不新建 lifecycle producer WO、不改 002/005/008 为 ready，也不解锁 ITEM-15 lifecycle mapping。

### CTR-ITEM-08-010 Control persist（005-A）

`WO-ITEM-08-005-A` 已验收 `controlAgentRunV1` 的 stop/pause/resume persist。不实现 retry、loop 或 public facade。

- **Surface：** `packages/sdk/src/agent/application/control-agent.ts#controlAgentRunV1`。无 public export。
- **输入 / 输出：** closed command → frozen control receipt。委托 001 `transitionAgentV1` + 002 codec。
- **稳定错误：** `AGENT_INPUT_INVALID`；其余保持 001。
- **Mock / 消费方：** focused `FX-ITEM-08-009`。后继 005 retry。
- **版本：** `1`。retry persist 归 CTR-ITEM-08-027；loop / public 进入本切片为 breaking。

### CTR-ITEM-08-027 Retry persist（005 leftover）

`WO-ITEM-08-005` leftover 剩余唯一产品已交付：扩展已验收 `controlAgentRunV1`，persist 001 `kind:"retry"`。005-A stop/pause/resume 保持。禁止 `005-B`、public facade、`narrowerOverrides`。

- **Surface：** `packages/sdk/src/agent/application/control-agent.ts#controlAgentRunV1`。无 public export。
- **输入 / 输出：** retry 时 closed `{ store, clock, owner, command:{ kind:"retry", runRef, idempotencyKey, failedTurnRef, turnId, reasonCode? }, facts:{ retryable, allEffectsKnownTerminal, budgetReservable } }` → `{ status:"applied", receipt:{ previousState, state, runRevision } }`。成功 `state:"prepared"`。stop/pause/resume 无 `facts` 仍合法。
- **稳定错误：** `AGENT_INPUT_INVALID`、`INVALID_RUN_TRANSITION`、`RETRY_NOT_SAFE`、`RETRY_RECONCILIATION_REQUIRED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。`origin` / `path` / `fetch` / `execute` / `narrowerOverrides` extra 非法。
- **Mock / 消费方：** focused `FX-ITEM-08-025`。005-A `FX-ITEM-08-009` 回归。不得占用 `FX-ITEM-08-002`。
- **版本：** `1`。public retry / loop / `005-B` / 006 ledger 进入本切片为 breaking。

### CTR-ITEM-08-028 Steer consume at Run boundary（009 leftover）

`WO-ITEM-08-009` leftover 剩余唯一产品已交付：Application `consumeAgentSteerAtBoundaryV1`。读 002 Run 派生 `{ runState, turnState }`，必须调用 shipped `persistAgentSteerV1` consume。009-B 仍不自己读 Run。禁止 `009-D`、public `steer()`。

- **Surface：** `packages/sdk/src/agent/application/consume-agent-steer.ts#consumeAgentSteerAtBoundaryV1`。无 public export。
- **输入 / 输出：** closed `{ store, owner, runRef, idempotencyKey }` → persist consume 结果。
- **稳定错误：** `STEER_INPUT_INVALID`、`RUN_NOT_RUNNING`、`TURN_NOT_ACTIVE`、`STEER_QUEUE_EMPTY`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。`origin` / `path` / `fetch` / `message` / `text` / `prompt` extra 非法。
- **Mock / 消费方：** focused `FX-ITEM-08-026`。009-B 回归。不得占用 `FX-ITEM-08-002`。
- **版本：** `1`。public steer / model Host / `009-D` 进入本切片为 breaking。

### CTR-ITEM-08-011 Budget domain（006-A）

`WO-ITEM-08-006-A` 已验收 `transitionAgentBudgetV1` 的 reserve/commit/release Domain。不实现 persist、loop 或 03-017 public。

- **Surface：** `packages/sdk/src/agent/domain/budget-accounting.ts#transitionAgentBudgetV1`。无 public export。
- **输入 / 输出：** closed ledger + command + facts → frozen next ledger 与 `accounting`。
- **稳定错误：** `BUDGET_INVALID`、`BUDGET_EXHAUSTED`。unknown commit 成功且 `accounting=uncertain`。
- **Mock / 消费方：** focused `FX-ITEM-08-010`。后继 006-B persist 已交付。
- **版本：** `1`。persist/loop 进入本切片为 breaking。

### CTR-ITEM-08-012 Event domain（007-A）

`WO-ITEM-08-007-A` 已验收 `projectAgentEventV1` 的 closed payload 投影。不实现 pending、subscribe 或 sequence。

- **Surface：** `packages/sdk/src/agent/domain/event.ts#projectAgentEventV1`。无 public export。
- **输入 / 输出：** closed kind+facts → frozen event。无 sequence/cursor。
- **稳定错误：** `EVENT_INPUT_INVALID`。`pending` 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-08-011`。后继 007 subscribe。
- **版本：** `1`。pending/public/sequence 进入本切片为 breaking。

### CTR-ITEM-08-013 Steer queue domain（009-A）

`WO-ITEM-08-009-A` 已验收 `transitionSteerQueueV1` 的 enqueue/consume。不实现 persist、loop 或 public steer。

- **Surface：** `packages/sdk/src/agent/domain/steer.ts#transitionSteerQueueV1`。无 public export。
- **输入 / 输出：** closed queue + command + facts → next queue + receipt。无 raw message。
- **稳定错误：** `STEER_INPUT_INVALID`、`STEER_TOO_LARGE`、`STEER_QUEUE_FULL`、`STEER_QUEUE_EMPTY`、`IDEMPOTENCY_CONFLICT`、`RUN_NOT_RUNNING`、`TURN_NOT_ACTIVE`。
- **Mock / 消费方：** focused `FX-ITEM-08-012`。后继 009 persist。
- **版本：** `1`。persist/loop/public 进入本切片为 breaking。

### CTR-ITEM-08-017 Steer queue persist（009-B）

`WO-ITEM-08-009-B` 已验收 `persistAgentSteerV1`：第二 Atomic kind 的 enqueue/consume CAS。不实现 loop 或 public steer。

- **Surface：** `packages/sdk/src/agent/application/steer-agent.ts#persistAgentSteerV1`。无 public export。
- **输入 / 输出：** store + runRef + command + facts → `{ queue, receipt, runRef, storeRevision }`。
- **稳定错误：** `STEER_INPUT_INVALID`、`STEER_TOO_LARGE`、`STEER_QUEUE_FULL`、`STEER_QUEUE_EMPTY`、`RUN_NOT_RUNNING`、`TURN_NOT_ACTIVE`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-08-015`。后继 009 safe-boundary。
- **版本：** `1`。loop/public/009 整页进入本切片为 breaking。

### CTR-ITEM-08-021 Steer get by exact run ref（009-C）

`WO-ITEM-08-009-C` 已验收 Application `getAgentSteerV1`：exact runRef 读回 009-B queue。不 list。不 loop。

- **Surface：** `packages/sdk/src/agent/application/get-steer.ts#getAgentSteerV1`。无 public export。
- **输入 / 输出：** store + owner + exact runRef → `{ queue, receipt, runRef, storeRevision }`。
- **稳定错误：** `STEER_INPUT_INVALID`、`STEER_NOT_FOUND`。不发 `RUN_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-08-019`。不要冻 009 整页。
- **版本：** `1`。loop / list / 009 整页进入本切片为 breaking。

### CTR-ITEM-08-015 Verification domain（010-A）

`WO-ITEM-08-010-A` 已验收 `transitionVerificationV1` 的 on/off 状态。不实现 Host verifier 或 loop。

- **Surface：** `packages/sdk/src/agent/domain/verification.ts#transitionVerificationV1`。无 public export。
- **输入 / 输出：** closed `{ record, command, facts }` → frozen next record。
- **稳定错误：** `VERIFICATION_INPUT_INVALID`、`VERIFICATION_INVALID_TRANSITION`。
- **Mock / 消费方：** focused `FX-ITEM-08-013`。后继 010 verifier。
- **版本：** `1`。loop/Host/010 整页进入本切片为 breaking。

### CTR-ITEM-08-018 Verification persist（010-B）

`WO-ITEM-08-010-B` 已验收 Application `persistAgentVerificationV1`：010-A 后再 AtomicStore CAS。不 Host verifier。不 evidence。

- **Surface：** `packages/sdk/src/agent/application/verification-ledger.ts#persistAgentVerificationV1`。无 public export。
- **输入 / 输出：** store + runRef + command + facts + key → `{ record, runRef, storeRevision }`。
- **稳定错误：** `VERIFICATION_INPUT_INVALID`、`VERIFICATION_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-08-016`。不要冻 010 整页。
- **版本：** `1`。Host verifier / evidence / 010 整页进入本切片为 breaking。

### CTR-ITEM-08-019 Verification get by exact run ref（010-C）

`WO-ITEM-08-010-C` 已验收 Application `getAgentVerificationV1`：exact runRef 读回 010-B record。不 list。不 Host verifier。

- **Surface：** `packages/sdk/src/agent/application/get-verification.ts#getAgentVerificationV1`。无 public export。
- **输入 / 输出：** store + owner + exact runRef → `{ record, runRef, storeRevision }`。
- **稳定错误：** `VERIFICATION_INPUT_INVALID`、`VERIFICATION_NOT_FOUND`。不发 `RUN_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-08-017`。不要冻 010 整页。
- **版本：** `1`。Host verifier / list / 010 整页进入本切片为 breaking。

### CTR-ITEM-08-029 Verification at Run boundary（010 leftover）

`WO-ITEM-08-010` leftover 剩余唯一产品：Application `verifyAgentAtBoundaryV1`。读 002 Run 确认 active Turn，duck-type `verifier.verify`，必须调用 shipped `persistAgentVerificationV1` begin 再 settle。010-B 仍不自己读 Run state。禁止 `010-D`、Host verifier、evidence、public facade。

- **Surface：** `packages/sdk/src/agent/application/verify-agent-boundary.ts#verifyAgentAtBoundaryV1`。无 public export。
- **输入 / 输出：** closed `{ store, owner, runRef, verifier, idempotencyKey }` → persist begin/settle 结果。`verify` 结果闭集 `{ kind:"pass"|"skip"|"exhaust" }` 或 `{ kind:"fail", budgetReservable:boolean }`。skip → `skipped`；pass → `passed`；fail+budget 真 → `repair-available`；fail+budget 假 → `failed`；exhaust → `budget-exhausted`。
- **稳定错误：** `VERIFICATION_INPUT_INVALID`、`TURN_NOT_ACTIVE`、`VERIFICATION_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。`origin` / `path` / `fetch` / `hunk` / `message` / `text` / `prompt` / `execute` extra 非法。缺 Run / 无 activeTurn → `TURN_NOT_ACTIVE` 且 persist=0。
- **Mock / 消费方：** focused `FX-ITEM-08-027`。010-A/B/C 回归。不得占用 `FX-ITEM-08-002` / `FX-ITEM-08-006`。
- **版本：** `1`。Host verifier / evidence / public / `010-D` 进入本切片为 breaking。

### CTR-ITEM-08-016 Budget ledger persist（006-B）

`WO-ITEM-08-006-B` 已交付 `persistAgentBudgetV1`：第二 Atomic kind 的 reserve/commit/release CAS。不实现 loop 或 03-017。

- **Surface：** `packages/sdk/src/agent/application/budget-ledger.ts#persistAgentBudgetV1`。无 public export。
- **输入 / 输出：** store + owner + runRef + command + facts + key + 可选 `initialLedger` → `{ ledger, accounting, runRef, storeRevision }`。
- **稳定错误：** `BUDGET_INVALID`、`BUDGET_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-08-003`。后继 004 loop。不要冻 006 / 004 整页。
- **版本：** `1`。改 002 codec / 把 `budgetReceiptRef` 写进 Run / 006 整页进入本切片为 breaking。

### CTR-ITEM-08-020 Budget get by exact run ref（006-C）

`WO-ITEM-08-006-C` 已验收 Application `getAgentBudgetV1`：exact runRef 读回 006-B ledger。不 list。不 loop。

- **Surface：** `packages/sdk/src/agent/application/get-budget.ts#getAgentBudgetV1`。无 public export。
- **输入 / 输出：** store + owner + exact runRef → `{ ledger, accounting, runRef, storeRevision }`。
- **稳定错误：** `BUDGET_INVALID`、`BUDGET_NOT_FOUND`。不发 `RUN_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-08-018`。不要冻 006 整页。
- **版本：** `1`。loop / list / 006 整页进入本切片为 breaking。

### CTR-ITEM-08-014 Subscribe window domain（007-B）

`WO-ITEM-08-007-B` 已验收 `validateAgentSubscribeWindowV1` 的 `1..1000`。不实现 subscribe、cursor 或 sequence。

- **Surface：** `packages/sdk/src/agent/domain/subscribe-window.ts#validateAgentSubscribeWindowV1`。无 public export。
- **输入 / 输出：** closed `{ limit, bufferSize }` → frozen `{ limit, bufferSize }`。
- **稳定错误：** `EVENT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-014`。后继 007 leftover subscribe。
- **版本：** `1`。subscribe/cursor/007 整页进入本切片为 breaking。

### CTR-ITEM-08-030 Projected Agent event subscribe（007 leftover）

`WO-ITEM-08-007` leftover 剩余唯一产品已交付：Application `subscribeProjectedAgentEventsV1`。必须调用 shipped `validateAgentSubscribeWindowV1` 与 `projectAgentEventV1`。`runRef.sessionRef` leftover 钉 `event-stream` 身份。duck-type 已验收 subscribe Port。cursor mint / public facade / pending out of scope。禁止 `007-C`。

- **Surface：** `packages/sdk/src/agent/application/project-agent-event.ts#subscribeProjectedAgentEventsV1`。无 public export。
- **输入 / 输出：** closed `{ store, owner, subscribe, runRef, limit, bufferSize }` → `{ status:"ok", value }` AsyncIterable of 007-A events。`subscribe.subscribe` 入参 leftover 钉 `{ streamRef:{ kind:"event-stream", id:sessionRef.id, revision:1 }, bufferLimit }`。
- **稳定错误：** `EVENT_INPUT_INVALID` 及 007-B 原样码。未知 CanonicalEvent kind 投影为 `source-event-unknown`。`origin` / `path` / `fetch` / `afterCursor` / `cursor` / `sequence` / `pending` / `Date` / `execute` / `grant` / `host` extra 非法且 subscribe=0。缺 Run subscribe=0。
- **Mock / 消费方：** focused `FX-ITEM-08-028`。007-A/B 回归。不得占用 `FX-ITEM-08-002` / `011`～`027`。
- **版本：** `1`。public subscribe / cursor mint / `007-C` 进入本切片为 breaking。

### CTR-ITEM-08-022 Next-turn observation envelope（004-A）

`WO-ITEM-08-004-A` 已交付 `compileNextTurnObservationEnvelopeV1`：已结算 call + observation ref → next-turn 信封。不实现 loop Application、model/broker execute 或 CTR-006 整表。

- **Surface：** `packages/sdk/src/agent/domain/next-turn-observations.ts#compileNextTurnObservationEnvelopeV1`。无 public export。
- **输入 / 输出：** closed `{ schemaVersion, runRef, turnRef, calls, observations }` → `{ status:"ok", value }`；`value` 为 `{ schemaVersion:1, decision:"continue", runRef, turnRef, observationRefs }` 或 `{ schemaVersion:1, decision:"reconcile", runRef, turnRef }`。`observationRefs` 只含 succeeded/failed，按 `logicalIndex` 升序。
- **错误优先级：** decode/形状/禁止键/空 calls/in-flight → `LOOP_PROTOCOL_VIOLATION`；其后 `reconciliation-required` → `reconcile`（不再验 bijection）；再后 mismatch → `TOOL_OBSERVATION_INVALID`。
- **稳定错误：** `LOOP_PROTOCOL_VIOLATION`、`TOOL_OBSERVATION_INVALID`。不发 `MAX_ITERATIONS_REACHED` / `MODEL_CALL_FAILED` / `OBSERVATION_NOT_COMMITTED` / `CONTINUE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-020`。后继 004 loop。Memory ≠ Host。
- **版本：** `1`。loop/Host/broker/004 整页进入本切片为 breaking。

### CTR-ITEM-08-025 Activate-turn persist（004 leftover）

`WO-ITEM-08-004` 剩余唯一产品：Application `activateAgentTurnV1`。002/003 不调用 `activate-turn`。011：无 `currentBinding` 必须拒绝。本条不实现 CTR-006 整表、model/broker、14 dispatch。

- **Surface：** `packages/sdk/src/agent/application/activate-agent-turn.ts#activateAgentTurnV1`。无 public export。
- **输入 / 输出：** closed `{ store, clock, owner, command:{ runRef, idempotencyKey, turnId? } }` → `{ status:"activated", handle }`；`handle` 闭集 `runRef, sessionRef, operationRef, state:"running", revision, activeTurnRef`。`copyAgentRunStoreValueV1` 必须 round-trip `currentBinding.relationRevision`。
- **稳定错误：** `AGENT_INPUT_INVALID`、`INVALID_RUN_TRANSITION`、`PERMISSION_CURRENT_NOT_FOUND`、`RESOLUTION_DENIED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。缺 sibling `currentBinding` 在 clock/commit 前拒绝。`origin` / `path` / `fetch` / `execute` / `kind` extra 非法。
- **Mock / 消费方：** focused `FX-ITEM-08-023`。后继 008 scripted-loop。不得占用 `FX-ITEM-08-002`。
- **版本：** `1`。model/broker/14 dispatch / CTR-006 四向 / `004-B` / public facade 进入本切片为 breaking。

### CTR-ITEM-08-026 Scripted single-turn driver（008 leftover）

`WO-ITEM-08-008` 剩余唯一产品：Application `driveScriptedAgentTurnV1`。activate-turn 后 duck-type `model.complete` → `terminal | wait-input | reconcile`。禁止 Host execute、14 dispatch、`008-A`。

- **Surface：** `packages/sdk/src/agent/application/scripted-agent-turn.ts#driveScriptedAgentTurnV1`。无 public export。
- **输入 / 输出：** closed `{ store, clock, owner, model, command:{ runRef, idempotencyKey } }` → `{ status:"terminal"|"wait-input"|"reconcile", handle }`。
- **稳定错误：** `LOOP_PROTOCOL_VIOLATION`、`MODEL_CALL_FAILED`、`AGENT_INPUT_INVALID`、`PERMISSION_CURRENT_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-08-024`。不得占用 `FX-ITEM-08-002`。
- **版本：** `1`。Host / crash-fence / `008-A` 进入本切片为 breaking。14 dispatch leftover 见 `CTR-ITEM-08-031`。

### CTR-ITEM-08-031 leftover tools.dispatch duck-type（008 leftover）

`WO-ITEM-08-008` leftover 剩余唯一产品：`kind=tools` 时 duck-type `tools.dispatch` 恰好一次。production 不得 import `tool/**`。仍 `enter-waiting-input`。observation persist out of scope。禁止 `008-A`。

- **Surface：** `packages/sdk/src/agent/application/scripted-agent-turn.ts#driveScriptedAgentTurnV1`。无 public export。
- **输入 / 输出：** envelope 闭集加 `tools`（`dispatch`/`invoke` 方法）。tools complete 闭集 `{kind,calls,siblingFailurePolicy}`。`tools.dispatch({calls,siblingFailurePolicy,invoke:tools})` → `status=dispatched` 后 wait-input；否则 `LOOP_PROTOCOL_VIOLATION`。text/fail dispatch=0。
- **稳定错误：** 同 CTR-ITEM-08-026。
- **Mock / 消费方：** focused `FX-ITEM-08-029` + FX-024 回归。测试可注入 shipped `dispatchToolWaveV1`。不得占用 `FX-ITEM-08-002`。
- **版本：** `1`。import `tool-wave` / Host model / observation persist / `008-A` 进入本切片为 breaking。observation persist leftover 见 `CTR-ITEM-08-032`。

### CTR-ITEM-08-032 leftover observation persist duck-type（008 leftover）

`WO-ITEM-08-008` leftover 剩余唯一产品：`kind=tools` dispatched 后 duck-type `journal.append` 恰好一次。stream leftover-pin `{kind:"event-stream", id:sessionRef.id, revision:1}`。仍 `enter-waiting-input`。production 不得 import `session/application`。禁止 `008-A`。

- **Surface：** `packages/sdk/src/agent/application/scripted-agent-turn.ts#driveScriptedAgentTurnV1`。无 public export。
- **输入 / 输出：** envelope 闭集加 `journal.append`。tools dispatched → append 一次 `{schemaVersion, kind:"tool-observation", streamRef}`。text/fail append=0。缺 journal → `AGENT_INPUT_INVALID`。append throw → `LOOP_PROTOCOL_VIOLATION`。
- **稳定错误：** 同 CTR-ITEM-08-026。
- **Mock / 消费方：** focused `FX-ITEM-08-030` + FX-024 / FX-029 回归。不得占用 `FX-ITEM-08-002`。
- **版本：** `1`。import journal writer 实现体 / Host model / `008-A` 进入本切片为 breaking。

### CTR-ITEM-08-023 Root permission contextRef kind（011-CUR）

`WO-ITEM-08-011-CUR` 已验收 Domain `validateRootPermissionContextRefV1`：闭集两键 `{schemaVersion,contextRef}` → leftover 钉数字 `1` + ExactRef `"agent-run"`。不是 inspect Port。不是 leftover 钉 `relationRevision`。不是 `currentRef` 双必填。inspect/attach 见 CTR-ITEM-08-009。禁止 `011-A`。

- **Surface：** `packages/sdk/src/agent/domain/permission-current-context.ts#validateRootPermissionContextRefV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, contextRef}` → `{schemaVersion:1, contextRef}` 或 `AGENT_INPUT_INVALID`。
- **稳定错误：** `AGENT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-021`。12 不得把本刀当 inspect 授权。ITEM-10 不得把本刀当 current identity。attach/inspect 见 CTR-009。不要冻 12-009 / 10-002。
- **版本：** `1`。relationRevision leftover 钉 / currentRef 双必填 / inspect Port / attach / 08-011 整页进入本切片为 breaking。

### CTR-ITEM-08-024 Root permission current Domain（011）

`WO-ITEM-08-011` Domain：`compileRootPermissionCurrentViewV1` 与 `transitionRootPermissionCurrentV1`。无 I/O。不是 011-CUR 两键编译器。不要冻 08-004 / 12-009。

- **Surface：** `packages/sdk/src/agent/domain/permission-current.ts`。无 public export。
- **输入 / 输出：** 四键 view `{schemaVersion,contextRef,currentRef,relationRevision}` → frozen view 或 `AGENT_INPUT_INVALID`。transition 闭集 `{schemaVersion,binding,command,facts}` → `applied` / `replay` / `no_change` 或 PERMISSION_* / `IDEMPOTENCY_CONFLICT`。`relationRevision` 整数 `1..2147483647`，拒 `"1"` 与 `-0`；attach 起始 `1`；replace winner `observed+1`。
- **稳定错误：** `AGENT_INPUT_INVALID`、`PERMISSION_CURRENT_UNPUBLISHED`、`PERMISSION_CURRENT_MISMATCH`、`PERMISSION_CURRENT_NOT_FOUND`、`PERMISSION_CURRENT_CONFLICT`、`PERMISSION_CURRENT_INVALID`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-08-022`。Application 必须调用；禁止 Application 重写 revision 算术。
- **版本：** `1`。无关 command 推进 relationRevision 为 breaking。

### CTR-ITEM-08-009 Root permission current attach / replace / inspect

WO-ITEM-08-011 实现本条。ITEM-08 是 root `context → current ExactRef<"permission-snapshot">` 的**唯一 writer**。ITEM-12 只经 inspect 只读；ITEM-07 只提供 `ExactRef<"agent-resolution-receipt">` composition locator；ITEM-10 不读本条。child/Skill current 仍归 ITEM-17/20，本条 root-only。

**唯一事实源。** locator 固定 `ExactRef<"agent-run">`（CTR-ITEM-08-023）。authoritative current 与独立 monotonic `relationRevision` 存在同一 `kind="agent-run"` / `codecId="agent-run-v1"` store envelope 的 sibling `currentBinding` 内，**不**写入 `AgentRunRecordV1`，**不**复制 snapshot `value`/`hash`。`relationRevision` 只在 initial attach 或 replace winner 推进；continue/control 必须 `copyAgentRunStoreValueV1` round-trip，不得推进它。它不由 Run revision、permission ref/hash、12 content edge、07 receipt、04 Operation revision 或 event cursor 推导。

```ts
type RootPermissionCurrentViewV1 = Readonly<{
  schemaVersion: 1;
  contextRef: ExactRef<"agent-run">;
  currentRef: ExactRef<"permission-snapshot">;
  relationRevision: number; // 1..2147483647
}>;

type RootPermissionCurrentBindingV1 = Readonly<{
  schemaVersion: 1;
  currentRef: ExactRef<"permission-snapshot">;
  relationRevision: number;
  lastCommand: Readonly<{
    kind: "attach" | "replace";
    idempotencyKey: string;
    commandFingerprint: `sha256:${string}`;
    compositionRef: ExactRef<"agent-resolution-receipt">;
    candidateRef: ExactRef<"permission-snapshot">;
  }>;
}>;

type AgentRunStoreEnvelopeV1 =
  | Readonly<{ schemaVersion: 1; run: AgentRunRecordV1 }>
  | Readonly<{ schemaVersion: 1; run: AgentRunRecordV1; currentBinding: RootPermissionCurrentBindingV1 }>;

interface RootPermissionCandidateIdentityV1 {
  readonly schemaVersion: 1;
  readonly candidateRef: ExactRef<"permission-snapshot">;
  readonly parent: null;
}

interface RootPermissionCurrentBindingReadPort {
  inspect(input: Readonly<{
    schemaVersion: 1;
    contextRef: ExactRef<"agent-run">;
  }>): Promise<RootPermissionCurrentViewV1>;
}
```

Attached binding 的结构不变量是 `currentRef` 与 `lastCommand.candidateRef` 三键全等；shared Domain decode/transition 是唯一校验 owner。损坏行在 attach replay 与 replace 均 fail-closed，不得由 Application 各自复制校验或把 last candidate 当 replay 的替代条件。

`currentRef.kind` leftover 钉 `"permission-snapshot"`，`currentRef.revision` leftover 钉数字 `1`。inspect 输出不得含 hash/value/parent/compositionRef/lastCommand。Port 无 attach/replace/list/latest/owner override。`inspectRootPermissionCurrentV1` 返 status 信封；`Port.inspect` 成功直接返 view，失败 reject `PermissionCurrentError`。

**initial attach。** `startAgentRunWithPermissionCurrentV1` 与 prepared Run + turn-1 **同一** `commit expectedRevision=0`。candidate 先经注入 `snapshots.get({schemaVersion:1,ref})`；未发布/throw → `PERMISSION_CURRENT_UNPUBLISHED`，prepare/commit=0。ref 三键不匹配 → `PERMISSION_CURRENT_MISMATCH`。`parent!==null` → `PERMISSION_CURRENT_INVALID`。`compositionRef=receipt.ref`。成功 `relationRevision=1`。禁止先 `startAgentRunV1` 再第二 commit 补挂。002 两键行对 011 attach 入口是 `PERMISSION_CURRENT_NOT_FOUND`，不得冒充 attached。content publish 成功但本页 commit 前：无 Run、无 current、handoff=0。

**replace。** 内部 Application，非 public。允许 `run.state ∈ {prepared,running,waiting-input,paused}`。必须同时比较 `expectedRunRevision` 与 `expectedRelationRevision`；winner 写新 `currentRef` 与 `next relationRevision`，**Run Domain 记录不变**。loser 零写、`PERMISSION_CURRENT_CONFLICT`，禁止 silent rebase。同 `currentRef` → `no_change` 写 0。`compositionRef` 必须等于 stored `run.resolutionReceiptRef`。不删、不改 12 content row。

**幂等、丢响应、重启。** same key + same fingerprint replay；异 input `IDEMPOTENCY_CONFLICT`。commit 后 response-loss 只 inspect/replay 该 row。restart 只 `store.get` 同 kind/id/codec。receipt / Operation / 12 latest / journal / live registry 读取次数必须为 0。

**ITEM-12 只读。** before/after 两次 `inspect` 必须同一 `contextRef/currentRef/relationRevision` 才可继续；change/missing/loser 是 lifecycle stale，禁止当 content integrity。本条不实现 `revalidate`。

**稳定错误。** `AGENT_INPUT_INVALID`、`PERMISSION_CURRENT_UNPUBLISHED`、`PERMISSION_CURRENT_MISMATCH`、`PERMISSION_CURRENT_NOT_FOUND`、`PERMISSION_CURRENT_CONFLICT`、`PERMISSION_CURRENT_INVALID`、`IDEMPOTENCY_CONFLICT`；attach 另发 `AGENT_START_DENIED` / `AGENT_START_TIMEOUT`。禁止 `PERMISSION_CONTEXT_INVALID` 与 `PERMISSION_SNAPSHOT_INTEGRITY_INVALID`。

改变 root current owner、第二 mapping、无关 mutation 推进 relationRevision、replace 删除 historical content、latest 恢复、或把 current 写入 `AgentRunRecordV1`，均属 security-breaking。

## 2. Transition table

| Current | stop | pause | resume | retry | continue / continuePending |
|---|---|---|---|---|---|
| prepared | cancelled | invalid | invalid | invalid | start service only |
| running, no active external dispatch | cancellation requested→cancelled | pause requested→paused at next safe boundary | invalid | invalid | only if no active Turn and committed continuation fact |
| running, external outcome unknown | reconciliation-required | reconciliation-required | invalid | invalid | invalid |
| waiting-input | cancelled + ITEM-10 request cancelled | paused | invalid | invalid | after matching resolved input/observation only |
| paused | cancelled | idempotent paused receipt | running after revalidation | invalid | invalid |
| failed | terminal replay | invalid | invalid | new Turn/Attempt only if error retryable and all effects known | invalid |
| completed/cancelled | terminal replay | invalid | invalid | invalid | invalid |
| reconciliation-required | terminal replay | invalid | invalid | `RETRY_RECONCILIATION_REQUIRED` | invalid until ITEM-10 reconcile |

`pause requested` / `cancellation requested` are internal control facts, not public durable states. A command commits at a safe boundary or returns a receipt pointing to reconcile; it never reports paused/cancelled while an outcome is unknown.

## 3. Contract table

| Contract ID | Surface | Input | Output | Errors | Mock / Consumer / Version |
|---|---|---|---|---|---|
| CTR-ITEM-08-001 | `start` | validated start input、AbortSignal | handle with exact Run/Operation/Session/resolution refs | `AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT` | scripted composition；App/minimal-agent；API `1` |
| CTR-ITEM-08-002 | `continue/continuePending`（WO-003 Application 切片见 §1.3） | exact Run + 07-006 merge / 脚本 ITEM-10 facts；**不是** persisted turn receipt | same Run；`continue` 给 new Turn ref（无 lease）；`continue-pending` 给同一 leased Turn | `RUN_NOT_CONTINUABLE`、`TURN_ALREADY_ACTIVE`、`CONTINUE_INPUT_INVALID`、`RESOLUTION_DENIED`、`OBSERVATION_NOT_COMMITTED`；切片另发 `IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`、`AGENT_CONTINUE_TIMEOUT` | existing-run builder；App/harness；command `1` |
| CTR-ITEM-08-003 | typed command/control | exact `AgentCommandIntent`、Run、expectedRevision、key；retry adds failed Turn/error ref and allowed narrower overrides | immutable start/continue handle或control receipt + Run/Attempt snapshot | `AGENT_COMMAND_INVALID`、`INVALID_RUN_TRANSITION`、`RUN_REVISION_CONFLICT`、`CANCEL_UNCERTAIN`、`RETRY_NOT_SAFE`、`RETRY_RECONCILIATION_REQUIRED` | Domain 切片 owner=WO-001；Application persist/CAS owner=002/003/005；controllable driver；protocol `1` |
| CTR-ITEM-08-004 | `get/subscribe` | Run/Session ref、ITEM-04 cursor、privacy projection、bounded buffer、AbortSignal | ordered Agent projection stream/snapshot | `CURSOR_INVALID`、`EVENT_GAP`、`SUBSCRIPTION_OVERFLOW`、`RUN_NOT_FOUND` | ITEM-04 scripted event source；App/observability；payload `1` |
| CTR-ITEM-08-005 | Budget ledger | frozen budget、reservation、known/estimated/unknown usage、clock | reserve/commit/refund/exhaustion receipt | `BUDGET_INVALID`、`BUDGET_EXHAUSTED`、`BUDGET_ACCOUNTING_UNCERTAIN` | virtual clock/meter；loop/scheduler；rule `budget-v1` |
| CTR-ITEM-08-006 | Loop driver port | exact Turn context、canonical model events、Tool observations、control signal | `continue | wait-input | terminal | reconcile` decision + refs | `LOOP_PROTOCOL_VIOLATION`、`MAX_ITERATIONS_REACHED`、`MODEL_CALL_FAILED`、`TOOL_OBSERVATION_INVALID` | deterministic scripted loop；application service；port `1` |
| CTR-ITEM-08-007 | `steer` queue | running Run/active Turn exact refs、expectedRevision、bounded message/ref、key | durable ordinal receipt consumed at next safe model boundary in the same Turn | `RUN_NOT_RUNNING`、`TURN_NOT_ACTIVE`、`STEER_TOO_LARGE`、`STEER_QUEUE_FULL`、`RUN_REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT` | virtual-boundary queue；App/session-steer Tool；command `1` |
| CTR-ITEM-08-008 | same-Run verification | candidate result/evidence refs、frozen refinement mode/strategy、remaining budget | pass receipt、bounded repair continuation或 terminal verification failure；Run identity 不变 | `VERIFICATION_INPUT_INVALID`、`REFINEMENT_STRATEGY_UNAVAILABLE`、`REFINEMENT_BUDGET_EXHAUSTED`、`VERIFICATION_FAILED` | scripted verifier；Goal/Runtime；strategy contract `1` |
| CTR-ITEM-08-009 | root attach/replace/inspect；envelope sibling `currentBinding` | attach：002 信封 + `snapshots`+`candidateRef`；replace：contextRef+candidateRef+双 expected revision；inspect：`{schemaVersion,contextRef}` | `{handle,current}` / replace current / 四键 view `{contextRef,currentRef,relationRevision}` | `AGENT_INPUT_INVALID`、`PERMISSION_CURRENT_UNPUBLISHED`、`PERMISSION_CURRENT_MISMATCH`、`PERMISSION_CURRENT_NOT_FOUND`、`PERMISSION_CURRENT_CONFLICT`、`PERMISSION_CURRENT_INVALID`、`IDEMPOTENCY_CONFLICT`；attach 另发 002 start 码 | focused `FX-ITEM-08-022`；ITEM-12 只读 inspect；不要冻 08-004 / 12-009；schema `1` |
| CTR-ITEM-08-023 | root current contextRef kind leftover（011-CUR） | `{schemaVersion, contextRef}` | frozen `{schemaVersion:1, contextRef: ExactRef<"agent-run">}` | `AGENT_INPUT_INVALID` | focused `FX-ITEM-08-021`；kind 钉 `agent-run`；inspect/attach 见 CTR-009 |
| CTR-ITEM-08-024 | root current Domain view/transition（011） | 四键 view 或 `{binding,command,facts}` | frozen view / `applied|replay|no_change` | 同 009 减 start-only | focused `FX-ITEM-08-022`；schema `1` |
| CTR-ITEM-08-033 | owner-bound exact Run-root read；WO-012 ready | closed `{schemaVersion:1,runRef}`；owner 由 verified Runtime 捕获 | frozen `{schemaVersion:1,runRef,sessionRef,operationRef,state}` | `AGENT_INPUT_INVALID`、`RUN_NOT_FOUND`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE` | `FX-ITEM-08-031`；后续 ITEM-09 taskboard-owned Port adapter；无 latest/list/CAS；schema `1` |

## 4. Budget accounting rule `budget-v1`

- Before every Provider or Tool dispatch, reserve its declared worst-case token/cost/iteration/wall-time slice; no reservation means no dispatch.
- Known actual usage commits actual and refunds `reservation-actual` atomically.
- Estimated usage commits the estimate and marks source `estimated`; only a later authoritative receipt may adjust it, never below zero.
- Unknown usage commits the full reservation, refunds zero and emits `BUDGET_ACCOUNTING_UNCERTAIN`; retry is not automatic.
- One model turn reserves exactly one iteration. A turn containing N Tool calls does not add model iterations, but each Tool has its own time/cost reservation.
- Exhaustion is checked before the next external call. Current committed observations may still be terminalized locally.

## 5. Event and privacy contract

Agent events are projections of ITEM-04 envelopes and reuse its `sequence/cursor`. Payload types: `run-state`、`turn-state`、`text-delta`、`reasoning-metadata`、`tool-call`、`tool-observation`、`pending`、`budget`、`result-ref`、`source-event-unknown`. Raw Provider frames, full reasoning, secret, path and large Tool output are forbidden; large content uses `ResultResourceRef`.

Parallel Tool completion may arrive by actual time, but transcript commit order is original logical tool-call index. ITEM-08 cannot allocate an independent canonical sequence.

`steer` 不新建 Turn，不改变当前 Turn 已冻结的 model/cwd/output schema/permission/tool snapshot，也不可代替 Pending 回复。Run 空闲或 terminal 时必须使用 continue 或 ITEM-29 delivery。同 Run verification 只在 refinement=`on` 时调度，候选结果通过前不提交 terminal success；detached/full refinement 不属于本 Contract。

## 6. Versioning

Adding a terminal state, loosening transition/retry rules, changing unknown budget accounting, event ordering/privacy or allowing two active Turn leases is breaking. New optional safe event metadata is additive. Mock must run the production reducers; scripted ports prove orchestration only, never real Provider/Host security.
