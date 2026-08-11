# ITEM-33 Prompt Cache / Usage 归一 Contract

> **状态：target contract / not executable。** 本页完整冻结 ITEM-33 应拥有的 provider-neutral 语义；current ITEM-03/04/06/11/12/01 尚无对应 done source seams。External owner WO `done`、current source 与 direct commands 通过之前，各 WO 保持 `incomplete / blocked`。

## 1. Public placement、优先级与边界

`M-11` 整体为 P1、默认关闭、非 correctness 前提。V1 public surface 固定为对现有 ITEM-03 合同的两个 additive optional fields：

```ts
interface ModelCallOptions {
  readonly promptCache?: PromptCachePreferenceV1;
}

interface UsageReceipt {
  readonly promptCache?: PromptCacheUsageV1;
}
```

- 不新增 `runtime.promptCache`、第二 Model facade 或 `@prologue/sdk/prompt-cache` subpath。
- `ModelCallOptions.promptCache?`由ITEM-03 M-11 public owner amendment交付；`UsageReceipt.promptCache?`与proposal接收safe cache projection必须由ITEM-03另增collision-free M-11 UsageReceipt additive WO交付，不能修改P0 WO-013 completion。API Report、package/clean-consumer gate由ITEM-01 owner WO修改；ITEM-33只提供语义、pure reducers与conformance tests。
- Omitted preference exact 等于 `{schemaVersion:1, mode:"disabled"}`。
- V1 只支持 `disabled | best_effort | required` 和 **一个由 ITEM-03 serializer 指定的** serialized-prefix breakpoint；App 只能选择 preference/retention intent，不能选择位置。Applied control 的 effective application mode 固定为 `explicit_prefix_only`；Provider 自己的 automatic placement 必须作为独立 capability/policy fact 表达，不能冒充 exact-one control。
- `best_effort` 是 closed first-class mode，不是 silent optional fallback；不存在 caller breakpoint、caller fingerprint、caller TTL、caller cache key 或 caller timestamp。
- Provider 可在 `not_requested` 时自动缓存/报告 usage；control capability 与 observation capability 必须分轴表达。

## 2. 六要素 Contract catalog

| ID | Surface | 输入 / 输出 | Stable errors | Port / Mock | 真实消费者 | Version |
|---|---|---|---|---|---|---|
| `CTR-ITEM-33-001` | provider-neutral types、closed validators、canonical bytes/digests | preference/capability receipts/Attempt proof/semantic fingerprint/control/observation/internal usage/independent public aliases/stale decision unknown → copied frozen value/bytes | internal `PROMPT_CACHE_INPUT_INVALID`；public 映射 `MODEL_INPUT_INVALID` | pure；Mock 只调用同 reducers | 002～008、ITEM-03/11/12/04 | schema/canonical grammar `1` |
| `CTR-ITEM-33-002` | `classifyPromptCachePreference` / `resolvePromptCacheControl` | disabled→`not_requested`；best-effort→applied 或 explicit not-applied reason；required→applied 或 owner public error | internal closed reason/stale；public 只用 `CAPABILITY_UNAVAILABLE` / `MODEL_OPTION_UNSUPPORTED` / ITEM-12 accepted code | pure；default-off downstream calls=0 | ITEM-03 prepare/fence | control `1` |
| `CTR-ITEM-33-003` | `normalizePromptCacheUsage` / `projectPromptCacheUsage` | ITEM-03 closed observation + all four control dispositions → internal record + safe public projection | invalid observation 变 internal safe diagnostic；opt-in disposition退化为 absent/unknown，not_requested omit；不覆盖 base terminal | pure；no raw parser | ITEM-03 future collision-free M-11 UsageReceipt additive WO、ITEM-24 safe event | observation/internal/public usage `1` |
| `CTR-ITEM-33-004` | `classifyPromptCacheInvalidation` | ITEM-03/04 owner exact predecessor relation + previous/current stable semantic fingerprints → current/stale + causes | foreign/nonlinked relation invalid；Attempt proof mismatch never authorizes reuse | pure；no lookup/ledger/CAS/Clock | next ITEM-03 prepare、diagnostic | decision `1` |
| `CTR-ITEM-33-005` | Provider integration conformance | ITEM-03 descriptor/invocation/prefix/observation current sources → provider-neutral assertions | ITEM-03 exact errors；ITEM-33 不定义 adapter error | test-only；every adapter declaring cache support, at least every native semantic family | ITEM-03 owner amendment | conformance `1` |
| `CTR-ITEM-33-006` | application / usage-append / settlement-bind integration conformance（test-only） | current ITEM-03/11/12/04 owner pipeline + ITEM-33 pure reducers → ordered calls/append/orphan visibility/terminal facts | upstream errors 透传；no ITEM-33 application error | owner TestKits/current sources；ITEM-33 Mock 不模拟 I/O | ITEM-03 UsageCommitService、ITEM-04 settleAttempt | conformance protocol `1` |
| `CTR-ITEM-33-007` | pure-reducer TestKit | closed literal inputs → same validators/reducers/projectors | invalid fixture input=`PROMPT_CACHE_INPUT_INVALID` | no Host/network/store/Clock claims | focused/consumer tests | follows contract major |
| `CTR-ITEM-33-008` | existing public surface conformance | packed `@prologue/sdk` ModelCallOptions/UsageReceipt → compile/behavior assertions | public canonical errors | tarball + clean consumer | App adapters、ITEM-08、ITEM-24 | ITEM-03 public minor candidate |

## 3. Closed target types

### 3.1 Public preference

```ts
export type PromptCacheRetentionIntent =
  | "provider_default"
  | "short_lived"
  | "extended";

export type PromptCachePreferenceV1 =
  | Readonly<{
      schemaVersion: 1;
      mode: "disabled";
    }>
  | Readonly<{
      schemaVersion: 1;
      mode: "best_effort" | "required";
      retention: PromptCacheRetentionIntent;
    }>;
```

`unknown` 不是请求 intent；它只属于 observation。Disabled/default 不触发 cache-specific model resolution、capability、Policy、Context、serialized-prefix 或 breakpoint 工作。Best-effort / required 都不保证 hit/write/费用/TTL；区别只在 closed control 无法施加时是否允许 base call 继续。

```ts
export type PromptCacheNotAppliedReasonV1 =
  | "control_unsupported"
  | "retention_unavailable"
  | "breakpoint_unavailable"
  | "control_not_authorized";
```

`control_not_authorized` 只有在 ITEM-12 已用独立 receipt 证明 base egress 仍允许、且 Provider 可能自动缓存而“不施加 control”的风险仍可接受时合法。Base egress hard deny、auto-cache unacceptable、module/slot missing、malformed/corrupt/stale owner fact 都不是 best-effort reason，必须 fail closed。

### 3.2 ITEM-03-owned capability axes

以下 shape 必须先由 ITEM-03 additive amendment 拥有并进入 exact adapter descriptor digest；ITEM-33 只消费 validated receipt：

```ts
export type PromptCacheApplicationModeV1 =
  | "explicit_prefix_only"
  | "automatic_latest_cacheable"
  | "automatic_plus_explicit";

export type PromptCacheRetentionSemanticsV1 =
  | "provider_default"
  | "minimum_ttl"
  | "maximum_retention";

export type PromptCacheRetentionRefreshPolicyV1 =
  | "none"
  | "on_read"
  | "provider_defined";

export type PromptCacheBaseInputTokenRelationV1 =
  | "inclusive_subset"
  | "disjoint_additive";

export type ProviderPromptCacheControlCapabilityV1 =
  | Readonly<{ status: "unsupported" }>
  | Readonly<{
      status: "supported";
      protocolVersion: 1;
      breakpoint: "single_serialized_prefix";
      applicationModes: readonly PromptCacheApplicationModeV1[];
      retentionProfiles: readonly Readonly<{
        intent: PromptCacheRetentionIntent;
        profileId: string;
        semantics: PromptCacheRetentionSemanticsV1;
        durationSeconds: number | null;
        refreshPolicy: PromptCacheRetentionRefreshPolicyV1;
      }>[];
    }>;

export type ProviderPromptCacheObservationCapabilityV1 =
  | Readonly<{ status: "unreported" }>
  | Readonly<{
      status: "supported";
      protocolVersion: 1;
      mayReportWhenNotRequested: boolean;
      baseInputTokenRelation: PromptCacheBaseInputTokenRelationV1;
      reports: Readonly<{
        readTokens: boolean;
        writeTokens: boolean;
        outcome: boolean;
        retention: boolean;
      }>;
    }>;

export interface ProviderPromptCacheCapabilityV1 {
  readonly schemaVersion: 1;
  readonly control: ProviderPromptCacheControlCapabilityV1;
  readonly observation: ProviderPromptCacheObservationCapabilityV1;
}

/** ITEM-03 owner: Attempt projection over ITEM-06-owned attachment receipt/use lease. No new ref/store. */
export interface ProviderPromptCacheInvocationProofV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly providerAdapterRef: ExactRef<"provider-adapter">;
  readonly providerAttachmentReceiptDigest: `sha256:${string}`;
  readonly providerAttachmentLeaseDigest: `sha256:${string}`;
  readonly providerAdapterDescriptorDigest: `sha256:${string}`;
  readonly providerAdapterImplementationFingerprint: `sha256:${string}`;
  readonly adapterSemanticVersion: string;
  readonly invocationProofDigest: `sha256:${string}`;
}

/** ITEM-03 owner: validated projection from the same descriptor/invocation proof. */
export interface ProviderPromptCacheCapabilityProjectionV1 {
  readonly schemaVersion: 1;
  readonly invocationProofDigest: `sha256:${string}`;
  readonly capability: ProviderPromptCacheCapabilityV1;
  readonly capabilityDigest: `sha256:${string}`;
  readonly projectionDigest: `sha256:${string}`;
}
```

Rules：

- Descriptor field absent exact 等价 `control=unsupported` + `observation=unreported`；不得按 provider/model/endpoint name 猜。
- 两轴可任意合法组合：control unsupported 仍可 observation supported；disabled/not_requested 仍可收到 reported usage。
- `profileId` 由 ITEM-33 canonical validator 要求 lower-kebab ASCII `1..64` bytes：`^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`；App 不可传。
- Adapter semanticVersion 必须是 ITEM-03 descriptor validator 的 canonical SemVer 值，ASCII `1..64` bytes；ITEM-33 不宽松重解析或建立 model binding registry。
- `applicationModes` 长度 `1..3`、按 closed rank 唯一排序。Current applied control 只接受 `explicit_prefix_only`；automatic-only/combined facts仍进入 capability与Policy，但不能被标成 exact-one applied。
- `retentionProfiles` 长度 `1..3`，`intent`与`profileId`分别唯一；缺少某个requested intent表示该retention unavailable，不能回落到另一个profile或猜Provider default。
- `durationSeconds`：`provider_default` 必须为 `null` 且 `refreshPolicy=provider_defined`；其他 semantics 必须为 safe integer `1..31_536_000`。Retention semantics 不可互换；`minimum_ttl` 不能投影为 maximum guarantee，`on_read` 表示窗口会从读取后刷新而不是从首次写入形成绝对上限。
- `baseInputTokenRelation` 是 ITEM-03 native parser 的 closed composition truth：`inclusive_subset` 表示 cache token 已包含在 base total；`disjoint_additive` 表示 canonical base input total 必须由 native base + cache read + cache write安全求和。ITEM-33 从不自行改写 base usage。
- `ProviderPromptCacheCapabilityProjectionV1` 必须与同一 invocation proof 的 adapter ref/descriptor/version 对应；resolver 不接受 caller拼接的 naked capability+digest。

### 3.3 Upstream owner receipts

ITEM-33 不拥有 prompt serialization、Policy 或 Provider attachment registry。它只组合 owner receipts；exact type names 需由 owner WO 固定后回签到 ITEM-33 WO：

```ts
/** ITEM-11 owner: Operation-scoped ContextPack and system-tooling facts only. */
interface ContextPromptCacheFactsReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"prompt-cache-context-facts">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly contextPackRef: ExactRef<"context-pack">;
  readonly contextContentFingerprint: `sha256:${string}`;
  readonly systemToolingAtomRef: ExactRef<"prompt-atom">;
  readonly systemToolSnapshotRef: ExactRef<"tool-snapshot">;
  readonly systemToolingFingerprint: `sha256:${string}`;
  readonly compactionReceiptRef?: ExactRef<"compaction-receipt">;
  readonly compactionSemanticDigest?: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

/** ITEM-03 owner: canonical messages/tools/serialization and one breakpoint. */
interface SerializedPromptPrefixReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"serialized-prompt-prefix">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelResolutionRef: ExactRef<"model-resolution-receipt">;
  readonly modelResolutionReceiptDigest: `sha256:${string}`;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerAdapterRef: ExactRef<"provider-adapter">;
  readonly providerAttachmentReceiptDigest: `sha256:${string}`;
  readonly providerAttachmentLeaseDigest: `sha256:${string}`;
  readonly providerAdapterDescriptorDigest: `sha256:${string}`;
  readonly providerAdapterImplementationFingerprint: `sha256:${string}`;
  readonly adapterSemanticVersion: string;
  readonly providerInvocationProofDigest: `sha256:${string}`;
  readonly contextFactsRef: ExactRef<"prompt-cache-context-facts">;
  readonly contextFactsDigest: `sha256:${string}`;
  readonly canonicalMessagesDigest: `sha256:${string}`;
  readonly canonicalToolsDigest: `sha256:${string}`;
  readonly serializedPrefixDigest: `sha256:${string}`;
  readonly breakpoint: Readonly<{
    kind: "single_serialized_prefix";
    ordinal: 1;
    prefixByteLength: number;
    semanticDigest: `sha256:${string}`;
  }>;
  readonly receiptDigest: `sha256:${string}`;
}

/** ITEM-12 owner: base egress and cache-control decisions are distinct. */
interface PromptCachePolicyDecisionBundleV1 {
  readonly schemaVersion: 1;
  readonly attemptRef: ExactRef<"attempt">;
  readonly retention: PromptCacheRetentionIntent;
  readonly baseEgress: Readonly<{
    status: "allowed" | "denied";
    ref: ExactRef<"policy-receipt">;
    reasonCode?: string; // exact ITEM-12 accepted code when denied
    uncontrolledProviderCachingRisk: "acceptable" | "unacceptable";
    decisionFingerprint: `sha256:${string}`;
    receiptDigest: `sha256:${string}`;
  }>;
  readonly cacheControl: Readonly<{
    status: "allowed" | "denied";
    requestedApplicationMode: "explicit_prefix_only";
    requestedRetention: Readonly<{
      intent: PromptCacheRetentionIntent;
      profileId: string;
      semantics: PromptCacheRetentionSemanticsV1;
      durationSeconds: number | null;
      refreshPolicy: PromptCacheRetentionRefreshPolicyV1;
    }>;
    ref: ExactRef<"policy-receipt">;
    reasonCode?: string; // exact ITEM-12 accepted code when denied
    decisionFingerprint: `sha256:${string}`;
    receiptDigest: `sha256:${string}`;
  }>;
}
```

`ProviderAttachmentReceipt.ref` 的 owner kind 是 `ExactRef<"provider-adapter">`；本合同不创建独立的 provider-attachment ref kind。ITEM-03 拥有 Provider descriptor/ref与Model invocation projection；ITEM-06 executable attachment registry唯一签发process-local attachment receipt/use lease。当前 Attempt proof必须逐字段绑定两位owner的current facts；该 proof 不持久化、不进入 semantic fingerprint、不跨 restart/Attempt。Policy bundle顶层`retention`必须等于`cacheControl.requestedRetention.intent`，后者还必须逐字段等于 capability 中为当前 intent 选择的 profile；不能只授权粗粒度 intent 后再替换 semantics/duration/refresh。

ITEM-11 receipt 是 Operation-scoped stable facts并携带session relation，不声称 per-Attempt ownership；ITEM-03 当前 Attempt 的 serialized-prefix receipt 通过 exact context ref/digest 证明本次选择。ITEM-11 不决定 serialized bytes/breakpoint；ITEM-03 不重建 Context authorization；ITEM-33 不读取任何 raw prompt/tools/bytes。ITEM-03 core Usage owner readiness 是 Model module acquisition/composition gate：M-11 启用前必须已有 WO-013 的canonical base proposal/`appendOnce`、future collision-free M-11 UsageReceipt additive WO的safe projection接入，以及 ITEM-04 ref-binding path；ITEM-33 不签发、消费或持久化 per-Attempt settlement-capability receipt。

### 3.4 Attempt proof、stable semantic fingerprint 与 control

```ts
export interface PromptCacheAttemptProofV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelResolutionRef: ExactRef<"model-resolution-receipt">;
  readonly modelResolutionReceiptDigest: `sha256:${string}`;
  readonly providerAdapterRef: ExactRef<"provider-adapter">;
  readonly providerAttachmentReceiptDigest: `sha256:${string}`;
  readonly providerAttachmentLeaseDigest: `sha256:${string}`;
  readonly providerInvocationProofDigest: `sha256:${string}`;
  readonly contextFactsRef: ExactRef<"prompt-cache-context-facts">;
  readonly contextFactsReceiptDigest: `sha256:${string}`;
  readonly serializedPrefixRef: ExactRef<"serialized-prompt-prefix">;
  readonly serializedPrefixReceiptDigest: `sha256:${string}`;
  readonly baseEgressPolicyReceiptRef: ExactRef<"policy-receipt">;
  readonly baseEgressPolicyReceiptDigest: `sha256:${string}`;
  readonly cacheControlPolicyReceiptRef: ExactRef<"policy-receipt">;
  readonly cacheControlPolicyReceiptDigest: `sha256:${string}`;
  readonly attemptProofDigest: `sha256:${string}`;
}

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
  readonly providerAdapterDescriptorDigest: `sha256:${string}`;
  readonly providerAdapterImplementationFingerprint: `sha256:${string}`;
  readonly capabilityDigest: `sha256:${string}`;
  readonly effectiveApplicationMode: "explicit_prefix_only";
  readonly effectiveRetention: Readonly<{
    intent: PromptCacheRetentionIntent;
    profileId: string;
    semantics: PromptCacheRetentionSemanticsV1;
    durationSeconds: number | null;
    refreshPolicy: PromptCacheRetentionRefreshPolicyV1;
    policyDecisionFingerprint: `sha256:${string}`;
  }>;
  readonly semanticFingerprintDigest: `sha256:${string}`;
}

export interface PromptCacheBindingV1 {
  readonly schemaVersion: 1;
  readonly attemptProof: PromptCacheAttemptProofV1;
  readonly semanticFingerprint: PromptCacheSemanticFingerprintV1;
  readonly bindingDigest: `sha256:${string}`;
}

export type PromptCacheControlV1 =
  | Readonly<{
      schemaVersion: 1;
      status: "not_requested";
      attemptRef: ExactRef<"attempt">;
      preferenceDigest: `sha256:${string}`;
      decisionDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      status: "best_effort_not_applied";
      attemptRef: ExactRef<"attempt">;
      requestedRetention: PromptCacheRetentionIntent;
      reason: PromptCacheNotAppliedReasonV1;
      preferenceDigest: `sha256:${string}`;
      decisionDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      status: "best_effort_applied" | "required_applied";
      attemptRef: ExactRef<"attempt">;
      binding: PromptCacheBindingV1;
      retention: Readonly<{
        intent: PromptCacheRetentionIntent;
        profileId: string;
        semantics: PromptCacheRetentionSemanticsV1;
        durationSeconds: number | null;
        refreshPolicy: PromptCacheRetentionRefreshPolicyV1;
      }>;
      applicationMode: "explicit_prefix_only";
      breakpoint: Readonly<{
        kind: "single_serialized_prefix";
        ordinal: 1;
        semanticDigest: `sha256:${string}`;
      }>;
      controlProtocolVersion: 1;
      controlDigest: `sha256:${string}`;
    }>;
```

`not_requested` 在任何 cache-specific downstream read 前生成，不含 fake binding/capability/prefix digest。`best_effort_not_applied` 不是 disabled：它保留 requested retention 与闭合 reason，且后续 UsageReceipt 必须投影该事实。Applied control 必须同时持有当前 Attempt proof、稳定 semantic fingerprint 与 `explicit_prefix_only` effective mode。Provider 只有 automatic/combined mode 时，best-effort=`breakpoint_unavailable`，required=`MODEL_OPTION_UNSUPPORTED`；不得把 Provider 自己选择的 cacheable block 冒充 ITEM-03 serializer 证明的 exact prefix。

Attempt proof 只服务当前 dispatch fence 与 observation attach；其中 per-Attempt refs/digests、runtime attachment receipt/use lease/invocation identity 都不得进入 semantic fingerprint。Semantic fingerprint 只比较 Context 内容/compaction、system tooling、canonical messages/tools、serialized-prefix 内容+breakpoint semantic digest、exact model fingerprint、adapter descriptor/implementation、capability、effective application mode 与 effective retention duration/refresh/policy decision fingerprint。Same semantic/different Attempt 可判 `current`，但 binding/control digest 必因 Attempt proof 不同而不同，old control 仍不可复制到 retry/failover/new Attempt。

若某个 ITEM-03 adapter 的 native explicit protocol 还要求 routing key/hint，它只能在 adapter 内从 domain-separated stable prefix semantics + exact model/adapter cache namespace 派生；不能接受 caller key，不能混入 Attempt/ref/receipt/invocation/use-lease identity，也不能进入 public Contract。该值只是 owner native request mapping，不是 ITEM-33 新 type、ref、registry、store 或跨 Provider key guarantee。

`best_effort_not_applied` 没有 applied binding，因此不进入远端 prefix-control invalidation comparison；每个新Attempt仍重新求值 capability/dual Policy/breakpoint并生成新的decision digest。它不能把上一Attempt的not-applied reason当作current authorization。

### 3.5 ITEM-03-owned closed observation

```ts
export type PromptCacheTokenMetricV1 =
  | Readonly<{ status: "reported"; value: number }>
  | Readonly<{
      status: "unknown";
      reason: "not_reported" | "not_applicable" | "ambiguous" | "invalid_field";
    }>;

export type PromptCacheOutcomeV1 =
  | Readonly<{ status: "reported"; value: "hit" | "miss" | "write" | "partial" }>
  | Readonly<{ status: "unknown"; reason: "not_reported" | "ambiguous" | "invalid_field" }>;

export type PromptCacheObservedRetentionV1 =
  | Readonly<{ status: "reported"; value: PromptCacheRetentionIntent }>
  | Readonly<{ status: "unknown"; reason: "not_reported" | "ambiguous" | "invalid_field" }>;

export interface ProviderPromptCacheObservationV1 {
  readonly schemaVersion: 1;
  readonly attemptRef: ExactRef<"attempt">;
  readonly providerAdapterRef: ExactRef<"provider-adapter">;
  readonly providerAttachmentReceiptDigest: `sha256:${string}`;
  readonly providerAttachmentLeaseDigest: `sha256:${string}`;
  readonly providerInvocationProofDigest: `sha256:${string}`;
  readonly providerAdapterDescriptorDigest: `sha256:${string}`;
  readonly adapterSemanticVersion: string;
  readonly observationProtocolVersion: 1;
  readonly baseInputTokenRelation: PromptCacheBaseInputTokenRelationV1;
  readonly requestDisposition:
    | "not_requested"
    | "best_effort_applied"
    | "best_effort_not_applied"
    | "required_applied";
  readonly notAppliedReason?: PromptCacheNotAppliedReasonV1;
  readonly controlDigest?: `sha256:${string}`;
  readonly readTokens: PromptCacheTokenMetricV1;
  readonly writeTokens: PromptCacheTokenMetricV1;
  readonly outcome: PromptCacheOutcomeV1;
  readonly observedRetention: PromptCacheObservedRetentionV1;
  readonly observationDigest: `sha256:${string}`;
}
```

`controlDigest` required iff disposition 是 `best_effort_applied|required_applied`，否则 forbidden。`notAppliedReason` required iff `best_effort_not_applied`。`providerInvocationProofDigest` 必须匹配 normalizer 输入的 current process-local invocation proof，因而 not-requested/not-applied observation 也不能从旧 attachment/use lease attach。Raw Provider frame/body 永不越过 ITEM-03 adapter；delta/cumulative/final merge、duplicate terminal 去重与 canonical base input total composition也归该 adapter。Observation capability 与 disposition 独立：not-applied/not-requested 后 Provider 仍可能自动报告 usage。

### 3.6 Internal usage record 与 public-safe projection

```ts
export type PromptCacheUsageRecordV1 =
  | Readonly<{
      schemaVersion: 1;
      observationStatus: "present";
      attemptRef: ExactRef<"attempt">;
      providerAdapterRef: ExactRef<"provider-adapter">;
      providerAttachmentReceiptDigest: `sha256:${string}`;
      providerAttachmentLeaseDigest: `sha256:${string}`;
      providerInvocationProofDigest: `sha256:${string}`;
      providerAdapterDescriptorDigest: `sha256:${string}`;
      adapterSemanticVersion: string;
      observationProtocolVersion: 1;
      baseInputTokenRelation: PromptCacheBaseInputTokenRelationV1;
      requestDisposition:
        | "not_requested"
        | "best_effort_applied"
        | "best_effort_not_applied"
        | "required_applied";
      requestedMode: "disabled" | "best_effort" | "required";
      notAppliedReason?: PromptCacheNotAppliedReasonV1;
      bindingDigest?: `sha256:${string}`;
      controlDigest?: `sha256:${string}`;
      readTokens: PromptCacheTokenMetricV1;
      writeTokens: PromptCacheTokenMetricV1;
      outcome: PromptCacheOutcomeV1;
      requestedRetention: PromptCacheRetentionIntent | null;
      observedRetention: PromptCacheObservedRetentionV1;
      observationDigest: `sha256:${string}`;
      recordDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      observationStatus: "absent";
      attemptRef: ExactRef<"attempt">;
      providerAdapterRef: ExactRef<"provider-adapter">;
      providerAttachmentReceiptDigest: `sha256:${string}`;
      providerAttachmentLeaseDigest: `sha256:${string}`;
      providerInvocationProofDigest: `sha256:${string}`;
      providerAdapterDescriptorDigest: `sha256:${string}`;
      adapterSemanticVersion: string;
      requestDisposition:
        | "best_effort_applied"
        | "best_effort_not_applied"
        | "required_applied";
      requestedMode: "best_effort" | "required";
      notAppliedReason?: PromptCacheNotAppliedReasonV1;
      absenceReason: "not_reported" | "invalid_observation";
      bindingDigest?: `sha256:${string}`;
      controlDigest?: `sha256:${string}`;
      readTokens: Readonly<{ status: "unknown"; reason: "not_reported" | "invalid_field" }>;
      writeTokens: Readonly<{ status: "unknown"; reason: "not_reported" | "invalid_field" }>;
      outcome: Readonly<{ status: "unknown"; reason: "not_reported" | "invalid_field" }>;
      requestedRetention: PromptCacheRetentionIntent;
      observedRetention: Readonly<{ status: "unknown"; reason: "not_reported" | "invalid_field" }>;
      recordDigest: `sha256:${string}`;
    }>;

/** Public-safe aliases are deliberately independent of ProviderPromptCacheObservationV1. */
export type PromptCachePublicTokenMetricV1 =
  | Readonly<{ status: "reported"; value: number }>
  | Readonly<{
      status: "unknown";
      reason: "not_reported" | "not_applicable" | "ambiguous" | "invalid_field";
    }>;

export type PromptCachePublicOutcomeV1 =
  | Readonly<{ status: "reported"; value: "hit" | "miss" | "write" | "partial" }>
  | Readonly<{ status: "unknown"; reason: "not_reported" | "ambiguous" | "invalid_field" }>;

export type PromptCachePublicObservedRetentionV1 =
  | Readonly<{ status: "reported"; value: PromptCacheRetentionIntent }>
  | Readonly<{ status: "unknown"; reason: "not_reported" | "ambiguous" | "invalid_field" }>;

export interface PromptCachePublicMetricsV1 {
  readonly schemaVersion: 1;
  readonly readTokens: PromptCachePublicTokenMetricV1;
  readonly writeTokens: PromptCachePublicTokenMetricV1;
  readonly outcome: PromptCachePublicOutcomeV1;
  readonly observedRetention: PromptCachePublicObservedRetentionV1;
}

export type PromptCacheUsageV1 =
  | Readonly<PromptCachePublicMetricsV1 & {
      requestDisposition: "not_requested";
      requestedMode: "disabled";
      requestedRetention: null;
    }>
  | Readonly<PromptCachePublicMetricsV1 & {
      requestDisposition: "best_effort_not_applied";
      requestedMode: "best_effort";
      requestedRetention: PromptCacheRetentionIntent;
      notAppliedReason: PromptCacheNotAppliedReasonV1;
    }>
  | Readonly<PromptCachePublicMetricsV1 & {
      requestDisposition: "best_effort_applied";
      requestedMode: "best_effort";
      requestedRetention: PromptCacheRetentionIntent;
    }>
  | Readonly<PromptCachePublicMetricsV1 & {
      requestDisposition: "required_applied";
      requestedMode: "required";
      requestedRetention: PromptCacheRetentionIntent;
    }>;
```

Normalizer input relation：

```ts
export type NormalizePromptCacheUsageInputV1 = Readonly<{
  control: PromptCacheControlV1;
  invocationProof?: ProviderPromptCacheInvocationProofV1;
  observation?: ProviderPromptCacheObservationV1;
}>;
```

`invocationProof` required iff任一 opt-in disposition或 observation present；`not_requested + observation absent` 可在读取该 proof 前直接 omitted。它复用 ITEM-03 base Provider invocation 对 ITEM-06 current attachment receipt/use lease 的Attempt-bound projection，不触发 cache-specific capability/Policy/Context/prefix工作，也不创建第二 ref/receipt/store。

Rules：

1. Public projection 没有 Attempt/ref、provider/adapter/version、receipt/binding/control/observation digest 或 internal reason context。
2. `reported value:0` 是真实 0；unknown 不编码成 0/false/miss/empty object。
3. `not_requested` 只有在 ITEM-03 实际产出 closed observation 时才生成 record/public projection，`requestedMode=disabled`、`requestedRetention=null`；无 observation 则 public field omitted。
4. 三个 opt-in dispositions 无论 observation axis 是否 reported都必须生成 public projection。无 observation 时 internal 使用 `observationStatus=absent/absenceReason=not_reported` 并从 exact invocation proof取得 Attempt/adapter/attachment/descriptor/version facts；cache observation 无效但 base result 合法时使用 `absenceReason=invalid_observation`。两者都只投影 typed unknown，且**没有**伪造的 observationProtocolVersion/observationDigest。`best_effort_not_applied` 还必须始终保留 requested retention 与 exact not-applied reason。
5. Present/absent variant 都必须逐字段绑定 current Attempt、adapter ref、attachment receipt digest、attachment use-lease digest、descriptor digest、adapter semanticVersion 与 invocation proof digest；这些字段只用于内部 attach validation，不进入public projection或durable UsageReceipt字段。`bindingDigest/controlDigest` required iff disposition 是 applied、forbidden iff `not_requested|best_effort_not_applied`；`notAppliedReason` required iff best-effort not-applied。Applied 还必须匹配 current Attempt proof/control；wrong Attempt/receipt/use lease/descriptor/version 不能 attach。
6. ITEM-03 adapter 必须先按 descriptor 的 `baseInputTokenRelation` 产 canonical base input total：inclusive-subset不得重复加cache metrics；disjoint-additive须对native base+read+write做safe sum，任一必要字段unknown/invalid/overflow则base usage不能伪装reported。ITEM-33只并列投影cache detail，不相减、不自行重算base/billable tokens、不读取current pricing。Cache-tier pricing未进入ITEM-03 frozen pricing snapshot时，cost必须保持owner `unknown`，不能按普通input rate伪装精确estimate。
7. ITEM-24 只能消费 `PromptCacheUsageV1` 或同等 safe event projection，不能读取 internal record/raw observation。任何 public type 都不得以 indexed access、alias 或 re-export 指向 `ProviderPromptCacheObservationV1`。

### 3.7 Pure invalidation / stale decision

```ts
export type PromptCacheInvalidationCauseV1 =
  | "context_compacted"
  | "context_changed"
  | "system_tooling_changed"
  | "canonical_messages_changed"
  | "canonical_tools_changed"
  | "model_changed"
  | "adapter_changed"
  | "capability_changed"
  | "retention_policy_changed"
  | "serialized_prefix_changed";

export type PromptCacheInvalidationDecisionV1 =
  | Readonly<{ schemaVersion: 1; status: "current"; decisionDigest: `sha256:${string}` }>
  | Readonly<{
      schemaVersion: 1;
      status: "stale";
      causes: readonly PromptCacheInvalidationCauseV1[];
      decisionDigest: `sha256:${string}`;
    }>;
```

`classifyPromptCacheInvalidation(ownerExactPredecessor, previousSemantic, currentSemantic)` 只在 `ownerExactPredecessor` 是 ITEM-04 retry/failover linkage 或 ITEM-03 explicit prior binding 所明确给出的 exact predecessor relation 后运行。该 relation 的 accepted export/ref schema 必须由 ITEM-03/04 owner 冻结并原样消费；ITEM-33 不定义第二 ref、picker、repository 或 lineage ledger。Foreign/nonlinked relation 必须在 semantic comparison 前拒绝，禁止 latest、session-wide、相似 prefix 或 caller-selected lookup。

通过 relation gate 后，classifier 只比较 `PromptCacheSemanticFingerprintV1` 的稳定语义 components，按 closed cause rank 排序去重：Context content/compaction、system tooling、canonical messages/tools、serialized-prefix content+breakpoint semantic digest、exact model fingerprint、adapter descriptor/implementation、capability/effective application mode 与 effective retention duration/refresh/policy decision fingerprint。Exact predecessor refs 只证明 pair selection，不进入 semantic equality 或 decision digest；Attempt id/revision、任何 receipt ref/digest、runtime attachment receipt/use-lease/invocation identity 和 binding/control digest 同样被排除。

因此 different Attempt + same semantics 必须返回 `current`；这只说明远端 prefix 语义可能可复用，不授权复用 old control。每个 new Attempt 仍必须取得 fresh Attempt proof 并由 current receipts 重建 binding/control；proof mismatch 在 dispatch fence/observation attach 处 fail closed。Classifier 不持久化 lineage、不采 Clock、不 CAS、不建 ledger、不接受 explicit clear，不调用 Provider、不删除 remote cache、不修改历史 UsageReceipt/Attempt。

Initial Attempt或跨 Operation 根本没有 owner-signed exact predecessor ref 时不调用 classifier，也不伪造 empty digest、generation 或 synthetic `current` receipt。ITEM-03 直接用 current owner receipts/serialized prefix 生成新的 Provider request/key，并进入 WO-002 构造该 Attempt 的 fresh proof/control；old control 一律不可复用。已提供但foreign/nonlinked/corrupt的 relation 不是absence，必须在dispatch前fail closed。若未来需要跨 call 连续诊断，ITEM-03 explicit-prior-binding或ITEM-04 retry/failover owner必须先签发 exact predecessor ref；ITEM-11只提供semantic facts，ITEM-33不反向补 lineage seam，也不承诺 stale 后 remote delete。

## 4. Owner seams 与 write responsibility

| Seam | Producer / write owner | ITEM-33 consumes/produces | Current blocker |
|---|---|---|---|
| Capability descriptor + native control + raw parser | ITEM-03 exact Provider adapter | consumes owner-bound capability projection with application mode、retention duration/refresh、base-token relation；必要时从stable prefix semantics派生native routing hint；closed observation only | no current fields/parser variant |
| Executable attachment receipt/use lease | ITEM-06 | consumes unique process-local registry proof；no callback invocation、second Map/ref/store | exact current projection not done |
| Provider invocation/capability proof projection | ITEM-03 | binds current Attempt/model/adapter descriptor/version to ITEM-06 receipt/use lease for control/observation/usage attach；never persists or exposes it | exact projection not done |
| Context facts receipt | ITEM-11 | consumes Operation-scoped ref/digest/system-tooling/compaction facts；current Attempt selection由ITEM-03 prefix receipt证明 | no cache facts receipt |
| Canonical serialization + one breakpoint | ITEM-03 | consumes serialized-prefix receipt | no pre-dispatch receipt |
| Base egress + cache-control authorization | ITEM-12 | consumes two exact decisions/fingerprints；never invents allow | no split cache action/resource |
| Explicit-prior-binding predecessor selection | ITEM-03 | consumes owner-signed exact relation only；foreign/nonlinked rejected；no-link skips classifier | no accepted prompt-cache predecessor export/ref or selection tests |
| Retry/failover predecessor linkage | ITEM-04 | consumes exact previous/current Attempt relation only；never picks latest | no accepted prompt-cache retry/failover relation tests |
| Attempt proof composition | ITEM-03 | consumes existing adapter ref + ITEM-06 attachment receipt/use-lease + ITEM-03 invocation proof digests | exact source shape not done；no `provider-attachment` ref |
| Control reducers | ITEM-33 | produces disabled/best-effort/required pure dispositions + applied binding | blocked on owner receipts |
| Usage semantics | ITEM-33 | internal record + public projection | closed observation missing |
| Canonical base UsageReceipt proposal / durable row | ITEM-03 `WO-013` | base-only deterministic proposal + `appendOnce`；不拥有M-11 optional cache field | WO-013 incomplete |
| Safe cache projection → UsageReceipt proposal/public field | ITEM-03 future collision-free M-11 additive WO | consumes ITEM-33 public-safe projection；adds `UsageReceipt.promptCache?` and focused source/tests without changing WO-013 completion | owner WO尚未创建 |
| Terminal usage binding | ITEM-04 `settleAttempt` | consumes exact `usageReceiptRefs` only；terminal CAS makes row reachable | aggregate owner incomplete |
| Core Usage readiness gate | ITEM-03 Model composition | module acquisition proves ITEM-03 append and current ITEM-04 bind dependencies ready；no per-Attempt receipt | current owner WOs incomplete |
| Safe event / telemetry | ITEM-24 | consumes public-safe usage only | no consumer yet |
| Public fields/version | ITEM-03 | ITEM-33 conformance only | additive amendment missing |
| API Report/package/tarball/clean consumer | ITEM-01 | ITEM-33 conformance only | owner gates missing |

No seam is raw/generic invoke、`Record<string,unknown>` Provider parser、JSON-path patch、callback-defined transaction、deep import 或 second registry/repository。

## 5. Public、consumer 与 no-control observation

- `ModelCallOptions.promptCache` 只接受 V1 preference；omitted/disabled 不做 control work。显式 best-effort/required 在 M-11 module/slot 未装配时均返回 `CAPABILITY_UNAVAILABLE`，不是 disabled。
- 三个 opt-in dispositions 的 `UsageReceipt.promptCache` 始终存在；observation absent 时 metrics/outcome/observed retention 是 typed unknown，不能 omitted 或伪造 observation digest。Best-effort not-applied 还必须保留 requested mode/retention/reason。
- `not_requested` 只有在 Provider 实际报告 cache usage、ITEM-03 产 closed observation 时才出现 public projection；否则 field 可 omitted，omitted 不等价 0。
- App、ITEM-08 与 ITEM-24 只读 public projection；不得解析 Provider raw、读取 internal digests、写 UsageReceipt/Attempt 或触发 warm/failover。
- Required unavailable/denied 默认不自动 failover。Best-effort 只对 closed four reasons继续 base call；malformed/stale/corrupt/base-egress hard deny不得降级。App 若显式走 ITEM-03 failover/retry，必须 new Attempt、fresh resolution/policy/context/prefix/capability/proof/control；dispatch 后不得删除 control 自动 retry。

## 6. Stable errors 与 precedence

所有错误使用 architecture 统一 category/recovery，copied/frozen；禁止 prompt/tool schema、credential、endpoint/path、raw body、stack 与 internal digest。ITEM-33 可在 pure reducer 内保留 `PROMPT_CACHE_INPUT_INVALID`、`PROMPT_CACHE_BINDING_STALE`、`PROMPT_CACHE_OBSERVATION_INVALID` 作为 internal result/diagnostic，但不得扩张 public `PrologueError` union。

| Condition | Public owner result | ITEM-33 internal result |
|---|---|---|
| malformed public preference | ITEM-03 `MODEL_INPUT_INVALID` | `PROMPT_CACHE_INPUT_INVALID` |
| M-11 module/slot/core Usage gate unavailable | `CAPABILITY_UNAVAILABLE` | unavailable reason only |
| resolved Provider/model 不支持 required explicit-only control/retention/breakpoint | ITEM-03 `MODEL_OPTION_UNSUPPORTED` | one of the closed not-applied reasons |
| ITEM-12 base egress / hard deny / cache-control deny in required | exact accepted ITEM-12 code（例如 `POLICY_DENIED` / `HARD_DENY_MATCHED` / owner-selected unavailable code） | receipt reason，no remap |
| best-effort closed four reasons且base egress明确允许 | no error；base call continues | `best_effort_not_applied(reason)` |
| owner proof malformed/corrupt or repeatedly stale | exact owner validation/conflict/reconciliation code | internal invalid/stale；never not-applied |
| cache-only observation invalid with valid base result | no Model Call failure；bounded safe diagnostic | `PROMPT_CACHE_OBSERVATION_INVALID` + typed-unknown fallback |

Precedence：public shape → module/core Usage readiness → exact owner/ref/Attempt relation → model/adapter capability → ITEM-12 **base egress** decision → ITEM-12 **cache-control** decision → ITEM-11/03 receipt relation → semantic/stale check → dispatch fence → ITEM-03 base protocol → cache observation binding → ITEM-33 projection → ITEM-03 future collision-free M-11 UsageReceipt additive WO接入WO-013 canonical base proposal → WO-013 append → ITEM-04 terminal ref bind → safe projection visibility。Base egress denied 或 uncontrolled Provider caching risk unacceptable 时，不得产生 `control_not_authorized` 并继续。前一步失败，后续 I/O 为 0；upstream exact error 不包成 generic cache error。

## 7. Final observation → UsageReceipt append → terminal ref bind

V1 复用 ITEM-03 WO-013 已冻结的 durable 顺序；允许不可达 durable orphan，但禁止 public-visible orphan/late-write：

1. ITEM-03 exact adapter finalize 至多一个 closed final observation；base terminal/result 先完成 semantic classification，但尚未 durable settle。
2. ITEM-33 pure normalizer 以 current process-local invocation proof验证present/absent internal record，再产public projection：三个 opt-in dispositions + no observation 产 closed absent/not_reported record；invalid cache observation 产 closed absent/invalid_observation record 与 safe diagnostic；best-effort not-applied 始终保留 reason；not_requested + no usable observation 不产 cache projection。Invocation/use-lease proof不进入durable public projection，任何cache-only问题都不反转合法base result。
3. ITEM-03 future collision-free M-11 UsageReceipt additive WO把ITEM-33 safe cache projection加入WO-013 canonical base `UsageReceiptProposal`；此时尚未写 repository，且该additive接入不改变WO-013 P0 completion。
4. ITEM-03 `WO-013` 的 `UsageReceiptRepository.appendOnce` 提交 deterministic immutable row。Response loss 按 deterministic ref exact get；same bytes replay，absent same command append，different/corrupt reconcile。
5. ITEM-04 `settleAttempt` single writer 只接 terminal proposal + exact `usageReceiptRefs`，在 terminal CAS 中绑定 ref。只有 accepted terminal snapshot 传播的 ref 才使 receipt 对 public/Budget/P1 query 可达；repository 无 list surface。
6. Append 成功、bind 前 crash 允许 durable orphan row；same terminal command读取相同 row 继续 bind。若最终 winner 未绑定该 ref，row保持不可达且不被 public/query扫描。Terminal bind response loss读取 winner；不 append 第二 row、不 late mutate Attempt。

如果 ITEM-03 WO-013 base proposal/append、future M-11 UsageReceipt additive WO或ITEM-04 bind path任一未装配，显式 M-11 在 Model module acquisition/start 前返回 `CAPABILITY_UNAVAILABLE`，WO-006/008 继续 blocked；这不是 per-Attempt settlement receipt，也不进入 control binding。Dispatch 后 append/settle outcome 不确定时只走 ITEM-03 WO-013 / ITEM-04 existing unknown/reconcile，不生成 cache-specific failure、自动去 control retry 或第二 ledger。

## 8. Pure Mock / TestKit

`createPromptCacheReducerTestKit`（是否 public 由 ITEM-03/01 决定；V1 推荐 internal test-only）只封装 CTR-001～004 pure functions：

- default preference disabled；explicit best-effort/required、dual Policy decisions、Attempt proofs/semantic fingerprints、closed observations；
- no network/Host/Store/Clock/CAS/lease/application callback；
- production 与 test 调用同 validators/canonicalizers/reducers/projector，不复制算法；
- never claims Provider hit、cost、TTL、privacy、Host security 或 process crash recovery；
- reported zero 与 unknown 独立；mutation/Proxy/accessor/symbol input 不能污染输出。

Application append/orphan visibility/terminal binding recovery 用 owner TestKit/fixtures 在 WO-006 integration test 证明，不冒充 ITEM-33 public Mock 能力。

## 9. Versioning

- Preference/capability-consumer/invocation proof/Attempt proof/semantic fingerprint/binding/control/observation/internal usage/independent public aliases/invalidation decision schemas 均为 `1`；canonical key order、number/NFC grammar、digest domain、application mode、base-token relation、retention duration/refresh、unknown/zero、disposition/reason 或 proof-vs-semantic 语义变化 breaking。
- ITEM-03 capability descriptor、ModelCallOptions 与 UsageReceipt 是 additive public minor 候选，但必须由其 owner WO 更新 version 与 API Report；ITEM-33 不能自行修改 baseline 或宣称兼容。
- Control V1 固定 `disabled|best_effort|required`、four not-applied reasons、`explicit_prefix_only` effective mode 与 one SDK-specified breakpoint。新增 caller-defined fallback、多 breakpoint、caller TTL/key、automatic placement作为applied语义、remote clear 或 public provider diagnostics 都需新 Contract review，不是 silent minor。
- Adapter mapping/raw parser 随 exact ITEM-03 adapter semanticVersion + descriptorDigest + observation/control protocol negotiation；不得按 model name 或私有 ID 绑定。
- Public projection 新增 optional safe field 可 minor；public type索引 internal Provider union、暴露 internal ref/version/digest、删除 best-effort disposition/reason、改变 not_requested 语义或把 unknown 变 0 均 breaking。
