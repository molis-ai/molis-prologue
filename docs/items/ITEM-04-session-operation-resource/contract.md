# ITEM-04 Session Operation Resource Contracts

Contract version：`1.0.0-rc.1`；operation/attempt schema `1`；event envelope `1`；resource manifest `1`。

## Public state 与 refs

```ts
export type SessionState = "active" | "archived" | "purging" | "purged";
export type SessionPersistence = "ephemeral" | "encrypted";
export type OperationState =
  | "prepared" | "running" | "completed" | "failed" | "cancelled"
  | "reconciliation_required";
export type AttemptState =
  | "prepared" | "dispatched" | "receiving" | "committed"
  | "failed" | "cancelled" | "unknown";

export interface OperationHandle<T> {
  readonly ref: ExactRef<"operation">;
  snapshot(): Promise<OperationSnapshot>;
  events(input?: { readonly after?: EventCursor; readonly bufferLimit?: number; readonly signal?: AbortSignal }):
    AsyncIterable<CanonicalEvent>;
  result(): Promise<TerminalResult<T>>;
  cancel(input: { readonly expectedRevision: number; readonly idempotencyKey: string; readonly reasonCode?: string }):
    Promise<OperationSnapshot>;
}
```

```ts
export interface SessionSnapshot {
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  readonly persistence: SessionPersistence;
  readonly title?: string;
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly metadataFingerprint: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly keyScopeRef?: string;
}

export interface SessionCreateInput {
  readonly sessionId: string;
  readonly persistence: SessionPersistence;
  readonly idempotencyKey: string;
}

/** P1 S-09 metadata mutation surface；P0 Session CRUD 不依赖此输入。 */
export interface SessionUpdateInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly title?: string | null;
  readonly tags?: readonly string[];
  readonly favorite?: boolean;
  readonly idempotencyKey: string;
}

export interface SessionArchiveInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly targetState: "active" | "archived";
  readonly idempotencyKey: string;
}

export interface SessionPurgePreviewInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
}

export interface SessionPurgePreview {
  readonly ref: ExactRef<"session">;
  readonly operationCount: number;
  readonly resourceCount: number;
  readonly encryptedContentCount: number;
  readonly keyDestructionRequired: boolean;
  readonly impactDigest: string;
  readonly expiresAtMs: number;
}

export interface SessionPurgeInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly expectedImpactDigest: string;
  readonly idempotencyKey: string;
}

export interface SessionPurgeReceipt {
  readonly ref: ExactRef<"session">;
  readonly keyDestroyed: boolean;
  readonly ciphertextCleanup: "pending" | "complete";
  readonly resourceCount: number;
  /** Host purge ledger 中的有界安全 manifest；不依赖已销毁的 Session content key。 */
  readonly purgeManifestRef: ExactRef<"purge-manifest">;
  readonly impactDigest: string;
  readonly commandFingerprint: string;
  readonly idempotencyReplay: boolean;
}

export interface SessionMutationReceipt {
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  readonly commandFingerprint: string;
  readonly changedFieldsDigest: string;
  readonly idempotencyReplay: boolean;
}

export interface SessionListInput {
  readonly states?: readonly SessionState[];
  readonly persistence?: SessionPersistence;
  readonly limit: number;
  readonly cursor?: string;
}

export interface SessionDirectoryEntry {
  readonly ref: ExactRef<"session">;
  readonly state: Exclude<SessionState, "purged">;
  readonly persistence: SessionPersistence;
  readonly safeTitle?: string;
  /** P1 S-09 projection；P0 core directory returns []/false and does not filter on them. */
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly lastActivityAtMs: number;
  readonly operationCounts: Readonly<{
    active: number;
    terminal: number;
    reconciliationRequired: number;
  }>;
}

export interface SessionDirectoryInput {
  readonly states?: readonly Exclude<SessionState, "purged">[];
  readonly persistence?: SessionPersistence;
  /** P1 S-09 filters；unsupported before the P1 extension is installed. */
  readonly tagsAny?: readonly string[];
  readonly favorite?: boolean;
  readonly updatedAfterMs?: number;
  readonly sort: "updated_desc" | "created_desc";
  readonly limit: number;
  readonly cursor?: string;
}
```

## Session、Operation 与 Event APIs

```ts
export interface SessionApi {
  create(input: SessionCreateInput): Promise<SessionSnapshot>;
  /** P1 S-09；P0 facade omits this method from its exported interface. */
  update(input: SessionUpdateInput): Promise<SessionSnapshot>;
  setArchiveState(input: SessionArchiveInput): Promise<SessionMutationReceipt>;
  previewPurge(input: SessionPurgePreviewInput): Promise<SessionPurgePreview>;
  purge(input: SessionPurgeInput): Promise<SessionPurgeReceipt>;
  get(ref: ExactRef<"session">): Promise<SessionSnapshot>;
  list(input: SessionListInput): Promise<StablePage<SessionSnapshot>>;
  listDirectory(input: SessionDirectoryInput): Promise<StablePage<SessionDirectoryEntry>>;
}

export interface OperationCommandPort {
  prepare(input: PrepareOperationInput): Promise<OperationSnapshot>;
  beginAttempt(input: BeginAttemptInput): Promise<AttemptSnapshot>; // 写 dispatch fence
  markReceiving(input: AttemptTransitionInput): Promise<AttemptSnapshot>;
  settleAttempt<T>(input: SettleAttemptInput<T>): Promise<OperationSnapshot>;
  markAttemptUnknown(input: MarkAttemptUnknownInput): Promise<OperationSnapshot>;
  reconcileAttempt(input: ReconcileAttemptInput): Promise<OperationSnapshot>;
  cancel(input: CancelOperationInput): Promise<OperationSnapshot>;
  retryAsNewOperation(input: RetryOperationInput): Promise<OperationSnapshot>;
}

export interface OperationQueryApi {
  get(ref: ExactRef<"operation">): Promise<OperationSnapshot>;
  list(input: OperationListInput): Promise<StablePage<OperationSnapshot>>;
  replay<T>(ref: ExactRef<"operation">): Promise<TerminalResult<T>>;
}

export interface SessionReadonlyProjection {
  readonly sessionRef: ExactRef<"session">;
  readonly readonly: true;
  readonly completeness: "complete" | "partial";
  readonly reliableThrough?: EventCursor;
  readonly operationRefs: readonly ExactRef<"operation">[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly gapRefs: readonly string[];
  readonly projectionDigest: string;
}

export interface SessionReadonlyReplayApi {
  readProjection(input: Readonly<{
    sessionRef: ExactRef<"session">;
    through?: EventCursor;
  }>): Promise<SessionReadonlyProjection>;
  replayEvents(input: Readonly<{
    sessionRef: ExactRef<"session">;
    after?: EventCursor;
    through?: EventCursor;
    limit: number;
  }>): AsyncIterable<CanonicalEvent>;
}

export interface CanonicalEventJournal {
  append(input: AppendCanonicalEventInput): Promise<CanonicalEventReceipt>;
  read(input: ReadCanonicalEventsInput): Promise<CanonicalEventPage>;
  subscribe(input: SubscribeCanonicalEventsInput): AsyncIterable<CanonicalEvent>;
}

export interface CanonicalEventReader {
  read(input: ReadCanonicalEventsInput): Promise<CanonicalEventPage>;
  subscribe(input: SubscribeCanonicalEventsInput): AsyncIterable<CanonicalEvent>;
}
```

```ts
export type OperationKind =
  | "model_call" | "product_function" | "agent_run" | "tool_execution"
  | "effect" | "app_data" | "background";

export interface OperationSnapshot {
  readonly ref: ExactRef<"operation">;
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly state: OperationState;
  readonly inputFingerprint: string;
  readonly retryOf?: ExactRef<"operation">;
  readonly attemptRefs: readonly ExactRef<"attempt">[];
  readonly terminalResultRef?: ExactRef<"result-resource">;
  readonly errorCode?: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface AttemptSnapshot {
  readonly ref: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly ordinal: number;
  readonly state: AttemptState;
  readonly dispatchFingerprint?: string;
  readonly resolutionReceiptRef?: string;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly errorCode?: string;
}

export interface PrepareOperationInput {
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly inputFingerprint: string;
  readonly idempotencyKey: string;
}

export interface BeginAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedOperationRevision: number;
  readonly attemptId: string;
  readonly dispatchFingerprint: string;
  readonly resolutionReceiptRef?: string;
  readonly leaseFence: bigint;
  readonly idempotencyKey: string;
}

export interface AttemptTransitionInput {
  readonly attemptRef: ExactRef<"attempt">;
  readonly expectedOperationRevision: number;
  readonly expectedAttemptRevision: number;
  readonly idempotencyKey: string;
}

export interface SettleAttemptInput<T> extends AttemptTransitionInput {
  readonly outcome:
    | Readonly<{ kind: "completed"; result: T; resultResourceRefs?: readonly ExactRef<"result-resource">[] }>
    | Readonly<{ kind: "failed"; errorCode: string; causeRef?: string; retryEligible: boolean }>
    | Readonly<{ kind: "cancelled"; reasonCode?: string }>;
  readonly usageReceiptRefs?: readonly ExactRef<"usage-receipt">[];
  readonly terminalFingerprint: string;
}

export interface MarkAttemptUnknownInput extends AttemptTransitionInput {
  readonly evidenceRefs: readonly string[];
  readonly reasonCode: string;
}

export interface ReconcileAttemptInput extends AttemptTransitionInput {
  readonly terminal:
    | Readonly<{ kind: "completed"; terminalResultRef: ExactRef<"result-resource"> }>
    | Readonly<{ kind: "failed"; errorCode: string; causeRef?: string }>
    | Readonly<{ kind: "cancelled"; reasonCode?: string }>;
  readonly evidenceRefs: readonly string[];
  readonly evidenceDigest: string;
}

export interface CancelOperationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
  readonly reasonCode?: string;
}

export interface RetryOperationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly newOperationId: string;
  readonly newIdempotencyKey: string;
  readonly allowedOverrideFingerprint?: string;
}

export interface OperationListInput {
  readonly sessionRef?: ExactRef<"session">;
  readonly kinds?: readonly OperationKind[];
  readonly states?: readonly OperationState[];
  readonly limit: number;
  readonly cursor?: string;
}

export type TerminalResult<T> =
  | Readonly<{ state: "completed"; value: T; resourceRefs: readonly ExactRef<"result-resource">[] }>
  | Readonly<{ state: "failed" | "cancelled"; errorCode: string; causeRef?: string }>;
```

```ts
export type EventCursor = string & { readonly __brand: "EventCursorV1" };
export type SafeEventValue =
  | null | boolean | number | string
  | readonly SafeEventValue[]
  | Readonly<{ readonly [key: string]: SafeEventValue }>;

export interface CanonicalEvent {
  readonly eventId: string;
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: SafeEventValue;
  readonly payloadSchemaVersion: number;
  readonly prevDigest?: string;
  readonly digest: string;
  readonly cursor: EventCursor;
}

export interface AppendCanonicalEventInput {
  readonly streamRef: ExactRef<"event-stream">;
  readonly expectedSequence: bigint;
  readonly eventId: string;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: SafeEventValue;
  readonly payloadSchemaVersion: number;
  readonly idempotencyKey: string;
}

export interface CanonicalEventReceipt {
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly eventId: string;
  readonly digest: string;
  readonly cursor: EventCursor;
}

export interface ReadCanonicalEventsInput {
  readonly streamRef?: ExactRef<"event-stream">;
  readonly operationRef?: ExactRef<"operation">;
  readonly after?: EventCursor;
  readonly limit: number;
}

export interface CanonicalEventPage {
  readonly events: readonly CanonicalEvent[];
  readonly nextCursor?: EventCursor;
  readonly end: boolean;
}

export interface SubscribeCanonicalEventsInput extends ReadCanonicalEventsInput {
  readonly bufferLimit: number;
  readonly signal?: AbortSignal;
}
```

## ResultResource 与 recovery APIs

```ts
export type ResultResourceRetention =
  | Readonly<{ kind: "session" }>
  | Readonly<{ kind: "until"; expiresAtMs: number }>
  | Readonly<{ kind: "pinned" }>;

export type ResultResourceState = "staging" | "published" | "purged";

export interface ResultResourceCreateInput {
  readonly resourceId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly chunks: AsyncIterable<Uint8Array>;
  readonly declaredBytes?: number;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly idempotencyKey: string;
}

export interface HostResultResourceSourceInput {
  readonly resourceId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly sourceRef: OpaqueFileRef;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly declaredBytes?: number;
  readonly maxBytes: number;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly retention: ResultResourceRetention;
  readonly idempotencyKey: string;
}

export interface HostResultResourceBatchInput {
  readonly items: readonly HostResultResourceSourceInput[];
  readonly maxTotalBytes: number;
  readonly atomicPublish: true;
  readonly signal?: AbortSignal;
  readonly batchIdempotencyKey: string;
}

export interface ResultResourceRegenerateInput extends Omit<ResultResourceCreateInput, "resourceId" | "lineage" | "producedByAttemptRef"> {
  readonly sourceRef: ExactRef<"result-resource">;
  readonly expectedRevision: number;
  /** 必须是具有独立 dispatch fence、且未生成 sourceRef 的新 Attempt。 */
  readonly regenerationAttemptRef: ExactRef<"attempt">;
  readonly additionalLineage?: readonly ExactRef<"result-resource">[];
}

export interface ResultResourceListInput {
  readonly sessionRef: ExactRef<"session">;
  readonly kinds?: readonly ResultResourceSnapshot["kind"][];
  readonly retentionKinds?: readonly ResultResourceRetention["kind"][];
  readonly limit: number;
  readonly cursor?: string;
}

export interface ResultResourceApi {
  create(input: ResultResourceCreateInput): Promise<ResultResourceSnapshot>;
  intakeFromHost(input: HostResultResourceBatchInput): Promise<Readonly<{
    snapshots: readonly ResultResourceSnapshot[];
    receiptRef: ExactRef<"resource-intake-receipt">;
    totalBytes: number;
    replayed: boolean;
  }>>;
  regenerate(input: ResultResourceRegenerateInput): Promise<ResultResourceSnapshot>;
  get(ref: ExactRef<"result-resource">): Promise<ResultResourceSnapshot>;
  list(input: ResultResourceListInput): Promise<StablePage<ResultResourceSnapshot>>;
  read(input: Readonly<{
    ref: ExactRef<"result-resource">;
    range?: Readonly<{ offset: number; length: number }>;
  }>): AsyncIterable<Uint8Array>;
  setRetention(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRevision: number;
    retention: ResultResourceRetention;
    idempotencyKey: string;
  }>): Promise<ResultResourceSnapshot>;
  purge(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ResultResourcePurgeReceipt>;
  gc(input: Readonly<{
    expiresBeforeMs: number;
    limit: number;
    leaseFence: bigint;
  }>): Promise<ResultResourceGcReceipt>;
}

/** `OpaqueFileRef` 与 native inspect/direct-to-staging stream Port 由 CTR-ITEM-13-013 唯一拥有。ITEM-04 只给它一次性 opaque staging sink capability，并拥有 batch orchestration、manifest-set validation/publish 与 orphan/GC。App/public facade 永远拿不到 staging ref、Port 或 byte stream。 */

export interface ResultResourceSnapshot {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: "published";
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: string;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface ResultResourcePurgeReceipt {
  readonly ref: ExactRef<"result-resource">;
  readonly keyDestroyed: boolean;
  readonly cleanup: "pending" | "complete";
}

export interface ResultResourceGcReceipt {
  readonly inspected: number;
  readonly purged: number;
  readonly skippedInUse: number;
  readonly cleanupPending: number;
  readonly unpublishedOrphansPurged: number;
  readonly nextCursor?: string;
}

export interface RecoveryClassifier {
  classify(input: Readonly<{
    operation: OperationSnapshot;
    attempts: readonly AttemptSnapshot[];
    evidenceRefs: readonly string[];
    hostManifestDigest: string;
  }>): Promise<Readonly<{
    decision: "resumable" | "terminal_local" | "reconciliation_required";
    reasonCodes: readonly string[];
  }>>;
}

export type RecoveryStatusKind = "idle" | "running" | "attention_required" | "degraded";

export interface RecoveryStatusItem {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly decision: "resumable" | "terminal_local" | "reconciliation_required";
  readonly reasonCodes: readonly string[];
}

export interface RecoveryStatusSnapshot {
  readonly scope: Readonly<{ kind: "runtime" } | { kind: "session"; sessionRef: ExactRef<"session"> }>;
  readonly status: RecoveryStatusKind;
  readonly runningOperationCount: number;
  readonly reconciliationRequiredCount: number;
  readonly cleanupPendingCount: number;
  readonly items: readonly RecoveryStatusItem[];
  readonly truncated: boolean;
  readonly checkedAtMs: number;
  readonly evidenceDigest: string;
}

export interface RecoveryStatusApi {
  inspect(input: Readonly<{
    scope: Readonly<{ kind: "runtime" } | { kind: "session"; sessionRef: ExactRef<"session"> }>;
    itemLimit: number;
  }>): Promise<RecoveryStatusSnapshot>;
}
```

```ts
export interface SessionOperationError extends Error {
  readonly code:
    | "SESSION_NOT_FOUND" | "SESSION_ARCHIVED" | "SESSION_PURGING" | "REVISION_CONFLICT"
    | "SESSION_PURGE_PREVIEW_STALE" | "SESSION_REPLAY_RANGE_INVALID"
    | "PURGE_UNCERTAIN" | "OPERATION_NOT_FOUND" | "INVALID_TRANSITION"
    | "IDEMPOTENCY_CONFLICT" | "RECONCILIATION_REQUIRED" | "LEASE_LOST"
    | "EVENT_SEQUENCE_CONFLICT" | "EVENT_INVALID" | "CURSOR_INVALID" | "EVENT_GAP"
    | "SUBSCRIPTION_OVERFLOW" | "SUBSCRIPTION_CANCELLED" | "RESOURCE_INVALID"
    | "RESOURCE_NOT_FOUND" | "RESOURCE_INTEGRITY_FAILED" | "RESOURCE_EXPIRED"
    | "RANGE_INVALID" | "RESOURCE_IN_USE" | "RESOURCE_REGENERATION_ATTEMPT_INVALID" | "GC_LEASE_LOST"
    | "RESOURCE_SOURCE_INVALID" | "RESOURCE_SOURCE_REPLACED" | "RESOURCE_SOURCE_DENIED"
    | "RESOURCE_TOO_LARGE" | "RESOURCE_BATCH_TOO_LARGE" | "RESOURCE_INTAKE_CANCELLED"
    | "RESOURCE_INTAKE_RECONCILIATION_REQUIRED"
    | "RECOVERY_EVIDENCE_CORRUPT" | "RECOVERY_CAPABILITY_MISSING"
    | "OPERATION_NOT_TERMINAL" | "RETRY_NOT_SAFE" | "PROJECTION_CURSOR_INVALID";
  readonly retry: "never" | "same_input" | "new_operation" | "after_reconcile";
  readonly recovery: "fix_input" | "refresh_ref" | "retry_as_new" | "reconcile" | "repair_storage";
  readonly sessionRef?: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly resourceRef?: ExactRef<"result-resource">;
  readonly lastDeliveredCursor?: EventCursor;
  readonly causeRef?: string;
}
```

Owner 由 Runtime 注入。Consumers 不能持有 repository/writer，只能获得 `OperationCommandPort` 的窄 capability 或 public handle。

## Exact transition table

| Entity | From | Command | To | 额外条件 |
|---|---|---|---|---|
| Operation | prepared | begin first Attempt | running | Attempt prepared 已 durable |
| Operation | prepared | cancel | cancelled | 零 dispatch |
| Operation | prepared | fail validation | failed | 零 dispatch |
| Operation | running | settle success/final failure/cancel | completed/failed/cancelled | terminal receipt 与 Attempt 同事务 |
| Operation | running | mark unknown | reconciliation_required | 已 dispatch 且结果不可证明 |
| Operation | reconciliation_required | reconcile receipt | completed/failed/cancelled | 人工/Host evidence exact digest |
| Operation | completed/failed/cancelled | replay | unchanged | 零新 Attempt/外部调用 |
| Operation | failed/cancelled | retryAsNewOperation | unchanged；返回新 prepared Operation | 新 id/key，`retryOf` 指向旧 Operation |
| Attempt | prepared | dispatch fence | dispatched | fence/lease/inputs frozen |
| Attempt | prepared | cancel | cancelled | 零 dispatch |
| Attempt | dispatched | first content frame | receiving | event append 成功 |
| Attempt | dispatched/receiving | settle | committed/failed/cancelled | 一次 terminal receipt |
| Attempt | dispatched/receiving | lose result evidence | unknown | 不可自动重放 |
| Attempt | unknown | reconcile receipt | committed/failed/cancelled | exact external/Host receipt |

所有未列 transition 返回 `INVALID_TRANSITION`；terminal entity 不被覆盖。

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-04-001 | `runtime.sessions` core | typed create/get/list、active↔archived restore、preview+purge；mutation 带 key+expectedRevision；返回 immutable snapshots/pages/receipts。title/tags/favorite mutation/filter 只由 P1 CTR-ITEM-04-012 扩展 | `SESSION_NOT_FOUND`、`SESSION_ARCHIVED`、`SESSION_PURGING`、`REVISION_CONFLICT`、`PURGE_UNCERTAIN` | Memory repo；App/Function/Agent/ITEM-27 | Session core schema 1；SemVer |
| CTR-ITEM-04-002 | Operation command/query | kind + canonical input fingerprint + session ref + key；上面 exact methods | `OPERATION_NOT_FOUND`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`LEASE_LOST` | deterministic driver；Model/Function/Agent/Effect | operation/attempt schema 1 |
| CTR-ITEM-04-003 | canonical event writer/reader | stream ref、expected next sequence、typed safe payload；返回 receipt/page | `EVENT_SEQUENCE_CONFLICT`、`EVENT_INVALID`、`CURSOR_INVALID`、`EVENT_GAP` | memory journal；all producers/ITEM-24 reader | event envelope 1；payload independently versioned |
| CTR-ITEM-04-004 | event subscription/backpressure | filters + cursor + `bufferLimit ∈ [1, 256]` + abort；返回 ordered stream | `CURSOR_INVALID`、`EVENT_GAP`、`SUBSCRIPTION_OVERFLOW`、`SUBSCRIPTION_CANCELLED` | scripted slow subscriber；UI/diagnostics | cursor schema 1；buffer semantics breaking |
| CTR-ITEM-04-005 | ResultResource create/read/regenerate | metadata、async chunks、lineage、retention、key；regenerate 另需 source CAS + distinct new Attempt fence；exact ref/range；返回 immutable ref/metadata/bounded stream/receipt | `RESOURCE_INVALID`、`RESOURCE_NOT_FOUND`、`RESOURCE_INTEGRITY_FAILED`、`RESOURCE_EXPIRED`、`RESOURCE_REGENERATION_ATTEMPT_INVALID`、`RANGE_INVALID` | corruptible chunk store；Model/Function/Agent/Artifact/ITEM-27 | manifest/chunk format 1 |
| CTR-ITEM-04-006 | ResultResource retention/purge/GC | expectedRevision + key 或 bounded GC query + lease；返回 key-first purge/cleanup report | `RESOURCE_IN_USE`、`REVISION_CONFLICT`、`PURGE_UNCERTAIN`、`GC_LEASE_LOST` | deterministic GC；Session purge/retention | purge ledger 1 |
| CTR-ITEM-04-007 | Recovery classifier / safe status snapshot | nonterminal snapshots、fences、Host/effect receipts、manifest + Runtime/Session scope and `itemLimit ∈ [0,64]`；返回 closed decision 或 bounded `idle/running/attention_required/degraded` snapshot | `RECOVERY_EVIDENCE_CORRUPT`、`RECOVERY_CAPABILITY_MISSING` | scenario builder；startup/native App status composition | decision/status schema 1；no status-bar DTO |
| CTR-ITEM-04-008 | Public retry linkage | exact failed/cancelled Operation + new key + allowed override digest；返回 new prepared Operation with `retryOf`，old unchanged | `OPERATION_NOT_TERMINAL`、`RETRY_NOT_SAFE`、`IDEMPOTENCY_CONFLICT` | operation fixture；Function/App recovery | linkage schema 1 |
| CTR-ITEM-04-009 | Event read-only projection port | ITEM-24 receives `read/subscribe` capability without append token；返回 same event page/stream，no writer | `PROJECTION_CURSOR_INVALID` maps from cursor error | projection fake；ITEM-24 only | follows CTR-ITEM-04-003 and CTR-ITEM-04-004 |
| CTR-ITEM-04-010 | Session directory / archive restore / purge preview（P0） | owner-bound safe directory query + stable cursor + active↔archived restore；preview digest required by key-first purge；P0 不实现 tags/favorite filter 或 metadata mutation | `SESSION_NOT_FOUND`、`REVISION_CONFLICT`、`CURSOR_INVALID`、`SESSION_PURGE_PREVIEW_STALE`、`PURGE_UNCERTAIN` | directory/recycle fixture；native App shell/ITEM-27/30 | directory/preview schema 1；P0；no product view state |
| CTR-ITEM-04-011 | read-only Session replay（P1） | exact Session ref + optional through/range cursors；返回 immutable complete/partial projection 与 canonical events | `SESSION_NOT_FOUND`、`CURSOR_INVALID`、`EVENT_GAP`、`SESSION_REPLAY_RANGE_INVALID` | frozen journal projector；history/export/ITEM-30 | replay projection schema 1；P1 independent release gate；zero write capability |
| CTR-ITEM-04-012 | Session metadata / tags / favorite（P1） | exact Session ref + expected revision + normalized title/tags/favorite mutation；directory filters bind owner/query/sort/revision | `SESSION_NOT_FOUND`、`REVISION_CONFLICT`、`CURSOR_INVALID`、`SESSION_METADATA_INVALID`、`IDEMPOTENCY_CONFLICT` | Nexus metadata/favorite fixture；native App/ITEM-27/30 | metadata/filter schema 1；P1 independent release gate；no view state |
| CTR-ITEM-04-013 | verified remote projection import use-case（P2） | ITEM-26 SyncPort pull staging ref、remote cursor/base revision、content digests、source device/attestation、owner/schema envelope、idempotency key；validate 后经 ITEM-04 application service append/import | `SYNC_IMPORT_UNAVAILABLE`、`SYNC_IMPORT_OWNER_MISMATCH`、`SYNC_IMPORT_SCHEMA_UNSUPPORTED`、`SYNC_IMPORT_DIGEST_INVALID`、`SYNC_IMPORT_BASE_CONFLICT`、`SYNC_IMPORT_RECONCILIATION_REQUIRED` | synthetic sync staging fake；ITEM-26 only | import schema 1；P2；not public in V1；ITEM-04 remains sole local journal writer |
| CTR-ITEM-04-014 | Host-side ResultResource streaming intake（P0） | consume CTR-ITEM-13-013；`1..32` Host-issued `OpaqueFileRef` + per-item/total byte caps + exact Session/retention/lineage/key；native Host inspect→direct staging stream→digest/identity recheck→atomic manifest-set publish | `RESOURCE_SOURCE_INVALID`、`RESOURCE_SOURCE_REPLACED`、`RESOURCE_SOURCE_DENIED`、`RESOURCE_TOO_LARGE`、`RESOURCE_BATCH_TOO_LARGE`、`RESOURCE_INTAKE_CANCELLED`、`RESOURCE_INTAKE_RECONCILIATION_REQUIRED` | bounded native stream fake + real Tauri files；Pocket Museum/Collision/Flyleaf source | intake protocol 1；M-07/REL-03/REL-06；no WebView bytes；ITEM-13 owns source Port |

## Event、resource 与 limits

- `CanonicalEvent` fields fixed：`eventId`、`streamRef`、`sequence: bigint`（starts 1）、`occurredAtMs`、`kind`、`operationRef?`、`attemptRef?`、`safePayload`、`payloadSchemaVersion`、`prevDigest`、`digest`。
- cursor binds owner、stream/filter digest、last sequence、journal generation；opaque to consumer。Reconnect uses `after` semantics and never duplicates sequence.
- subscriber memory bounded by first of 256 queued events or 1 MiB encoded safe payload。Overflow terminates subscriber with last-delivered cursor; producer/journal continue.
- event safe payload max 16 KiB encoded；正文/binary/raw model/tool frame forbidden，使用 exact ResultResource ref。
- ResultResource chunk size 256 KiB；single range response max 4 MiB；resource manifest max 64 KiB；resource size cap comes from caller policy and cannot exceed Host capability。
- Host intake batch 固定 `items 1..32`；每项 `maxBytes 1MiB..512MiB`，`maxTotalBytes 1MiB..2GiB` 且不得超过 Host capability/Policy 的更窄值。Host 必须逐 256 KiB chunk 更新累计计数并在越限前停止；public/JS heap/IPC 从不出现 file bytes、绝对路径或 native handle。inspect 与每次 read/commit 都复验 source identity/owner/grant；replacement、grant revoke、MIME/size drift 全批 publish=0。
- `atomicPublish: true` 表示所有 source 都先进入不可见 staging；只有每项 complete、digest/identity/declared size/lineage/owner 全部通过时一个 manifest-set transaction 发布全部 resources。任一失败/取消/unknown 时公开 snapshot count=0；complete staging 也只成为 fenced orphan，按 CTR-ITEM-04-006 GC。Host stream dispatch 后 receipt unknown 不自动重读 source，进入 reconciliation。
- resource create publishes manifest only after all chunk digests and lineage are durable。Published resource immutable；regeneration requires a distinct new Attempt whose dispatch fence is already durable, then creates a new revision with source-first lineage。
- ResultResource `get/list/regenerate` 只按 exact ref 或 owner-bound Session directory 访问；regenerate 要求 CAS 并生成新 revision，staging orphan 只能由 fenced GC 清除，不能出现在 public list。
- regenerate 的 lineage 第一项必须是 `sourceRef`；其余 `additionalLineage` 保持 caller 顺序并去重。`regenerationAttemptRef` 必须同 owner/Session、不同于 source producer Attempt，且处于合法 dispatched/receiving fence；CAS/Attempt 校验失败不发布 manifest；旧 revision 永久不被覆盖。
- Session title 最大 256 UTF-8 bytes；tags 经 NFC normalize、去重、按 code point 排序，最多 32 个且每个最大 64 bytes；favorite 默认 false。三者均受同一 expectedRevision/CAS 保护，directory filter/cursor 绑定规范化后的 tags/favorite。
- Session directory 只含安全元数据、计数和 exact refs；不含 transcript、prompt、Nexus view filter/Card/Tab。Purge preview digest 绑定 Session revision、影响集与 expiry，purge 不接受过期/漂移 preview；`setArchiveState(targetState="active")` 是 archived Session 的 restore，purging/purged 永不可 restore。
- Session directory cursor 绑定 owner、filters、sort、snapshot window 与末项 `(lastActivityAtMs, sessionId, revision)`；active/archive 都使用 CAS，purging/purged 不可 restore。
- read-only Session projection 只能从 canonical journal 和 immutable terminal receipts 重建；`through` 为 inclusive、`after` 为 exclusive；`partial` 保留 reliable prefix + gap refs，所有 replay 方法都没有 mutation/Provider/Tool capability。
- `RecoveryStatusApi` 只投影现有 Session/Operation/Attempt/cleanup receipts；`degraded` 表示能力/evidence 不完整，`attention_required` 表示至少一个 reconciliation item。它无恢复执行权，App 的 status bar 只能消费 snapshot 后调用现有显式 reconcile/retry/reauth 流程。
- NX-DLG-005 draft、NX-DLG-006 split view 与 status-bar layout 是 App/UI object，不进入 SDK；App 可用 ITEM-27 typed AppData/view profile + Session snapshot/readonly replay/recovery status 构建这些体验。排除 UI DTO 不等于丢弃底层持久化、回放或恢复能力。
- ITEM-24 telemetry/audit projection may lag/fail/rebuild; it cannot change canonical sequence, block business commit, append a replacement event or mint cursors。
- ITEM-26 SyncPort 只能把 pull 结果写入 content-addressed staging；只有 CTR-ITEM-04-013 能在 owner/schema/digest/base/conflict 全部验证后，通过现有 journal/application commands 导入为新的 local canonical facts。Sync adapter 不得直接写 Session/Event/Resource repository、伪造原 sequence 或建立第二 local truth；unknown import 只读 local receipt 对账，不重复 pull/push/import。
- `SessionOperationError.code`、Session/Operation/Attempt state、event cursor/envelope 与 resource manifest version 都是 closed public discriminant；新增成员为 additive minor，改变 transition、cursor 或 terminal 语义是 breaking review。
