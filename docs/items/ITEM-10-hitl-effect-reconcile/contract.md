# ITEM-10 HITL 与 Effect Contract

Contract version `1`. Public HITL入口属于 `@prologue/sdk/agent`；internal `EffectPipeline` 是 ITEM-14/15/21/23/28 的唯一副作用 application contract。Refs 使用 `pending-input`、`decision-gate`、`effect`、`authorization-grant` 等 lower-kebab kind；owner由Runtime派生。

## CTR-ITEM-10-001 Public commands and identity

```ts
type PendingInputState = "open" | "resolved" | "cancelled" | "expired";
type DecisionGateState = "open" | "resolved" | "cancelled" | "expired";

interface RespondInputCommand {
  requestRef: ExactRef<"pending-input">;
  expectedRevision: number;
  idempotencyKey: string;
  response:
    | { kind: "text"; text: string }
    | { kind: "single-choice"; optionId: string }
    | { kind: "confirmation"; confirmed: boolean };
}
interface RespondDecisionCommand {
  gateRef: ExactRef<"decision-gate">;
  expectedRevision: number;
  idempotencyKey: string;
  decision:
    | { kind: "allow" }
    | { kind: "adjust"; canonicalInput: CanonicalValue }
    | { kind: "deny"; reasonCode?: string }
    | { kind: "later" };
}
interface HitlFacade {
  respondInput(input: RespondInputCommand): Promise<ResponseReceipt>;
  respondDecision(input: RespondDecisionCommand): Promise<DecisionReceipt>;
  getPendingInput(ref: ExactRef<"pending-input">): Promise<PendingInputSnapshot>;
  getDecisionGate(ref: ExactRef<"decision-gate">): Promise<DecisionGateSnapshot>;
  getEffect(ref: ExactRef<"effect">): Promise<EffectSnapshot>;
  reconcileEffect(input: ReconcileEffectCommand): Promise<EffectReceipt | EffectSnapshot>;
}

interface PendingInputSnapshot {
  ref: ExactRef<"pending-input">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  state: PendingInputState;
  responseKind: "text" | "single-choice" | "confirmation";
  optionIds?: readonly string[];
  safePromptSummary: string;
  expiresAt: string;
  revision: number;
}
interface DecisionGateSnapshot {
  ref: ExactRef<"decision-gate">;
  effectRef: ExactRef<"effect">;
  state: DecisionGateState;
  safeSummary: SafeApprovalSummary;
  expiresAt: string;
  revision: number;
}
interface ResponseReceipt {
  ref: ExactRef<"response-receipt">;
  requestRef: ExactRef<"pending-input">;
  responseRevision: number;
  outcome: "accepted" | "rejected";
  operationRef: ExactRef<"operation">;
  respondedAt: string;
  responseFingerprint: string;
}
interface DecisionReceipt {
  ref: ExactRef<"decision-receipt">;
  gateRef: ExactRef<"decision-gate">;
  effectRef: ExactRef<"effect">;
  decision: "allow" | "adjust" | "deny" | "later";
  gateRevision: number;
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

Command不得包含 app/owner/principal。文本、option、adjustment持久化前经过size/schema/sensitivity校验；public snapshot/event不回显正文。

## CTR-ITEM-10-002 PendingInput output

`respondInput` 返回 immutable `ResponseReceipt`：requestRef、responseRevision、`accepted | rejected` outcome、operationRef、respondedAt。仅 open/current revision可响应。Operation cancel使 request=`cancelled`；clock expiry使 request=`expired`；二者均不可再响应且executor=0。

同 idempotencyKey + canonical command返回原receipt；同key异input=`IDEMPOTENCY_CONFLICT`。

## CTR-ITEM-10-003 DecisionGate and approval

- allow：产生 one-shot `AuthorizationGrant`。
- adjust：创建新 Effect revision，旧fingerprint/grant全部失效并回`prepared`。
- deny：Effect=`denied` + `DenialReceipt`。
- later：Gate保持`open`的新revision，不产生grant、不延长Effect input expiry；Consumer需按新revision响应。
- Gate/approval expiry：Gate=`expired`、Effect=`denied(reason=approval-expired)`；**不得自动 reprepare**。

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
  | { kind: "awaiting-approval"; effect: EffectSnapshot & { state: "awaiting-approval" }; gateRef: ExactRef<"decision-gate"> }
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
  gateRef?: ExactRef<"decision-gate">;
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
| `HITL_REQUEST_NOT_FOUND` | validation | false | none |
| `HITL_RESPONSE_INVALID` | validation | false | none |
| `HITL_STALE_REVISION` | conflict | true | resume |
| `HITL_ALREADY_RESOLVED` | conflict | false | resume |
| `HITL_CANCELLED` | conflict | false | none |
| `HITL_EXPIRED` | policy | false | none |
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

公开payload types为 `pending-input.opened/resolved/cancelled/expired`、`decision-gate.opened/resolved/cancelled/expired`、`effect.prepared/authorized/dispatching/terminal/reconciliation-required`。全部经ITEM-04 journal/outbox分配sequence/cursor；本Item不得有第二emitter sequence。正文只进授权的ResultResource。

## CTR-ITEM-10-008 Mock

MockHitlController/MockEffectLedger运行生产reducers、CAS、hash、virtual clock和crash fixtures。Mock executor只能返回脚本化`not-dispatched | durable-receipt | unknown`，不能证明真实Host安全。

## CTR-ITEM-10-009 Consumer

Consumer订阅安全snapshot/event并调用public methods；不能构造Grant/Fence/PolicyReceipt、改Effect state或直接调用executor。ITEM-14等internal consumer只使用`EffectPipeline`，不写ledger repository。

## CTR-ITEM-10-010 Versioning

新增response/decision/Effect state/class、fingerprint字段、expiry/adjust/unknown恢复变化均breaking。新增可选安全摘要字段可兼容。任何grant scope放宽必须security breaking review；canonical Effect class不允许domain alias。
