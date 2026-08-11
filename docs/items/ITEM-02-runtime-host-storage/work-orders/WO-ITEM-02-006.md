# WO-ITEM-02-006 Schema migration coordinator 与 forward-only fence

> 本文件是该任务的完整技术需求书。执行者只需读取本文件和第 2.1 节明确列出的已验收源码；不得从聊天记录、相邻 Work Order、未来 Rust Host、MemoryHost 或 consumer 实现补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-A`、`WO-ITEM-02-003`、`WO-ITEM-02-004`、`WO-ITEM-02-005` |
| 解锁条件 | 已满足：`WO-ITEM-02-003/004/005` 均已验收；执行者仍须在首次写入前核对第 2.1 节 accepted source |
| 冻结设计版本 | ITEM-02 plan `1.0.0-rc.14`；contract `1.0.0-rc.16`；behavior `1.0.0-rc.11` |

本任务已由维护者解锁。若第 2.1 节 accepted source 在执行前发生漂移，执行者仍须零产品写入并报告 `contract_review_required`。

## 1. 功能与目标

### 1.1 功能与用户结果

为一个已经通过 Host handshake 得到的 owner namespace 建立唯一的 JavaScript schema migration coordinator：

- namespace schema 与 Runtime 目标版本相同且 integrity 合法时，不做 mutation，返回 immutable no-op receipt；
- schema 较旧时，只接受冻结 catalog 中唯一、逐版本、forward-only 的完整路径，并把整条路径交给 Host **一次**；
- schema 较新、catalog/path 不完整、Host response 损坏、lease fence 失效或 step 失败时 fail closed；
- response 丢失后不从 exception 猜测 commit，也不在同一次调用中重试；新调用只能以 durable inspect fact、同一 stable idempotency key 和当前有效 fence 恢复；
- JS 永不执行 migration callback。只有 Host 可以持有并推进 `prepared → applied → verified` durable step state。

用户可观察结果是：Runtime 只有在 Host 已证明 namespace 为 exact target version，且整条 path 的 receipts 完整、同序、全部 `verified` 时，才可能继续启动；任何 newer、corrupt、missing-path 或 uncertain 状态都不会被 coordinator 伪装成 ready。

### 1.2 本任务只交付

```text
packages/sdk/src/storage/schema-migration.ts
packages/sdk/test/fixtures/item-02/migration-matrix-v1.json
packages/sdk/test/item-02/schema-migration.test.ts
```

### 1.3 明确非目标

- 不实现 Runtime lifecycle、startup deadline/AbortSignal、lease acquire/release、adapter attach、ready publication 或 shutdown；这些归 `WO-ITEM-02-007`。
- 不实现 SQLite、Tauri command/codec、durable migration registry、real step transaction、process crash、current-fence recheck或 Host clock sampling；这些归 `WO-ITEM-02-008`。
- 不实现 MemoryHost、FaultHost、production fault branch、consumer migration、product schema、forward repair UI 或 downgrade。
- 不在 catalog 放 function、SQL、repository callback、file/path、Provider、Tool、network、secret 或 domain payload。
- 不从 source tree、app version、fixture filename、catalog最大值或“latest”推导目标版本；`targetVersion` 只能来自本次 validated input。
- 不读取 `ClockPort`、`Date.now()`、`new Date()`、`performance`、timer、random、environment、process 或 filesystem。coordinator 只携带 caller 已取得的 `leaseFence`；Host 在 apply transaction 内以自己的 Clock/fence authority重检。
- 不把 scripted Host、fixture 或 Vitest 结论升级为真实 SQLite durability、cross-process fencing 或 crash-safety evidence。

## 2. 必要背景与系统边界

### 2.1 唯一允许读取的已验收源码

维护者只有在 `WO-ITEM-02-003/004` 都已验收后才可解锁本任务。执行者开工前只读取并核对以下 source；不得读取相邻 WO 或 future Host 来补接口：

```text
packages/sdk/src/kernel/identity.ts
├── deriveOwnerNamespaceDigest({appId,ownerSubjectId})
└── owner namespace canonical digest 的唯一实现

packages/sdk/src/host/contract.ts
├── OwnerScope
└── SchemaMigrationHostPort             # inspect/apply 的唯一 public type owner

packages/sdk/src/host/errors.ts
├── RuntimeHostError / RuntimeHostErrorCode
└── createRuntimeHostError               # 唯一 stable error policy/factory

packages/sdk/src/storage/atomic-store.ts  # WO-003 accepted predecessor；只核对存在，不导入
packages/sdk/src/storage/lease-store.ts   # WO-004 accepted predecessor；只核对存在，不导入
packages/sdk/src/host/secure-content.ts   # WO-005 accepted predecessor；只核对存在，不导入
```

accepted signature 必须仍满足：

```ts
export type OwnerScope = Readonly<{
  appId: string;
  ownerSubjectId: string;
}>;

export interface SchemaMigrationHostPort {
  inspect(input: Readonly<{ owner: OwnerScope; namespace: string }> ):
    Promise<Readonly<{ currentVersion: number; integrityDigest: string }>>;
  apply(input: Readonly<{
    owner: OwnerScope;
    namespace: string;
    currentVersion: number;
    targetVersion: number;
    stepIds: readonly string[];
    leaseFence: bigint;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    currentVersion: number;
    targetVersion: number;
    stepReceipts: readonly Readonly<{
      stepId: string;
      state: "prepared" | "applied" | "verified";
      digest: string;
    }>[];
  }>>;
}
```

若 source symbol、shape、error policy或冻结设计版本不同，保持零产品写入并报告 `contract_review_required`。不得在 `schema-migration.ts` 复制 OwnerScope、namespace SHA-256、RuntimeHostError policy、LeaseStore 或 Host state machine。

### 2.2 Predecessor 的精确作用

| Predecessor | 已接受事实 | 本任务如何消费 |
|---|---|---|
| WO-003 AtomicStore | Host 后续可用 durable CAS/idempotency/corruption primitive 实现 migration state | 仅为实现顺序和 Host backend 前置；coordinator 不导入 AtomicStore、不写 record/ledger |
| WO-004 Journal/Lease | current holder/fence、historical fence 与 Clock fail-closed 语义唯一；旧 fence 不能 mutation | caller 只传当前 `leaseFence`；coordinator 不读取 Clock、不持有 lease副本；Host apply重检并用 `MIGRATION_LEASE_LOST` 拒绝无效授权 |
| WO-005 SecureContent | key-first destroy不可逆、cleanup只向前；migration不能重建 key | 仅保持恢复边界；coordinator 不读取 secret/ref、不运行 secure cleanup |

`WO-003/004/005` 的 source 不是 migration callback registry。它们的 accepted 状态不能被 fake implementation、文件存在或本任务测试通过替代。

### 2.3 唯一 owner 与依赖方向

| 事实 / 状态 | 唯一 owner | 本任务权限 |
|---|---|---|
| owner namespace digest | `kernel/identity.ts` | 调用并要求 input namespace exact 匹配；不复制 SHA 算法 |
| public Port/type | `host/contract.ts` | `import type`；不重声明、不改 public/API Report |
| stable error policy | `host/errors.ts` | 调用 factory重建 safe error；不透传 raw object |
| declarative catalog snapshot/path planner | `storage/schema-migration.ts` | copied/deep-frozen、stateless、无 callback |
| durable current version、integrity、step receipts、idempotency row | Host backend | coordinator 只 inspect、一次 apply、验证 response |
| current lease/Clock authority | LeaseStore / Host transaction | coordinator 不采样时间、不续租、不比较历史 fence |
| Runtime target/idempotency key/lease lifecycle | `WO-ITEM-02-007` | 本任务只验证并透传，不自行计算 lifecycle identity |
| product schema与consumer migration | 对应 product Item / ITEM-30 | 不进入 ITEM-02 catalog |

## 3. 架构位置与调用链

### 3.1 正常链路

```text
WO-007 Runtime lifecycle
→ 已验证 OwnerScope + identity.namespaceDigest
→ 已获得 runtime-schema current lease fence
→ stable migration idempotency key
→ coordinator.inspectAndMigrate(...)
  → closed input + namespace/owner binding validation
  → host.inspect(copied owner, namespace) exactly once
  → validate currentVersion + integrityDigest
  → current == target: frozen no-op, apply=0
  → current > target: SCHEMA_NEWER_THAN_RUNTIME, apply=0
  → current < target: walk exact fromVersion edges to target
  → missing edge: SCHEMA_PATH_UNAVAILABLE, apply=0
  → host.apply(frozen whole-path command) at most once
  → validate currentVersion==target + exact ordered verified receipts
  → frozen compatible result
→ WO-007 releases schema lease before attach/ready
```

### 3.2 Crash / response-loss 恢复链路

```text
attempt N: inspect old → one apply → response lost / Host transport error
→ coordinator returns one stable error; no second inspect/apply/retry

new Runtime / explicit caller retry
→ acquire or confirm current fence
→ same namespace + target + stable idempotency key
→ inspect again
   ├─ target + valid integrity → no-op; apply=0
   ├─ same below-target version → same exact path handed to Host once
   │   ├─ same current fence may exact-resume
   │   ├─ Host-verified higher current fence may take over
   │   └─ stale/non-current fence → MIGRATION_LEASE_LOST
   └─ corrupt/newer/missing path → fail closed
```

coordinator 不在不同 invocation 之间保存 `lastFence`、attempt、receipt或 owner state。更高 fence 是否真是 current authority只能由 Host 验证；JS 不能通过数值更大自行授权。若 durable idempotency row表明新 inspect/path 与原 operation identity 冲突，Host 返回 `IDEMPOTENCY_CONFLICT`；coordinator 不把 suffix path、new key或 repair 猜成等价 resume。

### 3.3 并发链路

两个并发 `inspectAndMigrate` 调用各自最多执行一次 inspect和一次 apply。coordinator 不建 per-owner queue、lock、lease cache或 latest-writer state；Host 是唯一 linearization/idempotency owner。相同 command 的第二个 Host apply 可以返回 original byte-equivalent receipt，但 step execution 必须由 Host 保证不重复。不同 owner即使 step ID、target、idempotency key相同，也必须通过 exact owner namespace完全隔离。

## 4. 技术逻辑

### 4.1 唯一 source export

`packages/sdk/src/storage/schema-migration.ts` 的 source export 恰好一个；它不进入 package root、public subpath或 API Report：

```ts
export function createSchemaMigrationCoordinator(input: Readonly<{
  host: SchemaMigrationHostPort;
  catalog: readonly Readonly<{
    stepId: string;
    fromVersion: number;
    toVersion: number;
  }>[];
}>): Readonly<{
  inspectAndMigrate(input: Readonly<{
    owner: OwnerScope;
    namespace: string;
    targetVersion: number;
    leaseFence: bigint;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    currentVersion: number;
    targetVersion: number;
    stepReceipts: readonly Readonly<{
      stepId: string;
      state: "verified";
      digest: string;
    }>[];
  }>>;
}>;
```

不得额外 export catalog type、planner、validator、Host seam、mutable state、debug snapshot、reset、repair、latest-version helper或 callback registration。

### 4.2 Shared exact value rules

- plain closed object：prototype exact `Object.prototype`，所有字段都是 own enumerable data property；missing/extra/symbol/inherited/accessor/class/array/Proxy异常均拒绝，getter不得执行。
- migration safe ID：UTF-8 1～256 bytes，regex exact `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；不 trim/coerce，slash/backslash/whitespace/control/Unicode均拒绝。
- canonical digest：lowercase exact `^sha256:[a-f0-9]{64}$`。
- schema version：integer `0..2147483647`，拒绝 negative zero、float、string、NaN、Infinity。`targetVersion` additionally 必须为 `1..2147483647`，因为它来自 validated `AppIdentity.dataCompatibilityVersion`。
- fence：`bigint` `0n..18446744073709551615n`；number/string/negative/overflow均为 invalid input。JSON fixture只用 canonical unsigned decimal string，test boundary显式转为 bigint。
- array：必须是真正 dense Array，只有 canonical index data property与 non-enumerable own `length`；sparse、extra/symbol/accessor index、subclass/Proxy均拒绝。返回数组始终新建并 freeze。

### 4.3 Factory、Host capture 与 catalog freeze

validation precedence固定为：outer factory shape → Host seam → catalog rows/global invariants。任一 factory shape/Host seam错误为 `RUNTIME_OPTIONS_INVALID`；任一 catalog错误为 `SCHEMA_PATH_UNAVAILABLE`。两类错误都在 Host调用前同步抛出。

- factory input exact `{host,catalog}`。
- `host` 必须是 plain closed exact `{inspect,apply}`；两个字段都是 own enumerable data function。factory以原 host object 为 receiver各 bind/capture一次；之后 caller替换/删除 method不改变 coordinator。
- `catalog` 先完整验证，再复制每个 exact `{stepId,fromVersion,toVersion}` row并从叶到根 freeze。factory不保留 caller row/array reference，也不调用 Host。
- 空 catalog 合法，只能支持 `current==target`；非空 catalog可以从任意合法 version开始，但所有 row按 `fromVersion` 建立唯一索引。
- 每 row 必须 `toVersion===fromVersion+1` 且 checked add不溢出；stepId、fromVersion与 `(fromVersion,toVersion)` edge各自唯一。
- catalog 的 numeric edge集合必须是一个连续区间；不接受内部 gap、branch、self-edge、cycle、range、duplicate、`latest`、callback/function、SQL/path或额外字段。caller提供的 row顺序不授予执行顺序；planner只按逐增 version生成 path。
- catalog snapshot不会按 source tree或 Host response动态扩展。一个合法短 catalog在目标超出末端时于 invocation阶段返回 `SCHEMA_PATH_UNAVAILABLE`。

### 4.4 Invocation preflight 与 owner isolation

`inspectAndMigrate` input exact `{owner,namespace,targetVersion,leaseFence,idempotencyKey}`。preflight在任何 await/Host调用前完成：

1. 复制 exact `OwnerScope`；调用 accepted `deriveOwnerNamespaceDigest`。任何 owner invalid/derivation failure统一 `RUNTIME_OPTIONS_INVALID`。
2. `namespace` 必须 canonical digest且 exact 等于 derived owner namespace；mismatch为 `RUNTIME_OPTIONS_INVALID`，inspect/apply均为0。
3. 验证 target、fence和idempotency key；idempotency key只按 safe ID验证，不在本任务重新计算 lifecycle preimage。
4. 冻结 copied invocation snapshot；caller随后修改 owner/input不影响任何 Host command。

coordinator 不缓存 owner、namespace、fence或结果。owner B不能复用 owner A 的 namespace；相同业务 ID、step ID、target或 idempotency key不会跨 owner共享任何 JS state。

### 4.5 Inspect 与 exact path planner

- 每 invocation先调用 `inspect` exactly once，command exact frozen `{owner,namespace}`。
- inspect success必须是 plain closed exact `{currentVersion,integrityDigest}`；version遵循 4.2，digest canonical。malformed success为 `STORAGE_CORRUPT`，apply=0。
- `currentVersion===targetVersion`：返回新建、deep-frozen `{currentVersion:targetVersion,targetVersion,stepReceipts:[]}`；不为获取历史 receipt再 apply。
- `currentVersion>targetVersion`：`SCHEMA_NEWER_THAN_RUNTIME`；apply=0，不 downgrade。
- `currentVersion<targetVersion`：从 exact current开始，以数字逐一查找 `fromVersion` edge，直到 target。任一 edge缺失、溢出或不能 exact 到达 target为 `SCHEMA_PATH_UNAVAILABLE`；apply=0。
- planner不使用 catalog array order、最大版本、range、branch fallback或 target之外的 row；输出 `stepIds` 是新建 frozen array，顺序 exact 对应 `current→current+1→...→target`。

### 4.6 One-call Host apply

完整 path产生后，coordinator构造并冻结 exact command：

```ts
{
  owner,             // copied/frozen
  namespace,         // exact derived digest
  currentVersion,    // exact inspect fact
  targetVersion,
  stepIds,           // exact ordered copied/frozen path
  leaseFence,        // 本 attempt 的 current authorization epoch
  idempotencyKey     // stable operation key；不因 fence takeover改变
}
```

- 每 invocation `apply` 最多调用一次；没有 per-step call、callback、automatic second apply、lease acquire、Clock sample或 background retry。
- coordinator不判断 `leaseFence` 是否比历史值大；Host必须在 durable mutation transaction内验证 current fence/Clock。无效授权只接受 `MIGRATION_LEASE_LOST` stable verdict。
- Host必须把 idempotency identity绑定 owner、namespace、inspect current、target与 ordered path，但不能把 fence写入 immutable operation identity；同 path可由 Host验证的更高 current fence接管。
- concurrent same command的 dedupe、verified step不重跑、prepared/applied recovery和 exact original receipt replay全部归 Host。scripted test只证明 coordinator command与 no-retry行为。

### 4.7 Apply response projector

apply success必须是 plain closed exact：

```text
currentVersion,targetVersion,stepReceipts
```

并同时满足：

- `currentVersion===planned targetVersion`；response `targetVersion===command.targetVersion`；
- `stepReceipts.length===stepIds.length`，dense、无 extra/symbol/accessor；
- 第 N 项 exact `{stepId,state,digest}`；stepId exact 等于 planned第 N 项，`state` exact `verified`，digest canonical；
- 不接受 missing/extra/reordered/duplicate/non-verified receipt，也不接受 `prepared/applied` 当 success；
- 成功时复制每项并从叶到根 deep-freeze，不 alias Host response；caller/Host事后 mutation不改变结果。

任何 malformed/mismatched success统一 `STORAGE_CORRUPT / never / manual_storage_repair`。coordinator不得在 malformed response后调用 inspect或 apply第二次；Host mutation可能已经提交，恢复必须由一个新 invocation重新 inspect。

### 4.8 Stable error normalization

coordinator只从 caught value 的 own data descriptor读取 `code`，绝不读取 message、stack、cause、path、command或 accessor。以下 Host-side code可以用 accepted factory重建；合法 own `safeRef/causeRef` 可复制，非法 context丢弃而不透传：

```text
HOST_TRANSPORT_UNAVAILABLE
HOST_RESPONSE_INVALID
STORAGE_UNAVAILABLE
STORAGE_CORRUPT
MIGRATION_LEASE_LOST
MIGRATION_STEP_FAILED
IDEMPOTENCY_CONFLICT
```

其他 raw/unknown/spoofed rejection统一为无 context的 `HOST_TRANSPORT_UNAVAILABLE`。本任务自己产生的错误固定如下：

| 场景 | code | retry / recovery |
|---|---|---|
| invalid factory/invocation input | `RUNTIME_OPTIONS_INVALID` | `never / fix_input` |
| invalid catalog或 exact path缺失 | `SCHEMA_PATH_UNAVAILABLE` | `never / upgrade_runtime` |
| current较新 | `SCHEMA_NEWER_THAN_RUNTIME` | `never / upgrade_runtime` |
| malformed inspect/apply success | `STORAGE_CORRUPT` | `never / manual_storage_repair` |
| Host拒绝 current migration fence | `MIGRATION_LEASE_LOST` | `never / retry_with_current_state` |
| Host step进入 stable failure | `MIGRATION_STEP_FAILED` | `never / manual_storage_repair` |
| same key绑定了不同 path/target/input | `IDEMPOTENCY_CONFLICT` | `never / fix_input` |

所有 public error均由 accepted `createRuntimeHostError` 新建并 frozen；`message===code`，无 raw cause/input/absolute path，且本任务永不产生或复制 `currentRevision`。

## 5. Contract

### CTR-ITEM-02-007

- **Surface：** internal schema compatibility / migration coordinator over the accepted `SchemaMigrationHostPort`；不增加 public package export。
- **输入 / 输出：** 输入 exact owner、derived namespace、target integer version、ordered exact step IDs、stable idempotency key 与本 attempt current lease fence；输出 frozen `{currentVersion,targetVersion,stepReceipts}`，no-op receipts为空，forward success每项必须 exact ordered `verified` + canonical digest。
- **稳定错误：** `SCHEMA_NEWER_THAN_RUNTIME`、`SCHEMA_PATH_UNAVAILABLE`、`MIGRATION_LEASE_LOST`、`MIGRATION_STEP_FAILED`、`STORAGE_CORRUPT`、`IDEMPOTENCY_CONFLICT`；Host transport/storage failure按第 4.8 节归一且不重试。
- **Mock / 消费方：** scripted migration Host；下游 `WO-ITEM-02-007/008/009/010` 与 ITEM-30。
- **版本：** migration protocol `1`；catalog/path/idempotency identity immutable，fence只是可替换 authorization epoch；observable shape或 ownership变化必须先做 Contract review。

### 5.1 状态机、不变量与禁止替代实现

#### Coordinator observable state machine

```text
factory validation
  ├─ invalid seam/input ───────────────→ RUNTIME_OPTIONS_INVALID
  ├─ invalid catalog ──────────────────→ SCHEMA_PATH_UNAVAILABLE
  └─ frozen stateless coordinator

invocation preflight
  ├─ invalid / owner mismatch ─────────→ RUNTIME_OPTIONS_INVALID (inspect=0, apply=0)
  └─ inspect exactly once
      ├─ malformed/corrupt ────────────→ STORAGE_CORRUPT (apply=0)
      ├─ current == target ────────────→ verified no-op (apply=0)
      ├─ current > target ─────────────→ SCHEMA_NEWER_THAN_RUNTIME (apply=0)
      └─ current < target
          ├─ path missing ─────────────→ SCHEMA_PATH_UNAVAILABLE (apply=0)
          └─ whole-path apply exactly once
              ├─ exact all-verified ───→ frozen compatible result
              ├─ malformed response ──→ STORAGE_CORRUPT
              └─ typed/raw failure ────→ normalized stable error
```

#### Crash / recovery不变量

- call返回 error不能证明 mutation为 old或new；同一次 invocation绝不自动 replay。
- Host在整条 path完成前必须保留足以让同 operation identity exact resume的 durable facts；coordinator不合成 missing receipt。
- verified step不能因同 fence retry或 higher-fence takeover重复执行；这是 Host evidence，不是 JS Map/counter保证。
- response lost后 inspect target+valid integrity只返回 no-op；历史 receipts不会为“补齐返回值”再次 apply。
- inspect仍低于 target时，coordinator只按该 durable current重新生成 exact path并透传同 stable key/current fence。若这与 Host保存的 original path不一致，Host必须返回 `IDEMPOTENCY_CONFLICT` 或 stable corruption verdict；JS不得改 key、跳 step或截断历史来制造成功。
- current fence更高只是 caller提供的新 attempt authorization；coordinator不以 `>` 比较代替 Host验证。旧 fence永远无权继续 mutation。
- cancellation/deadline只由上层停止等待；已经提交的 Host mutation不回滚。coordinator没有 AbortSignal/timer分支。

#### Clock 与 owner不变量

- coordinator production source对 Clock/system time的调用数恒为0。
- Host无法安全验证 current fence/Clock authority时不得 mutation；schema Port对无效migration authorization使用 `MIGRATION_LEASE_LOST`，coordinator不 fallback到 JS Clock。
- 每个 inspect/apply都携带同一个 copied OwnerScope与 exact derived namespace；没有全局 currentVersion/latest/fence cache。
- owner mismatch在 Host调用前拒绝；跨 owner Host response不能被本任务缓存或重放。

#### 禁止替代实现

- callback catalog、`run/up/down/sql/apply`函数、dynamic import、filesystem scan、glob、manifest scan或 source version discovery；
- JS `prepared/applied/verified` store、per-step apply、repository mutation、compensating downgrade或 auto repair；
- `Date.now`/`performance`/timer/random、JS lease续期、fence数值越大即授权；
- `latest=Math.max(catalog)`、允许 gap/branch/duplicate、对 path sort后静默接受非法 catalog；
- malformed receipt后 retry、catch后换 idempotency key、transport error即判 old/new；
- public export、package entrypoint/API Report修改、generic `Record<string, unknown>` Port、Proxy/generic dispatch、raw Error透传；
- 用 candidate fake Host通过声明 Rust transaction、SQLite durability、Clock authority或 process crash已验证。

## 6. 行为与边界

| Behavior | 本任务场景 | Exact observable boundary |
|---|---|---|
| `BEH-ITEM-02-004` | Runtime startup timeout/cancel发生在 inspect/apply await 外层 | coordinator不接收 timer/signal、不伪造Host rollback；当前call自然settle事实由上层丢弃，新Runtime按 durable inspect恢复 |
| `BEH-ITEM-02-006` | schema apply在call boundary失联或Host内部处于prepared/applied unknown window | exception不决定old/new；同call零auto-replay；新call只按version+integrity+same path/idempotency/current fence分类 |
| `BEH-ITEM-02-010` | inspect/apply receipt损坏、path未知或schema较新 | namespace unavailable；稳定corrupt/path/newer error；不修复、不降级、不继续ready |

### 6.1 `FX-ITEM-02-005` frozen fixture oracle

#### JSON closed schema

`packages/sdk/test/fixtures/item-02/migration-matrix-v1.json` 必须手写，顶层 own keys exact且顺序固定：

```text
schemaVersion,fixtureId,owners,catalogs,cases
```

- `schemaVersion=1`；`fixtureId="FX-ITEM-02-005"`。
- `owners` dense array按 `ownerId` code-unit严格递增；每 row exact `{ownerId,owner,namespace}`，owner exact `{appId,ownerSubjectId}`。
- 固定两个 owner literal：

| ownerId | owner | namespace oracle |
|---|---|---|
| `owner-a` | `{appId:"prologue.fixture",ownerSubjectId:"owner:migration-a"}` | `sha256:7b9c15339d31cf244d828cc4b85a641016241187beda3e11f4725035340bb573` |
| `owner-b` | `{appId:"prologue.fixture",ownerSubjectId:"owner:migration-b"}` | `sha256:ec497605313c5428d9f5b82bf4da203804fa6f77e8678bff628d116363d4b12f` |

- `catalogs` dense array按 `catalogId` code-unit严格递增；row exact `{catalogId,steps}`；step exact `{stepId,fromVersion,toVersion}`。
- 固定 catalog：
  - `catalog-main`：`migrate-0-1 (0→1)`、`migrate-1-2 (1→2)`、`migrate-2-3 (2→3)`；
  - `catalog-short`：只有 `migrate-0-1 (0→1)`。
- `cases` exact 11 rows，按 `caseId` code-unit严格递增。每 row exact：

```text
caseId,ownerId,catalogId,targetVersion,attempts,hostScript,expectedCalls
```

- `attempts` dense array；每 row exact `{leaseFence,idempotencyKey,outcome,code,finalVersion,stepIds}`。`leaseFence`是canonical u64 decimal JSON string；test boundary转 bigint。`outcome`只为 `success|error`；success时 `code=null`、`finalVersion`为target；error时 `code`为closed expected code、`finalVersion=null`。`stepIds`永远是literal expected output，不能从 candidate planner生成。
- `hostScript` exact `{inspect,apply}`；两个 dense array逐调用消费。script row只使用以下closed union：
  - inspect ok：`{status:"ok",currentVersion,integrityDigest}`；
  - inspect malformed：`{status:"malformed",variant}`；
  - apply ok：`{status:"ok",currentVersion,targetVersion,stepReceipts}`；
  - apply error：`{status:"error",code}`；
  - apply response loss：`{status:"transport_lost",durableVersion,verifiedStepIds}`。
- `expectedCalls` exact `{inspect,apply,executedStepIds}`；最后一项是literal Host-side step execution oracle，用于证明response loss/resume不重复执行 verified step。它不表示 coordinator拥有 durable state。
- 所有 integrity/step digest都用 canonical lowercase 64-hex literal。fixture不包含 function、SQL、path、secret、wall/monotonic time、raw error或 absolute environment identity。

#### Exact 11-case oracle

| caseId | Script / attempts | Exact oracle |
|---|---|---|
| `CASE-01-same` | main；inspect v2；target2；fence7 | success v2、`stepIds=[]`；inspect1/apply0 |
| `CASE-02-one-step` | main；inspect v1；target2；apply exact verified `migrate-1-2` | one apply command `current=1,target=2,steps=[migrate-1-2]`；success frozen receipt |
| `CASE-03-multi-step` | main；inspect v0；target3；three ordered verified receipts | one apply，literal order `0-1,1-2,2-3`；each Host execution once |
| `CASE-04-newer` | main；inspect v3；target2 | `SCHEMA_NEWER_THAN_RUNTIME`；inspect1/apply0 |
| `CASE-05-missing-path` | short；inspect v0；target2 | `SCHEMA_PATH_UNAVAILABLE`；inspect1/apply0；不猜 main catalog |
| `CASE-06-corrupt-inspect` | inspect digest uppercase/short/extra variant | `STORAGE_CORRUPT`；apply0 |
| `CASE-07-corrupt-apply` | v0→3；Host receipt reordered `1-2,0-1,2-3` | `STORAGE_CORRUPT`；apply1且无第二 call |
| `CASE-08-stale-fence` | v0→1；Host apply拒绝 fence6 | `MIGRATION_LEASE_LOST` exact policy；无 JS retry |
| `CASE-09-step-failed` | v1→2；Host返回 `MIGRATION_STEP_FAILED` | exact stable error；无 synthetic receipt/repair |
| `CASE-10-lost-then-target` | attempt1 inspect v0，apply durable target2后 response loss；attempt2 same key/fence inspect v2 | attempt1=`HOST_TRANSPORT_UNAVAILABLE`；attempt2 no-op；总 inspect2/apply1，steps各执行一次 |
| `CASE-11-higher-fence-resume` | attempt1 fence7在v0→3验证首步后response loss且inspect仍v0；attempt2旧fence7=`MIGRATION_LEASE_LOST`；attempt3同key higher current fence8 exact resume | apply commands除fence外 owner/namespace/current/target/path/key byte-equivalent；最终success；三个step总执行各一次，旧fence从未重新获权 |

owner namespace literal必须由 test 使用独立 Node `createHash("sha256")` 对 CTR-ITEM-02-001 exact preimage复算；不得调用 candidate `deriveOwnerNamespaceDigest` 生成 expected。path、call count、receipt order与 error code也都从 fixture literal读取，不能从 candidate output回填 fixture。

Fixture v1 不原地改变字段、case数或 oracle语义；Contract变化时新增 versioned fixture文件并先做 design review。

## 7. 验收

### 7.1 `schema-migration.test.ts` 必须覆盖

| Case | Trigger | Exact assertions |
|---|---|---|
| `TEST-01` | valid factory + caller事后mutate catalog/rows/host methods | captured original methods仍以原 receiver运行；path不变；coordinator/result frozen且无alias |
| `TEST-02` | factory missing/extra/symbol/accessor/inherited/Proxy，host method非法 | `RUNTIME_OPTIONS_INVALID`；getter/Host calls=0；无 partial coordinator |
| `TEST-03` | empty/valid unordered catalog；duplicate ID/from/edge、gap、branch、self/nonsequential/overflow/callback/extra row | empty/valid按规则；所有非法=`SCHEMA_PATH_UNAVAILABLE`且 Host calls=0；unordered valid path仍按version |
| `TEST-04` | invocation closed-shape、version/fence/idempotency bounds | invalid=`RUNTIME_OPTIONS_INVALID`；inspect/apply=0；input mutation不改变 accepted command |
| `TEST-05` | owner B + owner A namespace，或 malformed owner/namespace | `RUNTIME_OPTIONS_INVALID` before Host；两个valid owner同 target/key的calls/state完全隔离 |
| `TEST-06` | fixture CASE-01～05 | exact same/one/multi/newer/missing path outcome、commands和call count |
| `TEST-08` | apply exact success + Host/caller mutate response/result | output deep-frozen copy；command/receipt顺序、digest不变 |
| `TEST-09` | apply current/target mismatch；missing/extra/reordered/duplicate/nonverified/bad digest/sparse/accessor receipt | 每项 `STORAGE_CORRUPT`；apply1；inspect/apply不自动重跑 |
| `TEST-10` | `MIGRATION_LEASE_LOST`、`MIGRATION_STEP_FAILED`、`IDEMPOTENCY_CONFLICT`、storage/transport errors含 raw context | exact central policy；只复制safe refs；无 message/stack/path/currentRevision；每 invocation apply≤1 |
| `TEST-11` | fixture CASE-10 response loss后再次显式调用 | first call不自行inspect/retry；second inspect target返回empty no-op；step执行一次 |
| `TEST-12` | fixture CASE-11 same/higher/old fence schedule | coordinator不比较/缓存 fence；同 key/path只变fence；Host old-fence deny和higher takeover；verified step不重复 |
| `TEST-13` | inspect返回below-target suffix但Host idempotency row绑定不同 original path | Host `IDEMPOTENCY_CONFLICT` exact透出；JS不换 key、prepend/drop step或repair |
| `TEST-14` | two concurrent same-owner/same-command calls | 每 invocation inspect1/apply≤1；Host dedupe可回同 receipt；coordinator无queue/cache，Host step execution exact once |
| `TEST-15` | concurrent owner A/B使用同 IDs/key/target | commands保持各自 owner+namespace；无cross-owner receipt/cache；mutation source inputs无alias |
| `TEST-16` | static source/export/diff scan | source仅一个export；只导入 identity/contract/errors；无Clock/system time/random/SQL/callback/latest/per-step loop apply/public export/debug/repair；actual patch只三条allowlist path |

scripted Host只存在于 test file，显式实现 `inspect/apply`，以 dense FIFO script驱动并验证收到的 exact frozen command。它可以模拟 Host durable facts与 response loss，但测试描述必须写明 `securityEvidence=none`，不得把 counter/Map称为 durable transaction evidence。

### 7.2 Definition of Done

- [ ] `WO-ITEM-02-003`、`WO-ITEM-02-004`、`WO-ITEM-02-005` 均为 accepted/done，页首由维护者改为 `ready/ready` 后才开始产品写入。
- [ ] exact one-export coordinator API、three-file allowlist、captured typed Host seam、copied/deep-frozen catalog/input/result完成，无第二 Port/error/namespace/Clock owner。
- [ ] catalog validation和 path planner拒绝 callback、duplicate、branch、gap、nonsequential、latest/skip/downgrade；same/newer/missing path均在正确 mutation boundary返回。
- [ ] owner/namespace exact binding、input bounds、Host command copy/freeze与 owner A/B isolation通过。
- [ ] 每 invocation inspect exact一次、apply最多一次；apply只接收完整 path；success只接受 exact ordered all-verified receipts。
- [ ] response loss、already-target no-op、same/higher fence resume、old-fence deny、step failure、path conflict与并发Host idempotency全部不在 JS 自动重放或建立第二状态机。
- [ ] Clock/system time调用为0；所有 error由central factory重建且无 raw cause/path/currentRevision。
- [ ] `FX-ITEM-02-005` exact 11 rows、两个 independent namespace SHA oracle、literal path/call/error oracle全部通过；不扩大到 real Host durability claim。
- [ ] focused Vitest、strict TypeScript与 scoped whitespace check均 exit 0；实际实现 patch只有三条allowlist path，不生成 artifact、evidence、scratch目录或修改 package export。

### 7.3 必跑命令

Focused `VAL-ITEM-02-014`：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/schema-migration.test.ts"]
timeout: 180s
expected exit: 0
```

Scoped strict TypeScript（仓库当前没有 `packages/sdk/tsconfig.json`，不得引用不存在的 project file）：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest","packages/sdk/src/storage/schema-migration.ts","packages/sdk/test/item-02/schema-migration.test.ts"]
timeout: 120s
expected exit: 0
```

Scoped diff whitespace check：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["git","diff","--check","--","packages/sdk/src/storage/schema-migration.ts","packages/sdk/test/fixtures/item-02/migration-matrix-v1.json","packages/sdk/test/item-02/schema-migration.test.ts"]
timeout: 30s
expected exit: 0
```

全 ITEM aggregate `VAL-ITEM-02-002` 只有在 WO-007/010 的测试文件也已存在后才由维护者运行，不是本 Action focused验收的替代品。本任务不引用当前仓库不存在的 `VAL-ITEM-02-022` runner；独立验收机制未来若由治理 Item正式落地，必须先作为 read-only accepted source写回本 WO，不能靠名称冒充可执行命令。

## 8. 失败与恢复

### 8.1 Write allowlist

执行者只可 create/modify：

```text
packages/sdk/src/storage/schema-migration.ts
packages/sdk/test/fixtures/item-02/migration-matrix-v1.json
packages/sdk/test/item-02/schema-migration.test.ts
```

禁止修改其他任意文件，尤其包括：

- `docs/**`、其他 `WO-*`、Item README/plan/contract/behavior、roadmap；
- `packages/sdk/src/kernel/identity.ts`、`host/contract.ts`、`host/errors.ts`、Atomic/Journal/Lease/Secure predecessor source；
- package entrypoint、`package.json`、lockfile、tsconfig、API Report、build/release scripts；
- Rust/Tauri/MemoryHost/FaultHost/consumer source；
- artifact、evidence、result、scratch目录、generated fixture、dependency或 vendor-in。

测试可在 OS memory/temp 与 ignored tool cache运行；不得保留 repo-local scratch。实际 patch中出现第四条 path即验收失败，不得以“顺手修复”扩大 allowlist。

### 8.2 失败 / unknown outcome

- 页首 execution仍为 `blocked`、`lease-store.ts` 不存在或 predecessor未验收：零产品写入，只报告 blocker。
- accepted source/version/signature漂移：零产品写入并报告 `contract_review_required`；不在本任务复制兼容层。
- factory/input/path在 Host调用前失败：Host state与call count均不变。
- inspect失败或 malformed：不 apply；不猜 current version或自动 repair。
- apply known/raw error或 malformed success：可能已发生 Host mutation；当前 invocation立即结束，不做 second inspect/apply。
- response loss恢复只允许 caller发起新 invocation；target+integrity合法返回 no-op，below-target交给 Host same-idempotency resume，其他状态 fail closed。
- `MIGRATION_STEP_FAILED`、`STORAGE_CORRUPT`、`IDEMPOTENCY_CONFLICT` 不 rollback/downgrade/换 key；`MIGRATION_LEASE_LOST` 只能由上层重新取得 current state/fence后显式重试。
- partial implementation可留在三个 allowlist文件供review，但不得把 WO标 done或声明真实 Host、Clock、crash/multi-process能力已完成。
- 如果实现需要新 public field/error/code、Host inspect字段、catalog callback、Clock input、reconciliation API、第四个文件或改变 durable current-version语义，立即停止并先修订 source Contract；执行者不能自行扩约。

## 9. 开工顺序

1. 维护者验收 `WO-ITEM-02-003`，随后解锁并验收 `WO-ITEM-02-004`；确认 `WO-ITEM-02-005` 仍为 done。
2. 维护者核对第 2.1 节 accepted source/版本并把本页执行状态从 `blocked` 改为 `ready`；执行者不自行翻状态。
3. 执行者只读第 2.1 节 source，先实现 closed readers、safe error rebuild、Host method capture与 catalog snapshot；通过 factory/input negative tests。
4. 实现 inspect→same/newer/path planner；确认 incomplete path前 apply=0。
5. 实现 one-call apply command和 exact all-verified response projector；不加入 callback、Clock、queue或 retry。
6. 手写 `FX-ITEM-02-005`，以独立 Node SHA和literal path/call/error oracle驱动 scripted Host；完成 recovery/concurrency/owner isolation/static scan。
7. 运行第 7.3 节三条命令，review实际 patch只含第 8.1 节三条 path。
8. 交付只报告改动文件、命令结果、未决 Contract冲突；不生成额外证据目录、结果清单或 Runtime/model绑定说明。
