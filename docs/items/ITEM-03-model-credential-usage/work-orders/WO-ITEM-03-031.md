# WO-ITEM-03-031 Provider Usage terminal source + bundle-backed receipt correction

> 冻结 029 最后一份 Usage source：canonical finished artifact + exact Session/Operation/Attempt + bundle-backed Resolution + frozen Model pricing + 同一 Host Clock → 唯一 Usage owner commit。它不做 029 composition 或 Operation settle。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-03` / `ACT-ITEM-03-031` / `CTR-ITEM-03-087` / `BEH-ITEM-03-052` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review及定点correction review最终 `Blocker/P1/P2 = 0/0/0` |
| 前置关闭依据 | `WO-ITEM-04-026`已`done/accepted`，真实031 consumer `applied→replayed→new-key no_change`通过 |
| 设计验收 | 030前置已关闭，fresh A级设计review最终`Blocker/P1/P2=0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 ModelCall production composition predecessor` |
| 已完成前置 | `WO-ITEM-03-013-A/B/C/D/E/I`、`WO-ITEM-03-027/028`、`WO-ITEM-04-004-AT`均`done/accepted`；Host `ClockPort`与Atomic Store已accepted |
| 直接前置 | `WO-ITEM-03-030 done/accepted`（消费唯一 `ProviderArtifactFinishedV1` validator/type） |
| 迁移分类 | `全新实现 + accepted Contract correction`；vendor copy=`0` |
| 风险 / 完成等级 | `A`：durable schema、identity、Clock、pricing、response loss、跨模块terminal binding；目标`internal_implemented` + production组合证据 |
| 实现证据 | focused `8 files / 119 tests`；strict、architecture、API baseline、docs、diff通过；11-file allowlist exact |

## 1. 功能与目标

完成后，029不再用attempt-only DTO补猜Usage：source只接收显式current exact Session/Operation/Attempt、030已验证finished artifact、027 `prepareUse`的receipt+frozen Model，并从注入的Host Clock采样一次；它生成canonical token observation、冻结pricing、schema 2 Usage receipt并由013唯一Store CAS提交。返回的`terminalFingerprint`必为artifact fingerprint，供029原样传给Operation settle；Operation仍由ITEM-04验证Store中的`{ref,receiptDigest}`。

非目标：不改029/030状态或实现；不调用Operation settle；不读current Model、bundle repository或latest Attempt；不增加Tokenizer、Usage list/budget/public facade；不创建第二ledger/cache/Clock/pricing owner；不激活Runtime/public。

2026-08-25 scoped检查accepted 030：`model/core/index.ts`实际named export为`createProviderArtifactDecoderV1`与`validateProviderArtifactFinishedV1`及`ProviderArtifactFinishedV1`；FX-071顶层exact为`header,literal,drift,sensitiveMarkers`，header=`provider_artifact_fixture/1/FX-ITEM-03-071/CTR-ITEM-03-086/designRevision 3`。031只消费finished validator/type及usage/identity字段，不消费071作为运行时输入；FX-070保持独立fixture。foreign predecessor已关闭，本页只等待主Session最终验收。

## 2. 必要背景与系统边界

013-B/E的schema 1仍要求`ExactRef<"model-resolution-receipt">`，但accepted ACT-008/027明确：Resolution只有durable `frozen-resource-bundle`，内存receipt不落第二ledger。该字段无法被production合法构造，不能用伪ref、Map或attempt lookup保留。

本WO原子替换未公开、未production composed的Usage durable surface为schema/codec `2`：删除`resolutionRef`，改绑`resolutionReceiptDigest + frozenBundleRef + frozenBundleReceiptDigest`，并保留exact model/provider/adapter identity。函数/类型改为`*V2`，不留V1 shim或双读；旧schema/codec 1 row稳定`STORAGE_CORRUPT`。process-local provider callback/object identity、`runtimeInstanceId`、attachment receipt/use token与完整Model不得进入receipt；Provider durable identity只来自validated frozen binding。`usage-receipt` ref identity及Store kind/codec id不变，故一个Attempt仍只有一个immutable row。当前没有可发布的schema 1 producer/consumer，故不做数据迁移；若发现真实生产row，停止并补migration WO。

## 3. 架构位置与调用链

```text
030 validateProviderArtifactFinishedV1
+ 027 parseModelResolutionReceipt + trusted frozenModel
+ exact current sessionRef/operationRef/attemptRef
→ provider usage → canonical TokenUsageObservationV1
→ frozenModel.pricing → FrozenUsagePricingV1（可缺）
→ same Usage Store inspect(exact deterministic ref)
   ├─ present + stable facts相同 → replay，Clock/commit=0
   └─ absent → Host Clock.now一次 → prepareUsageReceiptV2 → persist(CAS revision 0)
                 └─ uncertain/conflict → exact inspect一次；只接受同stable facts winner
→ UsageReceiptV2
future 029 → Operation settle(ref,digest, terminalFingerprint=artifactFingerprint)
```

Usage Domain/Application不import Host或Session实现；`model/adapters/provider-usage-terminal.ts`是artifact/Resolution/Clock anti-corruption boundary。它从`model/core/index.ts`消费030/027唯一validators/types，从`kernel/clock.ts`消费accepted Clock validator，从Usage Application消费commit/inspect。Operation production combination只在test中经`session/core/index.ts` public internal seam装配。

## 4. 技术逻辑

`model/domain/usage.ts`原子提供：

```ts
createTokenUsageObservationV1(input: unknown): TokenUsageObservationV1
prepareFrozenUsagePricingV1(input: unknown): FrozenUsagePricingV1
computeUsageReceiptRefV1(input: unknown): ExactRef<"usage-receipt">
computeUsageTerminalSourceIdentityV1(input: unknown): UsageTerminalSourceIdentityV1
prepareUsageReceiptV2(input: unknown): UsageReceiptV2
validateUsageReceiptV2(input: unknown): UsageReceiptV2
```

以上`unknown`只表示trust-boundary实现签名，command graph并不开放。exact inputs/outputs冻结为：

```ts
type CreateTokenUsageObservationInputV1 =
  | Readonly<{schemaVersion:1; provenance:"reported"; inputTokens:number; outputTokens:number}>
  | Readonly<{schemaVersion:1; provenance:"estimated"; inputTokens:number; outputTokens:number;
      estimateRuleVersion:string; estimatorFingerprint:`sha256:${string}`}>
  | Readonly<{schemaVersion:1; provenance:"unknown"; inputTokens:null; outputTokens:null;
      reasonCode:TokenUsageUnknownReason}>;

type PrepareFrozenUsagePricingInputV1 = Readonly<{schemaVersion:1; currency:"USD";
  inputUsdMicrosPerMillion:number; outputUsdMicrosPerMillion:number; priceVersion:string}>;
type ComputeUsageReceiptRefInputV1 = Readonly<{schemaVersion:1;
  operationRef:ExactRef<"operation">; attemptRef:ExactRef<"attempt">}>;

type UsageReceiptResolutionBindingV2 = Readonly<{resolutionReceiptDigest:`sha256:${string}`;
  frozenBundleRef:ExactRef<"frozen-resource-bundle">; frozenBundleReceiptDigest:`sha256:${string}`;
  modelRef:ExactRef<"model">; modelFingerprint:`sha256:${string}`; providerId:string;
  adapterRef:ExactRef<"provider-adapter">; adapterDescriptorDigest:`sha256:${string}`}>;
type PrepareUsageReceiptInputV2 = Readonly<{schemaVersion:2; tokenUsage:TokenUsageObservationV1;
  operationRef:ExactRef<"operation">; attemptRef:ExactRef<"attempt">;
  terminalFingerprint:`sha256:${string}`; resolution:UsageReceiptResolutionBindingV2;
  recordedAtMs:number; recordedMonotonicMs:number; clockFingerprint:string;
  pricing?:FrozenUsagePricingV1}>;
```

每个variant/root只允许所列own enumerable data keys：estimated/unknown独有键在其它variant必须absent；pricing optional key必须absent或present合法值，不能present undefined。`createTokenUsageObservationV1`返回对应`TokenUsageObservationV1`，exact output keys为各input variant原键再唯一新增`observationDigest`。`prepareFrozenUsagePricingV1`返回exact `FrozenUsagePricingV1={currency,inputUsdMicrosPerMillion,outputUsdMicrosPerMillion,priceVersion,pricingSnapshotDigest}`：command的`schemaVersion`不进入值对象，digest是唯一derived output。`computeUsageReceiptRefV1`只返回exact `{kind:"usage-receipt",id,revision:1}`。`prepareUsageReceiptV2`只接上列source facts，计算ref/cost/receiptDigest并返回`UsageReceiptV2`；它**不**接收ref、cost、receiptDigest、idempotencyKey、sourceDigest或Clock object。`validateUsageReceiptV2`直接接收`UsageReceiptV2`完整graph：required keys为该interface除`pricing`外全部keys，唯一optional own key为`pricing`，重算并fresh-copy/freeze后返回同type；无wrapper/source/key。

`createTokenUsageObservationV1`自己计算013-I既有六FRAME digest；caller不能提交digest。terminal adapter映射规则唯一为：lane absent→unknown/`provider_missing`；present但任一count为null或provenance=`unknown`→unknown/`provider_partial`且两个count均null；reported+双count→reported；estimated+双count→estimated，`estimateRuleVersion="provider-adapter-estimate-v1"`、`estimatorFingerprint=resolution.adapterDescriptorDigest`。不把unknown填0，也不把artifact `usageDigest`冒充estimator identity；artifact fingerprint另行绑定完整lane。

`prepareFrozenUsagePricingV1`只接受frozen Model pricing四键并按既有`prologue-model-usage-pricing-v1`公式生成`pricingSnapshotDigest`。source不接受caller pricing；Model无pricing时receipt省略pricing、cost=`price_unavailable`。输入中的frozen Model必须直接来自027 accepted `prepareUse`；boundary只closed-copy exact `ModelSnapshot` keys、把其中definition交给ACT-007 `parseModelDefinition`，不得把flat snapshot错误地再次交给catalog projector或重算catalog fingerprint。Model更新或价格漂移后仍使用bundle frozen Model；任何receipt/frozenModel ref、fingerprint、provider、adapter或descriptor digest不一致在Clock/Store前`RECONCILIATION_REQUIRED`。

`UsageReceiptV2` exact为：

```ts
interface UsageReceiptV2 {
  readonly schemaVersion: 2;
  readonly ref: ExactRef<"usage-receipt">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly resolutionReceiptDigest: `sha256:${string}`;
  readonly frozenBundleRef: ExactRef<"frozen-resource-bundle">;
  readonly frozenBundleReceiptDigest: `sha256:${string}`;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly tokenUsage: TokenUsageObservationV1;
  readonly pricing?: FrozenUsagePricingV1;
  readonly cost: UsageCostV1;
  readonly recordedAtMs: number;
  readonly recordedMonotonicMs: number;
  readonly clockFingerprint: string;
  readonly receiptDigest: `sha256:${string}`;
}
```

字节语义只有这一份：`U32BE(n)`为0..`0xffffffff`的4-byte unsigned big-endian；`FRAME(B)=U32BE(B.byteLength)||B`；`EMPTY`是零字节payload，因此缺省槽编码为`FRAME(EMPTY)`；text/decimal均UTF-8且decimal只用canonical base-10；每个ref槽只调用accepted `canonicalExactRefBytes(ref,expectedKind)`一次并在外层包一个`FRAME`，不得JSON stringify、二次separator或裸`kind/id/revision`。

ref继续使用既有唯一tag，exact为：

```text
usageIdentityHex = SHA256_HEX(
  UTF8("prologue-model-usage-identity-v1\0")
  || FRAME(REF(operationRef,"operation"))
  || FRAME(REF(attemptRef,"attempt")))
ref = {kind:"usage-receipt",id:"usage-receipt:"+usageIdentityHex,revision:1}
```

terminal source durable idempotency identity只有唯一tag `prologue-model-usage-terminal-source-v1\0`：

```text
PRICING(P?) =
  FRAME(P ? UTF8(P.currency) : EMPTY)
  || FRAME(P ? UTF8(decimal(P.inputUsdMicrosPerMillion)) : EMPTY)
  || FRAME(P ? UTF8(decimal(P.outputUsdMicrosPerMillion)) : EMPTY)
  || FRAME(P ? UTF8(P.priceVersion) : EMPTY)
  || FRAME(P ? UTF8(P.pricingSnapshotDigest) : EMPTY)

sourceDigest = SHA256(
  UTF8("prologue-model-usage-terminal-source-v1\0")
  || FRAME(REF(sessionRef,"session"))
  || FRAME(REF(operationRef,"operation"))
  || FRAME(REF(attemptRef,"attempt"))
  || FRAME(UTF8(artifact.artifactFingerprint))
  || FRAME(UTF8(resolution.receipt.receiptDigest))
  || FRAME(REF(resolution.receipt.frozenBundleRef,"frozen-resource-bundle"))
  || FRAME(UTF8(resolution.receipt.frozenBundleReceiptDigest))
  || FRAME(REF(resolution.receipt.modelRef,"model"))
  || FRAME(UTF8(resolution.receipt.modelFingerprint))
  || FRAME(UTF8(resolution.receipt.providerId))
  || FRAME(REF(resolution.receipt.adapterRef,"provider-adapter"))
  || FRAME(UTF8(resolution.receipt.adapterDescriptorDigest))
  || FRAME(UTF8(tokenUsage.observationDigest))
  || PRICING(pricing))
idempotencyKey = "usage-terminal:" + sourceDigest.slice(7)
```

该公式只由Usage Domain `computeUsageTerminalSourceIdentityV1`实现；input exact required keys=`schemaVersion,sessionRef,operationRef,attemptRef,terminalFingerprint,resolutionReceiptDigest,frozenBundleRef,frozenBundleReceiptDigest,modelRef,modelFingerprint,providerId,adapterRef,adapterDescriptorDigest,observationDigest`，唯一optional own key=`pricing`且类型为`FrozenUsagePricingV1`；`schemaVersion=1`。output exact frozen=`{schemaVersion:1,sourceDigest,idempotencyKey}`。adapter只投影validated facts调用一次，不私自复制tag/FRAME。

receipt digest的唯一tag为`prologue-model-usage-receipt-v2\0`，exact preimage为：

```text
SHA256(TAG
  || FRAME(REF(ref,"usage-receipt"))
  || FRAME(REF(operationRef,"operation"))
  || FRAME(REF(attemptRef,"attempt"))
  || FRAME(UTF8(terminalFingerprint))
  || FRAME(UTF8(resolutionReceiptDigest))
  || FRAME(REF(frozenBundleRef,"frozen-resource-bundle"))
  || FRAME(UTF8(frozenBundleReceiptDigest))
  || FRAME(REF(modelRef,"model"))
  || FRAME(UTF8(modelFingerprint))
  || FRAME(UTF8(providerId))
  || FRAME(REF(adapterRef,"provider-adapter"))
  || FRAME(UTF8(adapterDescriptorDigest))
  || FRAME(UTF8(tokenUsage.observationDigest))
  || PRICING(pricing)
  || FRAME(canonicalCostBytes(cost))
  || FRAME(UTF8(decimal(recordedAtMs)))
  || FRAME(UTF8(decimal(recordedMonotonicMs)))
  || FRAME(UTF8(clockFingerprint)))
```

`canonicalCostBytes`逐字复用013-B七个内部FRAME；不存在pricing时`PRICING`必须产生五个`FRAME(EMPTY)`，不能缩成一个EMPTY、null、缺帧或只写digest。`validateUsageReceiptV2`重算ref、observation/pricing/cost/receipt digest并fresh freeze；Store persist/get/inspect都调用它。

Repository/Application exact commands只有：

```ts
type UsageReceiptPersistInputV2 = Readonly<{schemaVersion:1; receipt:UsageReceiptV2;
  idempotencyKey:string}>;
type UsageReceiptReadInputV2 = Readonly<{schemaVersion:1; ref:ExactRef<"usage-receipt">}>;
type UsageReceiptInspectResultV2 =
  | Readonly<{state:"absent"}>
  | Readonly<{state:"present"; receipt:UsageReceiptV2}>;
interface UsageReceiptRepositoryV2 {
  persist(input:UsageReceiptPersistInputV2):Promise<UsageReceiptV2>;
  get(input:UsageReceiptReadInputV2):Promise<UsageReceiptV2>;
  inspect(input:UsageReceiptReadInputV2):Promise<UsageReceiptInspectResultV2>;
}
type BindUsageReceiptStoreInputV2 = Readonly<{schemaVersion:1;
  store:Readonly<{get:AtomicStorePort["get"]; commit:AtomicStorePort["commit"]}>;
  owner:OwnerScope}>;
type UsageReceiptCommitApplicationV2 = Readonly<{
  commit(input:UsageReceiptPersistInputV2):Promise<UsageReceiptV2>;
  get(input:UsageReceiptReadInputV2):Promise<UsageReceiptV2>;
  inspect(input:UsageReceiptReadInputV2):Promise<UsageReceiptInspectResultV2>;
}>;
bindUsageReceiptStoreV2(input:unknown):UsageReceiptRepositoryV2;
bindUsageReceiptCommitV2(input:unknown):UsageReceiptCommitApplicationV2;
```

`BindUsageReceiptStoreInputV2`是factory runtime closed shape；这里的`AtomicStorePort["get"|"commit"]`只引用accepted foreign方法签名，不授权import Host implementation。store对象必须有own-data function `get/commit`，允许accepted Atomic Store的其它own methods但只各捕获前两者一次；owner必须是exact `OwnerScope={appId,ownerSubjectId}`。`bindUsageReceiptStoreV2` output exact=`UsageReceiptRepositoryV2`。`bindUsageReceiptCommitV2` factory input逐字复用`BindUsageReceiptStoreInputV2`，内部恰好bind一次V2 Store并捕获其三方法，output exact frozen=`UsageReceiptCommitApplicationV2`即`{commit,get,inspect}`；三方法requests/outputs逐字等于上列persist/read/inspect类型，commit只接`{schemaVersion:1,receipt,idempotencyKey}`，**不存在`source`或Clock字段**。terminal source是唯一Host Clock sampler，并用`prepareUsageReceiptV2`生成receipt；`computeUsageTerminalSourceIdentityV1`是唯一idempotency key owner；commit Application只validate receipt/key后调用repository.persist，不重算Clock/key/receipt source。

`UsageReceiptStoredRecordV2`逐键镜像V2 receipt（含pricing和wall/monotonic Clock），只把cost替换为accepted decimal `UsageCostStoredRecordV1`；不存sourceDigest/idempotencyKey。commands/bind request保持schemaVersion 1，receipt/stored codec为2，以保持ITEM-04 `usageReceipts.get({schemaVersion:1,ref})` seam。get miss=`USAGE_UNAVAILABLE`；inspect miss返回absent，present必先validate并返回fresh V2 receipt。persist先validate/decimal encode，再exact get，最后`expectedRevision=0`；pre-existing same digest replay、different digest conflict。**一旦调用Atomic Store commit，任何throw都由V2 Store重建safe `USAGE_UNAVAILABLE`并立即退出；V2 Store不得post-read、retry或按`REVISION_CONFLICT`自行判断winner。** 后继唯一post-inspect owner是terminal source。不更新/delete/list。

adapter surface：

```ts
type ProviderUsageTerminalCommitInputV1 = Readonly<{schemaVersion:1;
  artifact:ProviderArtifactFinishedV1; sessionRef:ExactRef<"session">;
  operationRef:ExactRef<"operation">; attemptRef:ExactRef<"attempt">;
  resolution:Readonly<{receipt:ModelResolutionReceiptV1; frozenModel:ModelSnapshot}>}>;
type CreateProviderUsageTerminalSourceInputV1 = Readonly<{schemaVersion:1;
  clock:Readonly<{now:ClockPort["now"]}>; usage:UsageReceiptCommitApplicationV2}>;
type ProviderUsageTerminalSourceV1 = Readonly<{
  commit(input:ProviderUsageTerminalCommitInputV1):Promise<UsageReceiptV2>}>;
createProviderUsageTerminalSourceV1(input:unknown):ProviderUsageTerminalSourceV1;
```

factory根exact只有`schemaVersion,clock,usage`；clock nested exact只有own enumerable data `{now}`，usage nested exact只有own enumerable data `{commit,get,inspect}`，extra也拒绝。构造时各恰好一次捕获四个function及original receiver；调用时用captured receiver+method，不重读、不bind/decorate/fallback，accessor/inherited/extra/Proxy/malformed依赖在任何method call前`MODEL_INPUT_INVALID`。source注入并捕获完整同一个real Usage Application，运行时只调用其中commit/inspect；get仍必须合法且被捕获，但不能把完整三方法对象原样交给Operation，因为accepted Operation dependency exact只允许`{get}`。

ref关系明确为：`artifact.identity.sessionRef === input.sessionRef === resolution.receipt.sessionRef`；`artifact.identity.operationRef === input.operationRef`；`artifact.identity.attemptRef === input.attemptRef`，三处均按kind+id+revision exact相等。`resolution.receipt.operationRef`必须present、id等于input operation id且`resolution revision <= input operation revision`；source不查latest，也不自行证明Attempt parent，input三ref必须来自029 accepted disposition-aware current pair，artifact exact equality把该producer关系带入本source。resolution/frozen Model的model/provider/adapter/bundle关系仍按上节核对。`terminalFingerprint=artifact.artifactFingerprint`，idempotency key只按上列唯一source preimage生成，caller没有key字段。

## 5. Contract

### CTR-ITEM-03-087

本 Contract 的唯一 executable surface、exact command input/output、schema 2 receipt、U32BE/FRAME identity、Store/source owner 与跨模块关系由§4冻结；实现不得另选 DTO、digest preimage、Clock/Store owner或错误投影。

- **Surface：** Usage Domain V2 identity/receipt functions、`UsageReceiptRepositoryV2`、Store/commit Application与`createProviderUsageTerminalSourceV1`；均为ITEM-03 internal source，不激活public/Runtime。
- **输入 / 输出：** §4冻结的exact schema 1 commands消费030 finished artifact、current Session/Operation/Attempt、027 resolution+frozen Model与captured Host Clock，输出validated schema 2 immutable Usage receipt；commit唯一输入为`{schemaVersion:1,receipt,idempotencyKey}`。
- **稳定错误：** exact五码=`MODEL_INPUT_INVALID|STORAGE_CORRUPT|IDEMPOTENCY_CONFLICT|USAGE_UNAVAILABLE|RECONCILIATION_REQUIRED`，retry/recovery与foreign projection按§6；不得传播foreign message/context/cause。
- **Mock / 消费方：** `FX-ITEM-03-070`、真实Atomic Usage Store与真实Operation service组合；future 029是唯一production consumer。Map/Memory/第二Clock不能替代production证据。
- **版本：** Usage receipt/stored codec=`2`；Application/source command=`1`；旧codec 1 row=`STORAGE_CORRUPT`，无V1 shim或双读。

## 6. 行为与边界

纯验证完成后先inspect deterministic ref。present是已经`validateUsageReceiptV2`通过的receipt，只在全部stable source facts与重算cost相同时返回；比较明确忽略`recordedAtMs,recordedMonotonicMs,clockFingerprint,receiptDigest`四个由首次winner Clock派生的字段，否则`IDEMPOTENCY_CONFLICT`。absent才Clock.now一次并用`validateClockReading`，随后commit一次。Atomic commit一旦throw，V2 Store零post-read/零retry；terminal source作为唯一owner只inspect一次：validated present+same facts返回winner，validated present+different facts conflict；inspect throw `STORAGE_CORRUPT`时重建fresh同码；inspect throw任何其它Usage/foreign/unknown码或返回absent时`RECONCILIATION_REQUIRED`。不存在`present+corrupt`状态。禁止自动第二次commit。两个并发absent最多各采Clock/各commit一次，Atomic CAS只有一winner，loser只由source读回同facts winner；最终两个caller得到逐字段相同receipt。

五码由唯一Usage error factory重建；own keys exact为`name,message,stack,code,retry,recovery`，enumerable只`name,code,retry,recovery`，`name="ModelDomainError"`、`message===code`、stack=`undefined`且object frozen，无`cause/context`。policy exact为：`MODEL_INPUT_INVALID=never/fix_input`、`STORAGE_CORRUPT=never/manual_storage_repair`、`IDEMPOTENCY_CONFLICT=never/fix_input`、`USAGE_UNAVAILABLE=same_operation/reconcile`、`RECONCILIATION_REQUIRED=never/reconcile`。

foreign projection按阶段冻结：

| 阶段 / foreign结果 | Usage code | 调用边界 |
|---|---|---|
| factory/input closed decode、030 `PROVIDER_ARTIFACT_INVALID`或`PROVIDER_ARTIFACT_TOO_LARGE`、Resolution parser `MODEL_INPUT_INVALID`、frozen Model closed parse失败 | `MODEL_INPUT_INVALID` | inspect/Clock/commit=`0` |
| 030 validator `RECONCILIATION_REQUIRED`/未知throw、Resolution parser `RECONCILIATION_REQUIRED`/非input已知码/未知throw、valid graph间Session/ref/model/provider/adapter/bundle漂移 | `RECONCILIATION_REQUIRED` | inspect/Clock/commit=`0` |
| initial inspect `MODEL_INPUT_INVALID` | `MODEL_INPUT_INVALID` | Clock/commit=`0` |
| initial inspect `STORAGE_CORRUPT` | `STORAGE_CORRUPT` | Clock/commit=`0` |
| initial inspect `IDEMPOTENCY_CONFLICT`或其它自相矛盾Usage码 | `RECONCILIATION_REQUIRED` | Clock/commit=`0` |
| initial inspect `USAGE_UNAVAILABLE`、foreign storage unavailable或未知throw | `USAGE_UNAVAILABLE` | Clock/commit=`0` |
| Store absent后`clock.now` throw，或`validateClockReading`的`HOST_RESPONSE_INVALID|CLOCK_UNSAFE`/未知throw | `USAGE_UNAVAILABLE` | commit=`0` |
| `usage.commit`任何throw | 不直接成为最终错误；进入下述唯一post-inspect | commit恰好`1`，不retry |
| post-commit inspect validated present+same stable facts | 返回winner | 无第二commit |
| post-commit inspect validated present+different stable facts | `IDEMPOTENCY_CONFLICT` | 无第二commit |
| post-commit inspect throw `STORAGE_CORRUPT` | fresh `STORAGE_CORRUPT` | 无第二commit；inspect不会返回corrupt present |
| post-commit inspect absent，或throw `MODEL_INPUT_INVALID|USAGE_UNAVAILABLE|IDEMPOTENCY_CONFLICT|RECONCILIATION_REQUIRED`、foreign/未知 | fresh `RECONCILIATION_REQUIRED` | 无第二commit |

每次projection都忽略foreign message/stack/context/cause并构造全新frozen Usage error；error/log/fixture expected不得含正文、Tool arguments、reasoning、raw frame、secret/header/path、owner或完整Model。

Operation无change不回写Usage：same terminal再次调用source只会返回同receipt且Usage Clock/commit=0。随后若ITEM-04收到逐字段相同command/key与原pre-terminal refs，它返回`replayed`而不是`no_change`；只有caller改用首次`applied`返回的current refs、保持同terminal projection并提交新key时，owner才返回`no_change`。三种Operation disposition都不得回写Usage。failed/cancelled/Host unknown没有finished artifact，source调用=0；output validation failure若已产生finished artifact，029是否commit须按029 ready terminal matrix裁决，本WO不自行settle。

## 7. 验收

实现exact allowlist：

```text
packages/sdk/src/model/domain/usage.ts
packages/sdk/src/model/ports/usage-repository.ts
packages/sdk/src/model/application/usage-receipt-store.ts
packages/sdk/src/model/application/commit-usage.ts
packages/sdk/src/model/adapters/provider-usage-terminal.ts
packages/sdk/test/fixtures/item-03/provider-usage-terminal-v1.json
packages/sdk/test/item-03/usage-domain.test.ts
packages/sdk/test/item-03/usage-receipt-identity.test.ts
packages/sdk/test/item-03/usage-cost-stored-record.test.ts
packages/sdk/test/item-03/usage-receipt-store.test.ts
packages/sdk/test/item-03/usage-receipt-commit.test.ts
packages/sdk/test/item-03/provider-usage-terminal.test.ts
packages/sdk/test/item-03/model-call-core.typecheck.ts
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-031.md
```

`FX-ITEM-03-070`顶层exact仅`header,literal,cases,sensitiveMarkers`。header exact=`{kind:"provider_usage_terminal_fixture",schemaVersion:1,fixtureId:"FX-ITEM-03-070",contractId:"CTR-ITEM-03-087",designRevision:3}`。`cases`为dense array，每项exact仅`caseId,category,input,initialRows,schedule,expected`；`category`闭集=`mapping|validation|replay|response_loss|concurrency|operation_combo`，runner只消费结构字段、禁止按caseId分派或用expected反配fake。`literal` exact仅`facts,expected`，facts exact固定下列ref/digest/token/pricing/Clock；expected exact仅`observationDigest,pricingSnapshotDigest,usageReceiptRef,sourceDigest,idempotencyKey,receiptDigest`。designRevision只描述fixture contract元数据，不进入任何digest preimage，因此下列expected literals在revision 2→3保持byte-identical。测试必须用独立的test-local UTF-8/U32BE/FRAME/ExactRef canonical formula（不得调用product identity/receipt helpers）重算至少这组literal：

```json
{
  "facts": {
    "sessionRef": {"kind":"session","id":"session:usage-literal","revision":3},
    "operationRef": {"kind":"operation","id":"operation:usage-literal","revision":7},
    "attemptRef": {"kind":"attempt","id":"attempt:usage-literal","revision":5},
    "artifactFingerprint": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    "resolutionReceiptDigest": "sha256:2222222222222222222222222222222222222222222222222222222222222222",
    "frozenBundleRef": {"kind":"frozen-resource-bundle","id":"frozen-bundle:usage-literal","revision":1},
    "frozenBundleReceiptDigest": "sha256:3333333333333333333333333333333333333333333333333333333333333333",
    "modelRef": {"kind":"model","id":"model:usage-literal","revision":4},
    "modelFingerprint": "sha256:4444444444444444444444444444444444444444444444444444444444444444",
    "providerId": "openai",
    "adapterRef": {"kind":"provider-adapter","id":"provider-adapter:openai-1.0.0","revision":2},
    "adapterDescriptorDigest": "sha256:5555555555555555555555555555555555555555555555555555555555555555",
    "tokenUsage": {"provenance":"reported","inputTokens":10,"outputTokens":20},
    "pricing": {"currency":"USD","inputUsdMicrosPerMillion":1000000,"outputUsdMicrosPerMillion":2000000,"priceVersion":"2026-08-25"},
    "clock": {"wallTimeMs":1787625600000,"monotonicMs":424242,"clockFingerprint":"clock:usage-literal"}
  },
  "expected": {
    "observationDigest": "sha256:14eb6cd77a44b9645afcdcb17f405c298a72febeb9141cb817eecb563440b5db",
    "pricingSnapshotDigest": "sha256:3bce66984fb6a9268f23198c345d0ad4d4951797cc478c76c69014d8ea7e7ab7",
    "usageReceiptRef": {"kind":"usage-receipt","id":"usage-receipt:7a8e6ee7b132e60b186302e940d3d3a979ac8ae913fab53588003e5e538dd8a1","revision":1},
    "sourceDigest": "sha256:e2730a17f551d01a0ffb61c07c97d6383bb72885447c9db9e330c2946d5485f1",
    "idempotencyKey": "usage-terminal:e2730a17f551d01a0ffb61c07c97d6383bb72885447c9db9e330c2946d5485f1",
    "receiptDigest": "sha256:9cac6bc3721e7e1e656618762f272b1664710bfd5066e92fbe91f5f3189b16f5"
  }
}
```

`cases`覆盖reported/estimated/absent/partial/no-price、bundle-frozen price drift、全部foreign error projection、relation forge、dependency accessor/receiver capture、Host clock invalid、same replay、different source conflict、commit response loss、two-caller race、old schema1 corruption与sensitive scan。production combination必须用真实`bindUsageReceiptCommitV2` + Atomic Store。Usage source接完整同一Application；Operation只接test-local exact receiver-preserving窄view：构造时从该真实Application的own enumerable data `get`捕获一次method并保存`originalUsageApplication` receiver，view exact frozen=`{get(input){return capturedGet.call(originalUsageApplication,input)}}`。view不得`bind`、decorate、重读Application.get、创建第二Application或第二Store；完整Application也不得原样塞给Operation。测试同时断言source依赖与view最终消费同一个真实Application及其同一Store authority，而两边传入形状分别通过各自closed Contract。

Clock不是把同一形状对象硬塞给两边：Usage source接收exact Host Clock `{now}`；test-local零state Operation adapter捕获**同一个Host Clock instance**的own-data `now`与receiver一次，暴露exact `{sampleClock(){ return capturedNow.call(hostClockReceiver) }}`给Operation `effects`。它不生成reading、不缓存sequence、不bind第二Clock。测试记录Host `now`内部receiver、sequence与总calls，证明Usage和Operation都委托同一底层authority；031不export Operation adapter，future production composition仍由029 owner接线。

Operation schedule逐步冻结：

```ts
const settleA = {
  operationRef: sourceInput.operationRef,
  attemptRef: sourceInput.attemptRef,
  outcome: {kind:"completed", terminalResultRef: publishedResultRef},
  usageReceiptRefs: [usageReceipt.ref],
  usageReceiptDigests: [usageReceipt.receiptDigest],
  resultResourceRefs: [publishedResultRef],
  terminalFingerprint: usageReceipt.terminalFingerprint,
  idempotencyKey: "fx070:settle:applied",
};
const settleReplay = settleA; // same closed values + same key + original refs
const settleNoChange = {
  ...settleA,
  operationRef: appliedReceipt.committedOperationRef,
  attemptRef: appliedReceipt.changedAttemptRef!,
  idempotencyKey: "fx070:settle:no-change",
};
```

1. Usage absent commit先消费Host Clock第1个reading。随后第一次`settleAttempt`使用pre-terminal exact Operation/Attempt refs、completed outcome、同一usage ref/digest、artifact fingerprint与key `fx070:settle:applied`；Usage get=1，Operation `effects.sampleClock`→Host Clock第2次，CAS=1，receipt=`applied`并返回current `committedOperationRef + changedAttemptRef`。
2. 逐字段相同command及同key重进，仍传第一次的pre-terminal refs；Usage get再1次，但Operation按command fact返回`replayed`，Clock=0、CAS=0，receipt投影第一次historical committed/changed refs。不得把它称为no_change。
3. 要证明owner `no_change`，使用步骤1 receipt的current `committedOperationRef`与`changedAttemptRef`，保持terminal outcome/usage/result/fingerprint相同但换新key `fx070:settle:no-change`；Usage get再1次，Operation Host Clock第3次后Domain返回`no_change`，CAS=0，receipt的committed ref为current且changedAttemptRef absent。

因此整个Usage+三次settle schedule底层Host Clock总calls=`3`、receiver每次都是同一Host object；Operation CAS总计=`1`、Usage get总计=`3`。forged digest独立case在Operation Clock/CAS前拒绝。fake artifact validator、Map repository、第二Clock或Memory/TestKit不能替代该组合。

`cwd=/Users/yijunwang/code/prologue`，主Session验收并升`ready/ready`后执行：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/provider-usage-terminal.test.ts packages/sdk/test/item-03/usage-domain.test.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts packages/sdk/test/item-03/usage-cost-stored-record.test.ts packages/sdk/test/item-03/usage-receipt-store.test.ts packages/sdk/test/item-03/usage-receipt-commit.test.ts packages/sdk/test/item-03/provider-artifact.test.ts packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

DoD：V1 durable ref清零且无shim；schema2 source/receipt/store/replay/race/Clock/pricing/terminal binding全部通过；Operation只收从同一真实Usage Application一次捕获的receiver-preserving exact get view；current Model/Attempt lookup、Map/cache、第二Application/Store/ledger/Clock/pricing owner与foreign deep import均为0；public/API/runtime不变；fresh A级review Blocker/P1=0。若030 surface变化、真实schema1生产row存在、或Operation consumer要求新foreign Contract，停止并修订设计，不写兼容壳。

## 8. 失败与恢复

所有input、artifact、Resolution、Model与dependency关系在Store/Clock前fail closed；Atomic commit throw后Store零post-read/零retry，terminal source是唯一post-inspect owner并按§6分类winner、conflict、corruption或reconciliation。未知结果不得自动第二次commit，回滚只恢复V1代码且不能保留V2/V1双读或伪resolution ref。

## 9. 开工顺序

1. 先替换Usage Domain schema/identity并锁定FX-070 literal；2. 替换Repository/Store/commit Application且证明V1 row fail closed；3. 实现Provider Usage terminal adapter与唯一response-loss owner；4. 接真实Operation组合和receiver-preserving Clock/Usage窄view；5. 跑focused、strict、architecture、API、docs与diff；6. fresh A级实现review后由主Session同步状态并checkpoint。
