# WO-ITEM-02-009-A 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需读本文件、ITEM-02 直接 Contract/Behavior 及下文列出的 source/test。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-009-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 迁移分类 | `借鉴 + 全新实现`；vendor-in `0` |

**最终验收：`ACCEPT`。** Exact 18-path implementation 与 DoD 全部通过；final adversarial correction review 的 Blocker/P1/P2=`0/0/0`。VAL-040 `67/67`、Storage `9/9`、Plugin `8/8`、Memory related `24/24`、strict TypeScript、architecture、API baseline、protected-path、docs 与 scoped diff gates 全绿。`Error.isError` 不可用的 Runtime 对 recovery rejection 按 Contract fail closed 为 `HOST_RESPONSE_INVALID` 并 terminal quarantine；success/public surface 不变。

## 1. 功能与目标

WO-ITEM-02-010 要在 mutation 已提交但 receipt 丢失后区分“本 operation 未提交”、“已提交”、“identity 冲突”与“无法证明”。当前 Journal 已有 `inspectAppend`，但 Atomic `get` 合并 absent/tombstone 且看不到 operation ledger；Schema `inspect` 不验证 retained receipt/state/ordered steps；Secure `authorizeUse` 会读 Clock 并生成 token，`KEY_NOT_FOUND` 又合并 missing/destroyed/owner 情形。因此现有 public Port 不能作为 bounded recovery authority。

本切片在 ITEM-02 Host/storage owner 内新增 **source-internal companion** `MutationRecoveryInspectionPort`，使 MemoryHost 与 Tauri Host 从各自已有 single ledger/relation 只读查询同构结果。它不是 `PrologueHost` field、capability 或 public package export，不给 App/domain 通用扫描能力。

对 Adeptify 已按照两轮窄域只读调研：TS storage/mock/Tauri adapter 与 Rust `router_atomic.rs` / `secure_content.rs` 只提供 retained operation receipt/idempotency ledger 思路，没有可直接迁移的 generic bounded inspection。Grok CLI high 预检因 `No auth credentials / Not signed in` 失败，未登录、未重试；因此本次是借鉴 ledger 分层并在 Prologue Contract 下全新实现，不复制源码、不登记 `VENDOR.md`。

## 2. 必要背景与系统边界

Atomic/Journal/Schema/Secure 的 mutation、ledger 与 primary relation 唯一 owner 仍是 ITEM-02。WO-009-A 只为已有 operation identity 增加 bounded read seam；FaultHost、ITEM-04/10/12/13 都不能保留第二份事实。Memory 只做 same-instance conformance，Tauri/Rust 提供 close/reopen 与关系损坏证据。不增 App/domain 扫描、reconciliation policy、auto replay 或 public Host capability。

## 3. 架构位置与调用链

```text
FaultHost/recovery caller (WO-010, later)
→ getMutationRecoveryInspection(public PrologueHost)
→ source-private RecoveryCapableHost[RECOVERY_INSPECTION]
→ Memory same-closure ledger OR Tauri existing typed bridge method
→ existing Atomic/Journal/Schema/Secure ledger + primary relation
→ copied/deep-frozen closed union
→ caller alone maps old/new/reconciliation_required; no automatic replay
```

`packages/sdk/src/host/recovery-inspection.ts` 是唯一 type/symbol owner：

```ts
export const RECOVERY_INSPECTION: unique symbol;
export const ATOMIC_COMMIT_RECOVERY_INSPECTION: unique symbol;

export interface MutationRecoveryInspectionPort {
  inspectAtomicCommit(input: AtomicCommitRecoveryInput): Promise<AtomicCommitRecoveryInspection>;
  inspectJournalAppend(input: Parameters<JournalStorePort["inspectAppend"]>[0]):
    ReturnType<JournalStorePort["inspectAppend"]>;
  inspectSchemaApply(input: SchemaApplyRecoveryInput): Promise<SchemaApplyRecoveryInspection>;
  inspectSecureDestroy(input: SecureDestroyRecoveryInput): Promise<SecureDestroyRecoveryInspection>;
}

export interface RecoveryCapableHost extends PrologueHost {
  readonly [RECOVERY_INSPECTION]: MutationRecoveryInspectionPort;
}

export type RecoveryInspectableAtomicStore = AtomicStorePort & Readonly<{
  [ATOMIC_COMMIT_RECOVERY_INSPECTION]:
    MutationRecoveryInspectionPort["inspectAtomicCommit"];
}>;

export function getMutationRecoveryInspection(
  host: PrologueHost,
): MutationRecoveryInspectionPort | undefined;
```

该模块只供 SDK source direct import；不从 package root、`host/tauri.ts`、testing barrel、export map 或 API Report 暴露。public `MemoryHost extends PrologueHost`必须保持原声明。source-internal `createMemoryHostFactory`加强为`(options: CreateMemoryHostOptions) => MemoryHost & RecoveryCapableHost`，source-internal `createTauriHostFactory`加强为`() => PrologueHost & RecoveryCapableHost`；public/future-public `createMemoryHost`仍返回`MemoryHost`，`createTauriHost`仍返回`PrologueHost`，并在return boundary显式上转型擦除。WO-010的public FaultHost DTO/host同样只使用`PrologueHost`，implementation通过上述helper runtime narrow。Host/Atomic两个carrier descriptor都必须own data且`enumerable/writable/configurable=false`；Host companion frozen、own string names exact四方法、own symbols 0、每项data function/no accessor。helper不枚举Host string keys、不调用Host，FaultHost wrapper以同样descriptor传递同一companion identity。

## 4. 技术逻辑

- `recovery-inspection.ts` 唯一定义 Host companion、Atomic hidden carrier symbols/types与runtime narrow，不拥有任何 state。
- `createAtomicStoreKernel`的source-internal return type改为`RecoveryInspectableAtomicStore`，hidden method在同records/idempotency queue上运行；`MemoryHostDependencies`和`CapturedDependencies`的exact-eight `createAtomicStoreKernel` return type保留intersection，existing bind/cast不得降成ordinary Port。honesty `CandidateAtomicPort`/exact-eight return同步intersection；`wrapAtomic`只按known symbol复制已验证hidden descriptor的同一function identity和exact flags，不包装/计数/枚举任意symbol，missing/malformed直接fail。private `atomicKernel`供companion读hidden symbol；public `host.atomicStore` property显式擦除为`AtomicStorePort`，现有public Memory declarations不变。
- `atomic-store.ts`不增加第五个named export：existing `computeAtomicCommitFingerprint`的单一exported signature扩为ordinary input与source-internal `AtomicCommitRecoveryInput`的exact-shape union，先按互斥own-key set裁决shape，再共用同一private field validator与`commitFingerprintPreimage`。Atomic hidden method和Tauri adapter都先用该函数重算expected caller digest，再与supplied `inputFingerprint`独立比较；禁止用多条exported overload declaration制造重复export。
- `schema-migration.ts` 导出唯一source-internal pure `snapshotSchemaApplyInput(input, form)`，`secure-content.ts`导出唯一source-internal pure `snapshotSecureDestroyInput(input)`；它们分别是mutation+inspection共用grammar owner，只snapshot/derive owner digest。Schema mutation form可复制leaseFence scalar，但seam不读Host state/ledger、不调用Clock/Lease Port或验证current authority。
- Memory schema/secure closures、accepted Journal Port 与 Rust storage 各在原 owner 内执行只读 relation check；Tauri adapter 只做 ready/owner/capability admission、shared snapshot seam、exact DTO 与 result projection。
- 先 closed-validate，再 Host admission，然后在 same queue/transaction 先查 operation identity；drift 返回`conflict`，matching 才验证 primary relation，absence 才返回 bounded current fact。
- 检查本身没有 Clock、lease、token、mutation、cleanup、repair 或 replay step；caller 独立根据原 command 与 closed result 判 old/new/reconciliation。

## 5. Contract

### CTR-ITEM-02-003

- **Surface：** source-internal `inspectAtomicCommit` / existing `AtomicStorePort`
- **输入 / 输出：** closed owner/kind/id/expectedRevision/codec/valueDigest/optional lease identity/idempotencyKey/inputFingerprint → `absent(current absent|live|tombstone)|committed(receipt)|conflict`
- **稳定错误：** common Host gate + `STORAGE_CORRUPT|STORAGE_UNAVAILABLE`；identity drift 为 union conflict
- **Mock / 消费方：** same-ledger Memory + SQLite/Tauri parity；WO-010 source consumer
- **版本：** source-internal schema 1；`storage.atomic@1` 和 public/package/API 不变

### CTR-ITEM-02-004

- **Surface：** source-internal `inspectJournalAppend` 委托 existing `JournalStorePort.inspectAppend`
- **输入 / 输出：** accepted owner/stream/identity → exact `absent|committed(receipt)|conflict`
- **稳定错误：** accepted common Host gate + `STORAGE_CORRUPT|STORAGE_UNAVAILABLE`
- **Mock / 消费方：** existing deterministic JS + SQLite/Tauri parity；WO-010 source consumer
- **版本：** existing retained append identity schema 1；无 Journal source/wire/version 变化

### CTR-ITEM-02-005

- **Surface：** source-internal `inspectSecureDestroy` / existing `SecureContentHostPort.destroy`
- **输入 / 输出：** closed owner/ref/expectedRevision/idempotencyKey → `not_committed|committed(receipt)|conflict|unknown`
- **稳定错误：** common Host gate + `SECURE_CONTENT_UNAVAILABLE|PURGE_UNCERTAIN`；不抛`KEY_NOT_FOUND`
- **Mock / 消费方：** same-ledger opaque Memory + SQLite/Tauri parity；WO-010 source consumer
- **版本：** source-internal schema 1；`secure-content@1`、cipher/public/package/API 不变

### CTR-ITEM-02-007

- **Surface：** source-internal `inspectSchemaApply` / existing schema migration Port
- **输入 / 输出：** closed owner/namespace/current/target/ordered steps/idempotencyKey → `absent(state)|committed(verified receipt)|conflict`
- **稳定错误：** common Host gate + `SCHEMA_PATH_UNAVAILABLE|STORAGE_CORRUPT|STORAGE_UNAVAILABLE`
- **Mock / 消费方：** same-ledger Memory + SQLite/Tauri parity；WO-010 source consumer
- **版本：** source-internal schema 1；migration protocol/public/package/API 不变

### Exact inspection types and errors

所有 input 均是 plain-object closed copy；missing/extra/symbol/accessor/inherited/coerced/invalid owner/ref/digest/id/version 在读 ledger 前返回 `RUNTIME_OPTIONS_INVALID`。Host ready/capability/attested-owner/command admission 不得弱于对应 ordinary Port，分别使用已有 `RUNTIME_NOT_READY`、`HOST_CAPABILITY_MISSING|STORAGE_UNAVAILABLE|SCHEMA_PATH_UNAVAILABLE|SECURE_CONTENT_UNAVAILABLE`、`RUNTIME_IDENTITY_REJECTED`、`HOST_COMMAND_MISSING`。transport/response 异常按既有 `HOST_TRANSPORT_UNAVAILABLE|HOST_RESPONSE_INVALID`处理；后端不可读为 `STORAGE_UNAVAILABLE`或 secure 对应 stable error。Identity drift 是 union `conflict`，不抛 `IDEMPOTENCY_CONFLICT`。

thrown code 闭集为：common gate exact `RUNTIME_OPTIONS_INVALID|RUNTIME_NOT_READY|RUNTIME_IDENTITY_REJECTED|HOST_CAPABILITY_MISSING|HOST_COMMAND_MISSING|HOST_TRANSPORT_UNAVAILABLE|HOST_RESPONSE_INVALID`；Atomic/Journal只可再加 `STORAGE_CORRUPT|STORAGE_UNAVAILABLE`；Schema只可再加 `SCHEMA_PATH_UNAVAILABLE`（Memory capability absent）、`STORAGE_CORRUPT|STORAGE_UNAVAILABLE`；Secure只可再加 `SECURE_CONTENT_UNAVAILABLE|PURGE_UNCERTAIN`。`NOT_FOUND|KEY_NOT_FOUND|REVISION_CONFLICT|IDEMPOTENCY_CONFLICT|CLOCK_UNSAFE|LEASE_*` 都不得从companion抛出。

字段边界不复制新grammar：Atomic owner/kind/id/revision/codec/key/digest/optional lease pair由`atomic-store.ts` existing `computeAtomicCommitFingerprint` union signature复用commit的同一private validators与preimage builder；该file仍只有`AtomicCommitFingerprintInput/AtomicStoreKernelOptions/computeAtomicCommitFingerprint/createAtomicStoreKernel`四个named exports。Journal原样调accepted validator。Schema mutation/inspection都调单一exported `snapshotSchemaApplyInput(input: unknown, form: "mutation"|"inspection")`；返回以own `form`判别的fresh frozen union，共同exact keys为`form,owner,ownerDigest,namespace,currentVersion,targetVersion,stepIds,idempotencyKey`，mutation支在`stepIds`后exact多`leaseFence`。它验证`namespace===ownerDigest`、`currentVersion=0..2147483646`、`targetVersion=current+1..2147483647`、dense/order-preserved/safe/unique steps且length exact等于`target-current`、mutation fence为canonical u64 bigint；coordinator的`current==target`从不进入apply/inspection identity。Secure mutation/inspection都调单一exported `snapshotSecureDestroyInput(input: unknown)`，返回exact frozen `owner,ownerDigest,ref,expectedRevision,idempotencyKey`，且`ref.kind="secure-content"`、`ref.revision===expectedRevision`。两个seam不读stage/capability/ledger，不调用Clock/Lease Port或验证current authority，也不计算Host-private fingerprint；对应focused source export oracle和same-boundary mutation/inspection corpus必须同步，Memory/adapter只能named import，禁止本地复制grammar。

### Atomic

```ts
type AtomicCommitRecoveryInput = Readonly<{
  owner: OwnerScope; kind: string; id: string;
  expectedRevision: number; codecId: string; codecVersion: number;
  valueDigest: `sha256:${string}` | null;
  leaseKey?: string; leaseFence?: bigint;
  idempotencyKey: string; inputFingerprint: `sha256:${string}`;
}>;
type AtomicTargetFact =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "live"; revision: number; codecId: string; codecVersion: number; valueDigest: `sha256:${string}` }>
  | Readonly<{ kind: "tombstone"; revision: number; codecId: string; codecVersion: number }>;
type AtomicRecoveryReceipt = Readonly<{
  ref: ExactRef<string>; previousRevision: number; revision: number;
  inputFingerprint: `sha256:${string}`; valueDigest: `sha256:${string}` | null;
}>;
type AtomicCommitRecoveryInspection =
  | Readonly<{ kind: "absent"; current: AtomicTargetFact }>
  | Readonly<{ kind: "committed"; receipt: AtomicRecoveryReceipt }>
  | Readonly<{ kind: "conflict" }>;
```

source input logical order exact为`owner,kind,id,expectedRevision,codecId,codecVersion,valueDigest,leaseKey?,leaseFence?,idempotencyKey,inputFingerprint`，lease两字段必须成对；existing grammar继续冻结revision整数`0..2147483647`、codecVersion整数`1..2147483647`、canonical SHA-256 digest与lease fence bigint`0..18446744073709551615`。caller canonical preimage exact为 UTF-8 `prologue-atomic-commit-v1\0` 加**无空白** JSON：`{"ownerDigest":<JSON string>,"kind":<JSON string>,"id":<JSON string>,"expectedRevision":<JSON integer>,"codecId":<JSON string>,"codecVersion":<JSON integer>,"valueDigest":<JSON digest string|null>,"leaseKey":<JSON string|null>,"leaseFence":<JSON quoted canonical u64 decimal|null>}`；字段顺序不可依赖object insertion。Memory hidden method/Tauri adapter在queue/bridge前用同一TS helper重算；direct Rust `atomic_get_v1 mode="inspect"` handler在transaction/SQL前按同一caller frame独立重算。supplied `inputFingerprint`不等于caller frame时`RUNTIME_OPTIONS_INVALID`且bridge/SQL/ledger read/mutation均为0。

actual accepted Rust path中，`lib.rs::handle_atomic_commit` 对bytes重算value digest，再以current `fingerprint()+json!` 生成server fingerprint并由`atomic.rs::commit` 写入`atomic_idempotency`；caller digest只进wire receipt，不在ledger。current Cargo无`serde_json/preserve_order`，所以`serde_json::to_string(json!(...))`的server JSON是**无空白**且key exact为`codecId,codecVersion,expectedRevision,id,kind,leaseFence,leaseKey,ownerDigest,valueDigest`，strings按serde JSON escape、revision/version/fence按JSON unsigned number、缺lease两值为`null`。inspect handler必须调用同一个`fingerprint("prologue-atomic-commit-v1", json!(...))` helper/frame重算server fingerprint，不用caller digest与ledger直比。

lookup 使用现有 `(owner,idempotencyKey,operation=commit)` row。well-formed retained server fingerprint drift返回`conflict`且零mutation；matching row还必须绑定 full identity的`kind/id/expectedRevision/codec/valueDigest/optional lease`，且receipt内`kind/id`等于input、`previousRevision===expectedRevision`、`revision===expectedRevision+1`、`valueDigest`等于input，source receipt的`inputFingerprint`来自已独立验证的request。所有pre-009-A、Contract-valid Rust row沿用原server fingerprint与receipt JSON直接可读；不改persisted relation、不建migration owner、不adopt/rewrite/delete，越过accepted numeric/shape grammar的历史数据稳定fail closed而非获得兼容承诺。malformed ledger/fingerprint/receipt为`STORAGE_CORRUPT`。任何current raw row都先验证exact shape：live必须重算bytes digest且bytes/digest同时存在，tombstone必须bytes/digest同时缺省。current revision小于receipt，或equal时live/tombstone/codec/digest不匹配为`STORAGE_CORRUPT`；current更高允许后续mutation。无ledger返回带codec的absent/live/tombstone current fact。literal `permission-snapshot` 继续 `RUNTIME_OPTIONS_INVALID`；receipt不虚构Rust ledger未保留的`leaseFence`。

### Journal

直接委托 accepted `JournalStorePort.inspectAppend({owner,streamKey,identity})`及其 exact `absent|committed(receipt)|conflict`；不新增 source、wire、table 或第二个 relation validator。

### Schema

```ts
type SchemaApplyRecoveryInput = Readonly<{
  owner: OwnerScope; namespace: string; currentVersion: number;
  targetVersion: number; stepIds: readonly string[]; idempotencyKey: string;
}>;
type SchemaApplyRecoveryInspection =
  | Readonly<{ kind: "absent"; state: Readonly<{ currentVersion: number; integrityDigest: `sha256:${string}` }> }>
  | Readonly<{ kind: "committed"; receipt: Readonly<{
      currentVersion: number; targetVersion: number;
      stepReceipts: readonly Readonly<{ stepId: string; state: "verified"; digest: `sha256:${string}` }>[];
    }> }>
  | Readonly<{ kind: "conflict" }>;
```

Memory mutation与inspection必须先共用`snapshotSchemaApplyInput`；然后每个Host复用自己mutation path的exact fingerprint preimage：Memory仍是existing `prologue-memory-schema-apply-v1` preimage，Tauri/Rust仍是existing `prologue-schema-apply-v1` canonical JSON；两者都排除`leaseFence/idempotencyKey/clock/holder`，companion不建立第二fingerprint owner。matching ledger必须在同一只读 transaction验证retained receipt、`schema_state`、按input顺序的全部verified `schema_steps`与每步digest；任一half/drift为`STORAGE_CORRUPT`。无ledger返回当前state fact，不执行apply/resume，不校验或获取lease。

### Secure destroy

```ts
type SecureDestroyRecoveryInput = Readonly<{
  owner: OwnerScope; ref: ExactRef<"secure-content">;
  expectedRevision: number; idempotencyKey: string;
}>;
type SecureDestroyRecoveryInspection =
  | Readonly<{ kind: "not_committed"; activeRevision: number }>
  | Readonly<{ kind: "committed"; receipt: SecureContentDestroyReceipt }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;
```

Memory mutation与inspection必须先共用`snapshotSecureDestroyInput`；然后每个Host复用自己destroy mutation path的exact fingerprint：Memory existing `prologue-memory-secure-destroy-v1`，Tauri/Rust existing `prologue-secure-destroy-v1`；companion不重定义preimage。matching ledger只在 exact tombstone revision、`destroyed=1`、wrapped-key authority已清除且 receipt/ref/revision/cleanup relation 合法时返回 `committed`；matching ledger 却半销毁、malformed 或 key authority 不可证时抛 `PURGE_UNCERTAIN`。无 ledger 且 exact ref 在 expected revision 仍 active/wrapped-key present 才返回 `not_committed`；missing、already-destroyed、wrong revision 或对 owner 不可见均返回 `unknown`，避免把 `KEY_NOT_FOUND` 当销毁证明或存在性 oracle。不得调用 `authorizeUse`、生成 token、读 Clock 或重建 key。

## 6. 行为与边界

- Atomic 只用 JS kernel 同一 records/idempotency Maps 或 SQLite `atomic_records/atomic_idempotency`；Schema 只用同一 states/replays closure 或 `schema_state/schema_steps/schema_idempotency`；Secure 只用同一 records/destroyReplays closure 或 `secure_content/secure_idempotency`；Journal 只用 accepted owner。禁止新 Map/table/relation digest/fact cache/shadow ledger。Memory factory dependency keys仍 exact eight，但private `createAtomicStoreKernel` return type必须保留hidden-symbol intersection，honesty wrapper原样传递；public `MemoryHost`与`atomicStore`声明不变。
- Tauri 不增 command/capability/ACL/bridge method，但**必须**修改现有 DTO decoder/projector/handler/storage/test，不得声称零变化。`atomic_get_v1` no-lease inspect literal order exact为`mode,owner,kind,id,expectedRevision,codecId,codecVersion,valueDigest,idempotencyKey,inputFingerprint`；full-lease在`valueDigest`后增`leaseKey,leaseFence`，wire fence为canonical decimal string。`schema_inspect_v1`为`mode,owner,namespace,currentVersion,targetVersion,stepIds,idempotencyKey`；`secure_destroy_v1`为`mode,owner,ref,expectedRevision,idempotencyKey`。三个legacy request仍是原 exact object且 serialized bytes不变；Journal 沿用已有 mode union。current `TauriBridge.atomicGet/schemaInspect/secureDestroy` input都是`unknown`，所以`tauri/bridge.ts`无需改动；topology 仍 27 commands / 9 capabilities / 27 bridge methods，default16/root4/receipt3/relation4 和 generated ACL 不变。
- result projector只接受closed own-key set：Atomic outer `kind,current|receipt`，current exact absent/live/tombstone fields，receipt exact `ref,previousRevision,revision,inputFingerprint,valueDigest`；Schema outer `kind,state|receipt`，state exact `currentVersion,integrityDigest`，receipt exact `currentVersion,targetVersion,stepReceipts`且step exact `stepId,state,digest`；Secure outer `kind,activeRevision|receipt`，committed receipt沿accepted exact `ref,keyDestroyed,cleanup,idempotencyKey`且`keyDestroyed=true`。missing/extra/accessor/inherited/malformed wire result使adapter永久quarantine并抛`HOST_RESPONSE_INVALID`；result key order无语义，只有own-key set/type/value和前述request/fingerprint order被冻结。
- 每次 inspection 可以使用同一 Memory mutation queue/SQLite `BEGIN IMMEDIATE` 线性化，但事务内 insert/update/delete 必须为 0。与mutation并发只能观察完整 pre-state 或 post-state，不能返回 half relation。inspection 不读 Clock、不获取/校验 lease/fence、不生成 secure token，不改 cleanup，不自动 replay/repair/compensate。
- MemoryHost 只证明同一实例、同一 closure 的 deterministic parity，`securityEvidence="none"`；OS-temp SQLite close/reopen 证明 Atomic/Schema/Secure 跨 Host reopen 检查，Journal 复用已 accepted 证据。新 adapter 重启后必须先 handshake；malformed ledger/receipt、丢一半 relation、合法字段篡改及 concurrent inspect/mutation 都有 focused 证据。

## 7. 验收

### Exact 修改范围

**允许且仅允许 18 paths：**

1. `packages/sdk/src/host/recovery-inspection.ts` (create)
2. `packages/sdk/src/storage/atomic-store.ts`
3. `packages/sdk/src/host/secure-content.ts`
4. `packages/sdk/src/storage/schema-migration.ts`
5. `packages/sdk/src/testing/memory-host.ts`
6. `packages/sdk/src/host/tauri/adapter.ts`
7. `packages/sdk/test/fixtures/item-02/mutation-recovery-inspection-v1.json` (create)
8. `packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts` (create)
9. `packages/sdk/test/item-02/memory-host.honesty.test.ts`
10. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
11. `packages/sdk/test/item-02/schema-migration.test.ts`
12. `packages/sdk/test/item-02/secure-content.contract.test.ts`
13. `crates/prologue-storage/src/atomic.rs`
14. `crates/prologue-storage/src/schema.rs`
15. `crates/prologue-storage/src/secure_content.rs`
16. `crates/prologue-storage/tests/storage_conformance.rs`
17. `crates/prologue-host-tauri/src/lib.rs`
18. `crates/prologue-host-tauri/tests/plugin_contract.rs`

**禁止：** `host/contract.ts`、Journal source/test、`tauri/bridge.ts`、SQLite schema/migration、protocol bundle、permissions/build.rs/generated ACL、package/export/API Report、FaultHost/ITEM-04/12/13 source，以及任意新 dependency。`secure-content.ts/schema-migration.ts`只能导出上述source-internal pure snapshot seam并让existing mutation与inspection共用，不改public Port或另建grammar owner；两个focused regression必须证明mutation仍走该seam。Memory honesty 只定点保留 wrapped atomic kernel 的 hidden symbol carrier、拒绝 shadow owner，不改已 accepted 13-observation oracle语义。

### Fixture、oracle、argv 与 DoD

`mutation-recovery-inspection-v1.json` 是 hand-authored closed schema-1 wire oracle，顶层 exact `schemaVersion/topology/variants`；topology exact `{commandCount:27,capabilityCount:9,bridgeMethodCount:27}`。variants 按 `atomic,journal,schema,secure` code-unit 排序，行字段与值 exact 如下（key arrays按adapter literal serialization order，kind arrays按code-unit）：

| operation | commandId / bridgeMethod | legacyRequestKeys | inspectRequestKeys | inspectLeaseRequestKeys | inspectionKinds / currentKinds |
|---|---|---|---|---|---|
| atomic | `plugin:prologue-host\|atomic_get_v1` / `atomicGet` | `owner,kind,id,codecId,codecVersion` | `mode,owner,kind,id,expectedRevision,codecId,codecVersion,valueDigest,idempotencyKey,inputFingerprint` | `mode,owner,kind,id,expectedRevision,codecId,codecVersion,valueDigest,leaseKey,leaseFence,idempotencyKey,inputFingerprint` | `absent,committed,conflict` / `absent,live,tombstone` |
| journal | `plugin:prologue-host\|journal_append_v1` / `journalAppend` | `mode,owner,streamKey,expectedPhysicalOffset,bytes,clock` | `mode,owner,streamKey,identity` | omitted | `absent,committed,conflict` / omitted |
| schema | `plugin:prologue-host\|schema_inspect_v1` / `schemaInspect` | `owner,namespace` | `mode,owner,namespace,currentVersion,targetVersion,stepIds,idempotencyKey` | omitted | `absent,committed,conflict` / omitted |
| secure | `plugin:prologue-host\|secure_destroy_v1` / `secureDestroy` | `owner,ref,expectedRevision,idempotencyKey` | `mode,owner,ref,expectedRevision,idempotencyKey` | omitted | `committed,conflict,not_committed,unknown` / omitted |

ordinary行exact keys为`operation,commandId,bridgeMethod,legacyRequestKeys,inspectRequestKeys,inspectionKinds`；atomic行exact多`inspectLeaseRequestKeys,currentKinds`，其他行不存在`inspectLeaseRequestKeys/currentKinds`（表中`omitted`只是说明，不写入JSON）。Journal legacy array冻结无optional lease/identity的canonical append exemplar；accepted predecessor test仍要覆盖带任一optional字段的legacy path，不允许因fixture省略就改wire。fixture只检验wire/topology，不通过`caseId`分派fake或用expected反向配置candidate。

`mutation-recovery-inspection.contract.test.ts` 使用literal independent assertions `MRI-01`～`MRI-12`：01 source-only internal factory intersections + OS-temp public projection（只含`MemoryHost/createMemoryHost`与`host/tauri:createTauriHost`）declaration/package/API erasure；FaultHost只由本次Contract/WO-010冻结，尚无candidate。02 closed inputs + Schema/Secure exact snapshot outputs/zero-call；03 Atomic single union signature、exact-four source exports、caller/server canonical frames与caller/direct-Rust mismatch zero mutation；04 Atomic three current facts + Contract-valid legacy retained/higher/corrupt；05 hidden carrier + exact-eight preservation + public atomicStore erasure；06 Journal exact delegation；07 Schema absent/ordered retained/corrupt + source export owner + same-boundary mutation/inspection corpus；08 Secure four-union/PURGE_UNCERTAIN + source export owner + same-boundary mutation/inspection corpus；09 no Clock/lease/token/mutation + deterministic/frozen/no shadow owner/no grammar copy；10 fixture exact projection；11 Tauri legacy bytes + inspect quarantine；12 topology 27/9/27 + protected package/API zero diff。assertion 结果必须从 direct call/instrumented dependency/literal fixture/OS-temp declaration emit 产生，不接受candidate self-report、candidate-owned state digest或case-dispatch receipt。Rust两个focused tests独立覆盖close/reopen、legacy row、caller/server mismatch、corruption mutants、concurrent pre/post linearization与existing command/ACL topology。

**必跑命令（cwd repo root）：**

- `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-02/schema-migration.test.ts packages/sdk/test/item-02/secure-content.contract.test.ts`
- `cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_conformance mutation_recovery_inspection_reopens_and_rejects_corrupt_relations -- --exact --test-threads=1`
- `cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_conformance -- --test-threads=1`
- `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract mutation_recovery_inspection_reuses_existing_command_topology -- --exact --test-threads=1`
- `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1`
- `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/memory-host.honesty.test.ts packages/sdk/test/item-02/memory-host.contract.test.ts packages/sdk/test/item-02/atomic-store.contract.test.ts`
- `node node_modules/typescript/bin/tsc --version` 必须exact输出`Version 5.9.3`
- `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --resolveJsonModule --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/host/recovery-inspection.ts packages/sdk/src/storage/atomic-store.ts packages/sdk/src/host/secure-content.ts packages/sdk/src/storage/schema-migration.ts packages/sdk/src/testing/memory-host.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts packages/sdk/test/item-02/memory-host.honesty.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-02/schema-migration.test.ts packages/sdk/test/item-02/secure-content.contract.test.ts`
- `node scripts/generate-api-report.mjs --verify-baseline`
- `git diff --exit-code HEAD -- .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json packages/sdk/package.json packages/sdk/src/package-info.ts packages/sdk/src/host/contract.ts packages/sdk/src/host/tauri.ts packages/sdk/src/host/tauri/bridge.ts api-report/@prologue-sdk.api.md crates/Cargo.toml crates/Cargo.lock crates/prologue-storage/Cargo.toml crates/prologue-host-tauri/Cargo.toml crates/prologue-host-tauri/build.rs crates/prologue-host-tauri/permissions/default.toml crates/prologue-host-tauri/permissions/authorized-root.toml crates/prologue-host-tauri/permissions/policy-receipt.toml crates/prologue-host-tauri/permissions/permission-snapshot-relation.toml`
- `node scripts/check-docs.mjs` 与 `git diff --check -- packages/sdk/src/host/recovery-inspection.ts packages/sdk/src/storage/atomic-store.ts packages/sdk/src/host/secure-content.ts packages/sdk/src/storage/schema-migration.ts packages/sdk/src/testing/memory-host.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/test/fixtures/item-02/mutation-recovery-inspection-v1.json packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts packages/sdk/test/item-02/memory-host.honesty.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-02/schema-migration.test.ts packages/sdk/test/item-02/secure-content.contract.test.ts crates/prologue-storage/src/atomic.rs crates/prologue-storage/src/schema.rs crates/prologue-storage/src/secure_content.rs crates/prologue-storage/tests/storage_conformance.rs crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/plugin_contract.rs`
- `git status --short -- packages/sdk/src/host/recovery-inspection.ts packages/sdk/src/storage/atomic-store.ts packages/sdk/src/host/secure-content.ts packages/sdk/src/storage/schema-migration.ts packages/sdk/src/testing/memory-host.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/test/fixtures/item-02/mutation-recovery-inspection-v1.json packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts packages/sdk/test/item-02/memory-host.honesty.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-02/schema-migration.test.ts packages/sdk/test/item-02/secure-content.contract.test.ts crates/prologue-storage/src/atomic.rs crates/prologue-storage/src/schema.rs crates/prologue-storage/src/secure_content.rs crates/prologue-storage/tests/storage_conformance.rs crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/plugin_contract.rs` 最终必须列出exact 18 allowlist paths；再将full `git status --short`与preflight对比，本WO新增归属path不得越界，共享树中既有无关改动保持不动。

**Definition of Done：** exact 18-path diff；Atomic full preimage/caller+server dual validation/existing-row compatibility通过，mismatch零mutation；hidden carrier被exact-eight保留而public AtomicStore/Memory/Tauri declarations擦除；WO-010 future FaultHost DTO/host已在Contract中冻结为`PrologueHost`但不由本WO伪造candidate。Schema/Secure mutation+inspection各共用唯一pure seam；四个 method 同构且 frozen；三个 additive mode DTO 的 legacy bytes不变，topology/ACL 27/9/27零增量；protected package paths零diff且API baseline matched；无新 ledger/Map/table、Clock/lease/token/mutation/replay；Memory 与 Rust/Tauri 各自的并发、corruption、reopen 证据通过；fresh scoped review Blocker/P1=0。本 WO accepted/checkpoint 前 `WO-ITEM-02-010` 必须保持 blocked；roadmap只由主 Session 在review 0/0后串行同步。

## 8. 失败与恢复

若必须增加 public `PrologueHost` field、package/API export、command/capability/ACL/bridge method、SQLite table/Map owner，或无法在既有关系上证明 secure key authority/ordered schema relation，立即停止并回到 Contract review，不伪造 ready 或写 shadow compatibility layer。交付时报告 scoped diff、每条命令结果、topology 计数、未运行的 real evidence 及剩余风险；不生成 evidence/artifact 目录。

- preflight/validation失败且未写ledger：不产生可见状态，只修正allowlisted source/test。
- inspection看到half/corrupt relation：Atomic/Journal/Schema停在`STORAGE_CORRUPT`，Secure停在`PURGE_UNCERTAIN`；不repair/replay/cleanup。
- 执行中需public Contract、新topology或新ledger owner：停止实现，先修订Item设计和本WO，WO-010继续blocked。

## 9. 开工顺序

1. 确认本页`ready / ready`、WO-009 checkpoint `e694123`及exact 18-path allowlist；任一不满足零产品写入。
2. 先完成source-internal types/Memory same-ledger垂直切片与`MRI-01`～`MRI-09`，确认无shadow owner。
3. 再修改Tauri adapter/Rust existing-command variants与focused storage/plugin tests，确认legacy DTO与topology。
4. 运行第7节全部argv、fresh scoped review与exact diff复核；失败时不改Contract/删断言制造通过。
5. 交付改动、命令、未运行证据和风险；accepted后由主Session串行更新状态并checkpoint，再解锁WO-010。
