# WO-ITEM-02-003 AtomicStore typed codec、CAS 与 immutable cursor kernel

> 本文件是该任务的完整技术需求书。执行者只需读取本文件和第 2.1 节明确列出的已验收源码；不得从聊天记录、相邻 Item、未来 Rust Host 或测试文件补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-A` |
| 执行前置 | 已全部验收；本任务可按第 9 节开工 |
| 解锁条件 | 已满足：`host/contract.ts` / `host/errors.ts` 已同步 WO-002-A signatures，focused amendment test、回归测试与 strict tsc 通过 |

## 0. 已冻结的上游 amendment

`CTR-ITEM-02-003 1.0.0-rc.16` 已采用下列五项决定；它们不是本任务的可选设计。独立 `WO-ITEM-02-002-A` 负责把对应类型与唯一安全错误 factory同步到accepted source，所以本WO的设计已完整，但产品执行必须等待该前置验收。

| 决策 | Frozen Contract | Source owner / 本任务使用方式 |
|---|---|---|---|
| delete receipt | `StoreCommitReceipt.valueDigest` 为 `` `sha256:${string}` \| null ``；live返回digest，delete exact `null` | `host/contract.ts`；本任务按该值构造/回放receipt，不发明替代digest |
| idempotency retention | owner namespace内每个accepted key一行，lookup不依赖current record；JS kernel exact 8192 rows、no eviction，real Host no silent reuse | 本任务private ledger；不增加public retention knob |
| current revision | `RuntimeHostError.currentRevision` only/required for `REVISION_CONFLICT`，范围`0..2147483647` | `host/errors.ts`；本任务只调用accepted factory，不解析safeRef |
| lease binding | `StoreCommit` source union要求`leaseKey/leaseFence`成对；fingerprint顺序在valueDigest后依次leaseKey、leaseFence | `host/contract.ts`；本任务按exact key调用fence validator |
| codec value/bounds | 所有Atomic generic约束`T extends CanonicalStoreData` top-level source boundary；runtime仍验证exact closed graph，top-level null只作delete、nested null合法；bytes `0..1_048_576` | `host/contract.ts` + 本任务runtime descriptor/roundtrip validator |

WO-002-A未完成时，本文件只允许设计审阅与oracle复算，三条产品allowlist path不得创建。WO-002-A完成后，维护者只把页首 execution改为`ready`；执行者仍不得修改Contract/error source。

## 1. 功能与目标

为所有 Prologue repository 提供一个 owner-isolated typed AtomicStore primitive：

- typed value 只能由调用方明确提供的 `CanonicalStoreCodec` 决定 bytes；Host 不解释 domain field；
- create/update/delete/recreate 使用单一 CAS linearization point，revision 永不回退；
- idempotency receipt 与 record commit 同时发布，任意已保留旧 key 都能 exact replay；
- get/list 返回 copied、deep-frozen typed value，caller mutation不影响后续读取；
- list 冻结完整 raw live-row window，所有页共享一个 digest，cursor 绑定 owner/query/codec/window/last raw tuple，且 single-use；
- optional lease fence 在 record/ledger mutation 前由唯一 Lease owner同步验证；
- JS kernel 是 MemoryHost 的 deterministic semantic backend，不宣称 SQLite、fsync、process crash或跨进程 durability。

完成后，ITEM-03/04/06/27 等 repository 只需依赖既有 `AtomicStorePort`，不会各自重写 CAS、idempotency、owner isolation 或 cursor。

本任务只交付三条 path：

```text
packages/sdk/src/storage/atomic-store.ts
packages/sdk/test/fixtures/item-02/atomic-cas-v1.json
packages/sdk/test/item-02/atomic-store.contract.test.ts
```

## 2. 必要背景与系统边界

### 2.1 唯一允许读取的已验收源码

执行前必须确认以下 source exports 存在且语义未漂移：

```text
packages/sdk/src/kernel/identity.ts
├── deriveOwnerNamespaceDigest({appId,ownerSubjectId})
└── owner namespace exact canonical algorithm

packages/sdk/src/kernel/sha256.ts
├── sha256Bytes(Uint8Array)
├── sha256Hex(Uint8Array)
└── sha256Digest(Uint8Array)              # 全 SDK 唯一同步 browser-safe SHA-256

packages/sdk/src/host/contract.ts
├── ExactRef / OwnerScope                 # 唯一类型 owner
├── AtomicStorePort
├── StoreGet / StoreList / StoreCommit
├── CanonicalStoreData / CanonicalStoreCodec
├── StoredEnvelope / StoreCommitReceipt / StablePage
└── WO-002-A accepted nullable digest / paired lease source union

packages/sdk/src/host/errors.ts
├── RuntimeHostError / RuntimeHostErrorCode
├── createRuntimeHostError
└── WO-002-A accepted currentRevision closed context
```

本文件不允许执行者读取相邻 WO 来补接口。`WO-ITEM-02-004` 后续拥有 `LeaseStoreKernel` 与 shared `LeaseFenceValidator` 名称；本任务只在自己的 factory option 中使用下文 inline structural callback，不声明第二个公共/shared lease type。

### 2.2 Owner 与依赖方向

| 事实 / 状态 | 唯一 owner | 本任务的权限 |
|---|---|---|
| owner namespace digest | `kernel/identity.ts` | 调用并归一 invalid owner；不得复制算法 |
| SHA-256 | `kernel/sha256.ts` | 导入；不得复制 constants/loop、Node crypto或WebCrypto |
| public Port/type | `host/contract.ts` | type-import；不得重声明/shadow |
| stable error policy | `host/errors.ts` | 调用 factory；不得建第二 code/policy或透传 raw cause |
| typed codec bytes | caller-owned codec | 同步 closed validation、copy、determinism/roundtrip check；函数不跨 IPC |
| JS record/idempotency/window/cursor state | `storage/atomic-store.ts` | 本任务唯一 writer；closure private，无 debug/import/reset |
| real durable record/transaction/cursor signer | future Rust/Tauri Host | 本任务只给 semantic reference，不能冒充其证据 |
| domain filter/sort/projection/repository | 各领域 Item | AtomicStore 只返回 fixed raw page，不 decode domain field做查询 |

### 2.3 下游消费者

- `WO-ITEM-02-006` 用 CAS/idempotency 保存 migration facts；schema state machine仍归它。
- `WO-ITEM-02-008` 在 Rust/SQLite 中实现同一 observable contract；它不复用 JS Map 来声称 durability。
- `WO-ITEM-02-009` 以 explicit test cursor epoch组合 `createAtomicStoreKernel` 到 MemoryHost；`securityEvidence` 仍为 `none`。
- `WO-ITEM-02-010` 在 Port call boundary丢 receipt；recovery只看 revision + value digest + idempotency receipt。
- ITEM-06 每次只消费一页 fixed raw order并原样传 cursor；它不签发第二 token或缓存 overscan rows。
- ITEM-27 拥有 typed collection/batch/secure body semantics；本任务不创建产品 entity、collection或transaction DSL。

### 2.4 明确非目标

- 不实现 SQLite、Rust、Tauri IPC/ACL、filesystem、fsync、process crash、multi-process transaction或真实 Host cursor MAC。
- 不实现 Journal、Lease state machine、SecureContent、schema migration、event、Session、Artifact、AppData或 domain repository。
- 不暴露 SQL、path、raw record bag、generic query/predicate、backend handle、debug snapshot、cursor decoder或 owner override。
- 不读取 clock、`Date.now()`、timer、`performance`、random、environment、process或path。
- 不修改 package entrypoint/API Report，不增加 dependency/lockfile，不创建 artifact/evidence 目录。

## 3. 架构位置与调用链

### 3.1 Commit

```text
domain repository
→ computeAtomicCommitFingerprint(command without idempotency/inputFingerprint)
→ AtomicStorePort.commit(closed typed command)
→ copy/freeze CanonicalStoreData
→ codec encode twice + decode/re-encode roundtrip + bytes copy
→ deriveOwnerNamespaceDigest + valueDigest + exact fingerprint
→ compare caller inputFingerprint
→ enqueue one AtomicStore FIFO operation
→ full owner-scoped idempotency lookup
   ├─ same key/same fingerprint → copied original receipt; no fence/CAS/mutation
   └─ same key/different fingerprint → IDEMPOTENCY_CONFLICT
→ optional exact leaseKey/fence synchronous assertion
→ validate private record invariant + expectedRevision
→ one linearization point publishes record/tombstone + ledger + mutation sequence
→ copied/frozen StoreCommitReceipt
```

### 3.2 Get

```text
domain repository
→ AtomicStorePort.get({Runtime owner,kind,id,codec})
→ closed input/codec copy
→ FIFO read linearization captures one private raw record copy
   ├─ absent/tombstone → null
   └─ live → verify owner/kind/id/revision/codec/digest invariant
→ outside queue: decode fresh bytes → clone/freeze CanonicalStoreData
→ canonical re-encode exact-equals stored bytes/digest
→ copied/frozen StoredEnvelope<T>
```

### 3.3 List 与 cursor

```text
first StoreList
→ FIFO freezes all current live rows for exact owner+kind
→ verify codec/digest, sort by id UTF-16 code units then revision numeric
→ capture mutationSequence as snapshot fence
→ compute full-window snapshotDigest
→ reserve raw page
→ outside queue decode/re-encode page rows
→ FIFO finalizes page and, if rows remain, mints one active cursor

continuation StoreList
→ validate opaque token grammar + lookup private cursor state
→ exact owner/kind/query/codec/window/expiry check
→ atomically consume token and reserve next raw page after stored last tuple
→ outside queue decode/re-encode page rows
→ FIFO finalizes next single-use token or closes window
```

Codec callback不在 FIFO critical section内运行，避免 application callback re-enter store形成第二状态 owner。对 continuation，一旦 exact token在 reserve linearization point被消费，即使后续 decode 失败也不能重用；该 window被关闭并返回 `STORAGE_CORRUPT`。真实 Host 必须在自己的 transaction 中实现等价 old/new与cursor consumption，不照搬 JS 两阶段内存机制。

## 4. 技术逻辑

### 4.1 Exact source exports

`packages/sdk/src/storage/atomic-store.ts` 只能 source-export 以下四个 symbol；它们不进入 package root、Host/Tauri subpath或 API Report：

```ts
import type {
  AtomicStorePort,
  CanonicalStoreData,
  OwnerScope,
  StoreCommit,
} from "../host/contract.js";

type WithoutAtomicCommitControl<T> = T extends unknown
  ? Readonly<Omit<T, "idempotencyKey" | "inputFingerprint">>
  : never;

export type AtomicCommitFingerprintInput<T extends CanonicalStoreData> =
  WithoutAtomicCommitControl<StoreCommit<T>>;

export interface AtomicStoreKernelOptions {
  readonly cursorEpoch: `sha256:${string}`;
  readonly assertCurrentFence?: (input: Readonly<{
    owner: OwnerScope;
    key: string;
    fence: bigint;
  }>) => void;
}

export function computeAtomicCommitFingerprint<T extends CanonicalStoreData>(
  input: AtomicCommitFingerprintInput<T>,
): `sha256:${string}`;

export function createAtomicStoreKernel(
  input: Readonly<AtomicStoreKernelOptions>,
): AtomicStorePort;
```

约束：

- `StoreCommit` 是accepted paired-lease union；private distributive helper必须保留该union，不能用会把pair压平成两个独立optional field的non-distributive mapped shape。
- factory input 是 plain closed exact object。`cursorEpoch` 必填 canonical digest；`assertCurrentFence` 缺省合法，显式 `undefined`、extra/symbol/accessor/inherited key或非 function非法。
- returned Port outer object及 `get/list/commit` own method properties冻结；state、queue、maps和sequence只在 closure。
- 不新增 exported validator、backend interface、cursor type、record type、limits、debug/reset/import、transaction或 error helper。
- `computeAtomicCommitFingerprint` 与 `commit` 调用同一个 private prepare path；前者不接受/读取 idempotency key或 caller fingerprint，只返回按第 4.4 节重算的 digest。

### 4.2 Closed input、值域与固定 bounds

所有 public/factory/helper input必须在排队或 callback 前通过 descriptor-based closed validation：plain `Object.prototype` object、own enumerable data keys exact；拒绝 array（除 value graph自身允许的数组）、class、`null`、symbol、inherited/accessor、Proxy trap异常、missing/extra、coercion和 trim 后才合法的值。

| 值 | Exact 规则 |
|---|---|
| owner | exact `{appId,ownerSubjectId}`；调用 accepted `deriveOwnerNamespaceDigest`，任何 identity error归一 `RUNTIME_OPTIONS_INVALID` |
| kind / codecId | UTF-8 `1..128` bytes；lowercase ASCII regex `^[a-z0-9]+(?:[._:-][a-z0-9]+)*$` |
| record id / idempotency key / leaseKey | UTF-8 `1..256` bytes；regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` |
| revision | integer `0..2147483647`；成功若需从 max + 1则 `STORAGE_CORRUPT`，不 wrap |
| codecVersion | integer `1..2147483647` |
| digest/fingerprint/cursorEpoch/queryFingerprint | exact lowercase `^sha256:[a-f0-9]{64}$` |
| leaseFence | primitive bigint `0n..18446744073709551615n`；与 leaseKey 同时出现/缺省 |
| list limit | integer `1..200`；continuation 可改变，其他 binding不可变 |
| cursor | exact `^atomic-cursor:[a-f0-9]{64}$`；任何其他 string/shape为 `CURSOR_INVALID` |
| encoded bytes | exact `Uint8Array`（不把 Buffer/其他 view 当等价），长度 `0..1_048_576`；进入 state前新 copy |

accepted `host/contract.ts` 的 `CanonicalStoreData` 是top-level generic boundary；下列source shape只作阅读说明，`atomic-store.ts` 必须type-import，不得重声明：

```ts
export type CanonicalStoreData =
  | boolean
  | string
  | number
  | Readonly<object>;
```

source的`object`分支用于兼容named interface与nested generic record，不代表任意object可运行。runtime live graph exact为finite number/boolean/string、dense array、plain `Object.prototype` object，nested null合法；plain object/array按第4.2节descriptor规则递归验证。cycle、class、Date、Map、Set、Error、function、symbol、bigint、`undefined`、sparse array、non-finite number、TypedArray/ArrayBuffer和accessor一律不在runtime值域。clone按descriptor读取且用`WeakMap`保留重复引用、active-stack拒绝cycle；object property必须用`Object.defineProperty`建立own enumerable data property，不能用赋值触发`__proto__` setter，随后从叶到根冻结全新array/plain object。top-level `null` 在`StoreCommit.value`中只表示delete，不能表示live value。任何non-null write的codec roundtrip若decode为top-level null，必须以`RUNTIME_OPTIONS_INVALID`零mutation拒绝；任何stored live bytes在get/list decode为top-level null，必须归类`STORAGE_CORRUPT`且不返回envelope/page。

Fixed deterministic JS kernel limits（均为 private constant，不 export、不接受 caller override）：

| 资源 | 上限 | 满载行为 |
|---|---:|---|
| logical record rows（含 tombstone） | `4096` / kernel | 新 logical key零 mutation `STORAGE_UNAVAILABLE`；existing update/replay仍可运行；不 silent delete tombstone |
| idempotency ledger rows | `8192` / kernel | 新 key零 record/ledger mutation `STORAGE_UNAVAILABLE`；任何已存 key仍可 replay/conflict；绝不 silent eviction/reuse |
| open/reserved snapshot windows | `32` / kernel | 先回收已过期 active window；仍满则 first page `STORAGE_UNAVAILABLE` |
| rows in one window | `4096` | first page `STORAGE_UNAVAILABLE`；不返回 partial window |
| copied bytes in one window | `8_388_608` | first page `STORAGE_UNAVAILABLE`；不返回 partial window |
| cursor idle age | `64` successful list reservations | 超过后 token/window清理，使用为 `CURSOR_INVALID` |

容量错误不回显 count、owner、kind或bytes。测试 kernel没有自动 compaction/GC；real Host的 durable retention/容量必须在其 Contract 内实现，不能把本常量当 SQLite durability承诺。

### 4.3 Codec deterministic / roundtrip algorithm

`CanonicalStoreCodec` 本身必须是 closed exact `{codecId,codecVersion,encode,decode}` plain object；四项均 own enumerable data property，函数 exact callable。执行顺序：

**写入 / fingerprint helper：**

1. 先 clone/deep-freeze caller `value` 的 `CanonicalStoreData` graph；null delete不调用 codec。
2. 对同一 frozen clone同步调用 `encode` 两次；每次 result立刻验证/copy。throw、非 exact Uint8Array、越界或两份 bytes不同 → `RUNTIME_OPTIONS_INVALID`。
3. 用一份 fresh bytes copy调用 `decode`，把 output clone/deep-freeze为 `CanonicalStoreData`；throw、unsupported graph或 top-level null → `RUNTIME_OPTIONS_INVALID`。
4. 对 decoded frozen clone再次 `encode`；bytes必须逐 byte等于最初 bytes，否则 `RUNTIME_OPTIONS_INVALID`。
5. `valueDigest=sha256Digest(bytes)`；private state只保存 copied bytes/digest/codec identity，不保存 caller或decoded object。

**读取：**

1. 在 queue内先验证 private record/window 的 bytes长度、stored digest、codec metadata与 structural invariant。
2. queue外对 fresh bytes调用 `decode`，clone/deep-freeze output，再调用 `encode`一次。
3. decode throw、unsupported graph、top-level null、re-encode非 exact Uint8Array/越界、bytes不等或 digest不等 → `STORAGE_CORRUPT`；不返回 partial envelope/page。
4. success envelope outer/ref/value与 page/items全部是新 copy且递归冻结；caller无法改变 private bytes或 future decode。

codec函数是 application-supplied deterministic pure seam；kernel检测可观察 nondeterminism，但不声称能证明任意函数数学纯度。不得用 `JSON.stringify(value)`、structuredClone、locale sort或 provider serializer替代 codec truth。

### 4.4 Canonical owner、key、value 与 commit fingerprint

逻辑 key exact 为 `(ownerDigest, kind, id)`，必须用 nested Map表达，不能用 delimiter string拼接；不同 owner先在第一层隔离。

value digest：

```text
valueDigest = SHA256(canonical codec bytes)
delete valueDigest = null
```

commit fingerprint 先构造下列固定 key 顺序单行 JSON；只能对 individual string调用 `JSON.stringify`，不能 stringify caller object：

```text
{"ownerDigest":<JSON digest>,
 "kind":<JSON string>,
 "id":<JSON string>,
 "expectedRevision":<integer>,
 "codecId":<JSON string>,
 "codecVersion":<integer>,
 "valueDigest":<JSON digest or null>,
 "leaseKey":<JSON string or null>,
 "leaseFence":<JSON canonical unsigned-decimal string or null>}
```

上面换行只为阅读；实际 bytes exact 为：

```text
UTF8("prologue-atomic-commit-v1\0" + singleLineJson)
```

然后 `sha256Digest(bytes)`。无 lease 时两个字段都为 `null`；有 lease 时 fence用 `bigint.toString(10)` 后作为 JSON **string**，禁止 number、leading zero、sign或exponent。caller `inputFingerprint` 必须在 idempotency lookup/fence/record read前 exact 等于重算值，否则 `RUNTIME_OPTIONS_INVALID`。

`FX-ITEM-02-003` 必须包含以下独立 Node SHA oracle（NUL 在 JSON 文件中写为 `\u0000`）：

```text
owner A digest:
sha256:89bab4c7c04384715e4db07d5ab30538328f7cf632446b2a5c6e10b6c37b7e1d

UTF8 value {"label":"alpha","rank":1}:
sha256:fcb5b46a453a64b237f4edbdf5acda3171964758c727666fc6e077f7d463f6c1

UTF8 value {"label":"beta","rank":2}:
sha256:e2ffa9e7ff8c7d0eee79d60a07c0f5ee432591fd9d25458d9a10810ad5421858

record-a create expectedRevision=0, alpha, no lease:
sha256:75f9c15c446aedcc16bb449dfac943d0481447726bf0dd99ae6947a9dd939ab8

record-a update expectedRevision=1, beta, no lease:
sha256:be4d0acd92ea73b2049a3f7829afe08a696dbe31a4978ce45e0202035882889a

record-a delete expectedRevision=2, valueDigest=null, no lease:
sha256:cac8f30875a8e9de927315a288f49c0f3419c94cf6aa55cc8ffdaa6d3a005cfe
```

这些 commit oracle已在 `2026-08-10` 以独立 `node:crypto` 按 `CTR-ITEM-02-003 rc.16` 冻结的 `leaseKey`→`leaseFence`字段顺序逐 byte重算，六个 literal全部一致。若accepted source或本表任一preimage漂移，立即停止并进入Contract review；执行者不得让candidate function生成自己的expected。

### 4.5 Private state schema

以下 type只描述 closure内状态，禁止 export、debug getter或序列化为 public bag：

```ts
type AtomicRecordState = {
  readonly schemaVersion: 1;
  readonly ownerDigest: `sha256:${string}`;
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
  readonly codecId: string;
  readonly codecVersion: number;
  readonly tombstone: boolean;
  readonly valueBytes: Uint8Array | null;
  readonly valueDigest: `sha256:${string}` | null;
};

type AtomicIdempotencyState = {
  readonly schemaVersion: 1;
  readonly ownerDigest: `sha256:${string}`;
  readonly idempotencyKey: string;
  readonly inputFingerprint: `sha256:${string}`;
  readonly receipt: StoreCommitReceipt;
};

type AtomicWindowRowState = {
  readonly id: string;
  readonly revision: number;
  readonly codecId: string;
  readonly codecVersion: number;
  readonly valueBytes: Uint8Array;
  readonly valueDigest: `sha256:${string}`;
};

type AtomicWindowState = {
  readonly windowSequence: number;
  readonly mutationSequence: number;
  readonly ownerDigest: `sha256:${string}`;
  readonly kind: string;
  readonly queryFingerprint: `sha256:${string}`;
  readonly codecId: string;
  readonly codecVersion: number;
  readonly rows: readonly AtomicWindowRowState[];
  readonly snapshotDigest: `sha256:${string}`;
  status: "reserved" | "active";
  reservationSequence: number;
  activeCursor: string | null;
};

type AtomicCursorState = {
  readonly token: string;
  readonly windowSequence: number;
  readonly ownerDigest: `sha256:${string}`;
  readonly kind: string;
  readonly queryFingerprint: `sha256:${string}`;
  readonly codecId: string;
  readonly codecVersion: number;
  readonly snapshotDigest: `sha256:${string}`;
  readonly afterId: string;
  readonly afterRevision: number;
  readonly expiresAfterListSequence: number;
};
```

Private owners exact 为：

```text
records:       Map<ownerDigest, Map<kind, Map<id, AtomicRecordState>>>
idempotency:   Map<ownerDigest, Map<idempotencyKey, AtomicIdempotencyState>>
windows:       Map<windowSequence, AtomicWindowState>
cursors:       Map<opaqueToken, AtomicCursorState>
```

另有 safe-integer `mutationSequence/windowSequence/cursorSequence/listSequence/reservationSequence` counters，初值 `0`，每次分配 exact `+1`；任何超过 `Number.MAX_SAFE_INTEGER` 为 `STORAGE_CORRUPT`且零相关 mutation。record与ledger必须在同一 FIFO callback最后一起 publish；不允许先 `Map.set(record)` 再 await/调用 codec/返回 receipt。

Record invariant：live必须 `valueBytes/valueDigest` 都非 null且 digest复验；tombstone必须二者都 null；revision `>=1`；Map三层 key、state owner/kind/id必须一致。Ledger receipt必须与 stored fingerprint/ref/revision/valueDigest/leaseFence exact一致。任何不可能内部状态为 `STORAGE_CORRUPT`，不猜测修复。

### 4.6 Idempotency、CAS 与 mutation linearization

所有 `get/list/commit` 都使用同一个 private FIFO operation queue确定相对顺序；input/codec/value bytes在入队前同步复制。queue callback必须同步返回，不 `await`、不调用 codec、clock、I/O或任意 application callback；唯一例外是新 commit 的 accepted `assertCurrentFence`，它必须同步且位于同一 callback内。

Commit exact顺序：

1. closed-validate/copy command、owner、codec、value、idempotency、optional lease pair；prepare bytes/digests；重算并比对 fingerprint。失败零 queue state/validator call。
2. 进入 FIFO；先按 `(ownerDigest,idempotencyKey)` lookup**所有历史 retained rows**，不是 record 的 latest receipt：
   - same fingerprint：验证 ledger invariant，返回 original byte-equivalent copied/frozen receipt；不读 current record、不调用 fence、不检查 capacity、不增 sequence；
   - different fingerprint：`IDEMPOTENCY_CONFLICT`；不调用 fence、不读/改 record。
3. 新 key若携带 lease pair：validator缺失 → `LEASE_LOST`；否则同步调用 exact `{owner:copiedOwner,key:leaseKey,fence}`。accepted `LEASE_LOST/CLOCK_UNSAFE/STORAGE_CORRUPT/STORAGE_UNAVAILABLE` 用现有 factory重建同 code/safe context后透出；任何其他 throw归一 `STORAGE_UNAVAILABLE`。返回到 publish之间无 callback/yield。
4. 验证 record/ledger capacity与目标 private record invariant。capacity不足=`STORAGE_UNAVAILABLE`；corrupt=`STORAGE_CORRUPT`。
5. 状态机：

```text
absent + value + expected 0       → live revision 1
absent + value + expected != 0    → REVISION_CONFLICT(currentRevision=0)
absent + null                     → NOT_FOUND
live N + expected != N            → REVISION_CONFLICT(currentRevision=N)
live N + value + expected N       → live N+1
live N + null  + expected N       → tombstone N+1
tombstone N + value + expected N  → live N+1
tombstone N + value + expected!=N → REVISION_CONFLICT(currentRevision=N)
tombstone + null                  → NOT_FOUND
```

6. 若 `N=2147483647` 无法递增，`STORAGE_CORRUPT`；不 wrap/reset。
7. 构造新 private record、receipt、ledger和 `mutationSequence+1`，全部 invariant通过后在本 callback最后一起 publish。这一刻是唯一 CAS linearization point。
8. receipt exact：`ref={kind,id,revision:newRevision}`、`previousRevision=expectedRevision`、`revision=newRevision`、`inputFingerprint` exact caller/recomputed值、`valueDigest=prepared digest | null`、lease存在时才含 bigint `leaseFence`。outer/ref递归冻结且每次 replay新 copy或同一不可变 byte-equivalent值均可；不得返回 idempotency key、owner或 raw bytes。

两个同 expectedRevision的新 idempotency key并发 commit按 FIFO只能一个成功；loser得到结构化 current revision。失败不建立 ledger，caller必须读取当前事实并创建新 command/key；不得自动改 expected revision重试。

`A → B → replay A`：A/B分别保留 ledger row；replay A在 current revision已经被 B推进后仍命中 A row并返回 A original receipt，revision不增、B record不改变。这一案例是 full-retention Contract 的强制 oracle。

### 4.7 Get、delete/recreate 与 recovery

- `get` 对 absent/tombstone返回 `null`，且跨 owner与真正 absent同形；不泄露 tombstone revision。
- live row必须与 requested owner/kind/id及 codecId/version exact相等，否则 `STORAGE_CORRUPT`；本 primitive不做隐式 codec upgrade。migration必须用明确旧/new codec在受控 lease/path内完成，不能让 list混读版本。
- returned `StoredEnvelope` exact `{ref,ownerDigest,codecVersion,value,valueDigest}`；`ref.kind=kind`。没有 extra codecId/raw bytes/tombstone字段。
- delete receipt丢失：caller用同 idempotency key + exact fingerprint重放，必须命中 durable/full ledger并返回 original `valueDigest=null` receipt；不得靠 `get(null)`猜 old/new。
- 若 caller丢失原 idempotency key，只能发新 command；revision mismatch通过 `REVISION_CONFLICT.currentRevision`恢复当前 CAS事实。Port不提供 tombstone scan/debug/read-hidden API。
- recreate必须以 tombstone current revision commit non-null value，产生 N+1；绝不重置为1。delete tombstone返回 `NOT_FOUND`，不制造新 tombstone revision。
- JS kernel每次 callback只见完整 old或new，但不证明 process crash。真实 Host必须原子 durable publish record+ledger；无法证明二者一致时 `STORAGE_CORRUPT`，不能从 exception猜commit。

### 4.8 Fixed raw window、snapshot digest 与 cursor frame

第一页只选择 exact owner+kind 的**live current rows**。Host不 decode value做 filter/sort；任何 live row codecId/version与 query codec不一致为 `STORAGE_CORRUPT`，不能静默跳过。sort comparator逐 UTF-16 code unit比较 id；相同 id再按 revision numeric。禁止 `localeCompare`、insertion order或 domain field。

第一页面 FIFO linearization：

1. 验证所有 selected raw row invariant并复制完整 window；tombstone不进入。
2. 检查 row/byte/open-window bounds并确认 sequence仍可 exact +1；超界不保存 partial window、不推进 counter。
3. 捕获 current `mutationSequence` 为 snapshot fence，再分配 `windowSequence`。
4. 计算下列固定 snapshot preimage：

```text
UTF8("prologue-atomic-snapshot-v1\0" +
  {"cursorEpoch":<JSON digest>,
   "windowSequence":<safe integer>,
   "mutationSequence":<safe integer>,
   "ownerDigest":<JSON digest>,
   "kind":<JSON string>,
   "queryFingerprint":<JSON digest>,
   "codecId":<JSON string>,
   "codecVersion":<integer>,
   "rows":[
     {"id":<JSON string>,"revision":<integer>,"valueDigest":<JSON digest>}...
   ]})
```

实际 JSON单行无空白、key顺序如上；rows exact raw sort。`snapshotDigest=sha256Digest(preimage)`，同 window每页不变；row bytes由自己的 valueDigest绑定。window保存 bytes/ref/revision的 private copy，之后 create/update/delete不改变成员或内容。

每次成功 reserve first/continuation raw page使 `listSequence+1`。若还有 rows，finalize分配 cursor sequence并令 `expiresAfterListSequence=currentListSequence+64`（checked safe integer）。cursor preimage exact：

```text
UTF8("prologue-atomic-cursor-v1\0" +
  {"cursorEpoch":<JSON digest>,
   "cursorSequence":<safe integer>,
   "windowSequence":<safe integer>,
   "ownerDigest":<JSON digest>,
   "kind":<JSON string>,
   "queryFingerprint":<JSON digest>,
   "codecId":<JSON string>,
   "codecVersion":<integer>,
   "snapshotDigest":<JSON digest>,
   "afterId":<JSON last scanned raw id>,
   "afterRevision":<last scanned raw revision>,
   "expiresAfterListSequence":<safe integer>})
```

token exact 为：

```text
"atomic-cursor:" + sha256Hex(cursorPreimage)
```

token只通过 hash和private map暴露，不含可解析 frame。mint时若同 token已经指向任何不同 active cursor state，必须关闭当前 reservation并返回 `STORAGE_CORRUPT`，不能覆盖、复用或把两个window合并。JS test epoch不等于真实 secret/MAC；tamper resistance在本 kernel由 exact token lookup提供，real Host必须拥有自己的 process/instance-bound signer/state。

Continuation规则：

- 先完成 non-cursor input validation；invalid owner/kind/query/codec/limit为 `RUNTIME_OPTIONS_INVALID`。cursor字段存在但 grammar/lookup失败为 `CURSOR_INVALID`。
- 找到 token后比较 owner/kind/query/codec/snapshot/window exact binding；mismatch=`CURSOR_INVALID`，**不消费合法 owner的 token**，也不增 listSequence。
- exact binding后检查 `currentListSequence <= expiresAfterListSequence`；超时清理 cursor/window并 `CURSOR_INVALID`。
- accepted continuation在同一 FIFO callback先删除 old token、把 window标 `reserved`，再从 stored `(afterId,afterRevision)` 后取最多 caller新 limit rows；顺序/并发第二次 lookup必然 `CURSOR_INVALID`。
- page decode成功后仅 mint一个下页 token；到末尾删除 window，`nextCursor` key完全缺省。decode失败关闭 window，old token仍已消费。
- first page/continuation都不跨多个 raw page填充 domain结果；上层即使过滤为0 items也原样传 nextCursor。只有 `nextCursor` absent表示 window结束。
- 新 kernel必须收到不同 `cursorEpoch`；旧 token在 restart后 lookup/epoch均失效。相同 MemoryHost seed/options的deterministic replay可产生同一 token schedule，但它仍只有 `securityEvidence=none`，不能宣称真实 Host signer。

固定两行 snapshot oracle：fixture fresh kernel按 record-a/record-b create两次后，第一次 `list(limit=1)`，epoch/query如下，必须得到：

```text
cursorEpoch:
sha256:02f6fd45b5348a1225e47bfcb2bcb8926f9e87cd51f547c2ca4c6b7ee39747c5

queryFingerprint:
sha256:270d5431885d8477534ba1a8f1d901e4c50738fc62c2b17c86fbaff4d81f52aa

snapshotDigest (windowSequence=1, mutationSequence=2):
sha256:23ed6c8d1055cba90986bfcfed91f6d07ae61fc62e8465d251eac5f60fadf021

first cursor (cursorSequence=1, after record-a@1, expiresAfterListSequence=65):
atomic-cursor:493c210f19640e81d657024ed1f4bbbd650f35a978b7b96f9dbeb2617bd77a36
```

snapshot/cursor literal也已在 `2026-08-10` 以同一独立脚本重算并一致。测试必须在 fixture保存完整 snapshot/cursor preimage literal并用 test-only `node:crypto` 复验；不得调用 candidate snapshot/cursor helper（它们也不得 export）。

### 4.9 Safe error precedence 与 redaction

所有 error由 accepted `createRuntimeHostError` 创建；不 throw raw codec/Proxy/validator exception，不设置 raw `cause`，不记录 input/value/bytes/owner/path。第一错误固定如下：

| Priority | Trigger | Exact result / side effect |
|---:|---|---|
| 1 | outer/nested/owner/kind/id/query/limit/codec/lease pair/value graph非法 | `RUNTIME_OPTIONS_INVALID`；codec/fence/queue/state调用为0（value graph/codec encode阶段按第4.3节例外） |
| 2 | cursor字段存在但 grammar非法 | `CURSOR_INVALID`；lookup/state mutation=0 |
| 3 | encode/determinism/roundtrip失败，或 caller fingerprint不是重算值 | `RUNTIME_OPTIONS_INVALID`；ledger/fence/record=0 |
| 4 | retained idempotency same key | same fingerprint replay原 receipt；different=`IDEMPOTENCY_CONFLICT`；两者都不调用 fence/CAS/capacity |
| 5 | new command的 fence validator缺失/拒绝/未知失败 | `LEASE_LOST` / accepted safe code / `STORAGE_UNAVAILABLE`；record+ledger不变 |
| 6 | continuation cursor lookup/binding/expiry/replay/restart失败 | `CURSOR_INVALID`；在读取 window row前失败，不 fallback到 live query/第一页；wrong binding不消费token |
| 7 | private invariant/counter损坏 | `STORAGE_CORRUPT`；不返回 partial fact |
| 8 | new row/ledger/window capacity不足 | `STORAGE_UNAVAILABLE`；不 silent evict、不 partial publish |
| 9 | absent delete | `NOT_FOUND` |
| 10 | expected revision mismatch | `REVISION_CONFLICT` + numeric `currentRevision`；不把 revision编码进 safeRef |
| 11 | read decode/re-encode/digest失败 | `STORAGE_CORRUPT`；get/page无 partial output；continuation token已按 reserve规则消费 |

Binding comparison发生在 token consumption前；因此 wrong owner/query不会烧掉合法 token。两个 exact continuation并发时，一个在 FIFO先成功 reserve并消费，另一个得到 `CURSOR_INVALID`。所有 error对象 frozen，`message===code`，只包含 factory允许的 bounded fields。

## 5. Contract

### CTR-ITEM-02-003

- **Surface：** 既有 public `AtomicStorePort`；internal-only `computeAtomicCommitFingerprint`、`createAtomicStoreKernel`及两个 source types。
- **输入 / 输出：** Runtime-derived owner、kind/id、canonical codec/value、expected revision、full-retention idempotency key、optional exact lease key/fence；返回 typed immutable envelope、constant-digest raw page/opaque single-use cursor或 commit receipt。
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`NOT_FOUND`、`REVISION_CONFLICT(currentRevision)`、`CURSOR_INVALID`、`IDEMPOTENCY_CONFLICT`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`；均使用唯一 Host error factory。
- **Mock / 消费方：** deterministic JS kernel / MemoryHost；all typed repositories、ITEM-06、ITEM-27。Mock不证明Rust transaction、durability、authentication或cursor MAC。
- **版本：** envelope schema `1`、capability `storage.atomic@1`；Port shape、value domain/bounds、fingerprint bytes、receipt nullability、idempotency retention、revision recovery、lease binding、snapshot/cursor frame或error precedence改变都需 contract review。

## 6. 行为与边界

| Behavior | 本任务必须证明 | 不得声称 |
|---|---|---|
| `BEH-ITEM-02-003` isolation/stability | owner Map第一层隔离；raw fixed order；immutable old window；constant digest；cursor binding/single-use/expiry/restart | domain query、cross-process cursor signer |
| `BEH-ITEM-02-005` idempotency | all retained keys lookup；same replay original receipt；A-B-A；changed fingerprint conflict；no silent eviction | external effect exactly-once |
| `BEH-ITEM-02-006` crash/recovery | JS transition完整 old/new；lost receipt以same key replay；corrupt record+ledger fail closed | fsync/process crash/SQLite atomicity |
| `BEH-ITEM-02-008` concurrency | one FIFO/CAS linearization；same revision only one winner；continuation only one consumer | two-process transaction proof |
| `BEH-ITEM-02-014` AppData boundary | opaque typed bytes mechanism only | product collection/entity/batch owner |

### 6.1 Fixture Contract

`packages/sdk/test/fixtures/item-02/atomic-cas-v1.json` 是 checked-in project-owned synthetic fixture，不含敏感数据。顶层 own keys exact：

```text
schemaVersion, fixtureId, cursorEpoch, owners, codec, commitOracles,
snapshotOracle, schedule, negativeCases
```

- `schemaVersion=1`；`fixtureId="FX-ITEM-02-003"`。
- `cursorEpoch` exact 为第 4.8 节 literal。
- `owners` exact `{ownerA,ownerB}`：
  - ownerA=`{"appId":"test.prologue","ownerSubjectId":"owner-a"}`；
  - ownerB=`{"appId":"test.prologue","ownerSubjectId":"owner-b"}`。
- `codec` exact `{codecId:"test.record",codecVersion:1}`。测试 codec的 live value exact `{label:string,rank:integer}`；encode固定 key顺序 UTF-8 `{"label":<JSON string>,"rank":<integer>}`，decode closed-validate同形。
- `commitOracles` 按 `caseId` code-unit严格升序；row exact `{caseId,kind,id,expectedRevision,value,valueBytesBase64,valueDigest,leaseKey,leaseFence,preimage,inputFingerprint}`。null字段显式为 null；bigint用 canonical decimal string；至少包含第 4.4 节 create/update/delete三行。
- `snapshotOracle` exact `{queryFingerprint,rows,preimage,snapshotDigest,firstCursorPreimage,firstCursor}`，值与第 4.8 节完全一致。
- `schedule` 按 `stepId` code-unit升序；每 row exact `{stepId,operation,owner,commandRef,expected}`。`operation` 是 closed `fingerprint|commit|get|list|mutate-source|consume-cursor`；input由明确 commandRef引用，不接受 JSON path/eval/generic patch。
- `negativeCases` 按 `caseId` code-unit升序；row exact `{caseId,mutation,expectedCode}`。`mutation` 是测试内 closed discriminated union，禁止 arbitrary path/eval。
- fixture expected digest必须是 literal + Node oracle，不能在测试启动时用 candidate填入或改写 fixture。

## 7. 验收

### 7.1 唯一允许修改

- `packages/sdk/src/storage/atomic-store.ts`
- `packages/sdk/test/fixtures/item-02/atomic-cas-v1.json`
- `packages/sdk/test/item-02/atomic-store.contract.test.ts`

不得修改或新增其他文件。尤其禁止修改 `host/contract.ts`、`host/errors.ts`、`kernel/identity.ts`、`kernel/sha256.ts`、Journal/Lease、package entrypoint、package.json、lockfile、其他 test/docs、Rust/Tauri或其他 Item。若 `WO-ITEM-02-002-A` 尚未验收或accepted signatures漂移，本 WO保持 execution blocked，执行者零产品写入。

### 7.2 Focused 验收案例

`atomic-store.contract.test.ts` 必须为每项提供独立 assertion；不能只断言 no throw，也不能用 candidate helper生成 expected：

| Case | Trigger | Exact expected |
|---|---|---|
| `CASE-01` | fixture create + get | owner/value/commit digest exact Node oracle；ref revision1；copied/deep-frozen envelope/value；codec deterministic roundtrip |
| `CASE-02` | update → delete → get → recreate | revisions 2/3/null/4；delete receipt `valueDigest=null`；tombstone隐藏；recreate不reset |
| `CASE-03` | 同一 logical record使用两个新 idempotency key、同 expected revision并发 commit | exact一success、一 `REVISION_CONFLICT` + numeric currentRevision；record/ledger只含winner |
| `CASE-04` | same key/same fingerprint replay；A成功、B成功、再 replay A | A每次 byte-equivalent original receipt；B current record不变；record revision、mutation sequence与fence调用数不增；codec仍可为重算fingerprint同步运行 |
| `CASE-05` | same idempotency key + correctly recomputed changed command；或 changed value伪装旧 fingerprint | 前者 `IDEMPOTENCY_CONFLICT`；后者优先 `RUNTIME_OPTIONS_INVALID`；均零 state mutation |
| `CASE-06` | caller在调用后 mutate source value/codec object；mutate returned decoded value/ref/page | stored bytes/digest和future get/list不变；unsupported graph/accessor不执行且safe deny |
| `CASE-07` | ownerB访问 ownerA相同 kind/id/idempotency key/cursor | get absent；独立revision/ledger；foreign cursor=`CURSOR_INVALID`且A token仍可用 |
| `CASE-08` | new fenced commit缺validator、old fence、current fence；已成功 fenced command在fence过期后 replay | 前三项按error/one success且validator在publish前exact一次；已存 replay不再调用 fence并返回原 receipt |
| `CASE-09` | 401 rows乱序插入；first limit 137，continuation改 200 | 全链只按 id code-unit/revision numeric；page 137/200/64；snapshot digest constant；last raw tuple继续 |
| `CASE-10` | page1后对 before/at/after tuple执行create/update/delete | old chain成员/bytes/ref/revision/digest不变；fresh list看到new state；无live row注入旧window |
| `CASE-11` | same cursor顺序/并发重用、tamper、changed owner/kind/query/codec、65 successful list reservations后使用、different epoch restart | exact首次合法consume成功；其余 `CURSOR_INVALID`；changed limit合法；无fallback；wrong binding不烧合法token |
| `CASE-12` | upper layer在test中丢弃一整 raw page items后原样传 nextCursor | AtomicStore仍只返回一 raw page并从最后raw tuple继续；不overscan/cache/second cursor；只有nextCursor absent结束 |
| `CASE-13` | codec encode throw/nondeterministic/non-Uint8Array/oversize/bad roundtrip；read codec decode/re-encode坏 | write=`RUNTIME_OPTIONS_INVALID`且零queue mutation；read=`STORAGE_CORRUPT`且无partial envelope/page |
| `CASE-14` | missing/extra/symbol/inherited/accessor/class/Proxy、invalid owner/kind/id/revision/digest/lease pair/limit/cursor | exact precedence与policy；getter不执行；无 raw cause/input；state/callback count不变 |
| `CASE-15` | record/ledger/window fixed capacity边界 | existing replay/update仍按规则；new row/key/window=`STORAGE_UNAVAILABLE`；无silent eviction、partial snapshot或key reuse |
| `CASE-16` | delete receipt被丢弃后，先做其他 mutation，再以原 key replay | exact original tombstone receipt与revision返回；get仍null；不需要解析safeRef或猜 current revision |
| `CASE-17` | static source/export scan | 无Date/timer/random/locale/node crypto/WebCrypto、无SHA/error/type复制、无SQL/path/domain decode/query、无debug/reset/public cursor/frame export；diff仅三文件 |

真实 corrupt private bytes、record+ledger half commit、Rust restart或multi-process不能用 debug hook伪造。本测试只可通过 adversarial codec和 observable Port schedule验证 safe classification；真实 transaction corruption由后续 Rust tests关闭。

### 7.3 Definition of Done

- [ ] `WO-ITEM-02-002-A` 已验收且accepted source exact匹配第 0/2.1/4.1 节；维护者已把本WO execution改为`ready`。
- [ ] exact four-symbol internal source API、three-file allowlist、single FIFO与 private state schema实现，无第二 owner/export/dependency。
- [ ] canonical value/commit/snapshot/cursor preimage逐 byte通过 fixture literal + independent Node SHA oracle。
- [ ] create/update/delete/recreate、structured conflict revision、full retained A-B-A replay、capacity no-eviction与 optional lease binding全部通过。
- [ ] fixed raw window、constant digest、last-raw-tuple position、limit change、single-use/binding/expiry/restart与 sparse upper-layer behavior全部通过。
- [ ] input/output copy/freeze、codec negative、owner isolation、error precedence/redaction、counter/capacity fail-closed全部通过。
- [ ] focused Vitest、strict TypeScript与 scoped diff check均 exit 0；不生成 artifact/evidence/manifest目录，不扩大到真实 Host durability claim。

### 7.4 必跑命令

Focused Vitest：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/atomic-store.contract.test.ts"]
timeout: 120s
expected exit: 0
```

本 Action strict TypeScript（仓库当前没有 `packages/sdk/tsconfig.json`，不得引用不存在的 project file）：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/storage/atomic-store.ts","packages/sdk/test/item-02/atomic-store.contract.test.ts"]
timeout: 120s
expected exit: 0
```

Scoped diff whitespace check：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["git","diff","--check","--","packages/sdk/src/storage/atomic-store.ts","packages/sdk/test/fixtures/item-02/atomic-cas-v1.json","packages/sdk/test/item-02/atomic-store.contract.test.ts"]
timeout: 30s
expected exit: 0
```

全 ITEM aggregate `VAL-ITEM-02-001` 只在相邻 WO均已存在后由维护者运行，不是本 Action focused test的替代品。

## 8. 失败与恢复

- 页首 execution不是`ready`：零产品写入，只报告未完成的`WO-ITEM-02-002-A`或accepted source drift。
- accepted source symbol/type/error context与第 2.1/4.1 节不一致：停止并报告 `contract_review_required`；不得在三文件内复制替代 type/error/SHA。
- codec/validation在入队前失败：record、ledger、window、cursor、sequence、fence callback全部不变。
- new commit在 FIFO publish前失败：record+ledger都不改变；不得写半 receipt或“待修复”row。
- JS call result不确定：只以 full idempotency row + exact record revision/valueDigest分类；same key replay原 receipt。两者不一致=`STORAGE_CORRUPT`，不自动改 key/expectedRevision。
- continuation decode失败：old token已在 reserve点消费，window关闭，返回 `STORAGE_CORRUPT`；不得恢复到live query或重签同位置token。
- capacity、counter exhaustion、corruption不evict、wrap、clamp、repair或后台retry；按 stable error交还上层。
- partial code/test可留 working tree供review，但不得把 WO标 done或声称 Tauri/SQLite/process能力已经完成。
- 发现需要新的 public field、error code、cursor owner、codec值域、storage method或第四个文件：停止，先修订 Contract/WO；执行者不能扩 allowlist。

## 9. 开工顺序

1. 维护者先验收`WO-ITEM-02-002-A`并把本WO execution从`blocked`改为`ready`；执行者不得自行翻状态。
2. 执行者核对第 2.1 节 accepted exports和第 4.1 节 exact source API。
3. 先实现 closed readers、CanonicalStoreData clone/freeze、codec prepare及三类 canonical digest。
4. 实现 private record/full idempotency ledger与 single FIFO commit/get；先通过 CASE-01～08、13～16。
5. 实现 two-phase list reservation、immutable window、cursor frame/expiry/cleanup；通过 CASE-09～12。
6. 写入 literal fixture和独立 Node oracle test，完成 static scan与 capacity boundaries。
7. 运行第 7.4 节全部命令，确认实际 diff只有三条 allowlist path。
8. 交付只报告改动文件、命令结果和未解决 Contract 冲突；不生成额外目录、结果清单或模型/Runtime绑定说明。
