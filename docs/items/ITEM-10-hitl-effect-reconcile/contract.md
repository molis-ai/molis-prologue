# ITEM-10 HITL 与 Effect Contract

Contract version `2`. Public HITL 入口属于 `@prologue/sdk/agent`；internal `EffectPipeline` 是 ITEM-14/15/21/23/28 的唯一副作用 application contract。全部等人状态只使用一个 durable `pending` kind；`pending-input` / `decision-gate` 仅是迁移期读取 alias，canonical write/event/output 不再产生旧 kind。owner 由 Runtime 派生。

## CTR-ITEM-10-001 Public commands and identity

```ts
type PendingState = "open" | "resolved" | "cancelled" | "expired";
type PendingKind = "text" | "single_choice" | "confirmation" | "effect_approval";

interface RespondPendingCommand {
  pendingRef: ExactRef<"pending">;
  expectedRevision: number;
  idempotencyKey: string;
  response:
    | { kind: "text"; text: string }
    | { kind: "single_choice"; optionId: string }
    | { kind: "confirmation"; confirmed: boolean }
    | { kind: "allow" }
    | { kind: "adjust"; canonicalInput: CanonicalValue }
    | { kind: "deny"; reasonCode?: string }
    | { kind: "later" };
}
interface HitlFacade {
  respondPending(input: RespondPendingCommand): Promise<PendingResponseReceipt>;
  getPending(ref: ExactRef<"pending">): Promise<PendingSnapshot>;
  getEffect(ref: ExactRef<"effect">): Promise<EffectSnapshot>;
  reconcileEffect(input: ReconcileEffectCommand): Promise<EffectReceipt | EffectSnapshot>;
}

interface PendingSnapshot {
  ref: ExactRef<"pending">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  effectRef?: ExactRef<"effect">;
  state: PendingState;
  kind: PendingKind;
  optionIds?: readonly string[];
  safePromptSummary: string;
  expiresAt: string;
  revision: number;
}
interface PendingResponseReceipt {
  ref: ExactRef<"pending-response-receipt">;
  pendingRef: ExactRef<"pending">;
  responseRevision: number;
  outcome: "accepted" | "rejected" | "deferred";
  decision?: "allow" | "adjust" | "deny" | "later";
  effectRef?: ExactRef<"effect">;
  operationRef: ExactRef<"operation">;
  respondedAt: string;
  fingerprint: string;
  grantRef?: ExactRef<"authorization-grant">;
  denialRef?: ExactRef<"denial-receipt">;
  adjustedEffectRef?: ExactRef<"effect">;
}
interface ReconcileEffectCommand {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  proof:
    | { kind: "host-receipt"; receiptRef: ExactRef<"host-execution-receipt"> }
    | { kind: "known-no-effect"; evidenceRef: ExactRef<"reconciliation-evidence"> };
  idempotencyKey: string;
}
```

Command 不得包含 app/owner/principal。响应 union 必须与已冻结 `Pending.kind` 匹配；`allow/adjust/deny/later` 只对 `effect_approval` 有效。文本、option、adjustment 持久化前经过 size/schema/sensitivity 校验；public snapshot/event 不回显正文。

## CTR-ITEM-10-002 Pending output

`respondPending` 返回 immutable `PendingResponseReceipt`；pendingRef、responseRevision、outcome、operationRef、respondedAt 与 fingerprint。仅 open/current revision 可响应。Operation cancel 使 Pending=`cancelled`；clock expiry 使 Pending=`expired`；二者均不可再响应且 executor=0。

同 idempotencyKey + canonical command返回原receipt；同key异input=`IDEMPOTENCY_CONFLICT`。

## CTR-ITEM-10-003 Effect approval via Pending

- allow：产生 one-shot `AuthorizationGrant`。
- adjust：创建新 Effect revision，旧fingerprint/grant全部失效并回`prepared`。
- deny：Effect=`denied` + `DenialReceipt`。
- later：Pending 保持 `open` 的新 revision，不产生 grant、不延长 Effect input expiry；Consumer 需按新 revision 响应。
- approval expiry：Pending=`expired`、Effect=`denied(reason=approval-expired)`；**不得自动 reprepare**。

Grant绑定 Runtime-derived owner、session、operation、Effect ref/revision、canonical Effect class、capability、exact implementation ref、input hash、permission snapshot hash、expiry、single-use nonce与response-channel proof。

## CTR-ITEM-10-004 EffectPipeline

```ts
type EffectClass = "safe_read" | "mutating_local" | "mutating_external" |
  "user_visible_effect" | "unknown";
type EffectImplementationKind = "tool" | "mcp-tool" | "hook" |
  "artifact-driver" | "data-source-driver" | "command" | "script";
type EffectState = "prepared" | "awaiting-approval" | "authorized" |
  "dispatching" | "succeeded" | "failed" | "denied" | "cancelled" |
  "reconciliation-required";

interface PrepareEffectInput {
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  capability: CapabilityDescriptor;
  implementationRef: ExactRef<EffectImplementationKind>;
  effectClass: EffectClass;
  canonicalInput: CanonicalValue;
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  idempotencyKey: string;
  expiresAt?: string;
}
interface EffectPipeline {
  prepare(input: PrepareEffectInput): Promise<PreparedEffect>;
  authorize(input: AuthorizeEffectInput): Promise<AuthorizationOutcome>;
  beginDispatch(input: BeginDispatchInput): Promise<DispatchFence>;
  commitReceipt(input: CommitEffectReceiptInput): Promise<EffectReceipt>;
  markFailed(input: MarkEffectFailedInput): Promise<EffectReceipt>;
  requireReconciliation(input: ReconcileInput): Promise<EffectSnapshot>;
}

interface PreparedEffect {
  effect: EffectSnapshot & { state: "prepared" };
  policyRequestFingerprint: string;
}
interface AuthorizeEffectInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  policyReceiptRef: ExactRef<"policy-receipt">;
  idempotencyKey: string;
}
type AuthorizationOutcome =
  | { kind: "authorized"; effect: EffectSnapshot & { state: "authorized" }; grantRef?: ExactRef<"authorization-grant"> }
  | { kind: "awaiting-approval"; effect: EffectSnapshot & { state: "awaiting-approval" }; pendingRef: ExactRef<"pending"> }
  | { kind: "denied"; effect: EffectSnapshot & { state: "denied" }; denialRef: ExactRef<"denial-receipt"> };
interface BeginDispatchInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  policyReceiptRef: ExactRef<"policy-receipt">;
  authorizationGrantRef?: ExactRef<"authorization-grant">;
  executorRef: ExactRef<"effect-executor">;
  canonicalInputHash: string;
  idempotencyKey: string;
}
interface DispatchFence {
  ref: ExactRef<"dispatch-fence">;
  effectRef: ExactRef<"effect">;
  effectRevision: number;
  executorRef: ExactRef<"effect-executor">;
  grantNonceConsumed: boolean;
  fencedAt: string;
}
interface CommitEffectReceiptInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  executorReceiptRef: ExactRef<"executor-receipt">;
  outcome: "succeeded" | "failed";
  safeOutputRefs: readonly ExactRef<"result-resource">[];
}
interface MarkEffectFailedInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  dispatchFenceRef?: ExactRef<"dispatch-fence">;
  errorCode: string;
  dispatchProvenAbsent: boolean;
}
interface ReconcileInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  reasonCode: string;
}
interface EffectSnapshot {
  ref: ExactRef<"effect">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  capability: CapabilityDescriptor;
  implementationRef: ExactRef<EffectImplementationKind>;
  effectClass: EffectClass;
  state: EffectState;
  inputHash: string;
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  policyReceiptRef?: ExactRef<"policy-receipt">;
  approvalPendingRef?: ExactRef<"pending">;
  grantRef?: ExactRef<"authorization-grant">;
  fenceRef?: ExactRef<"dispatch-fence">;
  terminalReceiptRef?: ExactRef<"effect-receipt">;
  revision: number;
}
interface EffectReceipt {
  ref: ExactRef<"effect-receipt">;
  effectRef: ExactRef<"effect">;
  outcome: "succeeded" | "failed" | "denied";
  executorReceiptRef?: ExactRef<"executor-receipt">;
  safeOutputRefs: readonly ExactRef<"result-resource">[];
  committedAt: string;
}
```

调用顺序固定。`beginDispatch` 输入必须含 matching grant（若Policy ask）、current PolicyReceipt、Effect expected revision、executor identity；它原子消费nonce并持久化fence。成功前executor调用为0。

## CTR-ITEM-10-005 State and recovery

```text
prepared → denied | awaiting-approval | authorized | cancelled
awaiting-approval → authorized | prepared(adjust/new revision) | denied(expiry/deny) | cancelled
authorized → dispatching | cancelled(before fence; grant invalidated)
dispatching → succeeded | failed | reconciliation-required
reconciliation-required → succeeded | failed | reconciliation-required
```

`dispatching` 不允许 cancelled/authorized/retry。Host可按同Effect/idempotency identity证明receipt时才从reconcile terminalize；unknown保持reconcile。Terminal snapshot只local replay。

## CTR-ITEM-10-006 Errors

| code | category | retryable | recovery |
|---|---|---:|---|
| `PENDING_NOT_FOUND` | validation | false | none |
| `PENDING_RESPONSE_INVALID` | validation | false | none |
| `PENDING_KIND_MISMATCH` | validation | false | none |
| `PENDING_STALE_REVISION` | conflict | true | resume |
| `PENDING_ALREADY_RESOLVED` | conflict | false | resume |
| `PENDING_CANCELLED` | conflict | false | none |
| `PENDING_EXPIRED` | policy | false | none |
| `EFFECT_CLASS_INVALID` | validation | false | none |
| `EFFECT_POLICY_DENIED` | policy | false | none |
| `EFFECT_APPROVAL_REQUIRED` | policy | false | resume |
| `EFFECT_GRANT_EXPIRED` | policy | false | none |
| `EFFECT_GRANT_CONSUMED` | conflict | false | reconcile |
| `EFFECT_INPUT_CHANGED` | conflict | true | resume |
| `EFFECT_DISPATCH_UNKNOWN` | reconciliation | false | reconcile |
| `EFFECT_RECONCILIATION_PROOF_INVALID` | reconciliation | false | reconcile |
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |

safeContext只允许 refs/revision/state/reason/size；canonical input、secret、path、raw observation禁止。

## CTR-ITEM-10-007 Events

公开 payload types 为 `pending.opened/resolved/cancelled/expired` 和 `effect.prepared/authorized/dispatching/terminal/reconciliation-required`；Pending event 必带非敏感 `kind`，不带响应正文。全部经 ITEM-04 journal/outbox 分配 sequence/cursor；本 Item 不得有第二 emitter sequence。正文只进授权的 ResultResource。

## CTR-ITEM-10-008 Mock

MockPendingController/MockEffectLedger 运行生产 reducers、CAS、fingerprint、virtual clock 和 crash fixtures。Mock executor 只能返回脚本化 `not-dispatched | durable-receipt | unknown`，不能证明真实 Host 安全。

## CTR-ITEM-10-009 Consumer

Consumer订阅安全snapshot/event并调用public methods；不能构造Grant/Fence/PolicyReceipt、改Effect state或直接调用executor。ITEM-14等internal consumer只使用`EffectPipeline`，不写ledger repository。

## CTR-ITEM-10-010 Versioning

新增 Pending kind/response、Effect state/class、fingerprint 字段、expiry/adjust/unknown 恢复变化均 breaking。新增可选安全摘要字段可兼容。任何 grant scope 放宽必须 security breaking review；canonical Effect class 不允许 domain alias。Legacy `pending-input/decision-gate` 只许由一次性 migration adapter 读取并映射到 `Pending`，禁止新写或双写。
