# ITEM-15 Hooks Contract

Contract version：1。公开入口为 runtime.hooks。

P0 `HookEventType` 固定为：`PreToolUse | PostToolUse | PostToolUseFailure | SessionStart | SessionEnd | Stop | StopFailure`。P1 才可增加 `UserPromptSubmit | PreCompact | PostCompact | SubagentStart | SubagentFinalize | SubagentStop | TaskCreated | TaskCompleted`，且必须以独立 minor schema 与 unavailable gate 发布；不能把 P1 event 当作 P0 完成前置。`SubagentEnd`、`TaskAssigned` 不作为这些 requirement ID 的 alias，若未来需要必须另立 Contract。

## CTR-ITEM-15-001 注册输入

    interface HookDefinition {
      id: string;
      version: string;
      events: readonly HookEventType[];
      priority: number;
      filter?: HookFilter;
      handler:
        | { kind: "callback"; callbackId: string }
        | { kind: "command"; commandTemplateRef: ExactRef<"command-template"> }
        | {
            kind: "http";
            endpointRef: ExactRef<"network-endpoint">;
            configRef: ExactRef<"hook-http-config">;
          }
        | {
            kind: "prompt";
            contractRef: ExactRef<"app-contract">;
            functionRef: ExactRef<"product-function">;
            modelResolutionRef: ExactRef<"model-resolution-receipt">;
            configRef: ExactRef<"hook-prompt-config">;
          };
      timeoutMs: number;
      capabilityIsland: CapabilityIsland;
      retrySafety: "pure" | "idempotent_by_delivery_key" | "non_idempotent"; // P0 Domain classifyHookRetrySafetyV1({ retrySafety })；未知字面 HOOK_OUTPUT_INVALID
    }

`CapabilityIsland` 在当前 HEAD 只是未闭合的设计占位符，不是可消费的公共/前置 V1 类型。ITEM-15 负责定义 Hook declarative capability ceiling 的 shape、exact identity/fingerprint 与 snapshot 绑定；它如何进入既有 permission snapshot / Effect 求交仍由 `BLOCK-ITEM-15-002-02` 决策。`VerifiedPermissionSnapshotV1` 只证明 ITEM-12 current revalidate 后的 permission snapshot ref/hash，不能替代 Hook ceiling。

register 使用 idempotencyKey；update/remove 使用 expectedRevision。P0 只保证 callback/command；http/prompt 需 capability negotiation，所有 P1 exact refs/fingerprints 必须随 Hook snapshot 冻结。

## CTR-ITEM-15-002 事件输入

HookEvent 仅携带 event type、owner/session/operation refs、exact subject ref、safe summary、resource refs 和 trace context。不得携带 credential、裸路径、Provider raw frame 或任意大正文。

## CTR-ITEM-15-003 Hook 输出

    type HookOutcome =
      | { kind: "continue"; annotations?: readonly SafeAnnotation[] }
      | { kind: "block"; reasonCode: string }
      | { kind: "rewrite"; canonicalInput: CanonicalValue; annotations?: readonly SafeAnnotation[] };

只有明确允许 rewrite 的 pre event 可返回 rewrite。post event 只能 continue/annotation；不能改变既成 Tool/Session terminal truth。

## CTR-ITEM-15-004 Ordering 与 failure

同一 snapshot 内按 priority 升序、registration sequence、Hook exact id 排序并串行执行。pre Hook timeout/throw 默认 fail-closed；post/failure Hook 错误记录为独立 Hook receipt，不覆盖原操作结果。递归深度和同 event 重入必须有界。P0 Domain `classifyHookFailurePolicyV1({ eventType, failureKind })` 只投影本段与 BEH-ITEM-15-014 的 timeout/throw 列：`failureKind ∈ timeout | throw`。未登记 event/policy 一律 `HOOK_EVENT_UNSUPPORTED`。缺字段、extra-key 一律 `HOOK_OUTPUT_INVALID`。不发明 `HOOK_FAILURE_POLICY_INVALID`。不把 continue/block/rewrite 再做成第三套 outcome。

## CTR-ITEM-15-005 Tool 集成

PreToolUse 顺序为：基础 schema/canonicalize → Hook chain → 最终 schema/canonicalize → ITEM-12 policy → ITEM-10 approval/Effect identity。任何 rewrite 都使先前缓存的 policy/grant 无效。

## CTR-ITEM-15-006 Command/外部 handler

command Hook 通过 ITEM-14/13 与 EffectPipeline 执行，受 bounded argv、timeout、output limit 和 Hook declarative capability ceiling。

P1 `http` / `prompt` 必须复用同一 Hook invocation/receipt 与 canonical Effect owner，不能成为 middleware/callback 旁路：

- `http` 冻结 exact endpoint/config/implementation fingerprint，默认 Effect class=`unknown`；先以 `owner + session + operation + hookRef + deliveryKey + handler refs + canonical input hash + permission snapshot hash` prepare Effect，再经 ITEM-12 Policy/Approval、ITEM-10 fence，最后由 Host network port 对 DNS/redirect/endpoint binding 逐跳复验。Public/handler input 不接收 header、cookie、credential 或任意 body；Host 只为 exact endpoint 注入 opaque credential，响应 cookie 不进入 cookie jar。
- `prompt` 冻结 exact App Contract、Product Function、Model resolution/config fingerprint，默认 Effect class=`unknown`；同样先 prepare/authorize/fence，再只通过 ITEM-05 Product Function / ITEM-03 Model Call canonical path dispatch。Prompt handler 不直接取得 Provider adapter、credential、raw reasoning 或 transport；模型输出先过 exact output Contract，只有 schema-valid `HookOutcome` 可提交。
- 两类 handler 的有效 capability 必须是 `Hook declarative capability ceiling ∩ current Run/Tool/Host/Policy ceiling`。ITEM-12 的 current revalidate / stale 语义已闭合；只有架构决策选择把 Hook contribution 纳入 permission snapshot preimage 时，才需要 ITEM-12 amendment。否则必须在 canonical Effect authorize/fence 链明确同一求交点，不能建立第二求值器。Approval 是 single-use 且绑定 handler exact refs/fingerprint；event、config、model resolution 或 input 任一变化使旧 grant 失效。
- missing/disabled/stale config、attachment/endpoint/model/contract mismatch、credential/Host enforcement/capability unavailable 在 fence 前返回 `HOOK_HANDLER_UNAVAILABLE` 或 `HOOK_CAPABILITY_DENIED`，外部 dispatch=0。禁止 fallback 到 callback、command、另一 endpoint、另一 model/provider、`web-fetch` 或无凭证模式。
- fence 前 cancel/timeout 令 dispatch=0；fence 后必须传播 AbortSignal。可证明 known-no-effect 才能 terminal fail/cancel；已 dispatch 且无 durable downstream receipt 时 HookReceipt=`reconciliation_required`，自动 retry/fallback=0。只有 terminal committed receipt 可按同一 deliveryKey/fingerprint replay；changed fingerprint 返回 `IDEMPOTENCY_CONFLICT`。
- request/event/error/audit/receipt 只含 exact refs、hash、safe summary 和 ResultResourceRef；prompt/body/model output、Authorization、cookie、secret 与裸 endpoint/path 不得进入公共投影。HTTP response 或模型正文超过 bounded inline outcome 时必须先进入 ResultResource，再由 validated outcome 引用。

Mock/scripted port 必须复用 exact selection、Effect identity、policy decision、cancel/reconcile、redaction 与 no-fallback 状态机，但不得声称证明真实 Host network isolation、credential injection 或 Provider policy。

## CTR-ITEM-15-007 错误

| code | category | retryable | recovery |
|---|---|---|---|
| HOOK_NOT_FOUND | validation | false | none |
| HOOK_VERSION_STALE | conflict | true | resume |
| HOOK_EVENT_UNSUPPORTED | validation | false | none |
| HOOK_OUTPUT_INVALID | validation | false | none |
| HOOK_BLOCKED | policy | false | none |
| HOOK_TIMEOUT | unavailable | true | retry |
| HOOK_HANDLER_UNAVAILABLE | unavailable | true | resume |
| HOOK_HANDLER_CONFIG_STALE | conflict | true | resume |
| HOOK_HANDLER_OUTCOME_UNKNOWN | reconciliation | false | reconcile |
| HOOK_EVENT_SOURCE_UNAVAILABLE | unavailable | false | resume |
| HOOK_EVENT_SOURCE_GAP | persistence | true | resume |
| HOOK_REENTRANCY_LIMIT | policy | false | none |
| HOOK_CAPABILITY_DENIED | policy | false | none |

## CTR-ITEM-15-008 Mock

MockHookBus 使用生产 ordering、filter、outcome validation 与 failure policy。callback 由 fixture 注册；command/http/prompt 只用脚本化下游 port，不能声称真实 OS/网络安全。

## CTR-ITEM-15-009 Consumer

Consumer 注册 callback identity 和 manifest，订阅 Hook receipts/audit，并通过 Plugin 引用 exact Hook ref。Consumer 不获得内部 Tool input、secret 或绕过 Runtime 调 handler 的能力。

## CTR-ITEM-15-010 Versioning

event payload、outcome、ordering、failure policy 与 handler kind 均版本化。改变 pre Hook 默认失败策略、允许新 rewrite 点或扩大 payload 属 breaking/security review；新增只读 post event 可兼容。

## CTR-ITEM-15-011 P0 lifecycle event catalog

`SessionStart` 只在 Session/Run identity 与 frozen resolution receipt durable 后触发；`SessionEnd` 只投影已提交 terminal truth。`Stop` 在 control command 被接受、开始停止新工作时触发；`StopFailure` 在停止无法证明完成或出现 unknown Effect 时触发。每个 payload 必含 source canonical event ref、owner/session/run/operation exact refs、cause/status enum、idempotent delivery key 和 bounded deadline；不含正文。重复 delivery 复用同一 Hook receipt。

## CTR-ITEM-15-012 PostToolUse / PostToolUseFailure

`PostToolUse` 只消费已提交 ToolReceipt；`PostToolUseFailure` 消费稳定 error code、attempt/effect state 与 safe causeRef。两者均为 observation-only，不能 rewrite、把 failed/unknown 改成 success、触发目标 Tool retry，或阻塞已提交终态。若 post Hook 自身失败，产生独立 Hook receipt，并保留原 Tool truth。

## CTR-ITEM-15-013 P1 lifecycle event catalog / order / replay / redaction

P1 catalog 只有以下八种 exact event；每种都消费 owning Item 的 canonical event/receipt，不建立 Prompt、Compaction、TaskBoard 或 Subagent 第二状态源：

| Event | Source boundary | Allowed outcome / failure |
|---|---|---|
| `UserPromptSubmit` | ITEM-08 已验证并 durable 的 exact Turn input，且在新 Model/Tool dispatch 前 | `continue | block | rewrite`；rewrite 只能返回同 owner 的 bounded prompt/context resource refs，重新验证/指纹；failure fail closed，new dispatch=0 |
| `PreCompact` | ITEM-11 exact compaction Operation 已 prepared、source Context fingerprint 与 strategy/budget 已冻结，commit 前 | `continue | block`；不能改正文/strategy/owner；failure fail closed，compaction commit=0 |
| `PostCompact` | ITEM-11 compaction receipt、output Context/ResultResource 与 journal commit 已 durable 后 | continue/annotation only；failure 为独立 Hook receipt，不回滚 compaction |
| `SubagentStart` | ITEM-17 child Run identity、parent link、permission/model/context snapshots 已 durable，child 首个工作 dispatch 前 | `continue | block`；failure fail closed，child work dispatch=0；不删除已 durable identity |
| `SubagentFinalize` | ITEM-17 candidate result/evidence 已 durable、terminal success CAS 前 | `continue | block | annotation`；failure fail closed，terminal success commit=0 |
| `SubagentStop` | ITEM-17 stop/terminal/reconciliation truth 已 durable 后 | continue/annotation only；不能阻止 stop 或把 unknown 改 success |
| `TaskCreated` | ITEM-09 Board mutation receipt 与 node revision 已 durable 后 | continue/annotation only；不能 uncreate/rewrite task |
| `TaskCompleted` | ITEM-09 terminal node receipt 与 Board revision 已 durable 后 | continue/annotation only；不能改 terminal state 或触发 task retry |

P1 envelope schema 独立为 additive minor：

```ts
type P1HookEventType =
  | "UserPromptSubmit" | "PreCompact" | "PostCompact"
  | "SubagentStart" | "SubagentFinalize" | "SubagentStop"
  | "TaskCreated" | "TaskCompleted";

interface P1LifecycleHookEventEnvelope {
  schemaVersion: 2;
  eventRef: ExactRef<"event">;
  sourceEventRef: ExactRef<"event">;
  sourceCursor: string;
  sourceSequence: number;
  deliveryKey: string;
  type: P1HookEventType;
  sessionRef: ExactRef<"session">;
  runRef: ExactRef<"agent-run">;
  operationRef: ExactRef<"operation">;
  subjectRef: HookSubjectRef;
  causalParentRefs: readonly HookSubjectRef[]; // <= 8
  safeSummary?: string; // <= 512 bytes
  resourceRefs: readonly ExactRef<"result-resource">[]; // <= 16
  capabilityState: "available";
  deadlineAt: string;
}
```

Producer capability、exact subject/source receipt 与 owner/session/run linkage 必须在 delivery 前验证。若 producer 未装配/声明 unavailable、source cursor gap、source receipt missing/corrupt 或 refs 跨 owner，返回 `HOOK_EVENT_SOURCE_UNAVAILABLE | HOOK_EVENT_SOURCE_GAP | HOOK_OUTPUT_INVALID`；不得合成 event、借 P0 event 代替、跳到 latest ref 或触发 handler。

跨 event 的可观察顺序以 ITEM-04 source cursor/sequence 与 owning state machine 的 causal boundary 为准；HookBus 不按 wall clock 重排。单 event 内继续按 `priority → registrationSequence → hook exact id`。`PreCompact` 必须先于同一 compaction receipt 的 `PostCompact`；`SubagentStart` 先于该 child 的首个 work event，`SubagentFinalize` 在 candidate durable 之后、terminal success CAS 之前，`SubagentStop` 不早于 stop/terminal truth；`TaskCreated` 不晚于同 node 可被 assignment/execute 消费，`TaskCompleted` 不早于 terminal commit。并发 child/task 可以交错，但每个 source chain 的 sequence 单调且 receipt 保留 original cursor。

`deliveryKey = hash(event schema version + event type + sourceEventRef + sourceSequence + exact subjectRef + owner/session/run)`。同 `hookRef + deliveryKey + event fingerprint` 最多一个 committed receipt；恢复重复投递只返回原 receipt，changed fingerprint 为 `IDEMPOTENCY_CONFLICT`。Pre event 在 handler outcome unknown 时按 retrySafety 处理，证据不足即 reconciliation；post event failure 只写独立 receipt。

Envelope、receipt、error、audit 只允许 exact refs、closed enum、bounded safe summary、hash/size/count 和 ResultResourceRef。原始 user prompt、compaction before/after正文、child transcript/result正文、task description、credential、路径、reasoning/provider raw frame 泄漏次数为零；需要正文的 handler 必须同时通过 event resource authorization 与 Hook declarative capability ceiling，输出仍只能是 bounded/typed outcome。P1 Mock 复用 catalog/order/replay/redaction/unavailable 状态机，但 capability manifest 必须说明它不证明真实 producer durability。

## 完整 public / port signatures

```ts
type HookRegistrationState = "active" | "disabled" | "tombstoned"; // P0 Domain classifyHookRegistrationStateV1({ state })；未知字面 HOOK_OUTPUT_INVALID
type HookInvocationState =
  | "prepared"
  | "running"
  | "continued"
  | "blocked"
  | "failed"
  | "reconciliation_required";

type HookRef = ExactRef<"hook">;
type HookReceiptRef = ExactRef<"hook-receipt">;

interface HookSnapshot {
  schemaVersion: 1;
  ref: HookRef;
  state: HookRegistrationState;
  revision: number;
  definition: HookDefinition;
  registrationSequence: number;
  definitionFingerprint: string;
}

interface HookEventEnvelope {
  schemaVersion: 1; // leftover 钉数字 1；event 核心信封 P0 Domain validateHookEventEnvelopeCoreV1：闭集恰好 { schemaVersion, eventRef, type, subjectRef, deadlineAt }。禁止抽出 EFFECT。禁止抽出 001-G。禁止独立 { eventRef }。禁止 leftover 钉 deliveryKey identity
  eventRef: ExactRef<"event">; // leftover 钉闭集 { kind, id, revision }；kind==="event"
  deliveryKey: string; // extra；合同写 hash 公式，禁止 leftover 钉 identity
  type: HookEventType; // leftover 钉 P0 七字面 PreToolUse|PostToolUse|PostToolUseFailure|SessionStart|SessionEnd|Stop|StopFailure。P1 八字面 HOOK_EVENT_UNSUPPORTED。未知字符串 HOOK_EVENT_UNSUPPORTED。非 string HOOK_OUTPUT_INVALID。不另建 classify。不调 001-G / 001-A
  sessionRef?: ExactRef<"session">; // leftover 钉闭集 { kind, id, revision }；kind==="session"；event sessionRef 信封 P0 Domain validateHookEventEnvelopeSessionV1：闭集恰好 EVENT 五键 + sessionRef。必须抽出 EVENT 五键调用 validateHookEventEnvelopeCoreV1，不得把 sessionRef 喂给 EVENT。禁止独立 { sessionRef }。缺 sessionRef 不得退回 EVENT。禁止 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界。禁止 dual-required。runRef extra
  runRef?: ExactRef<"agent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="agent-run"；event runRef 信封 P0 Domain validateHookEventEnvelopeRunV1：闭集恰好 SESS 六键 + runRef。必须抽出 SESS 六键调用 validateHookEventEnvelopeSessionV1，不得把 runRef 喂给 SESS。禁止独立 { runRef }。缺 runRef 不得退回 SESS。禁止 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界。禁止 dual-required。sessionRef 已由 SESS 收口。turnRef extra
  turnRef?: ExactRef<"turn">; // leftover 钉闭集 { kind, id, revision }；kind==="turn"；event turnRef 信封 P0 Domain validateHookEventEnvelopeTurnV1：闭集恰好 ARUN 七键 + turnRef。必须抽出 ARUN 七键调用 validateHookEventEnvelopeRunV1，不得把 turnRef 喂给 ARUN。禁止独立 { turnRef }。缺 turnRef 不得退回 ARUN。禁止 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界。禁止 dual-required。runRef 已由 ARUN 收口。iterationRef extra
  iterationRef?: ExactRef<"agent-iteration">; // leftover 钉闭集 { kind, id, revision }；kind==="agent-iteration"；event iterationRef 信封 P0 Domain validateHookEventEnvelopeIterationV1：闭集恰好 ATRN 八键 + iterationRef。必须抽出 ATRN 八键调用 validateHookEventEnvelopeTurnV1，不得把 iterationRef 喂给 ATRN。禁止独立 { iterationRef }。缺 iterationRef 不得退回 ATRN。禁止 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界。禁止 dual-required。turnRef 已由 ATRN 收口。modelCallRef extra
  modelCallRef?: ExactRef<"model-call">; // leftover 钉闭集 { kind, id, revision }；kind==="model-call"；event modelCallRef 信封 P0 Domain validateHookEventEnvelopeCallV1：闭集恰好 ITER 九键 + modelCallRef。必须抽出 ITER 九键调用 validateHookEventEnvelopeIterationV1，不得把 modelCallRef 喂给 ITER。禁止独立 { modelCallRef }。缺 modelCallRef 不得退回 ITER。禁止 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界。禁止 dual-required。iterationRef 已由 ITER 收口。operationRef extra
  operationRef?: ExactRef<"operation">; // leftover 钉闭集 { kind, id, revision }；kind==="operation"；event operationRef 信封 P0 Domain validateHookEventEnvelopeOperationV1：闭集恰好 CALL 十键 + operationRef。必须抽出 CALL 十键调用 validateHookEventEnvelopeCallV1，不得把 operationRef 喂给 CALL。禁止独立 { operationRef }。缺 operationRef 不得退回 CALL。禁止 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界。禁止 dual-required。modelCallRef 已由 CALL 收口。deliveryKey extra
  subjectRef: HookSubjectRef; // leftover 钉 ExactRef 三键；kind 十字面 tool|tool-receipt|session|agent-run|turn|agent-iteration|model-call|operation|task-assignment|subagent-run。未知 kind HOOK_OUTPUT_INVALID
  safeSummary?: string; // extra；P0 无字节界，禁止 leftover 钉 512
  resourceRefs: readonly ExactRef<"result-resource">[]; // extra；P0 数组长度未钉，禁止 leftover 钉
  deadlineAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不解 Date / ISO
}

interface HookReceipt {
  schemaVersion: 1; // leftover 钉数字 1；receipt 核心信封 P0 Domain validateHookReceiptCoreV1：闭集恰好 { schemaVersion, ref, hookRef, sourceEventRef, state, replayed }。禁止抽出 SNAP。禁止独立 { ref }。禁止 leftover 钉 deliveryKey identity。effectRef extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 验收
  ref: HookReceiptRef; // leftover 钉闭集 { kind, id, revision }；kind==="hook-receipt"
  hookRef: HookRef; // leftover 钉同形；kind==="hook"
  sourceEventRef: ExactRef<"event">; // leftover 钉同形；kind==="event"
  deliveryKey: string; // extra；合同写 hash 公式，禁止 leftover 钉 identity
  state: HookInvocationState; // leftover 钉六字面 prepared|running|continued|blocked|failed|reconciliation_required；未知字面 HOOK_OUTPUT_INVALID。不另建 classify
  outcome?: HookOutcome; // extra；001-A 是 event×kind 判定，不是 receipt 字面，禁止 leftover 钉
  errorCode?: string; // extra；合同无 identity 上界，禁止 leftover 钉
  handlerAttemptRef?: ExactRef<"attempt">; // leftover 钉 ExactRef<"attempt"> 三键；kind==="attempt"；receipt handlerAttemptRef 信封 P0 Domain validateHookReceiptAttemptV1：闭集恰好 RCPT 六键 + handlerAttemptRef。必须抽出 RCPT 六键调用 validateHookReceiptCoreV1，不得把 handlerAttemptRef 喂给 RCPT。禁止独立 { handlerAttemptRef }。禁止缺 handlerAttemptRef 退回 RCPT。禁止 leftover 钉 deliveryKey identity / outcome / timeoutMs / effectRef
  effectRef?: ExactRef<"effect">; // leftover 钉 ExactRef<"effect"> 三键；kind==="effect"；receipt effectRef 信封 P0 Domain validateHookReceiptEffectV1：闭集恰好 ATTEMPT 七键 + effectRef。必须抽出 ATTEMPT 七键调用 validateHookReceiptAttemptV1，不得把 effectRef 喂给 ATTEMPT。禁止独立 { effectRef }。禁止缺 effectRef 退回 ATTEMPT。禁止 leftover 钉 deliveryKey identity / outcome / timeoutMs。禁止与 handlerAttemptRef 绑成双 NEW optional（handlerAttemptRef 已由 ATTEMPT 收口）。RCPT+effectRef 信封 P0 Domain validateHookReceiptJoinV1：闭集恰好 RCPT 六键 + effectRef。JOIN 抽出 RCPT，不是 wrapping RCPT leftover-pin handlerAttemptRef。必须抽出 RCPT 六键调用 validateHookReceiptCoreV1，不得把 effectRef 喂给 RCPT。禁止独立 { effectRef }。禁止抽出 ATTEMPT/EFFECT。禁止 wrapping RCPT leftover-pin handlerAttemptRef。禁止 wrapping ATTEMPT leftover-pin effectRef。禁止 wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs。禁止 wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary。禁止 dual-required。缺 effectRef 不得退回 RCPT。handlerAttemptRef extra
  replayed: boolean; // leftover 钉 typeof boolean；true 与 false 均合法
}

interface HookFacade {
  register(input: { definition: HookDefinition; idempotencyKey: string }):
    Promise<HookSnapshot>;
  update(input: {
    hookRef: HookRef;
    definition: HookDefinition;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<HookSnapshot>;
  remove(input: {
    hookRef: HookRef;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<HookSnapshot>;
  get(ref: HookRef): Promise<HookSnapshot>;
  list(input: { states?: readonly HookRegistrationState[]; cursor?: string; limit: number }):
    Promise<{ items: readonly HookSnapshot[]; nextCursor?: string }>;
  getReceipt(ref: HookReceiptRef): Promise<HookReceipt>;
  listReceipts(input: {
    operationRef?: ExactRef<"operation">;
    cursor?: string;
    limit: number;
  }): Promise<{ items: readonly HookReceipt[]; nextCursor?: string }>;
}

interface HookBusPort {
  deliver(input: {
    event: HookEventEnvelope;
    frozenHookRefs: readonly HookRef[];
    abortSignal?: AbortSignal;
  }): Promise<{ receipts: readonly HookReceipt[]; finalOutcome: HookOutcome }>;
}

// ACT-ITEM-15-002 target only；当前不得实现：HookSnapshot / HookEventEnvelope
// 尚无单一 accepted V1 source，且 declarative capability ceiling 决策未闭合。
interface HookRepositoryPort {
  create(input: HookCreateRecord): Promise<HookSnapshot>;
  compareAndSet(input: HookMutationRecord): Promise<HookSnapshot>;
  get(ref: HookRef): Promise<HookSnapshot | undefined>;
  list(input: HookRepositoryQuery): Promise<HookRepositoryPage>;
}

interface HookReceiptPort {
  claim(input: { hookRef: HookRef; deliveryKey: string; fingerprint: string }):
    Promise<"claimed" | HookReceipt>;
  commit(input: HookReceiptCommit): Promise<HookReceipt>;
  markReconciliationRequired(input: HookUnknownCommit): Promise<HookReceipt>;
}

interface HookHandlerPort {
  invoke(input: {
    hook: HookSnapshot;
    event: HookEventEnvelope;
    abortSignal?: AbortSignal;
  }): Promise<unknown>; // runtime candidate；不是已验证 HookOutcome
}
```

**Aggregate producer：** `ACT-ITEM-15-016` / ITEM-15 Domain owner 负责完整 P0 `HookEventEnvelope`，可先进入设计；直接 exit 是 closed V1 compile result、复用 accepted event 子 validator 的组合测试与 architecture 门 accepted。`ACT-ITEM-15-017` / ITEM-15 Domain owner 负责完整 repository `HookSnapshot`，但显式依赖 `BLOCK-ITEM-15-002-02` 的 declarative capability ceiling 决策；直接 exit 是 closed V1 compile result、组合测试与 architecture 门 accepted。本轮不新建 WO 页；两者都具有独立可观察行为，待 Contract 稳定后各自只生成一份 JIT WO，不再拆微切片。

**Handler output trust boundary：** `HookHandlerPort` 返回 adapter/runtime candidate，不能因 TypeScript shape 被视为可信 `HookOutcome`。candidate 产生时，handler-side callback/command EffectPipeline 可能已经执行并形成 Effect receipt、unknown 或 reconciliation 事实；这些事实必须保留。后继 `ACT-ITEM-15-004` HookBus 必须在该 candidate 派生的 HookReceipt terminal outcome / chain decision commit 前调用 accepted `classifyHookOutcomeV1({ eventType: event.type, outcome: candidate })`。invalid candidate=`HOOK_OUTPUT_INVALID`；target/new-work dispatch=0，rewrite/annotation apply=0；不得回滚或覆盖既有 handler-side Effect/receipt/unknown/reconciliation，也不得伪称 handler 未执行。后续是否写独立 failed receipt 只按既有 event failure policy 处理。Port/adapter 不复制 validator，不把 candidate cast 成 `HookOutcomeV1`。

**ACT-ITEM-15-002 readiness note（当前 HEAD）：** 上述 repository/handler 签名仍是 Item 目标，不是可执行 Port Contract。accepted `HookSnapshotCoreV1` 明确不含 `definitionFingerprint`/timed definition；accepted event core/ref 信封明确不含 `deliveryKey`、`resourceRefs`、bounded `safeSummary`；accepted timed definition 明确不含 declarative capability ceiling。实现者不得在 Port 文件内复制/拼接这些 aggregate，或把 `VerifiedPermissionSnapshotV1` 当 capability ceiling/authority token。必须先关闭 `BLOCK-ITEM-15-002-01/02` 并由 `ACT-ITEM-15-016`、`ACT-ITEM-15-017` 产出 accepted aggregate，再把本节改成引用单一 accepted source 的 exact V1 签名。

### Item-owned DTO 闭包

```ts
type HookEventType =
  | "PreToolUse" | "PostToolUse" | "PostToolUseFailure"
  | "SessionStart" | "SessionEnd" | "Stop" | "StopFailure"
  | "UserPromptSubmit" | "PreCompact" | "PostCompact"
  | "SubagentStart" | "SubagentFinalize" | "SubagentStop"
  | "TaskCreated" | "TaskCompleted"; // P0 七字面 leftover 钉于 event 核心信封 type 字段 validateHookEventEnvelopeCoreV1；P1 八字面 HOOK_EVENT_UNSUPPORTED。不另建 classifyHookEventTypeV1。001-G leftover 钉 events 数组，不得把单 type 包成 { events } 喂给 001-G
type HookSubjectRef =
  | ExactRef<"tool"> | ExactRef<"tool-receipt"> | ExactRef<"session">
  | ExactRef<"agent-run"> | ExactRef<"turn"> | ExactRef<"agent-iteration">
  | ExactRef<"model-call"> | ExactRef<"operation"> | ExactRef<"task-assignment">
  | ExactRef<"subagent-run">; // leftover 钉 ExactRef 三键；kind 十字面；event 核心信封 P0 Domain validateHookEventEnvelopeCoreV1。未知 kind HOOK_OUTPUT_INVALID

interface HookFilter {
  subjectKinds?: readonly string[];
  operationKinds?: readonly string[];
  reasonCodes?: readonly string[];
}

interface SafeAnnotation { key: string; value: string; }

interface HookCreateRecord {
  ownerFingerprint: string;
  definition: HookDefinition;
  definitionFingerprint: string;
  idempotencyKey: string;
}

type HookMutationRecord =
  | {
      kind: "update";
      hookRef: HookRef;
      expectedRevision: number;
      definition: HookDefinition;
      definitionFingerprint: string;
      idempotencyKey: string;
    }
  | {
      kind: "tombstone";
      hookRef: HookRef;
      expectedRevision: number;
      idempotencyKey: string;
    };

interface HookRepositoryQuery {
  ownerFingerprint: string;
  states?: readonly HookRegistrationState[];
  cursor?: string;
  limit: number;
}

interface HookRepositoryPage {
  items: readonly HookSnapshot[];
  nextCursor?: string;
}

interface HookReceiptCommit {
  hookRef: HookRef;
  sourceEventRef: ExactRef<"event">;
  deliveryKey: string;
  eventFingerprint: string;
  terminalState: "continued" | "blocked" | "failed";
  outcome?: HookOutcome;
  errorCode?: string;
  handlerAttemptRef?: ExactRef<"attempt">;
  effectRef?: ExactRef<"effect">;
}

interface HookUnknownCommit {
  hookRef: HookRef;
  sourceEventRef: ExactRef<"event">;
  deliveryKey: string;
  eventFingerprint: string;
  handlerAttemptRef: ExactRef<"attempt">;
  effectRef?: ExactRef<"effect">;
  reasonCode: "callback-outcome-unknown" | "effect-outcome-unknown";
}
```

`ExactRef`、`AbortSignal`、`CanonicalValue` 属公共/前置 Contract，ITEM-15 逐字消费且不得重定义。`CapabilityIsland` 不是当前公共/前置 Contract；它只是 CTR-ITEM-15-001 的未闭合占位符，必须由 `BLOCK-ITEM-15-002-02` 收口为 Hook declarative capability ceiling 或经架构决策删除/替换。字符串 filter/annotation 各字段 UTF-8 ≤256 bytes、数组各≤64；未知字段 fail closed。

Public facade 不接受 owner/app/principal；OwnerScope 由 Runtime 注入。`callbackId` 是 composition attachment key，不是可执行 callback。handler Port 不返回 raw command/network/model response。

reasoning/tool/text lane 的 `available | partial | unavailable`、Call/Iteration/Run/Turn 状态与 retry linkage 分别只来自 `CTR-ITEM-03-004`、`CTR-ITEM-03-007`、`CTR-ITEM-04-002`、`CTR-ITEM-04-008`、`CTR-ITEM-08-002`、`CTR-ITEM-08-006` 的 canonical event projection；Hook payload 只附对应 exact refs/safe summary，不拥有或重算 lane truth。

## event failure policy 与重放不变量

| Event | outcome | handler failure | chain continuation |
|---|---|---|---|
| `PreToolUse` | continue/block/rewrite | fail closed；Tool dispatch=0 | block/failure 停止；continue/rewrite 继续 |
| `SessionStart` | continue/block | 首个 Turn 前 fail closed | block/failure 停止启动工作，不删除已 durable identity |
| `PostToolUse` / `PostToolUseFailure` | continue/annotation only | 独立 failed receipt | 总是继续，不改变 Tool truth |
| `SessionEnd` / `Stop` / `StopFailure` | continue/annotation only | 独立 failed receipt | 总是继续，不阻塞安全 stop/terminal truth |
| `UserPromptSubmit` | continue/block/rewrite bounded refs | fail closed；new model/tool dispatch=0 | block/failure停止；rewrite重验后继续 |
| `PreCompact` / `SubagentStart` | continue/block | fail closed；target commit/work dispatch=0 | block/failure停止目标新工作 |
| `PostCompact` / `SubagentStop` / `TaskCreated` / `TaskCompleted` | continue/annotation only | 独立 failed receipt | 总是继续，不改变 source truth |
| `SubagentFinalize` | continue/block/annotation | fail closed；child terminal commit=0 | 终止前唯一 blocking review hook；不改写 post-terminal `SubagentStop` |

- 同一 `hookRef + deliveryKey + event fingerprint` 最多一个 committed receipt。同 key 不同 fingerprint 为 `IDEMPOTENCY_CONFLICT`。
- `pure|idempotent_by_delivery_key` callback 在无 committed outcome 且可证明未外部 dispatch 时可重试；`non_idempotent` callback outcome 未知直接 `reconciliation_required`。
- command/http/prompt 的副作用严格使用 canonical Effect class：`safe_read | mutating_local | mutating_external | user_visible_effect | unknown`，以及 canonical Effect state；Hook 不发明第二套 effect taxonomy。http/prompt default=`unknown`，只有 exact versioned handler config + Policy 能显式收紧，不能由 handler 自报 `safe_read`。
- recursion depth 上限 8；检测相同 `hookRef,eventRef` cycle 立即 `HOOK_REENTRANCY_LIMIT`。

## 扩展错误与版本规则

除 `CTR-ITEM-15-007` 外还冻结：

| code | category | retryable | recovery |
|---|---|---:|---|
| `HOOK_SNAPSHOT_CORRUPT` | persistence | false | none |
| `HOOK_RECEIPT_NOT_FOUND` | validation | false | none |
| `HOOK_RECEIPT_UNKNOWN` | reconciliation | false | reconcile |
| `HOOK_CALLBACK_RETRY_UNSAFE` | reconciliation | false | reconcile |
| `HOOK_CURSOR_INVALID` | validation | false | none |
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |

safeContext 只含 lower-kebab exact refs、revision、state、reason code、limit/hash；无正文、路径、argv、secret。

Hook snapshot schema、P0/P1 event payload schema、handler attachment protocol、receipt schema 分别版本化。改变 retrySafety、event vocabulary/failure table、source-causal ordering、rewrite point、Effect mapping、exact handler selection、redaction/no-fallback 或 default reentrancy 属 breaking/security change；P1 event/handler 必须 capability gate + additive minor。

## CTR-ITEM-15-014 `SubagentFinalize` pre-terminal hook（P1）

`SubagentFinalize` 只能在 ITEM-17 child 已有 candidate result/evidence、但 terminal state 尚未提交时触发。Payload 只含 child/Run/assignment exact refs、candidate ResultResource/evidence refs、frozen refinement strategy ref、remaining budget 与 safe summary；不含 raw transcript/reasoning/secret/path。Outcome 固定为 `continue | block | annotate`；block/handler failure/timeout 使 terminal success commit=0，后续由 ITEM-17 按冻结 refinement policy 处理。一旦 child terminal 已 durable，该 Hook 不得补发或改写事实；post-terminal `SubagentStop` 继续保持 observation-only。

## CTR-ITEM-15-015 Hook outcome domain（001-A）

`WO-ITEM-15-001-A` 已验收 `classifyHookOutcomeV1` 的 P0 event × kind 判定。不实现 bus、registry 或 fingerprint。

- **Surface：** `packages/sdk/src/hooks/domain/hook-outcome.ts#classifyHookOutcomeV1`。无 public export。
- **输入 / 输出：** closed `{ eventType, outcome }` → frozen `{ outcome }`。
- **稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`。
- **Mock / 消费方：** focused `FX-ITEM-15-011`。后继 001 bus。
- **版本：** `1`。bus/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-15-016 Hook order domain（001-B）

`WO-ITEM-15-001-B` 已验收 `orderHooksV1` 的 snapshot 全序。不实现 bus 或 registry。

- **Surface：** `packages/sdk/src/hooks/domain/hook-order.ts#orderHooksV1`。无 public export。
- **输入 / 输出：** closed `{ hooks }` → frozen `{ hooks }`。
- **稳定错误：** `HOOK_ORDER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-012`。后继 001 bus。
- **版本：** `1`。bus/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-15-017 Hook reentrancy domain（001-C）

`WO-ITEM-15-001-C` 已验收 `checkHookReentrancyV1` 的 depth/cycle。不实现 bus。

- **Surface：** `packages/sdk/src/hooks/domain/hook-reentrancy.ts#checkHookReentrancyV1`。无 public export。
- **输入 / 输出：** closed `{ stack, next }` → frozen `{ stack }`。
- **稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_REENTRANCY_LIMIT`。
- **Mock / 消费方：** focused `FX-ITEM-15-013`。后继 001 bus。
- **版本：** `1`。bus/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-15-018 Hook failure-policy domain（001-D）

`WO-ITEM-15-001-D` 已验收 `classifyHookFailurePolicyV1` 的 timeout/throw 表投影。不实现 bus 或 outcome。

- **Surface：** `packages/sdk/src/hooks/domain/hook-failure-policy.ts#classifyHookFailurePolicyV1`。无 public export。
- **输入 / 输出：** closed `{ eventType, failureKind }` → frozen `{ failClosed, independentFailedReceipt, stopChain }`。
- **稳定错误：** `HOOK_EVENT_UNSUPPORTED`、`HOOK_OUTPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-014`。后继 001 bus。
- **版本：** `1`。bus/outcome/001 整页进入本切片为 breaking。

## CTR-ITEM-15-019 Hook retrySafety domain（001-E）

`WO-ITEM-15-001-E` 已验收 `classifyHookRetrySafetyV1` 的三字面。不实现 bus 或 deliveryKey hash。

- **Surface：** `packages/sdk/src/hooks/domain/retry-safety.ts#classifyHookRetrySafetyV1`。无 public export。
- **输入 / 输出：** closed `{ retrySafety }` → frozen `{ retrySafety }`。
- **稳定错误：** `HOOK_OUTPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-015`。后继 001 bus。
- **版本：** `1`。bus/deliveryKey/001 整页进入本切片为 breaking。

## CTR-ITEM-15-020 Hook registration-state domain（001-F）

`WO-ITEM-15-001-F` 已验收 `classifyHookRegistrationStateV1` 的三字面。不实现 persist 或 bus。

- **Surface：** `packages/sdk/src/hooks/domain/registration-state.ts#classifyHookRegistrationStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `HOOK_OUTPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-016`。后继 001 registry。
- **版本：** `1`。bus/persist/001 整页进入本切片为 breaking。

## CTR-ITEM-15-021 Hook events 数组 domain（001-G）

`WO-ITEM-15-001-G` 冻结 `validateHookEventsV1`：闭集 `{ events }` → unique P0 event 数组。不调 001-A。不 persist。

- **Surface：** `packages/sdk/src/hooks/domain/hook-events.ts#validateHookEventsV1`。无 public export。
- **输入 / 输出：** closed `{ events }` → frozen unique P0 event[]。
- **稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`。
- **Mock / 消费方：** focused `FX-ITEM-15-017`。001-F 回归。后继 HookDefinition。不要冻 001 整页。
- **版本：** `1`。bus / persist / 标 001 ready 为 breaking。

## CTR-ITEM-15-022 Hook P0 handler domain（001-HANDLER）

`WO-ITEM-15-001-HANDLER` 冻结 `validateHookHandlerV1`：闭集 `{ handler }` → P0 callback/command。P1 `http`/`prompt` 发 `HOOK_HANDLER_UNAVAILABLE`。不 persist。

- **Surface：** `packages/sdk/src/hooks/domain/hook-handler.ts#validateHookHandlerV1`。无 public export。
- **输入 / 输出：** closed `{ handler }` → frozen P0 handler。
- **稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_HANDLER_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-15-018`。001-G 回归。后继 HookDefinition。不要冻 001 整页。
- **版本：** `1`。bus / persist / 标 001 ready 为 breaking。

## CTR-ITEM-15-023 HookFilter domain（001-FILTER）

`WO-ITEM-15-001-FILTER` 冻结 `validateHookFilterV1`：闭集 `{ filter }` → 可选三数组。字符串 UTF-8 `1..256`，数组 `0..64`。不 persist。

- **Surface：** `packages/sdk/src/hooks/domain/hook-filter.ts#validateHookFilterV1`。无 public export。
- **输入 / 输出：** closed `{ filter }` → frozen HookFilter。
- **稳定错误：** `HOOK_OUTPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-019`。001-HANDLER 回归。后继 HookDefinition。不要冻 001 整页。
- **版本：** `1`。bus / persist / 标 001 ready 为 breaking。

## CTR-ITEM-15-024 Hook identity domain（001-ID）

`WO-ITEM-15-001-ID` 冻结 `validateHookIdentityV1`：闭集 `{ id, version, priority }`。`id`/`version` UTF-8 `1..256`；`priority` 安全整数禁 `-0`。不 persist。不调 001-B。

- **Surface：** `packages/sdk/src/hooks/domain/hook-identity.ts#validateHookIdentityV1`。无 public export。
- **输入 / 输出：** closed `{ id, version, priority }` → frozen identity。
- **稳定错误：** `HOOK_OUTPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-020`。001-FILTER 回归。后继 HookDefinition。不要冻 001 整页。
- **版本：** `1`。timeout / bus / persist / 标 001 ready 为 breaking。

## CTR-ITEM-15-025 HookDefinition P0 信封 domain（001-DEF）

`WO-ITEM-15-001-DEF` 冻结 `validateHookDefinitionP0V1`：P0 六/七键信封，必须调用 ID / G / HANDLER / E / FILTER。不解 `timeoutMs` / `capabilityIsland`。不 persist。

- **Surface：** `packages/sdk/src/hooks/domain/hook-definition.ts#validateHookDefinitionP0V1`。无 public export。
- **输入 / 输出：** closed P0 字段 → frozen definition。
- **稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`、`HOOK_HANDLER_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-15-021`。001-ID 回归。不要冻 001 整页。
- **版本：** `1`。timeout / bus / persist / 标 001 ready 为 breaking。

## CTR-ITEM-15-026 HookSnapshot 核心信封 domain（001-SNAP）

`WO-ITEM-15-001-SNAP` 冻结 `validateHookSnapshotCoreV1`：闭集 `{ schemaVersion, ref, state, revision, definition, registrationSequence }`。必须抽出 `{ state }` 调用 001-F。必须抽出 nested `definition` 调用 DEF。`schemaVersion` leftover 钉数字 `1`。`ref` leftover 钉 ExactRef `"hook"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`registrationSequence` leftover 钉安全整数禁 `-0`（`0` 合法，不发明 `2147483647` 上界）。`definitionFingerprint` extra。不解 persist / timeout / digest / 001-B。不发明 `HOOK_SNAPSHOT_INVALID`。001-F 合法 `{ state }` 对本刀非法。

- **Surface：** `packages/sdk/src/hooks/domain/hook-snapshot.ts#validateHookSnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ schemaVersion, ref, state, revision, definition, registrationSequence }`。`state` 为 001-F frozen 成功值。`definition` 为 DEF frozen 成功值。
- **稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`、`HOOK_HANDLER_UNAVAILABLE`。本切片不发 `HOOK_SNAPSHOT_INVALID`。001-F / DEF 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-15-022`。001-DEF 回归。不要冻 001 整页。
- **版本：** `1`。timeout / bus / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 独立 `{ state }` / 整包喂 DEF / 标 001 ready 为 breaking。

## CTR-ITEM-15-027 HookReceipt 核心信封 domain（001-RCPT）

`WO-ITEM-15-001-RCPT` 冻结 `validateHookReceiptCoreV1`：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。`state` leftover 钉六字面。`replayed` leftover 钉 boolean。`deliveryKey` extra。`effectRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 验收。extra-effect 仍为本刀 extra。不解 persist / timeout / digest。不发明 `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。SNAP 合法六键对本刀非法。

- **Surface：** `packages/sdk/src/hooks/domain/receipt-core.ts#validateHookReceiptCoreV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed }`。
- **稳定错误：** `HOOK_OUTPUT_INVALID`。本切片不发 `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-023`。SNAP 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 handlerAttemptRef / 独立 `{ ref }` / 抽出 SNAP / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-028 HookReceipt handlerAttemptRef 信封 domain（001-ATTEMPT）

`WO-ITEM-15-001-ATTEMPT` 冻结 `validateHookReceiptAttemptV1`：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef }`。必须抽出 RCPT 六键。`handlerAttemptRef` leftover 钉 ExactRef `"attempt"`。`deliveryKey` extra。不解 persist / timeout / digest。不发明 `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。RCPT 合法六键对本刀非法。缺 `handlerAttemptRef` 不得退回 RCPT。

- **Surface：** `packages/sdk/src/hooks/domain/receipt-attempt.ts#validateHookReceiptAttemptV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef }`。前六键为 RCPT frozen 成功值。`handlerAttemptRef` leftover ExactRef `"attempt"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID`。本切片不发 `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。RCPT 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-15-024`。RCPT 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 outcome / leftover 钉 effectRef / 独立 `{ handlerAttemptRef }` / 整包喂 RCPT / 缺 handlerAttemptRef 退回 RCPT / 抽出 SNAP / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-029 HookReceipt effectRef 信封 domain（001-EFFECT）

`WO-ITEM-15-001-EFFECT` 冻结 `validateHookReceiptEffectV1`：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef, effectRef }`。必须抽出 ATTEMPT 七键。`effectRef` leftover 钉 ExactRef `"effect"`。`deliveryKey` extra。不解 persist / timeout / digest。不发明 `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。ATTEMPT 合法七键对本刀非法。缺 `effectRef` 不得退回 ATTEMPT。

- **Surface：** `packages/sdk/src/hooks/domain/receipt-effect.ts#validateHookReceiptEffectV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef, effectRef }`。前七键为 ATTEMPT frozen 成功值。`effectRef` leftover ExactRef `"effect"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID`。本切片不发 `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。ATTEMPT 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-15-025`。ATTEMPT 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 outcome / leftover 钉 errorCode / 独立 `{ effectRef }` / 整包喂 ATTEMPT / 缺 effectRef 退回 ATTEMPT / 抽出 RCPT / ATTEMPT 上双 NEW optional / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-030 HookEventEnvelope 核心信封 domain（001-EVENT）

`WO-ITEM-15-001-EVENT` 冻结 `validateHookEventEnvelopeCoreV1`：闭集 `{ schemaVersion, eventRef, type, subjectRef, deadlineAt }`。`schemaVersion` leftover 钉数字 `1`。`eventRef` leftover 钉 ExactRef `"event"`。`type` leftover 钉 P0 七字面。`subjectRef` leftover 钉十字面 ExactRef。`deadlineAt` leftover 钉 identity。`deliveryKey` extra。不解 persist / timeout / digest / Date。不发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。

- **Surface：** `packages/sdk/src/hooks/domain/event-envelope.ts#validateHookEventEnvelopeCoreV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ schemaVersion, eventRef, type, subjectRef, deadlineAt }`。`schemaVersion` leftover 数字 `1`。`eventRef` leftover ExactRef `"event"`。`type` leftover P0 七字面。`subjectRef` leftover 十字面 ExactRef。`deadlineAt` leftover identity UTF-8 `1..256`。
- **稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-026`。EFFECT 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 sessionRef / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / 独立 `{ eventRef }` / 抽出 EFFECT / wrapping 001-G leftover-pin 单 type / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-031 HookEventEnvelope sessionRef 信封 domain（001-SESS）

`WO-ITEM-15-001-SESS` 冻结 `validateHookEventEnvelopeSessionV1`：闭集 EVENT 五键 + `sessionRef`。必须抽出 EVENT 五键调用 `validateHookEventEnvelopeCoreV1`。`sessionRef` leftover 钉 ExactRef `"session"`。不解 persist / timeout / digest / Date。不发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID`。缺 `sessionRef` 不得退回 EVENT。EVENT 合法五键对本刀非法。本刀合法六键对 EVENT 非法。

- **Surface：** `packages/sdk/src/hooks/domain/event-envelope-session.ts#validateHookEventEnvelopeSessionV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ schemaVersion, eventRef, type, subjectRef, deadlineAt, sessionRef }`。前五键为 EVENT frozen 成功值。`sessionRef` leftover ExactRef `"session"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID` 及 EVENT 原样 `HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-027`。EVENT 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / leftover 钉 runRef / leftover 钉 turnRef / leftover 钉 iterationRef / leftover 钉 modelCallRef / leftover 钉 operationRef / 独立 `{ sessionRef }` / 整包喂 EVENT / 缺 sessionRef 退回 EVENT / wrapping EFFECT leftover-pin / 抽出 001-G / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-032 HookEventEnvelope runRef 信封 domain（001-ARUN）

`WO-ITEM-15-001-ARUN` 冻结 `validateHookEventEnvelopeRunV1`：闭集 SESS 六键 + `runRef`。必须抽出 SESS 六键调用 `validateHookEventEnvelopeSessionV1`。`runRef` leftover 钉 ExactRef `"agent-run"`。不解 persist / timeout / digest / Date。不发明 `HOOK_ARUN_INVALID` / `HOOK_RUN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID`。缺 `runRef` 不得退回 SESS。SESS 合法六键对本刀非法。本刀合法七键对 SESS 非法。

- **Surface：** `packages/sdk/src/hooks/domain/event-envelope-run.ts#validateHookEventEnvelopeRunV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen SESS 成功值 + `runRef`。`runRef` leftover ExactRef `"agent-run"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID` 及 SESS/EVENT 原样 `HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_ARUN_INVALID` / `HOOK_RUN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-028`。SESS 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / leftover 钉 turnRef / leftover 钉 iterationRef / leftover 钉 modelCallRef / leftover 钉 operationRef / 独立 `{ runRef }` / 整包喂 SESS / 缺 runRef 退回 SESS / wrapping EFFECT leftover-pin / 调用 EVENT 产品 / 抽出 001-G / dual-required / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-033 HookEventEnvelope turnRef 信封 domain（001-ATRN）

`WO-ITEM-15-001-ATRN` 冻结 `validateHookEventEnvelopeTurnV1`：闭集 ARUN 七键 + `turnRef`。必须抽出 ARUN 七键调用 `validateHookEventEnvelopeRunV1`。`turnRef` leftover 钉 ExactRef `"turn"`。不解 persist / timeout / digest / Date。不发明 `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_ARUN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。缺 `turnRef` 不得退回 ARUN。ARUN 合法七键对本刀非法。本刀合法八键对 ARUN 非法。

- **Surface：** `packages/sdk/src/hooks/domain/event-envelope-turn.ts#validateHookEventEnvelopeTurnV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen ARUN 成功值 + `turnRef`。`turnRef` leftover ExactRef `"turn"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID` 及 ARUN-SESS-EVENT 原样 `HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_ARUN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-029`。ARUN 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / leftover 钉 iterationRef / leftover 钉 modelCallRef / leftover 钉 operationRef / 独立 `{ turnRef }` / 整包喂 ARUN / 缺 turnRef 退回 ARUN / wrapping EFFECT leftover-pin / 调用 EVENT 产品 / 调用 SESS 产品 / 抽出 001-G / dual-required / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-034 HookEventEnvelope iterationRef 信封 domain（001-ITER）

`WO-ITEM-15-001-ITER` 冻结 `validateHookEventEnvelopeIterationV1`：闭集 ATRN 八键 + `iterationRef`。必须抽出 ATRN 八键调用 `validateHookEventEnvelopeTurnV1`。`iterationRef` leftover 钉 ExactRef `"agent-iteration"`。不解 persist / timeout / digest / Date。不发明 `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。缺 `iterationRef` 不得退回 ATRN。ATRN 合法八键对本刀非法。本刀合法九键对 ATRN 非法。

- **Surface：** `packages/sdk/src/hooks/domain/event-envelope-iteration.ts#validateHookEventEnvelopeIterationV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen ATRN 成功值 + `iterationRef`。`iterationRef` leftover ExactRef `"agent-iteration"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID` 及 ATRN-ARUN-SESS-EVENT 原样 `HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-030`。ATRN 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / leftover 钉 modelCallRef / leftover 钉 operationRef / 独立 `{ iterationRef }` / 整包喂 ATRN / 缺 iterationRef 退回 ATRN / wrapping EFFECT leftover-pin / 调用 ARUN 产品 / 调用 EVENT 产品 / 调用 SESS 产品 / 抽出 001-G / dual-required / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-035 HookEventEnvelope modelCallRef 信封 domain（001-CALL）

`WO-ITEM-15-001-CALL` 冻结 `validateHookEventEnvelopeCallV1`：闭集 ITER 九键 + `modelCallRef`。必须抽出 ITER 九键调用 `validateHookEventEnvelopeIterationV1`。`modelCallRef` leftover 钉 ExactRef `"model-call"`。不解 persist / timeout / digest / Date。不发明 `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。缺 `modelCallRef` 不得退回 ITER。ITER 合法九键对本刀非法。本刀合法十键对 ITER 非法。

- **Surface：** `packages/sdk/src/hooks/domain/event-envelope-call.ts#validateHookEventEnvelopeCallV1`。无 public export。
- **输入 / 输出：** closed 十键 → frozen ITER 成功值 + `modelCallRef`。`modelCallRef` leftover ExactRef `"model-call"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID` 及 ITER-ATRN-ARUN-SESS-EVENT 原样 `HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-031`。ITER 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / leftover 钉 operationRef / 独立 `{ modelCallRef }` / 整包喂 ITER / 缺 modelCallRef 退回 ITER / wrapping EFFECT leftover-pin / 调用 ATRN 产品 / 调用 ARUN 产品 / 调用 EVENT 产品 / 调用 SESS 产品 / 抽出 001-G / dual-required / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-036 HookEventEnvelope operationRef 信封 domain（001-OPER）

`WO-ITEM-15-001-OPER` 冻结 `validateHookEventEnvelopeOperationV1`：闭集 CALL 十键 + `operationRef`。必须抽出 CALL 十键调用 `validateHookEventEnvelopeCallV1`。`operationRef` leftover 钉 ExactRef `"operation"`。不解 persist / timeout / digest / Date。不发明 `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。缺 `operationRef` 不得退回 CALL。CALL 合法十键对本刀非法。本刀合法十一键对 CALL 非法。

- **Surface：** `packages/sdk/src/hooks/domain/event-envelope-operation.ts#validateHookEventEnvelopeOperationV1`。无 public export。
- **输入 / 输出：** closed 十一键 → frozen CALL 成功值 + `operationRef`。`operationRef` leftover ExactRef `"operation"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID` 及 CALL-ITER-ATRN-ARUN-SESS-EVENT 原样 `HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-032`。CALL 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / 独立 `{ operationRef }` / 整包喂 CALL / 缺 operationRef 退回 CALL / wrapping EFFECT leftover-pin / 调用 ITER 产品 / 调用 ATRN 产品 / 调用 ARUN 产品 / 调用 EVENT 产品 / 调用 SESS 产品 / 抽出 001-G / dual-required / 另建 classify / 标 001 ready 为 breaking。

## CTR-ITEM-15-037 HookReceipt RCPT+effectRef 信封 domain（001-JOIN）

`WO-ITEM-15-001-JOIN` 冻结 `validateHookReceiptJoinV1`：闭集 RCPT 六键 + `effectRef`。必须抽出 RCPT 六键调用 `validateHookReceiptCoreV1`。`effectRef` leftover 钉 ExactRef `"effect"`。ATTEMPT 已 leftover 钉 RCPT+handlerAttemptRef 兄弟信封；JOIN 抽出 RCPT，不是 wrapping RCPT leftover-pin handlerAttemptRef。EFFECT wrapping ATTEMPT leftover-pin effectRef 是另一闭集，不得重冻。不解 persist / timeout / digest。不调用 ATTEMPT / EFFECT / SNAP / DEF / EVENT / 001-G / kernel `validateExactRef`。不发明 `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID`。缺 `effectRef` 不得退回 RCPT。RCPT 合法六键对本刀非法。本刀合法七键对 RCPT 非法。ATTEMPT 合法七键对本刀非法。EFFECT 合法八键对本刀非法。禁止 wrapping RCPT leftover-pin handlerAttemptRef。禁止 wrapping ATTEMPT leftover-pin effectRef。禁止 wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs。禁止 wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary。禁止 dual-required。

- **Surface：** `packages/sdk/src/hooks/domain/receipt-join.ts#validateHookReceiptJoinV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen RCPT 六键 + `effectRef`。前六键为 RCPT frozen 成功值。`effectRef` leftover ExactRef `"effect"`。
- **稳定错误：** `HOOK_OUTPUT_INVALID` 及 RCPT 原样码。本切片不发 `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-033`。RCPT 回归。不要冻 001 整页。
- **版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 outcome / leftover 钉 handlerAttemptRef / wrapping RCPT leftover-pin handlerAttemptRef / wrapping ATTEMPT leftover-pin effectRef / wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs / wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary / 独立 `{ effectRef }` / 整包喂 RCPT / 缺 effectRef 退回 RCPT / 抽出 ATTEMPT/EFFECT / dual-required / 重冻 ATTEMPT / 重冻 EFFECT / 另建 classify / 标 001 ready 为 breaking。

### CTR-ITEM-15-038 HookDefinition timeout 信封 domain（001 leftover）

`WO-ITEM-15-001` leftover 剩余唯一产品已交付：Domain `validateHookDefinitionTimedV1`。必须抽出 DEF 键调用 shipped `validateHookDefinitionP0V1`。`timeoutMs` leftover 钉整数 `1..120000` 非 `-0`。registry / bus / digest / `capabilityIsland` out of scope。禁止 `001-TIMEOUT`。

- **Surface：** `packages/sdk/src/hooks/domain/hook-definition-timed.ts#validateHookDefinitionTimedV1`。无 public export。
- **输入 / 输出：** closed DEF 六/七键 + `timeoutMs` → frozen definition + `timeoutMs`。
- **稳定错误：** `HOOK_OUTPUT_INVALID` 及 DEF 原样码。不发明 `HOOK_TIMEOUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-15-034`。DEF 回归。不得占用 `FX-ITEM-15-001`～`010` / `033`。
- **版本：** `1`。registry / bus / `001-TIMEOUT` / public / 标 001 整页含 bus 为 breaking。
