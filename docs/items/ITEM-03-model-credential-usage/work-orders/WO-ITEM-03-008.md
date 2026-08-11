# WO-ITEM-03-008 技术任务书

> 这是本 Work Order 的唯一设计入口。逐任务审计已经完成，但 source Contract 尚未形成 fixed point；第 4～8 节是必须上收的目标设计，不授权执行者先写产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-008` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / Model catalog schema `1` / resolution target schema `1` |

## 0. 当前裁决与精确 blockers

**不可开始开发。** ACT-007 已冻结 durable Model/purpose catalog，CTR-ITEM-06-006 已冻结唯一 process-local executable attachment registry；但下列缺口不能由 `resolve-model.ts` 补猜。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-008-01` | CTR-ITEM-06-005 尚无 accepted frozen-bundle row/Port、same-kind multi-row atomic compare-and-commit、`resolveForUse`、record guard、preimage及错误优先级 | ITEM-06 / WO-ITEM-06-005 | 把该 WO 第4.1～4.7节上收至ITEM-06 Contract/Behavior/Plan并评审为`ready`；实际export须与本页消费签名byte-equivalent |
| `BLOCK-03-008-02` | 当前 `ResolveModelInput` 缺 `sessionRef`、optional `operationRef`、`idempotencyKey`；`Partial<ModelCapabilities>`没有closed requirement语义 | ITEM-03 / CTR-ITEM-03-003 | 接受第4.1节closed输入；public不得接受owner或capability digest/proof |
| `BLOCK-03-008-03` | 当前receipt缺scope、bundle ref/digest与capability digest；architecture又要求`ExactRef<"model-resolution-receipt">`，但其durable identity/lookup没有owner | ITEM-03 model projection + ITEM-06 bundle truth | ITEM-06 bundle保持唯一snapshot truth；ITEM-03只允许冻结一种deterministic ref projection/lookup，不得新增第二snapshot row或ledger；同步CTR-ITEM-03-004/Tokenizer consumer |
| `BLOCK-03-008-04` | CTR-ITEM-03-001 的Provider registry自建callback map，`resolve`只收ref+fingerprint并直接返回adapter，与CTR-ITEM-06-006“每Runtime唯一registry + full descriptor + use lease”冲突 | ITEM-03 ACT-001只拥有provider projection；ITEM-06是registry owner | 重审WO-ITEM-03-001：Provider facade把binding映射为full descriptor并委托同一ExecutableAttachmentRegistry；不得保留第二Map/tombstone/generation |
| `BLOCK-03-008-05` | capability requirement/proof没有accepted producer/evaluator；App digest不能成为授权，Model narrowing不能代替Policy/Host truth | ITEM-12 evaluator；ITEM-03只拥有model requirement projection | ITEM-12提供narrow capability-use seam，ITEM-06返回proof digest；本页只消费 |
| `BLOCK-03-008-06` | ITEM-04/10 dispatch fence不能在同一transaction复验ITEM-06 record guard；delete先赢后旧decision仍可能dispatch | ITEM-04 Model Attempt fence；ITEM-10 Effect fence | 既有fence transaction接受guard并原子复验；drift零fence、重新resolve，禁止caller boolean/JS mutex |
| `BLOCK-03-008-07` | ACT-008没有独立fixture owner/focused Node、Vitest、strict TS gate；FX-005属于ACT-007 | ITEM-03 Plan | 接受第7节FX-024、allowlist与四个direct gate |

解锁顺序固定为：先关闭 `01/05/06` 的跨Item source，再关闭 `02/03/04/07` 的ITEM-03 source。只有七项全部accepted才可把设计状态改为`ready`；执行状态还必须等待 `WO-ITEM-03-001/005/007` 与 `WO-ITEM-06-005` 的真实实现全部accepted。

## 1. 功能与目标

本任务把 durable catalog selection 转成一次可在dispatch fence前使用的exact Model resolution。它不“挑一个能用的模型”，而是证明指定exact Model，或purpose当前唯一绑定的exact Model，在一个冻结边界上拥有一致的Model、Credential、Provider binding与声明能力事实。

用户结果：

- exact selection只使用指定revision；purpose selection在同一个`model` registration bundle中冻结purpose singleton与目标Model，不产生混合epoch。
- receipt绑定Runtime-derived scope、selection、Model、Credential、Provider descriptor、required capability和frozen bundle；restart后只由唯一bundle truth复验。
- purpose缺失/漂移、Model disabled/stale、Credential非ready或provider不匹配、capability不足、attachment未重附着/漂移，全部在dispatch fence前失败。
- Model update不让旧receipt切到latest；delete只按registration-fixed `preserve_frozen_snapshot`与accepted guard语义处理。
- Mock与production共用validator/preimage/error/race语义；Mock不声称Host durability、credential secrecy、attachment authenticity或真实atomic transaction。

非目标：

- 不拥有Model CRUD/purpose mutation、Credential mutation/authorize、Provider callback registry、Policy evaluator、Operation/Effect fence、network或Provider dispatch。
- 不新增fallback/latest/provider-name heuristic、registry iteration、自动降级/retry。
- 不保存callback/use lease、credential token/secret、endpoint/header、prompt/body、owner原文、raw cause、路径或产品entity。
- 不创建第二frozen registry、resolution snapshot ledger、purpose/credential registry、callback map、dispatch receipt或Policy owner。
- 不改Rust/Tauri/ACL/Host command，不联网，不创建public export；public facade仍由ACT-019拥有。

需求：`M-02`、`M-08`、`SEC-01`、`SEC-04`、`SEC-14`。行为：`BEH-ITEM-03-001/002/009/011/012`。

## 2. 必要背景与系统边界

### 2.1 accepted前置

| source | 本任务只消费 |
|---|---|
| WO-ITEM-03-001 / CTR-ITEM-03-001 | Provider descriptor/binding canonical bytes；委托CTR-006取得full-descriptor use lease |
| WO-ITEM-03-005 / CTR-ITEM-03-002 | `CredentialAdminService.inspect`与exact `providerId/state` |
| WO-ITEM-03-007 / CTR-ITEM-03-003 | `ModelAdminService.get/getPurposeBinding`、Model/purpose snapshots、binding、catalog registration |
| WO-ITEM-06-005 / CTR-ITEM-06-005 | atomic `freeze/resolveForUse`、durable bundle、current-row guard、capability proof与attachment lease |
| WO-ITEM-06-006 / CTR-ITEM-06-006 | Runtime唯一process-local attachment registry；本页只间接消费 |
| CTR-ITEM-02-002 | `ExactRef`、Runtime identity/scope与唯一SHA helper |

任一export/path/signature/preimage/error policy漂移时停止，不写shim、兼容重载、`as unknown as`或local fallback。

### 2.2 文件职责

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `domain/resolution.ts` | closed input/requirement/receipt、validators、canonical bytes、capability comparison、safe error projection | I/O、Clock/random、registry、Policy、dispatch |
| `application/resolve-model.ts` | 固定控制顺序；调用Model/Credential/freeze/provider seams；构造immutable projection | raw Store、callback map、Credential authorize、network/retry |
| `model-resolution-use-v1.json` | 独立literal oracle | production helper生成expected、secret/callback/raw owner/真实Host声明 |
| `model-resolution.test.ts` | contract/behavior/call-count/mutation-kill | 第二实现、修改source Contract、真实network/key |

ITEM-06拥有bundle/guard唯一durable truth；ITEM-04/10拥有dispatch fence和terminal/reconcile；ITEM-12拥有capability truth；本任务不得复制。

## 3. 架构位置与调用链

```text
future runtime.models.resolve (ACT-019 thin facade; no owner input)
→ ModelResolutionService.resolve
→ closed scope/selection/requirement/key validation
→ ACT-007 ModelAdminService getPurposeBinding/get
→ CTR-ITEM-06-005 freeze one same-kind bundle
   exact:   [Model row]
   purpose: [purpose singleton row, selected Model row]
→ verify frozen purpose entry names frozen exact Model
→ ACT-005 CredentialAdminService.inspect(exact credential ref)
→ compare credential.providerId with frozen Provider descriptor providerId
→ compare requested capability ⊆ frozen Model capability ⊆ Provider descriptor
→ CTR-ITEM-06-005 resolveForUse(frozen Model entry)
→ CTR-ITEM-06-006 full-descriptor attachment use lease
→ immutable ModelResolutionReceiptV1
→ ACT-010 / ITEM-04 atomically rechecks recordGuard at dispatch fence
→ only after fence: credential authorize + Host/provider dispatch
```

Purpose pre-read只生成freeze input，不是truth。bind/clear/update/delete在pre-read与freeze之间发生时，freeze只能提交完整current set或失败；禁止分别freeze两个row、静默重读或选择另一Model。

## 4. 技术逻辑

本节是关闭 `BLOCK-03-008-02/03/04` 的唯一候选；未accepted到`contract.md`前不得实现。

### 4.1 待上收的Input与capability requirement

```ts
export interface ModelCapabilityRequirementV1 {
  readonly schemaVersion: 1;
  readonly input: readonly ("text" | "image")[];
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoning: "none" | "optional" | "required";
  readonly minInputTokens?: number;
  readonly minOutputTokens?: number;
  readonly options: Readonly<{
    readonly temperature?: number;
    readonly topP?: number;
    readonly stopSequenceCount?: number;
    readonly maxStopSequenceUtf8Bytes?: number;
    readonly seed: boolean;
    readonly toolChoice?: "auto" | "none" | "required" | "exact_tool";
    readonly parallelToolCalls: boolean;
    readonly reasoningEffort?: "minimal" | "low" | "medium" | "high" | "xhigh";
  }>;
}

export interface ResolveModelInputV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly selection:
    | Readonly<{ kind: "exact"; modelRef: ExactRef<"model"> }>
    | Readonly<{ kind: "purpose"; purpose: string }>;
  readonly requiredCapabilities: ModelCapabilityRequirementV1;
  readonly idempotencyKey: string;
}
```

所有input必须是plain closed own-enumerable data graph；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/显式`undefined`/cycle/nonfinite/unsafe integer。public不接受owner、providerId、credentialRef、adapter descriptor、capability digest/proof、attachment或callback。

Bounds：purpose沿用CTR-003（1～64 UTF-8 bytes/stable-id）；input按`text,image`固定顺序、无重复、数量1..2；tokens为integer 1..2147483647；temperature 0..2；topP 0..1；stop两个字段同时存在且为positive safe integer；key沿用CTR-006 safe key 1～256 bytes；digest为lowercase SHA-256。

语义：boolean `true`表示必须支持，`false`表示本次不要求；`reasoning=none`不要求reasoning，`optional|required`要求Model相应支持；input是所需集合；min token不得超过Model maxima；option value必须落在Model声明range/set/limit。缺省option表示不要求，不用Provider默认补齐。

### 4.2 Receipt、use lease与唯一truth

```ts
export interface ModelResolutionReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"model-resolution-receipt">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly source: "exact" | "purpose_binding";
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly providerModelName: string;
  readonly capabilityRequirementDigest: `sha256:${string}`;
  readonly capabilityProofDigest: `sha256:${string}`;
  readonly capabilityFingerprint: `sha256:${string}`;
  readonly frozenBundleRef: ExactRef<"frozen-resource-bundle">;
  readonly frozenBundleReceiptDigest: `sha256:${string}`;
  readonly purposeBinding?: Readonly<{
    readonly purpose: string;
    readonly catalogRef: ExactRef<"model">;
    readonly catalogFingerprint: `sha256:${string}`;
    readonly bindingFingerprint: `sha256:${string}`;
  }>;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ModelResolutionUseLeaseV1 {
  readonly receipt: ModelResolutionReceiptV1;
  readonly modelRecordGuardDigest: `sha256:${string}`;
  readonly providerAttachmentLeaseDigest: `sha256:${string}`;
  readonly providerAdapter: ProviderAdapter; // process-local only; never encoded
  readonly decisionDigest: `sha256:${string}`;
}

export interface ModelResolutionService {
  resolve(input: ResolveModelInputV1): Promise<ModelResolutionReceiptV1>;
  resolveForDispatch(input: Readonly<{
    resolutionRef: ExactRef<"model-resolution-receipt">;
    expectedReceiptDigest: `sha256:${string}`;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
  }>): Promise<ModelResolutionUseLeaseV1>;
}
```

`ref`到唯一bundle truth的映射必须由`BLOCK-03-008-03`裁决；裁决前禁止第二row。`resolveForDispatch`仅供pre-fence application owner；Attempt已有fence时调用0并走ITEM-04 existing receipt/reconcile。Use lease不可持久化、编码、跨restart恢复或公开export。

Provider projection从accepted binding生成唯一CTR-006 descriptor：

```ts
{
  ref: binding.adapterRef,
  key: "provider-adapter",
  version: binding.descriptor.semanticVersion,
  fingerprint: binding.descriptor.implementationFingerprint,
}
```

`descriptorDigest`仍重算完整Provider descriptor；CTR-006 descriptor只定位process callback，不替代durable descriptor/capability truth。attach/resolve/detach全部委托同一Runtime registry。

### 4.3 Canonical preimage ownership

本任务只拥有以下model-specific preimage；bundle/guard/lease全部复用ITEM-06，不复制：

```text
capabilityRequirementDigest = SHA256(
  UTF8("prologue-model-capability-requirement-v1\0")
  || FRAME(fixedCanonicalRequirementBytes)
)

resolutionReceiptDigest = SHA256(
  UTF8("prologue-model-resolution-receipt-v1\0")
  || FRAME(canonicalExactRefBytes(ref, "model-resolution-receipt"))
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(operationRef ? canonicalExactRefBytes(operationRef, "operation") : EMPTY)
  || FRAME(UTF8(source))
  || FRAME(canonicalExactRefBytes(modelRef, "model"))
  || FRAME(UTF8(modelFingerprint))
  || FRAME(UTF8(providerId))
  || FRAME(canonicalExactRefBytes(credentialRef, "credential"))
  || FRAME(canonicalExactRefBytes(adapterRef, "provider-adapter"))
  || FRAME(UTF8(adapterDescriptorDigest))
  || FRAME(UTF8(providerModelName))
  || FRAME(UTF8(capabilityRequirementDigest))
  || FRAME(UTF8(capabilityProofDigest))
  || FRAME(UTF8(capabilityFingerprint))
  || FRAME(canonicalExactRefBytes(frozenBundleRef, "frozen-resource-bundle"))
  || FRAME(UTF8(frozenBundleReceiptDigest))
  || FRAME(purposeBinding ? fixedCanonicalPurposeBindingBytes : EMPTY)
)
```

ref生成规则仍被BLOCK-03-008-03阻塞；未裁决不得伪造literal digest。SHA只调用ITEM-02 helper；不用`localeCompare`、object insertion order、`toJSON`、Clock、random、path或callback identity。

## 5. Contract

### 5.1 Resolve固定顺序

1. closed-validate完整input；失败`MODEL_INPUT_INVALID`，全部调用0。
2. accepted scope truth验证session/operation/owner；deny时catalog/freeze/credential/attachment调用0。
3. exact调用`get(modelRef)`一次；purpose调用`getPurposeBinding(purpose)`、`get(binding.modelRef)`各一次。不list/iterate/fallback。
4. exact freeze一个Model row；purpose在一次same-kind bundle中freeze singleton+Model两个row。
5. 只消费frozen snapshots；purpose重新证明frozen singleton唯一映射frozen Model，不能使用pre-read binding。
6. 验证Model enabled、fingerprint、Provider binding ref/descriptor/digest/providerId。
7. `CredentialAdminService.inspect`一次；必须ready且providerId exact相同。本任务不authorize。
8. 验证requirement；失败`MODEL_CAPABILITY_MISMATCH`且attachment调用0。
9. `resolveForUse`/Provider projection一次，取得current-row guard、ITEM-12 proof和full-descriptor attachment lease；snapshot不得换latest。
10. 复验decision与步骤5～8一致，构造detached/deep-frozen receipt；callback/lease不进入receipt。

任何失败都不自动重读/retry。same key replay只从accepted durable truth返回原值。

### 5.2 Error优先级（必须上收）

当前union缺scope deny与attachment missing。最小Contract revision必须接受以下表或提供同等唯一表；执行者不能先决定：

| 顺序 | condition | code | 后续调用 |
|---:|---|---|---|
| 1 | malformed input/ref/key | `MODEL_INPUT_INVALID` | 全部0 |
| 2 | scope absent/foreign/mismatch | `MODEL_RESOLUTION_DENIED`（新增） | catalog及以后0 |
| 3 | purpose absent/cleared/non-unique/corrupt | `MODEL_RESOLUTION_AMBIGUOUS` | freeze及以后0 |
| 4 | Model absent/stale/tombstone、freeze guard drift | `MODEL_REF_STALE` | credential/attachment 0 |
| 5 | disabled/revoke-policy deny | `MODEL_RESOLUTION_DENIED` | credential/attachment 0 |
| 6 | Model/provider binding digest drift | `ATTACHMENT_MISMATCH` | credential/attachment 0 |
| 7 | Credential absent / reauth / nonready | `CREDENTIAL_NOT_FOUND` / `REAUTH_REQUIRED` / `CREDENTIAL_UNAVAILABLE` | attachment 0 |
| 8 | Credential provider mismatch | `ATTACHMENT_MISMATCH` | attachment 0 |
| 9 | model capability不足 | `MODEL_CAPABILITY_MISMATCH` | attachment 0 |
| 10 | ITEM-12 capability deny | `MODEL_RESOLUTION_DENIED` | attachment 0 |
| 11 | callback未reattach | `ATTACHMENT_MISSING`（加入Model union） | dispatch 0 |
| 12 | descriptor/version/fingerprint drift | `ATTACHMENT_MISMATCH` | dispatch 0 |
| 13 | Store/Clock/corrupt source | accepted Host/Admin safe error | dispatch 0 |

错误由ITEM-03唯一factory投影；message=code、stack/raw cause不公开。error/log/event不得含owner、purpose catalog正文、Model definition、credential label/secret/token、descriptor fingerprint、callback、endpoint/header、prompt/body或path。cross-owner与absent同形。

### 5.3 Pre-dispatch

ACT-010必须用`resolutionRef + receiptDigest`调用`resolveForDispatch`，再把`decisionDigest + modelRecordGuard`交给ITEM-04 `beginAttempt`。fence同事务复验guard成功后才可使用held callback并authorize Credential；guard drift时fence/authorize/provider均0。已有fence时不重新resolve/reattach/authorize/execute。

## 6. 行为与边界

- same key/same input返回byte-equivalent原receipt，catalog/Clock/Credential/attachment调用0；same key/different input在这些调用前`IDEMPOTENCY_CONFLICT`；A→B→A各回到原key事实。
- bundle commit response loss只读取ITEM-06原row，不新建ITEM-03 ledger、不重采`issuedAtMs`。
- purpose/model mutation先赢则freeze guard drift，freeze先赢则receipt保持old exact set；禁止mixed epoch。
- Model preserve-delete在fence前赢：old live guard失败，重新resolve后以tombstone guard继续old snapshot；fence先赢：已有Attempt truth不改写。
- Credential mutation先赢则inspect得到new state/stale；inspect先赢仍不能冻结secret授权，ACT-010 authorize exact ref必须再次拒绝stale/nonready。
- attachment lease先赢则当前pre-dispatch call持有old callback；detach先赢则missing/mismatch。禁止第二callback map。
- use decision后Model mutation先赢则fence guard drift、零dispatch；fence先赢才可dispatch。
- input/freeze commit前崩溃可用原命令重做；commit response loss按原key读row；bundle后/receipt前崩溃必须从唯一bundle重建同receipt，否则保持blocked。
- restart registry为空：bundle可inspect，full-descriptor reattach前`ATTACHMENT_MISSING`；lease后/fence前崩溃丢lease且零dispatch；fence后崩溃只由ITEM-04 existing receipt/unknown/reconcile，绝不自动重放Provider。
- 本任务无timer/signal；取消不能回滚已提交bundle或伪称detach。

禁止JS mutex、process Map、逐row freeze、last-writer-wins、caller boolean、sleep/retry或“二者皆可”race断言。

## 7. 验收

### 7.1 FX-ITEM-03-024 target schema（待Plan接受）

```ts
interface ModelResolutionUseFixtureV1 {
  readonly schemaVersion: 1;
  readonly positiveCases: readonly Readonly<{
    caseId: string;
    selection: "exact" | "purpose";
    frozenResourceCount: 1 | 2;
    expectedModelRevision: number;
    expectedSource: "exact" | "purpose_binding";
    expectedCapabilityRequirementDigest: `sha256:${string}`;
    expectedReceiptDigest: `sha256:${string}`;
  }>[];
  readonly negativeCases: readonly Readonly<{
    caseId: string;
    trigger: "input-invalid" | "scope-denied" | "purpose-absent" |
      "purpose-cleared" | "purpose-drift" | "model-stale" | "model-disabled" |
      "binding-digest-drift" | "credential-missing" | "credential-reauth" |
      "credential-unavailable" | "credential-provider-mismatch" |
      "capability-input" | "capability-option" | "capability-token" |
      "capability-policy-denied" | "attachment-missing" | "attachment-mismatch";
    expectedCode: string;
    expectedFreezeCalls: 0 | 1;
    expectedCredentialCalls: 0 | 1;
    expectedAttachmentCalls: 0 | 1;
    expectedDispatchCalls: 0;
  }>[];
  readonly recoveryCases: readonly Readonly<{
    caseId: string;
    point: "bundle-commit-response-loss" | "receipt-response-loss" |
      "restart-before-reattach" | "crash-after-fence";
    expectedProviderReplay: 0;
    expectedCode?: "ATTACHMENT_MISSING" | "RECONCILIATION_REQUIRED";
  }>[];
  readonly concurrencyCases: readonly Readonly<{
    caseId: string;
    race: "purpose-vs-freeze" | "model-update-vs-freeze" |
      "model-delete-vs-fence" | "credential-replace-vs-inspect" |
      "credential-delete-vs-authorize" | "attachment-detach-vs-lease";
    winner: "left" | "right";
    expectedResolution: "READY" | "MODEL_REF_STALE" | "MODEL_RESOLUTION_DENIED" |
      "CREDENTIAL_UNAVAILABLE" | "ATTACHMENT_MISSING";
    expectedFenceWrites: 0 | 1;
    expectedProviderCalls: 0 | 1;
  }>[];
}
```

fixture必须恰好4 positive、18 negative、4 recovery、12 concurrency rows（六类race各两个winner），caseId全局唯一。literal digest由test author用独立Node `crypto`离线计算后写死；test运行时不得调用production digest helper生成expected。fixture不得含secret、credential label、callback、raw owner、endpoint/header、prompt/body、path或真实Host token。

### 7.2 focused matrix

| Case | 必须证明 |
|---|---|
| `CASE-01/02` | exact为1-row；purpose为同bundle 2-row且frozen binding唯一映射frozen Model |
| `CASE-03` | capability exact boundary通过，任一单位越界稳定mismatch |
| `CASE-04` | malformed/extra/proxy/undefined pre-I/O拒绝 |
| `CASE-05` | purpose absent/cleared/drift不list、不fallback、不任选 |
| `CASE-06` | stale/disabled/binding drift按第5.2节且后续调用0 |
| `CASE-07` | Credential四态/provider mismatch，authorize/attachment/dispatch 0 |
| `CASE-08` | attachment missing/mismatch/restart/reattach使用full descriptor且无第二registry |
| `CASE-09` | same/different/A→B→A无第二row或重复read |
| `CASE-10` | bundle/receipt response loss从唯一truth byte-equivalent恢复 |
| `CASE-11` | 六类race两个winner的call count/结果逐格固定 |
| `CASE-12` | decision与fence间mutation使旧guard零fence/authorize/provider |
| `CASE-13` | crash前后fence：前者零dispatch，后者provider replay 0 |
| `CASE-14` | 删除scope/freeze/provider/capability/descriptor/guard check或交换错误顺序时suite失败 |
| `CASE-15` | source scan无Map/mutex/latest/authorizeUse/network/secret/Date/random/raw error |

### 7.3 Exact文件边界与direct commands

#### 7.3.1 产品实现allowlist（BLOCK-07关闭后才生效）

- `packages/sdk/src/model/domain/resolution.ts` (`create_or_modify`)
- `packages/sdk/src/model/application/resolve-model.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/model-resolution-use-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-03/model-resolution.test.ts` (`create_or_modify`)

永久deny：ACT-001/005/007全部predecessor文件与tests；ITEM-02/04/06/10/12 source；Rust/Tauri/ACL/Host；public/testing exports、API Report、examples、migration/consumer、其他fixture；第二ExactRef/OwnerScope/SHA/error/frozen row/ledger/registry/Policy/fence；Map/mutex/latest/Date/random/environment/path/direct invoke。缺seam即contract review，不扩大allowlist。

全部命令`cwd=/Users/yijunwang/code/prologue`、expected exit0：

Node closed-fixture/zero-drift，timeout 60s：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-resolution-use-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',4],['negativeCases',18],['recoveryCases',4],['concurrencyCases',12]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/secret|authorization|bearer|callback|prompt|responseBody|rawOwner|endpoint|\/Users\//i.test(JSON.stringify(x)))process.exit(1);"]
```

Vitest，timeout 180s：

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/model-resolution.test.ts"]
```

ES2024/NodeNext strict TS，timeout 180s：

```json
["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/resolution.ts","packages/sdk/src/model/application/resolve-model.ts","packages/sdk/test/item-03/model-resolution.test.ts"]
```

allowlist whitespace，timeout 60s：

```json
["git","diff","--check","--","packages/sdk/src/model/domain/resolution.ts","packages/sdk/src/model/application/resolve-model.ts","packages/sdk/test/fixtures/item-03/model-resolution-use-v1.json","packages/sdk/test/item-03/model-resolution.test.ts"]
```

Plan接受后必须给四条命令分配focused validation IDs；aggregate VAL-ITEM-03-002只在ACT-005/007/008全部accepted后运行，不能代替独立门。

## 8. 失败与恢复

只有同时满足以下条件才可关闭：

1. 第0节七个blocker由其唯一owner关闭；Contract/Behavior/Plan/README与本页无签名、错误、owner、fixture、argv漂移。
2. 四个allowlist文件是全部产品diff；denylist零修改，未新增dependency/export/Host command/registry/ledger。
3. 第7.2节全部自动化通过；四个focused命令exit0，mutation kill能杀死每个关键guard。
4. exact/purpose分别证明1-row/2-row同一freeze boundary；same key异input pre-read conflict；response loss/restart回原receipt。
5. capability、Credential match、full descriptor、reattach/use lease、record guard与fence的call count逐失败分支exact。
6. receipt/error/log无secret、callback/token、owner原文、endpoint/header、prompt/body、raw cause/path；lease无codec/serialization/export。
7. Mock/production同validator/preimage/error/state；Mock不声称真实Host安全或atomic fence。
8. ACT-010只得到immutable receipt与accepted predispatch seam；它必须在fence后才authorize Credential/dispatch。

若实现需要改变public/port Contract、preimage、错误优先级、scope、owner、freeze/lease/fence状态机或allowlist，立即停止；报告exact symbol、source Contract、失败case、唯一owner和最小修订，不得由执行者修改相邻Item继续。

## 9. 开工顺序

1. ITEM-06、ITEM-12、ITEM-04/10关闭 `BLOCK-03-008-01/05/06`。
2. ITEM-03关闭 `BLOCK-03-008-02/03/04/07`，同步Contract/Behavior/Plan/README与受影响WO-ITEM-03-001。
3. Sol复审accepted source与第3～8节byte-equivalent，再把设计状态改为`ready`。
4. 等WO-ITEM-03-001/005/007/06-005真实实现accepted后，执行状态才改`ready`。
5. 执行者只改四个allowlist文件并运行四个focused命令；任何漂移按第9节停止。
