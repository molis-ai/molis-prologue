# ITEM-29 Session Delivery Contract

Contract version：`1.0.0-draft.2`。公开入口为 `@prologue/sdk/delivery` 与 `runtime.deliveries`。

## 公共类型

```ts
export type DeliveryKind =
  | "notify"
  | "request"
  | "response"
  | "handoff"
  | "status"
  | "cancel_request"
  | "inject_items";

export type DeliveryState =
  | "queued"
  | "dispatching"
  | "delivered"
  | "accepted"
  | "rejected"
  | "responded"
  | "expired"
  | "cancelled"
  | "reconciliation_required";

export type DeliveryEndpoint =
  | { readonly kind: "session"; readonly ref: ExactRef<"session"> } // leftover 钉；P0 Domain validateDeliveryEndpointV1
  | {
      readonly kind: "agent-run";
      readonly ref: ExactRef<"agent-run">;
      readonly sessionRef: ExactRef<"session">;
    }; // leftover 钉 ExactRef 三键；未知 kind DELIVERY_INVALID；坏 ref DELIVERY_REF_INVALID

export type DeliveryBody =
  | {
      readonly kind: "inline";
      readonly mediaType: "text/plain" | "application/json";
      readonly text: string;
    }
  | { readonly kind: "resource"; readonly ref: ResultResourceRef };

export interface DeliveryContext {
  readonly operationRefs?: readonly ExactRef<"operation">[];
  readonly resultResourceRefs?: readonly ResultResourceRef[];
  readonly taskBoardRefs?: readonly ExactRef<"task-board">[];
  readonly labels?: Readonly<Record<string, string>>; // leftover 钉最多 16 项；key UTF-8 1..64；value UTF-8 1..256；无 NUL / unpaired surrogate；JOIN+context nested labels 信封 P0 Domain validateDeliveryEnvelopeContextV1
}

export type DeliveryInjectionItem =
  | { readonly kind: "text"; readonly text: string; readonly provenanceCode: string; readonly instructionRole: "data" }
  | { readonly kind: "resource"; readonly ref: ResultResourceRef; readonly provenanceCode: string; readonly instructionRole: "data" };

export interface DeliveryEnvelopeBase {
  readonly schemaVersion: 1; // leftover 钉恰好数字 1；字符串 "1" 非法；envelope 核心信封 P0 Domain validateDeliveryEnvelopeCoreV1：闭集恰好 { schemaVersion, deliveryRef, owner, source, recipient, correlationId }。必须抽出 { endpoint: source } 与 { endpoint: recipient } 调用 validateDeliveryEndpointV1，不得把 owner/hopCount 喂给 ENDPOINT
  readonly deliveryRef: ExactRef<"delivery">; // leftover 钉闭集 { kind, id, revision }；kind==="delivery"
  readonly owner: OwnerScope; // leftover 钉闭集 { appId, ownerSubjectId } identity UTF-8 1..256；不是 ExactRef。本刀只验形状，不做 Runtime 派生/跨 owner service 校验
  readonly source: DeliveryEndpoint;
  readonly recipient: DeliveryEndpoint;
  readonly correlationId: string; // leftover 钉 identity UTF-8 1..256
  readonly replyTo?: ExactRef<"delivery">; // leftover 钉三键 kind==="delivery"；envelope replyTo 信封 P0 Domain validateDeliveryEnvelopeLinkV1：闭集恰好 { schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo }。必须抽出 TTL 八键调用 validateDeliveryEnvelopeTtlV1，不得把 replyTo 喂给 TTL。禁止独立 { replyTo }。禁止缺 replyTo 缺省退回 TTL。parentDeliveryRef extra
  readonly parentDeliveryRef?: ExactRef<"delivery">; // leftover 钉三键 kind==="delivery"；TTL+parentDeliveryRef 兄弟信封 P0 Domain validateDeliveryEnvelopeParentV1：闭集恰好 TTL 八键 + parentDeliveryRef。必须抽出 TTL 八键调用 validateDeliveryEnvelopeTtlV1，不得把 parentDeliveryRef 喂给 TTL。禁止独立 { parentDeliveryRef }。禁止缺 parentDeliveryRef 缺省退回 TTL。禁止抽出 LINK。replyTo extra。LINK+parentDeliveryRef 信封 P0 Domain validateDeliveryEnvelopeJoinV1：闭集恰好 LINK 九键 + parentDeliveryRef。JOIN 抽出 LINK，不是 wrapping PARENT leftover-pin replyTo。必须抽出 LINK 九键调用 validateDeliveryEnvelopeLinkV1，不得把 parentDeliveryRef 喂给 LINK。禁止独立 { parentDeliveryRef }。禁止抽出 PARENT。禁止 wrapping SEAL leftover-pin parentDeliveryRef。禁止 dual-required。缺 parentDeliveryRef 不得退回 LINK。hopCount extra
  readonly context: DeliveryContext; // leftover 钉闭集恰好 { labels }；nested labels leftover 钉最多 16 项，key UTF-8 1..64 / value UTF-8 1..256，无 NUL / unpaired surrogate；envelope JOIN+context 信封 P0 Domain validateDeliveryEnvelopeContextV1：闭集恰好 JOIN 十键 + context。必须抽出 JOIN 十键调用 validateDeliveryEnvelopeJoinV1，不得把 context 喂给 JOIN。禁止独立 { context }。禁止缺 context 退回 JOIN。禁止 leftover 钉 hopCount。operationRefs / resultResourceRefs / taskBoardRefs extra。persist extra。不算 digest。001-CORE extra
  readonly createdAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date。envelope createdAt 信封 P0 Domain validateDeliveryEnvelopeTimeV1：闭集恰好 { schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt }。必须抽出 CORE 六键调用 validateDeliveryEnvelopeCoreV1，不得把 createdAt 喂给 CORE
  readonly expiresAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date。envelope expiresAt 信封 P0 Domain validateDeliveryEnvelopeTtlV1：闭集恰好 { schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt }。必须抽出 TIME 七键调用 validateDeliveryEnvelopeTimeV1，不得把 expiresAt 喂给 TIME。不解 Date 先后比较，不发明 DELIVERY_TTL_INVALID
  readonly hopCount: number; // 001-CORE extra；caller 不得提交；派生仍归 service
}

export type DeliveryEnvelope = DeliveryEnvelopeBase &
  (
    | {
        readonly kind: Exclude<DeliveryKind, "inject_items">;
        readonly body: DeliveryBody;
        readonly injectedItems?: never;
      }
    | {
        readonly kind: "inject_items";
        readonly body?: never;
        readonly injectedItems: readonly DeliveryInjectionItem[]; // runtime validator enforces 1..64
      }
  ); // envelope draft Domain validateDeliveryEnvelopeDraftV1：根允许 CORE 六键 + kind + body + injectedItems。必须抽出 CORE 六键调用 validateDeliveryEnvelopeCoreV1，抽出 { kind, body? injectedItems? } 调用 validateDeliveryEnvelopeShapeV1，不得把 kind/body 喂给 CORE，不得把 owner 喂给 001-A。hopCount / createdAt / context / labels extra。timed shape Domain validateDeliveryEnvelopeSealV1：根允许 TTL 八键 + kind + body + injectedItems。必须抽出 TTL 八键调用 validateDeliveryEnvelopeTtlV1，抽出 { kind, body? injectedItems? } 调用 validateDeliveryEnvelopeShapeV1，不得把 kind/body 喂给 TTL，不得把 TTL 八键喂给 001-A。禁止调用 ENVELOPE。hopCount / context extra

export interface DeliverySnapshot {
  readonly envelope: DeliveryEnvelope; // snapshot 核心信封 P0 Domain validateDeliverySnapshotCoreV1：闭集恰好 { envelope, state, revision }。必须抽出 envelope 调用 validateDeliveryEnvelopeDraftV1，不得把 state/revision 喂给 ENVELOPE。timed snapshot Domain validateDeliverySnapshotTimedV1：闭集恰好 { envelope, state, revision }。必须抽出 envelope 调用 validateDeliveryEnvelopeSealV1，抽出 SNAPSHOT 三键时 envelope 只含 ENVELOPE 子集（不含 createdAt/expiresAt）。禁止调用 ENVELOPE。dispatchAttempt extra
  readonly state: DeliveryState; // leftover 钉 queued|dispatching|delivered|accepted|rejected|responded|expired|cancelled|reconciliation_required；未知字面 DELIVERY_INVALID。不另建 classifyDeliveryStateV1
  readonly revision: number; // leftover 钉整数 1..2147483647 非 -0
  readonly dispatchAttempt: number; // leftover 钉整数 0..2147483647 非 -0（0 合法）；timed snapshot dispatchAttempt 信封 P0 Domain validateDeliverySnapshotAttemptV1：闭集恰好 { envelope, state, revision, dispatchAttempt }。必须抽出 SPAN 三键调用 validateDeliverySnapshotTimedV1，不得把 dispatchAttempt 喂给 SPAN。禁止独立 { dispatchAttempt }。禁止抽出 TERM/REPLY。缺 dispatchAttempt 不得退回 SPAN。terminalReceiptRef leftover 已由 001-CLAIM 领取。responseRef extra 仍为本刀 extra；wrapping leftover 已由 001-TIE 领取
  readonly terminalReceiptRef?: ExactRef<"delivery-receipt">; // leftover 钉三键 kind==="delivery-receipt"；timed snapshot terminalReceiptRef 信封 P0 Domain validateDeliverySnapshotTerminalV1：闭集恰好 { envelope, state, revision, terminalReceiptRef }。必须抽出 SPAN 三键调用 validateDeliverySnapshotTimedV1，不得把 terminalReceiptRef 喂给 SPAN。禁止独立 { terminalReceiptRef }。禁止缺 terminalReceiptRef 缺省退回 SPAN。dispatchAttempt extra。responseRef leftover 已由 001-ACK 领取。ATTEMPT+terminal 信封 P0 Domain validateDeliverySnapshotClaimV1：闭集恰好 ATTEMPT 四键 + terminalReceiptRef。必须抽出 ATTEMPT 四键。禁止独立 { terminalReceiptRef }。禁止抽出 TERM/REPLY/SPAN。缺 terminalReceiptRef 不得退回 ATTEMPT。禁止 leftover 钉 hopCount。禁止 wrapping ATTEMPT leftover-pin terminalReceiptRef 重冻 CLAIM
  readonly responseRef?: ExactRef<"delivery">; // leftover 钉三键 kind==="delivery"；timed snapshot responseRef 信封 P0 Domain validateDeliverySnapshotReplyV1：闭集恰好 { envelope, state, revision, terminalReceiptRef, responseRef }。必须抽出 TERM 四键调用 validateDeliverySnapshotTerminalV1，不得把 responseRef 喂给 TERM。禁止独立 { responseRef }。禁止缺 responseRef 缺省退回 TERM。dispatchAttempt extra。CLAIM+response 信封 P0 Domain validateDeliverySnapshotAckV1：闭集恰好 CLAIM 五键 + responseRef。必须抽出 CLAIM 五键。禁止独立 { responseRef }。禁止抽出 REPLY/TERM/ATTEMPT。缺 responseRef 不得退回 CLAIM。禁止 leftover 钉 hopCount。ATTEMPT+response 信封 P0 Domain validateDeliverySnapshotTieV1：闭集恰好 ATTEMPT 四键 + responseRef。REPLY 已 leftover 钉 TERM+responseRef 兄弟信封；TIE 抽出 ATTEMPT，不是 wrapping REPLY leftover-pin dispatchAttempt。不是 wrapping CLAIM leftover-pin responseRef（ACK 另一闭集，不得重冻 ACK）。必须抽出 ATTEMPT 四键调用 validateDeliverySnapshotAttemptV1，不得把 responseRef 喂给 ATTEMPT。禁止独立 { responseRef }。禁止抽出 ACK/CLAIM/REPLY/TERM/SPAN。禁止 wrapping ATTEMPT leftover-pin terminalReceiptRef。禁止 wrapping CLAIM leftover-pin responseRef。禁止 wrapping PARENT leftover-pin replyTo。禁止 wrapping ACK leftover-pin hopCount。禁止 wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist。禁止 dual-required。缺 responseRef 不得退回 ATTEMPT。terminalReceiptRef extra。禁止 leftover 钉 hopCount / digest / Date / persist / context / labels
}

export interface DeliveryMutationReceipt {
  readonly schemaVersion: 1; // leftover 钉恰好数字 1；字符串 "1" 非法；mutation receipt 信封 P0 Domain validateDeliveryMutationReceiptCoreV1：闭集恰好 { schemaVersion, snapshot, replayed }。必须抽出 SNAPSHOT 三键调用 validateDeliverySnapshotCoreV1，不得把 schemaVersion/replayed 喂给 SNAPSHOT。timed mutation receipt Domain validateDeliveryMutationReceiptTimedV1：闭集恰好 { schemaVersion, snapshot, replayed }。必须抽出 snapshot 调用 validateDeliverySnapshotTimedV1，抽出 MUTATION 三键时 snapshot 只含 SNAPSHOT 子集（envelope 为 ENVELOPE 子集，不含 createdAt/expiresAt）。禁止调用 SNAPSHOT/ENVELOPE/SEAL。commandFingerprint extra
  readonly commandFingerprint: string; // 001-MUTATION extra；公式未钉，禁止发明 digest
  readonly beforeRevision?: number; // leftover 钉整数 1..2147483647 非 -0；timed mutation receipt CAS 信封 P0 Domain validateDeliveryMutationReceiptCasV1：闭集恰好 { schemaVersion, snapshot, replayed, beforeRevision }。必须抽出 APPLY 三键调用 validateDeliveryMutationReceiptTimedV1，不得把 beforeRevision 喂给 APPLY。禁止独立 { beforeRevision }。禁止缺 beforeRevision 缺省退回 APPLY。commandFingerprint extra
  readonly snapshot: DeliverySnapshot; // 必须抽出 SNAPSHOT 三键；dispatchAttempt / terminalReceiptRef extra
  readonly replayed: boolean; // leftover 钉 typeof boolean；0/1/"true" 非法
  readonly eventRefs: readonly ExactRef<"event">[]; // 001-MUTATION extra；数组长度未钉
}

export interface DeliveryCommandMeta {
  readonly idempotencyKey: string;
  readonly expectedRevision?: number;
  readonly abortSignal?: AbortSignal;
}

export interface DeliveryQuery {
  readonly recipient?: DeliveryEndpoint;
  readonly source?: DeliveryEndpoint;
  readonly states?: readonly DeliveryState[];
  readonly kinds?: readonly DeliveryKind[];
  readonly correlationId?: string;
  readonly cursor?: string;
  readonly limit: number;
}
```

`inline.text` 的 UTF-8 大小上限为 16 KiB，`labels` 最多 16 项且 key/value 各不超过 64/256 bytes；超过界限必须改用 `ResultResourceRef`，不得截断后伪装为完整正文。普通种类必须有 `body` 且不得有 `injectedItems`；`inject_items` 必须有 1..64 个 `injectedItems` 且不得有 `body`，只能经 `injectItems` 创建。`expiresAt` 必须晚于 `createdAt` 且不超过 policy ceiling。caller 不能直接提交 `hopCount`：无 parent 的 root delivery 为 `0`；有 `parentDeliveryRef` 时 service 校验 exact parent、owner/source lineage 后设为 `parent.hopCount + 1`。默认最大 hop 为 8、batch fan-out 为 32；policy 可以收紧。超过 ceiling 或 lineage 中重复出现相同 source→recipient edge 时 dispatch 前拒绝。response 的 reply-to 关联不增加 delegation hop。

## 公共 facade

```ts
export interface DeliveryService {
  enqueue(input: {
    kind: Exclude<DeliveryKind, "response" | "cancel_request" | "inject_items">;
    source: DeliveryEndpoint;
    recipient: DeliveryEndpoint;
    correlationId?: string;
    body: DeliveryBody;
    context?: DeliveryContext;
    parentDeliveryRef?: ExactRef<"delivery">;
    ttlMs: number;
    meta: DeliveryCommandMeta;
  }): Promise<DeliveryMutationReceipt>;

  enqueueBatch(input: {
    kind: "notify" | "status";
    source: DeliveryEndpoint;
    recipients: readonly DeliveryEndpoint[];
    body: DeliveryBody;
    context?: DeliveryContext;
    parentDeliveryRef?: ExactRef<"delivery">;
    ttlMs: number;
    batchIdempotencyKey: string;
    abortSignal?: AbortSignal;
  }): Promise<{
    readonly batchFingerprint: string;
    readonly receipts: readonly DeliveryMutationReceipt[];
    readonly replayed: boolean;
  }>;

  injectItems(input: {
    source: DeliveryEndpoint;
    recipient: DeliveryEndpoint;
    items: readonly DeliveryInjectionItem[]; // 1..64
    correlationId?: string;
    ttlMs: number;
    meta: DeliveryCommandMeta;
  }): Promise<DeliveryMutationReceipt>;

  accept(input: {
    deliveryRef: ExactRef<"delivery">;
    recipient: DeliveryEndpoint;
    meta: DeliveryCommandMeta;
  }): Promise<DeliveryMutationReceipt>;

  reject(input: {
    deliveryRef: ExactRef<"delivery">;
    recipient: DeliveryEndpoint;
    reasonCode: string;
    meta: DeliveryCommandMeta;
  }): Promise<DeliveryMutationReceipt>;

  respond(input: {
    requestRef: ExactRef<"delivery">;
    responder: DeliveryEndpoint;
    body: DeliveryBody;
    context?: DeliveryContext;
    ttlMs: number;
    meta: DeliveryCommandMeta;
  }): Promise<{
    readonly request: DeliveryMutationReceipt;
    readonly response: DeliveryMutationReceipt;
  }>;

  cancelRequest(input: {
    requestRef: ExactRef<"delivery">;
    requester: DeliveryEndpoint;
    meta: DeliveryCommandMeta;
  }): Promise<DeliveryMutationReceipt>;

  get(ref: ExactRef<"delivery">): Promise<DeliverySnapshot>;
  list(query: DeliveryQuery): Promise<{
    readonly items: readonly DeliverySnapshot[];
    readonly nextCursor?: string;
  }>;
  subscribe(input: DeliveryQuery & {
    readonly bufferLimit: number;
    readonly abortSignal?: AbortSignal;
  }): AsyncIterable<DeliveryEvent>;
}
```

所有 `DeliveryService` command/query 的 `OwnerScope` 均由当前 Runtime identity 派生；public input 明确不存在 `owner/appId/ownerSubjectId/principalId/subjectId`。`DeliveryEnvelope.owner` 是只读安全投影，用于证明归属而非下一条命令的 authority。Application boundary 在验证 source/recipient/session/run 后创建 internal `ResolvedDeliveryCommand { owner, ... }`；repository/transport/policy 只接受该 resolved 形状，不能接受 public draft。

`respond` 是一个 repository transaction：创建 `kind: "response"`、交换 source/recipient、继承 correlationId、设置 `replyTo`，并把原 request/handoff 从 `accepted` 变为 `responded`。不存在“回复已建但原请求仍可再次回复”的成功状态。

## Port Contract

```ts
export interface DeliveryRepositoryPort {
  appendPrepared(input: PreparedDeliveryWrite): Promise<DeliveryMutationReceipt>;
  appendBatchPrepared(input: PreparedDeliveryBatchWrite):
    Promise<readonly DeliveryMutationReceipt[]>;
  compareAndAppend(input: DeliveryStateMutation): Promise<DeliveryMutationReceipt>;
  appendResponseAtomically(input: PreparedResponseWrite): Promise<{
    request: DeliveryMutationReceipt;
    response: DeliveryMutationReceipt;
  }>;
  claimDispatch(input: {
    deliveryRef: ExactRef<"delivery">;
    expectedRevision: number;
    leaseId: string;
    leaseExpiresAt: string;
  }): Promise<DeliverySnapshot>;
  get(ref: ExactRef<"delivery">): Promise<DeliverySnapshot | undefined>;
  list(query: DeliveryRepositoryQuery): Promise<DeliveryPage>;
  subscribe(query: DeliveryRepositorySubscriptionQuery): AsyncIterable<DeliveryJournalEntry>;
}

export interface DeliveryRepositoryQuery extends DeliveryQuery {
  readonly owner: OwnerScope;
}

export interface DeliveryRepositorySubscriptionQuery extends DeliveryRepositoryQuery {
  readonly bufferLimit: number;
  readonly abortSignal?: AbortSignal;
}

export interface DeliveryTransportPort {
  capabilities(): Promise<{
    readonly transportId: string;
    readonly scope: "local" | "remote";
    readonly durableDispatchReceipt: boolean;
    readonly maxEnvelopeBytes: number;
  }>;
  dispatch(input: {
    readonly envelope: DeliveryEnvelope;
    readonly attempt: number;
    readonly abortSignal?: AbortSignal;
  }): Promise<
    | { readonly kind: "delivered"; readonly transportReceiptRef: string }
    | { readonly kind: "rejected"; readonly reasonCode: string }
    | { readonly kind: "unknown"; readonly evidenceRef?: string }
  >;
}

export interface DeliveryPolicyPort {
  authorize(input: {
    readonly envelopeFingerprint: string;
    readonly owner: OwnerScope;
    readonly source: DeliveryEndpoint;
    readonly recipient: DeliveryEndpoint;
    readonly contextRefs: DeliveryContext;
  }): Promise<PolicyDecision>;
}

export interface SessionInjectionPort {
  commit(input: {
    deliveryRef: ExactRef<"delivery">;
    recipientSessionRef: ExactRef<"session">;
    items: readonly DeliveryInjectionItem[];
    idempotencyKey: string;
  }): Promise<ExactRef<"session-injection-receipt">>;
  status(deliveryRef: ExactRef<"delivery">): Promise<"absent" | "committed" | "unknown">;
}
```

Repository 是 Delivery state 的唯一 writer；transport 只能返回 receipt，不能改 journal。TaskBoard、Session 与 Agent services 通过各自 command surface 消费 delivery receipt，不得由 DeliveryRepository 代写。

## 合同表

| Contract ID | Surface | Input / output | Stable errors | Mock / consumer | Version |
|---|---|---|---|---|---|
| `CTR-ITEM-29-001` | envelope / validator | typed draft → immutable v1 envelope + canonical fingerprint | `DELIVERY_INVALID`、`DELIVERY_REF_INVALID`、`DELIVERY_PAYLOAD_TOO_LARGE`、`DELIVERY_TTL_INVALID`、`DELIVERY_HOP_LIMIT_EXCEEDED`、`DELIVERY_LOOP_DETECTED` | boundary fixture；所有 producer | envelope schema `1` |
| `CTR-ITEM-29-002` | `enqueue` | prepared input + idempotency → queued/delivered receipt | `DELIVERY_SOURCE_NOT_FOUND`、`DELIVERY_RECIPIENT_NOT_FOUND`、`DELIVERY_OWNER_MISMATCH`、`DELIVERY_POLICY_DENIED` | scripted sender；App / Agent | command schema `1` |
| `CTR-ITEM-29-003` | `enqueueBatch` | unique bounded recipients + batch key → stable ordered receipts | `DELIVERY_BATCH_INVALID`、`DELIVERY_BATCH_TOO_LARGE`、`IDEMPOTENCY_CONFLICT` | partial-failure repository；broadcast producer | batch schema `1` |
| `CTR-ITEM-29-004` | accept / reject | exact ref + recipient + CAS/idempotency → transition receipt | `DELIVERY_NOT_FOUND`、`DELIVERY_RECIPIENT_MISMATCH`、`DELIVERY_TRANSITION_INVALID`、`DELIVERY_REVISION_CONFLICT` | state-table driver；request consumer | command schema `1` |
| `CTR-ITEM-29-005` | respond | accepted request/handoff + body → atomic request/response receipts | `DELIVERY_NOT_RESPONDABLE`、`DELIVERY_ALREADY_RESPONDED`、`DELIVERY_RESPONSE_CONFLICT` | atomicity/crash fake；Agent continuation | response protocol `1` |
| `CTR-ITEM-29-006` | cancel / expire | exact request ref or virtual-clock sweep → terminal receipt | `DELIVERY_NOT_CANCELLABLE`、`DELIVERY_ALREADY_TERMINAL`、`DELIVERY_CANCEL_UNCERTAIN` | virtual clock/race driver；requester/runtime worker | lifecycle `1` |
| `CTR-ITEM-29-007` | repository journal | append/CAS/claim/atomic response → immutable journal receipts | `DELIVERY_JOURNAL_UNAVAILABLE`、`DELIVERY_JOURNAL_CORRUPT`、`DELIVERY_LEASE_LOST` | memory + crash/corrupt repository；application service | journal schema `1` |
| `CTR-ITEM-29-008` | transport / recovery | capability + dispatch → delivered/rejected/unknown | `DELIVERY_TRANSPORT_UNAVAILABLE`、`DELIVERY_TRANSPORT_UNSUPPORTED`、`DELIVERY_RECONCILIATION_REQUIRED` | local scripted transport；dispatcher/recovery | Port protocol `1` |
| `CTR-ITEM-29-009` | get/list/subscribe | owner-bound query/cursor/buffer → stable page/event stream | `DELIVERY_CURSOR_INVALID`、`DELIVERY_EVENT_GAP`、`DELIVERY_SUBSCRIPTION_OVERFLOW`、`DELIVERY_SUBSCRIPTION_CANCELLED` | deterministic journal stream；UI/harness | event envelope `1` |
| `CTR-ITEM-29-010` | policy / context | narrowed ref-only context → allow/ask/deny receipt | `DELIVERY_CONTEXT_FORBIDDEN`、`DELIVERY_CROSS_OWNER_DENIED`、`DELIVERY_APPROVAL_REQUIRED` | production evaluator + explicit capability fake；broker/consumer | policy fingerprint `1` |
| `CTR-ITEM-29-011` | Runtime / Mock parity | same public facade/state/error fixtures → parity report | `MOCK_CAPABILITY_NOT_CONFIGURED`、`MOCK_CONTRACT_MISMATCH`、`MOCK_SECURITY_CLAIM_FORBIDDEN` | `createDeliveryTestKit`；tests / clean consumer | follows public major |
| `CTR-ITEM-29-012` | migration / compatibility | Nexus/Flyleaf-shaped delivery fixtures → conformance and cutover evidence | `DELIVERY_LEGACY_REF_UNRESOLVED`、`DELIVERY_LEGACY_STATE_UNSUPPORTED`、`DELIVERY_MIGRATION_INCOMPLETE` | recorded legacy fixtures；ITEM-30 / Flyleaf | adapter schema versioned；no silent latest |
| `CTR-ITEM-29-013` | `injectItems` / session-inject-items target | 1..64 typed data-only items + exact source/recipient → delivery + exact Session injection receipt | `DELIVERY_INJECTION_INVALID`、`DELIVERY_INJECTION_TOO_LARGE`、`DELIVERY_RECIPIENT_NOT_FOUND`、`DELIVERY_POLICY_DENIED`、`DELIVERY_RECONCILIATION_REQUIRED` | scripted SessionInjectionPort；ITEM-14 system Tool/Agent | protocol `1`；item always untrusted |
| `CTR-ITEM-29-014` | envelope shape domain（001-A） | closed kind/body/inject draft → frozen shape | `DELIVERY_INVALID`、`DELIVERY_PAYLOAD_TOO_LARGE`、`DELIVERY_INJECTION_INVALID`、`DELIVERY_INJECTION_TOO_LARGE` | focused `FX-ITEM-29-014`；后继 001 fingerprint | shape `1` |
| `CTR-ITEM-29-015` | state transition domain（001-B） | closed `{ from, to, kind }` → frozen edge | `DELIVERY_INVALID`、`DELIVERY_TRANSITION_INVALID` | focused `FX-ITEM-29-015`；后继 004 accept/reject | transition `1` |
| `CTR-ITEM-29-016` | endpoint domain（001-ENDPOINT） | closed `{ endpoint }` → frozen DeliveryEndpoint | `DELIVERY_INVALID`、`DELIVERY_REF_INVALID` | focused `FX-ITEM-29-016`；后继 fingerprint | endpoint `1` |
| `CTR-ITEM-29-017` | envelope core domain（001-CORE） | closed six-key envelope → frozen core | `DELIVERY_INVALID`、`DELIVERY_REF_INVALID` | focused `FX-ITEM-29-017`；后继 hop/fingerprint | core `1` |
| `CTR-ITEM-29-018` | envelope draft domain（001-ENVELOPE） | CORE 六键 + kind×body → frozen draft | `DELIVERY_INVALID`、`DELIVERY_REF_INVALID`、`DELIVERY_PAYLOAD_TOO_LARGE`、`DELIVERY_INJECTION_INVALID`、`DELIVERY_INJECTION_TOO_LARGE` | focused `FX-ITEM-29-018`；后继 hop/fingerprint | draft `1` |
| `CTR-ITEM-29-019` | snapshot core domain（001-SNAPSHOT） | envelope + state + revision → frozen snapshot core | `DELIVERY_INVALID` 及 ENVELOPE 原样码 | focused `FX-ITEM-29-019`；后继 hop/fingerprint | snapshot `1` |
| `CTR-ITEM-29-020` | mutation receipt domain（001-MUTATION） | schemaVersion + snapshot + replayed → frozen receipt core | `DELIVERY_INVALID` 及 SNAPSHOT 原样码 | focused `FX-ITEM-29-020`；后继 hop/fingerprint | receipt `1` |

`CTR-ITEM-29-001/002/003/004/005/006/009` 的 public 输入均遵守 Runtime-derived owner rule；测试必须对每个 command/query 注入伪造 `owner/appId/ownerSubjectId/principalId/subjectId` 并证明 schema validation 在 durable write/query 前拒绝。Internal repository/policy records 必须带 canonical `OwnerScope { appId, ownerSubjectId }`，且只能由 composition/application service 构造。

## CTR-ITEM-29-014 Envelope shape domain（001-A）

`WO-ITEM-29-001-A` 已验收 `validateDeliveryEnvelopeShapeV1` 的 kind × body/inject 形状。不实现 hop、TTL、fingerprint 或 journal。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-shape.ts#validateDeliveryEnvelopeShapeV1`。无 public export。
- **输入 / 输出：** closed draft → frozen shape。
- **稳定错误：** `DELIVERY_INVALID`、`DELIVERY_PAYLOAD_TOO_LARGE`、`DELIVERY_INJECTION_INVALID`、`DELIVERY_INJECTION_TOO_LARGE`。
- **Mock / 消费方：** focused `FX-ITEM-29-014`。后继 001 fingerprint。
- **版本：** `1`。hop/Date/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-29-015 State transition domain（001-B）

`WO-ITEM-29-001-B` 已验收 `classifyDeliveryTransitionV1` 的边表 × kind occupancy。不实现 hop、journal 或 inject receipt。

- **Surface：** `packages/sdk/src/delivery/core/domain/state-transition.ts#classifyDeliveryTransitionV1`。无 public export。
- **输入 / 输出：** closed `{ from, to, kind }` → frozen `{ from, to, kind }`。
- **稳定错误：** `DELIVERY_INVALID`（decode）、`DELIVERY_TRANSITION_INVALID`（边 / occupancy）。
- **Mock / 消费方：** focused `FX-ITEM-29-015`。后继 004 accept/reject。
- **版本：** `1`。hop/Date/fingerprint/journal/inject receipt/001 整页进入本切片为 breaking。

## CTR-ITEM-29-016 Delivery endpoint domain（001-ENDPOINT）

`WO-ITEM-29-001-ENDPOINT` 冻结 `validateDeliveryEndpointV1`：闭集 `{ endpoint }`。`session` / `agent-run` 标签联合。ExactRef leftover 钉三键。不 persist。不解 hop / fingerprint。

- **Surface：** `packages/sdk/src/delivery/core/domain/endpoint.ts#validateDeliveryEndpointV1`。无 public export。
- **输入 / 输出：** closed `{ endpoint }` → frozen DeliveryEndpoint。
- **稳定错误：** `DELIVERY_INVALID`、`DELIVERY_REF_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-016`。001-A 回归。后继 fingerprint。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / 标 001 ready 为 breaking。

## CTR-ITEM-29-017 Delivery envelope core domain（001-CORE）

`WO-ITEM-29-001-CORE` 冻结 `validateDeliveryEnvelopeCoreV1`：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId }`。必须抽出 `{ endpoint: source }` 与 `{ endpoint: recipient }` 调用 ENDPOINT。`hopCount` / `createdAt` / `kind` / `body` extra。不解 hop 派生 / fingerprint / persist。不发明 `DELIVERY_ENVELOPE_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-core.ts#validateDeliveryEnvelopeCoreV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen 同六键。`source`/`recipient` 为 ENDPOINT frozen value。
- **稳定错误：** `DELIVERY_INVALID`、`DELIVERY_REF_INVALID`。本切片不发 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_CROSS_OWNER_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-29-017`。001-ENDPOINT 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / TTL / body / persist / 独立 `{ owner }` / 整包喂 ENDPOINT / 标 001 ready 为 breaking。

## CTR-ITEM-29-018 Delivery envelope draft domain（001-ENVELOPE）

`WO-ITEM-29-001-ENVELOPE` 冻结 `validateDeliveryEnvelopeDraftV1`：根允许 CORE 六键 + `kind` + `body` + `injectedItems`。必须抽出 CORE 六键调用 CORE，抽出 `{ kind, body? injectedItems? }` 调用 001-A。`hopCount` / `createdAt` / `context` / `labels` extra。不解 hop 派生 / fingerprint / persist。不发明 `DELIVERY_ENVELOPE_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-draft.ts#validateDeliveryEnvelopeDraftV1`。无 public export。
- **输入 / 输出：** 根允许九键 → frozen CORE 六键 + 001-A shape（无 `labels`）。
- **稳定错误：** `DELIVERY_INVALID`、`DELIVERY_REF_INVALID`、`DELIVERY_PAYLOAD_TOO_LARGE`、`DELIVERY_INJECTION_INVALID`、`DELIVERY_INJECTION_TOO_LARGE`。本切片不发 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_HOP_LIMIT_EXCEEDED`。
- **Mock / 消费方：** focused `FX-ITEM-29-018`。001-CORE / 001-A 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / TTL / persist / context / 根 labels / 独立 CORE wrap / 整包喂 CORE/001-A / 标 001 ready 为 breaking。

## CTR-ITEM-29-019 Delivery snapshot 核心信封 domain（001-SNAPSHOT）

`WO-ITEM-29-001-SNAPSHOT` 冻结 `validateDeliverySnapshotCoreV1`：闭集 `{ envelope, state, revision }`。必须抽出 `envelope` 调用 ENVELOPE。`state` leftover 钉九字面。`revision` leftover 钉正整数非 `-0`。`dispatchAttempt` extra。不解 hop / fingerprint / persist。不发明 `DELIVERY_SNAPSHOT_INVALID`。不另建 classify。

- **Surface：** `packages/sdk/src/delivery/core/domain/snapshot-core.ts#validateDeliverySnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。`envelope` 为 ENVELOPE frozen draft。
- **稳定错误：** ENVELOPE 错误原样，外加本刀 `DELIVERY_INVALID`。本切片不发 `DELIVERY_SNAPSHOT_INVALID` / `DELIVERY_HOP_LIMIT_EXCEEDED`。
- **Mock / 消费方：** focused `FX-ITEM-29-019`。001-ENVELOPE 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ state }` / 整包喂 ENVELOPE / 标 001 ready 为 breaking。

## CTR-ITEM-29-020 Delivery mutation receipt 信封 domain（001-MUTATION）

`WO-ITEM-29-001-MUTATION` 冻结 `validateDeliveryMutationReceiptCoreV1`：闭集 `{ schemaVersion, snapshot, replayed }`。必须抽出 SNAPSHOT 三键。`schemaVersion` leftover 钉数字 `1`。`replayed` leftover 钉 boolean。`commandFingerprint` / `eventRefs` extra。不解 hop / persist。不调用 ENVELOPE / CORE。不发明 `DELIVERY_RECEIPT_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/mutation-receipt.ts#validateDeliveryMutationReceiptCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。`snapshot` 为 SNAPSHOT 三键。
- **稳定错误：** SNAPSHOT 错误原样，外加本刀 `DELIVERY_INVALID`。本切片不发 `DELIVERY_RECEIPT_INVALID` / `DELIVERY_MUTATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-020`。001-SNAPSHOT 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint digest / persist / 独立 `{ snapshot }` / 整包喂 SNAPSHOT / 标 001 ready 为 breaking。

## CTR-ITEM-29-021 Delivery envelope createdAt 信封 domain（001-TIME）

`WO-ITEM-29-001-TIME` 冻结 `validateDeliveryEnvelopeTimeV1`：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt }`。必须抽出 CORE 六键。`createdAt` leftover 钉 identity。`expiresAt` / `hopCount` extra。不解 Date / hop / persist。不调用 ENVELOPE。不发明 `DELIVERY_TIME_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-time.ts#validateDeliveryEnvelopeTimeV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen 同七键。
- **稳定错误：** `DELIVERY_INVALID` 及 CORE 原样码。本切片不发 `DELIVERY_TIME_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-021`。001-CORE 回归。不要冻 001 整页。
- **版本：** `1`。Date / hop 派生 / expiresAt / persist / 独立 `{ createdAt }` / 整包喂 CORE / 调用 ENVELOPE / 标 001 ready 为 breaking。

## CTR-ITEM-29-022 Delivery envelope expiresAt 信封 domain（001-TTL）

`WO-ITEM-29-001-TTL` 冻结 `validateDeliveryEnvelopeTtlV1`：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt }`。必须抽出 TIME 七键。`expiresAt` leftover 钉 identity。`hopCount` extra。不解 Date / hop / persist。不调用 CORE / ENVELOPE。不发明 `DELIVERY_TTL_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-ttl.ts#validateDeliveryEnvelopeTtlV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen 同八键。
- **稳定错误：** `DELIVERY_INVALID` 及 TIME 原样码。本切片不发 `DELIVERY_TTL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-022`。001-TIME 回归。不要冻 001 整页。
- **版本：** `1`。Date 比较 / hop 派生 / persist / 独立 `{ expiresAt }` / 整包喂 TIME / 调用 CORE/ENVELOPE / 标 001 ready 为 breaking。

## CTR-ITEM-29-023 Delivery timed shape 信封 domain（001-SEAL）

`WO-ITEM-29-001-SEAL` 冻结 `validateDeliveryEnvelopeSealV1`：根允许 TTL 八键 + `kind` + `body` + `injectedItems`。必须抽出 TTL 八键。必须抽出 `{ kind, body? injectedItems? }` 调用 001-A。`hopCount` / `context` extra。不解 Date / hop / persist。不调用 ENVELOPE / CORE / TIME。不发明 `DELIVERY_ENVELOPE_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-seal.ts#validateDeliveryEnvelopeSealV1`。无 public export。
- **输入 / 输出：** 根允许十一键 → frozen TTL 八键 + 001-A shape。
- **稳定错误：** `DELIVERY_INVALID` 及 TTL / 001-A 原样码。本切片不发 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_TTL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-023`。001-TTL / 001-A 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / context / 独立 TTL wrap / 整包喂 TTL/001-A / 调用 ENVELOPE / 标 001 ready 为 breaking。

## CTR-ITEM-29-024 Delivery timed snapshot 信封 domain（001-SPAN）

`WO-ITEM-29-001-SPAN` 冻结 `validateDeliverySnapshotTimedV1`：闭集 `{ envelope, state, revision }`。必须抽出 `envelope` 调用 SEAL。必须抽出 SNAPSHOT 三键且 envelope 只含 ENVELOPE 子集。`dispatchAttempt` extra。不解 Date / hop / persist。不调用 ENVELOPE / CORE / TIME / TTL。不发明 `DELIVERY_SNAPSHOT_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/snapshot-timed.ts#validateDeliverySnapshotTimedV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ envelope: SEAL, state, revision }`。
- **稳定错误：** `DELIVERY_INVALID` 及 SEAL / SNAPSHOT 原样码。本切片不发 `DELIVERY_SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-024`。001-SEAL / 001-SNAPSHOT 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ envelope }` / 整包喂 SEAL/SNAPSHOT / 调用 ENVELOPE / 标 001 ready 为 breaking。

## CTR-ITEM-29-025 Delivery timed mutation receipt 信封 domain（001-APPLY）

`WO-ITEM-29-001-APPLY` 冻结 `validateDeliveryMutationReceiptTimedV1`：闭集 `{ schemaVersion, snapshot, replayed }`。必须抽出 `snapshot` 调用 SPAN。必须抽出 MUTATION 三键且 snapshot 只含 SNAPSHOT 子集。`commandFingerprint` extra。不解 Date / hop / persist。不调用 SNAPSHOT / ENVELOPE / SEAL。不发明 `DELIVERY_RECEIPT_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/mutation-receipt-timed.ts#validateDeliveryMutationReceiptTimedV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ schemaVersion, snapshot: SPAN, replayed }`。
- **稳定错误：** `DELIVERY_INVALID` 及 SPAN / MUTATION 原样码。本切片不发 `DELIVERY_RECEIPT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-025`。001-SPAN / 001-MUTATION 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ snapshot }` / 整包喂 SPAN/MUTATION / 调用 SNAPSHOT/ENVELOPE/SEAL / 标 001 ready 为 breaking。

## CTR-ITEM-29-026 Delivery timed mutation receipt beforeRevision 信封 domain（001-CAS）

`WO-ITEM-29-001-CAS` 冻结 `validateDeliveryMutationReceiptCasV1`：闭集 `{ schemaVersion, snapshot, replayed, beforeRevision }`。必须抽出 APPLY 三键。`beforeRevision` leftover 钉正整数非 `-0`。`commandFingerprint` extra。不解 Date / hop / persist。不调用 SPAN / MUTATION / SNAPSHOT / SEAL。不发明 `DELIVERY_CAS_INVALID`。

- **Surface：** `packages/sdk/src/delivery/core/domain/mutation-receipt-cas.ts#validateDeliveryMutationReceiptCasV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen APPLY 三键 + `beforeRevision`。
- **稳定错误：** `DELIVERY_INVALID` 及 APPLY 原样码。本切片不发 `DELIVERY_CAS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-026`。001-APPLY 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / 独立 `{ beforeRevision }` / 整包喂 APPLY / 缺 beforeRevision 缺省退回 APPLY / 标 001 ready 为 breaking。

## CTR-ITEM-29-027 Delivery timed snapshot terminalReceiptRef 信封 domain（001-TERM）

`WO-ITEM-29-001-TERM` 冻结 `validateDeliverySnapshotTerminalV1`：闭集 `{ envelope, state, revision, terminalReceiptRef }`。必须抽出 SPAN 三键。`terminalReceiptRef` leftover 钉 ExactRef `"delivery-receipt"`。`dispatchAttempt` / `responseRef` extra。不解 Date / hop / persist / dispatchAttempt。不调用 SNAPSHOT / SEAL / APPLY / CAS。不发明 `DELIVERY_TERMINAL_INVALID`。缺 `terminalReceiptRef` 不得退回 SPAN。

- **Surface：** `packages/sdk/src/delivery/core/domain/snapshot-terminal.ts#validateDeliverySnapshotTerminalV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen SPAN 三键 + `terminalReceiptRef`。
- **稳定错误：** `DELIVERY_INVALID` 及 SPAN 原样码。本切片不发 `DELIVERY_TERMINAL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-027`。001-SPAN 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ terminalReceiptRef }` / 整包喂 SPAN / 缺 terminalReceiptRef 缺省退回 SPAN / 标 001 ready 为 breaking。

## CTR-ITEM-29-028 Delivery timed snapshot responseRef 信封 domain（001-REPLY）

`WO-ITEM-29-001-REPLY` 冻结 `validateDeliverySnapshotReplyV1`：闭集 `{ envelope, state, revision, terminalReceiptRef, responseRef }`。必须抽出 TERM 四键。`responseRef` leftover 钉 ExactRef `"delivery"`。`dispatchAttempt` extra。不解 Date / hop / persist / dispatchAttempt。不调用 SPAN / SNAPSHOT / SEAL / APPLY / CAS。不发明 `DELIVERY_REPLY_INVALID`。缺 `responseRef` 不得退回 TERM。

- **Surface：** `packages/sdk/src/delivery/core/domain/snapshot-reply.ts#validateDeliverySnapshotReplyV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen TERM 四键 + `responseRef`。
- **稳定错误：** `DELIVERY_INVALID` 及 TERM 原样码。本切片不发 `DELIVERY_REPLY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-028`。001-TERM 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ responseRef }` / 整包喂 TERM / 缺 responseRef 缺省退回 TERM / 标 001 ready 为 breaking。

## CTR-ITEM-29-029 Delivery envelope replyTo 信封 domain（001-LINK）

`WO-ITEM-29-001-LINK` 冻结 `validateDeliveryEnvelopeLinkV1`：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo }`。必须抽出 TTL 八键。`replyTo` leftover 钉 ExactRef `"delivery"`。`hopCount` extra。`parentDeliveryRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。不解 Date / hop / persist。不调用 TIME / CORE / SEAL / ENVELOPE / REPLY。不发明 `DELIVERY_LINK_INVALID`。缺 `replyTo` 不得退回 TTL。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-link.ts#validateDeliveryEnvelopeLinkV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen TTL 八键 + `replyTo`。
- **稳定错误：** `DELIVERY_INVALID` 及 TTL 原样码。本切片不发 `DELIVERY_LINK_INVALID` / `DELIVERY_REPLY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-029`。001-TTL 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / leftover 钉 parentDeliveryRef / 独立 `{ replyTo }` / 整包喂 TTL / 缺 replyTo 缺省退回 TTL / 调用 TIME/SEAL/REPLY / 标 001 ready 为 breaking。

## CTR-ITEM-29-030 Delivery envelope parentDeliveryRef 信封 domain（001-PARENT）

`WO-ITEM-29-001-PARENT` 冻结 `validateDeliveryEnvelopeParentV1`：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef }`。必须抽出 TTL 八键。`parentDeliveryRef` leftover 钉 ExactRef `"delivery"`。`hopCount` / `replyTo` extra。`replyTo` 仍为本刀 extra。JOIN 抽出 LINK，不是 wrapping PARENT leftover-pin replyTo。不解 Date / hop / persist。不调用 LINK / TIME / CORE / SEAL / ENVELOPE / REPLY。不发明 `DELIVERY_PARENT_INVALID`。缺 `parentDeliveryRef` 不得退回 TTL。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-parent.ts#validateDeliveryEnvelopeParentV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen TTL 八键 + `parentDeliveryRef`。
- **稳定错误：** `DELIVERY_INVALID` 及 TTL 原样码。本切片不发 `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-030`。001-TTL 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / leftover 钉 replyTo / 独立 `{ parentDeliveryRef }` / 整包喂 TTL / 缺 parentDeliveryRef 缺省退回 TTL / 调用 LINK/TIME/SEAL/REPLY / 标 001 ready 为 breaking。

## CTR-ITEM-29-031 Delivery timed snapshot dispatchAttempt 信封 domain（001-ATTEMPT）

`WO-ITEM-29-001-ATTEMPT` 冻结 `validateDeliverySnapshotAttemptV1`：闭集 SPAN 三键 + `dispatchAttempt`。必须抽出 SPAN 三键。`dispatchAttempt` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`terminalReceiptRef` leftover 已由 001-CLAIM 领取。`responseRef` extra 仍为本刀 extra；wrapping leftover 已由 001-TIE 领取。不解 Date / hop / persist。不调用 TERM / REPLY / SEAL / SNAPSHOT。不发明 `DELIVERY_ATTEMPT_INVALID`。SPAN 合法三键对本刀非法。缺 `dispatchAttempt` 不得退回 SPAN。

- **Surface：** `packages/sdk/src/delivery/core/domain/snapshot-attempt.ts#validateDeliverySnapshotAttemptV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen SPAN 三键 + `dispatchAttempt`。前三键为 SPAN frozen 成功值。
- **稳定错误：** `DELIVERY_INVALID` 及 SPAN 原样码。本切片不发 `DELIVERY_ATTEMPT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-031`。001-SPAN 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / 独立 `{ dispatchAttempt }` / 整包喂 SPAN / 缺 dispatchAttempt 退回 SPAN / 抽出 TERM/REPLY / 标 001 ready 为 breaking。

## CTR-ITEM-29-032 Delivery timed snapshot ATTEMPT+terminalReceiptRef 信封 domain（001-CLAIM）

`WO-ITEM-29-001-CLAIM` 冻结 `validateDeliverySnapshotClaimV1`：闭集 ATTEMPT 四键 + `terminalReceiptRef`。必须抽出 ATTEMPT 四键。`terminalReceiptRef` leftover 钉 ExactRef `"delivery-receipt"`。`responseRef` leftover 已由 001-ACK 领取。不解 Date / hop / persist。不调用 TERM / REPLY / SPAN / SEAL / SNAPSHOT。不发明 `DELIVERY_CLAIM_INVALID`。ATTEMPT 合法四键对本刀非法。缺 `terminalReceiptRef` 不得退回 ATTEMPT。

- **Surface：** `packages/sdk/src/delivery/core/domain/snapshot-claim.ts#validateDeliverySnapshotClaimV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen ATTEMPT 四键 + `terminalReceiptRef`。前四键为 ATTEMPT frozen 成功值。
- **稳定错误：** `DELIVERY_INVALID` 及 ATTEMPT 原样码。本切片不发 `DELIVERY_CLAIM_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-032`。001-ATTEMPT 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / leftover 钉 responseRef / 独立 `{ terminalReceiptRef }` / 整包喂 ATTEMPT / 缺 terminalReceiptRef 退回 ATTEMPT / 抽出 TERM/REPLY/SPAN / 标 001 ready 为 breaking。

## CTR-ITEM-29-033 Delivery timed snapshot CLAIM+responseRef 信封 domain（001-ACK）

`WO-ITEM-29-001-ACK` 冻结 `validateDeliverySnapshotAckV1`：闭集 CLAIM 五键 + `responseRef`。必须抽出 CLAIM 五键。`responseRef` leftover 钉 ExactRef `"delivery"`。不解 Date / hop / persist。不调用 REPLY / TERM / ATTEMPT / SPAN / SEAL / SNAPSHOT。不发明 `DELIVERY_ACK_INVALID`。CLAIM 合法五键对本刀非法。缺 `responseRef` 不得退回 CLAIM。

- **Surface：** `packages/sdk/src/delivery/core/domain/snapshot-ack.ts#validateDeliverySnapshotAckV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen CLAIM 五键 + `responseRef`。前五键为 CLAIM frozen 成功值。
- **稳定错误：** `DELIVERY_INVALID` 及 CLAIM 原样码。本切片不发 `DELIVERY_ACK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-033`。001-CLAIM 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / 独立 `{ responseRef }` / 整包喂 CLAIM / 缺 responseRef 退回 CLAIM / 抽出 REPLY/TERM/ATTEMPT / 标 001 ready 为 breaking。

## CTR-ITEM-29-034 Delivery envelope LINK+parentDeliveryRef 信封 domain（001-JOIN）

`WO-ITEM-29-001-JOIN` 冻结 `validateDeliveryEnvelopeJoinV1`：闭集 LINK 九键 + `parentDeliveryRef`。必须抽出 LINK 九键。`parentDeliveryRef` leftover 钉 ExactRef `"delivery"`。PARENT 已 leftover 钉 TTL+parentDeliveryRef 兄弟信封；JOIN 是 LINK 九键 + parentDeliveryRef。不解 Date / hop / persist。不调用 PARENT / TTL / TIME / CORE / SEAL / ENVELOPE / REPLY / SNAPSHOT / kernel `validateExactRef`。不发明 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。缺 `parentDeliveryRef` 不得退回 LINK。LINK 合法九键对本刀非法。本刀合法十键对 LINK 非法。PARENT 合法九键对本刀非法。SEAL 合法 timed shape 对本刀非法。禁止 wrapping SEAL leftover-pin parentDeliveryRef。禁止 wrapping PARENT leftover-pin replyTo。禁止 dual-required。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-join.ts#validateDeliveryEnvelopeJoinV1`。无 public export。
- **输入 / 输出：** closed 十键 → frozen LINK 九键 + `parentDeliveryRef`。前九键为 LINK frozen 成功值。
- **稳定错误：** `DELIVERY_INVALID` 及 LINK/TTL 原样码。本切片不发 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-034`。001-LINK 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / leftover 钉 digest / wrapping SEAL leftover-pin parentDeliveryRef / wrapping PARENT leftover-pin replyTo / 独立 `{ parentDeliveryRef }` / 整包喂 LINK / 缺 parentDeliveryRef 退回 LINK / 调用 PARENT/TTL/TIME/CORE/SEAL / dual-required / 标 001 ready 为 breaking。

## CTR-ITEM-29-035 Delivery timed snapshot ATTEMPT+responseRef 信封 domain（001-TIE）

`WO-ITEM-29-001-TIE` 冻结 `validateDeliverySnapshotTieV1`：闭集 ATTEMPT 四键 + `responseRef`。必须抽出 ATTEMPT 四键。`responseRef` leftover 钉 ExactRef `"delivery"`。REPLY 已 leftover 钉 TERM+responseRef 兄弟信封；TIE 抽出 ATTEMPT，不是 wrapping REPLY leftover-pin dispatchAttempt。不是 wrapping CLAIM leftover-pin responseRef（ACK 另一闭集，不得重冻 ACK）。不解 Date / hop / persist。不调用 ACK / CLAIM / REPLY / TERM / SPAN / TIME / CORE / JOIN envelope / kernel `validateExactRef`。不发明 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`。缺 `responseRef` 不得退回 ATTEMPT。ATTEMPT 合法四键对本刀非法。本刀合法五键对 ATTEMPT 非法。ACK 合法六键对本刀非法。CLAIM 合法五键对本刀非法。REPLY 合法五键对本刀非法。禁止 wrapping ATTEMPT leftover-pin terminalReceiptRef。禁止 wrapping CLAIM leftover-pin responseRef。禁止 wrapping PARENT leftover-pin replyTo。禁止 wrapping ACK leftover-pin hopCount。禁止 wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist。禁止 dual-required。

- **Surface：** `packages/sdk/src/delivery/core/domain/snapshot-tie.ts#validateDeliverySnapshotTieV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen ATTEMPT 四键 + `responseRef`。前四键为 ATTEMPT frozen 成功值。
- **稳定错误：** `DELIVERY_INVALID` 及 ATTEMPT/SPAN 原样码。本切片不发 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-035`。001-ATTEMPT 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / leftover 钉 digest / leftover 钉 terminalReceiptRef / leftover 钉 context / leftover 钉 labels / wrapping ATTEMPT leftover-pin terminalReceiptRef / wrapping CLAIM leftover-pin responseRef / wrapping PARENT leftover-pin replyTo / wrapping ACK leftover-pin hopCount / wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist / 独立 `{ responseRef }` / 整包喂 ATTEMPT / 缺 responseRef 退回 ATTEMPT / 抽出 ACK/CLAIM/REPLY/TERM/SPAN / dual-required / 重冻 ACK / 重冻 CLAIM / 标 001 ready 为 breaking。

## CTR-ITEM-29-036 Delivery module-local core（015）

`WO-ITEM-29-015` 把已验收 Domain 收入 `delivery/core/{domain,index.ts}`。不改变 envelope/snapshot/receipt/transition 信封行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/delivery/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误/常量保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-29/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

## CTR-ITEM-29-037 Delivery envelope JOIN+context nested labels 信封 domain（001-CTX）

`WO-ITEM-29-001-CTX` 冻结 `validateDeliveryEnvelopeContextV1`：闭集 JOIN 十键 + `context`。必须抽出 JOIN 十键。`context` leftover 钉闭集 `{ labels }`。`labels` leftover 钉最多 16 项；key UTF-8 `1..64`；value UTF-8 `1..256`；无 NUL / unpaired surrogate。空 `labels:{}` 合法。JOIN 已 leftover 钉 LINK+parentDeliveryRef；CTX 抽出 JOIN，不是 wrapping JOIN leftover-pin parentDeliveryRef。不解 Date / hop / persist。不调用 LINK / PARENT / TTL / TIE / kernel `validateExactRef`。不发明 `DELIVERY_CONTEXT_INVALID` / `DELIVERY_LABEL_INVALID` / `DELIVERY_JOIN_INVALID`。缺 `context` 不得退回 JOIN。JOIN 合法十键对本刀非法。本刀合法十一键对 JOIN 非法。TIE 合法五键对本刀非法。禁止 wrapping JOIN leftover-pin parentDeliveryRef。禁止 wrapping TIE leftover-pin context/labels。禁止 dual-required。

- **Surface：** `packages/sdk/src/delivery/core/domain/envelope-context.ts#validateDeliveryEnvelopeContextV1`。无 public export。
- **输入 / 输出：** closed 十一键 → frozen JOIN 十键 + `context:{labels}`。前十键为 JOIN frozen 成功值。
- **稳定错误：** `DELIVERY_INVALID` 及 JOIN 原样码。本切片不发 `DELIVERY_CONTEXT_INVALID` / `DELIVERY_LABEL_INVALID` / `DELIVERY_JOIN_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-29-036`。001-JOIN 回归。不要冻 001 整页。
- **版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / leftover 钉 digest / leftover 钉 extra refs 数组 / wrapping JOIN leftover-pin parentDeliveryRef / wrapping TIE leftover-pin context / 独立 `{ context }` / 整包喂 JOIN / 缺 context 退回 JOIN / 标 001 ready 为 breaking。

## 状态与种类约束

允许的转换是 closed set：

```text
queued -> dispatching | cancelled | expired
dispatching -> delivered | rejected | cancelled | reconciliation_required
delivered -> accepted | rejected | cancelled | expired
accepted -> responded | rejected | cancelled | expired
```

- `notify | status | response | cancel_request | inject_items` 在 `delivered` 即业务终态，不能 accept/respond。`inject_items` 只有在 exact Session injection receipt 已 durable 后才能标 delivered。
- `request | handoff` 才能进入 `accepted`；只有已 `accepted` 的记录可以 `respond`。
- `rejected | responded | expired | cancelled | reconciliation_required` 为终态。`reconciliation_required` 只能由显式 reconcile workflow 生成新的 evidence/attempt，不能原地自动重发。
- cancel 与 respond 以 repository CAS 决胜；失败方收到稳定 conflict receipt，不得覆盖赢家。
- dispatch lease 到期且不存在 durable transport receipt 时进入 `reconciliation_required`，不能推断 delivered 或未 delivered。

## 身份、幂等与并发不变量

- canonical command fingerprint 包含 owner、kind、source/recipient exact refs、correlation/reply-to、parent exact ref、derived hop/lineage fingerprint、普通 body digest 或 canonical injected-items digest、context ref digest、TTL 与 command schema；同 key 不同 fingerprint 返回 `IDEMPOTENCY_CONFLICT`。
- 同 key 同 fingerprint 返回原 receipt，不能新建 Delivery 或重新 dispatch。
- batch 在单一 repository transaction 中完整 commit 或不 commit；返回顺序按 canonical recipient ordering，duplicate recipient 在 validation 阶段拒绝。
- `correlationId` 是关联键而非 authority；读取/响应仍需 exact ref、owner 和 recipient 校验。
- 同一 delivery 同时最多一个有效 dispatch lease；fencing token 过期后旧 worker 无权提交。

## 安全、版本与消费方不变量

- source 与 recipient 必须属于同一 App / OwnerScope；跨 owner 永久拒绝。接收方 context 只能是发送方权限与接收方有效 policy 的交集。
- `PolicyDecision.kind: "ask"` 不等于允许 dispatch；本 Item 不创建 approval UI，需由现有 approval workflow 提交有效 receipt 后重试 prepared command。
- event/error 只包含 ref、kind、state、大小、hash、计数、reason code 与有界安全摘要；inline body、resource bytes、raw labels 和 policy patterns 不进入 event/error。
- 新增可选 field 或 DeliveryKind 需要 minor + unknown-kind safe handling；删除/重解释 field、状态转换、幂等 fingerprint、权限或 TTL 语义属于 major/security review。
- Mock 使用同一 validator、fingerprint、reducer 与 error mapping；未注入 durable repository/transport 时必须声明 capability 不可用，不得声称 crash-safe 或 remote-delivered。
- 消费方只能从 `@prologue/sdk/delivery` 或 runtime facade 导入；不得 deep import repository/transport 实现。

### `inject_items` trust / crash boundary

`inject_items` 只向目标 Session 注入数据项，不允许 system/developer instruction、Pending response、permission/grant、Tool attachment 或裸路径。所有项均以 `instructionRole="data"` 进入 ITEM-11 untrusted provenance 规则，不能提权或改变冻结 Run。ITEM-29 只编排 `SessionInjectionPort`，Session/Context journal 的唯一 writer 仍是 ITEM-04/11。

Delivery journal commit 后、Session injection receipt 前 crash 时必须先查 `status(deliveryRef)`；`committed` 只补 delivery terminal，`absent` 仅在可证明未调用时允许用原 idempotency identity 调用，`unknown` 进 `reconciliation_required` 且自动重放=0。
