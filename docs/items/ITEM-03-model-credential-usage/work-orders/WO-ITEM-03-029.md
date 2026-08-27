# WO-ITEM-03-029 M2 ModelCall production source

> 本页是 M2 Model 模块唯一实现入口。revision 15 在revision 14已闭合的production seam与21-key regression allowlist上，补齐send-closed直接fixture的exact修改范围。当前等待revision 15 fresh scoped Contract review、02-015-B accepted Host/SQLite baseline与WO-ITEM-10-011 implementation accepted，任一未关闭都不得实现。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-029` / `CTR-ITEM-03-092` |
| 设计修订 | `15` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 已满足产品前置 | `WO-ITEM-03-028`、`WO-ITEM-04-025`、`WO-ITEM-03-030`、`WO-ITEM-03-031` 与 `WO-ITEM-01-025` R-F Gate 均 `done/accepted`；R-F checkpoint=`c6c677ed` |
| 执行阻塞 | revision 15 fresh scoped A级 Contract review必须Blocker/P1=`0/0`；本WO与02-015-B共享`sqlite.rs`、Tauri `lib.rs`及plugin integration test，严格先等02 accepted并退出writer；ITEM-10 `WO-ITEM-10-011` Contract review已`ACCEPT 0/0/0`且`ready/ready`，仍须等其implementation accepted。三项独立；01-026只装配accepted producers，不成为Host或Effect事实生产者 |
| 后继 | `WO-ITEM-05-021`、`WO-ITEM-01-026` |
| 迁移分类 | `借鉴 + 全新组装`；Adeptify 只作行为参考，vendor copy=`0` |
| 风险等级 | `A`：runtime provenance、credential、外部网络、Operation/Attempt、durable Resource/Usage、unknown recovery |
| 完成等级 | `内部完整 / Model source + durable Host dispatch inspection producer`；global trusted construction、Runtime/public/package 激活归 `WO-ITEM-01-026` |

## 1. 功能与目标

把已验收的 Model resolution、Provider、ResultResource、Usage、Operation 与 `ModelNetworkHostPort` 组装为 production ModelCall source。调用方提交 typed Model call input，不提交 `operationRef`、21 键 Host execute payload、secret 或 durable receipt；source 生成并传播 owner-confirmed current refs。成功返回 terminal Operation/Attempt、Usage 与 ResultResource exact refs；结果不确定返回 `reconciliation_required`。

非目标：不修改 package exports、Runtime public facade、global composition、Function/Agent、Provider failover、预算 extension、`PrologueHost` 或 foreign owner 状态机；不以 Memory/TestKit 冒充 production source。`PrologueHost` 继续只承载 Kernel Host 能力，不新增任何 Model feature Port。

## 2. 必要背景与系统边界

既有Model产品前置已关闭：ITEM-04 提供 production ResultResource application，03-030 提供 canonical Provider artifact，03-031 提供 Usage terminal source，R-F 已由 `c6c677ed` accepted；revision 14消费的current Effect lineage foreign seam仍等待10-011 implementation accepted。10-011 Contract review已`ACCEPT 0/0/0`且`ready/ready`，不等于实现accepted。029 自己交付 Model source、七个 Model-owned Port role、Operation disposition-aware anti-corruption、Model-owned terminal digest，以及 source-internal opaque Runtime binding factory。它只接收由 Model factory 创建且仍 active 的 `M2AcceptedModelRuntimeBindingV1`；binding 同时封装 `RuntimeIdentity`、`VerifiedHostIdentity`、`ModelNetworkHostPort`、exact四方法`M2ModelNetworkAuthorityPreparationPortV1`与10-011 `EffectCurrentLineagePortV1`。WeakSet 只证明该 binding 由 Model factory 创建，不宣称证明结构 identity 与 Port 的 Host provenance。

全局 composition 仍由 01-026 唯一拥有：trusted root封闭创建feature Ports、authority `prepare/inspectBinding/recoverPrepared/complete` producer、effect-receipt citation builder与opaque binding；public caller无Port/identity/binding注入面。authority `inspectBinding`只委托029 Tauri durable authority adapter的同名方法，adapter内部运输existing `model_network_inspect_v1` M2 operation；legacy `ModelNetworkHostPort.inspect(preparationRef)`不得代替。四态事实与Host receipt digest的唯一production owner则归029的现有`model_network_dispatch.rs` SQLite row + `model_network.rs` command branch；01-026只能调用并closed decode该accepted Port，不能注入observation、callback、citation、dispatch ref或consumer verdict。producer只调用accepted PolicyReceipt、Effect prepare/authorize/deny/ask/begin-dispatch/settle/reconcile、HostSandbox、DispatchFence与durable Host inspect owners，不等待M3。029不改`PrologueHost`、Host command registry、Tauri bridge、manifest、ACL或Runtime capability。

唯一写 owner 不变：Session/Operation/Attempt/ResultResource 归 ITEM-04，Usage/Model/Provider/Credential 归 ITEM-03，secret/network execution 归 Host。Model adapter 只做 closed decode、anti-corruption mapping 与调用顺序，不建 repository、latest lookup、cache 或第二 ledger。

## 3. 架构位置与调用链

```text
M2 Model source.start(schema-1 caller input；无 operationRef)
→ Operation.prepare / prepareAttempt（取得 owner-confirmed current refs）
→ recovery gate：只重建stable authorityBindingRef → captured authority.inspectBinding → 10-011 inspectCurrent → authority.recoverPrepared|complete
→ Resolution + resolved input + frozen tools + Provider request/options prepare
→ Credential authorize
→ opaque binding.authority.prepare(current Attempt + canonical target/request/dispatch facts)
→ authority producer: Sandbox/Fence prerequisites → durable stable authority bind → Effect authorize → begin-dispatch/inspect
→ dispatching Effect + authorized refs → network preparation
→ Operation.markDispatched(applied)
→ captured ModelNetworkHostPort.execute（Host-side live authority touch）
→ Provider consume/finalize → canonical finished artifact
→ captured authority.inspectBinding → 10-011 inspectCurrent → opaque binding.authority.complete（按stable authority binding执行Host exact inspect；另用Effect owner-confirmed current exact ref settle或reconciliation-required）
→ ResultResource writer → Usage terminal source
→ Operation settle completed|failed|cancelled
→ schema-1 terminal union；不确定则 reconciliation_required
```

`model/core` 只依赖七个 Model-owned narrow roles；新增 authority Port 只消费 Model 已验证的当次事实并返回 owner refs，不 mint authority。`model/adapters/m2-model-call-source.ts` 把 accepted owner sources与 opaque binding映射成这些 roles；同Item的Tauri adapter只把existing inspect command closed映射成durable dispatch inspection Port。authority/lifecycle orchestration producer归01-026，durable four-state producer归本WO，二者不能互相冒充。

## 4. exact schema-1 caller input

`M2ModelCallStartInputV1` 是 exact plain-data object。required keys 恰为：

```ts
type M2FrozenModelToolBundleInputV1 = Readonly<{
  schemaVersion: 1;
  bundleRef: ExactRef<"frozen-resource-bundle">;
  receiptDigest: `sha256:${string}`;
  capabilityContextDigest: `sha256:${string}`;
  entries: readonly Readonly<{
    ref: ExactRef<"tool">;
    revision: number;
    name: string;
    description: string;
    inputSchemaFingerprint: `sha256:${string}`;
    outputSchemaFingerprint: `sha256:${string}`;
    snapshotDigest: `sha256:${string}`;
    useDigest: `sha256:${string}`;
  }>[];
}>;

type M2ModelCallStartInputV1 = Readonly<{
  schemaVersion: 1;
  sessionRef: ExactRef<"session">;
  operationId: string;
  attemptId: string;
  selection: ResolveModelSelectionV1;
  requiredCapabilities: ModelCapabilityRequirementV1;
  messages: readonly ModelMessageInputV1[];
  options: ModelCallOptionsV1;
  structuredMode: StructuredMode;
  timeouts: ModelCallTimeoutsValueV1;
  idempotencyKey: string;
  frozenTools?: Readonly<{
    bundle: M2FrozenModelToolBundleInputV1;
    tools: readonly Readonly<{
      ref: ExactRef<"tool">;
      name: string;
      description: string;
      inputSchemaFingerprint: `sha256:${string}`;
      outputSchemaFingerprint: `sha256:${string}`;
    }>[];
  }>;
  signal?: AbortSignal;
}>;
```

只有 `frozenTools`、`signal` 可 absent；`frozenTools` present 时其 root keys 恰为 `bundle,tools`，并由 accepted `projectFrozenModelToolsForCallV1` 消费，`options.toolChoice` 是唯一 tool choice。caller input **没有** `operationRef`、`attemptRef`、model/provider resolved identity、fingerprint、credential/use token、policy/sandbox/effect/network receipt、`execute`、adapter state、terminal fingerprint、Host/bridge/fetch/callback 或 raw secret；上述值全部由 source 从 accepted owner 输出生成。extra/symbol/accessor/inherited/Proxy、错误 schema/ref/digest/id/key、非法 optional presence 在任何 dependency call 前投影 `MODEL_INPUT_INVALID`。

## 5. Contract

公共行为由 `BEH-ITEM-03-056` 冻结；本切片消费 `CTR-ITEM-04-121` 与 `CTR-ITEM-03-086/087`，不得重定义 foreign owner。

### CTR-ITEM-03-092

**Surface：** source-internal `packages/sdk/src/model/adapters/m2-model-call-source.ts#createM2ModelCallSourceV1`、`createM2AcceptedModelRuntimeBindingV1`、`invalidateM2AcceptedModelRuntimeBindingV1`、opaque `M2AcceptedModelRuntimeBindingV1`、`M2ModelCallSourceV1`、`M2ModelCallStartInputV1` 与 `M2ModelCallTerminalV1`；Model-owned `M2ModelNetworkAuthorityPreparationPortV1`、Operation anti-corruption union与receipt/input纠偏只落在 `model/core/ports/model-call.ts` 与 `model/core/application/call-model.ts`。不增加 package export、global composition、`PrologueHost` feature Port 或 Runtime capability。

**输入 / 输出：** factory 只接 §6 closed dependencies；`start(M2ModelCallStartInputV1) → Promise<M2ModelCallTerminalV1>` 只接 §4 exact input，caller 不提交 `operationRef`。terminal 是以下 exact schema-1 union，四个 variant 不得增删/改名字段：

```ts
type M2ModelCallTerminalV1 =
  | Readonly<{
      schemaVersion: 1;
      kind: "completed";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      resultResourceRef: ExactRef<"result-resource">;
      usageReceiptRef: ExactRef<"usage-receipt">;
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "failed";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      code: M2ModelCallFailureCodeV1;
      resultResourceRefs: readonly ExactRef<"result-resource">[];
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "cancelled";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      code: "MODEL_CANCELLED" | "MODEL_TIMEOUT";
      resultResourceRefs: readonly ExactRef<"result-resource">[];
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "reconciliation_required";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      stage: M2ModelCallReconciliationStageV1;
      inspectRefs: Readonly<{
        networkPreparationRef?: ExactRef<"model-network-preparation">;
        dispatchReceiptRef?: ExactRef<"model-network-dispatch">;
        resultResourceRefs: readonly ExactRef<"result-resource">[];
        usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      }>;
      receiptDigest: `sha256:${string}`;
    }>;
```

`M2ModelCallFailureCodeV1` 恰为 `MODEL_INPUT_INVALID | MODEL_INPUT_RESOURCE_STALE | MODEL_INPUT_RESOURCE_UNSUPPORTED | MODEL_INPUT_RESOURCE_UNAVAILABLE | MODEL_RESOLUTION_DENIED | MODEL_RESOLUTION_AMBIGUOUS | MODEL_REF_STALE | MODEL_CAPABILITY_MISMATCH | MODEL_OPTION_UNSUPPORTED | MODEL_TOOL_DEFINITION_STALE | MODEL_TOOL_CHOICE_UNAVAILABLE | IDEMPOTENCY_CONFLICT | CREDENTIAL_NOT_FOUND | REAUTH_REQUIRED | CREDENTIAL_UNAVAILABLE | ATTACHMENT_MISSING | ATTACHMENT_MISMATCH | NETWORK_DENIED | NETWORK_ENFORCEMENT_UNAVAILABLE | PROVIDER_ERROR | OUTPUT_VALIDATION_FAILED | USAGE_UNAVAILABLE`。`M2ModelCallReconciliationStageV1` 恰为 `operation_prepare | attempt_prepare | resolution | input | provider_prepare | credential_authorize | dispatch_prepare | network_prepare | dispatch_mark | network_execute | provider_finalize | result_resource | structured_output | usage_commit | operation_settle`。在拿到 owner-confirmed Operation/Attempt pair 前发生的 invalid/reconciliation 以同码 `ModelDomainError` reject；pair 已确认后只能返回上述 terminal union。

**稳定错误：** start/terminal只重建 frozen safe `ModelDomainError{code,retry,recovery}`。factory raw dependency畸形、非 Model factory binding/plain copy唯一映射既有 `MODEL_INPUT_INVALID{retry:"never",recovery:"fix_input"}`；binding 已被 invalidate 时，无论 source 创建、new start 或 in-flight 在下一个 authority/Host 边界观察到，都唯一映射既有 `RECONCILIATION_REQUIRED{retry:"never",recovery:"reconcile"}`。`RUNTIME_NOT_READY` 不属于 029 Model failure union，只能由 01-026 public Runtime gate 在进入 Model 前返回。按 §8 逐码映射，不透传 foreign object/cause/context。Model error policy逐码为：input/option/tool/provider-invalid=`never/fix_input`，stale=`never/refresh_ref`，credential missing=`never/refresh_ref`，reauth=`after_reauth/reauthenticate`，attachment=`never/recompose_runtime`，credential/network/usage unavailable=`same_operation/reconcile`，cancel/timeout=`never/fix_input`，reconciliation=`never/reconcile`。安全 context 只含 bounded stage、exact refs 与 digests，不含 secret、正文、raw frame、request body、URL query、header、绝对路径或 owner raw error。

**Mock / 消费方：** production source 与 deterministic Mock/TestKit 运行同一 input/terminal/error/ordering conformance；Mock 只证明 Contract/状态机，不证明 Host secret、TLS、DNS/SSRF 或 OS sandbox。直接生产消费者为 `WO-ITEM-05-021` 与唯一 integration writer `WO-ITEM-01-026`；01-026 accepted 前 clean-installed package 继续稳定 unavailable。

**版本：** schema/source version `1`，design revision `15`。改变 factory/input closed keys、authority prepare/inspectBinding/recoverPrepared/complete input/result、stable authority binding/current Effect lineage、Effect lifecycle、Host四态/digest、trusted construction seam、opaque binding/lifecycle、terminal union/digest、failure/stage code闭集、七role mapping或Operation anti-corruption均为 breaking；public/package 激活不属于本版本。

## 6. closed factory、Model-owned authority Port 与 opaque process-local binding

`createM2ModelCallSourceV1` 唯一参数 `M2ModelCallFactoryDependenciesV1` 的 own enumerable data keys 恰为：

```ts
type M2ModelCallFactoryDependenciesV1 = Readonly<{
  schemaVersion: 1;
  runtimeBinding: M2AcceptedModelRuntimeBindingV1;
  operations: M2OperationSourceV1;
  resolution: Readonly<{
    resolve(input: ResolveModelInputV1): Promise<ModelResolutionReceiptV1>;
    prepareUse(input: ModelResolutionReceiptV1): Promise<ModelResolvedUseV1>;
  }>;
  modelInput: Pick<ModelInputService, "resolve">;
  credential: Pick<CredentialAdminService, "authorizeUse">;
  resultResources: Pick<ProviderArtifactResultResourceWriterV1, "create">;
  usage: Pick<ProviderUsageTerminalSourceV1, "commit">;
  structuredOutput: Pick<StructuredOutputServiceV1, "finalize">;
}>;
```

`M2OperationSourceV1` 的 method set 恰为 `prepare,prepareAttempt,markDispatched,settleAttempt,markAttemptUnknown,cancel`；新增`cancel`只投影accepted Session `OperationCommandPort.cancel`的prepared-Attempt terminal edge，不新增Session状态或写owner。每个 nested dependency 同样必须是 exact plain own-data method object；factory 构造时逐一捕获 method + original receiver并冻结，不 `bind`、不在运行中重读、不接受 inherited/accessor/Proxy/extra/symbol key。Provider不是factory dependency：source从`resolution.prepareUse`的validated `ModelResolvedUseV1.providerUseLease.adapter` closed decode exact `descriptor,prepare,consume,cancel,finalize,classify`并捕获当次adapter+receiver。任何缺失/畸形 dependency在factory时、畸形adapter在start时抛`MODEL_INPUT_INVALID`，后续call=`0`。

Model-owned authority Port revision 14 exact methods恰为`prepare,inspectBinding,recoverPrepared,complete`。stable Host row identity只用`authorityBindingRef/digest`；`originalPreparedEffectRef/currentEffectRef`是分离的Effect owner lineage facts，不参与Host row key。current exact `effectRef`仍必须进入existing Host execute request，但只用于accepted Fence/Effect live-check，绝不能替代stable binding定位。`inspectBinding/recoverPrepared/complete`不接Host observation、dispatch receipt或callback结果：

```ts
type M2ModelNetworkAuthorityPreparationInputV1 = Readonly<{
  schemaVersion: 1;
  currentAttempt: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    state: "prepared";
  }>;
  target: Readonly<{ kind: "network"; origin: string }>;
  request: Readonly<{
    adapterRef: ExactRef<"provider-adapter">;
    routeProfileRef: ExactRef<"model-network-route-profile">;
    networkRequestDigest: `sha256:${string}`;
    requestBodyDigest: `sha256:${string}`;
    credentialRef: ExactRef<"credential">;
    credentialUseTokenRef: string;
    credentialAuthorizationReceiptDigest: `sha256:${string}`;
    hostCapabilityDigest: `sha256:${string}`;
    expiresAtMs: number;
  }>;
  dispatch: Readonly<{
    idempotencyKey: string;
    dispatchFingerprint: `sha256:${string}`;
  }>;
}>;

interface M2ModelNetworkAuthorityPreparationPortV1 {
  prepare(
    input: M2ModelNetworkAuthorityPreparationInputV1,
  ): Promise<M2ModelNetworkAuthorityPreparationResultV1>;
  inspectBinding(
    input: M2ModelNetworkAuthorityBindingInspectionInputV1,
  ): Promise<M2ModelNetworkAuthorityBindingInspectionResultV1>;
  recoverPrepared(
    input: M2ModelNetworkAuthorityPreparedRecoveryInputV1,
  ): Promise<M2ModelNetworkAuthorityPreparedRecoveryResultV1>;
  complete(
    input: M2ModelNetworkAuthorityCompletionInputV1,
  ): Promise<M2ModelNetworkAuthorityCompletionResultV1>;
}

type M2ModelNetworkAuthorityBindingInspectionInputV1 = Readonly<{
  schemaVersion: 1;
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
}>;

type M2ModelNetworkAuthorityBindingInspectionResultV1 = Readonly<{
  schemaVersion: 1;
  kind: "binding";
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
  authorityBindingDigest: `sha256:${string}`;
  attemptRef: ExactRef<"attempt">;
  sandboxLeaseRef: ExactRef<"sandbox-lease">;
  policyReceiptRef: ExactRef<"policy-receipt">;
  originalPreparedEffectRef: ExactRef<"effect">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  dispatchFingerprint: `sha256:${string}`;
  phase: "bound" | "claimed" | "dispatching_ambiguous" | "known_not_dispatched" | "active" | "terminal" | "unknown";
  receiptDigest: `sha256:${string}`;
  storeRevision: number;
}>;

type M2ModelNetworkAuthorityPreparedRecoveryInputV1 = Readonly<{
  schemaVersion: 1;
  currentAttempt: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    state: "prepared";
  }>;
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
  originalPreparedEffectRef: ExactRef<"effect">;
  currentEffectRef: ExactRef<"effect">;
}>;

type M2ModelNetworkAuthorityPreparedRecoveryResultV1 = Readonly<{
  schemaVersion: 1;
  kind: "bound_known_not_dispatched";
  attemptRef: ExactRef<"attempt">;
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
  authorityBindingDigest: `sha256:${string}`;
  sandboxLeaseRef: ExactRef<"sandbox-lease">;
  policyReceiptRef: ExactRef<"policy-receipt">;
  originalPreparedEffectRef: ExactRef<"effect">;
  currentEffectRef: ExactRef<"effect">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  dispatchFingerprint: `sha256:${string}`;
  receiptDigest: `sha256:${string}`;
  storeRevision: number;
}>;

type M2ModelNetworkAuthorityCompletionInputV1 = Readonly<{
  schemaVersion: 1;
  currentAttempt: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    state: "dispatched" | "unknown" | "cancelled";
  }>;
  authorityBindingRef: ExactRef<"model-network-authority-binding">;
  authorityBindingDigest: `sha256:${string}`;
  originalPreparedEffectRef: ExactRef<"effect">;
  currentEffectRef: ExactRef<"effect">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  dispatchFingerprint: `sha256:${string}`;
  idempotencyKey: string;
}>;

type M2ModelNetworkAuthorityCompletionResultV1 =
  | Readonly<{
      schemaVersion: 1;
      kind: "settled";
      outcome: "succeeded" | "failed";
      currentEffectRef: ExactRef<"effect">;
      effectReceiptRef: ExactRef<"effect-receipt">;
      storeRevision: number;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "reconciliation_required";
      currentEffectRef: ExactRef<"effect">;
      storeRevision: number;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "error";
      reasonCode: "LIFECYCLE_RELATION_INVALID" | "LIFECYCLE_OUTCOME_UNKNOWN";
    }>;
```

prepared recovery root恰`schemaVersion,currentAttempt,authorityBindingRef,originalPreparedEffectRef,currentEffectRef`五键，success恰十三键；completion root恰九键，`settled/reconciliation_required/error` output分别恰`6/4/3`键。两条路径都先以stable ref调用§6.1 `inspectBinding`取得stored digest/original lineage，再验证输入original/current Effect关系；Host row只按stable binding ref定位并逐字比stored digest。current Effect ref只进入Effect owner use case与Host live-check，不参与row lookup。全部拒绝extra/symbol/accessor/inherited/Proxy，`storeRevision`必须为safe positive integer。

`currentAttempt`四键、`target`两键、`request`九键、`dispatch`两键均为closed plain own-data object；029先用CTR-092 Operation算法证明current pair，再canonicalize network target并验证request facts间的accepted resolution/credential/route/body关系，`dispatchFingerprint`使用后续`markDispatched`与Host execute的同一Model-owned值，最后才调用Port。caller、factory caller与provider adapter均不能提交或覆盖这个input。Port result closed union恰为：

```ts
type M2ModelNetworkAuthorityPreparationResultV1 =
  | Readonly<{
      schemaVersion: 1;
      kind: "authorized";
      sandboxLeaseRef: ExactRef<"sandbox-lease">;
      policyReceiptRef: ExactRef<"policy-receipt">;
      authorityBindingRef: ExactRef<"model-network-authority-binding">;
      authorityBindingDigest: `sha256:${string}`;
      originalPreparedEffectRef: ExactRef<"effect">;
      currentEffectRef: ExactRef<"effect">;
      dispatchFenceRef: ExactRef<"dispatch-fence">;
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "deny";
      reasonCode: "HARD_DENY_MATCHED" | "POLICY_RULE_DENY" | "POLICY_DEFAULT_DENY" | "POLICY_APPROVAL_DISABLED";
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "ask";
      reasonCode: "POLICY_RULE_ASK";
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "unavailable";
      reasonCode: "POLICY_RECEIPT_UNAVAILABLE" | "SANDBOX_UNAVAILABLE" | "EFFECT_UNAVAILABLE" | "FENCE_UNAVAILABLE" | "HOST_CAPABILITY_MISSING";
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "error";
      reasonCode: "AUTHORITY_INPUT_INVALID" | "AUTHORITY_RELATION_INVALID" | "AUTHORITY_OUTCOME_UNKNOWN";
      targetFingerprint: `sha256:${string}`;
      authorityDigest: `sha256:${string}`;
    }>;
```

所有variant拒绝extra/symbol/accessor/inherited/Proxy；`authorized`恰为十一键，其他variant恰为五键。`authorityBindingRef`由Model identity factory唯一派生：`id="m2authority."+HEX(SHA256(UTF8("prologue-m2-model-authority-binding-ref-v1\0") || FRAME(dispatch.idempotencyKey)))`、revision=`1`；caller/provider不能提交。01-026把binding ref、original prepared Effect ref、Fence/fingerprint及Sandbox/Policy refs提交Host durable bound。Effect authorize与begin-dispatch只接受owner返回的successor exact ref；authorized result同时返回stable binding ref/digest、original prepared ref与begin-dispatch owner返回的current dispatching ref，不能用revision arithmetic重建。Model-visible `authorityDigest` authorized preimage固定为`[1,"authorized",currentAttempt,targetFingerprint,request,dispatch,authorityBindingRef,authorityBindingDigest,originalPreparedEffectRef,currentEffectRef,sandboxLeaseRef,policyReceiptRef,dispatchFenceRef]`；其他variant不变。任一binding/current lineage drift=`AUTHORITY_RELATION_INVALID`。

`complete`永远用`authorityBindingRef`定位Host row并比对stored `authorityBindingDigest`；`originalPreparedEffectRef/currentEffectRef`只进入Effect owner inspect/transition。producer要求两ref同id、original revision=`1`，并以owner lineage inspector证明current ref/state/session/operation/inputHash及state-specific Policy/Fence/terminal refs；Host不得用stored Effect ref冒充该证明。citation preimage加入stable binding ref/digest，并使用owner-confirmed dispatching Effect citation ref，保持response-loss/restart byte-identical。

normal dispatched/unknown分支中，known inspection调用accepted settle，unknown调用require-reconciliation，later-known调用reconcile-settle；每个owner mutation返回的successor exact ref立即成为下一次`currentEffectRef`，source local context只传递owner返回值，不持久化第二pointer。restart由lineage inspector从Effect owner row取得current exact ref。prepared-bound cancelled分支依据该owner-confirmed state：prepared terminal cancel；authorized用owner返回ref resume begin-dispatch再settle；dispatching直接settle；terminal只same citation replay。Host row中的original ref只做immutable relation，不作current ref。其余cleanup/terminal前置不变。

Effect current exact ref由accepted Effect owner的同一row投影，不由Host dispatch row或revision arithmetic猜测。foreign predecessor `WO-ITEM-10-011`唯一生产窄只读`EffectCurrentLineagePortV1`：factory `createEffectCurrentLineagePortV1({store,runtimeOwner})`归ITEM-10 application owner，method set恰为`inspectCurrent`；method input恰`{schemaVersion:1,originalPreparedEffectRef}`，success恰`{schemaVersion:1,originalPreparedEffectRef,currentEffectRef,state,sessionRef,operationRef,inputHash,policyReceiptRef?,fenceRef?,terminalReceiptRef?,storeRevision}`。只有该owner实现可在内部按original id读取accepted Effect row/codec并复用owner decoder；要求original revision=`1`、loaded id相同、owner/envelope/record/current ref逐字一致，并按accepted `prepared|awaiting-approval|authorized|dispatching|succeeded|failed|reconciliation-required|denied|cancelled` presence规则closed投影。它不调用list/latest、不能按revision加一、不写Effect、不创建第二row/codec/state machine；missing/invalid沿用owner `EFFECT_NOT_FOUND|EFFECT_INVALID`，029在Model边界唯一映射`AUTHORITY_RELATION_INVALID`。01-026只调用该accepted factory并捕获Port，不import Effect codec/decoder、不直读Atomic Store row。因此这是Effect owner use case，不是composition或Host自证。

`createM2AcceptedModelRuntimeBindingV1` 只接 exact `{schemaVersion,runtimeIdentity,verifiedHostIdentity,modelNetworkHost,authorityPreparation,effectLineage}`。它只做可实现的局部工作：closed decode/copy两个identity，一次捕获Host Port `prepare/execute/inspect/cancel`、authority Port `prepare/inspectBinding/recoverPrepared/complete`与Effect lineage Port `inspectCurrent`的own-data methods + original receiver，以后不重读raw object。模块私有`unique symbol` brand、active `WeakSet`与payload `WeakMap`共同构造opaque `M2AcceptedModelRuntimeBindingV1`；对外对象只有enumerable `schemaVersion:1`，raw identity/Port不作为可复制或可替换字段暴露。`createM2ModelCallSourceV1`只接受active WeakSet member并从WeakMap取得captured payload；spread、structured clone、plain copy、type cast、Proxy或跨module伪造不是WeakSet member，稳定`MODEL_INPUT_INVALID`且Model/Host/authority call=0。post-factory替换raw Port/method/identity不会影响captured payload。本factory不宣称验证`VerifiedHostIdentity`与任一Port来自同一handshake；该关系只由01-026 trusted construction root by construction保证。

01-026的trusted construction root不接public caller的Port、identity或binding；它在一个validated ready Host attachment的同一个同步构造scope内，从局部变量把`RuntimeIdentity + VerifiedHostIdentity + accepted feature Ports`一次交给binding factory，不序列化、缓存或从caller重建这些raw inputs。`effectLineage`必须来自accepted `createEffectCurrentLineagePortV1`，不得由01 callback/Mock/raw Store替代。binding在attachment失败、Host quarantine、Runtime stopping开始或detach时先由`invalidateM2AcceptedModelRuntimeBindingV1`从active WeakSet失效；失效不可逆。01-026 Runtime gate已关闭的new public call在进入Model前返`RUNTIME_NOT_READY`；如果调用与关gate竞态并已进入03，source creation/new start/in-flight下一authority/Host边界统一`RECONCILIATION_REQUIRED`。restart/re-handshake必须创建新Runtime instance与新binding，旧binding不能恢复、序列化或再次激活。029负责以上局部验收与每次start live check；production construction/path/lifecycle由01-026唯一装配。

citation算法exact为`sha256(UTF8("prologue-m2-model-network-effect-receipt-v1\0") || FRAME(encodeCanonicalJsonValueV1(preimage).bytes))`，FRAME为4-byte unsigned big-endian length，encoder limits exact=`{maxDepth:6,maxNodes:128,maxObjectProperties:16,maxArrayItems:16,maxStringUtf8Bytes:4096,maxCanonicalBytes:32768}`；id去`sha256:`前缀后拼`m2effectreceipt.`，revision固定1。

### 6.1 production durable dispatch inspection owner

唯一production四态与prepared-authority binding owner固定为`crates/prologue-storage/src/model_network_dispatch.rs`的`model_network_dispatch_claims` row；`crates/prologue-host-tauri/src/model_network.rs`只在既有`model_network_inspect_v1`增加三个closed operation分支，在既有`model_network_prepare_v1`增加M2 bound assertion。旧prepare七键与inspect `{schemaVersion,ref:model-network-preparation}`分支逐字不变。不得新增第五个Model command、capability、ACL或bridge method；composition callback、citation、dispatch ref、consumer、fixture和Memory/Mock都不能生产四态或digest。`packages/sdk/src/model/adapters/tauri-model-network.ts#createTauriModelNetworkDurableDispatchAuthorityPortV1`只固定调用同一bridge的`modelNetworkInspect`，closed decode以下三种request/response，不接受native/callback/status producer注入。

existing inspect command的M2 request union exact为：bind=`{schemaVersion:1,operation:"bind_prepared_authority",authorityBindingRef,attemptRef,sandboxLeaseRef,policyReceiptRef,originalPreparedEffectRef,dispatchFenceRef,dispatchFingerprint}`；binding bootstrap=`{schemaVersion:1,operation:"inspect_authority_binding",authorityBindingRef}`；dispatch inspect=`{schemaVersion:1,operation:"inspect_dispatch",authorityBindingRef,authorityBindingDigest}`。adapter Port exact methods为`bindPrepared,inspectBinding,inspect`；original Runtime的authority `prepare`可调用三者，prepared/active/terminal/unknown的normal与restart recovery都必须先调用`inspectBinding`，再用其stored digest调用`inspect`或`complete`。new Runtime只可调用`inspectBinding|inspect`，Model caller无bind/dispatch/settle/execute mutation method。Tauri handler始终先验证current transport的attested `ownerDigest`与Host epoch；current Runtime只用于original mutation authorization，不能进入stable lookup identity。`originalPreparedEffectRef`只在bind时成为immutable lineage fact；authorized/dispatching/terminal successor ref不写row、不产生第二key/digest，但current exact successor `effectRef`仍进入execute request供Fence/Effect live-check。

`authorityBindingRef` closed grammar固定为`{kind:"model-network-authority-binding",id:"m2authority."+64 lowercase hex,revision:1}`；Host lookup key恰为attested `ownerDigest + authorityBindingRef.id + authorityBindingRef.revision`，不存在第二row/key、attempt latest/list或digest预知入口。`inspectBinding`不要求caller提供digest、Attempt、Effect、status、reason或revision；它只以exact stable ref读取唯一row，返回exact十三键`{schemaVersion:1,kind:"binding",authorityBindingRef,authorityBindingDigest,attemptRef,sandboxLeaseRef,policyReceiptRef,originalPreparedEffectRef,dispatchFenceRef,dispatchFingerprint,phase,receiptDigest,storeRevision}`。`phase`闭集恰为`bound|claimed|dispatching_ambiguous|known_not_dispatched|active|terminal|unknown`；safe snapshot按同一row revision原子读取，不能由caller字段拼装。malformed ref/request=`MODEL_INPUT_INVALID`；attested owner下missing或foreign owner一律`MODEL_NETWORK_NOT_FOUND`且不泄露另一owner存在性；duplicate/half-row/corrupt=`MODEL_NETWORK_UNAVAILABLE`；stored immutable relation或digest畸形=`MODEL_NETWORK_MISMATCH`；malformed response=`HOST_RESPONSE_INVALID`；transport/response loss=`HOST_TRANSPORT_UNAVAILABLE`，不得降格为missing或合成phase/digest。

```text
authorityBindingDigest = SHA256(
  UTF8("prologue-model-network-authority-binding-v1\0")
  || FRAME(ownerDigest)
  || FRAME("authority-binding") || FRAME(authorityBindingRef.id) || FRAME(decimal(authorityBindingRef.revision))
  || FRAME("original-effect") || FRAME(originalPreparedEffectRef.id) || FRAME(decimal(originalPreparedEffectRef.revision))
  || FRAME("sandbox-lease") || FRAME(sandboxLeaseRef.id) || FRAME(decimal(sandboxLeaseRef.revision))
  || FRAME("policy-receipt") || FRAME(policyReceiptRef.id) || FRAME(decimal(policyReceiptRef.revision))
  || FRAME("dispatch-fence") || FRAME(dispatchFenceRef.id) || FRAME(decimal(dispatchFenceRef.revision))
  || FRAME(dispatchFingerprint)
)
```

所有`FRAME(x)=u32be(UTF8(x).byteLength)||UTF8(x)`；decimal是无前导零positive safe integer。`authorityBindingRef`按§6的Model identity factory公式由same caller idempotency key稳定派生，revision恒`1`；`bindPrepared`只允许current original Runtime创建或same-input replay，在单个`BEGIN IMMEDIATE`内写immutable `bound@1`并返回stored ref/digest，且token consume/DNS/socket/write=`0`。row exact二十四列为`owner_digest,runtime_instance,attempt_id,attempt_revision,dispatch_fingerprint,effect_id,effect_revision,dispatch_fence_id,dispatch_fence_revision,authority_binding_id,authority_binding_revision,authority_binding_digest,status,state_revision,terminal,reason_code,receipt_digest,host_instance_epoch,created_at_ms,updated_at_ms,sandbox_lease_id,sandbox_lease_revision,policy_receipt_id,policy_receipt_revision`；`effect_id/effect_revision`永远表示original prepared Effect revision 1。PK仍为`(owner_digest,runtime_instance,attempt_id,attempt_revision)`；唯一新增partial unique index恰为`UNIQUE(owner_digest,authority_binding_id,authority_binding_revision) WHERE authority_binding_id IS NOT NULL AND authority_binding_revision IS NOT NULL`。same row全部immutable fields相同才replay，任一漂移=`IdempotencyConflict`；不得为current Effect另建row、alias或index。

`inspectBinding`只按`owner_digest+authorityBindingRef`精确读唯一original row并返回上述stored safe snapshot；它对所有七个row phase都合法，纯读且不执行`active→unknown`。若phase为`bound|claimed|known_not_dispatched`，后续带stored digest的`inspect`才投影outward `known_not_dispatched`；若为`dispatching_ambiguous|active|terminal|unknown`，同样由后续`inspect`投影四态，不能由bootstrap response自行冒充最终dispatch observation。missing row=`MODEL_NETWORK_NOT_FOUND`；这只证明binding transaction未commit。因为Effect authorize严格晚于confirmed bound，missing时Effect不能是authorized/dispatching；同一idempotency keys可重放尚未提交的Policy/Sandbox/Fence/prepared Effect步骤后重新尝试bind，不能重做已commit binding。inspection response-loss不能当missing。same ref retry幂等；并发mutation可使下一次snapshot单调前进，但每个response都必须是单row/revision自洽快照，禁止caller按旧新字段拼接。normal dispatched、active/terminal/unknown restart与prepared-cancelled recovery都先用同一个stable ref命中同一row，再以stored digest进入dispatch inspection/complete。

M2 network prepare不再创建row；它在process-private preparation验证后，要求same original Runtime、Attempt与`authorityBindingRef/authorityBindingDigest`已存在且immutable facts逐字相同，再返回preparation snapshot。随后的execute DTO exact own-data key order升级为二十一键：`schemaVersion,attemptRef,ref,networkRequestDigest,guardDigest,receiptDigest,dispatchFingerprint,authorityBindingRef,authorityBindingDigest,useTokenRef,credentialRef,sandboxLeaseRef,policyReceiptRef,effectRef,dispatchFenceRef,targetFingerprint,connectTimeoutMs,idleTimeoutMs,totalTimeoutMs,requestBodyDigest,body`。JS `EXECUTE_KEYS`、Rust `decode_execute`/`ExecuteRequest`与fixture逐字一致；missing/extra/old 19-key、symbol/accessor/inherited/Proxy或malformed binding/digest均在token/DNS/socket/write前`MODEL_INPUT_INVALID`。这是internal JS→existing Host command的lockstep breaking wire revision，不改变schemaVersion、`model_network_execute_v1` command、capability、ACL、bridge method、public API或API Report。

二十一键中的existing current exact `effectRef`保留且只供accepted Fence/Effect live-check；新增`authorityBindingRef+authorityBindingDigest`只供durable dispatch row lookup/CAS。Host closed validation顺序固定：先以attested owner + stable ref唯一取row并逐字比stored digest；再验证request Attempt、Sandbox、Policy、Fence、dispatchFingerprint等immutable facts等于row；再要求`effectRef.id===originalPreparedEffectRef.id`；最后由`crates/prologue-host-tauri/src/lib.rs`现有touch owner对current exact Effect revision执行Fence/Effect active assertion。successor revision可由accepted Effect/Fence owner认可，Host不得要求它等于original revision 1；id不一致、row relation drift或live-check失败均在外网写前fail closed。`effectRef`不参与row key、binding digest或row rewrite，不能从Session current projection、receipt ref或revision arithmetic恢复。row内original `runtime_instance+Attempt ref`只约束prepare/execute/settle mutation；restart/new Runtime只能以stable binding发inspection，不能获得原mutation authority。

`sqlite.rs`只负责fresh DDL与open-time upgrade：在既有`SQLITE_OPEN_DDL_OWNER`和单个`BEGIN IMMEDIATE`内，先closed核对legacy exact六列/PK或revision-14 exact二十四列/PK/one index；legacy table只以`ALTER TABLE ADD COLUMN`追加十八个nullable M2列，再创建上述唯一partial index并commit。旧`claimed|dispatching_ambiguous` row保留为全部M2列NULL的legacy row，不能成为binding/四态证据；未知列/PK/index、half-upgrade或DDL failure整事务rollback并closed为`STORAGE_CORRUPT|STORAGE_UNAVAILABLE`，command handler不得机会式迁移。

`model_network_dispatch.rs`是唯一row read/mutation owner。crate-private surface固定为`bind_prepared_authority`、`inspect_authority_binding`、既有`claim_dispatch`、既有`promote_dispatch_ambiguous`、`mark_dispatch_known_not_dispatched`、`mark_dispatch_active`、`settle_dispatch_terminal`、`mark_dispatch_unknown`与`inspect_dispatch`；Host handler不得直接SQL。mutation接`owner_digest,original_runtime_instance,authority_binding_id,authority_binding_revision,authority_binding_digest,expected_state_revision`和该transition唯一新增fact；`inspect_authority_binding`只接owner + stable binding ref，`inspect_dispatch`只接owner、stable binding ref/digest与current attested Host epoch。binding与receipt digest只能由此owner在transaction内计算/存储，Host handler与JS不得复算或覆盖。

internal durable transition只允许`bound@1 → claimed@2 → dispatching_ambiguous@3 → known_not_dispatched@4 | active@4 → terminal@5 | unknown@5`；每步用`WHERE owner_digest=? AND authority_binding_id=? AND authority_binding_revision=? AND authority_binding_digest=? AND status=? AND state_revision=?` CAS，winner恰一，same target replay返回stored row，different target/terminal conflict fail closed。`bound|claimed|known_not_dispatched` outward=`known_not_dispatched`；`dispatching_ambiguous` outward=`unknown/DISPATCH_STATE_AMBIGUOUS`；`terminal` outward=`dispatched_terminal`且terminal闭集`ended|failed|cancelled`。

`inspect_dispatch`是唯一允许new Runtime触发的owner-internal mutation：若loaded row=`active@4`且stored `host_instance_epoch != current attested host_instance_epoch`，owner在同一transaction执行exact CAS `WHERE owner_digest=? AND authority_binding_id=? AND authority_binding_revision=? AND authority_binding_digest=? AND status='active' AND state_revision=4 AND host_instance_epoch=?`，写`unknown/HOST_RESTARTED@5`并同时写revision-14 receipt digest。caller不能提交expected revision、old/new epoch、status、reason或terminal。并发winner恰一；loser reload后返回同一个stored unknown，或在terminal CAS先胜时返回terminal。CAS commit response-loss时retry同一inspection只读stored `unknown@5`及同一digest；Host再次restart仍返回same row，不重复递增。same epoch active只读返回active。这个transition是durable Host dispatch owner依据attested epoch的reconciliation，不是new Runtime/Model caller写权；new Runtime仍只有inspection request，无execute/settle authority。

Host在可能写request byte前先durable active，在明确zero-byte退出时写known-not-dispatched，在明确stream/end/failure/cancel winner后写terminal；任何commit response-loss、malformed/legacy half-row或不能证明winner只给unknown或closed error。`dispatchReceiptRef`只能由Host row投影为`{kind:"model-network-dispatch",id:"mndisp:"+attempt_id,revision:attempt_revision}`；它不是authority，不能单独定位或证明state。每个transition在同一transaction计算并存储Host-owned digest：

```text
receiptDigest = SHA256(
  UTF8("prologue-model-network-dispatch-receipt-v1\0")
  || FRAME(ownerDigest) || FRAME(runtimeInstanceId)
  || FRAME("attempt") || FRAME(attempt_id) || FRAME(decimal(attempt_revision))
  || FRAME("authority-binding") || FRAME(authority_binding_id) || FRAME(decimal(authority_binding_revision))
  || FRAME(authorityBindingDigest)
  || FRAME("original-effect") || FRAME(effect_id) || FRAME(decimal(effect_revision))
  || FRAME("dispatch-fence") || FRAME(dispatch_fence_id) || FRAME(decimal(dispatch_fence_revision))
  || FRAME(dispatchFingerprint)
  || FRAME(outwardStatus) || FRAME(terminal-or-"none")
  || FRAME(reasonCode-or-"none") || FRAME(decimal(state_revision))
)
```

inspection output仍为exact closed union：`known_not_dispatched{schemaVersion,status,receiptDigest,storeRevision}`、`active{schemaVersion,status,dispatchReceiptRef,receiptDigest,storeRevision}`、`dispatched_terminal{schemaVersion,status,dispatchReceiptRef,terminal,receiptDigest,storeRevision}`、`unknown{schemaVersion,status,reasonCode,receiptDigest,storeRevision}`；key数`4/5/6/6`，`storeRevision===state_revision`。reason闭集`HOST_RESTARTED|DISPATCH_STATE_AMBIGUOUS|STREAM_STATE_LOST|HOST_CONTRACT_VIOLATION`。invalid input=`MODEL_INPUT_INVALID`，missing=`MODEL_NETWORK_NOT_FOUND`，immutable mismatch=`MODEL_NETWORK_MISMATCH`，foreign transport authority=`MODEL_NETWORK_AUTHORITY_INVALID`，SQLite unavailable/corrupt/legacy half-row=`MODEL_NETWORK_UNAVAILABLE`，wire malformed=`HOST_RESPONSE_INVALID`，transport loss=`HOST_TRANSPORT_UNAVAILABLE`。

prepared-bound restart恢复顺序唯一：Session replay/no-change投影current prepared Attempt后，source以same caller idempotency key只重建`authorityBindingRef`，先调用captured `authority.inspectBinding({schemaVersion:1,authorityBindingRef})`取得stored `authorityBindingDigest+originalPreparedEffectRef`及immutable refs，再以stored original ref调用`effectLineage.inspectCurrent`取得owner-confirmed current exact ref，最后把stable binding + stored original/current Effect refs交`authority.recoverPrepared`。legacy Host preparation inspect不能出现在该链。若它返回bound，source不得再authority prepare、network prepare、markDispatched或execute。Model按terminal preimage `[1,"cancelled",operationRef,attemptRef,"MODEL_CANCELLED",[],[]]`计算accepted cancel terminal fingerprint，并调用Session owner `cancel({operationRef,attemptRef,terminalFingerprint,reasonCode:"model-authority-bound-not-dispatched",idempotencyKey})`；key固定为`"m2.bound-cancel."+HEX(SHA256(UTF8("prologue-m2-model-bound-cancel-v1\0") || FRAME(authorityBindingDigest) || FRAME(operationRef.id) || FRAME(attemptRef.id)))`。只有owner receipt按§7证明current cancelled pair后，才用同一stable binding及lineage inspector refreshed current ref调用`authority.complete`清理Effect/Fence/Sandbox/Policy并返回cancelled terminal。cancel或complete response-loss均用same key/exact refs重试。

crash window matrix固定：bind commit前crash→`inspectBinding` missing，已commit authority不存在，same-key resume未提交步骤；bind commit后但return前、return后但markDispatched前→`inspectBinding`取得同一row stored digest/original ref，Effect owner inspector返回prepared exact ref，Session cancel→authority complete，network execute=`0`；markDispatched response loss且commit未发生→Session仍prepared，走同一cancel路径；commit已发生→Session owner返回current dispatched，先bootstrap stored binding、再由Effect owner inspector返回authorized/dispatching exact ref，禁止cancel，走同一binding的dispatch inspect/complete，仍不得因恢复自动execute；markDispatched applied后、execute前crash→row仍bound/known-not-dispatched，normal complete后Session settle terminal，execute=`0`。authorize/begin-dispatch的successor exact ref在无crash时只由owner result沿local context传递；有crash时只由Effect row inspector恢复。prepared cancel和normal dispatch永远命中同一Host row；任何分支都不latest lookup、不猜revision、不把new Runtime变成original mutation owner。

inspection transport loss不能由01或Model合成四态/digest/citation；authority complete先保持Effect reconciliation-required并返回reconciliation，retry仍用same exact binding。row不提供list/latest/scan-by-attempt-id API；schema-1 retention无delete/purge、跨restart永久保留，未来GC必须另立Contract。

## 7. 七个 Model-owned role、Operation anti-corruption 与控制顺序

| `ModelCallDependenciesV1` role | 029 production mapping | exact owner rule |
|---|---|---|
| `operations` / `ModelCallOperationPort` | `operations` foreign anti-corruption adapter | closed decode `applied/replayed/no_change`；只传播 owner-confirmed refs；不查 latest/repository |
| `networkAuthority` / `M2ModelNetworkAuthorityPreparationPortV1` | opaque binding captured authority Port | exact methods=`prepare,inspectBinding,recoverPrepared,complete`；inspectBinding只接stable ref并返回stored digest/original facts，recoverPrepared接stable binding + original/current Effect lineage；complete不接observation，Host只按stable binding取四态、Effect只消费owner-confirmed current ref；Model不mint |
| `modelNetwork` / `ModelCallNetworkPort` | 034 accepted network-preparation factories + opaque binding captured Host Port | source构造Host 21键execute input；current exact `effectRef`供live-check，stable binding二键供row定位；caller永不提供；only `markDispatched(applied)`后execute；不注入第二authority/preparation source |
| `resources` / `ModelCallResultResourcePort` | 030 canonical artifact writer → `resultResources.create` | 只接 validated finished artifact；返回 published exact ref；不持有 Resource Store |
| `adapter` / `ModelCallProviderTransitionPort` | `resolution.prepareUse`返回的validated provider lease adapter | closed捕获`prepare/consume/cancel/finalize/classify`与原receiver；consume/finalize后必须经030 validator；不持久化raw frame |
| `usage` / `ModelCallUsageCommitPort` | 031 terminal source → `usage.commit` | 只在 finished artifact + current refs 后一次 commit；返回 exact ref/digest |
| `structuredOutput` / `ModelCallStructuredOutputPort` | `structuredOutput.finalize` | `none` 只验证 pass-through；其余模式只消费 published Resource ref；invalid 无 typed success |

控制顺序固定：closed start decode → Operation prepare → prepareAttempt → 对replayed/no-change先按stable ref调用captured `authority.inspectBinding`，再按stored original Effect ref调用owner `inspectCurrent`，prepared再`authority.recoverPrepared` → 无bound才resolution/input/tools/provider/credential → `authority.prepare`（prepared Effect→Policy allow→Sandbox/Fence→durable bound→Effect authorize/begin-dispatch→network preparation）→ markDispatched → Host 21-key execute → provider consume/finalize/validate → `authority.complete`前先再次`authority.inspectBinding`取stored digest、再stable Host inspect + current Effect settle/reconciliation → Resource → structured output → Usage → Operation terminal。recoverPrepared命中bound时则Session cancel→authority complete→cancelled terminal，后续prepare/mark/execute=`0`。legacy ModelNetwork preparation inspect不得替代任一authority inspection。只有`markDispatched(applied)`可execute；Effect lifecycle未durable闭合时不得返回Model terminal。

owner `OperationMutationReceipt`进入Model边界时必须closed decode exact owner字段`disposition,commandKind,commandFingerprint,committedOperationRef,changedAttemptRef?,operation`，再投影为以下Model exact union；Model不向foreign owner新增字段：

```ts
type M2OperationCommandKindV1 =
  | "prepare-operation"
  | "prepare-attempt"
  | "mark-dispatched"
  | "settle-attempt"
  | "mark-unknown"
  | "cancel-operation";

type M2OperationMutationFactV1 =
  | Readonly<{
      schemaVersion: 1;
      disposition: "applied";
      commandKind: M2OperationCommandKindV1;
      commandFingerprint: `sha256:${string}`;
      currentOperationRef: ExactRef<"operation">;
      currentAttemptRef?: ExactRef<"attempt">;
    }>
  | Readonly<{
      schemaVersion: 1;
      disposition: "replayed";
      commandKind: M2OperationCommandKindV1;
      commandFingerprint: `sha256:${string}`;
      historicalOperationRef: ExactRef<"operation">;
      historicalAttemptRef?: ExactRef<"attempt">;
      currentOperationRef: ExactRef<"operation">;
      verifiedAttemptRef?: ExactRef<"attempt">;
    }>
  | Readonly<{
      schemaVersion: 1;
      disposition: "no_change";
      commandKind: M2OperationCommandKindV1;
      commandFingerprint: `sha256:${string}`;
      currentOperationRef: ExactRef<"operation">;
      verifiedAttemptRef?: ExactRef<"attempt">;
    }>;
```

`prepare`三个Attempt字段一律absent；`prepareAttempt|markDispatched|settleAttempt|markAttemptUnknown|cancel`则`applied.currentAttemptRef`、`replayed.historicalAttemptRef+verifiedAttemptRef`、`no_change.verifiedAttemptRef`分别required，其他Attempt字段exact absent。method→owner kind固定为`prepare→prepare-operation`、`prepareAttempt→prepare-attempt`、`markDispatched→mark-dispatched`、`settleAttempt→settle-attempt`、`markAttemptUnknown→mark-unknown`、`cancel→cancel-operation`。cancel input恰为accepted `{operationRef,attemptRef,terminalFingerprint,reasonCode,idempotencyKey}`，`attemptRef`在本恢复路径required且必须是recoverPrepared输入的current prepared ref；owner projection必须证明current Operation/Attempt均cancelled。其余算法固定：先要求owner `commandKind`等于当前method且`commandFingerprint`为canonical sha256；该fingerprint由ITEM-04 owner计算并原样保留，Model不重算foreign private preimage。随后要求`operation.kind="model_call"`、session/operation id与调用链一致，`operation.attemptRefs`为dense、unique exact refs。`applied`要求`committedOperationRef===operation.ref`，Attempt命令还要求`changedAttemptRef`存在且逐字出现在该current projection；`replayed`把`committedOperationRef/changedAttemptRef`仅投影为historical，再从同一owner `operation.ref/attemptRefs`按本命令的`attemptId`或input Attempt id恰好匹配一次得到current/verified pair；`no_change`要求`committedOperationRef===operation.ref`且`changedAttemptRef`absent，再以同算法验证Attempt。任何missing/extra、ref relation、owner kind/digest grammar drift或零/多匹配都进入reconciliation。该算法不调用`get/list/latest/repository`，不按最大revision选latest。新different command只消费`currentOperationRef + currentAttemptRef|verifiedAttemptRef`；historical refs永不用于authority、dispatch、execute或settle。`markDispatched`为`replayed/no_change`时external execute恒为0并转inspect/reconcile。

terminal `receiptDigest`由Model source唯一拥有，不从Operation、Provider、Host、authority或caller接收。算法固定为`sha256(TAG || FRAME(encodeCanonicalJsonValueV1(preimage).bytes))`，`TAG=UTF8("prologue-m2-model-call-terminal-v1\0")`，FRAME是4-byte unsigned big-endian byte length；encoder limits exact为`{maxDepth:6,maxNodes:4096,maxObjectProperties:8,maxArrayItems:1024,maxStringUtf8Bytes:512,maxCanonicalBytes:262144}`。preimage是dense tuple，字段位置固定：completed=`[1,"completed",operationRef,attemptRef,resultResourceRef,usageReceiptRef]`；failed/cancelled=`[1,kind,operationRef,attemptRef,code,resultResourceRefs,usageReceiptRefs]`；reconciliation=`[1,"reconciliation_required",operationRef,attemptRef,stage,[networkPreparationRef|null,dispatchReceiptRef|null,resultResourceRefs,usageReceiptRefs]]`，absent optional必须编码为`null`。exact-ref arrays逐字使用owner-verified frozen order且禁止duplicate。digest只在所有必需owner结果确定并完成最终terminal投影后、return前计算一次；response loss/restart从同一durable owner facts重建相同preimage，因此same terminal replay必须byte-identical。它只是Model terminal内容完整性/幂等digest，不是Host、Policy、Sandbox、Effect、Fence或network dispatch authority，也不能用于授权execute。

restart recovery只有两条，但共同前缀唯一：source只重建stable `authorityBindingRef`，先调captured `authority.inspectBinding`取得stored digest/original facts，再以stored original ref调10-011 `inspectCurrent`取得current exact Effect；legacy Host preparation inspect不得代替。current Attempt=`unknown|dispatched`时把两组事实交captured authority `complete`，不得再prepare/execute；current Attempt=`prepared`时交`recoverPrepared`。若stable lookup命中bound，严格执行Session cancel→authority complete，且prepare/network/mark/execute=`0`；若owner-confirmed missing，才可用same keys恢复尚未commit的authority preparation。new Runtime在Host durable owner边界始终只发inspection；Host内部active→unknown CAS不把dispatch/settle authority授予caller。任何identity/digest drift或inspection uncertainty进入reconciliation，绝不latest lookup。

## 8. foreign code → M2 stable code exact mapping

| owner code | M2 code / terminal |
|---|---|
| factory raw dependency、non-member/plain-copy binding | `MODEL_INPUT_INVALID`；Model/Host call=0 |
| invalidated binding被source creation/new start/in-flight边界观察到 | `RECONCILIATION_REQUIRED`；不透传`RUNTIME_NOT_READY`；后续authority/Host call=0 |
| start decode、timeouts、`MODEL_INPUT_INVALID`、`CREDENTIAL_INVALID`、`OPERATION_INVALID`、`PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`、`PROVIDER_CAPABILITY_INVALID` | `MODEL_INPUT_INVALID` |
| `MODEL_INPUT_RESOURCE_STALE/UNSUPPORTED/UNAVAILABLE` | 同码 |
| `MODEL_OPTION_UNSUPPORTED`、`MODEL_TOOL_DEFINITION_STALE`、`MODEL_TOOL_CHOICE_UNAVAILABLE` | 同码 |
| `MODEL_RESOLUTION_DENIED/AMBIGUOUS`、`MODEL_REF_STALE`、`MODEL_CAPABILITY_MISMATCH` | 同码 |
| 任一 owner `IDEMPOTENCY_CONFLICT`、`MODEL_NETWORK_IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` |
| `CREDENTIAL_NOT_FOUND`、`REAUTH_REQUIRED`、`CREDENTIAL_UNAVAILABLE` | 同码 |
| `ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH` | 同码 |
| authority `deny|ask` | `NETWORK_DENIED`；known-not-dispatched，network prepare/mark/execute=0 |
| authority `unavailable` | `NETWORK_ENFORCEMENT_UNAVAILABLE`；network prepare/mark/execute=0 |
| authority `error`、authority digest/ref/relation malformed | pair前safe error；pair后`reconciliation_required/network_prepare`；network prepare/mark/execute=0 |
| authority `complete.error`、Effect lifecycle/citation/Host-inspect relation malformed | `reconciliation_required/network_execute`；保留Effect/Fence/Sandbox/Policy refs，Resource/Usage/Operation terminal write=0 |
| `MODEL_NETWORK_REVOKED` | `NETWORK_DENIED`；known-not-dispatched failed terminal，execute 不重放 |
| `MODEL_NETWORK_AUTHORITY_INVALID`、`MODEL_NETWORK_UNAVAILABLE`、`MODEL_NETWORK_SEND_CLOSED` | `NETWORK_ENFORCEMENT_UNAVAILABLE`；未证明 not-dispatched 则改为 reconciliation terminal |
| `MODEL_NETWORK_TIMEOUT` | cancelled terminal `MODEL_TIMEOUT`；dispatch fact 不确定时 reconciliation |
| `MODEL_NETWORK_CANCELLED`、`RESOURCE_CANCELLED` | cancelled terminal `MODEL_CANCELLED`；dispatch fact 不确定时 reconciliation |
| Provider failed terminal、`PROVIDER_ARTIFACT_INVALID/TOO_LARGE` | `PROVIDER_ERROR`；malformed relation/digest 则 reconciliation |
| structured-output invalid、`RESOURCE_INVALID/TOO_LARGE/INTEGRITY_FAILED` | `OUTPUT_VALIDATION_FAILED` |
| `USAGE_UNAVAILABLE` | `USAGE_UNAVAILABLE`；已发网时必须保留 evidence，不自动 execute |
| `MODEL_NETWORK_NOT_FOUND/MISMATCH`、`STORAGE_CORRUPT`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`REVISION_CONFLICT`、`INVALID_TRANSITION`、`RETRY_NOT_SAFE`、其余 Resource/Usage/Operation owner code、foreign throw/raw unknown/malformed | `RECONCILIATION_REQUIRED` |

## 9. 文件范围

允许实现修改：

```text
packages/sdk/src/model/core/ports/model-call.ts
packages/sdk/src/model/core/application/call-model.ts
packages/sdk/src/model/adapters/m2-model-call-source.ts
packages/sdk/src/model/adapters/tauri-model-network.ts
packages/sdk/test/item-03/model-call-production.test.ts
packages/sdk/test/item-03/model-call-operation-ref.test.ts
packages/sdk/test/item-03/model-network-host-port.test.ts
packages/sdk/test/item-03/model-network-host.test.ts
packages/sdk/test/item-03/model-network-ambiguous.test.ts
packages/sdk/test/fixtures/item-03/model-network-ambiguous.v1.json
packages/sdk/test/item-03/model-network-send-closed.test.ts
packages/sdk/test/fixtures/item-03/model-network-send-closed.v1.json
packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts
packages/sdk/test/fixtures/item-03/model-network-dispatch-inspection.v1.json
packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts
packages/sdk/test/fixtures/item-03/model-call-prepared-authority-recovery.v1.json
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/src/model_network_dispatch.rs
crates/prologue-storage/tests/model_network_dispatch_claim.rs
crates/prologue-storage/tests/model_network_dispatch_promote.rs
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
docs/items/ITEM-03-model-credential-usage/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-029.md
```

禁止修改 `src/composition/**`、`host/contract.ts`、`packages/sdk/src/host/{manifest.ts,tauri/adapter.ts,tauri/bridge.ts}`、`crates/prologue-host-contract/**`、`crates/prologue-host-tauri/{build.rs,permissions/**}`、package exports/API Report baseline、ITEM-04 owner 文件、Function/Agent。existing `model_network_inspect_v1` command/capability/ACL逐字复用，command/capability/default counts不变；`lib.rs`只可加入stable row relation assertion并保留existing Fence/Effect touch，`plugin_contract.rs`只可证明command/capability/ACL/bridge topology零漂移。029与02-015-B共享`crates/prologue-storage/src/sqlite.rs`、`crates/prologue-host-tauri/src/lib.rs`与`crates/prologue-host-tauri/tests/plugin_contract.rs`，所以GOAL/roadmap/本WO DAG冻结`02-015-B accepted且writer退出 → 03-029 implementation`，不得并行写；两者不共享Model command registry/ACL/bridge注册变更。若实现发现还需触碰其他共享文件，立即停止并由integration writer先修DAG，不能静默扩大。

## 10. 验收案例

- 正向：OpenAI/Anthropic 各一条 production transition 经过同一 source，返回 exact completed refs/digest；验证七 role mapping与 full order。
- 负向：canonical invalid、binding/authority deny/error等均无typed success；Provider failed/cancelled/stream-loss在Host execute后也必须先authority complete，不能绕过Effect settle/reconciliation；factory/start getter/Proxy/extra/symbol不执行。
- 边界：caller `operationRef` 与任何caller-supplied Host execute input均被拒；内部old 19-key DTO拒绝、新21-key exact DTO接受，current exact `effectRef`仅供live-check、stable binding二键仅供row lookup，Host逐字证明二者同original lineage；authority input/result exact key set、target/digest与四ref kind逐字验证；`inspectBinding`只凭stable ref返回stored digest/original facts并覆盖七phase，foreign/missing/corrupt/response-loss closed；四态只能来自SQLite row，composition/Mock/citation/dispatch ref自证均被literal拒绝；Model自行mint ref=`0`；Operation三variant按presence表投影且不查latest；stale/foreign owner/digest mismatch/malformed Host response fail closed。
- 恢复：authority prepare只在durable bound后authorize并以Effect `dispatching` ready；bound response-loss/current prepared必须用stable `authorityBindingRef`命中同一row，并由Effect lineage inspector取得current exact ref后Session cancel→authority complete，zero execute；Host execute/response-loss后必须authority complete，known→Effect settle、active/unknown→require-reconciliation；current Attempt或Effect revision变化都不改变Host lookup binding；authorize/begin/inspect/settle/reconcile各窗口只用原binding + owner-confirmed exact ref，不查latest、不猜revision、不撤销authorized Effect、不重放execute。
- 并发：same key replay；different digest conflict；duplicate dispatch最多一次外部 execute。
- provenance：Model私有WeakSet只证明binding factory来源；plain copy/structured clone/type cast不是member且call=`0`，post-factory替换raw dependency不影响captured receiver。production同attachment关系由01-026 trusted construction root、零public Port/identity injection by construction验收，不用shape identity宣称Host provenance。invalidated binding统一Model `RECONCILIATION_REQUIRED`；Runtime gate才可以在进Model前返`RUNTIME_NOT_READY`。
- digest：四terminal literal preimage/tag/FRAME/字段顺序、same terminal replay、settle/response-loss/restart重建全部byte-identical；改变kind/code/ref/array顺序/stage会改变digest；该digest不能通过Host authority assertion。

## 11. literal 验证命令

实现者必须逐字运行：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-operation-ref.test.ts packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts packages/sdk/test/item-03/model-call-dispatch.test.ts packages/sdk/test/item-03/model-network-host-port.test.ts packages/sdk/test/item-03/model-network-host.test.ts packages/sdk/test/item-03/model-network-ambiguous.test.ts packages/sdk/test/item-03/model-network-send-closed.test.ts packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts packages/sdk/test/item-03/provider-artifact.test.ts packages/sdk/test/item-03/provider-usage-terminal.test.ts packages/sdk/test/item-04/result-resource-production-composition.test.ts packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts --maxWorkers=1 --fileParallelism=false
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test model_network_dispatch_claim --test model_network_dispatch_promote -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_03_model_network --test plugin_contract -- --test-threads=1
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/model/core/ports/model-call.ts packages/sdk/src/model/core/application/call-model.ts packages/sdk/src/model/adapters/m2-model-call-source.ts packages/sdk/src/model/adapters/tauri-model-network.ts packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-operation-ref.test.ts packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts packages/sdk/test/item-03/model-network-host-port.test.ts packages/sdk/test/item-03/model-network-host.test.ts packages/sdk/test/item-03/model-network-ambiguous.test.ts packages/sdk/test/fixtures/item-03/model-network-ambiguous.v1.json packages/sdk/test/item-03/model-network-send-closed.test.ts packages/sdk/test/fixtures/item-03/model-network-send-closed.v1.json packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts packages/sdk/test/fixtures/item-03/model-call-prepared-authority-recovery.v1.json packages/sdk/test/fixtures/item-03/model-network-dispatch-inspection.v1.json crates/prologue-storage/src/sqlite.rs crates/prologue-storage/src/model_network_dispatch.rs crates/prologue-storage/tests/model_network_dispatch_claim.rs crates/prologue-storage/tests/model_network_dispatch_promote.rs crates/prologue-host-tauri/src/model_network.rs crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/item_03_model_network.rs crates/prologue-host-tauri/tests/plugin_contract.rs docs/items/ITEM-03-model-credential-usage/README.md docs/items/ITEM-03-model-credential-usage/plan.md docs/items/ITEM-03-model-credential-usage/contract.md docs/items/ITEM-03-model-credential-usage/behavior.md docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-029.md
rg -n 'M2ModelNetworkAuthorityPreparationPortV1|M2ModelNetworkAuthorityBindingInspectionInputV1|M2ModelNetworkAuthorityBindingInspectionResultV1|M2ModelNetworkAuthorityPreparedRecoveryInputV1|M2ModelNetworkAuthorityCompletionInputV1|prepare|inspectBinding|recoverPrepared|complete|M2AcceptedModelRuntimeBindingV1|createM2AcceptedModelRuntimeBindingV1|WeakSet|WeakMap|ModelNetworkHostPort' packages/sdk/src/model/core/ports/model-call.ts packages/sdk/src/model/adapters/m2-model-call-source.ts
if rg -n 'PrologueHost|getBridge\(|from .*host/contract|from .*host/tauri' packages/sdk/src/model/adapters/m2-model-call-source.ts; then exit 1; fi
if git diff --name-only -- packages/sdk/src/host/manifest.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/src/host/tauri/bridge.ts crates/prologue-host-contract crates/prologue-host-tauri/build.rs crates/prologue-host-tauri/permissions | rg .; then exit 1; fi
if rg -n 'model/|ModelNetwork' packages/sdk/src/host/contract.ts; then exit 1; fi
```

`model-call-production.test.ts` 必须literal断言authority `prepare/inspectBinding/recoverPrepared/complete` exact methods/input/result、complete无observation、`dispatchFingerprint`进入authority/mark/Host execute/complete、binding捕获四authority methods与`effectLineage.inspectCurrent`、调用顺序为authority inspect→lineage inspect→recover/complete且legacy Host preparation inspect call=`0`、Effect completion是Provider/Resource/Usage/Operation terminal前置、opaque lifecycle与四terminal digest。prepared-recovery fixture/test必须覆盖stable binding ref、`authority.inspectBinding` bootstrap所得stored digest/original ref、current Effect owner lineage closed projection、bind commit before/after return、markDispatched commit/response四窗口、restart、Session cancel exact fingerprint/key/receipt与network execute=`0`；逐字拒绝caller digest bootstrap、list/latest、revision arithmetic、Host row current-ref自证和第二row/key。dispatch-inspection fixture/test与Rust tests必须直接驱动真实SQLite row，逐字证明single authority binding digest、24列/one partial index、`inspectBinding`七phase/十三键/foreign-corrupt-loss闭集、同一row贯穿prepared cancel与normal dispatch、CAS、bound/claimed/ambiguous/active、new epoch owner-internal active→unknown、并发/response-loss/restart、terminal、missing不是known-not-dispatched、stored receipt digest、current Attempt/Effect revision变化仍由stable binding命中original row、inspection response-loss不合成事实、retention，以及legacy七键prepare/existing preparation inspect零漂移。21-key regression oracle必须逐字覆盖全部existing success consumers：`model-network-host-port.test.ts`的三条success input、`model-network-host.test.ts`的两条success input、`model-network-ambiguous.test.ts`及其fixture、`model-network-send-closed.test.ts`均升级为exact 21 keys；`model-network-host-port.test.ts`另保留独立exact old19 negative，old19不得被任何success path复用。JS/Rust literal还必须证明21-key order、old19拒绝、missing/extra binding拒绝、stored relation drift拒绝、current successor Effect same-id + live Fence接受、different-id拒绝及command/capability/ACL/bridge counts零漂移；Mock结果不得计作Host durability。accepted Effect prepare→Policy allow→Sandbox→planned Fence→durable bind→authorize→begin-dispatch、successor exact ref local传递或restart owner projection、durable Host inspect→citation builder→settle/reconciliation、prepared-bound cleanup与crash-window same-key/exact-ref matrix、Host live-check只由01-026 `m2-runtime-composition.test.ts` literal证明；029不得用shape-valid refs冒充证据。Operation receipt三态含cancel/zero-latest矩阵由`model-call-operation-ref.test.ts`逐字证明。

Definition of Done：上述命令全绿；实际 diff 等于 allowlist；fresh A 级 implementation review Blocker/P1=`0/0`；不改变 public/API/`PrologueHost`；01-026 前 clean-installed capability 仍 unavailable。

## 12. 停止与解锁

当前不要实现。fresh scoped Contract reviewer 只读本 WO revision 15、CTR-092、BEH-056、01-026的CTR-040 Model authority/trusted binding段、10-011 CTR-070与现有`model_network_dispatch.rs/model_network.rs/lib.rs/tauri-model-network.ts` producer，确认Blocker/P1=`0/0`，且`WO-ITEM-02-015-B`与`WO-ITEM-10-011` implementation均accepted、shared `sqlite.rs/lib.rs/plugin_contract.rs` writer退出后，协调者才把执行状态改为`ready`。10-011当前只有Contract review `ACCEPT 0/0/0`及`ready/ready`，未满足implementation accepted。实现accepted后才解冻`WO-ITEM-05-021`；production authority/lifecycle orchestration、trusted construction root与global activation仍由`WO-ITEM-01-026`完成，durable four-state/authority-binding producer只归029，Effect current-lineage producer只归10-011。
