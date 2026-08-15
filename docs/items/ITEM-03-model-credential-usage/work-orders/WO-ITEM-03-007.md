# WO-ITEM-03-007 技术任务书

> 这是本 Work Order 的唯一开工入口。执行者只需读取本页与第 2.1 节列出的 accepted source；不得从聊天、相邻 Item、未来 WO 或当前未验收实现猜接口。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final Sol review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；VAL-ITEM-03-024 22/22、VAL-ITEM-03-025/026 exit `0` |
| 优先级 / Milestone | `P0` / `M2` |
| 设计版本 | ITEM-03 Contract `1.0.0-rc.15` / model catalog schema `1` / registration `1` |

## 0. 当前裁决与前置验收

本任务的 source Contract 已闭合。它只交付 Model typed Admin CRUD/catalog 与 durable purpose binding，不实现 resolution、freeze、attachment use lease 或 dispatch guard。因此 incomplete 的 `WO-ITEM-06-005` 已从本任务移到 `WO-ITEM-03-008`，不能再成为本页的设计 blocker。

以下四个真实 producer 现均已完成实现与独立验收；本页消费的 actual source/export 与当前 Contract 一致：

| 前置 | 当前事实 | 本任务消费的唯一产物 |
|---|---|---|
| `WO-ITEM-02-003` | `ready / done` | `AtomicStorePort` durable CAS/idempotency/raw-page cursor与 deterministic `createAtomicStoreKernel` test seam |
| `WO-ITEM-03-001` | `ready / done` | provider descriptor canonical bytes、deterministic adapter ref、`create/validateProviderAdapterBinding` |
| `WO-ITEM-06-003` | `ready / done` | `AdminQueryService`、one-raw-page typed filter/summary/cursor semantics |
| `WO-ITEM-06-004` | `ready / done` | `AdminDeleteService`、shared ledger tombstone、唯一production `createNoActiveReferenceTruthAdapter` |

因此本任务现为 `ready / done / accepted`。exact五文件实现已通过focused 22/22、strict TypeScript、scoped diff-check与最终独立复审；canonical separator/digest、22+19 fixture executions、shared ledger/CAS/crash/restart/no-active composition、purpose cursor fail-closed和adversarial error mapping均已闭合。`WO-ITEM-03-005-A`与本任务共享的`admin-registration.ts`已按串行边界完成，且本任务没有消费其conformance export；`WO-ITEM-03-006`也不是本任务隐含前置。

## 1. 功能与目标

App 需要稳定管理 Model：创建、读取、分页、更新、删除，并把一个业务 purpose 绑定到一个 exact Model revision。Model 还必须保存足够的 safe provider事实，让后续 resolution 在重启后知道“必须重附着哪一个精确 adapter”，而不是从当前进程里挑一个同名或最新 adapter。

完成后的用户结果：

- `runtime.models` 的 Model CRUD与purpose bind/get/clear拥有typed、owner-isolated、durable、CAS/idempotent基础。
- Model revision内保存validated `ProviderAdapterBindingV1`；Credential只由exact ref引用，secret永不进入本任务。
- purpose truth在同一Admin kind、同一Store、同一ledger的singleton row内；进程重启后仍存在。
- 并发修改有单一winner；崩溃后原key可恢复原receipt；cross-owner与不存在同形。
- 本任务不声称任何 Model 当前可调用。可执行性只由后续 ACT-008 exact freeze/use guard证明。

明确非目标：

- 不 resolve Model、不检查Credential existence/readiness/provider match、不读取Provider registry、不attach/detach adapter。
- 不实现 `WO-ITEM-06-005` freeze/use、ITEM-04 Operation、ITEM-12 network或任何dispatch。
- 不新增 `ExactRef<"provider">`、generic registry、purpose registry、JS Map、mutex、multi-row transaction或second cursor。
- 不新增public owner/principal、generic Admin handle、raw Store、callback、runtimeInstanceId、attachment receipt、endpoint/header/secret。
- 不改Rust/Tauri/ACL/Keychain/Host command，不联网，不创建package export/API report；public facade属于ACT-019。
- Mock只证明typed behavior parity，不宣称Rust durability、Host cursor authenticity、adapter identity authenticity或OS sandbox。

## 2. 必要背景与系统边界

### 2.1 执行者可读取的 accepted source

除本页外只读取这些已验收 source 及所列 focused tests；若路径/export漂移，停止并报告：

- `packages/sdk/src/kernel/identity.ts`：`ExactRef<K>` / `OwnerScope`唯一 declaration owner；`host/contract.ts`的同名type只是compatibility re-export。
- `packages/sdk/src/host/contract.ts`：`AtomicStorePort`、`ClockPort`、`StablePage`与canonical Store types。
- `packages/sdk/src/kernel/runtime-error.ts`：唯一 `RuntimeHostError` type/policy/factory owner；`host/errors.ts`只是compatibility re-export。
- `packages/sdk/src/kernel/sha256.ts`：唯一 SHA helper。
- `packages/sdk/src/storage/atomic-store.ts`：accepted deterministic `createAtomicStoreKernel`，仅供 focused production-composition test；产品registration只消费injected `AtomicStorePort`。
- `packages/sdk/src/model/domain/provider.ts`：descriptor/binding canonical helpers。
- `packages/sdk/src/kernel/admin/errors.ts`、`exact-ref.ts`、`snapshot.ts`。
- `packages/sdk/src/kernel/admin/commands.ts`、`stored-record.ts`、`mutation-service.ts`。
- `packages/sdk/src/kernel/admin/queries.ts`。
- `packages/sdk/src/kernel/admin/delete-policy.ts`、`no-active-reference.ts`、`tombstone.ts`、`delete-service.ts`。
- focused acceptance tests：`provider-contract.test.ts`、`atomic-store.contract.test.ts`、`mutation-service.test.ts`、`query-cursor.test.ts`、`delete-policy.test.ts`。

不得依赖`packages/sdk/src/testing/admin-conformance.ts`的`TypedAdminService`：它是WO-ITEM-06-007 testing/conformance seam，不是production registration aggregate。也不得读取/依赖ACT-008 future source、Adeptify implementation、任何现存临时 Model code或未列出的领域 registration来补语义。

### 2.2 唯一 owner

| 模块 | 单一职责 | 禁止承担 |
|---|---|---|
| `domain/model.ts` | 本页所有closed Model/catalog types、validators、canonical bytes、patch/changed-field digest、public projection、唯一Model Admin error mapping | I/O、Store、Clock、registry、freeze、dispatch |
| `admin-registration.ts` | kind=`model`的唯一codec/registration/composition、一个shared ITEM-06 ledger、query/delete service与source-hardcoded no-active declaration；消费ITEM-06唯一adapter factory | public API、业务purpose选择、本地reference adapter/preimage、第二registry/ledger/cursor |
| `application/model-admin.ts` | public-shaped Model CRUD与purpose commands的控制顺序、typed Admin调用和safe projection | raw Store、provider/credential lookup、freeze/use、retry loop |
| `model-resolution-v1.json` | schema-1 closed synthetic seed/canonical/Admin oracle | secret、callback、open JSON、真实Host证据 |
| `model-admin.test.ts` | 22-case focused contract/behavior验证 | 实现第二状态机、改fixture、真实network/credential |

真实消费者：ACT-008 resolution、ACT-014 availability、ACT-019 public facade、Native App/ITEM-24/30。它们只能消费本任务的application service/snapshot/receipt，不能deep import codec、Store或generic Admin service。

## 3. 架构位置与调用链

```text
App command
→ future public Model facade (ACT-019)
→ ModelAdminService (本任务唯一application owner)
→ domain/model closed validation + domain digest
→ ModelCatalogAdminPort
→ ITEM-06 typed mutation/query/delete + shared durable ledger
→ ITEM-02 AtomicStore/Clock
→ ITEM-06 typed receipt/snapshot/page
→ domain safe Model/purpose projection
```

purpose binding同样只走这一链；它不是relation service。read与mutation分支固定分开：

```text
get purpose
→ first-page purpose_catalog query (limit=1, no cursor)
→ safe binding snapshot

bind expected=0
→ Admin create the one model-purpose-bindings row
→ safe binding receipt

bind expected>0 / clear
→ Admin ledger-first update with exact singleton ref + closed purpose operation
→ reducer applies operation to current row → one-row CAS
→ safe binding receipt
```

ACT-008 的后续链明确在本任务之外：

```text
exact Model or purpose selection
→ ACT-008 freezes exact Model + purpose-catalog revision through WO-ITEM-06-005
→ exact Credential providerId/readiness check
→ exact ProviderAdapterBinding reattach/use guard
→ ModelResolutionReceipt
```

## 4. 技术逻辑

### 4.1 Provider/Credential/Model facts

生产类型必须逐字为下列closed surface；`ProviderAdapterDescriptor`只从accepted `domain/provider.ts`导入，不在本任务重声明：

```ts
export interface ModelOptionCapabilities {
  readonly temperature?: Readonly<{ min: number; max: number }>;
  readonly topP?: Readonly<{ min: number; max: number }>;
  readonly stopSequences?: Readonly<{
    maxItems: number;
    maxUtf8BytesPerItem: number;
  }>;
  readonly seed: boolean;
  readonly toolChoice: readonly ("auto" | "none" | "required" | "exact_tool")[];
  readonly parallelToolCalls: boolean;
  readonly reasoningEfforts: readonly ("minimal" | "low" | "medium" | "high" | "xhigh")[];
}

export interface ModelCapabilities {
  readonly input: readonly ("text" | "image")[];
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoning: "none" | "optional" | "required";
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly options: ModelOptionCapabilities;
}

export interface ProviderAdapterBindingV1 {
  readonly schemaVersion: 1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  readonly descriptorDigest: `sha256:${string}`;
}

export interface ModelDefinition {
  readonly modelId: string;
  readonly provider: ProviderAdapterBindingV1;
  readonly credentialRef: ExactRef<"credential">;
  readonly providerModelName: string;
  readonly capabilities: ModelCapabilities;
  readonly pricing?: Readonly<{
    currency: "USD";
    inputUsdMicrosPerMillion: number;
    outputUsdMicrosPerMillion: number;
    priceVersion: string;
  }>;
  readonly enabled: boolean;
}

export interface ModelSnapshot extends ModelDefinition {
  readonly ref: ExactRef<"model">;
  readonly fingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface ModelCreateInput {
  readonly definition: ModelDefinition;
  readonly idempotencyKey: string;
}

export interface ModelUpdateInput {
  readonly ref: ExactRef<"model">;
  readonly expectedRevision: number;
  readonly replacement: ModelDefinition;
  readonly idempotencyKey: string;
}

export interface ModelDeleteInput {
  readonly ref: ExactRef<"model">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelListInput {
  readonly enabled?: boolean;
  readonly providerId?: string;
  readonly adapterRef?: ExactRef<"provider-adapter">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ModelMutationReceipt {
  readonly ref: ExactRef<"model">;
  readonly snapshot: ModelSnapshot;
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface ModelDeleteReceipt {
  readonly previousRef: ExactRef<"model">;
  readonly tombstoneRef: ExactRef<"model">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface BindModelPurposeInput {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
  readonly expectedBindingRevision: number;
  readonly idempotencyKey: string;
}

export interface ClearModelPurposeBindingInput {
  readonly purpose: string;
  readonly expectedBindingRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelPurposeBindingSnapshot {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
  readonly bindingRevision: number;
  readonly bindingFingerprint: `sha256:${string}`;
  readonly catalogFingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export type ModelPurposeBindingReceipt =
  | Readonly<ModelPurposeBindingSnapshot & {
      state: "bound";
      commandFingerprint: `sha256:${string}`;
      changedFieldsDigest: `sha256:${string}`;
      mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
    }>
  | Readonly<{
      purpose: string;
      state: "unbound";
      bindingRevision: number;
      catalogFingerprint: `sha256:${string}`;
      createdAtMs: number;
      updatedAtMs: number;
      commandFingerprint: `sha256:${string}`;
      changedFieldsDigest: `sha256:${string}`;
      mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
    }>;

export interface ModelPurposeBindingEntryV1 {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
}

export type ModelCatalogDefinitionV1 =
  | Readonly<{
      schemaVersion: 1;
      entryType: "model";
      model: ModelDefinition;
    }>
  | Readonly<{
      schemaVersion: 1;
      entryType: "purpose_catalog";
      bindings: readonly ModelPurposeBindingEntryV1[];
    }>;

export type ModelCatalogPatchV1 =
  | Readonly<{
      schemaVersion: 1;
      entryType: "model";
      replacement: ModelDefinition;
    }>
  | Readonly<{
      schemaVersion: 1;
      entryType: "purpose_catalog";
      operation:
        | Readonly<{ kind: "bind"; purpose: string; modelRef: ExactRef<"model"> }>
        | Readonly<{ kind: "clear"; purpose: string }>;
    }>;

export type ModelCatalogFilterV1 =
  | Readonly<{
      schemaVersion: 1;
      entryType: "model";
      enabled?: boolean;
      providerId?: string;
      adapterRef?: ExactRef<"provider-adapter">;
    }>
  | Readonly<{
      schemaVersion: 1;
      entryType: "purpose_catalog";
    }>;

export type ModelCatalogSummaryV1 =
  | Readonly<{
      schemaVersion: 1;
      entryType: "model";
      snapshot: ModelSnapshot;
    }>
  | Readonly<{
      schemaVersion: 1;
      entryType: "purpose_catalog";
      purposeCatalog: Readonly<{
        ref: ExactRef<"model">;
        fingerprint: `sha256:${string}`;
        bindings: readonly ModelPurposeBindingEntryV1[];
        createdAtMs: number;
        updatedAtMs: number;
      }>;
    }>;

export type ModelAdminErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_ALREADY_EXISTS"
  | "MODEL_NOT_FOUND"
  | "MODEL_REVISION_CONFLICT"
  | "MODEL_ADMIN_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "CURSOR_INVALID"
  | "RECONCILIATION_REQUIRED";

export interface ModelAdminService {
  create(input: ModelCreateInput): Promise<ModelMutationReceipt>;
  update(input: ModelUpdateInput): Promise<ModelMutationReceipt>;
  delete(input: ModelDeleteInput): Promise<ModelDeleteReceipt>;
  get(ref: ExactRef<"model">): Promise<ModelSnapshot>;
  list(input: ModelListInput): Promise<StablePage<ModelSnapshot>>;
  getPurposeBinding(purpose: string): Promise<ModelPurposeBindingSnapshot>;
  bindPurpose(input: BindModelPurposeInput): Promise<ModelPurposeBindingReceipt>;
  clearPurposeBinding(input: ClearModelPurposeBindingInput): Promise<ModelPurposeBindingReceipt>;
}
```

所有输入是plain closed own enumerable data graph；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/explicit `undefined`/cycle/nonfinite。输出全量detached/deep-frozen，无caller/codec/Store alias。

关键bounds：

| Field | Exact rule |
|---|---|
| `modelId` | 1～128 UTF-8 bytes；`^[a-z0-9]+(?:[._-][a-z0-9]+)*$` |
| `purpose` | 1～64 UTF-8 bytes；同上regex |
| `providerId` | CTR-ITEM-03-001 exact rule |
| `providerModelName` | 1～128 bytes；`^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$` |
| ref revision | `1..2147483647`；update/delete base最大`2147483646` |
| expected binding revision | `0..2147483646`；0只允许singleton absent时首次bind |
| idempotency key | accepted ITEM-06 safe key rule，不trim/default |
| purpose entries | `0..128`，purpose code-unit严格升序、无重复 |
| price micros | integer `0..Number.MAX_SAFE_INTEGER`；currency exact `USD` |
| definition/filter/summary canonical bytes | `1..65536` / `1..4096` / `1..65536` |
| list limit/cursor | `1..200`；cursor absent或1～4096 bytes opaque；显式undefined拒绝 |

`input`、`toolChoice`、`reasoningEfforts`必须按accepted descriptor enum order排序且无重复；token maxima为integer `1..2147483647`；temperature range在`0..2`、topP range在`0..1`且`min<=max`；stop limits为positive safe integer。`priceVersion`为1～64 UTF-8 bytes safe token。Model capability必须是binding descriptor capability的逐字段narrowing：input/toolChoice/reasoningEfforts为集合子集；`toolCalls/nativeStructuredOutput/seed/parallelToolCalls=true`要求descriptor同字段true；reasoning=`optional|required`要求descriptor `reasoningMetadata=true`，`none`总允许；temperature/topP range须被descriptor range完整包含；stop两项limit不得超过descriptor。model-specific maxInput/maxOutput token只做本页integer bound，因为descriptor无token-window字段。任何扩大均`MODEL_INPUT_INVALID`；校验只读同一Model input内descriptor，不访问process registry。

### 4.2 Resource identity

- Model resource：kind=`model`，ID=`model:` + `modelId`。create时`resourceId` exact该值；update replacement的modelId必须与current相同。
- Purpose catalog：kind=`model`，ID固定`model-purpose-bindings`。definition为`{schemaVersion:1,entryType:"purpose_catalog",bindings:[...]}`。
- `model-purpose-bindings`按UTF-16 code-unit严格早于任一`model:` ID。这是purpose read只取raw first page的Contract前提；ID或sort改变属于breaking review。
- Model public get/update/delete只接受`model:` ID。crafted singleton ref与cross-owner/absent同形`MODEL_NOT_FOUND`，不会把purpose catalog暴露成Model。

### 4.3 Source-internal production declarations

```ts
export interface ModelCatalogAdminPort {
  create(input: Readonly<{
    resourceId: string;
    definition: Readonly<ModelCatalogDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"model", ModelCatalogDefinitionV1>>;
  update(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    patch: Readonly<ModelCatalogPatchV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"model", ModelCatalogDefinitionV1>>;
  delete(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<"model">>;
  get(ref: ExactRef<"model">): Promise<
    AdminSnapshot<"model", ModelCatalogDefinitionV1>
  >;
  list(input: Readonly<{
    filter: Readonly<ModelCatalogFilterV1>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ModelCatalogSummaryV1>>;
}

export function createModelAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): ModelCatalogAdminPort;

export function createModelAdminService(input: Readonly<{
  admin: ModelCatalogAdminPort;
}>): ModelAdminService;
```

两个factory input own keys必须exact如上。它们source-internal，不从`@prologue/sdk`、testing subpath或任意public entrypoint export。

### 4.4 Canonical bytes、preimage 与 registration

#### 4.4.1 Domain canonical bytes

固定canonical JSON和domain separators逐字采用 Item Contract，不得使用locale sort、平台换行、generic object enumeration、`toJSON`、Clock、random、path或function identity。

```text
catalogDefinitionBytes =
  UTF8("prologue-model-catalog-definition-v1\0" + fixedCanonicalJson(definition))

domainDefinitionDigest = "sha256:" + lowercaseHex(SHA256(catalogDefinitionBytes))

catalogPatchBytes =
  UTF8("prologue-model-catalog-patch-v1\0" + fixedCanonicalJson(patch))

patchFingerprint = "sha256:" + lowercaseHex(SHA256(catalogPatchBytes))

changedFieldsDigest = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-model-changed-fields-v1\0" + JSON.stringify(fixedOrderedFieldNames))
))
```

这里的`\0`逐字表示canonical bytes中的**一个literal NUL byte `0x00`**，不是两个可见字符`\\`与`0`。`catalogDefinitionBytes`与`catalogPatchBytes`自身已经包含各自domain separator；`domainDefinitionDigest`与`patchFingerprint`分别对这两个完整byte array直接做一次SHA-256。实现不得在digest helper中再次拼接separator、再次frame或对canonical bytes二次JSON编码。

fixed field order：

- Model definition JSON：`modelId,provider,credentialRef,providerModelName,capabilities,pricing,enabled`。
- provider binding：`schemaVersion,adapterRef,descriptor,descriptorDigest`；descriptor复用CTR-ITEM-03-001 bytes。
- capabilities：`input,toolCalls,nativeStructuredOutput,reasoning,maxInputTokens,maxOutputTokens,options`；options：`temperature,topP,stopSequences,seed,toolChoice,parallelToolCalls,reasoningEfforts`；pricing：`currency,inputUsdMicrosPerMillion,outputUsdMicrosPerMillion,priceVersion`；ExactRef：`kind,id,revision`。optional缺省在canonical JSON内写literal `null`。
- catalog model variant：`schemaVersion,entryType,model`；purpose variant：`schemaVersion,entryType,bindings`；entry：`purpose,modelRef`。
- model patch键序`schemaVersion,entryType,replacement`，replacement复用model definition canonical JSON；purpose patch键序`schemaVersion,entryType,operation`，bind operation键序`kind,purpose,modelRef`，clear键序`kind,purpose`。
- changed fields表示typed command replacement intent且可在resource read前确定：Model create固定`["modelId","provider","credentialRef","providerModelName","capabilities","pricing","enabled"]`；Model full-replacement update固定`["provider","credentialRef","providerModelName","capabilities","pricing","enabled"]`；purpose create/update固定`["bindings"]`。actual new-key no-op只由ledger miss后的prepare reducer比较current并返回`MODEL_INPUT_INVALID`，不得为计算digest先读resource。
- filter canonical JSON固定键序`schemaVersion,entryType,enabled,providerId,adapterRef`，不适用/缺省字段写`null`；summary固定键序`schemaVersion,entryType,snapshot,purposeCatalog`，不适用variant写`null`。query codec只按definition exact facts匹配。

```text
bindingFingerprint = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-model-purpose-binding-v1\0")
  || FRAME(canonicalExactRefBytes(purposeCatalogRef,"model"))
  || FRAME(UTF8(purpose))
  || FRAME(canonicalExactRefBytes(modelRef,"model"))
))
```

`canonicalExactRefBytes`必须直接import accepted `packages/sdk/src/kernel/admin/exact-ref.ts` owner并使用其已验证返回值；不得在ITEM-03复制ExactRef canonicalizer、用`JSON.stringify(ref)`替代或在传给`FRAME`前后再加另一层ExactRef separator。`FRAME`为4-byte unsigned big-endian length + accepted canonical ExactRef bytes。binding projection固定`bindingRevision=purposeCatalogRef.revision`、`catalogFingerprint=AdminSnapshot.fingerprint`；clear receipt不含`modelRef`或`bindingFingerprint`。

ITEM-06继续唯一拥有definition/snapshot/command/query/tombstone/ledger preimage。domain不得复制generic digest；它只把domain canonical bytes、patch fingerprint与changed-fields digest交给accepted primitive。

#### 4.4.2 Registration exact facts

`createModelAdminRegistration`固定且不可由caller覆盖：

| Fact | Value |
|---|---|
| kind | `model` |
| definition/filter/summary schema | `1` / `1` / `1` |
| registrationVersion | `1` |
| sort | exact `readonly ["id","revision"]` |
| delete | `enabled` |
| delete policy | `preserve_frozen_snapshot` |
| generic ledger | 每个registration恰好一个`createAdminMutationLedger({owner,store})`，create/update/delete共享 |
| attachment capability | absent；本任务不注册callback |

Definition codec parse/rebuild两个variant；query codec只支持`model`和`purpose_catalog`两个closed filter。Model filter exact-match `enabled/providerId/adapterRef`；purpose filter只匹配singleton。Summary只投影safe Model snapshot或bounded purpose entries，不含owner、definition envelope、credential metadata、callback或Store bytes。

factory composition控制顺序固定：

1. closed-check input own keys恰好`owner,store,clock`，验证三个accepted Port/reference shape；失败时零factory/Store/Clock call。
2. 构造并self-check Model nested definition codec、patch reducer与query codec各一次；同一值连续两次canonical bytes必须byte-identical，否则`CONTRACT_MISMATCH`且不继续。
3. 以同一`owner,store,clock,storedRecordCodec`构造一个`createAdminMutationLedger`和一个`createAdminMutationService`；create/update共享它，不能按variant另建ledger。
4. 以同一`owner,store,storedRecordCodec`和Model query codec构造一个`createAdminQueryService`。
5. 以第4.4.3节hardcoded declaration和同一`owner,store`构造一个`createNoActiveReferenceTruthAdapter`，再与步骤3同一ledger/codec构造一个`createAdminDeleteService`。
6. 返回仅含bound `create,update,delete,get,list`的frozen `ModelCatalogAdminPort`；不泄漏codec/ledger/query/reference/store/clock/declaration，也不在method call时重建factory。

#### 4.4.3 No-active declaration 与 accepted factory

当前P0没有active Model reference create path。purpose entry是stale-tolerant weak selector；frozen bundle是snapshot，不是live reference。因此`admin-registration.ts`必须在source中逐字硬编码且deep-freeze：

```ts
export const MODEL_NO_ACTIVE_REFERENCE_DECLARATION = {
  schemaVersion: 1,
  kind: "model",
  registrationVersion: 1,
  contractId: "CTR-ITEM-03-003",
  activeReferenceCreatePaths: "none",
} as const;
```

该constant只允许从`admin-registration.ts` source-internal export供focused test静态导入，不得加入package entrypoint。registration只调用一次accepted `createNoActiveReferenceTruthAdapter<"model", ModelCatalogDefinitionV1>({owner,store,declaration:MODEL_NO_ACTIVE_REFERENCE_DECLARATION})`，并把返回Port注入accepted delete service。declaration不能来自factory input、App/public command、environment、fixture或mutable config；`createModelAdminRegistration` input仍恰好只有`owner,store,clock`。

guard revision/count、declaration/reference digest preimage、Store commit validation、Host error mapping与restart语义全部由ITEM-06 `no-active-reference.ts`唯一拥有；本任务不得重算/复制/包装adapter，不得读写第二row或宣称cross-record reference原子性。focused test只断言hardcoded declaration逐字段exact、factory被正确composition，以及Model delete observable为一个不可重复的target-row effect；ITEM-06 factory自身算法由其producer tests验收。

这是有边界的P0声明，不是通用安全证明。未来出现active relation create path时必须先修订CTR-ITEM-03-003、删除该declaration并接入Model domain transaction adapter；不得继续复用no-active claim。

## 5. Contract

### CTR-ITEM-03-003

- **Surface：** source-internal `ModelCatalogDefinitionV1/PatchV1/FilterV1/SummaryV1`、`ModelCatalogAdminPort`、`createModelAdminRegistration`、`ModelAdminService/createModelAdminService`，以及第4节列出的public-shaped Model/purpose types；不从public package root导出generic Admin/Store/declaration。
- **输入 / 输出：** Runtime-bound `owner,store,clock` + closed typed Model/purpose command → owner-isolated durable Model or singleton purpose snapshot/receipt/page；registration固定kind/schema/version/sort/delete policy与CTR-ITEM-03-003 no-active declaration，provider binding与purpose truth均按本页exact canonical/preimage/CAS规则。
- **稳定错误：** 只输出`MODEL_INPUT_INVALID`、`MODEL_ALREADY_EXISTS`、`MODEL_NOT_FOUND`、`MODEL_REVISION_CONFLICT`、`MODEL_ADMIN_UNAVAILABLE`、`IDEMPOTENCY_CONFLICT`、`CURSOR_INVALID`、`RECONCILIATION_REQUIRED`；映射优先级与safe projection按第6.3节，owner/definition/filter/cursor/current revision/raw cause不回显。
- **Mock / 消费方：** focused deterministic AtomicStore/Clock与accepted ITEM-06 services验证typed CRUD/catalog；ACT-008/014/019、Native App与ITEM-24/30消费application snapshot/receipt。Mock不证明Host durability/cursor authenticity/adapter identity或OS sandbox。
- **版本：** Model catalog definition/patch/filter/summary、purpose singleton与registration为schema/version `1`；provider binding、resource ID/sort、canonical/preimage、no-active declaration、error或public shape变化须breaking Contract/API review。

### CTR-ITEM-06-003

- **Surface：** 只消费accepted `AdminDeleteService`、`AdminReferenceTruthAdapter`与`createNoActiveReferenceTruthAdapter`；ITEM-03只拥有逐字hardcoded Model declaration，不实现generic adapter、tombstone、ledger或Store error mapping。
- **输入 / 输出：** exact Model ref/revision/key + registration-bound no-active adapter → 0/0 guard、单target-row typed tombstone与durable delete receipt；purpose singleton不被修改，same command replay不重复不可逆target-row effect。
- **稳定错误：** accepted Admin/RuntimeHost error仅经第6.3节closed mapping变为Model error；declaration/composition drift fail closed，不fallback为本地empty adapter；delete不产生freeze/use error。
- **Mock / 消费方：** Model focused test验证hardcoded declaration与factory composition；factory preimage/restart/Store mapping由WO-ITEM-06-004 production seam tests证明。ACT-008消费已删除/weak-stale事实；active relation未来必须换domain transaction adapter。
- **版本：** 消费ITEM-06 no-active declaration/factory schema `1`；guard/digest/preimage/Store mapping或active-reference eligibility变化先修订CTR-ITEM-03-003与ITEM-06 Contract，不能兼容shim。

## 6. 行为与边界

### 6.1 Model CRUD

1. `create`：closed validate → validate/rebuild provider binding → capability narrowing → build model variant/resource ID/domain digests → `admin.create`一次 → project `ModelMutationReceipt`。不读Credential/registry。
2. `get`：validate exact `model:` ref → `admin.get`一次 → require live model variant → project snapshot。purpose/tombstone/cross-owner同形not-found。
3. `list`：validate public input → build model filter → `admin.list`一次。保持items原序/snapshotDigest/cursor；singleton/tombstone/filter可令page sparse或empty，不跟随cursor补满。
4. `update`：validate ref/expected/replacement → `admin.update`一次；registration reducer要求current model variant、same modelId、non-noop并产生next canonical definition。CAS loser不重读/重试。
5. `delete`：validate `model:` ref/expected/key → `admin.delete`一次 → accepted no-active adapter的0/0 guard + target-row tombstone → project delete receipt。它不修改purpose catalog，也不实现本地reference adapter。

### 6.2 Purpose get/bind/clear

只有`getPurposeBinding`和未来ACT-008使用内部 `readPurposeCatalog()`；它总是：

```ts
admin.list({
  filter: { schemaVersion: 1, entryType: "purpose_catalog" },
  limit: 1,
  // cursor property absent
})
```

由于singleton是kind内code-unit第一ID：一项就是current catalog；零项就是absent。任何两项、wrong ID/variant、cursor contract drift或malformed summary为`RECONCILIATION_REQUIRED`，不读下一页。

- `getPurposeBinding(purpose)`：read一次 → binary search frozen sorted entries → absent为`MODEL_NOT_FOUND`；found投影`bindingRevision=catalog ref.revision`、catalog fingerprint及domain-separated binding fingerprint。
- `bindPurpose expected=0`：closed validate → 直接`admin.create(resourceId="model-purpose-bindings",definition=[entry])`；资源已存在为`MODEL_ALREADY_EXISTS`。不query、不检查modelRef target。
- `bindPurpose expected>0`：closed validate → 构造exact singleton ref revision=`expectedBindingRevision`和closed `{kind:"bind",purpose,modelRef}` patch → 直接`admin.update`。ITEM-06先查ledger；仅非replay才读current并由registration reducer binary-search后插入/替换、重建sorted完整bindings。新key且entry已exact相同为`MODEL_INPUT_INVALID`；A→B→A same-key replay在query/resource read前返回原receipt。
- `clearPurposeBinding`：expected必须positive；构造exact singleton ref和closed `{kind:"clear",purpose}` patch → 直接`admin.update`。reducer仅在ledger miss后要求entry存在、删除后仍保留空singleton；absent entry为`MODEL_NOT_FOUND`。receipt为`state="unbound"`且不得含modelRef/bindingFingerprint。

bind/clear application query call必须为0；并发只由expected revision CAS裁决，不自动merge/retry，也不用JS mutex。mutation receipt的full next purpose definition来自Admin reducer返回的snapshot，application只作safe projection。

### 6.3 Error、并发、取消、崩溃与恢复

#### 6.3.1 唯一 error policy

`domain/model.ts` source-internal唯一 `createModelAdminError`；只识别accepted frozen AdminError/RuntimeHostError shape，按Item Contract表重建，不按message/string/stack猜code。exact policy：

| Accepted source code | Model code |
|---|---|
| Admin `ADMIN_INPUT_INVALID\|QUERY_INVALID`；Host `RUNTIME_OPTIONS_INVALID` | `MODEL_INPUT_INVALID` |
| Admin `RESOURCE_ALREADY_EXISTS` | `MODEL_ALREADY_EXISTS` |
| Admin `RESOURCE_NOT_FOUND\|RESOURCE_TOMBSTONED`；Host `NOT_FOUND` | `MODEL_NOT_FOUND` |
| Admin `REVISION_CONFLICT\|REF_STALE\|FINGERPRINT_MISMATCH`；Host `REVISION_CONFLICT` | `MODEL_REVISION_CONFLICT` |
| Admin/Host `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` |
| Admin/Host `CURSOR_INVALID` | `CURSOR_INVALID` |
| Host `STORAGE_UNAVAILABLE\|CLOCK_UNSAFE\|HOST_TRANSPORT_UNAVAILABLE` | `MODEL_ADMIN_UNAVAILABLE` |
| Admin `CONTRACT_MISMATCH\|RESOURCE_IN_USE\|DELETE_NOT_ALLOWED`；Host `STORAGE_CORRUPT\|HOST_RESPONSE_INVALID`；foreign/malformed/unknown error | `RECONCILIATION_REQUIRED` |

| Model code | retry | recovery |
|---|---|---|
| `MODEL_INPUT_INVALID` | `never` | `fix_input` |
| `MODEL_ALREADY_EXISTS` | `never` | `fix_input` |
| `MODEL_NOT_FOUND` | `never` | `refresh_ref` |
| `MODEL_REVISION_CONFLICT` | `never` | `refresh_ref` |
| `MODEL_ADMIN_UNAVAILABLE` | `same_operation` | `reconcile` |
| `IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `CURSOR_INVALID` | `never` | `refresh_ref` |
| `RECONCILIATION_REQUIRED` | `never` | `reconcile` |

error own enumerable keys exact为`name,code,retry,recovery`；`name="ModelDomainError"`、`message===code`、`stack=undefined`，object frozen。不得回显owner、definition/patch/filter/cursor、provider descriptor、credential/model/purpose ref、currentRevision、raw cause、path或Store bytes。

#### 6.3.2 并发/idempotency

- same resource revision的update/delete只能一个CAS winner；loser`MODEL_REVISION_CONFLICT`且无第二mutation。
- two bind/clear对同一catalog revision只能一个winner。不同purpose仍共享catalog CAS，loser刷新后显式新command；不自动merge。
- Model delete与bind可各自成功：purpose entry变stale是Contract允许的weak truth，ACT-008拒绝。不得把它报告为active-reference atomicity。
- same owner × command kind × key × preimage replay返回原ITEM-06 terminal receipt，不增revision/Clock/Store effect；same identity different preimage为`IDEMPOTENCY_CONFLICT`且resource/query/Clock调用0。

#### 6.3.3 取消、timeout、崩溃/restart

本API没有`AbortSignal`、deadline、timer、queue或background retry。调用者丢弃Promise不撤销已经进入ITEM-06的command；service必须最终settle或按accepted Host error退出，不能回滚已commit事实。

- validation/prepare前崩溃：无durable effect，原input可重发。
- ledger prepared或resource committed后崩溃：只用原idempotency key重入shared ledger；不得生成新key、猜latest revision或补第二commit。
- receipt丢失：same command重放原receipt；无法证明结果为`RECONCILIATION_REQUIRED`。
- restart：AtomicStore中的Model/purpose catalog与ledger保留；process-local provider registry为空。ACT-007 inspect/list仍可返回durable metadata，但不得声明adapter attached/Model ready；ACT-008必须exact reattach/freeze后才可用。
- Clock/storage unavailable映射`MODEL_ADMIN_UNAVAILABLE`；storage corrupt/malformed/unknown进入`RECONCILIATION_REQUIRED`，不自动repair/tombstone/重放。

## 7. 验收

### 7.1 FX-ITEM-03-005 closed fixture shape

`model-resolution-v1.json` root及每个nested object/union都等价于JSON Schema `additionalProperties:false`；数组有本节bounds；所有SHA字段必须是literal lowercase `sha256:<64 hex>`，不能由test运行时用production helper填充或改写。22个顶层case ID及顺序保持不变；普通case使用closed `initial → steps → stepOutcomes → final`，只有本节列出的四个复杂case使用bounded nested submatrix。

```ts
interface FxItem03005V1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-03-005";
  readonly providers: readonly FxProviderSeed[];       // exactly 2
  readonly credentials: readonly FxCredentialSeed[]; // exactly 3; refs/providerId only
  readonly models: readonly FxModelSeed[];            // exactly 4
  readonly purposeCatalog: FxPurposeCatalogSeed;
  readonly cases: readonly FxAdminCase[];              // exact 22 IDs below, same order
}

type FxAdminCaseId =
  | "ADM-01-binding-construct" | "ADM-02-binding-drift"
  | "ADM-03-model-create" | "ADM-04-model-create-replay"
  | "ADM-05-model-create-key-conflict" | "ADM-06-model-create-existing"
  | "ADM-07-model-get-isolation" | "ADM-08-model-list-filter"
  | "ADM-09-model-list-sparse" | "ADM-10-model-update"
  | "ADM-11-model-update-invalid" | "ADM-12-model-update-race"
  | "ADM-13-purpose-first-bind" | "ADM-14-purpose-bind-replay"
  | "ADM-15-purpose-bind-conflict" | "ADM-16-purpose-bind-race"
  | "ADM-17-purpose-get-clear-rebind" | "ADM-18-purpose-boundary"
  | "ADM-19-model-delete" | "ADM-20-delete-bind-race"
  | "ADM-21-crash-replay" | "ADM-22-restart-redaction";

type FxComplexCaseId =
  | "ADM-11-model-update-invalid"
  | "ADM-18-purpose-boundary"
  | "ADM-21-crash-replay"
  | "ADM-22-restart-redaction";

type FxNormalCaseId = Exclude<FxAdminCaseId, FxComplexCaseId>;

type FxComplexSubcaseId =
  | "ADM-11-A-model-id-change"
  | "ADM-11-B-capability-expansion"
  | "ADM-11-C-new-key-no-op"
  | "ADM-11-D-bad-ref"
  | "ADM-11-E-explicit-undefined"
  | "ADM-11-F-extra-field"
  | "ADM-18-A-purpose-64"
  | "ADM-18-B-purpose-empty"
  | "ADM-18-C-purpose-65"
  | "ADM-18-D-bindings-128"
  | "ADM-18-E-bindings-129"
  | "ADM-18-F-bindings-duplicate"
  | "ADM-18-G-bindings-unsorted"
  | "ADM-21-A-after-ledger-prepare"
  | "ADM-21-B-after-resource-commit"
  | "ADM-21-C-after-receipt-finalize"
  | "ADM-22-A-same-owner-restart"
  | "ADM-22-B-redaction"
  | "ADM-22-C-registry-absence";

interface FxProviderSeed {
  readonly seedId: "provider-a" | "provider-b";
  readonly descriptor: ProviderAdapterDescriptor;
  readonly binding: ProviderAdapterBindingV1;
  readonly descriptorCanonicalJson: string;
}

interface FxCredentialSeed {
  readonly seedId: "credential-a" | "credential-b" | "credential-foreign";
  readonly providerId: string;
  readonly ref: ExactRef<"credential">;
}

interface FxModelSeed {
  readonly seedId: "model-a" | "model-b" | "model-disabled" | "model-stale-credential";
  readonly resourceId: string;
  readonly definition: ModelDefinition;
  readonly canonicalJson: string;
  readonly domainDefinitionDigest: `sha256:${string}`;
  readonly expectedRevision: 1;
}

interface FxPurposeCatalogSeed {
  readonly resourceId: "model-purpose-bindings";
  readonly bindings: readonly ModelPurposeBindingEntryV1[];
  readonly canonicalJson: string;
  readonly domainDefinitionDigest: `sha256:${string}`;
}

type FxAdminAtomicStep =
  | Readonly<{ kind: "create_model"; modelSeedId: FxModelSeed["seedId"]; key: string }>
  | Readonly<{ kind: "get_model"; ref: ExactRef<"model"> }>
  | Readonly<{ kind: "list_models"; enabled: boolean | null; providerId: string | null; adapterRef: ExactRef<"provider-adapter"> | null; limit: number; cursor: string | null }>
  | Readonly<{ kind: "update_model"; ref: ExactRef<"model">; expectedRevision: number; replacementSeedId: FxModelSeed["seedId"]; key: string }>
  | Readonly<{ kind: "delete_model"; ref: ExactRef<"model">; expectedRevision: number; key: string }>
  | Readonly<{ kind: "get_purpose"; purpose: string }>
  | Readonly<{ kind: "bind_purpose"; purpose: string; modelRef: ExactRef<"model">; expectedBindingRevision: number; key: string }>
  | Readonly<{ kind: "clear_purpose"; purpose: string; expectedBindingRevision: number; key: string }>
  | Readonly<{ kind: "restart_same_owner" }>
  | Readonly<{ kind: "tamper_binding"; seedId: FxProviderSeed["seedId"]; field: "adapterRef" | "descriptor" | "descriptorDigest" | "extra" }>;

type FxAdminStep =
  | FxAdminAtomicStep
  | Readonly<{ kind: "race"; left: FxAdminAtomicStep; right: FxAdminAtomicStep }>;

type FxTestLocalConstructor =
  | Readonly<{
      kind: "model_id_change";
      path: "replacement.modelId";
      value: "different-model";
    }>
  | Readonly<{
      kind: "capability_expansion";
      path: "replacement.capabilities.options.temperature.max";
      value: 3;
    }>
  | Readonly<{
      kind: "explicit_undefined";
      path: "replacement.pricing";
    }>
  | Readonly<{
      kind: "extra_field";
      path: "command.extra";
      value: true;
    }>
  | Readonly<{
      kind: "purpose_value";
      utf8Bytes: 0 | 64 | 65;
      fill: "a";
    }>
  | Readonly<{
      kind: "purpose_catalog_entries";
      count: 128 | 129;
      order: "strict" | "duplicate_last" | "reverse";
      purposePrefix: "p";
      modelSeedId: "model-a";
    }>;

type FxComplexStep =
  | FxAdminStep
  | Readonly<{
      kind: "update_model_constructed";
      constructedFrom: FxComplexSubcaseId;
      ref: ExactRef<"model">;
      expectedRevision: number;
      replacementSeedId: FxModelSeed["seedId"];
      key: string;
    }>
  | Readonly<{
      kind: "bind_purpose_constructed";
      constructedFrom: FxComplexSubcaseId;
      modelRef: ExactRef<"model">;
      expectedBindingRevision: number;
      key: string;
    }>
  | Readonly<{
      kind: "parse_purpose_catalog_constructed";
      constructedFrom: FxComplexSubcaseId;
    }>
  | Readonly<{
      kind: "arm_fault";
      point: "after_ledger_prepare" | "after_resource_commit" | "after_receipt_finalize";
    }>
  | Readonly<{
      kind: "scan_redaction";
      source: "snapshot" | "error" | "fixture";
    }>
  | Readonly<{ kind: "assert_registry_absent" }>;

type FxAdminSuccessProjection =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "model_snapshot"; value: ModelSnapshot }>
  | Readonly<{ kind: "model_mutation_receipt"; value: ModelMutationReceipt }>
  | Readonly<{ kind: "model_delete_receipt"; value: ModelDeleteReceipt }>
  | Readonly<{
      kind: "model_page";
      value: Readonly<{
        items: readonly ModelSnapshot[];
        nextCursor: string | null; // null means property absent in production
        snapshotDigest: string;
      }>;
    }>
  | Readonly<{ kind: "purpose_snapshot"; value: ModelPurposeBindingSnapshot }>
  | Readonly<{ kind: "purpose_receipt"; value: ModelPurposeBindingReceipt }>;

type FxAdminResult =
  | Readonly<{
      outcome: "success";
      errorCode: null;
      projection: FxAdminSuccessProjection;
    }>
  | Readonly<{
      outcome: "error";
      errorCode: ModelAdminErrorCode;
      projection: Readonly<{ kind: "none" }>;
    }>;

type FxAdminStepOutcome =
  | Readonly<{ kind: "single"; result: FxAdminResult }>
  | Readonly<{ kind: "race"; left: FxAdminResult; right: FxAdminResult }>
  | Readonly<{ kind: "observation"; value: FxAdminObservation }>;

type FxAdminObservation =
  | Readonly<{
      kind: "constructor_consumed";
      constructedFrom: FxComplexSubcaseId;
      count: 1;
    }>
  | Readonly<{
      kind: "fault_replay";
      point: "after_ledger_prepare" | "after_resource_commit" | "after_receipt_finalize";
      replayUsesOriginalKey: true;
      newKeyCount: 0;
      additionalResourceCommits: 0;
    }>
  | Readonly<{
      kind: "restart_recovered";
      sameOwner: true;
      durableRowsRecovered: true;
      durableLedgerRecovered: true;
    }>
  | Readonly<{
      kind: "redaction_scan";
      source: "snapshot" | "error" | "fixture";
      forbiddenLiterals: readonly string[]; // 1..16 safe literal tokens
      matchCount: 0;
    }>
  | Readonly<{
      kind: "registry_absence";
      registryResolve: 0;
      freeze: 0;
      networkDispatch: 0;
    }>;

type FxExpectedReceipt =
  | Readonly<{ observationId: string; kind: "model_mutation"; value: ModelMutationReceipt }>
  | Readonly<{ observationId: string; kind: "model_delete"; value: ModelDeleteReceipt }>
  | Readonly<{ observationId: string; kind: "purpose_mutation"; value: ModelPurposeBindingReceipt }>;

interface FxFinalOracle {
  readonly liveRows: readonly Readonly<{
    id: string;
    revision: number;
    entryType: "model" | "purpose_catalog";
    domainDefinitionDigest: `sha256:${string}`;
  }>[];
  readonly tombstones: readonly Readonly<{
    id: string;
    revision: number;
    tombstoneFingerprint: `sha256:${string}`;
  }>[];
  readonly receipts: readonly FxExpectedReceipt[];
  readonly pages: readonly Readonly<{
    observationId: string;
    items: readonly ModelSnapshot[];
    nextCursor: string | null; // null means property absent in production
    snapshotDigest: `sha256:${string}`;
  }>[];
  readonly digests: readonly Readonly<{
    observationId: string;
    kind: "definition" | "patch" | "changed_fields" | "binding" | "command" | "receipt" | "page";
    value: `sha256:${string}`;
  }>[];
  readonly calls: Readonly<{
    create: number;
    update: number;
    delete: number;
    get: number;
    list: number;
    ledgerRead: number;
    resourceRead: number;
    rawPageRead: number;
    ledgerCommit: number;
    resourceCommit: number;
    clockNow: number;
    referenceInspect: number;
    referenceCommit: number;
    registryResolve: 0;
    freeze: 0;
    networkDispatch: 0;
  }>;
  readonly observations: readonly FxAdminObservation[]; // 0..8, literal order
}

interface FxAdminInitial {
  readonly primaryModelSeedIds: readonly FxModelSeed["seedId"][];
  readonly foreignModelSeedIds: readonly FxModelSeed["seedId"][];
  readonly purposeCatalogOwner: "absent" | "primary" | "foreign";
}

interface FxExecutionExpected {
  readonly stepOutcomes: readonly FxAdminStepOutcome[];
  readonly final: FxFinalOracle;
}

type FxCaseCategory =
  | "positive" | "negative" | "boundary" | "idempotency"
  | "concurrency" | "recovery" | "security";

type FxNormalAdminCase = Readonly<{
  caseId: FxNormalCaseId;
  category: FxCaseCategory;
  matrixKind: "normal";
  initial: FxAdminInitial;
  steps: readonly FxAdminStep[]; // 1..8
  expected: FxExecutionExpected;
}>;

interface FxComplexSubcase<I extends FxComplexSubcaseId> {
  readonly subcaseId: I;
  readonly initial: FxAdminInitial;
  readonly constructor: FxTestLocalConstructor | null;
  readonly steps: readonly FxComplexStep[]; // 1..8
  readonly expected: FxExecutionExpected;
}

type FxAdm11Submatrix = readonly [
  FxComplexSubcase<"ADM-11-A-model-id-change">,
  FxComplexSubcase<"ADM-11-B-capability-expansion">,
  FxComplexSubcase<"ADM-11-C-new-key-no-op">,
  FxComplexSubcase<"ADM-11-D-bad-ref">,
  FxComplexSubcase<"ADM-11-E-explicit-undefined">,
  FxComplexSubcase<"ADM-11-F-extra-field">,
];

type FxAdm18Submatrix = readonly [
  FxComplexSubcase<"ADM-18-A-purpose-64">,
  FxComplexSubcase<"ADM-18-B-purpose-empty">,
  FxComplexSubcase<"ADM-18-C-purpose-65">,
  FxComplexSubcase<"ADM-18-D-bindings-128">,
  FxComplexSubcase<"ADM-18-E-bindings-129">,
  FxComplexSubcase<"ADM-18-F-bindings-duplicate">,
  FxComplexSubcase<"ADM-18-G-bindings-unsorted">,
];

type FxAdm21Submatrix = readonly [
  FxComplexSubcase<"ADM-21-A-after-ledger-prepare">,
  FxComplexSubcase<"ADM-21-B-after-resource-commit">,
  FxComplexSubcase<"ADM-21-C-after-receipt-finalize">,
];

type FxAdm22Submatrix = readonly [
  FxComplexSubcase<"ADM-22-A-same-owner-restart">,
  FxComplexSubcase<"ADM-22-B-redaction">,
  FxComplexSubcase<"ADM-22-C-registry-absence">,
];

type FxComplexAdminCase =
  | Readonly<{ caseId: "ADM-11-model-update-invalid"; category: "negative"; matrixKind: "submatrix"; subcases: FxAdm11Submatrix }>
  | Readonly<{ caseId: "ADM-18-purpose-boundary"; category: "boundary"; matrixKind: "submatrix"; subcases: FxAdm18Submatrix }>
  | Readonly<{ caseId: "ADM-21-crash-replay"; category: "recovery"; matrixKind: "submatrix"; subcases: FxAdm21Submatrix }>
  | Readonly<{ caseId: "ADM-22-restart-redaction"; category: "recovery"; matrixKind: "submatrix"; subcases: FxAdm22Submatrix }>;

type FxAdminCase = FxNormalAdminCase | FxComplexAdminCase;
```

普通case的`stepOutcomes.length`必须等于`steps.length`。复杂case中每个subcase都是fresh deterministic Store/Clock execution，自己的`stepOutcomes.length`同样等于`steps.length`；subcase之间及顶层case之间绝不共享ledger/row/cursor。harness按各execution的`initial`用accepted codec写入revision1 seed rows后归零observable call counters。seed ID数组按本文件seed order严格升序且无重复；同一seed不得同时出现在primary/foreign；`purposeCatalogOwner`选择唯一singleton初始owner。

四个submatrix的subcase ID、数量与顺序必须exact如下，不能增删、重排或用参数循环替代fixture rows：

- `ADM-11-model-update-invalid`：依次为`ADM-11-A`至`ADM-11-F`上述6个完整ID。
- `ADM-18-purpose-boundary`：依次为`ADM-18-A`至`ADM-18-G`上述7个完整ID。
- `ADM-21-crash-replay`：依次为`ADM-21-A`至`ADM-21-C`上述3个完整ID。
- `ADM-22-restart-redaction`：依次为`ADM-22-A`至`ADM-22-C`上述3个完整ID；`ADM-22-B-redaction`的steps与observations必须分别声明并消费`snapshot/error/fixture`三种source。

每组row还必须满足以下closed sequence；这些是fixture字段，不是runner按ID补出的流程：

- ADM-11 A/B/E/F各声明同名constructor recipe并由一个`update_model_constructed`消费；C声明`constructor:null`与一个new-key exact no-op `update_model`；D声明`constructor:null`与一个revision/ref mismatch `update_model`。六行都以已有target为initial，error exact为`MODEL_INPUT_INVALID`，final target revision/digest不变且mutation effect为0。
- ADM-18 A/B/C分别声明`purpose_value`的64/0/65 UTF-8 bytes recipe并由`bind_purpose_constructed`消费；D/E/F/G分别声明`purpose_catalog_entries`的`128+strict`、`129+strict`、`128+duplicate_last`、`128+reverse`并由`parse_purpose_catalog_constructed`消费。A与D success，其余`MODEL_INPUT_INVALID`；每行final与calls独立写literal，不能把七行调用累计成顶层总数。
- ADM-21 A/B/C均为`constructor:null`，其`arm_fault.point`必须分别与subcase ID对应；随后steps逐字声明original create、same-key/same-preimage replay、same-key/changed-preimage conflict。首轮实际settlement、replay terminal receipt、`IDEMPOTENCY_CONFLICT`及final resource/ledger commit counts都由该row literal决定，runner不得catch后自行选择新key或跳过replay。
- ADM-22 A为`constructor:null`且逐字声明create/bind、`restart_same_owner`和restart后的get/list；B逐字声明产生snapshot与safe error的operations，再各执行`snapshot/error/fixture` scan；C只经`assert_registry_absent`观察process-local absence。三行均禁止attach/resolve/freeze/dispatch，A的final receipts/rows证明ledger与catalog跨restart保留。

`FxTestLocalConstructor`只允许在test内把fixture已声明的一个literal recipe物化为JSON无法直接表示或不宜展开的输入（显式`undefined`、extra field、capability expansion、0/64/65-byte purpose、128/129/duplicate/unsorted catalog）。constructor不得调用production helper、service、Store或digest，不得选择预期结果；非null constructor必须只被同subcase内`constructedFrom === subcaseId`的一个step消费一次，并留下exact `constructor_consumed/count=1` observation。fixture未声明的mutation、fault point、restart、scan source、循环count或隐式补充断言一律禁止。

test必须先closed-validate整个fixture，再按`matrixKind`遍历全部normal executions与全部subcases；允许按`step.kind`/`constructor.kind`分派通用runner，禁止任何`switch(caseId)`、`if (caseId === ...)`或以case/subcase ID生成未声明流程。case ID只可用于日志、exact coverage集合和fixture lookup。最终必须对每个execution的完整`stepOutcomes`以及`final.liveRows/tombstones/receipts/pages/digests/calls/observations`逐项literal `toEqual`；不得只比较长度、regex、部分shape、累计总calls或由运行时反算expected。receipt replay必须在`final.receipts`中重复声明原literal receipt；page cursor缺省在fixture写`null`，test比较production property absent语义。

JSON中不得出现`undefined`；只有`explicit_undefined` constructor在内存中创建一个own enumerable `undefined` property。fixture只含synthetic safe metadata、无secret/prompt/endpoint/header/path/callback/runtime id。ACT-008只读复用seed facts；它不能修改本fixture或把这些seed称作attachment/Host evidence。

### 7.2 Exact 22 cases

| ID | 类别 | Oracle |
|---|---|---|
| `ADM-01-binding-construct` | positive | 两provider binding重算ref/digest exact，detached/frozen，registryResolve=0 |
| `ADM-02-binding-drift` | negative | ref/descriptor/digest/extra四种tamper均`MODEL_INPUT_INVALID`，所有Admin call 0 |
| `ADM-03-model-create` | positive | revision1、snapshot/receipt/digests exact，一次create/commit |
| `ADM-04-model-create-replay` | idempotency | same key/preimage原receipt，revision/effect不增 |
| `ADM-05-model-create-key-conflict` | negative | same key/different definition为`IDEMPOTENCY_CONFLICT`，Clock/Store新effect 0 |
| `ADM-06-model-create-existing` | negative | new key/same modelId为`MODEL_ALREADY_EXISTS` |
| `ADM-07-model-get-isolation` | security | exact own ref成功；foreign/absent/crafted singleton ref同形`MODEL_NOT_FOUND` |
| `ADM-08-model-list-filter` | positive | enabled/providerId/adapterRef exact filters、fixed raw order、safe summaries |
| `ADM-09-model-list-sparse` | boundary | first raw row为purpose catalog时允许empty+cursor，不overscan |
| `ADM-10-model-update` | positive | same modelId、revision N→N+1、patch/changed digest exact |
| `ADM-11-model-update-invalid` | negative | exact 6-row submatrix逐项声明id change、capability expansion、new-key no-op、bad ref、explicit undefined、extra；每row独立fresh initial且final零mutation |
| `ADM-12-model-update-race` | concurrency | same revision两update仅一winner；loser revision conflict、无自动retry |
| `ADM-13-purpose-first-bind` | positive | expected 0直接create singleton revision1、entry有序、query/target lookup=0 |
| `ADM-14-purpose-bind-replay` | idempotency | A→B→A same key/preimage在query/resource read前返回A原receipt，catalog revision/effect不增 |
| `ADM-15-purpose-bind-conflict` | negative | same key/different target冲突；new-key exact no-op input invalid |
| `ADM-16-purpose-bind-race` | concurrency | 两个closed operation直接update同catalog revision，仅一winner；loser refresh、application query=0 |
| `ADM-17-purpose-get-clear-rebind` | positive | get exact binding；clear删entry留singleton；新revision可rebind |
| `ADM-18-purpose-boundary` | boundary | exact 7-row submatrix逐项声明64-byte/empty/65-byte与128/129/duplicate/unsorted；接受row的final literal truth与拒绝row零write分别独立比较 |
| `ADM-19-model-delete` | positive | hardcoded declaration exact并消费ITEM-06 factory；0/0 guard + one target commit；revision N→N+1 tombstone；purpose未改 |
| `ADM-20-delete-bind-race` | concurrency | delete与bind可各自提交；stale weak entry显式保留，无active-reference claim |
| `ADM-21-crash-replay` | recovery | exact 3-row submatrix分别声明ledger prepare/resource commit/receipt finalize fault、首轮outcome、原key replay与changed-preimage conflict；final receipts/digests/calls证明无第二resource commit/new key |
| `ADM-22-restart-redaction` | recovery/security | exact 3-row submatrix分别声明same-owner restart、snapshot/error/fixture三source redaction observations、registry absence；final rows/ledger receipts保留且resolve/freeze/dispatch均0 |

fixture literal canonical JSON/digests以本页preimage由test-only Node `createHash("sha256")`一次独立计算后手写；生产test复算actual并与fixture literal比较，但不得运行时生成expected、写文件或调用production digest得到expected。每个normal execution与complex subcase都必须显式写出`final`七个字段，即使某个数组为空或call count为0；顶层case aggregate不能替代逐subcase oracle。

### 7.3 Allowlist、命令与 Definition of Done

#### 7.3.1 唯一允许修改

恰好五个文件，均`create_or_modify`：

- `packages/sdk/src/model/domain/model.ts`
- `packages/sdk/src/model/admin-registration.ts`
- `packages/sdk/src/model/application/model-admin.ts`
- `packages/sdk/test/fixtures/item-03/model-resolution-v1.json`
- `packages/sdk/test/item-03/model-admin.test.ts`

禁止修改docs、package/lock/API report、任何ITEM-02/06 source/test、ACT-001 provider source、ACT-005/006 Credential、ACT-008 resolution、Rust/Tauri、examples、其他fixture/test。若accepted predecessor实际要求额外产品文件，停止并先修订设计；不得扩大allowlist。

#### 7.3.2 Exact argv

全部`cwd=/Users/yijunwang/code/prologue`、expected exit `0`：

1. VAL-ITEM-03-024，timeout 180s：

   ```bash
   node node_modules/vitest/vitest.mjs run --no-cache --pool=forks --maxWorkers=1 packages/sdk/test/item-03/model-admin.test.ts
   ```

2. VAL-ITEM-03-025，timeout 180s：

   ```bash
   node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/domain/model.ts packages/sdk/src/model/admin-registration.ts packages/sdk/src/model/application/model-admin.ts packages/sdk/test/item-03/model-admin.test.ts
   ```

3. VAL-ITEM-03-026，timeout 60s：

   ```bash
   git diff --check -- packages/sdk/src/model/domain/model.ts packages/sdk/src/model/admin-registration.ts packages/sdk/src/model/application/model-admin.ts packages/sdk/test/fixtures/item-03/model-resolution-v1.json packages/sdk/test/item-03/model-admin.test.ts
   ```

仓库当前没有本任务可独立运行的lint配置，不得为凑lint新增依赖。aggregate `VAL-ITEM-03-002`等待ACT-008完成，不是本任务DoD。

#### 7.3.3 Definition of Done

- [ ] `DOD-01` 恰好五个allowlist文件变化，无package/lock/docs/Rust/其他Action产品改动。
- [ ] `DOD-02` provider durable binding只含safe descriptor/ref/digest，重算漂移fail closed；无`ExactRef<"provider">`、callback/runtime id/latest lookup。
- [ ] `DOD-03` kind=`model`唯一registration、codec、shared ledger、query/delete service和bounded singleton purpose catalog完成；hardcoded declaration消费ITEM-06唯一no-active factory；无本地adapter/Map/第二registry/cursor。
- [ ] `DOD-04` Definition/Patch/Filter/Summary closed canonical bytes、domain preimage、changed fields、public projections与error policy逐字匹配本页/Contract。
- [ ] `DOD-05` Model CRUD与purpose bind/get/clear/rebind的CAS/idempotency/concurrency/owner隔离通过；bind/clear ledger-first且application query=0，A→B→A返回原receipt；new-key no-op与variant混用拒绝。
- [ ] `DOD-06` Model no-active declaration只证明当前无active relation；declaration不可由runtime覆盖，ITEM-06 factory的不可逆target-row effect不重复；delete/bind竞态保留stale weak entry且不做跨行安全声明。
- [ ] `DOD-07` crash三个窗口与same-owner restart只用原key恢复，rows/ledger durable；adapter availability仍未声称。
- [ ] `DOD-08` FX-ITEM-03-005 strict closed schema、exact 22顶层IDs与exact 19 nested subcase IDs全部通过；normal/submatrix runner逐项消费fixture literal，不以caseId隐藏流程；每个execution的final live/tombstone/receipt/page/digests/calls/observations完整`toEqual`；无敏感/owner/path/callback。
- [ ] `DOD-09` `registryResolve=freeze=networkDispatch=0`在全部case成立；ACT-008/WO-ITEM-06-005没有被复制或scripted伪造。
- [ ] `DOD-10` VAL-ITEM-03-024/025/026全0退出；reviewer可仅凭本页、accepted source和五file diff复验。

## 8. 失败与恢复

- validation、foreign owner、binding drift、no-op或declaration composition失败都在对应Admin/Store副作用前退出；不得放宽schema或写兼容row。
- mutation已进入accepted shared ledger后只用原command identity恢复；prepared/commit/finalize outcome不确定时不得生成新key、重采Clock、重跑patch或猜current revision。
- Model delete成功后tombstone不可回滚或原地复活；purpose weak singleton可保留stale ref，后续ACT-008必须拒绝，不能在恢复时跨行修复。
- process restart恢复durable catalog/ledger，但不证明provider callback已attach；本任务保持`registryResolve=freeze=networkDispatch=0`。
- 若accepted predecessor export、preimage、error、file owner或allowlist漂移，停止并先修订source Contract；只回退本页五个产品allowlist文件且不覆盖并行修改。

## 9. 开工顺序

1. 本页现为`ready / done / accepted`，四个前置与exact五文件验收均已完成；后续任务只消费accepted source/export，不重开本实现。
2. 先核对source exports，再一次性实现domain→registration→application→fixture/test；不从未来public facade倒推。
3. validation/preimage/source drift时停止，报告exact file/export/Contract冲突；不写兼容shim或第二owner。
4. 命令失败保留聚焦diff供review，不删断言、不改fixture expected制造通过。
5. 完成后只报告五个changed files、三条命令结果与未决项；不创建额外证据、manifest或结果目录。
