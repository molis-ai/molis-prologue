# WO-ITEM-05-004 Contract Admin / CAS persistence

> 本文件是本 Work Order 的唯一技术需求书。执行者只读取本文件与第 2.2 节列出的 current accepted source，不从历史 SDK、未来 ProductFunction、相邻 Item 或聊天记录补猜 codec、CAS、cursor、delete、error或owner语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 唯一执行 blocker | `无`；exact五文件已实现并独立复审accepted |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-001` / `BEH-ITEM-05-002`、`BEH-ITEM-05-007` |
| Registration schema | `1` |

**完成裁决：`ready / done`。** WO-001/002/003与ITEM-06 owner corrections均已accepted；本页exact五文件实现也已通过冻结六门、focused 30/30、strict、whitespace、check-docs及独立代码复审。generic invalid rejection、summary 524288、active-only codec、24-case literal/durable/calls、10个真实behavior mutants、same-key no-op replay、metadata/cross-link adversarial与CAS/sparse/recovery均闭合。本任务仍只消费`AdminReferenceTruthAdapter<"contract", ...>`，没有实现ProductFunction relation repository、第二ledger/cursor/owner或额外流程文件。

### Final exact5 audit closure

- **Test truth closed：** 24 cases逐字段消费fixture literal outcome、durable、command/receipt/snapshot/page与13项call counts；ADM-10是真sparse raw page；MUT-01～10均由test-local behavior seam真实扰动并由声明的`killedBy` case literal mismatch杀死，不再依赖source字符串。ADM-15证明same-key rejected-r1 replay的resource/reducer/Clock/commit/durable delta全0。
- **Source behavior closed：** application无pre-get/catch-all；same-definition在generic exact-current prepare返回canonical`ADMIN_INPUT_INVALID`并投影`/replacement`；summary ceiling为524288、live codec仅接受active。create/update逐项重算definition/limits/schema/canonical metadata并fail closed，forged upstream error与success cross-link drift均拒绝。

以上是对既有CTR-ITEM-05-001行为和验收真实性的纠偏，不新增requirement、public error、schema或第二owner。

## 1. 功能与目标

### 1.1 用户结果与唯一 outcome

交付 Contract definition durable Admin：

- `create`在任何Admin I/O前编译closed `ContractDefinition`，以`contractId`创建revision 1 active row；
- `update`只替换caller exact revision，禁止rename、no-op、latest lookup或automatic retry；
- `get/list`只返回active immutable Contract snapshot，list保持ITEM-06 one-raw-page sparse/opaque-cursor语义；
- `delete`固定`deny_while_referenced`，通过注入的reference-truth owner guarded tombstone；
- mutation由ITEM-06唯一durable ledger/CAS owner执行，restart后same key重放原terminal truth。

本 Action创建一个ITEM-05 application service、一个窄repository Port和一个ITEM-06 adapter；不创建第二Store、ledger、cursor或reference index。

### 1.2 Adeptify classification

| 分类 | 裁决 |
|---|---|
| 迁移 | 不直接迁移源码；Adeptify registry是process-local handle/WeakMap加外部`persist` callback，没有本任务所需CAS、durable ledger、delete guard或opaque cursor |
| 借鉴 | 保留register前验证、durable descriptor与process callback分离、get/list返回detached projection三个行为 |
| partial | `registerInput/registerOutput`对应本任务create的一部分；Adeptify restart后descriptor仍可读的用户结果继续保留 |
| greenfield | update/delete/CAS、owner-isolated idempotency、stored-record codec、sparse cursor、guarded tombstone、error projection与fixture均为Prologue-owned |

不复制Adeptify源码；无需VENDOR登记。

### 1.3 明确非目标

- 不实现schema compiler或instance validation；只调用WO-001 compiler，WO-002 value-validator call count固定0。
- 不attach/resolve/invoke semantic callback；WO-003 registry call count固定0。
- 不实现ProductFunction Admin/relation transaction/prepare/freeze/run、public facade、Operation/Event/ResultResource或Provider。
- 不创建generic Admin algorithm、第二ledger、cursor parser/signer/cache、tombstone owner、ExactRef/SHA/error owner、reverse index、Map/mutex/queue或background retry。
- CRUD snapshot不是dispatch authorization、freeze receipt、reference guard或attachment lease；不得增加`usable/current/latest/attached`字段。
- 不新增package export、API report、example、dependency、lockfile、compat/vendor或结果归档。

## 2. 必要背景与系统边界

### 2.1 Owner与完整调用链

```text
future ContractApi（WO-013）
→ ContractAdminServiceV1（application；public-shaped input/output/error owner）
→ compileContractDefinitionV1（WO-001；pure、I/O前）
→ ContractRepositoryPortV1（窄内部Port）
→ createContractRepositoryAdapterV1（本Action adapter）
   ├─ domain definition/snapshot/query codecs
   ├─ one createAdminMutationLedger
   ├─ createAdminMutationService（create/update）
   ├─ createAdminQueryService（get/list）
   └─ createAdminDeleteService（same ledger + injected referenceTruth）
→ AtomicStore / Clock Host boundary
→ generic snapshot/receipt/page/error
→ adapter/application closed cross-link validation
→ ITEM-05 immutable snapshot/delete receipt/page/error
```

- ITEM-05 application是Contract public command和domain error的唯一owner。
- 本Action adapter是Contract domain codec/registration composition唯一owner。
- ITEM-06是ledger、CAS、stored-record outer union、query/cursor、delete/tombstone algorithm唯一owner。
- 注入的`AdminReferenceTruthAdapter`背后relation repository是reference add/remove/delete linearization唯一owner；本任务只调用，不实现。
- Host是durable storage、Clock和opaque cursor真实性的最终owner。

### 2.2 Current accepted direct source

| Source | 本任务消费的 exact fact |
|---|---|
| `function/domain/contract.ts`（WO-001 done） | `compileContractDefinitionV1`与compiled definition/fingerprints |
| `test/fixtures/item-05/contracts-valid-v1.json`、`contracts-hostile-v1.json`（WO-001 done） | FX-001 three seed definitions、hostile definitions与literal compiler oracle |
| `kernel/identity.ts`、`kernel/sha256.ts` | `OwnerScope`、`ExactRef`与唯一sync SHA helper |
| `kernel/admin/snapshot.ts` | `AdminSnapshotCodec`、`canonicalizeAdminDefinition`、immutable snapshot |
| `kernel/admin/mutation-service.ts` | one durable ledger、create/update service与receipts |
| `kernel/admin/queries.ts` | exact get、one raw page、opaque cursor、sparse result |
| `kernel/admin/delete-policy.ts`、`delete-service.ts` | injected reference truth、deny policy、guarded tombstone/delete receipt |
| `kernel/admin/stored-record.ts`、`tombstone.ts` | outer live/tombstone codec与nested tombstone codec |
| `kernel/admin/errors.ts`、`kernel/runtime-error.ts` | accepted generic/Host safe error vocabulary |
| `host/contract.ts`、`storage/atomic-store.ts` | `AtomicStorePort`/`ClockPort`/`StablePage`与accepted commit fingerprint owner |

其中`mutation-service.ts`必须先由`WO-ITEM-06-002-B` accepted，令update prepare closed allowlist包含既有`ADMIN_INPUT_INVALID`；`queries.ts`必须先由`WO-ITEM-06-003-A` accepted，令filter/summary max分别为65536/524288。ITEM-06 WO-005/006、freeze/attachment及ITEM-03/04不进入本调用链。若任一列出的path/export/signature不符，产品diff保持0并由对应owner最小修订；不得复制或shim。

### 2.3 Consumers与reference truth

| Consumer | 消费边界 |
|---|---|
| WO-006 ProductFunction Admin | 只保存exact active Contract refs；其relation repository未来实现本Port注入的reference-truth transaction |
| WO-007/008 prepare/run | 使用另行冻结的exact Contract snapshot/use guard；不把CRUD snapshot当dispatch lease |
| WO-013 public facade | 只投影`ContractAdminServiceV1`，不export repository/adapter/codec/generic Admin |
| ITEM-03/14/20/21/27 | 只消费public Contract/ref/snapshot；禁止deep import |

ACT-004可在production wiring前完成：factory要求caller显式注入`AdminReferenceTruthAdapter`，focused test用scripted closed adapter证明调用/错误/linearization Contract。不存在adapter时factory失败；禁止fallback到`createNoActiveReferenceTruthAdapter`，因为Contract未来有ProductFunction active reference path。

## 3. 架构位置与调用链

### 3.1 Exact public projection

`contract-admin.ts`是下列public-shaped CRUD types的唯一current source owner；本WO不声明或export
aggregate `ContractApi`，WO-013 later把这五个methods组合进完整facade且不重定义这些types。

```ts
declare const contractType: unique symbol;

export interface ContractSnapshot<T> {
  readonly ref: ExactRef<"contract">;
  readonly definition: ContractDefinition;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly state: "active";
  readonly [contractType]?: T;
}

export interface DefinitionMutationReceipt<
  K extends "contract" | "product-function",
> {
  readonly previousRef: ExactRef<K>;
  readonly ref: ExactRef<K>;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly state: "tombstoned";
}

export interface ContractCreateInput<T> {
  readonly definition: ContractDefinition;
  readonly idempotencyKey: string;
}

export interface ContractUpdateInput<T> {
  readonly ref: ExactRef<"contract">;
  readonly expectedRevision: number;
  readonly replacement: ContractDefinition;
  readonly idempotencyKey: string;
}

export interface ContractDeleteInput {
  readonly ref: ExactRef<"contract">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ContractListInput {
  readonly direction?: "input" | "output";
  readonly limit: number;
  readonly cursor?: string;
}
```

Create/update不公开generic receipt、changed-fields digest或memory replay flag。Delete不返回old definition，且`tombstoned`从不出现在`ContractSnapshot`。

### 3.2 Repository Port与adapter factory

`contract-repository.ts` exact surface：

```ts
export interface ContractStoredDefinitionV1 {
  readonly schemaVersion: 1;
  readonly compiled: CompiledContractDefinitionV1;
}

export interface ContractRepositoryFilterV1 {
  readonly schemaVersion: 1;
  readonly direction: "input" | "output" | null;
}

export interface ContractRepositoryWriteResultV1 {
  readonly snapshot: ContractSnapshot<unknown>;
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface ContractRepositoryDeleteResultV1 {
  readonly previousRef: ExactRef<"contract">;
  readonly tombstoneRef: ExactRef<"contract">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface ContractRepositoryPortV1 {
  create(input: Readonly<{
    resourceId: string;
    compiled: CompiledContractDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryWriteResultV1>;
  update(input: Readonly<{
    ref: ExactRef<"contract">;
    expectedRevision: number;
    replacement: CompiledContractDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryWriteResultV1>;
  delete(input: Readonly<{
    ref: ExactRef<"contract">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryDeleteResultV1>;
  get(ref: ExactRef<"contract">): Promise<ContractSnapshot<unknown>>;
  list(input: Readonly<{
    filter: ContractRepositoryFilterV1;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ContractSnapshot<unknown>>>;
}

export type ContractReferenceTruthPortV1 =
  AdminReferenceTruthAdapter<"contract", ContractStoredDefinitionV1>;
```

`adapters/contract-admin-repository.ts`导出：

```ts
export function createContractRepositoryAdapterV1(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  referenceTruth: ContractReferenceTruthPortV1;
}>): ContractRepositoryPortV1;
```

Options必须closed plain own-data；referenceTruth必须有callable `inspect/commitTombstone`。Factory只创建一次ledger/mutation/query/delete services并返回frozen five-method adapter；method调用不得重建ledger/service。

### 3.3 Application service

```ts
export interface ContractAdminServiceV1 {
  create<T>(input: ContractCreateInput<T>): Promise<ContractSnapshot<T>>;
  update<T>(input: ContractUpdateInput<T>): Promise<ContractSnapshot<T>>;
  delete(input: ContractDeleteInput): Promise<DefinitionMutationReceipt<"contract">>;
  get<T>(ref: ExactRef<"contract">): Promise<ContractSnapshot<T>>;
  list(input: ContractListInput): Promise<StablePage<ContractSnapshot<unknown>>>;
}

export function createContractAdminServiceV1(input: Readonly<{
  repository: ContractRepositoryPortV1;
}>): ContractAdminServiceV1;
```

Factory和每个method input都closed plain own-data，拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy trap/explicit undefined。所有return递归detached/frozen，不保留caller、codec、repository或Store alias。

## 4. 技术逻辑

### 4.1 Resource identity与method顺序

- kind exact `contract`；resource ID exact等于compiled `definition.contractId`，不prefix/lowercase/normalize。
- create：outer shape → compiler → repository create一次。definition与key同时非法时compiler issue优先；invalid definition repository call 0。
- update：outer/ref/expected shape → compiler replacement → `replacement.contractId===ref.id` → repository update一次。application不得在repository update前调用get，也不得catch-all吞掉任何repository error。generic ledger-first exact-current callback才比较definition fingerprint；same definition以terminal `ADMIN_INPUT_INVALID`返回并由application投影`CONTRACT_INVALID` no-op。CAS loser不重读/retry/latest。
- delete：outer/ref/expected shape → repository delete一次；policy/capability/reference/digest不能来自public input。
- get：只用caller exact ref；stale revision不查latest。
- list：direction absent映射internal null；limit `1..200`；cursor absent或opaque UTF-8 `1..4096` bytes。Adapter调用generic list一次，不扫描后页补满。
- update/delete要求`ref.revision===expectedRevision`，且base最大`2147483646`；最大revision不能再mutation，fail closed为`RECONCILIATION_REQUIRED`。

### 4.2 Domain codecs与registration facts

`UTF8`无BOM；`FRAME`为4-byte unsigned big-endian length + bytes。Production SHA只调用accepted `sha256Digest`。

```text
definitionBytes =
  UTF8("prologue-contract-admin-definition-v1\0")
  || FRAME(UTF8(compiled.definitionCanonicalJson))

patchFingerprint = SHA256(
  UTF8("prologue-contract-admin-patch-v1\0")
  || FRAME(UTF8(replacement.definitionCanonicalJson))
)

createChangedFieldsDigest = SHA256(UTF8(
  "prologue-contract-admin-changed-fields-v1\0" +
  "[\"contractId\",\"direction\",\"schemaDialect\",\"schema\",\"semanticValidator\",\"limits\"]"
))

updateChangedFieldsDigest = SHA256(UTF8(
  "prologue-contract-admin-changed-fields-v1\0" +
  "[\"direction\",\"schemaDialect\",\"schema\",\"semanticValidator\",\"limits\"]"
))
```

Definition codec exact：kind `contract`、schemaVersion `contract-admin-definition-v1`、max `524288` bytes。`parse`重跑WO-001 compiler并返回fresh compiled wrapper；`canonicalBytes`连续两次必须byte-identical。Caller compiled metadata drift为`CONTRACT_MISMATCH`。

Nested live snapshot codec exact：codecId `contract-admin-snapshot`、version `1`。Bytes为：

```text
UTF8("prologue-contract-admin-snapshot-record-v1\0")
|| FRAME(UTF8(fixedHeaderJson))
|| FRAME(UTF8(compiled.definitionCanonicalJson))
```

Header fixed key order为`schemaVersion,kind,id,revision,appId,ownerSubjectId,state,fingerprint,createdAtMs,updatedAtMs`；state只`active`。Decode要求exact tag/two frames/no trailing、fatal UTF-8、closed header，重建optional `semanticValidator`（canonical null映射property absent），重跑compiler与accepted immutable snapshot helper，最后encode byte-identical。Outer live/tombstone只调用ITEM-06 `createAdminStoredRecordCodec`和`createAdminTombstoneCodec`，不复制其bytes。

Filter codec fixed `{schemaVersion:1,direction:null|"input"|"output"}`，max `512`；summary max `524288`，stable sort exact `['id','revision']`。Summary canonical bytes绑定exact ref、state、三个domain fingerprints与definition canonical JSON。Registration facts：version `1`、delete capability `enabled`、policy `deny_while_referenced`、one shared ledger、required injected referenceTruth。

### 4.3 Adapter control

1. Factory：validate options/codecs → stored-record codec → one ledger → mutation service → query service → delete service with same ledger/referenceTruth。
2. Create canonicalizes `ContractStoredDefinitionV1` once，passes fixed create changed-fields digest。
3. Update validates/recompiles replacement、computes patch fingerprint，passes fixed update digest；`prepareNextDefinition`只在generic current live/CAS checks后验证ID/no-op。ID drift仍是internal `CONTRACT_MISMATCH`；same-definition返回closed `{outcome:"rejected",error:createAdminError({code:"ADMIN_INPUT_INVALID"})}`并由shared ledger写prepare `rejected-r1`；其他情况returns replacement canonical definition。application不预读current。
4. Delete delegates exact ref/expected/key to same-ledger delete service。
5. Get/list delegate once and validate every owner/ref/state/fingerprint/definition cross-link before domain projection。

Generic internal `CONTRACT_MISMATCH`、malformed codec callback或impossible receipt一律投影public `RECONCILIATION_REQUIRED`，不返回partial output。Application不得importStore/Clock/generic service factories；Port不得持有state。

### 4.4 Errors

`contract-admin.ts`拥有唯一domain error factory；它只重建accepted closed `ContractSchemaError`、
`AdminError`和`RuntimeHostError` shape，不按任意object的name/message/stack猜code：

| Accepted source / trigger | ITEM-05 code | retry / recovery |
|---|---|---|
| compiler；local input；Admin `ADMIN_INPUT_INVALID\|QUERY_INVALID`；Host `RUNTIME_OPTIONS_INVALID` | `CONTRACT_INVALID` | `never / fix_input` |
| Admin `RESOURCE_ALREADY_EXISTS` | `CONTRACT_ALREADY_EXISTS` | `never / fix_input` |
| Admin `RESOURCE_NOT_FOUND\|RESOURCE_TOMBSTONED`；Host `NOT_FOUND` | `CONTRACT_NOT_FOUND` | `never / refresh_ref` |
| Admin `REVISION_CONFLICT\|REF_STALE\|FINGERPRINT_MISMATCH`；Host `REVISION_CONFLICT`；delete guard/resource race | `CONTRACT_REVISION_CONFLICT` | `never / refresh_ref` |
| Admin `RESOURCE_IN_USE` | `CONTRACT_IN_USE` | `never / remove_references` |
| Admin/Host `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` | `never / fix_input` |
| Admin/Host `CURSOR_INVALID` | `CURSOR_INVALID` | `never / refresh_ref` |
| Host `STORAGE_UNAVAILABLE\|CLOCK_UNSAFE\|HOST_TRANSPORT_UNAVAILABLE` | `CONTRACT_ADMIN_UNAVAILABLE` | `never / reconcile` |
| 其他Admin/Host code、storage corrupt、malformed/foreign/unknown error、codec/cross-link/success drift或revision overflow | `RECONCILIATION_REQUIRED` | `never / reconcile` |

Compiler issues保持WO-001 exact code/path。其他input errors使用one safe issue
`{code:"CONTRACT_ADMIN_INPUT_INVALID",path}`；rename使用existing `CONTRACT_ID_INVALID` +
`/replacement/contractId`，update repository返回的`ADMIN_INPUT_INVALID`使用Admin issue + `/replacement`，cursor使用Admin issue + `/cursor`。同码若来自create/get/list/delete或malformed local input仍按对应method context使用既有path；不得靠application pre-get区分no-op。
只有accepted caller ref的not-found/revision/in-use error附detached `contractRef`；只有invalid附`issueRefs`，
其他codes二者均absent。Error enumerable keys exact `code,retry,recovery`加存在时的
`contractRef/issueRefs`；`name/message` non-enumerable，message exact code，stack undefined，无raw cause、
owner、definition/schema/key/cursor/current revision/reference set/Store bytes/absolute path。

## 5. Contract

### CTR-ITEM-05-001

**Surface：** WO-001 pure compiler加本WO `ContractAdminServiceV1`、`ContractRepositoryPortV1`与ITEM-06 adapter。Public Contract facade由WO-013 later projection。

**输入 / 输出：** create/update/delete/get/list inputs按shared types；success为active snapshot、stable page或tombstone delete receipt。Mutation exact ref/CAS/idempotency，query exact ref/opaque cursor；无latest、partial result或public owner override。

**稳定错误：** 第4.4节九个codes/policies、compiler issue与closed Admin issue；raw ITEM-06/Host errors不穿透。

**Mock / 消费方：** focused test使用deterministic AtomicStore/Clock及scripted referenceTruth；WO-006/007/008、WO-013和ITEM-03/14/20/21/27消费public projection。Mock不声称Host authentication、SQLite crash durability、cursor unforgeability或cross-row transaction安全。

**版本：** Contract Admin registration `1`、definition codec `contract-admin-definition-v1`、snapshot codec `1`。改变resource identity、codec/preimage、CAS/idempotency、cursor page、delete/reference、error mapping或snapshot/receipt shape均为breaking review。

## 6. 行为与边界

### 6.1 State、idempotency与concurrency

```text
absent --create--> active revision 1
active N --update exact N--> active N+1
active N --delete exact N + referenceCount 0--> tombstone N+1
tombstone --any mutation--> stable error; never resurrect
```

- same owner × command kind × key × command fingerprint重放原terminal；same identity/different fingerprint在resource/reference/Clock前`IDEMPOTENCY_CONFLICT`。
- same-definition update在exact current callback形成prepare `rejected-r1`；same-key replay的resource get/reducer/Clock/resource commit均0，返回同一public `/replacement` issue。different key可重新读取current并得到同一deterministic invalid，不修改resource revision。
- same revision两个update/delete keys最多一个CAS winner；loser不merge/retry/latest。
- relation add先线性化则delete in-use/guard changed；delete先线性化则future relation add失败。不能双方成功。
- issued exact snapshots保持immutable metadata truth，但不授权future dispatch；active use guard/freeze由后续owner另行取得。
- caller mutation、concurrent object insertion order或restart不改变compiled/domain/generic fingerprints。

### 6.2 Crash、cancel与recovery

- compiler/ledger prepare前crash无durable mutation；same valid command可同key重发。
- prepared后crash由ITEM-06 durable intent恢复，不重跑patch reducer/Clock/reference inspect替换intent。
- resource/tombstone commit后response loss由same key terminal replay证明；无法证明时返回unavailable/reconciliation，不猜成功或自动再提交。
- caller丢弃Promise不撤销已进入generic service的command/query；API无AbortSignal/timer/deadline。
- cursor由Host single-use；response loss/projection failure后不自动replay token，只能无cursor开启新window。
- tombstone不rollback、physical delete或recreate。Storage corrupt不repair/delete row。

### 6.3 Security

- OwnerScope/Store/Clock/referenceTruth/policy/capability/digest只由composition注入；public extra字段closed reject。
- error/receipt/log不含definition/schema/canonical JSON/key/cursor/owner/reference IDs/count/Store bytes/raw cause/absolute path。
- no filesystem/network/environment/secret/schema execution；Host是storage/clock/cursor最终边界。
- 禁止consumer deep import repository/adapter/generic Admin；禁止Map/mutex/reverse index/latest/last-writer-wins。

## 7. 验收

### 7.1 唯一五文件 allowlist

1. `packages/sdk/src/function/application/contract-admin.ts`
2. `packages/sdk/src/function/ports/contract-repository.ts`
3. `packages/sdk/src/function/adapters/contract-admin-repository.ts`
4. `packages/sdk/test/fixtures/item-05/contract-admin-v1.json`
5. `packages/sdk/test/item-05/contract-admin.test.ts`

Denylist：WO-001/002/003 outputs、其他ITEM-05 source/test/fixture、ITEM-02/06 source、ProductFunction/relation implementation、public/testing entrypoint、Host/Rust/Tauri、package/lock/config/export/API report、其他Item、artifact/evidence/vendor/migration。Target预先存在且owner未知时停止。

### 7.2 FX-ITEM-05-012

Fixture path `contract-admin-v1.json`，root keys exact `schemaVersion,fixtureId,seeds,cases,mutants`；schemaVersion `1`、fixtureId `FX-ITEM-05-012`。Seeds exact `contract-a,contract-b,contract-c`，只引用FX-001 cases `scalar-null,object-closed,semantic-validator`并携带literal domain/admin fingerprints；不复制schema正文或source hash。

Fixture closed value shape（`FxRef` keys exact `kind,id,revision`）：

```ts
interface FxRef {
  readonly kind: "contract" | "admin-mutation-receipt";
  readonly id: string;
  readonly revision: number;
}

interface FxSeed {
  readonly seedId: "contract-a" | "contract-b" | "contract-c";
  readonly sourceCaseId: "scalar-null" | "object-closed" | "semantic-validator";
  readonly definitionFingerprint: `sha256:${string}`;
  readonly adminDefinitionFingerprint: `sha256:${string}`;
  readonly patchFingerprint: `sha256:${string}`;
  readonly createChangedFieldsDigest: `sha256:${string}`;
  readonly updateChangedFieldsDigest: `sha256:${string}`;
}

type FxDefinitionSource =
  | Readonly<{ kind: "valid"; seedId: FxSeed["seedId"] }>
  | Readonly<{ kind: "hostile"; sourceCaseId:
      "contract-id-invalid" | "definition-extra-key" | "precedence-contract" }>;

type FxCommand =
  | Readonly<{ commandId: string; kind: "create";
      definitionSource: FxDefinitionSource; key: string }>
  | Readonly<{ commandId: string; kind: "update"; ref: FxRef;
      expectedRevision: number; definitionSource: FxDefinitionSource; key: string }>
  | Readonly<{ commandId: string; kind: "delete"; ref: FxRef;
      expectedRevision: number; key: string }>
  | Readonly<{ commandId: string; kind: "get"; ref: FxRef }>
  | Readonly<{ commandId: string; kind: "list";
      direction: "input" | "output" | null; limit: number;
      cursorToken: "absent" | "opaque-a" | "consumed-a" }>;

type FxSchedule =
  | Readonly<{ kind: "serial"; order: readonly string[] }>
  | Readonly<{ kind: "parallel"; lanes: readonly (readonly string[])[] }>
  | Readonly<{ kind: "fault"; order: readonly string[]; commandId: string;
      point: "before-prepared" | "after-prepared" | "after-resource-commit";
      restart: boolean }>
  | Readonly<{ kind: "reference-race"; order: readonly string[];
      commandId: string; winner: "add" | "delete" }>
  | Readonly<{ kind: "promise-drop"; order: readonly string[]; commandId: string }>;

interface FxCase {
  readonly caseId: string;
  readonly commands: readonly FxCommand[];
  readonly schedule: FxSchedule;
  readonly expected: Readonly<{
    outcome: "snapshot" | "delete_receipt" | "page" | "error";
    code: "CONTRACT_INVALID" | "CONTRACT_ALREADY_EXISTS" |
      "CONTRACT_NOT_FOUND" | "CONTRACT_REVISION_CONFLICT" |
      "CONTRACT_IN_USE" | "IDEMPOTENCY_CONFLICT" | "CURSOR_INVALID" |
      "CONTRACT_ADMIN_UNAVAILABLE" | "RECONCILIATION_REQUIRED" | null;
    ref: FxRef | null;
    previousRef: FxRef | null;
    itemRefs: readonly FxRef[];
    commandFingerprint: `sha256:${string}` | null;
    mutationReceiptRef: FxRef | null;
    snapshotDigest: `sha256:${string}` | null;
    nextCursor: "opaque-a" | null;
    durable: Readonly<{ resourceRevision: number | null;
      resourceState: "absent" | "active" | "tombstoned";
      ledgerState: "absent" | "prepared" | "committed" | "rejected" }>;
    calls: Readonly<{ compiler: number; adminCreate: number; adminUpdate: number;
      adminDelete: number; adminGet: number; adminList: number; clock: number;
      storeGet: number; storeCommit: number; referenceInspect: number;
      referenceCommit: number; valueValidator: 0; attachmentRegistry: 0 }>;
  }>;
}
```

Every command ID is non-empty/unique within its case；schedule只引用同case command IDs且每个command恰好执行一次，replay用两个same-key commands表达。`direction:null`只表示public property absent；test不得把null传入public API。Cursor fixture只保存alias，不保存Host token。合法key UTF-8 `1..64` bytes；invalid key sentinel exact `"bad key"`。Expected refs、fingerprints、cursor alias、durable state与call counts全为literal oracle。

Focused runner必须对**每个24 case**逐字段消费其`expected`，不能只按outcome分支挑选部分字段：`code,ref,previousRef,itemRefs,commandFingerprint,mutationReceiptRef,snapshotDigest,nextCursor,durable.resourceRevision,durable.resourceState,durable.ledgerState`全部与literal exact比较；nullable字段也必须断言exact null/absence，不得用placeholder、candidate输出回填或“oracle值占位时跳过”。`calls`的13个字段逐一exact equality，既不能只验0/非0，也不能对`adminUpdate`、race、crash或promise-drop设special-case跳过；若schedule需要分invocation计数，test先按fixture定义聚合到同一exact字段再比较，不修改fixture语义。

Case IDs exact 24：

```text
ADM-01-registration,ADM-02-create,ADM-03-create-replay,
ADM-04-create-key-conflict,ADM-05-create-existing,ADM-06-create-invalid,
ADM-07-get-exact,ADM-08-get-stale-or-tombstone,ADM-09-list-direction,
ADM-10-list-sparse-page,ADM-11-list-cursor-invalid,ADM-12-update,
ADM-13-update-replay,ADM-14-update-rename,ADM-15-update-noop,
ADM-16-update-cas-race,ADM-17-delete,ADM-18-delete-replay,
ADM-19-delete-in-use,ADM-20-delete-add-race,ADM-21-delete-double-race,
ADM-22-crash-prepared-restart,ADM-23-host-failure-redaction,
ADM-24-caller-mutation-promise-drop
```

Each case closed fields exact `caseId,commands,schedule,expected`。Expected包含outcome、safe code/ref/page、durable state与call counts；value-validator/attachment calls恒0。Positive create/get/list/update/delete、invalid/compiler-first、same-key replay/conflict、stale/no-op/rename、sparse/cursor、CAS/delete/reference races、prepared/restart、redaction/detach全部有literal oracle。

Mutants exact 10且每项有non-empty `killedBy` case IDs：

```text
MUT-01-skip-compiler,MUT-02-prefix-resource-id,MUT-03-allow-rename,
MUT-04-latest-get,MUT-05-ledger-per-method,MUT-06-no-active-fallback,
MUT-07-auto-retry-cas,MUT-08-tombstoned-snapshot,
MUT-09-refill-sparse-page,MUT-10-shallow-copy-or-leak
```

每个mutant必须真正替换一个test-local dependency/behavior seam或运行等价mutated harness，使其`killedBy`中的至少一个既有case因literal observable mismatch失败；runner只有观察到该失败才可记录killed。禁止根据production/test source是否包含某字符串、regex/AST存在性、mutant ID或预设布尔值直接`killedMutants.add`；source boundary静态检查只能作为额外guard，不能算kill。十个mutant全部必须被各自声明case真实杀死，且baseline 24 cases先全绿。

Test-local Node SHA oracle先复算definition/patch/changed-fields/snapshot literals，再dynamic import candidate；不得从candidate output生成expected。Scripted referenceTruth只证明closed call/linearization，不能冒充production transaction。

### 7.3 Direct gates

本节六条argv已冻结；owner correction或本WO修复不得增删、改序、换wrapper或用新gate代替。全部`cwd=/Users/yijunwang/code/prologue`、`CI=1 NO_COLOR=1`、timeout `240s`、expected exit `0`；不通过package-manager wrapper。

1. Accepted source/export gate：

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';const p=['packages/sdk/src/function/domain/contract.ts','packages/sdk/test/fixtures/item-05/contracts-valid-v1.json','packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json','packages/sdk/src/kernel/identity.ts','packages/sdk/src/kernel/sha256.ts','packages/sdk/src/host/contract.ts','packages/sdk/src/storage/atomic-store.ts','packages/sdk/src/kernel/runtime-error.ts','packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/snapshot.ts','packages/sdk/src/kernel/admin/mutation-service.ts','packages/sdk/src/kernel/admin/queries.ts','packages/sdk/src/kernel/admin/delete-service.ts','packages/sdk/src/kernel/admin/delete-policy.ts','packages/sdk/src/kernel/admin/stored-record.ts','packages/sdk/src/kernel/admin/tombstone.ts'];if(p.some(x=>!existsSync(x)))throw new Error('UPSTREAM_MISSING');const all=p.map(x=>readFileSync(x,'utf8')).join('\\n');for(const x of['export function compileContractDefinitionV1','export type ExactRef','export type OwnerScope','export function sha256Digest','export interface AtomicStorePort','export interface ClockPort','export function canonicalizeAdminDefinition','export function createAdminMutationLedger','export function createAdminMutationService','export function createAdminQueryService','export function createAdminDeleteService','export interface AdminReferenceTruthAdapter','export function createAdminStoredRecordCodec','export function createAdminTombstoneCodec'])if(!all.includes(x))throw new Error('SURFACE:'+x)"]
```

2. Fixture closed gate：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/contract-admin-v1.json','utf8')),exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),ci='ADM-01-registration,ADM-02-create,ADM-03-create-replay,ADM-04-create-key-conflict,ADM-05-create-existing,ADM-06-create-invalid,ADM-07-get-exact,ADM-08-get-stale-or-tombstone,ADM-09-list-direction,ADM-10-list-sparse-page,ADM-11-list-cursor-invalid,ADM-12-update,ADM-13-update-replay,ADM-14-update-rename,ADM-15-update-noop,ADM-16-update-cas-race,ADM-17-delete,ADM-18-delete-replay,ADM-19-delete-in-use,ADM-20-delete-add-race,ADM-21-delete-double-race,ADM-22-crash-prepared-restart,ADM-23-host-failure-redaction,ADM-24-caller-mutation-promise-drop',mi='MUT-01-skip-compiler,MUT-02-prefix-resource-id,MUT-03-allow-rename,MUT-04-latest-get,MUT-05-ledger-per-method,MUT-06-no-active-fallback,MUT-07-auto-retry-cas,MUT-08-tombstoned-snapshot,MUT-09-refill-sparse-page,MUT-10-shallow-copy-or-leak';if(!exact(x,['schemaVersion','fixtureId','seeds','cases','mutants'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-012'||x.seeds.map(v=>v.seedId).join(',')!=='contract-a,contract-b,contract-c'||x.cases.map(v=>v.caseId).join(',')!==ci||x.mutants.map(v=>v.mutantId).join(',')!==mi||x.mutants.some(v=>!Array.isArray(v.killedBy)||v.killedBy.length===0))throw new Error('FIXTURE');const raw=JSON.stringify(x);if(/authorization|bearer|secret|prompt|responseBody|endpoint|\\/Users\\//i.test(raw))throw new Error('SENSITIVE')"]
```

3. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/contract-admin.test.ts"]
```

4. Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/function/domain/contract.ts","packages/sdk/src/function/application/contract-admin.ts","packages/sdk/src/function/ports/contract-repository.ts","packages/sdk/src/function/adapters/contract-admin-repository.ts","packages/sdk/test/item-05/contract-admin.test.ts"]
```

5. Source boundary：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const a='packages/sdk/src/function/application/contract-admin.ts',p='packages/sdk/src/function/ports/contract-repository.ts',d='packages/sdk/src/function/adapters/contract-admin-repository.ts',s=[a,p,d].map(x=>readFileSync(x,'utf8')).join('\\n');for(const x of['new Map','WeakMap','Date.now','setTimeout','setInterval','node:crypto','crypto.subtle','fetch(','process.env','createNoActiveReferenceTruthAdapter','latest'])if(s.includes(x))throw new Error('FORBIDDEN:'+x);for(const x of['AtomicStorePort','ClockPort','createAdminMutationLedger','createAdminMutationService'])if(readFileSync(a,'utf8').includes(x)||readFileSync(p,'utf8').includes(x))throw new Error('LAYER:'+x)"]
```

6. Scoped whitespace：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';for(const f of['packages/sdk/src/function/application/contract-admin.ts','packages/sdk/src/function/ports/contract-repository.ts','packages/sdk/src/function/adapters/contract-admin-repository.ts','packages/sdk/test/fixtures/item-05/contract-admin-v1.json','packages/sdk/test/item-05/contract-admin.test.ts']){const s=readFileSync(f,'utf8');if(!s.endsWith('\\n')||/[\\t ]+$/m.test(s)||s.includes('\\r'))throw new Error('WHITESPACE:'+f)}"]
```

Definition of Done：

1. 开工时页首已在`WO-ITEM-06-002-B`与`WO-ITEM-06-003-A`均`done / accepted`后恢复`ready / ready`；WO-002/003均`done / accepted`，source gate通过。
2. 五个allowlist paths是全部本任务diff；denylist/upstream/docs零写入。
3. create/update/delete/get/list、codec/registration、one ledger、referenceTruth injection和九code mapping exact。
4. 24 cases逐字段消费全部literal expected/durable/calls且exact通过；10 named mutants均通过真实behavior perturbation被其`killedBy` case杀死；independent digest oracle通过；value-validator/attachment calls恒0。
5. positive/negative/boundary/CAS/idempotency/cursor/delete race/crash/restart/redaction/caller mutation均通过。
6. 六条direct argv exit 0，无skip/todo/only/flaky retry。
7. Handoff只报告五个changed paths、六条结果与unresolved；成功时unresolved exact `无`。

## 8. 失败与恢复

- Compiler/local validation失败：repository/Store/Clock/reference calls 0。
- Generic prepare前的contract/system failure无durable mutation；exact-current reducer的合法`ADMIN_INPUT_INVALID`是确定性业务拒绝，写prepare `rejected-r1`并由same key replay。不建application cache/pre-get。
- Cross-link/codec/generic success drift不返回partial output；storage uncertain/corrupt进入unavailable/reconciliation。
- Delete reference present不写tombstone；guard/resource race返回stable conflict。Tombstone成功后不可rollback/resurrect。
- Public promise drop不取消durable command；cursor response loss不自动replay。
- 如果实现需要public owner/policy/digest override、第二ledger/index、relation implementation、latest lookup或allowlist外文件，停止并报告exact missing seam/owner/minimal revision。

## 9. 开工顺序

1. 核对`WO-ITEM-06-002-B`与`WO-ITEM-06-003-A`均已`done / accepted`，运行冻结的source/export gate并确认五个target仍由本WO拥有。
2. 确认页首保持`ready / ready`，且current exact五文件没有第二个并行writer。
3. 先修focused oracle：24 case逐字段literal expected/calls/durable，10 mutant真实behavior perturbation；baseline与mutant必须各自可失败。
4. 移除application pre-get；在adapter exact-current callback返回合法no-op rejection，按update context映射`/replacement`，summary恢复524288；不写future relation adapter。
5. 依次运行冻结commands 1→2→3→4→5→6、`check-docs`及scoped diff。
6. 按DoD handoff；不更新source pin、checksum、evidence、spec或模型绑定文件。
