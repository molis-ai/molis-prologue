# WO-ITEM-03-016 技术任务书

> 这是本 Work Order 的唯一设计入口。逐任务审计已经完成，但 failed Operation evidence、ModelCall compatibility、Policy authorization 与 ITEM-04 retry override 尚未形成 accepted fixed point；第 4～8 节是待上收的目标设计，不授权实现者补猜上游或先写产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-016` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / fallback advice schema `1` / ITEM-04 Operation schema `1` |

## 0. 当前裁决与 exact blockers

**不可开始开发。** Nexus `NX-MDL-006` 证明“失败后只给 exact 候选、确认前重验、旧 Run 不变”有真实产品价值；但 Nexus 的 caller-supplied retry flag、全量内存 catalog 与 App-owned Run retry 不能直接成为 Prologue 的安全 Contract。Prologue 必须从 canonical Operation/Attempt/ModelCall truth 推导资格，且 confirmation 不 dispatch、不创建新 Operation、不成为第二 retry owner。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-016-01` | `WO-ITEM-04-014-A` 仍是 60 行占位稿；现有 `OperationSnapshot` / `AttemptSnapshot` 只有 open `errorCode?: string`，不能证明 source Operation/Attempt 为同一 failed ModelCall、其 exact resolution、terminal fingerprint、retry eligibility 与 definite side-effect conclusion | ITEM-04 Operation/Attempt owner + ITEM-03 ACT-010 ModelCall projection | 接受第 4.2 节 `ModelFallbackSourceEvidenceV1` 的 byte-equivalent typed read projection；projection 与 terminal Attempt 同一 CAS truth，不能由 public caller提交 failure/capability/retry digest |
| `BLOCK-03-016-02` | CTR-ITEM-04-008 只收 optional `allowedOverrideFingerprint:string`，没有 typed Model replacement、confirmation receipt validator、override/input fingerprint preimage或 retry/new Operation 对 replacement resolution 的绑定 | ITEM-04 / CTR-ITEM-04-008；ITEM-03只提供 confirmation projection | ITEM-04 冻结 typed retry-override consumption：只接受当前 source terminal truth + 本页 receipt/digest，经 validator 后创建 new prepared Operation；old Operation immutable，不能把任意 SHA 当授权 |
| `BLOCK-03-016-03` | current `failure.code:string` 与 caller-supplied `retryEligible:true` 会允许伪造 retry；`PROVIDER_ERROR` 又丢失 RATE_LIMIT/TIMEOUT/UNAVAILABLE 的 closed来源分类 | ITEM-03 ACT-010 terminal projection + ITEM-04 terminal owner | 上收第 4.2 节三项 eligible code与映射；只有 definite terminal `RATE_LIMIT|TIMEOUT|UNAVAILABLE` 可 advice，AUTH/INVALID_REQUEST/CONTENT_FILTER/PROTOCOL/UNKNOWN/cancel/reconciliation 均 fail closed |
| `BLOCK-03-016-04` | `Partial<ModelCapabilities>`不能证明原调用的resource input、Tool refs/schema、structured mode、options、output/token/budget约束；ACT-016 Plan也未依赖 ACT-010/011 | ITEM-03 ACT-010/011 ModelCall owner | terminal projection保存由原 ModelCall preflight产生的 closed compatibility digest/lookup seam；candidate evaluator复用同一options/Tool/structured/resource validator，不复制规则 |
| `BLOCK-03-016-05` | ACT-008仍`incomplete`；current advice candidate直接携带 `ModelResolutionReceipt`，会要求为每个候选创建 durable bundle/use truth，且 current confirm又信任 caller-supplied receipt | ITEM-03 / WO-ITEM-03-008 | 接受第 4.3/4.4 节 read-only candidate inspection与 selected-only exact resolution；advice不创建resolution，confirm只能由ACT-008为所选候选产生一个resolution |
| `BLOCK-03-016-06` | ACT-014的`ready`明确定义为configuration readiness，不证明ITEM-12 Policy/owner authorization；当前没有 source-session-scoped、zero-dispatch Model selection authorization guard | ITEM-12 Policy evaluator + ITEM-03 composition | 提供 read-only selection authorization decision/guard；principal由Runtime注入，future retry/beginAttempt仍复验；advice/confirm不能用App boolean、availability reason或caller digest授权 |
| `BLOCK-03-016-07` | Model catalog只允许一个raw page且cursor single-use；current fallback API无`limit/cursor/status/nextCursor`，却要求完整candidate fingerprints并把无候选当全catalog结论 | ITEM-03 CTR-008 / Model catalog consumer | 接受第 4.1/5.1 节单raw-page `limit∈[1,50]`、`page_empty/no_candidate`与原cursor透传；不overscan、不自动follow cursor、不宣称跨页完整 |
| `BLOCK-03-016-08` | current confirm输入重新接受全部source字段、caller-selected resolution与revision；它既不能证明advice内容，也无法复用single-use cursor重算全页 | ITEM-03 / CTR-ITEM-03-008 | confirm改为接收closed bounded advice snapshot + selected exact Model ref + key；先独立复算suggestion digest，再只全量重验source和selected candidate；无关catalog drift不授权也不阻塞 |
| `BLOCK-03-016-09` | confirmation没有repository/ledger owner却返回`idempotencyReplay:boolean`；保存confirmation会创建第二mutation owner，纯重算又无法知道是否replay | ITEM-03 CTR-008 + ACT-008 bundle ledger | 删除`idempotencyReplay`；key只交给ACT-008既有resolution ledger，confirmation是deterministic projection且不持久化；same-key response loss复用resolution truth |
| `BLOCK-03-016-10` | current error union/table缺`MODEL_FALLBACK_SOURCE_STALE`、input/cursor/idempotency/reconciliation语义；`NO_CANDIDATE`同时可被理解为正常空结果或异常 | ITEM-03 / CTR-ITEM-03-008 | 接受第 5.4 节唯一表：advise空页返回closed status，`NO_CANDIDATE`只用于对空advice发起confirm；source stale与not retryable分离 |
| `BLOCK-03-016-11` | `suggestionRevision`没有canonical bytes、cursor/window binding与语义；作为裸SHA可被caller计算，不能被当作authorization token | ITEM-03 CTR-008 | 接受第 4.5 节preimages；revision只证明bounded advice内容完整性，权限只来自fresh evaluator/guard，不能凭digest放行 |
| `BLOCK-03-016-12` | Plan三文件scope把closed schema/preimage/error factory与application I/O放在同一文件，违反单一职责；没有direct Node/ES2024/static gate | ITEM-03 Plan | allowlist增加pure `domain/model-fallback.ts`，接受第 7 节exact 52-case fixture与四个direct gate；若拒绝第四文件则必须指定既有domain owner，不能塞进application |
| `BLOCK-03-016-13` | hard prerequisites `WO-ITEM-04-014-A`、WO-008、WO-010/011/014与ITEM-12 selection authorization尚未accepted；ACT-020 public P1 facade也未冻结 | 各source owner | 所有producer真实实现accepted、export/path/digest与本页byte-consistent后，才可把execution改为ready；P1 public export继续只由ACT-020拥有 |

解锁顺序：先关闭 `01～04/06` 的source truth，再关闭 `05/07～11` 的ITEM-03 schema与control，最后关闭 `12/13` 的scope、fixture与真实producer。十三项全部accepted才可把设计状态改为`ready`；不得用Nexus service、fixture fake、caller assertion或实现代码反向替代Contract。

## 1. 功能与目标

本任务提供P1 **explicit Model fallback advice + confirmation**。它从一个canonical failed ModelCall派生当前可见、可兼容、可授权的exact Model候选；用户/App选择后，服务重新验证该候选并返回一个不执行retry的confirmation receipt。

用户结果：

- advice只能从exact failed Operation/Attempt的durable typed evidence产生；caller不能声明“可重试”或提交能力证明。
- 候选只包含非failed exact ref、当前configuration-ready、与原调用完整兼容且当前principal可选择的Model revision。
- 候选按`providerId → modelRef.id → modelRef.revision`的UTF-16 code-unit顺序稳定排序；同Model id的新revision只要exact不同且重新验证通过即可出现。
- catalog分页是显式单页；空中间页与全量耗尽不同，不自动扫下一页或用“最新/默认/评分”补齐。
- confirmation只对用户选中的exact candidate做fresh full revalidation，并由ACT-008创建一个selected resolution；不持久化advice/confirmation。
- confirmation返回的typed override仍须由ITEM-04 retry owner在创建new Operation时复验；confirmation本身dispatch、beginAttempt、Provider request和old Operation mutation均为0。
- crash、response loss、restart只重读原source/ACT-008 truth；不自动retry、不自动confirm、不生成第二key或第二Operation。

非目标：

- 不实现automatic failover、provider ranking、成本/延迟/质量推荐、A/B、默认Model选择或后台健康探测。
- 不执行`retryAsNewOperation`、`beginAttempt`、Credential authorize、Policy grant mutation、network/Provider/Tool/effect。
- 不创建fallback repository/entity/cursor/worker/timer/cache/Map、第二Operation/Model/Policy/resolution owner或UI dialog/banner state。
- 不把Nexus的provider/protocol enum、Settings route、Task/Run DTO、actor string或whole-Run retry service迁入SDK。
- 不进入P0/M2/M8完成门；public P1 facade由ACT-020拥有，UI copy/selection/confirmation dialog由App拥有。

需求与行为：`M-10`、`M-10b`、`SEC-01`、`SEC-04`、`SEC-14`；`BEH-ITEM-03-008/017`、`BEH-ITEM-04-008`。

## 2. 必要背景与系统边界

### 2.1 Nexus reshape裁决

- 保留：exact failed-call identity、derived non-persistent advice、max 50 candidates、explicit confirmation、selected candidate fresh validation、old source immutable、新Run/retry由canonical owner执行。
- 收紧：Nexus `failure.retryable=true`、`recoveryAction`、actor和model health均来自App输入；Prologue改为typed Operation/Attempt/ModelCall source evidence与Runtime principal。
- 收紧：Nexus `listOptions()`返回进程内全catalog且保留owner order；Prologue只读one raw page、显式cursor、code-unit deterministic sort。
- 收紧：Nexus revision使用普通`JSON.stringify`且confirm重新list全catalog；Prologue使用closed canonical preimage，并避免复用single-use cursor。
- 排除：Run/Task/Node/route/provider brand/protocol/UI panel均属Adeptify App，不能成为Prologue domain对象。

### 2.2 Source与唯一owner

| source | 本任务只消费 |
|---|---|
| ITEM-04 CTR-002/008 + WO-014-A | source Operation/Attempt exact terminal projection；future typed retry override validation；不取writer/repository |
| ITEM-03 ACT-010/011 | failed ModelCall resolution与原调用compatibility truth；不复制Tool/options/structured/resource preflight |
| ITEM-03 ACT-007 | owner-bound one raw Model page与exact Model snapshot；不读purpose/default/latest |
| ITEM-03 ACT-008 | read-only candidate inspection；confirm时selected-only durable resolution；不为advice逐候选freeze |
| ITEM-03 ACT-014 | configuration-readiness observation；不把ready当Policy/network/live health |
| ITEM-12 | Runtime principal下的Model selection authorization guard；future retry/dispatch仍复验 |
| ITEM-02 | `ExactRef`、`StablePage`、唯一SHA/canonical framing helper；本任务不用Clock/random |

任一source signature/error/preimage/path漂移时停止，不写adapter shim、permissive alias、`as unknown as`、caller boolean或local fallback。

### 2.3 文件职责

Plan完成 `BLOCK-03-016-12` 后目标文件恰好四个：

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `packages/sdk/src/model/domain/model-fallback.ts` | closed schema/validator、candidate/status/error、canonical bytes/preimages与pure sort | I/O、Clock、catalog、Policy、resolution、retry |
| `packages/sdk/src/model/application/model-fallback.ts` | advise/confirm固定控制顺序与source composition | repository、cursor签发、Operation mutation、dispatch、Provider |
| `packages/sdk/test/fixtures/item-03/model-fallback-v1.json` | hand-authored literal source/schedule/result/call-count oracle | production helper生成expected、真实owner/key/prompt/body/credential |
| `packages/sdk/test/item-03/model-fallback.test.ts` | focused contract/behavior/race/recovery/static/mutation-kill | 第二hash/owner实现作为production fallback、real network |

没有Rust/Host文件：本Action的effect count恒为0。若实现需要Rust、Tauri ACL/manifest、Store、repository或public entrypoint，立即`contract_review_required`。

## 3. 架构位置与调用链

```text
Function / Agent / App / ITEM-30
→ runtime.modelFallback.advise (ACT-020 thin P1 facade)
→ closed input validation
→ typed sourceEvidence.read(exact Operation + Attempt + expected digest)
   → ITEM-04 terminal truth + ACT-010 ModelCall projection
→ ACT-007 models.list(enabled=true, one raw page)
→ bounded candidate inspect (max 8 concurrent)
   → ACT-014 configuration readiness
   → ACT-010/011 original-call compatibility evaluator
   → ITEM-12 selection authorization read guard
→ deterministic eligible projection/sort/suggestionRevision
→ derived advice; writes=0

explicit user selection
→ runtime.modelFallback.confirm
→ validate full bounded advice + recompute suggestionRevision
→ sourceEvidence.read again
→ selected candidate fresh compatibility/readiness/authorization
→ ACT-008 resolve exact selected Model once with provided idempotency key
→ confirmation/allowedOverride fingerprints
→ confirmation receipt; retry/dispatch=0

later, separate consumer action
→ ITEM-04 typed retry override validator
→ retryAsNewOperation creates new prepared Operation with retryOf
→ ACT-010 resolves/rechecks guard and may begin a new Attempt
```

`advise/confirm`调用链均在receipt处结束。ITEM-04 retry、beginAttempt、Credential authorize、network、Provider、Event、Usage与ResultResource调用次数必须为0；后段只是consumer handoff，不属于本Work Order。

## 4. 技术逻辑

本节是关闭 `BLOCK-03-016-01～11` 的唯一候选设计；未上收到对应 owner Contract 前，类型名与签名不授权实现。

### 4.1 Public/domain schema v1

```ts
export interface ModelFallbackAdviceInputV1 {
  readonly schemaVersion: 1;
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly sourceAttemptRef: ExactRef<"attempt">;
  readonly expectedFailureEvidenceDigest: `sha256:${string}`;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ModelFallbackCandidateV1 {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly readinessDigest: `sha256:${string}`;
  readonly compatibilityProofDigest: `sha256:${string}`;
  readonly authorizationGuardDigest: `sha256:${string}`;
  readonly compatibilityReason: "runtime_compatible_exact_revision";
  readonly retryConsequence: "new_operation_preserves_failed_source";
  readonly candidateDigest: `sha256:${string}`;
}

interface ModelFallbackAdviceCommonV1 {
  readonly schemaVersion: 1;
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly sourceAttemptRef: ExactRef<"attempt">;
  readonly failedModelRef: ExactRef<"model">;
  readonly failureCode: ModelFallbackEligibleFailureCodeV1;
  readonly failureEvidenceDigest: `sha256:${string}`;
  readonly retryContextDigest: `sha256:${string}`;
  readonly catalogWindowDigest: `sha256:${string}`;
  readonly suggestionRevision: `sha256:${string}`;
  readonly confirmationRequired: true;
}

export type ModelFallbackAdviceV1 =
  | Readonly<ModelFallbackAdviceCommonV1 & {
      status: "suggestions_ready";
      candidates: readonly ModelFallbackCandidateV1[]; // 1..50
      nextCursor?: string;
    }>
  | Readonly<ModelFallbackAdviceCommonV1 & {
      status: "page_empty";
      candidates: readonly [];
      nextCursor: string;
    }>
  | Readonly<ModelFallbackAdviceCommonV1 & {
      status: "no_candidate";
      candidates: readonly [];
      nextCursor?: never;
    }>;

export interface ModelFallbackConfirmInputV1 {
  readonly schemaVersion: 1;
  readonly advice: ModelFallbackAdviceV1;
  readonly selectedModelRef: ExactRef<"model">;
  readonly idempotencyKey: string;
}

export interface ModelFallbackConfirmationReceiptV1 {
  readonly schemaVersion: 1;
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly sourceAttemptRef: ExactRef<"attempt">;
  readonly failedModelRef: ExactRef<"model">;
  readonly failureEvidenceDigest: `sha256:${string}`;
  readonly selectedResolution: ModelResolutionReceiptV1;
  readonly suggestionRevision: `sha256:${string}`;
  readonly retryContextDigest: `sha256:${string}`;
  readonly compatibilityProofDigest: `sha256:${string}`;
  readonly authorizationGuardDigest: `sha256:${string}`;
  readonly allowedOverrideFingerprint: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ModelFallbackApiV1 {
  advise(input: ModelFallbackAdviceInputV1): Promise<ModelFallbackAdviceV1>;
  confirm(input: ModelFallbackConfirmInputV1): Promise<ModelFallbackConfirmationReceiptV1>;
}
```

`limit`为integer `1..50`；cursor为opaque safe ASCII `1..4096` bytes。idempotency key复用ACT-008 bounds `1..256` bytes。providerId复用Provider descriptor stable id。SHA必须lowercase exact。候选数组按固定sort且ref/digest全唯一；`page_empty`必须有next cursor，`no_candidate`必须没有。

所有input/source/output为plain closed own-enumerable data graph；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/显式`undefined`/cycle/nonfinite/negative-zero/unsafe integer/alias。输出detached/deep-frozen。confirm必须复制完整advice，不能在await后重读caller object。

### 4.2 Canonical source evidence requirement

source是existing Operation/Attempt的typed projection，不是新entity/repository：

```ts
export type ModelFallbackEligibleFailureCodeV1 =
  | "provider_rate_limited"
  | "provider_timeout"
  | "provider_unavailable";

export interface ModelFallbackSourceEvidenceV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly sourceAttemptRef: ExactRef<"attempt">;
  readonly failedResolutionRef: ExactRef<"model-resolution-receipt">;
  readonly failedResolutionReceiptDigest: `sha256:${string}`;
  readonly failedModelRef: ExactRef<"model">;
  readonly failureCode: ModelFallbackEligibleFailureCodeV1;
  readonly operationTerminalFingerprint: `sha256:${string}`;
  readonly attemptTerminalFingerprint: `sha256:${string}`;
  readonly compatibilityRequirementDigest: `sha256:${string}`;
  readonly retryContextDigest: `sha256:${string}`;
  readonly retryEligibility: "retry_as_new_operation";
  readonly terminalEffectConclusion: "failed_definite";
  readonly failureEvidenceDigest: `sha256:${string}`;
}

export interface ModelFallbackSourceEvidenceReaderV1 {
  read(input: Readonly<{
    sourceOperationRef: ExactRef<"operation">;
    sourceAttemptRef: ExactRef<"attempt">;
    expectedFailureEvidenceDigest: `sha256:${string}`;
  }>): Promise<ModelFallbackSourceEvidenceV1>;
}
```

ITEM-04必须证明Operation state=`failed`、Attempt state=`failed`、Attempt属于Operation、resolution属于Attempt、failedModel来自该resolution、terminal fingerprints与ModelCall retry context同一commit可见。source若cancelled/completed/reconciliation、Attempt unknown、dispatch/result不确定、failure不在三项allowlist或digest drift，绝不进入candidate scan。

Provider safe映射唯一为：`RATE_LIMIT→provider_rate_limited`、`TIMEOUT→provider_timeout`、`UNAVAILABLE→provider_unavailable`，且原Provider failure必须`retryEligible=true`、terminal definite。`AUTH/INVALID_REQUEST/CONTENT_FILTER/PROTOCOL/UNKNOWN`不映射；pre-dispatch Credential/availability失败没有failed Attempt，也不伪造一个。

`compatibilityRequirementDigest`绑定原请求的canonical input kinds、resource uses、Tool refs/schema、structured mode/contract、options、token/output/budget上限与accepted ModelCall input fingerprint；public不读取正文。具体lookup/evaluator仍由ACT-010/011拥有，本页不重建其schema。

### 4.3 Read-only candidate source

```ts
export type ModelFallbackCandidateInspectionV1 =
  | Readonly<{
      outcome: "eligible";
      candidate: ModelFallbackCandidateV1;
    }>
  | Readonly<{
      outcome: "ineligible";
      reason:
        | "failed_exact_revision" | "model_not_current" | "model_disabled"
        | "configuration_not_ready" | "call_incompatible" | "not_authorized";
    }>;

export interface ModelFallbackCandidateEvaluatorV1 {
  inspect(input: Readonly<{
    evidence: ModelFallbackSourceEvidenceV1;
    model: ModelSnapshot;
  }>): Promise<ModelFallbackCandidateInspectionV1>;

  confirm(input: Readonly<{
    evidence: ModelFallbackSourceEvidenceV1;
    candidate: ModelFallbackCandidateV1;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    resolution: ModelResolutionReceiptV1;
    compatibilityProofDigest: `sha256:${string}`;
    authorizationGuardDigest: `sha256:${string}`;
  }>>;
}
```

这是application-internal composition seam，不是新registry/owner。`inspect`只读current Model/readiness/compatibility/Policy；不调用ACT-008 freeze/resolve、不签发attachment lease/credential token。recognized ineligible是正常过滤；source unavailable/malformed/foreign throw stable owner error，整个page fail closed，不能把unknown静默当ineligible后误报`no_candidate`。

`confirm`必须重读selected exact Model、ACT-014 readiness、original-call compatibility与ITEM-12 authorization，然后用ACT-008 exact selection产生一个resolution。返回resolution.modelRef/digests必须与candidate/current observation一致；不接受caller resolution。Policy guard只能证明本次selection decision，future retry/fence仍复验。

### 4.4 Confirmation与retry owner边界

- advice不创建Model resolution、Operation/Attempt/Event/Resource/Usage、Policy grant或durable row。
- confirm唯一可能的durable write是ACT-008既有resolution bundle；本Action没有第二ledger。same key/same selected command返回同resolution，different selected/source/advice command由ACT-008返回`IDEMPOTENCY_CONFLICT`。
- confirmation receipt不含`idempotencyReplay`、time、expiry或key；它是source evidence + selected resolution + current guards的pure projection，response loss可重算。
- `allowedOverrideFingerprint`不是bearer authorization。ITEM-04必须接收typed confirmation receipt并复算source/receipt/override，再创建new prepared Operation；只收任意string的CTR-008不满足解锁条件。
- ITEM-04 retry后，ACT-010在beginAttempt前重新调用resolution/Policy guard。confirm与retry之间Model/credential/attachment/Policy变化可令retry失败，不回头修改confirmation。
- 本Action中`operationRetry=0`、`beginAttempt=0`、`providerExecute=0`。测试不得把后续consumer fake的success计为本WO effect。

### 4.5 Canonical preimages

只调用ITEM-02 SHA/framing helper；`FRAME`是accepted length-prefix bytes，optional absent使用`EMPTY`，不用JSON insertion order、locale、Clock、random或callback identity。

```text
candidateDigest = SHA256(
  UTF8("prologue-model-fallback-candidate-v1\0")
  || FRAME(canonicalExactRefBytes(modelRef,"model"))
  || FRAME(UTF8(modelFingerprint))
  || FRAME(UTF8(providerId))
  || FRAME(UTF8(readinessDigest))
  || FRAME(UTF8(compatibilityProofDigest))
  || FRAME(UTF8(authorizationGuardDigest))
  || FRAME(UTF8("runtime_compatible_exact_revision"))
  || FRAME(UTF8("new_operation_preserves_failed_source"))
)

suggestionRevision = SHA256(
  UTF8("prologue-model-fallback-advice-v1\0")
  || FRAME(canonicalExactRefBytes(sourceOperationRef,"operation"))
  || FRAME(canonicalExactRefBytes(sourceAttemptRef,"attempt"))
  || FRAME(canonicalExactRefBytes(failedModelRef,"model"))
  || FRAME(UTF8(failureCode))
  || FRAME(UTF8(failureEvidenceDigest))
  || FRAME(UTF8(retryContextDigest))
  || FRAME(UTF8(catalogWindowDigest))
  || FRAME(UTF8(status))
  || FRAME(CONCAT_IN_OUTPUT_ORDER(candidateDigest bytes))
  || FRAME(nextCursor ? UTF8(nextCursor) : EMPTY)
)

allowedOverrideFingerprint = SHA256(
  UTF8("prologue-model-fallback-retry-override-v1\0")
  || FRAME(canonicalExactRefBytes(sourceOperationRef,"operation"))
  || FRAME(canonicalExactRefBytes(sourceAttemptRef,"attempt"))
  || FRAME(UTF8(failureEvidenceDigest))
  || FRAME(canonicalExactRefBytes(selectedResolution.ref,"model-resolution-receipt"))
  || FRAME(UTF8(selectedResolution.receiptDigest))
  || FRAME(UTF8(retryContextDigest))
  || FRAME(UTF8(compatibilityProofDigest))
  || FRAME(UTF8(authorizationGuardDigest))
)

confirmationReceiptDigest = SHA256(
  UTF8("prologue-model-fallback-confirmation-v1\0")
  || FRAME(all confirmation fields above excluding receiptDigest)
)
```

`suggestionRevision`只是advice integrity/CAS-like UI token，不是签名、grant或proof of origin。confirm必须重算它并fresh revalidate selected candidate；caller即使能计算SHA也不能绕过source/readiness/compatibility/Policy/resolution。

## 5. Contract

### 5.1 `advise`固定顺序

1. closed validate/copy input、limit/cursor/ref/digest；失败所有source 0。
2. `sourceEvidence.read`恰好一次；验证returned refs/digest、terminal relation、eligible failure与closed shape。source stale/not retryable时catalog 0。
3. `models.list({enabled:true,limit,cursor?})`恰好一次；只消费一个raw page，保留`nextCursor/snapshotDigest`，不follow/overscan。
4. 对raw items先closed validate、去掉exact failed ref，再按index最多8并发调用`candidateEvaluator.inspect`；每项恰好一次，不调用resolution。
5. recognized ineligible过滤；任一unavailable/malformed evaluator结果使整个request stable reject，不能返回不完整candidate page。
6. eligible候选按`providerId`、`modelRef.id`、numeric revision排序；不得locale sort、rank、按catalog arrival或Provider品牌优先。
7. 构造status：候选非空=`suggestions_ready`；空且有next=`page_empty`；空且无next=`no_candidate`。
8. 计算candidate/advice digests并返回detached/deep-frozen advice。Clock/write/dispatch均0。

raw page可因purpose row/tombstone/sparse projection少于limit；本任务不补齐。`page_empty`明确告诉consumer还有下一raw page，只有consumer新调用并提交next cursor才继续。

### 5.2 `confirm`固定顺序

1. closed validate/copy完整input/advice/key；重算所有candidateDigest与suggestionRevision。失败source 0。
2. advice必须`status=suggestions_ready`且selectedModelRef在candidates中exact出现一次；空advice得`MODEL_FALLBACK_NO_CANDIDATE`，其他缺失/重复得candidate stale。
3. `sourceEvidence.read`恰好一次并要求failure evidence/retry context/refs与advice byte-equal；source drift得source stale，catalog/Policy/resolution 0。
4. `candidateEvaluator.confirm`对selected exact candidate恰好一次；内部fresh检查current Model、readiness、original-call compatibility、authorization，随后ACT-008 resolve一次。
5. selected Model/fingerprint/readiness/compatibility/authorization任一变化：按第5.4节candidate stale/not authorized/owner unavailable；不尝试其他candidate。
6. 验证resolution exact ref/model/digests/guards；构造override与confirmation receipt。ITEM-04 retry/Attempt/Provider调用0。

confirm不重新消费advice cursor、不重扫全catalog；完整advice只用于证明用户选择来自哪一bounded view，authority来自步骤3～4。其他候选或其他page变化不应阻止仍有效的selected candidate。

### 5.3 Sorting、pagination与candidate semantics

- exact equality比较`kind/id/revision`，不只比较id；failed revision永不返回，same id新revision允许。
- candidate必须同时满足current exact Model、enabled、configuration-ready、original-call full compatibility、selection authorized。缺一即不返回。
- advice不承诺candidate未来可dispatch，不返回health score、latency/cost、provider protocol、credential/adapter/endpoint、reason正文或Settings route。
- catalog window digest来自accepted raw page；fallback不签cursor、不改cursor query binding。cursor tamper/reuse/restart/query drift沿Model catalog稳定错误。
- max 50是public response bound，不是全catalog上限；consumer必须显式翻页。

### 5.4 Stable error与优先级

目标error union：

```ts
export type ModelFallbackErrorCodeV1 =
  | "MODEL_INPUT_INVALID"
  | "CURSOR_INVALID"
  | "MODEL_FALLBACK_SOURCE_STALE"
  | "MODEL_FALLBACK_SOURCE_NOT_RETRYABLE"
  | "MODEL_FALLBACK_NO_CANDIDATE"
  | "MODEL_FALLBACK_CANDIDATE_STALE"
  | "MODEL_FALLBACK_NOT_AUTHORIZED"
  | "MODEL_FALLBACK_OWNER_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED";
```

| 顺序 | condition | code | 后续调用 |
|---:|---|---|---|
| 1 | malformed/extra/ref/digest/limit/key/advice preimage | `MODEL_INPUT_INVALID` | 全部0 |
| 2 | source absent/foreign/revision/digest/terminal relation drift | `MODEL_FALLBACK_SOURCE_STALE` | catalog/evaluator/resolve 0 |
| 3 | source code/state/effect conclusion不允许retry | `MODEL_FALLBACK_SOURCE_NOT_RETRYABLE` | catalog/evaluator/resolve 0 |
| 4 | catalog cursor invalid/reused/query mismatch | `CURSOR_INVALID` | evaluator/resolve 0 |
| 5 | source/catalog/evaluator definite unavailable | `MODEL_FALLBACK_OWNER_UNAVAILABLE` | 未开始的后续0 |
| 6 | confirm empty advice | `MODEL_FALLBACK_NO_CANDIDATE` | evaluator/resolve 0 |
| 7 | advice/candidate/current exact Model/readiness/compatibility drift | `MODEL_FALLBACK_CANDIDATE_STALE` | resolve或retry 0 |
| 8 | current principal/Policy definite deny | `MODEL_FALLBACK_NOT_AUTHORIZED` | resolve/retry 0 |
| 9 | ACT-008 same key/different resolve command | `IDEMPOTENCY_CONFLICT` | retry 0 |
| 10 | malformed/contradictory durable source or resolution receipt | `RECONCILIATION_REQUIRED` | retry 0 |

advise正常`no_candidate/page_empty`不throw。policy：input/not-retryable/idempotency=`never`；cursor/source/candidate/no-candidate=`never + refresh_ref`；not-authorized=`after_policy_change`；owner unavailable=`same_operation + reconcile`；reconciliation=`never + reconcile`。error own enumerable keys exact`name,code,retry,recovery`，可选仅sourceOperationRef/sourceAttemptRef/modelRef；message=code、stack undefined、frozen。

### 5.5 Safety与redaction

- public input/output/error/log/event不得含prompt/response/Tool arguments/schema正文、resource正文/path、credential/secure ref/token、adapter callback/descriptor、endpoint/header、raw Provider/Policy/Host error、owner/principal原文或idempotency key。
- providerId是accepted safe stable identity；Model fingerprint与domain digests可以公开，但不把它们当secret/signature。
- cross-owner/absent source同形source stale；cross-owner/absent candidate同形candidate stale，避免存在性探测。
- cursor只在API response/input边界opaque透传；不得写日志、event、receipt digest之外的长期存储。
- Mock共享validators/preimages/sort/error/race；不声称真实Policy authorization、Host durability、credential secrecy、attachment authenticity或retry enforcement。

## 6. 行为与边界

### 6.1 Idempotency、CAS与concurrency

- advise是pure current read，无key/CAS/write；重复调用可因catalog/readiness/Policy变化得到新revision，不缓存或声称replay。
- confirm的key只归ACT-008 resolution ledger。same key/same source+advice+selected返回byte-equivalent resolution/confirmation；same key/different selected或source冲突，不能选winner后改key。
- source Operation/Attempt terminal immutable；若projection/revision/digest在read前已漂移则source stale，read先赢只保留本次copied evidence，不授权future retry。
- Model update/delete先赢→selected stale；confirm guard先赢→可生成old exact confirmation，但future ITEM-04/ACT-010仍复验，不切latest。
- Credential rotate、attachment detach或readiness change先赢→candidate stale/owner unavailable；inspection先赢只完成advice，confirm仍fresh read。
- Policy revoke先赢→not authorized；authorization read先赢可完成confirmation，但future retry/fence revoke仍可拒绝。
- catalog mutation只影响新advice window；confirm不重扫无关candidate。selected mutation仍由exact confirm guard捕获。
- candidate probes并发完成顺序不影响output sort；不得module Map/dedupe/cache/mutex或last-writer-wins。

### 6.2 Crash、response loss与restart

- advise任一点crash无durable effect；caller显式重调观察新source，不能返回缓存旧advice。
- source read后/catalog前、catalog后/probe中crash均不留下partial advice/cursor consumption补偿；若cursor single-use已消费，caller按accepted cursor语义重新从合法入口开始，不能偷偷第一页fallback。
- advice response loss只丢derived value；无repository可恢复，显式新read可能产生新revision。
- confirm在ACT-008 resolve前crash无write；同key可重入。
- resolution commit response loss只用相同key读取ACT-008既有truth；不创建第二bundle、不改selected、不重新advise。
- resolution后/confirmation return前crash可从source+exact resolution重建同receipt；若fresh guard已漂移，保持blocked并对账，不伪造旧confirmation。
- restart后process attachment/Policy lease不可恢复；confirm必须fresh revalidate。旧advice可作为用户意图输入，但不能授权。
- confirmation response loss绝不触发ITEM-04 retry；retry只能由后续显式consumer action发生一次。

### 6.3 Exact denylist

禁止：direct Operation/Attempt repository或writer、`retryAsNewOperation`、`beginAttempt`、Credential authorize、Provider/network/Tool/effect、fallback Store/Map/cache/cursor signer/worker/timer、automatic next-page scan、automatic retry/failover/default/latest/rank、caller failure/capability/authorization proof、caller resolution、raw `allowedOverrideFingerprint` authorization、`Date.now`、`Math.random`、`fetch`、Tauri invoke、environment/path、`any`、open record、`as unknown as`、UI/Run/Task/Node DTO。

## 7. 验收

### 7.1 FX-ITEM-03-012 closed fixture

JSON root/nested objects/unions全部`additionalProperties:false`；refs/digests/cursors/results/call counts均为literal。JSON不含undefined；`null`只在fixture closed union明确要求时出现。

```ts
interface FxModelFallbackV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-03-012";
  readonly seeds: readonly FxFallbackSeed[]; // exactly 8
  readonly cases: readonly FxFallbackCase[]; // exactly 52
}

interface FxFallbackSeed {
  readonly seedId:
    | "rate-limited" | "timeout" | "unavailable" | "non-retryable"
    | "ready-a" | "ready-b" | "unauthorized" | "unknown";
  readonly sourceEvidence: ModelFallbackSourceEvidenceV1;
  readonly models: readonly ModelSnapshot[]; // 0..8 synthetic rows
}

type FxFallbackStep =
  | Readonly<{ kind: "advise"; seedId: FxFallbackSeed["seedId"]; limit: number; cursor: string | null }>
  | Readonly<{ kind: "confirm"; selectedModelRef: ExactRef<"model">; key: string }>
  | Readonly<{ kind: "mutate"; target: "source" | "model" | "credential" | "attachment" | "policy"; winner: "before" | "after" }>
  | Readonly<{ kind: "fault"; point: "before_source" | "after_source" | "after_catalog" | "during_probe" | "after_advice" | "before_resolution" | "after_resolution" | "after_confirmation" }>
  | Readonly<{ kind: "restart_same_owner" }>;

interface FxFallbackCase {
  readonly caseId: string;
  readonly category: "positive" | "negative" | "recovery" | "concurrency" | "security";
  readonly steps: readonly FxFallbackStep[]; // 1..8
  readonly expected: Readonly<{
    advice: ModelFallbackAdviceV1 | null;
    confirmation: ModelFallbackConfirmationReceiptV1 | null;
    errorCode: ModelFallbackErrorCodeV1 | null;
    calls: Readonly<{
      sourceRead: number;
      catalogList: number;
      candidateInspect: number;
      candidateConfirm: number;
      modelResolve: 0 | 1;
      operationRetry: 0;
      beginAttempt: 0;
      credentialAuthorize: 0;
      providerExecute: 0;
      fallbackWrite: 0;
      clockRead: 0;
    }>;
  }>;
}
```

每case使用fresh scripted source/catalog/evaluator/resolution ledger；无跨case cursor/key/cache。fixture expected digest必须由hand-authored literal固定；test中的independent oracle只用`node:crypto` + 本页固定FRAME encoder重算，不能import production digest/sort helper来生成expected。production code不能读`expected`决定结果。

### 7.2 Exact 52-case matrix

| IDs | 类别 | 独立oracle |
|---|---|---|
| `FBK-01`～`FBK-10` | positive | 三种eligible failure、ready/no-candidate/page-empty/next-page、provider sort、same-id newer revision、fresh confirm、same-key replay/deep-freeze |
| `FBK-11`～`FBK-30` | negative | malformed/cursor/source absent/stale/not-retryable/reconciliation/resolution mismatch/retry-context drift/failed-ref selection/missing/disabled/unknown/full-call incompatibility/authorization/owner unavailable/digest tamper/selection absent全部按第5节 |
| `FBK-31`～`FBK-38` | recovery | before source、after source、after catalog、during probe、advice response loss、before resolution、resolution response loss、confirmation response loss/restart；retry/provider均0 |
| `FBK-39`～`FBK-40` | concurrency | Model mutation before/after exact guard |
| `FBK-41`～`FBK-42` | concurrency | Policy revoke before/after confirmation guard；future retry仍复验 |
| `FBK-43`～`FBK-44` | concurrency | attachment detach before/after readiness inspect |
| `FBK-45`～`FBK-46` | concurrency | Credential rotation before/after inspect |
| `FBK-47`～`FBK-48` | concurrency | concurrent same-key same/different selection；one resolution truth或conflict |
| `FBK-49`～`FBK-52` | security | redaction、cross-owner non-enumeration、zero effect/static owner scan、cursor/advice tamper与no authorization-by-digest |

fixture必须逐项写literal `FBK-01`…`FBK-52`，不得用range/循环在fixture生成。positive exact 10、negative 20、recovery 8、concurrency 10、security 4。

### 7.3 Exact allowlist / denylist

`BLOCK-03-016-12`关闭后唯一write allowlist：

- `packages/sdk/src/model/domain/model-fallback.ts` (`create_only`)
- `packages/sdk/src/model/application/model-fallback.ts` (`create_only`)
- `packages/sdk/test/fixtures/item-03/model-fallback-v1.json` (`create_only`)
- `packages/sdk/test/item-03/model-fallback.test.ts` (`create_only`)

deny所有ITEM-04/10/12 source、ModelCall/resolution/availability/catalog production文件、public/testing entrypoint、Store/repository/Host/Rust/Cargo/manifest/ACL、其他fixture、UI/App/Nexus文件。上游revision由其唯一owner独立Work Order完成；本Action不顺手修改。

### 7.4 Direct zero-drift argv

cwd均`/Users/yijunwang/code/prologue`，expected exit `0`：

```text
["node","--input-type=module","-e","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));const n=x.cases?.map(c=>Number(/^FBK-(\\d{2})-/u.exec(c.caseId)?.[1]));const cats=Object.groupBy(x.cases??[],c=>c.category);if(x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-03-012'||x.seeds?.length!==8||x.cases?.length!==52||new Set(x.cases.map(c=>c.caseId)).size!==52||n.some(Number.isNaN)||[...n].sort((a,b)=>a-b).join(',')!==Array.from({length:52},(_,i)=>i+1).join(',')||cats.positive?.length!==10||cats.negative?.length!==20||cats.recovery?.length!==8||cats.concurrency?.length!==10||cats.security?.length!==4)process.exit(1);","packages/sdk/test/fixtures/item-03/model-fallback-v1.json"]

["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/model-fallback.test.ts"]

["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/model-fallback.ts","packages/sdk/src/model/application/model-fallback.ts","packages/sdk/test/item-03/model-fallback.test.ts"]

["node","--input-type=module","-e","import fs from 'node:fs';const s=process.argv.slice(1).map(p=>fs.readFileSync(p,'utf8')).join('\\n');const bad=[/\\bDate\\.now\\b/,/\\bMath\\.random\\b/,/\\bfetch\\s*\\(/,/\\binvoke\\s*\\(/,/\\bretryAsNewOperation\\b/,/\\bbeginAttempt\\b/,/\\bauthorizeUse\\b/,/\\bnew\\s+Map\\b/,/model-fallback-repository/,/\\bas unknown as\\b/,/\\bany\\b/];if(bad.some(r=>r.test(s)))process.exit(1);","packages/sdk/src/model/domain/model-fallback.ts","packages/sdk/src/model/application/model-fallback.ts"]
```

timeouts：Node/static 120s、Vitest 240s、TypeScript 180s。无Rust argv。另在所有P1 source accepted后运行aggregate `VAL-ITEM-03-007`；aggregate不替代本页focused gates。

### 7.5 Definition of Done

- [ ] `DOD-D01` BLOCK-01～13均由唯一owner上收，真实exports/preimages/error/owner与本页byte-consistent。
- [ ] `DOD-D02` source evidence只能来自同一failed Operation/Attempt/Model resolution；三项eligible failure以外candidate scan 0。
- [ ] `DOD-D03` ITEM-04 typed retry override已冻结；自由string/digest不能创建replacement retry。
- [ ] `DOD-01` 52 literal cases全部执行，category/count/digest/call-count exact，independent oracle不import production expected helper。
- [ ] `DOD-02` one raw page、三态empty semantics、max50、max8 concurrency、code-unit sort与same-id newer revision均mutation-kill。
- [ ] `DOD-03` advice resolution write 0；confirm至多一个ACT-008 resolution；Operation retry/Attempt/Credential/Provider/Clock/fallback write恒0。
- [ ] `DOD-04` selected current readiness/full-call compatibility/authorization全量重验；caller failure/capability/resolution/digest不能授权。
- [ ] `DOD-05` same-key replay、different-selection conflict、五组race与八个crash窗口exact；response loss不retry。
- [ ] `DOD-06` receipt/error/advice detached/deep-frozen/redacted；无prompt/body/schema/resource/credential/endpoint/owner/key/raw cause。
- [ ] `DOD-07` 四个direct gate与P1 aggregate通过；ACT-020另行关闭public P1 export/API report。
- [ ] `DOD-08` 删除source revalidation、selected resolve guard、Policy check、suggestion recompute、no-dispatch、no-write或cursor bound任一条时suite失败。

## 8. 失败与恢复

第6.2节是唯一crash/response-loss/restart语义。advice失败无补偿；confirm只恢复ACT-008原resolution truth；confirmation丢失不触发retry。unknown/corrupt source进入source stale或reconciliation，绝不改旧Operation、另选candidate、生成新key或调用Provider。

handoff只报告：四文件scoped diff、accepted source revisions、52-case与direct gate结果、未关闭blocker。禁止创建artifact/evidence目录、修改SSOT状态、执行真实network/key smoke、或把P1 fallback纳入P0/M2/M8关闭条件。

## 9. 开工顺序

1. Sol依次关闭ITEM-04 source projection/typed retry override、ACT-010/011 compatibility、ACT-008 selected resolution、ACT-014 readiness与ITEM-12 authorization blockers。
2. Sol上收CTR-008 closed schema/error/preimages、Plan四文件scope与FX-012/argv；重新核对ACT-020 public投影。
3. 主Session确认所有真实producer accepted、write allowlist无并发冲突、focused命令可解析。
4. 只有本页`ready / ready`才交Luna Max实现。
5. 实现若需要fallback repository/cursor/entity、caller resolution/proof、catalog overscan、automatic retry/failover、Operation/Attempt write、direct Store/Policy/network、第五个文件或Rust，立即停止并标记`contract_review_required`。
