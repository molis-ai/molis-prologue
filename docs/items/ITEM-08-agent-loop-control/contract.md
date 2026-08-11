# ITEM-08 Agent Loop Control Contracts

Contract version `1`. Public surface is `runtime.agent` / `@prologue/sdk/agent`. ITEM-04 remains the only Operation/Attempt/event journal owner; ITEM-08 stores Agent Run/Turn projections and commands.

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
  limit: number; // 1..1000
  bufferSize: number; // 1..1000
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
| CTR-ITEM-08-002 | `continue/continuePending` | ITEM-07 turn receipt、exact Run、committed input/observations/retry boundary | same Run + new exact Turn ref | `RUN_NOT_CONTINUABLE`、`TURN_ALREADY_ACTIVE`、`CONTINUE_INPUT_INVALID`、`RESOLUTION_DENIED`、`OBSERVATION_NOT_COMMITTED` | existing-run builder；App/harness；command `1` |
| CTR-ITEM-08-003 | typed command/control | exact `AgentCommandIntent`、Run、expectedRevision、key；retry adds failed Turn/error ref and allowed narrower overrides | immutable start/continue handle或control receipt + Run/Attempt snapshot | `AGENT_COMMAND_INVALID`、`INVALID_RUN_TRANSITION`、`RUN_REVISION_CONFLICT`、`CANCEL_UNCERTAIN`、`RETRY_NOT_SAFE`、`RETRY_RECONCILIATION_REQUIRED` | controllable driver；TaskCommand transport/App/shutdown；protocol `1` |
| CTR-ITEM-08-004 | `get/subscribe` | Run/Session ref、ITEM-04 cursor、privacy projection、bounded buffer、AbortSignal | ordered Agent projection stream/snapshot | `CURSOR_INVALID`、`EVENT_GAP`、`SUBSCRIPTION_OVERFLOW`、`RUN_NOT_FOUND` | ITEM-04 scripted event source；App/observability；payload `1` |
| CTR-ITEM-08-005 | Budget ledger | frozen budget、reservation、known/estimated/unknown usage、clock | reserve/commit/refund/exhaustion receipt | `BUDGET_INVALID`、`BUDGET_EXHAUSTED`、`BUDGET_ACCOUNTING_UNCERTAIN` | virtual clock/meter；loop/scheduler；rule `budget-v1` |
| CTR-ITEM-08-006 | Loop driver port | exact Turn context、canonical model events、Tool observations、control signal | `continue | wait-input | terminal | reconcile` decision + refs | `LOOP_PROTOCOL_VIOLATION`、`MAX_ITERATIONS_REACHED`、`MODEL_CALL_FAILED`、`TOOL_OBSERVATION_INVALID` | deterministic scripted loop；application service；port `1` |
| CTR-ITEM-08-007 | `steer` queue | running Run/active Turn exact refs、expectedRevision、bounded message/ref、key | durable ordinal receipt consumed at next safe model boundary in the same Turn | `RUN_NOT_RUNNING`、`TURN_NOT_ACTIVE`、`STEER_TOO_LARGE`、`STEER_QUEUE_FULL`、`RUN_REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT` | virtual-boundary queue；App/session-steer Tool；command `1` |
| CTR-ITEM-08-008 | same-Run verification | candidate result/evidence refs、frozen refinement mode/strategy、remaining budget | pass receipt、bounded repair continuation或 terminal verification failure；Run identity 不变 | `VERIFICATION_INPUT_INVALID`、`REFINEMENT_STRATEGY_UNAVAILABLE`、`REFINEMENT_BUDGET_EXHAUSTED`、`VERIFICATION_FAILED` | scripted verifier；Goal/Runtime；strategy contract `1` |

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
