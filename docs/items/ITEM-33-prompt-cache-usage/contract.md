# ITEM-33 Prompt Cache / Usage 归一 Contract

> **状态：target contract / not executable。** 本页冻结 `M-11` 的最终设计。ITEM-33 的 8 份 Work Order 在外部 owner seam、current source 与 direct gate 全部闭合前继续 `incomplete / blocked`。

## 1. 用户结果、public placement 与 owner 边界

`M-11` 是 P1、默认关闭、不是 correctness 前提。V1 只给现有 ITEM-03 public contract 增加两个 optional fields：

```ts
interface ModelCallOptions {
  readonly promptCache?: PromptCachePreferenceV1;
}

interface UsageReceipt {
  readonly promptCache?: PromptCacheUsageV1;
}
```

- 不新增第二 Model facade、`runtime.promptCache`、public subpath、cache repository、lineage ledger 或 Provider registry。
- Omitted preference 与 `{ schemaVersion: 1, mode: "disabled" }` 完全等价。V1 只有 `disabled | best_effort | required`、一个由 ITEM-03 serializer 选择的 serialized-prefix breakpoint；caller 不能传 breakpoint、TTL、cache key、fingerprint 或时间戳。
- ITEM-03 拥有 public option、Provider descriptor/parser、base usage 与 `UsageReceipt`；ITEM-04 拥有 Attempt dispatch/settle；ITEM-06 拥有唯一 executable attachment registry；ITEM-10 拥有唯一 `Effect` / `Approval` / `Pending`；ITEM-11 拥有 Context facts；ITEM-12 拥有 Policy。ITEM-33 只拥有 provider-neutral vocabulary、closed codecs、pure staged reducer、usage projector、semantic classifier 与 test-only conformance。
- ITEM-03 的 `WO-013` 只交付 P0 canonical base `UsageReceiptProposal` / `appendOnce`。未来 M-11 additive owner WO 才把 safe cache projection接入 `UsageReceipt.promptCache?`；它不阻塞本 Item 的 pure WO-001～004。

## 2. Contract catalog

| ID | Surface | Input / output | Stable failure | Owner / consumer |
|---|---|---|---|---|
| `CTR-ITEM-33-001` | foundation vocabulary、validators、7 个 codecs | closed unknown → copied/frozen value或literal bytes | internal `PROMPT_CACHE_INPUT_INVALID`；public 由 ITEM-03 映射 `MODEL_INPUT_INVALID` | WO-002～008；无 owner receipt import |
| `CTR-ITEM-33-002` | `advancePromptCacheResolution` | closed stage proposal + 当前 stage 的 owner-verified result → `next | awaiting_effect_approval | resolved | failed` | owner exact error；later owner calls=0 | ITEM-03 application；唯一 Model Effect |
| `CTR-ITEM-33-003` | `normalizePromptCacheUsage` / `projectPromptCacheUsage` | durable Attempt-dispatch/observation verified projections + disposition → internal/public safe result | cache-only invalid → safe diagnostic + typed unknown | ITEM-03 M-11 additive owner |
| `CTR-ITEM-33-004` | `classifyPromptCacheInvalidation` | owner-exact-predecessor gate + two stable semantic fingerprints | foreign/nonlinked predecessor fail closed | ITEM-03/04 prepare diagnostics |
| `CTR-ITEM-33-005` | Provider conformance | current owner adapter capability/control/observation seams → assertions | owner exact errors | test-only |
| `CTR-ITEM-33-006` | application/recovery conformance | current ITEM-03/04/06/10/11/12 pipeline → ordered call/fence/crash assertions | owner exact errors/reconciliation | test-only |
| `CTR-ITEM-33-007` | reducer TestKit | closed literal fixtures → same production reducers | no I/O claim | test-only |
| `CTR-ITEM-33-008` | packed public conformance | root import + tarball consumer | public canonical errors | ITEM-01/03 owner outputs |

## 3. Foundation layer：closed vocabulary，不依赖外部 owner

这一层是 WO-001～004 的编译基础。它不得 import ITEM-03/04/06/10/11/12 receipt、validator、store 或 application type，因而不会与 owner amendment 形成类型循环。

```ts
export type PromptCacheRetentionIntent =
  | "provider_default"
  | "short_lived"
  | "extended";

export type PromptCachePreferenceV1 =
  | Readonly<{ schemaVersion: 1; mode: "disabled" }>
  | Readonly<{
      schemaVersion: 1;
      mode: "best_effort" | "required";
      retention: PromptCacheRetentionIntent;
    }>;

export type PromptCacheNotAppliedReasonV1 =
  | "control_unsupported"
  | "retention_unavailable"
  | "breakpoint_unavailable"
  | "control_not_authorized";

export type PromptCacheApplicationModeV1 = "explicit_prefix_only";
export type PromptCacheBaseInputTokenRelationV1 =
  | "inclusive_subset"
  | "disjoint_additive";
export type PromptCacheRetentionSemanticsV1 =
  | "provider_default"
  | "minimum_ttl"
  | "maximum_retention";
export type PromptCacheRetentionRefreshPolicyV1 =
  | "none"
  | "on_read"
  | "provider_defined";
```

`best_effort` 是 first-class opt-in，不是 silent disable。只有上面四个 reason 可继续 base call；module unavailable、base egress deny、uncontrolled Provider caching risk unacceptable、malformed/stale/corrupt owner proof 都必须 fail closed。

### 3.1 Closed staged proposal / result union

Reducer 不执行 owner I/O；它每次只消费当前 stage 的 verified result，并最多提出一个下一调用。Stage 不可用、awaiting、denied 或 invalid 时，所有 later calls 必须为 0。

```ts
export type PromptCacheResolutionProposalV1 =
  | Readonly<{
      schemaVersion: 1;
      stage: "start";
      attemptRef: ExactRef<"attempt">;
      preference: PromptCachePreferenceV1;
      proposalDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      stage: "model_effect";
      attemptRef: ExactRef<"attempt">;
      preference: Exclude<PromptCachePreferenceV1, { mode: "disabled" }>;
      moduleReadyProofDigest: `sha256:${string}`;
      proposalDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      stage: "base_authorization";
      attemptRef: ExactRef<"attempt">;
      preference: Exclude<PromptCachePreferenceV1, { mode: "disabled" }>;
      modelEffectProofDigest: `sha256:${string}`;
      proposalDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      stage: "control_capability";
      attemptRef: ExactRef<"attempt">;
      preference: Exclude<PromptCachePreferenceV1, { mode: "disabled" }>;
      modelEffectProofDigest: `sha256:${string}`;
      baseAuthorizationProofDigest: `sha256:${string}`;
      proposalDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      stage: "control_authorization";
      attemptRef: ExactRef<"attempt">;
      preference: Exclude<PromptCachePreferenceV1, { mode: "disabled" }>;
      modelEffectProofDigest: `sha256:${string}`;
      baseAuthorizationProofDigest: `sha256:${string}`;
      capabilityProofDigest: `sha256:${string}`;
      proposalDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      stage: "context_prefix";
      attemptRef: ExactRef<"attempt">;
      preference: Exclude<PromptCachePreferenceV1, { mode: "disabled" }>;
      modelEffectProofDigest: `sha256:${string}`;
      baseAuthorizationProofDigest: `sha256:${string}`;
      capabilityProofDigest: `sha256:${string}`;
      controlAuthorizationProofDigest: `sha256:${string}`;
      proposalDigest: `sha256:${string}`;
    }>;

export type PromptCacheNextOwnerCallV1 =
  | "check_module_readiness"
  | "create_model_effect"
  | "authorize_model_effect_base_egress"
  | "verify_control_capability"
  | "authorize_model_effect_cache_control"
  | "verify_context_and_serialized_prefix";

export type PromptCacheResolutionStepV1 =
  | Readonly<{
      schemaVersion: 1;
      status: "next";
      nextCall: PromptCacheNextOwnerCallV1;
      proposal: PromptCacheResolutionProposalV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      status: "awaiting_effect_approval";
      sameModelEffectProofDigest: `sha256:${string}`;
      ownerPendingProofDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      status: "resolved";
      control: PromptCacheControlV1;
      dispatchDecisionProof: PromptCacheDispatchDecisionProofV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      status: "failed";
      ownerErrorCode: string;
      failedStage:
        | "module_readiness"
        | "model_effect"
        | "base_authorization"
        | "control_capability"
        | "control_authorization"
        | "context_prefix";
    }>;
```

`start/disabled` 直接 resolved `not_requested`，cache-specific owner calls=0。显式 opt-in 的完整顺序固定为：module readiness → exact model/adapter resolution并创建唯一 Model Effect → **先**对该 Effect 做 base egress 与 uncontrolled-caching risk 决策 → capability/retention → 对**同一个 Effect、同一 revision**做 cache-control Policy/Approval → Context facts + serialized prefix。任何 stage 不得提前读取后续 receipt。

### 3.2 唯一 Model Effect、Approval 与 Pending

- ITEM-10 owner 对现有唯一 `Effect` union 增加 Model implementation kind；ITEM-33 不定义 `PromptCacheEffect`、第二 `EffectPipeline` 或第二 `Pending`。
- ITEM-12 的 base/cache-control 两个 decision 都绑定同一 `effectRef + effectRevision + attemptRef`。需要用户批准时，只能返回 ITEM-10 现有 `Pending(kind="effect_approval")` 的 owner-verified projection；approve/deny/adjust 后仍回到同一 Effect revision protocol。
- Base egress denied 或 uncontrolled caching risk unacceptable：立即返回 exact ITEM-12 error，capability/cache-control/context/prefix/lease/dispatch 调用全为 0。
- Cache-control denied：`required` 返回 exact owner error；`best_effort` 只有在同一 Model Effect 的 base proof 明确 allowed 且 risk acceptable 时，才能 resolved `control_not_authorized`。

### 3.3 Applied 与 non-applied 都有 owner proof

```ts
export type PromptCacheDispatchDecisionProofV1 =
  | Readonly<{
      schemaVersion: 1;
      disposition: "not_requested";
      attemptRef: ExactRef<"attempt">;
      preferenceDigest: `sha256:${string}`;
      proofDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      disposition: "best_effort_not_applied";
      attemptRef: ExactRef<"attempt">;
      requestedRetention: PromptCacheRetentionIntent;
      reason: PromptCacheNotAppliedReasonV1;
      modelEffectProofDigest: `sha256:${string}`;
      baseAuthorizationProofDigest: `sha256:${string}`;
      reasonOwnerProofDigest: `sha256:${string}`;
      proofDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      disposition: "best_effort_applied" | "required_applied";
      attemptRef: ExactRef<"attempt">;
      requestedRetention: PromptCacheRetentionIntent;
      modelEffectProofDigest: `sha256:${string}`;
      baseAuthorizationProofDigest: `sha256:${string}`;
      capabilityProofDigest: `sha256:${string}`;
      controlAuthorizationProofDigest: `sha256:${string}`;
      contextPrefixProofDigest: `sha256:${string}`;
      semanticFingerprintDigest: `sha256:${string}`;
      proofDigest: `sha256:${string}`;
    }>;

export type PromptCacheControlV1 =
  | Readonly<{
      schemaVersion: 1;
      status: "not_requested";
      attemptRef: ExactRef<"attempt">;
      decisionProofDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      status: "best_effort_not_applied";
      attemptRef: ExactRef<"attempt">;
      requestedRetention: PromptCacheRetentionIntent;
      reason: PromptCacheNotAppliedReasonV1;
      decisionProofDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      status: "best_effort_applied" | "required_applied";
      attemptRef: ExactRef<"attempt">;
      retention: PromptCacheRetentionIntent;
      applicationMode: "explicit_prefix_only";
      semanticFingerprintDigest: `sha256:${string}`;
      decisionProofDigest: `sha256:${string}`;
    }>;
```

`reasonOwnerProofDigest` 的 owner 由 reason 唯一决定：unsupported/retention → ITEM-03 capability verifier；breakpoint → ITEM-03 serializer verifier；not-authorized → ITEM-12 same-Model-Effect cache-control verifier。不得用 caller assertion、naked digest 或 generic `unknown` 代替。

## 4. External-owner verification layer，不进入 ITEM-33 codec

外部 receipt 只能交给其 owner verifier。Verifier 输出 closed、copied/frozen、bounded projection或 digest；之后 ITEM-33 才可消费。ITEM-33 codec 永不解析、重编码或 hash `AttachmentReceipt`、`AttachmentUseLease`、Effect/Approval/Pending、Policy receipt、Context receipt、serialized-prefix receipt、Attempt dispatch binding、Provider raw observation。

| Owner seam | Required verified projection | Current truth / blocker |
|---|---|---|
| ITEM-06 executable registry | current `AttachmentReceipt`、live `AttachmentUseLease`、`resolveUseLease` verifier | **done**；只用于 pre-dispatch，不再是 ITEM33 blocker |
| ITEM-10 + ITEM-03 Model call | one current Model Effect `effectRef/revision/attempt/model/adapter` projection | owner amendment required；禁止第二 Effect/Pending |
| ITEM-12 | same-Effect base-egress/risk 与 cache-control/approval projections | owner amendment required |
| ITEM-03 Provider owner | descriptor-bound capability/retention/base-token relation与closed final observation verifier | owner amendment required；不得按 model/provider name 猜 |
| ITEM-11 | Operation-scoped Context/system-tooling/compaction facts verifier | owner amendment required |
| ITEM-03 serializer | current Attempt canonical messages/tools/serialized-prefix/one-breakpoint verifier | owner amendment required |
| ITEM-03/04 Attempt | durable dispatch binding、durable observation binding、exact predecessor projection | owner amendment required |
| ITEM-03 usage | P0 WO-013 base append；其后独立 M-11 additive safe projection | WO-013 与 future additive required only for WO-006/008 |

Capability 语义固定：control 与 observation 分轴；control unsupported 仍可观察，disabled 仍可能收到 Provider 自动缓存 observation。Applied 只接受 `explicit_prefix_only`；automatic-only/combined 不能冒充 exact breakpoint。Retention profile 必须 exact-match intent；不跨 profile fallback。Base token relation只有 `inclusive_subset | disjoint_additive`，canonical base total始终由 ITEM-03 计算。

## 5. Pre-dispatch live lease 与 durable restart binding

ITEM-06 live lease 只允许在 resolution 已得最终 decision proof 后、dispatch fence 紧前取得：

```ts
interface PromptCachePreDispatchFenceInputV1 {
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelEffectProofDigest: `sha256:${string}`;
  readonly dispatchDecisionProof: PromptCacheDispatchDecisionProofV1;
  readonly attachmentReceipt: AttachmentReceipt;
  readonly attachmentUseLease: AttachmentUseLease;
}
```

Fence owner 必须通过 ITEM-06 current owner verifier核对 receipt、lease、descriptor与 `resolveUseLease` 当前结果，再核对 Attempt revision、唯一 Model Effect revision和 decision proof。Applied 与 non-applied 都执行该 fence；`not_requested` 复用 base Attempt dispatch fence并校验其 `not_requested` proof。Fence成功后才允许 lease callback 被调用。

Live lease、callback、runtime instance identity、receipt/lease object与lease digest：

- 不持久化；不进入 semantic fingerprint、UsageReceipt、public event或 restart input；
- restart 后永不恢复、重放或“验证旧 lease”；需要再次 dispatch 时必须 fresh Attempt/fresh resolution/fresh lease；
- post-dispatch usage recovery只消费 ITEM-03/04 durable verified binding。

Owner durable shapes（名字与实现归 ITEM-03/04，不是 ITEM-33 codec）至少证明：

```ts
interface PromptCacheAttemptDispatchBindingV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly attemptRevision: number;
  readonly modelEffectRef: ExactRef<"effect">;
  readonly modelEffectRevision: number;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly adapterSemanticVersion: string;
  readonly requestDisposition: PromptCacheControlV1["status"];
  readonly dispatchDecisionProofDigest: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
}

interface PromptCacheObservationBindingV1 {
  readonly schemaVersion: 1;
  readonly attemptRef: ExactRef<"attempt">;
  readonly dispatchBindingDigest: `sha256:${string}`;
  readonly observationStatus: "present" | "absent" | "invalid_cache_detail";
  readonly closedObservationProjectionDigest?: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
}
```

Owner verifier输出的 copied projection 才进入 `normalizePromptCacheUsage`。旧 live lease缺失不会阻止 durable observation重算；错误 Attempt/effect/dispatch binding必须 fail closed，不能降为“observation absent”。

## 6. Semantic fingerprint、usage 与 invalidation

```ts
export interface PromptCacheSemanticFingerprintV1 {
  readonly schemaVersion: 1;
  readonly contextContentFingerprint: `sha256:${string}`;
  readonly compactionSemanticDigest?: `sha256:${string}`;
  readonly systemToolingFingerprint: `sha256:${string}`;
  readonly canonicalMessagesDigest: `sha256:${string}`;
  readonly canonicalToolsDigest: `sha256:${string}`;
  readonly serializedPrefixDigest: `sha256:${string}`;
  readonly breakpointSemanticDigest: `sha256:${string}`;
  readonly modelFingerprint: `sha256:${string}`;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly adapterImplementationFingerprint: `sha256:${string}`;
  readonly capabilityDigest: `sha256:${string}`;
  readonly effectiveRetentionDigest: `sha256:${string}`;
  readonly semanticFingerprintDigest: `sha256:${string}`;
}

export type PromptCacheTokenMetricV1 =
  | Readonly<{ status: "reported"; value: number }>
  | Readonly<{
      status: "unknown";
      reason: "not_reported" | "not_applicable" | "ambiguous" | "invalid_field";
    }>;

export type PromptCacheUsageRecordV1 = Readonly<{
  schemaVersion: 1;
  observationStatus: "present" | "absent" | "invalid_cache_detail";
  dispatchBindingDigest: `sha256:${string}`;
  requestDisposition:
    | "not_requested"
    | "best_effort_not_applied"
    | "best_effort_applied"
    | "required_applied";
  requestedRetention: PromptCacheRetentionIntent | null;
  notAppliedReason?: PromptCacheNotAppliedReasonV1;
  readTokens: PromptCacheTokenMetricV1;
  writeTokens: PromptCacheTokenMetricV1;
  outcome:
    | Readonly<{ status: "reported"; value: "hit" | "miss" | "write" | "partial" }>
    | Readonly<{ status: "unknown"; reason: "not_reported" | "ambiguous" | "invalid_field" }>;
  recordDigest: `sha256:${string}`;
}>;

export type PromptCacheUsageV1 = Readonly<{
  schemaVersion: 1;
  requestDisposition:
    | "not_requested"
    | "best_effort_not_applied"
    | "best_effort_applied"
    | "required_applied";
  requestedMode: "disabled" | "best_effort" | "required";
  requestedRetention: PromptCacheRetentionIntent | null;
  notAppliedReason?: PromptCacheNotAppliedReasonV1;
  readTokens: PromptCacheTokenMetricV1;
  writeTokens: PromptCacheTokenMetricV1;
  outcome: PromptCacheUsageRecordV1["outcome"];
}>;
```

- Reported `0` 是真实零；unknown 不变成 0/false/miss。Observation字段逐个归一，不推断 hit/miss。
- `not_requested + no observation` 可 omit public field；三个 opt-in dispositions即使 observation absent/invalid 也保留 requested disposition，metrics typed unknown。`best_effort_not_applied` 必保留 reason。
- ITEM-03 先按 native closed relation产 canonical base input total；ITEM-33 不加减 base tokens、不估价。Cache tier未在 owner pricing snapshot冻结时 cost保持 owner unknown。
- Public projection不含 Attempt/effect/provider/adapter/ref/version/receipt/binding/digest。ITEM-24只能消费 safe projection。

Invalidation cause固定为 `context_compacted | context_changed | system_tooling_changed | canonical_messages_changed | canonical_tools_changed | model_changed | adapter_changed | capability_changed | retention_policy_changed | serialized_prefix_changed`。只有 ITEM-03 explicit-prior-binding 或 ITEM-04 retry/failover owner verifier给出 exact predecessor relation后才运行 pure compare；无 relation则 skip，foreign/nonlinked/corrupt则 fail closed。Attempt/ref/receipt/live lease/dispatch binding不进入 semantic equality。Same semantic/different Attempt=`current`，但绝不授权复用旧 control。无 latest/session lookup、Clock、CAS、remote delete或 lineage store。

## 7. ITEM-33-owned canonical codec grammar

不使用 JSON/JCS、locale number、object key iteration 或 platform text encoder差异。所有 prefix都是下表**逐字节 UTF-8**（ASCII 子集，末尾含单个 NUL `00`）。`H(x)=sha256(x)`；digest字符串是 lowercase 64-hex并带 `sha256:`。

### 7.1 Primitive grammar

- `FRAME(x) = U32BE(byteLength(x)) || x`；长度是 unsigned 32-bit big-endian，包含零长度。
- Tuple = `UTF8(literalPrefix) || FRAME(field1) || ... || FRAME(fieldN)`；不得省槽、重排、按key排序或追加未知字段。
- String = NFC UTF-8；拒绝 NUL、lone surrogate、非NFC输入和越界。Enum按contract literal UTF-8编码。
- Optional = absent时 `FRAME(00)`；present时 `FRAME(01 || FRAME(valueBytes))`。`undefined`、missing、`null`不可互换；只有声明为nullable的字段才以enum literal `null`编码。
- Boolean value bytes只能 `00 | 01`。Number value bytes只能 canonical ASCII `0 | [1-9][0-9]*`；必须 safe integer且满足字段bounds；拒绝 `-0`、前导零、指数、小数、NaN、Infinity。
- Array value = `U32BE(count) || FRAME(item1) ... FRAME(itemN)`，再作为tuple field被外层 `FRAME`。Semantic-order array保留输入顺序；set-like array必须先验证唯一并按该字段closed rank排序，重复/乱序/unknown拒绝，不能偷偷修正。
- Digest-owning type计算自身 digest时只排除**自己的** digest field；所有nested digest保留。输入必须exact-key closed object；symbol、accessor、Proxy side effect、prototype pollution、extra/self digest mismatch全部拒绝。

### 7.2 Prefix 与完整 tuple

| Codec | Literal prefix | Variant tag + full field order（`schemaVersion`始终第一；类型有self digest时它始终最后且从自身preimage排除） |
|---|---|---|
| Preference | `prologue.item33.preference.v1\0` | disabled: `1,disabled`；opt-in: `1,best_effort|required,retention`；`preferenceDigest=H(full bytes)`是codec输出，不是假public字段 |
| Resolution proposal | `prologue.item33.resolution-proposal.v1\0` | `1,stage,attemptRef,preferenceDigest,moduleReadyProofDigest?,modelEffectProofDigest?,baseAuthorizationProofDigest?,capabilityProofDigest?,controlAuthorizationProofDigest?,proposalDigest`；optional槽始终存在 |
| Dispatch decision proof | `prologue.item33.dispatch-decision.v1\0` | not-requested: `1,not_requested,attemptRef,preferenceDigest,proofDigest`；non-applied: `1,best_effort_not_applied,attemptRef,requestedRetention,reason,modelEffectProofDigest,baseAuthorizationProofDigest,reasonOwnerProofDigest,proofDigest`；applied: `1,best_effort_applied|required_applied,attemptRef,requestedRetention,modelEffectProofDigest,baseAuthorizationProofDigest,capabilityProofDigest,controlAuthorizationProofDigest,contextPrefixProofDigest,semanticFingerprintDigest,proofDigest` |
| Semantic fingerprint | `prologue.item33.semantic-fingerprint.v1\0` | `1,contextContentFingerprint,compactionSemanticDigest?,systemToolingFingerprint,canonicalMessagesDigest,canonicalToolsDigest,serializedPrefixDigest,breakpointSemanticDigest,modelFingerprint,adapterDescriptorDigest,adapterImplementationFingerprint,capabilityDigest,effectiveRetentionDigest,semanticFingerprintDigest` |
| Usage record | `prologue.item33.usage-record.v1\0` | `1,observationStatus,dispatchBindingDigest,requestDisposition,requestedRetention?,notAppliedReason?,readTokens,writeTokens,outcome,recordDigest` |
| Public usage | `prologue.item33.public-usage.v1\0` | `1,requestDisposition,requestedMode,requestedRetention?,notAppliedReason?,readTokens,writeTokens,outcome`；`publicUsageDigest=H(full bytes)`只作为owner proposal verifier输出，不是假public字段 |
| Invalidation decision | `prologue.item33.invalidation.v1\0` | current: `1,current,decisionDigest`；stale: `1,stale,causes[],decisionDigest`；causes为set-like closed-rank array |

Nested metric tuple固定：reported token=`reported,value`；unknown token=`unknown,reason`；reported outcome=`reported,value`；unknown outcome=`unknown,reason`。Reference value先由 owning ExactRef codec验证并提供canonical bytes；owner receipt本体永不进入上述 tuple。Owner projection digest只作为已经验证的opaque digest string进入固定槽。

### 7.3 Literal vectors 与 mutants

WO-001 fixture必须冻结 `PC33-001-C001..C048` 的literal hex/digest vectors，至少每个codec variant 2个、optional absent/present、number bounds、array rank/order与Unicode各1个；expected bytes不得调用production codec生成。还必须冻结 `PC33-001-M001..M024`，至少覆盖prefix单字节、FRAME长度/嵌套FRAME、optional tag、number lexical form、array count/order/duplicate、unknown field、self-field included/nested digest omitted、NFC/NUL/lone-surrogate、digest case/mismatch。任何 mutant 被接受都算失败。

## 8. Error precedence、call-count 与 crash semantics

Precedence固定：public shape → module readiness → exact model/adapter + unique Model Effect → base egress/risk → capability/retention → same-Effect cache-control approval → Context/prefix → exact predecessor diagnostic（若有）→ fresh ITEM-06 lease → dispatch fence → Provider dispatch/observation → durable observation binding → pure normalize → ITEM-03 base proposal + M-11 additive → appendOnce → ITEM-04 terminal bind。

前一步 unavailable/awaiting/denied/invalid 时，后面所有 owner calls=0。不得把 exact owner error包成generic cache error。

Crash points：

1. lease前 crash：未dispatch；restart从fresh resolution/lease开始。
2. lease已签发、fence前 crash：live lease丢弃，未dispatch；restart不得恢复旧lease。
3. fence committed、executor前 crash：无法证明未dispatch；ITEM-04/10进入`reconciliation_required`，禁止auto replay/fallback/warm。
4. dispatch outcome unknown、durable observation binding未写：reconcile，禁止usage settle或二次dispatch。
5. durable observation binding已写、normalize前 crash：restart用owner verifier投影重跑pure normalize，无需live lease。
6. normalize后、base proposal/append前 crash：从durable bindings确定性重算。
7. append成功、terminal bind前 crash：继承WO-013 durable orphan不可见与same-key recovery。
8. terminal bind response loss：读ITEM-04 winner；不append第二行、不late attach。

## 9. Versioning 与 non-goals

Foundation schemas与7个codec grammar均为1；prefix、field order、FRAME/optional/number/array/self-field规则、disposition/reason/unknown semantics改变都breaking。Public optional field是ITEM-03/01 owner的minor candidate，必须更新API Report并跑tarball/clean-consumer。

V1不做caller fallback、多breakpoint、remote clear、warm guarantee、hit guarantee、价格推断、跨Operation latest lookup、cache-specific store或production Provider adapter。Mock不证明Host/network/Keychain/process crash安全。
