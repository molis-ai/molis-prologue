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

### 1.4 CTR-ITEM-08-033 Owner-bound exact Run-root read（WO-ITEM-08-012 accepted）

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
- **版本 / Mock：** schema `1`。增加字段、返回 latest/current revision、接受 caller owner 或改变 absent/foreign/stale 等价类均需 Contract review。Mock 必须运行同一 closed decode / exact-ref relation。`WO-ITEM-08-012` 与 `FX-ITEM-08-031` 已 `done/accepted`；不得把它扩大成 lifecycle source。

### 1.5 CTR-ITEM-08-034 Production lifecycle transition source

生产 lifecycle 闭集只是 `SessionStart | SessionEnd | Stop | StopFailure`。authoritative business truth 是获胜 Run CAS 的 committed postimage 和该 **同一 CAS** 内保留的 immutable transition fact。ITEM-04-owned Operation binding 必须在 Run CAS 前经注入 Port 完成或精确 replay；adapter 已验证的 exact Operation fact citation 与 opaque relation receipt 作为 business binding 随同一 Run CAS 保留。它们证明 foreign prerequisite，不是第二份 Run truth。Run CAS 后只剩 canonical event append；ITEM-08 不保存 publication cursor/sequence/digest，也不再执行一次 relation write。

```ts
type AgentLifecycleSessionStartProjectionV1 = Readonly<{
  type: "SessionStart";
  cause: "run_created";
  status: "prepared";
}>;
type AgentLifecycleSessionCompletedProjectionV1 = Readonly<{
  type: "SessionEnd";
  cause: "run_completed";
  status: "completed";
}>;
type AgentLifecycleSessionFailedProjectionV1 = Readonly<{
  type: "SessionEnd";
  cause: "run_failed";
  status: "failed";
}>;
type AgentLifecycleStopRequestedProjectionV1 = Readonly<{
  type: "Stop";
  cause: "stop_command";
  status: "cancellation_requested";
}>;
type AgentLifecycleStopCancelledProjectionV1 = Readonly<{
  type: "Stop";
  cause: "stop_command";
  status: "cancelled";
}>;
type AgentLifecycleStopFailureProjectionV1 = Readonly<{
  type: "StopFailure";
  cause: "external_outcome_unknown";
  status: "reconciliation_required";
}>;

type AgentLifecycleProjectionV1 =
  | AgentLifecycleSessionStartProjectionV1
  | AgentLifecycleSessionCompletedProjectionV1
  | AgentLifecycleSessionFailedProjectionV1
  | AgentLifecycleStopRequestedProjectionV1
  | AgentLifecycleStopCancelledProjectionV1
  | AgentLifecycleStopFailureProjectionV1;

type AgentLifecycleStopReceiptV1 =
  | Readonly<{
      previousState: "prepared" | "running" | "waiting-input" | "paused";
      state: "cancelled";
      runRevision: number;
    }>
  | Readonly<{
      previousState: "running";
      state: "running";
      runRevision: number;
    }>;

type AgentLifecycleCommittedBusinessV1 =
  | Readonly<{
      writer: "start";
      lifecycleType: "SessionStart";
      projection: AgentLifecycleSessionStartProjectionV1;
      handle: AgentStartHandleV1;
      current: RootPermissionCurrentViewV1;
    }>
  | Readonly<{
      writer: "finalize";
      lifecycleType: "SessionEnd";
      projection: AgentLifecycleSessionCompletedProjectionV1;
      receipt: Readonly<{
        runRef: ExactRef<"agent-run">;
        previousState: "running";
        state: "completed";
        runRevision: number;
      }>;
    }>
  | Readonly<{
      writer: "finalize";
      lifecycleType: "SessionEnd";
      projection: AgentLifecycleSessionFailedProjectionV1;
      receipt: Readonly<{
        runRef: ExactRef<"agent-run">;
        previousState: "running";
        state: "failed";
        runRevision: number;
      }>;
    }>
  | Readonly<{
      writer: "control";
      lifecycleType: "Stop";
      projection: AgentLifecycleStopCancelledProjectionV1;
      runRef: ExactRef<"agent-run">;
      receipt: Extract<AgentLifecycleStopReceiptV1, { state: "cancelled" }>;
    }>
  | Readonly<{
      writer: "control";
      lifecycleType: "Stop";
      projection: AgentLifecycleStopRequestedProjectionV1;
      runRef: ExactRef<"agent-run">;
      receipt: Extract<AgentLifecycleStopReceiptV1, { state: "running" }>;
    }>
  | Readonly<{
      writer: "control";
      lifecycleType: "StopFailure";
      projection: AgentLifecycleStopFailureProjectionV1;
      runRef: ExactRef<"agent-run">;
      receipt: Readonly<{
        previousState: "running";
        state: "reconciliation-required";
        runRevision: number;
      }>;
    }>;

interface AgentLifecycleOperationFactCitationV1 {
  readonly ref: ExactRef<"operation">;
  readonly commandId: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
}

interface AgentLifecycleDurableRelationReceiptV1 {
  readonly schemaVersion: 1;
  readonly relationToken: string; // adapter 已验证的 opaque safe token，1..512 UTF-8 bytes
  readonly requestFingerprint: `sha256:${string}`;
}

interface AgentLifecycleOperationBindingV1 {
  readonly schemaVersion: 1;
  readonly bindingFingerprint: `sha256:${string}`;
  readonly operationFact: AgentLifecycleOperationFactCitationV1;
  readonly relationReceipt: AgentLifecycleDurableRelationReceiptV1;
}

interface AgentLifecycleTransitionFactBaseV1 {
  readonly schemaVersion: 1;
  readonly transitionId: `sha256:${string}`;
  readonly transitionFingerprint: `sha256:${string}`;
  readonly committedRunRef: ExactRef<"agent-run">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">; // Run 已绑定的 base ref
  readonly operationBinding: AgentLifecycleOperationBindingV1;
  readonly occurredAtMs: number;
}

type AgentLifecycleSourceCommandV1 =
  | Readonly<{
      kind: "start";
      commandFingerprint: `sha256:${string}`;
      input: Readonly<{
        resolutionReceipt: AgentResolutionReceiptV1;
        candidateRef: ExactRef<"permission-snapshot">;
        idempotencyKey: string;
      }>;
      proofs: Readonly<{ resolutionReceiptFingerprint: `sha256:${string}` }>;
    }>
  | Readonly<{
      kind: "finalize";
      commandFingerprint: `sha256:${string}`;
      input: Readonly<{
        runRef: ExactRef<"agent-run">;
        outcome: "completed" | "failed";
        idempotencyKey: string;
      }>;
      proofs: Readonly<{
        terminalFactsFingerprint: `sha256:${string}`;
        effectFactsFingerprint: `sha256:${string}`;
        verificationFactsFingerprint: `sha256:${string}`;
        effectLineageFingerprint: `sha256:${string}`;
      }>;
    }>
  | Readonly<{
      kind: "stop";
      commandFingerprint: `sha256:${string}`;
      input: Readonly<{
        runRef: ExactRef<"agent-run">;
        idempotencyKey: string;
        reasonCode: string | null;
      }>;
      proofs: Readonly<{
        effectFactsFingerprint: `sha256:${string}`;
        effectLineageFingerprint: `sha256:${string}`;
      }>;
    }>
  | Readonly<{
      kind: "commit-control";
      commandFingerprint: `sha256:${string}`;
      input: Readonly<{
        runRef: ExactRef<"agent-run">;
        idempotencyKey: string;
      }>;
      proofs: Readonly<{
        effectFactsFingerprint: `sha256:${string}`;
        effectLineageFingerprint: `sha256:${string}`;
        retainedStopTransitionId: `sha256:${string}`;
        retainedStopSourceCommandFingerprint: `sha256:${string}`;
      }>;
    }>;

type AgentLifecycleTransitionFactV1 = Readonly<
  AgentLifecycleTransitionFactBaseV1 &
    (
      | Readonly<{
          type: "SessionStart";
          beforeRunRef: null;
          sourceCommand: Extract<AgentLifecycleSourceCommandV1, { kind: "start" }>;
          projection: AgentLifecycleSessionStartProjectionV1;
          replaySummary: Extract<AgentLifecycleCommittedBusinessV1, { writer: "start" }>;
        }>
      | Readonly<{
          type: "SessionEnd";
          beforeRunRef: ExactRef<"agent-run">;
          sourceCommand: Extract<AgentLifecycleSourceCommandV1, { kind: "finalize" }>;
          projection: AgentLifecycleSessionCompletedProjectionV1;
          replaySummary: Extract<
            AgentLifecycleCommittedBusinessV1,
            { writer: "finalize"; projection: AgentLifecycleSessionCompletedProjectionV1 }
          >;
        }>
      | Readonly<{
          type: "SessionEnd";
          beforeRunRef: ExactRef<"agent-run">;
          sourceCommand: Extract<AgentLifecycleSourceCommandV1, { kind: "finalize" }>;
          projection: AgentLifecycleSessionFailedProjectionV1;
          replaySummary: Extract<
            AgentLifecycleCommittedBusinessV1,
            { writer: "finalize"; projection: AgentLifecycleSessionFailedProjectionV1 }
          >;
        }>
      | Readonly<{
          type: "Stop";
          beforeRunRef: ExactRef<"agent-run">;
          sourceCommand: Extract<AgentLifecycleSourceCommandV1, { kind: "stop" }>;
          projection: AgentLifecycleStopCancelledProjectionV1;
          replaySummary: Extract<
            AgentLifecycleCommittedBusinessV1,
            { writer: "control"; projection: AgentLifecycleStopCancelledProjectionV1 }
          >;
        }>
      | Readonly<{
          type: "Stop";
          beforeRunRef: ExactRef<"agent-run">;
          sourceCommand: Extract<AgentLifecycleSourceCommandV1, { kind: "stop" }>;
          projection: AgentLifecycleStopRequestedProjectionV1;
          replaySummary: Extract<
            AgentLifecycleCommittedBusinessV1,
            { writer: "control"; projection: AgentLifecycleStopRequestedProjectionV1 }
          >;
        }>
      | Readonly<{
          type: "StopFailure";
          beforeRunRef: ExactRef<"agent-run">;
          sourceCommand: Extract<AgentLifecycleSourceCommandV1, { kind: "stop" | "commit-control" }>;
          projection: AgentLifecycleStopFailureProjectionV1;
          replaySummary: Extract<
            AgentLifecycleCommittedBusinessV1,
            { writer: "control"; lifecycleType: "StopFailure" }
          >;
        }>
    )
>;

type AgentRunStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly run: AgentRunRecordV1;
  readonly currentBinding?: RootPermissionCurrentBindingV1;
  readonly lifecycleFacts?: readonly AgentLifecycleTransitionFactV1[]; // legacy 可 absent
}>;
```

#### 1.5.1 Envelope、容量与顺序

- `lifecycleFacts` 是 `AgentRunStoreEnvelopeV1` sibling，不进入 `AgentRunRecordV1` 闭集。容量固定 `0..3`；第 4 条必须在 Operation binding、Clock、reducer、commit、event 前以 `AGENT_LIFECYCLE_FACT_OVERFLOW` 拒绝。容量不随 Turn 数增长。
- count 门之外还必须对 **完整 candidate `agent-run-v1` envelope** 调用 accepted codec，要求 canonical bytes `1..1_048_576`。该 preflight 包含 `run + currentBinding? + 全部 lifecycleFacts` 及本次 exact `operationBinding/replaySummary`，不能只量新增 fact，也不能按平均大小估算。encode invalid/corrupt=`STORAGE_CORRUPT`；合法但超过上限=`AGENT_LIFECYCLE_ENVELOPE_TOO_LARGE`；两者均 CAS/event=0。fixture 必须用三条最大合法 trace、512-byte relation token、最大合法 safe string/ref 与其边界外一字节独立证明。
- 数组只 append，不 retire、不改 `published`、不原位替换。相同 `sourceCommand.input.idempotencyKey` 只能对应同一 `transitionId/transitionFingerprint`；全等重试返原 fact，任一 caller input/proofs/lineage/binding 变化为 `IDEMPOTENCY_CONFLICT`。
- 每条 fact 必须是 exact closed data object，且 `type === projection.type === replaySummary.lifecycleType`、`projection` 与 `replaySummary.projection` 逐字段全等；`sessionRef/operationRef` 必须逐字段等于 committed Run 内的绑定，`operationBinding.operationFact.ref` 必须与 base `operationRef` 同 kind/id，`relationReceipt.requestFingerprint === bindingFingerprint`；before/committed Run ref 必须是同 id 的相邻 domain revision。`replaySummary` 是唯一随 fact 保留的最小 writer 回放摘要：start 的 handle/current、finalize 的 strict terminal receipt、Stop 的 strict cancelled/requested receipt、StopFailure 的 strict reconciliation receipt；其中所有 Run/session/operation ref、state、revision必须逐字段与 fact/projection/committed Run 一致，不能携带正文、Effect/verification原始receipt或未登记 metadata。
- `SessionStart` 必须是第一条，`beforeRunRef=null`、`committedRunRef.revision=1`。其余每条 `beforeRunRef.revision + 1 === committedRunRef.revision`，且 fact 数组按 `committedRunRef.revision` 严格递增；中间的非 lifecycle Run revision 可以存在，但单条 fact 的 before/after 不能跨 revision。每种 `type` 最多一次。
- 合法 trace 闭集是：`SessionStart`；`SessionStart → SessionEnd`；`SessionStart → Stop(cancelled|cancellation_requested)`；`SessionStart → StopFailure`；以及最大三条的 `SessionStart → Stop(cancellation_requested) → StopFailure`。`Stop(cancelled)` 后不得有 StopFailure，`SessionEnd` 不跟在 Stop/StopFailure 后，其他排列均为 gap。
- `decodeAgentRunStoreEnvelopeV1` / encoder / copy、permission attach/replace、continue/activate/control/scripted、budget ledger、steer enqueue/consume、event projection、verification ledger/boundary 等所有共享 envelope consumer/writer 必须 exact round-trip `currentBinding` 与 `lifecycleFacts`；遇到 malformed/overflow sibling 必须在 mutation/CAS 前 fail-closed，不能静默丢弃或重建。历史 absent 行 decode→encode/copy 必须保持 accepted canonical bytes（不能物化 `lifecycleFacts:[]`）；它仍可被 legacy internal writer逐字搬运，但 lifecycle source 返 `AGENT_LIFECYCLE_SOURCE_GAP`，不用第二 CAS 补写伪历史。

#### 1.5.2 Identity 和 fingerprint

全部 hash 值必须是 `sha256:<64 lowercase hex>`，共享唯一算法；测试不得把 `JSON.stringify`、candidate helper 或 insertion order 当 oracle：

```ts
const AGENT_LIFECYCLE_HASH_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

hashLifecycleV1(tag, payload) = sha256(
  UTF8("prologue-agent-lifecycle-hash-v1\0") ||
  encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      frame: "prologue-agent-lifecycle-hash-frame-v1",
      tag,
      payload,
    },
    limits: AGENT_LIFECYCLE_HASH_LIMITS_V1,
  }).bytes
)
```

wrapper own keys 必须 exact `schemaVersion,value,limits`；`value` own keys exact `frame,tag,payload`；limits 六键和值必须逐字如上。encoder 非 `status="valid"` 一律 `AGENT_INPUT_INVALID` 且下游调用=0。tag 与 payload 闭集固定为以下四个，不接受第五个 tag：

1. `tag="source-command"` 先生成 `sourceCommand.commandFingerprint`。四种 payload exact preimage 为：
   - start：`{ownerNamespaceDigest,kind:"start",input:{resolutionReceipt,candidateRef,idempotencyKey},proofs:{resolutionReceiptFingerprint}}`；`resolutionReceipt` 是 caller提交并经 accepted closed decoder复制的完整 `AgentResolutionReceiptV1`，proof逐字段等于其 `receiptFingerprint`。
   - finalize：`{ownerNamespaceDigest,kind:"finalize",input:{runRef,outcome,idempotencyKey},proofs:{terminalFactsFingerprint,effectFactsFingerprint,verificationFactsFingerprint,effectLineageFingerprint}}`。
   - stop：`{ownerNamespaceDigest,kind:"stop",input:{runRef,idempotencyKey,reasonCode},proofs:{effectFactsFingerprint,effectLineageFingerprint}}`；preimage 的 `reasonCode` 必有该键，caller absent时编码为 `null`，合法字符串原样编码，不 trim/coerce。
   - commit-control：`{ownerNamespaceDigest,kind:"commit-control",input:{runRef,idempotencyKey},proofs:{effectFactsFingerprint,effectLineageFingerprint,retainedStopTransitionId,retainedStopSourceCommandFingerprint}}`。两 retained 字段必须来自同 Run 已保留的 `Stop(cancellation_requested)` fact；其 `sourceCommand.kind="stop"`，且当前 `effectLineageFingerprint` 必须逐字段等于该 Stop 的 retained `sourceCommand.proofs.effectLineageFingerprint`。缺失、不同 lineage或非 requested Stop稳定 `RECONCILIATION_REQUIRED`，Operation binding/Clock/CAS/event=0。
2. `tag="transition-id"`；payload exact `{ownerNamespaceDigest,type,beforeRunRef,committedRunRef,sourceCommand:{kind,idempotencyKey:sourceCommand.input.idempotencyKey}}`，结果为 `transitionId`。
3. `tag="operation-binding"`；payload exact `{ownerNamespaceDigest,transitionId,type,beforeRunRef,committedRunRef,sessionRef,operationRef,sourceCommand,projection,expectation}`，结果为 pre-CAS request `bindingFingerprint`。`expectation` 必须是下表该 edge 的完整 strict object，不能只 hash mode/state或由 adapter补默认值。
4. `tag="transition"`；payload exact `{ownerNamespaceDigest,type,transitionId,beforeRunRef,committedRunRef,sessionRef,operationRef,operationBinding,occurredAtMs,sourceCommand,projection,replaySummary}`，结果为 `transitionFingerprint`。

owner digest 由 factory 捕获的 verified Runtime identity 派生，不存入 fact。`sourceCommand.commandFingerprint → transitionId → bindingFingerprint` 在 Clock 前依次可重算；`occurredAtMs` 只来自 Operation binding 成功后采样并通过 `validateClockReading` 的 ITEM-08 Clock reading。drain/restart 不采样新 Clock，也不观察或约束 ITEM-04 internal commit Clock/storage/revision。retained `sourceCommand.input/proofs` 是重算 preimage所需的安全闭集：start 的 receipt/session/candidate/mode必须与 replay handle/current全等；finalize/stop/commit-control 的 `input.runRef`必须等于 `beforeRunRef`，finalize outcome必须与 projection全等；commit-control retained Stop两字段与同 envelope requested fact全等且 effect lineage相同。retained fact decoder必须从这些字段重算所有适用 hash；不能把 opaque digest当作无需验证的真值。

#### 1.5.3 四类 production writer 与 exact edge

| Type | 唯一 writer / Run edge | Projection | Pre-CAS Operation expectation |
|---|---|---|---|
| `SessionStart` | `startProductionAgentRunV1`；`null → prepared@1`，同 CAS 必须含 `currentBinding + lifecycleFacts[0]`；既有 `startAgentRunV1` / `startAgentRunWithPermissionCurrentV1` 保持 legacy internal，不得宣称 source | `run_created / prepared` | exact `{mode:"cite_exact",factRef:<operations.prepare exact ref>,expectedState:"prepared",origin:"start-prepare"}`；factRef逐字段等于 Run `operationRef` |
| `SessionEnd` completed | `finalizeProductionAgentRunV1`；只允许 latest Turn terminal、无 active Turn、all Effects known terminal，并由注入的 production facts 证明 Operation terminal + verification `passed|skipped`；`running → completed`；08-004 activate 与 008 scripted明确排除 | `run_completed / completed` | exact `{mode:"cite_exact",factRef:<terminalFacts.operationTerminalRef>,expectedState:"completed",origin:"finalize-terminal-completed"}` |
| `SessionEnd` failed | 同 writer与 proofs；只允许同 CAS settle 到 `failed` | `run_failed / failed` | exact `{mode:"cite_exact",factRef:<terminalFacts.operationTerminalRef>,expectedState:"failed",origin:"finalize-terminal-failed"}` |
| `Stop` cancelled | `controlProductionAgentRunV1`；仅 `kind=stop`、effect facts=`not-dispatched` 且 reducer `write=true`；prepared/waiting/paused或可证未dispatch running → `cancelled` | `stop_command / cancelled` | exact `{mode:"ensure_state",expectedState:"cancelled",origin:"stop-not-dispatched"}` |
| `Stop` requested | 同 writer；effect facts=`known-in-flight`，Run 保留 `running + cancellation-requested` | `stop_command / cancellation_requested` | exact `{mode:"cite_exact",factRef:<effectFacts.operationRunningRef>,expectedState:"running",origin:"stop-known-in-flight"}`；不得用 base ref、current/latest或调用时猜测代替 exact running citation |
| `StopFailure` direct | 同 writer 的 `stop` + effect facts=`unknown`，直接到 `reconciliation-required` | `external_outcome_unknown / reconciliation_required` | exact `{mode:"ensure_state",expectedState:"reconciliation_required",origin:"direct-stop-unknown"}` |
| `StopFailure` commit | 已有 retained Stop(requested) 后，`commit-control` + 同一 effect lineage 的 `unknown` 到 `reconciliation-required` | `external_outcome_unknown / reconciliation_required` | exact `{mode:"ensure_state",expectedState:"reconciliation_required",origin:"commit-control-unknown"}`；source-command另绑定 retained Stop transition/command fingerprint |

Operation expectation 是 ITEM-08 唯一合法表达：只冻结所需业务状态、exact cite ref 与 direct/commit origin，不冻结 ITEM-04 command kind、payload、aggregate physical revision、Clock、codec或实现。ITEM-04 adapter 必须按 request `transitionId + bindingFingerprint` 从自身 authoritative command fact replay exact citation；不得按调用时 latest/current猜一个 fact。现有 Operation aggregate 的 closed codec、`operation.ref.revision===commandFacts.length` 和“每 commit 至少新增一条 command fact”保持不变；禁止加 sibling relation、no-op command、第二 relation aggregate或 marker。若 `ensure_state` 无法用 accepted Operation Application/command fact闭合，Port返回 `RECONCILIATION_REQUIRED` 且 Run Clock/CAS/event=0；这就是 foreign blocker，不由 ITEM-08发明字段绕过。

production caller 与 trusted fact projections 均为 exact closed shape：

```ts
type StartProductionAgentRunInputV1 = Readonly<{
  schemaVersion: 1;
  resolutionReceipt: AgentResolutionReceiptV1;
  candidateRef: ExactRef<"permission-snapshot">;
  idempotencyKey: string;
  signal?: AbortSignal;
}>;

type FinalizeProductionAgentRunInputV1 = Readonly<{
  schemaVersion: 1;
  runRef: ExactRef<"agent-run">; // revision 即 expected Run domain revision
  outcome: "completed" | "failed";
  idempotencyKey: string;
  signal?: AbortSignal;
}>;

type ControlProductionAgentRunInputV1 = Readonly<{
  schemaVersion: 1;
  command:
    | Readonly<{
        kind: "stop";
        runRef: ExactRef<"agent-run">;
        idempotencyKey: string;
        reasonCode?: string;
      }>
    | Readonly<{
        kind: "commit-control";
        runRef: ExactRef<"agent-run">;
        idempotencyKey: string;
      }>;
  signal?: AbortSignal;
}>;

interface AgentLifecycleTerminalFactsV1 {
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
  readonly turnRef: ExactRef<"agent-turn">;
  readonly outcome: "completed" | "failed";
  readonly operationTerminalRef: ExactRef<"operation">;
  readonly factsFingerprint: `sha256:${string}`;
}

type AgentLifecycleEffectFactsV1 =
  | Readonly<{
      schemaVersion: 1;
      runRef: ExactRef<"agent-run">;
      externalOutcome: "not-dispatched" | "unknown";
      allKnownTerminal: boolean;
      operationRunningRef?: never;
      factsFingerprint: `sha256:${string}`;
      effectLineageFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      runRef: ExactRef<"agent-run">;
      externalOutcome: "known-in-flight";
      allKnownTerminal: false;
      operationRunningRef: ExactRef<"operation">;
      factsFingerprint: `sha256:${string}`;
      effectLineageFingerprint: `sha256:${string}`;
    }>;

interface AgentLifecycleVerificationFactsV1 {
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
  readonly state: "passed" | "skipped";
  readonly factsFingerprint: `sha256:${string}`;
}

interface AgentLifecycleProductionFactsPortV1 {
  readTerminal(input: Readonly<{ schemaVersion: 1; runRef: ExactRef<"agent-run"> }>): Promise<
    | Readonly<{ status: "ok"; value: AgentLifecycleTerminalFactsV1 }>
    | Readonly<{ status: "error"; code: "AGENT_LIFECYCLE_FINALIZE_NOT_READY" | "RECONCILIATION_REQUIRED" }>
  >;
  readEffects(input: Readonly<{ schemaVersion: 1; runRef: ExactRef<"agent-run"> }>): Promise<
    | Readonly<{ status: "ok"; value: AgentLifecycleEffectFactsV1 }>
    | Readonly<{ status: "error"; code: "AGENT_LIFECYCLE_FINALIZE_NOT_READY" | "RECONCILIATION_REQUIRED" }>
  >;
  readVerification(input: Readonly<{ schemaVersion: 1; runRef: ExactRef<"agent-run"> }>): Promise<
    | Readonly<{ status: "ok"; value: AgentLifecycleVerificationFactsV1 }>
    | Readonly<{ status: "error"; code: "AGENT_LIFECYCLE_FINALIZE_NOT_READY" | "RECONCILIATION_REQUIRED" }>
  >;
}
```

`resolutionReceipt` 与 `candidateRef` 继续服从 accepted start/permission exact relation；Start 的 base Operation ref 只能来自 `operations.prepare` verified receipt。Finalize 必须要求 terminal `runRef` 等于输入、latest Turn ref/state与 `outcome` 全等、无 active Turn、Effects `allKnownTerminal=true`、`operationTerminalRef.id===run.operationRef.id` 且 verification=`passed|skipped`。Control 的 `externalOutcome` 只能来自 `readEffects`，caller不能传；`known-in-flight` 必须提供同 operation id、由 producer证明 state=`running` 的 exact `operationRunningRef`，否则 `RECONCILIATION_REQUIRED`且 binding=0。`effectLineageFingerprint` 是 production facts owner对同一 Run exact effect/ref lineage的稳定 canonical digest，不由 caller构造；同一 lineage跨 stop→commit-control必须 byte-equal，改变 effect集合/ref/identity必须改变 digest。`commit-control` 还必须存在同 lineage retained Stop(requested)，并按 source-command preimage逐字段验证 lineage。所有 consumed `factsFingerprint`、`effectLineageFingerprint` 与 caller business字段进入 source command fingerprint；原始 terminal/Effect/verification receipt、正文、cause 或 Port object identity不进入 Run fact。

```ts
type AgentLifecycleOperationExpectationV1 =
  | Readonly<{
      mode: "cite_exact";
      factRef: ExactRef<"operation">;
      expectedState: "prepared";
      origin: "start-prepare";
    }>
  | Readonly<{
      mode: "cite_exact";
      factRef: ExactRef<"operation">;
      expectedState: "running";
      origin: "stop-known-in-flight";
    }>
  | Readonly<{
      mode: "cite_exact";
      factRef: ExactRef<"operation">;
      expectedState: "completed";
      origin: "finalize-terminal-completed";
    }>
  | Readonly<{
      mode: "cite_exact";
      factRef: ExactRef<"operation">;
      expectedState: "failed";
      origin: "finalize-terminal-failed";
    }>
  | Readonly<{
      mode: "ensure_state";
      expectedState: "cancelled";
      origin: "stop-not-dispatched";
    }>
  | Readonly<{
      mode: "ensure_state";
      expectedState: "reconciliation_required";
      origin: "direct-stop-unknown";
    }>
  | Readonly<{
      mode: "ensure_state";
      expectedState: "reconciliation_required";
      origin: "commit-control-unknown";
    }>;

interface AgentLifecycleOperationBindingRequestV1 {
  readonly schemaVersion: 1;
  readonly transitionId: `sha256:${string}`;
  readonly bindingFingerprint: `sha256:${string}`;
  readonly type: AgentLifecycleProjectionV1["type"];
  readonly beforeRunRef: ExactRef<"agent-run"> | null;
  readonly committedRunRef: ExactRef<"agent-run">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly sourceCommand: AgentLifecycleSourceCommandV1;
  readonly projection: AgentLifecycleProjectionV1;
  readonly expectation: AgentLifecycleOperationExpectationV1;
}

type AgentLifecycleOperationBindingResultV1 =
  | Readonly<{ status: "ok"; binding: AgentLifecycleOperationBindingV1 }>
  | Readonly<{
      status: "error";
      code: "IDEMPOTENCY_CONFLICT" | "AGENT_LIFECYCLE_RELATION_UNAVAILABLE" | "RECONCILIATION_REQUIRED";
    }>;

interface AgentLifecycleOperationBindingPortV1 {
  bind(input: AgentLifecycleOperationBindingRequestV1): Promise<AgentLifecycleOperationBindingResultV1>;
}

bindProductionAgentLifecycleWritersV1(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  store: RecoveryInspectableAtomicStore;
  clock: ClockPort;
  sessions: Readonly<{ get(ref: ExactRef<"session">): Promise<SessionSnapshot> }>;
  operations: Readonly<{ prepare(input: PrepareOperationInput): Promise<OperationMutationReceipt> }>;
  permissionSnapshots: Readonly<{
    get(input: Readonly<{
      schemaVersion: 1;
      ref: ExactRef<"permission-snapshot">;
    }>): Promise<unknown>; // raw boundary result；下述 accepted decoder 负责 closed validation
  }>;
  productionFacts: AgentLifecycleProductionFactsPortV1;
  operationBindings: AgentLifecycleOperationBindingPortV1;
  events: AgentLifecycleEventPortV1;
}>): Readonly<{
  start(input: StartProductionAgentRunInputV1): Promise<AgentLifecycleStartWriterResultV1>;
  finalize(input: FinalizeProductionAgentRunInputV1): Promise<AgentLifecycleFinalizeWriterResultV1>;
  control(input: ControlProductionAgentRunInputV1): Promise<AgentLifecycleControlWriterResultV1>;
}>;
```

factory 复制/freeze verified Runtime identity，derive/capture owner与 namespace digest，并捕获上述 own methods及 `RecoveryInspectableAtomicStore[ATOMIC_COMMIT_RECOVERY_INSPECTION]` 的 exact hidden data descriptor；call input不含 `owner/store/clock/facts/Port`。missing/accessor/extra dependency、ordinary AtomicStore 或 malformed hidden descriptor在 factory 以 `RUNTIME_OPTIONS_INVALID` 拒绝，任何业务调用=0。source command fingerprint严格使用 §1.5.2 四种 preimage，绑定全部 caller business字段、所有 consumed fingerprints、effect lineage及适用的 retained Stop lineage；`signal` 与 dependency object identity不进 fingerprint。AbortSignal只在首次 durable call前和 CAS前检查：CAS前 aborted=`AGENT_LIFECYCLE_CANCELLED`；CAS开始后 signal不能把 committed/unknown降格成 error。

dependency fault mapping 也是闭集：Session/Operation/permission preflight 保留 accepted `AgentStartError | PermissionCurrentError`；`productionFacts` 的 declared error按原码返回，malformed/extra/throw/unknown统一 pre-CAS `RECONCILIATION_REQUIRED`；binding Port declared code按原码返回，malformed/extra/throw/unknown统一 pre-CAS `RECONCILIATION_REQUIRED`。`clock.now()` 返回 malformed/extra/非 safe reading、accepted `CLOCK_UNSAFE`、Host unavailable/unsafe或任意 throw统一 `CLOCK_UNSAFE`，不得读 system clock重试。Store get/decode 的 malformed/unsafe/accepted corrupt=`STORAGE_CORRUPT`，unavailable/throw/unknown=`STORAGE_UNAVAILABLE`；commit call一旦开始，任何 corrupt/unavailable/unsafe/throw/malformed receipt都先进入下述 hidden inspection，不能直接套此 pre-CAS 映射。所有 error都必须由本节 frozen error factory重建 safe context，不透出 foreign message、owner、digest、path或 raw receipt。

writer 的 exact result closure 直接复用 fact 内同一份 strict `AgentLifecycleCommittedBusinessV1`；不得再用过宽的 `AgentControlReceiptV1` 表达 pause/resume/retry 或不匹配的 cause/status/state：

```ts
type AgentLifecycleWriterErrorCodeV1 =
  | "AGENT_INPUT_INVALID"
  | "INVALID_RUN_TRANSITION"
  | "AGENT_LIFECYCLE_FACT_OVERFLOW"
  | "AGENT_LIFECYCLE_ENVELOPE_TOO_LARGE"
  | "AGENT_LIFECYCLE_CANCELLED"
  | "AGENT_LIFECYCLE_FINALIZE_NOT_READY"
  | "AGENT_LIFECYCLE_RELATION_UNAVAILABLE"
  | "AGENT_LIFECYCLE_SOURCE_GAP"
  | "AGENT_LIFECYCLE_SOURCE_POISONED"
  | "IDEMPOTENCY_CONFLICT"
  | "RUN_REVISION_CONFLICT"
  | "CLOCK_UNSAFE"
  | "STORAGE_CORRUPT"
  | "STORAGE_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";

interface AgentLifecycleWriterErrorV1 {
  readonly name: "AgentLifecycleWriterError";
  readonly code: AgentLifecycleWriterErrorCodeV1;
  readonly category: "validation" | "conflict" | "reconciliation";
  readonly retryable: false;
  readonly recovery: "none" | "reconcile";
  readonly safeContext: Readonly<{
    field: "/input" | "/input/runRef" | "/input/idempotencyKey";
    reasonCode:
      | "invalid_shape"
      | "invalid_run_transition"
      | "fact_overflow"
      | "envelope_too_large"
      | "cancelled"
      | "finalize_not_ready"
      | "relation_unavailable"
      | "source_gap"
      | "source_poisoned"
      | "idempotency_conflict"
      | "revision_conflict"
      | "clock_unsafe"
      | "storage_corrupt"
      | "storage_unavailable"
      | "reconciliation_required";
    currentRevision?: number;
  }>;
}

type AgentLifecyclePostCommitRecoveryCodeV1 =
  | "AGENT_LIFECYCLE_SOURCE_UNAVAILABLE"
  | "AGENT_LIFECYCLE_SOURCE_GAP"
  | "AGENT_LIFECYCLE_SOURCE_POISONED"
  | "IDEMPOTENCY_CONFLICT"
  | "EVENT_INVALID"
  | "EVENT_GAP"
  | "EVENT_SEQUENCE_CONFLICT"
  | "RECONCILIATION_REQUIRED";

type AgentLifecycleWriterResultV1<
  TCommitted extends AgentLifecycleCommittedBusinessV1,
  TExistingError,
> =
  | Readonly<{
      status: "success";
      transitionId: `sha256:${string}`;
      runRef: ExactRef<"agent-run">;
      committed: TCommitted;
      relationReceipt: AgentLifecycleDurableRelationReceiptV1;
      eventReceipt: AgentLifecycleEventReceiptV1;
    }>
  | Readonly<{
      status: "recovery_required";
      transitionId: `sha256:${string}`;
      runRef: ExactRef<"agent-run">;
      committed: TCommitted;
      code: AgentLifecyclePostCommitRecoveryCodeV1;
    }>
  | Readonly<{
      status: "outcome_unknown";
      transitionId: `sha256:${string}`;
      proposedRunRef: ExactRef<"agent-run">;
      code: "AGENT_LIFECYCLE_COMMIT_OUTCOME_UNKNOWN" | "RECONCILIATION_REQUIRED";
      recovery: "inspect_same_command";
    }>
  | Readonly<{
      status: "error";
      error: TExistingError | AgentLifecycleWriterErrorV1;
    }>;

type AgentLifecycleStartWriterResultV1 = AgentLifecycleWriterResultV1<
  Extract<AgentLifecycleCommittedBusinessV1, { writer: "start" }>,
  AgentStartError | PermissionCurrentError
>;
type AgentLifecycleControlWriterResultV1 = AgentLifecycleWriterResultV1<
  Extract<AgentLifecycleCommittedBusinessV1, { writer: "control" }>,
  AgentControlError
>;
type AgentLifecycleFinalizeWriterResultV1 = AgentLifecycleWriterResultV1<
  Extract<AgentLifecycleCommittedBusinessV1, { writer: "finalize" }>,
  never
>;

startProductionAgentRunV1(input: StartProductionAgentRunInputV1): Promise<AgentLifecycleStartWriterResultV1>;
controlProductionAgentRunV1(input: ControlProductionAgentRunInputV1): Promise<AgentLifecycleControlWriterResultV1>;
finalizeProductionAgentRunV1(input: FinalizeProductionAgentRunInputV1): Promise<AgentLifecycleFinalizeWriterResultV1>;
```

控制顺序固定且不得交换：`closed input/signal → owner-bound Run read + same-command replay → edge/proof/count validation → operationBindings.bind → Clock sample/validate → reducer + transition fact/fingerprint → full-envelope ≤1MiB preflight → Atomic commit → 必要时 hidden inspection → event drain`。validation/fact/count失败时 Operation binding/Clock/CAS/event=0；binding失败时 Clock/CAS/event=0；Clock/codec/size失败时 CAS/event=0。Start 的 accepted Session/resolution/permission/Operation prepare preflight 位于 binding 前，可能留下可幂等回收的 orphan prepare/binding，但不能冒充 Run transition。

Atomic commit input和 inspection input必须由同一 frozen snapshot派生：owner、`kind="agent-run"`、run id、physical `expectedRevision`、`codecId="agent-run-v1"`、`codecVersion=1`、candidate `valueDigest`、optional lease identity、idempotency key与 `computeAtomicCommitFingerprint` 全等。普通 commit receipt必须逐字段匹配 expected/next physical revision、input fingerprint与value digest；任何 throw、malformed/extra receipt或不能证明 exact relation都 **先恰好一次** 调用 captured hidden `inspectAtomicCommit`，不得先返回 committed/error或直接重试 CAS：

- inspection `committed` 且 exact receipt匹配：Run 已 authoritative committed；只此时可从 candidate retained `replaySummary` 返回 `committed` 并继续 event drain。
- inspection `absent`：本 command 可证未提交，绝不从 candidate after预计算 `committed`。inspection `current`仍在 expected preimage时，original storage failure按 `STORAGE_CORRUPT | STORAGE_UNAVAILABLE` 返回 `status="error"`，caller只可用 same command安全重试；`current`已被其他 command推进、tombstone或与 expected codec/digest关系不符时返回 `RUN_REVISION_CONFLICT | STORAGE_CORRUPT`，不得把 latest row冒充本 command winner。
- inspection `conflict`、inspection unavailable/throw、malformed/extra/unknown inspection或 accepted receipt relation不成立：返回 `status="outcome_unknown" + AGENT_LIFECYCLE_COMMIT_OUTCOME_UNKNOWN|RECONCILIATION_REQUIRED`，**不得含 `committed`、relation/event receipt或声称 Run ref 已提交**，event append=0。

正常 commit receipt、inspection `committed`，或新 commit call前已从 owner row读到 exact retained same-command fact之外，没有路径能进入 `success|recovery_required`。known committed 后 source unavailable/gap/poison分别保留同名 code，source `RUN_NOT_FOUND`→`AGENT_LIFECYCLE_SOURCE_GAP`，event `IDEMPOTENCY_CONFLICT | EVENT_INVALID | EVENT_GAP | EVENT_SEQUENCE_CONFLICT | RECONCILIATION_REQUIRED` 原样进入 `recovery_required`；source/event malformed、extra、throw、unknown统一 `RECONCILIATION_REQUIRED`。每个 `recovery_required` 必须 byte-equivalent复制 retained `replaySummary` 为 `committed`。same command retry先读 retained fact，直接重建原 committed，不重跑 Operation binding、Clock、reducer、facts Port或 Run CAS；即使后继 Run/currentBinding mutation已推进也不改写原结果。

#### 1.5.4 Source-local read/drain Port

```ts
type AgentLifecycleEventSafePayloadV1<TProjection extends AgentLifecycleProjectionV1> = Readonly<
  {
    readonly schemaVersion: 1;
    readonly sessionRef: ExactRef<"session">;
    readonly runRef: ExactRef<"agent-run">;
    readonly operationRef: ExactRef<"operation">;
  } & TProjection
>;

interface AgentLifecycleEventIntentBaseV1 {
  readonly schemaVersion: 1;
  readonly eventId: `evt_run_${string}`;
  readonly streamRef: ExactRef<"event-stream">;
  readonly occurredAtMs: number;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: never;
  readonly payloadSchemaVersion: 1;
  readonly source: Readonly<{
    readonly kind: "agent-run-transition-fact";
    readonly ref: ExactRef<"agent-run">;
    readonly transitionId: `sha256:${string}`;
    readonly transitionFingerprint: `sha256:${string}`;
    readonly operationFact: Readonly<{
      readonly ref: ExactRef<"operation">;
      readonly commandId: `sha256:${string}`;
      readonly commandFingerprint: `sha256:${string}`;
    }>;
  }>;
}

type AgentLifecycleEventIntentV1 = Readonly<
  AgentLifecycleEventIntentBaseV1 &
    (
      | Readonly<{
          kind: "agent.session_start";
          safePayload: AgentLifecycleEventSafePayloadV1<AgentLifecycleSessionStartProjectionV1>;
        }>
      | Readonly<{
          kind: "agent.session_end";
          safePayload:
            | AgentLifecycleEventSafePayloadV1<AgentLifecycleSessionCompletedProjectionV1>
            | AgentLifecycleEventSafePayloadV1<AgentLifecycleSessionFailedProjectionV1>;
        }>
      | Readonly<{
          kind: "agent.stop";
          safePayload:
            | AgentLifecycleEventSafePayloadV1<AgentLifecycleStopRequestedProjectionV1>
            | AgentLifecycleEventSafePayloadV1<AgentLifecycleStopCancelledProjectionV1>;
        }>
      | Readonly<{
          kind: "agent.stop_failure";
          safePayload: AgentLifecycleEventSafePayloadV1<AgentLifecycleStopFailureProjectionV1>;
        }>
    )
>;

interface AgentLifecycleEventReceiptV1 {
  readonly schemaVersion: 1;
  readonly streamRef: ExactRef<"event-stream">;
  readonly eventId: `evt_run_${string}`;
  readonly receiptToken: string; // adapter 已验证的 opaque safe token，1..512 UTF-8 bytes
}

type AgentLifecycleEventAppendResultV1 =
  | Readonly<{ status: "ok"; receipt: AgentLifecycleEventReceiptV1 }>
  | Readonly<{
      status: "error";
      code:
        | "EVENT_INVALID"
        | "EVENT_GAP"
        | "EVENT_SEQUENCE_CONFLICT"
        | "IDEMPOTENCY_CONFLICT"
        | "RECONCILIATION_REQUIRED";
    }>;

interface AgentLifecycleEventPortV1 {
  append(intent: AgentLifecycleEventIntentV1): Promise<AgentLifecycleEventAppendResultV1>;
}

interface AgentLifecycleDrainedReceiptV1 {
  readonly transitionId: `sha256:${string}`;
  readonly relationReceipt: AgentLifecycleDurableRelationReceiptV1;
  readonly operationFact: Readonly<{
    readonly ref: ExactRef<"operation">;
    readonly commandId: `sha256:${string}`;
    readonly commandFingerprint: `sha256:${string}`;
  }>;
  readonly eventReceipt: AgentLifecycleEventReceiptV1;
}

interface AgentLifecycleSourceInputV1 {
  readonly schemaVersion: 1;
  readonly anchorRunRef: ExactRef<"agent-run">;
}

type AgentLifecycleReadErrorCodeV1 =
  | "AGENT_INPUT_INVALID"
  | "RUN_NOT_FOUND"
  | "AGENT_LIFECYCLE_SOURCE_GAP"
  | "AGENT_LIFECYCLE_SOURCE_POISONED"
  | "AGENT_LIFECYCLE_SOURCE_UNAVAILABLE";

type AgentLifecycleDrainErrorCodeV1 =
  | AgentLifecycleReadErrorCodeV1
  | "IDEMPOTENCY_CONFLICT"
  | "EVENT_INVALID"
  | "EVENT_GAP"
  | "EVENT_SEQUENCE_CONFLICT"
  | "RECONCILIATION_REQUIRED";

interface AgentLifecycleTransitionSourceV1 {
  read(input: AgentLifecycleSourceInputV1): Promise<
    | Readonly<{
        status: "ok";
        value: Readonly<{
          schemaVersion: 1;
          runRef: ExactRef<"agent-run">;
          facts: readonly AgentLifecycleTransitionFactV1[];
        }>;
      }>
    | Readonly<{ status: "error"; code: AgentLifecycleReadErrorCodeV1 }>
  >;
  drain(input: AgentLifecycleSourceInputV1): Promise<
    | Readonly<{
        status: "drained";
        runRef: ExactRef<"agent-run">;
        receipts: readonly AgentLifecycleDrainedReceiptV1[];
      }>
    | Readonly<{
        status: "error";
        code: AgentLifecycleDrainErrorCodeV1;
        transitionId?: `sha256:${string}`;
      }>
  >;
}

bindAgentLifecycleTransitionSourceV1(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  store: AtomicStorePort;
  events: AgentLifecycleEventPortV1;
}>): AgentLifecycleTransitionSourceV1;
```

factory 与 ACT-012 一样复制/freeze owner并捕获方法，caller不传 owner。`read` 只做一次 owner-bound `get(kind="agent-run", id=anchorRunRef.id, codec=agent-run-v1)`；anchor必须等于 current `run.ref`，或等于任一 retained fact 的 before/committed ref，否则 `RUN_NOT_FOUND`，不返回 latest。absent/外国 namespace不可见均 `RUN_NOT_FOUND`；store若违反 owner digest隔离直接返回 foreign row，为 `AGENT_LIFECYCLE_SOURCE_POISONED`。`read` 的证明边界是「owner-bound authoritative Run row中存在至少一条并通过 closed codec/hash/source-command lineage/order/ref/expectation/operationBinding 校验的 retained fact」；legacy `lifecycleFacts`字段 absent时codec decode/encode仍保持字段 absent与原 canonical bytes，但 source `read` 与 `drain` 都稳定 `AGENT_LIFECYCLE_SOURCE_GAP`，绝不返回 `status="ok",facts=[]` 或 `status="drained",receipts=[]`。它不重新查询或猜测 ITEM-04 Operation current state，也不证明 event已append。

`drain` 只读一次后从数组第一条开始串行执行：

```text
retained fact
→ ITEM-08 read/validate retained Run fact + retained operationBinding
→ 从 fact + exact citation 确定性编译 immutable local intent
→ events.append(intent)
→ next fact
```

`operationBinding` 必须逐字段来自同 fact并已纳入 transition fingerprint；`relationToken` 只作 bounded opaque citation，ITEM-08不解析、不推断 foreign storage或 first/replay disposition。intent逐字段固定为：

```text
schemaVersion       1
eventId             "evt_run_" + transitionId without "sha256:"
streamRef           {kind:"event-stream", id:sessionRef.id, revision:1}
occurredAtMs        retained occurredAtMs
kind                SessionStart -> "agent.session_start"
                    SessionEnd   -> "agent.session_end"
                    Stop         -> "agent.stop"
                    StopFailure  -> "agent.stop_failure"
operationRef        retained operationBinding.operationFact.ref
attemptRef          absent
payloadSchemaVersion 1
safePayload exact   {schemaVersion:1,type,sessionRef,runRef:committedRunRef,
                     operationRef,cause,status}
source exact        {kind:"agent-run-transition-fact",ref:committedRunRef,
                     transitionId,transitionFingerprint,
                     operationFact:{ref,commandId,commandFingerprint}}
```

retained `operationFact.ref` 必须与 base `operationRef` 同 kind/id；citation revision由 ITEM-04 accepted Contract决定且不得在 drain改变。intent `operationRef` 与 source `operationFact` 必须逐字段等于 retained citation；`occurredAtMs` 等于 fact reading，ITEM-08不观察 foreign commit Clock。stored Run fact结构/hash/ref/projection/binding错误=`AGENT_LIFECYCLE_SOURCE_POISONED`；缺 SessionStart、非法 kind顺序、duplicate或 Run revision倒退=`AGENT_LIFECYCLE_SOURCE_GAP`。`events.append` 只能返回本地 closed union：五个 error code原样返回，malformed/extra/throw/unknown统一 `RECONCILIATION_REQUIRED`。成功 receipt只验证 exact closed `{schemaVersion,streamRef,eventId,receiptToken}`、`schemaVersion=1`、`streamRef/eventId` 与 intent全等、token为1..512 UTF-8 bytes；sequence/digest/cursor及 journal internal receipt relation已经由 ITEM-04 adapter验证，ITEM-08不得读取、复制或私自复验。每个成功前缀保持 journal durable；中途失败后retry从头append同一 intent，不记 local cursor/marker。

上述 local structural `AgentLifecycleOperationBindingPortV1` / `AgentLifecycleEventPortV1` 是 ITEM-08唯一依赖边界；本 Item不直接 import `session/application/**`、`session/domain/**` 或 foreign codec。后续 ITEM-04-owned adapter必须把 accepted Operation owner能力归一成 pre-CAS binding Port，并把 canonical writer raw receipt/result/throw验证后归一成 opaque event receipt；typed public-internal composition只负责注入，不持有状态。两者未 accepted前不能创建013。

#### 1.5.5 Crash、response-loss、concurrency 与终态恢复

1. Operation binding 前 crash：无 transition fact/event；Start 的 base Operation prepare可能是 orphan，但不能冒充 lifecycle fact。
2. Operation binding 已 durable、Run CAS 前 crash/abort/Clock或size失败：只留下 ITEM-04-owned可幂等 replay binding；Run fact/event=0。same command必须得到原 exact citation/opaque relation receipt，changed binding=`IDEMPOTENCY_CONFLICT`。
3. Run commit call throw或 receipt malformed：先 hidden inspection。只有 `committed`进入 drain；`absent`可证未提交；`conflict/unavailable/malformed`进入 `outcome_unknown`且 append=0。不得用预计算 after冒充 retained committed。
4. Run CAS 已 committed、append前 crash：重读 retained fact，Operation binding/Clock/reducer/CAS/facts Port=0，只编译并 append同一 intent。
5. append后响应丢失：ITEM-04按 accepted retained identity返回同一 raw receipt，adapter验证后投影同一 opaque receipt token；ITEM-08不观察 sequence/digest/cursor。
6. 两个 writer竞争同 Run CAS：只winner保留 fact；same identity loser只在exact winner fact或inspection committed时 replay，changed identity loser=`RUN_REVISION_CONFLICT`，不得 silent rebase。两个 drain可并发，但每个都等待前一 fact的 opaque event receipt后处理下一条；ITEM-04 per-stream FIFO + retained event identity只产生一份 event。
7. terminal Run仍保留全部 facts；新 Runtime factory + 同 owner + current或retained anchor可完整 drain。不重开 Run、不重跑 Effect、不写 projected terminal marker。terminal row与facts不一致只能 gap/poison fail-closed。

#### 1.5.6 Exact design-selection blocker 与版本

`WO-ITEM-04-005-A` 已验收 generic `agent-run-transition-fact` union/event ID/intent fingerprint，但不证明 ITEM-08 retained fact，也没有交付 pre-CAS Operation binding或 opaque event adapter。ITEM-08只冻结 task-owned structural request/business expectation、exact citation/opaque relation receipt与 opaque event receipt，不规定 ITEM-04 command kind/payload/commit Clock/aggregate physical revision/codec实现。

`BLOCK-ITEM-08-LIFECYCLE-01` 当前仍是 foreign **implementation blocker**。退出条件精确为：ITEM-04 JIT设计/WO证明在不改现有 Operation aggregate四键codec、command-fact revision invariant、不建第二 relation ledger/no-op command的前提下，① `cite_exact` 四个 strict variant（start prepared、finalize completed、finalize failed、stop known-in-flight running）按 supplied exact ref/state/origin验证并稳定 replay；② `ensure_state(cancelled)`、direct unknown与commit-control unknown三支都以 request identity得到唯一可恢复 citation，response-loss后不按 latest猜；③ event adapter验证 canonical raw receipt并只投影本节四键 opaque receipt；④ typed composition注入两 Port且不持有事实。任一 ensure支或 exact running citation无法由 accepted Operation Application/command fact合法表达时，必须保留精确 blocker，不得把 ITEM-04 或 08-013 标 ready。依赖顺序固定为 `本 CTR-034 → ITEM-04 binding/event adapter + composition WO accepted → WO-ITEM-08-013`。

Contract schema为`1`。改 capacity、1MiB门、hash wrapper/limits/frame/tag/payload、fact order/replaySummary/operationBinding、六edge规则、anchor语义、writer四状态、inspection顺序、local Port或 opaque receipt、安全payload/错误闭集均为 breaking。新optional safe metadata也必须先 Contract review，不得由adapter私自添加。

#### 1.5.7 `FX-ITEM-08-032` 与候选 Definition of Done

fixture root 固定 `{schemaVersion:1,fixtureId:"FX-ITEM-08-032",contractVersion:1,cases:[...]}`，hand-authored synthetic refs/digests/time，无 prompt/secret/绝对路径。不固定 case 总数，但必须以 literal expected 覆盖：

1. 四类 positive mapping；SessionEnd completed/failed 各一，Stop cancelled/cancellation_requested 各一，StopFailure direct unknown 与 Stop→commit-control unknown 各一。
2. 每类的 exact source-command/transition/binding/intent fingerprint由 Node `crypto` + 独立 `encodeCanonicalJsonValueV1`等价encoder按六limits、frame/tag/payload重算；四种 source-command preimage覆盖全部 caller business字段/consumed fingerprints/effect lineage，binding preimage覆盖完整 expectation；不得调candidate helper或`JSON.stringify`生expected。commit-control fixture必须在restart后用 retained Stop transitionId/source-command fingerprint重算同 lineage，并让任一 lineage字段变化稳定冲突。
3. same key + full binding replay，以及 type/before/after/session/operation/operationBinding/time/projection/replaySummary/source任一改变的 conflict；transition fingerprint literal expected覆盖operationBinding与replaySummary。后继 Run/currentBinding mutation后same retry仍从retained summary byte-equivalent重建，binding/Clock/reducer/Effect/verification/Run CAS=0。
4. binding前、binding后/Clock前、Clock后/CAS前、commit response未知/inspection、CAS后/append前、append后/response前六fence；restart只执行尚未durable的后缀。commit normal、throw、malformed receipt分别与inspection `committed|absent|conflict|throw|malformed`交叉；只有committed含retained committed，unknown绝不含。
5. 合法最大三条trace读回、第4条overflow零写；完整envelope actual `1_048_576` byte合法、`+1`稳定`AGENT_LIFECYCLE_ENVELOPE_TOO_LARGE`；缺SessionStart、duplicate/out-of-order revision、非法kind顺序均gap。
6. extra/missing/accessor/symbol/inherited/null-prototype/revoked Proxy fact、digest/ref/projection/operation-intent mismatch、foreign ownerDigest row 均 poisoned；foreign namespace miss 与 absent 同 `RUN_NOT_FOUND`。
7. `currentBinding` + `lifecycleFacts` 在 continue/activate/control/scripted/permission replace、budget、steer、event projection、verification 各 shared-envelope path 后逐字段 round-trip并对 malformed/overflow fail-closed；legacy absent row decode→encode/copy 为 accepted byte-exact shape且不物化空数组，同时 lifecycle source read/drain各断言 `AGENT_LIFECYCLE_SOURCE_GAP`而非成功空数组。physical row revision 可大于 Run domain revision。
8. 两个Run writer一个CAS winner；两个drain每fact/intent一份，ITEM-08只观察opaque receipt业务identity，不观察sequence。逐个注入 Store get/commit/inspect corrupt/unavailable/unsafe/throw、Clock corrupt/unsafe/throw、facts/binding Port闭集和五个event code及malformed/throw/unknown；按总映射得到`success|recovery_required|outcome_unknown|error`，只有可证committed路径含原`committed`。

候选 `WO-ITEM-08-013` 的 DoD 固定为：

- [ ] ITEM-04 已先完成 pre-CAS binding/event adapter 与 typed public-internal composition WO，满足本节六edge exact replay及opaque receipt；ITEM-08不import foreign application/domain/codec，也不猜 foreign command/storage/aggregate/revision/Clock。
- [ ] Plan §4 的 14 文件 exact allowlist；无 ITEM-04/15/Host/public/barrel/composition/其他 fixture 改动。
- [ ] envelope codec/copy/permission sibling mutation完整 round-trip capacity-3 facts，legacy absent bytes decode→encode 保持 accepted byte shape，且 lifecycle read/drain 对 absent稳定 gap而非成功空数组；没有第二 fact store、projected marker、retire CAS 或 unbounded list。
- [ ] 四类 writer 全部由 production Run CAS 生 fact；004 activate、008 scripted、007 projector、HookEvent 产生次数为 0。
- [ ] read/drain owner-bound，current/retained anchor、same/changed binding、gap/overflow/poison/foreign owner/terminal recovery和两并发 drain 均有直接组合证据。
- [ ] pre-CAS Operation binding、Run CAS、append三者明确非原子；writer四状态、strict committed union、retained binding/replaySummary、hidden inspection、六fence、`RUN_REVISION_CONFLICT`与全错误归一均有组合证据；每个`recovery_required`保留byte-equivalent committed，`outcome_unknown`不含committed且append=0。
- [ ] Plan §6 除全仓 `check-docs` 历史边界报告外均 exit 0；`check-docs` 不新增本次四份设计文档或 013 诊断；fresh scoped review Blocker/P1=`0/0`，实际 diff 与 allowlist/Contract 一致。
- [ ] 只在上述证据齐全后由主 Session 投影 WO/README/roadmap 状态并 checkpoint；本设计轮不 stage/commit。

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
| CTR-ITEM-08-033 | owner-bound exact Run-root read；WO-012 accepted | closed `{schemaVersion:1,runRef}`；owner 由 verified Runtime 捕获 | frozen `{schemaVersion:1,runRef,sessionRef,operationRef,state}` | `AGENT_INPUT_INVALID`、`RUN_NOT_FOUND`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE` | `FX-ITEM-08-031`；后续 ITEM-09 taskboard-owned Port adapter；无 latest/list/CAS；schema `1` |
| CTR-ITEM-08-034 | owner-bound lifecycle retained fact + read/drain + four production writers | closed writer input、captured Runtime owner、production fact proofs、local structural pre-CAS Operation binding Port、opaque event Port、RecoveryInspectableAtomicStore | 同 CAS capacity-3 strict `lifecycleFacts/replaySummary/operationBinding`；writer `success|recovery_required|outcome_unknown|error`；四类 committed strict union；post-CAS known committed 必返 | `AGENT_INPUT_INVALID`、`AGENT_LIFECYCLE_FACT_OVERFLOW`、`AGENT_LIFECYCLE_ENVELOPE_TOO_LARGE`、`AGENT_LIFECYCLE_FINALIZE_NOT_READY`、`AGENT_LIFECYCLE_RELATION_UNAVAILABLE`、`AGENT_LIFECYCLE_SOURCE_GAP`、`AGENT_LIFECYCLE_SOURCE_POISONED`、`AGENT_LIFECYCLE_SOURCE_UNAVAILABLE`、`AGENT_LIFECYCLE_CANCELLED`、`AGENT_LIFECYCLE_COMMIT_OUTCOME_UNKNOWN`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`、`EVENT_INVALID`、`EVENT_GAP`、`EVENT_SEQUENCE_CONFLICT`、`RECONCILIATION_REQUIRED`、`RUN_NOT_FOUND` | 候选 `FX-ITEM-08-032`；08 Contract→ITEM-04 exact binding/event adapters + typed composition WO→08-013；ITEM-15 只后续映射；schema `1` |
| CTR-ITEM-08-036 | Host 经 Agent core index 消费 Domain compiler（015） | 外国 production 只从 `agent/core/index.ts` 取 grant/command/fence/patch compiler；零 `agent/core/domain/` specifier | 不新增产品错误码 | Host Tauri Port 实现；ITEM-08 owner tests 仍可深路径 | topology `1`；恢复外国 Agent Domain deep import 为 breaking |
| CTR-ITEM-08-038 | `AgentExecutionStrategyPortV1` over existing LoopDriverPort | frozen strategy receipt + exact Run/Turn/Context/Model/Tool/Budget/Control facts | typed `model-turn|tool-wave|wait|complete|fail|reconcile` intent；无直接 dispatch/write | `EXECUTION_STRATEGY_INPUT_INVALID`、`EXECUTION_STRATEGY_UNAVAILABLE`、`EXECUTION_INTENT_INVALID`、`EXECUTION_STRATEGY_STATE_LOST` | standard + custom driver conformance；strategy `1` |
| CTR-ITEM-08-039 | `createM3AgentLoopSourceV1`（08-016；adapter；off barrel） | leftover-pin 07-011 bootstrap + 14-013 prepared tool-call；captured store/clock/session/operations | 外层 `{status:"ok",handle}` 八键 prepared loop handle；无 inspect | `AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT`；factory `RUNTIME_OPTIONS_INVALID` | focused `FX-ITEM-08-033`；后继 01-027；schema `1` |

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

## 7. CTR-ITEM-08-038 — 可插拔 Agent execution

`AgentExecutionStrategyPortV1` 是现有 `CTR-ITEM-08-006 LoopDriverPort` 的 strategy attachment，不建立第二 Agent loop。strategy factory在 Run start/continue前由 ITEM-01 registry解析并冻结 exact strategy ref/version/fingerprint；同一 Run 后续 Turn、retry与restart都读取该 receipt，不追同名最新实现。

每一步输入只含 exact Run/Turn/Operation、frozen ContextPack、Model/Tool resolution、budget/control/checkpoint/effect facts与上一轮 canonical observations。输出闭集为：请求一个model turn、请求一组有界tool calls、wait、complete、fail或reconcile的 typed intent。strategy 不得直接获得 Provider、Tool broker、Effect dispatcher、Store、Clock、TaskBoard或Goal authority handle；Application必须重新验证 intent、预算、Policy/Host/permission与当前 revision后才执行或提交。

strategy 可以改变 ReAct/plan-act/finite-turn 等执行决策和 Tool wave排序，但不能改变 Run/Turn/Operation状态机、Effect单链、Pending、approval、unknown-outcome reconciliation、single-write owner或event ordering。preflight unavailable或execution failure只能使用 frozen strategy receipt显式声明的同槽 fallback，至多一次；无声明时稳定失败。

restart时 strategy只能从 frozen receipt与durable canonical facts重建下一步。依赖进程内隐藏记忆且无法恢复时返回 `EXECUTION_STRATEGY_STATE_LOST`并进入fail/reconcile，不能猜测继续或重做unknown effect。Mock与production对相同facts必须产生相同intent；Mock不因此获得Host安全声明。

### CTR-ITEM-08-039 M3 production Agent loop start source（08-016）

`WO-ITEM-08-016` 唯一拥有 `createM3AgentLoopSourceV1`。leftover-pin 07-011 bootstrap 与 14-013 tool-call 后委托 `startAgentRunV1`。handleDigest 唯一算法见 WO §4。不跑 scripted driver、不 activate-turn、不写 composition。不占用 CTR-ITEM-08-016。

- **Surface：** `packages/sdk/src/agent/adapters/m3-agent-loop-source.ts#createM3AgentLoopSourceV1`。types/digest 从 `agent/core/index.ts` 具名导出；factory 不得上 barrel。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion,store,clock,runtime,session,operations}`。`start` 三键 → 外层 `{status:"ok",handle}` 或 `{status:"error",code}`。无 inspect。handle 八 own-keys 见 WO §4；`schemaVersion=1`。内层 `startAgentRunV1` 仍为 `{status:"started",handle}` / `{status:"rejected",error}`；映射见 WO §4。
- **稳定错误：** `AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-08-033`。后继 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、scripted driver 进入本页、加 inspect 为 breaking。后继 `CTR-ITEM-08-040` 唯一 supersede 把 raw StartInput key 交给 `startAgentRunV1` run commit。

### CTR-ITEM-08-040 M3 Agent run-key namespace（08-017）

`WO-ITEM-08-017` 唯一派生 `startAgentRunV1` 的 AtomicStore idempotencyKey，使 07-004 receipt commit 与 run commit 不共享 owner ledger。handleDigest 预像仍用 bootstrap 原 key。不占用 CTR-ITEM-08-016 / 039。

- **Surface：** `packages/sdk/src/agent/adapters/m3-agent-loop-source.ts#createM3AgentLoopSourceV1`。`computeM3AgentRunIdempotencyKeyV1` 从 `agent/core/index.ts` 具名导出。factory 不上 barrel。无 public/package。
- **输入 / 输出：** `start` 三键 leftover-pin CTR-039。内层 `idempotencyKey` 恰为 tag `prologue-m3-agent-run-idempotency-v1` 派生 `sha256:`+64 hex。07-011 production bootstrap + 同 raw key → `{status:"ok",handle}`。handleDigest 预像 leftover-pin 原 bootstrap key。
- **稳定错误：** `AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT`；encode 失败 → `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-034`。`FX-ITEM-08-033` leftover-pin 回归。01-029 public same-key 公链改为 ok。
- **版本：** `1`。把 raw StartInput key 交回 run commit、把派生 key 写入 handleDigest 预像、改 tag、升 public/composition 为 breaking。

### CTR-ITEM-08-041 M3 attached loop start and activate-turn（08-018）

`WO-ITEM-08-018` 唯一拥有 `createM3AttachedAgentLoopSourceV1`。leftover-pin 08-017 bootstrap/tool-call/run-key。unique-consume `startAgentRunWithPermissionCurrentV1` 与 `activateAgentTurnV1`。不改 08-016 六键 factory。不 import `policy/**`。不占用 CTR-ITEM-08-016 / 039 / 040。

- **Surface：** `packages/sdk/src/agent/adapters/m3-attached-agent-loop-source.ts#createM3AttachedAgentLoopSourceV1`。turn digest helper 从 `agent/core/index.ts` 具名导出。factory 不上 barrel。无 public/package/composition。禁止写入 `m3-agent-loop-source.ts`。
- **输入 / 输出：** factory 七键含 `snapshots.get`。`start` `{schemaVersion,bootstrap,toolCallHandle,candidateRef}` → 08-016 八键 prepared handle。`activate` `{schemaVersion,handle,idempotencyKey}` → running `m3-agent-turn` 八键。digest tag `prologue-m3-agent-turn-v1`。
- **稳定错误：** start 四码 + `PERMISSION_CURRENT_UNPUBLISHED` / `MISMATCH` / `INVALID` / `NOT_FOUND`；其它/throw → `AGENT_INPUT_INVALID`。activate 六码原样 `{status:"error",code}`；其它/throw → `AGENT_INPUT_INVALID`。start/activate 永不 throw。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-035`。08-017 leftover-pin 回归。scripted `snapshots.get` 不是 12 issue 证据。
- **版本：** `1`。改 factory/start/activate 键、digest tag、升 public/composition、改 08-016 六键 factory 为 breaking。

### CTR-ITEM-08-042 M3 attached settle-turn（08-019）

`WO-ITEM-08-019` 唯一拥有 `settleAgentTurnV1` 与 `createM3AttachedAgentSettleSourceV1`。leftover-pin 08-018 running **turn** handle。新 Application 控制顺序：`turnId` 必填；completed 线程化 expectedRevision 后一次 CAS。不是 leftover-pin CTR-025 单命令。不 wrapping 08-008 leftover。不 continue。不占用 CTR-ITEM-08-016 / 039 / 040 / 041 编号。

- **Surface：** `packages/sdk/src/agent/core/application/settle-agent-turn.ts#settleAgentTurnV1`；`packages/sdk/src/agent/adapters/m3-attached-agent-settle-source.ts#createM3AttachedAgentSettleSourceV1`。digest helper 从 `agent/core/index.ts` 具名导出。factory 不上 barrel。无 public/package/composition。禁止写入 `m3-agent-loop-source.ts` / `m3-attached-agent-loop-source.ts`。
- **输入 / 输出：** factory 四键 `{schemaVersion,store,clock,runtime}`。settle `{schemaVersion,handle,idempotencyKey,outcome}` → 外层九键 `state="settled"`。Application command 必填 `turnId`。001 facts 闭集 `{nowMs,commandFingerprint,expectedRevision,resolutionCommitted,externalOutcome}`；CAS `expectedRevision` 恰 `row.ref.revision`。digest 预像 `kind:"m3-agent-turn-settle"`。Host command 增量=0。
- **稳定错误：** 六码原样 `{status:"error",code}`；其它/throw → `AGENT_INPUT_INVALID`。缺 sibling / 非法 handle / extra-key：clock=0 persist=0。settle 永不 throw。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-036`。lease 证明=decode 002 行。禁止测试调 `continueAgentRunV1`。08-018 leftover-pin 回归。
- **版本：** `1`。改 factory/settle 键、digest tag、升 public/composition、mark 链多次 CAS、改 08-018 factory 为 breaking。

### CTR-ITEM-08-043 M3 attached continue source（08-020）

`WO-ITEM-08-020` 唯一拥有 `createM3AttachedAgentContinueSourceV1`。leftover-pin 08-019 settled handle。unique-consume `continueAgentRunV1` kind=`continue`。不 pending。不 wrapping 08-006 leftover。不占用 CTR-ITEM-08-016 / 039 / 040 / 041 / 042。

- **Surface：** `packages/sdk/src/agent/adapters/m3-attached-agent-continue-source.ts#createM3AttachedAgentContinueSourceV1`。digest helper 从 `agent/core/index.ts` 具名导出。factory 不上 barrel。无 public/package/composition。禁止写入 08-016/018/019 adapter 与 `continue-agent.ts`。
- **输入 / 输出：** factory 四键。continue 六键 `{schemaVersion,handle,turnIdempotencyKey,continuation,ceiling,remainingBudget}` → 外层八键 `kind="m3-agent-turn"` `state="prepared"`。digest tag `prologue-m3-agent-continue-v1`。Host command 增量=0。
- **稳定错误：** 003 八码原样；adapter 形状/throw → `AGENT_INPUT_INVALID` persist=0。continue 永不 throw。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-037`。08-019 leftover-pin 回归。
- **版本：** `1`。改 factory/continue 键、digest tag、升 public/composition/pending、改 08-019 factory 为 breaking。

### CTR-ITEM-08-044 M3 attached control source（08-021）

`WO-ITEM-08-021` 唯一拥有 `createM3AttachedAgentControlSourceV1`。leftover-pin 08-018 running 八键或 08-019 settled 九键。unique-consume `controlAgentRunV1` kind=`stop|pause|resume`。不 retry。不 wrapping 08-006 leftover。不占用 CTR-ITEM-08-016 / 039 / 040 / 041 / 042 / 043。

- **Surface：** `packages/sdk/src/agent/adapters/m3-attached-agent-control-source.ts#createM3AttachedAgentControlSourceV1`。factory 不上 barrel。无 public/package/composition。禁止写入 08-016/018/019/020 adapter 与 `control-agent.ts`。
- **输入 / 输出：** factory 四键。control 四键 `{schemaVersion,handle,idempotencyKey,kind}` → 外层 leftover-pin 005-A `{status:"ok",receipt}` 三键 receipt。Host command 增量=0。
- **稳定错误：** 005-A/005 leftover 八码原样；adapter 形状/throw/`retry` → `AGENT_INPUT_INVALID` persist=0。control 永不 throw。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-038`。08-018/08-019 leftover-pin 回归。
- **版本：** `1`。改 factory/control 键、升 public/composition/retry、改 08-019 factory、wrapping 08-006 leftover 为 breaking。
