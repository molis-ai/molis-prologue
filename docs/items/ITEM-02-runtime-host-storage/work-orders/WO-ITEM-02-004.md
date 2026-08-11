# WO-ITEM-02-004 Physical Journal 与 Lease fencing kernel

> 本文件是该任务的完整技术需求书。执行者只需读取本文件和“前置产物”列出的已验收源码；不得从聊天记录、相邻 Item 或未来 Host 实现补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-A` |
| 解锁条件 | 已满足：`WO-ITEM-02-003` 已验收完成 |

## 1. 功能与目标

为 Prologue 提供两个只负责底层一致性的 primitive：

1. `JournalStore` 按 owner 隔离地追加和读取 opaque bytes，物理 offset 连续、digest 可复验，并在并发 append 时只允许一个相同 offset 的写入者成功；
2. `LeaseStore` 用唯一 `ClockPort` 维护一个 current holder、永不回退的 fence 和双时钟 expiry，使 takeover 后的旧 holder 无法继续写入。

本任务交付一个 deterministic TypeScript semantic kernel 和一套冻结 fixture/test。它让 MemoryHost 和后续 Rust/Tauri Host 有同一份可观察语义，但不把内存 kernel 声称为数据库、fsync、进程崩溃或跨进程锁证据。

用户结果是：上层即使遇到并发写、receipt 丢失、进程迟到、时钟回退或 owner/key 重名，也只能看到完整 old/new journal fact 或明确的 stable error，不会静默覆盖较新的工作。

## 2. 必要背景与系统边界

### 2.1 前置产物与唯一 owner

执行前必须确认下列 Work Order 均已验收：

- `WO-ITEM-02-001`：
  - `packages/sdk/src/kernel/identity.ts` 唯一拥有 `deriveOwnerNamespaceDigest`；
  - `packages/sdk/src/kernel/sha256.ts` 唯一拥有同步 browser-safe `sha256Digest`。
- `WO-ITEM-02-002`：
  - `OwnerScope` 的唯一 declaration在 `WO-ITEM-02-002-D` accepted后归 `packages/sdk/src/kernel/identity.ts`，`host/contract.ts`仅兼容 type re-export；`ClockPort`、`ClockReading`、`JournalStorePort`、`LeaseStorePort`、`LeaseSnapshot`仍由 `host/contract.ts` 唯一拥有；
  - `packages/sdk/src/host/errors.ts` 唯一拥有 `RuntimeHostError` policy 与 `createRuntimeHostError`。
- `WO-ITEM-02-002-A`：已在同一 `host/contract.ts` / `host/errors.ts` owner 中验收 paired Atomic `leaseKey/leaseFence` 与 `REVISION_CONFLICT.currentRevision` only/required 规则；本任务只读这些已接受 source，不修改或复制它们。
- `WO-ITEM-02-003`：必须先验收以维持 Item 的实现顺序；本任务不导入、复制或扩展 `AtomicStore` 的 record、CAS、cursor、idempotency ledger，也不要求 `atomic-store.ts` 导出任何新 seam。`WO-ITEM-02-003` 已接受的 inline `assertCurrentFence({owner,key,fence})` structural callback 只是下游 consumer；本任务在 `lease-store.ts` 中成为 `LeaseFenceValidator` / `LeaseStoreKernel` 的唯一 named source owner。

本 WO 按已接受的 `ITEM-02 contract 1.0.0-rc.16`、`behavior 1.0.0-rc.11` 实现 `CTR-ITEM-02-004`、`BEH-ITEM-02-006/009/013`。如果上述 source symbol、类型 shape 或版本不同，保持零产品写入并报告 `contract_review_required`。

唯一状态 owner 固定如下：

| 状态 | 唯一 owner | 其他模块可以做什么 |
|---|---|---|
| owner namespace digest | `kernel/identity.ts` | Journal/Lease 只调用，不复制算法 |
| SHA-256 | `kernel/sha256.ts` | Journal 只调用，不复制 constants/loop |
| public Port/type | `host/contract.ts` | 两个 kernel 只 `import type` |
| stable Host error | `host/errors.ts` | 两个 kernel 只调用 factory，不建第二 policy |
| physical journal entries/next offset | `storage/journal-store.ts` | ITEM-04 赋予 bytes 事件含义，但不重写物理状态 |
| current lease/historical max fence/last accepted clock | `storage/lease-store.ts` | Journal 只同步询问 current fence，不持有 lease 副本 |
| named lease assertion type/kernel | `storage/lease-store.ts` | `LeaseFenceValidator` / `LeaseStoreKernel` 只在此声明；Atomic 前置的 inline structural callback 不是第二 named owner |

### 2.2 Atomic 边界、lease key 与 error context 不变量

- `AtomicStore.commit` 仍由已验收的 paired `leaseKey + leaseFence` input 选择授权 key；本任务不从 Atomic record `kind/id` 推导它，不修改 `AtomicStoreKernelOptions`，也不回写 `atomic-store.ts`。
- public `JournalStorePort.append` 只有 optional `leaseFence`，没有 `leaseKey`；因此 Journal 的唯一映射 exact 为 `{owner, key: streamKey, fence: leaseFence}`。不得新增 hidden/public lease key，不得从 bytes、offset 或 domain event 推导另一 key。
- 本任务永不产生 `REVISION_CONFLICT`，也永不向 error factory 传 `currentRevision`。`currentRevision` 仅属于 Atomic CAS；Journal current offset 只用 `SEQUENCE_CONFLICT` 的 bounded `journal-next:*` safe ref，Lease current fence 只用 `LEASE_HELD/LEASE_LOST` 的 bounded `lease-fence:*` safe ref。
- MemoryHost 后续只需把同一 `LeaseStoreKernel.assertCurrentFence` closure method 传给 Journal 与 Atomic 的已接受 option；该 method 不依赖 dynamic `this`，不需要 adapter、cast、第二 validator 或 Atomic 反向依赖。

### 2.3 下游消费者

- `WO-ITEM-02-006` 使用 lease fence 保护 schema migration；migration 状态仍归其自身。
- `WO-ITEM-02-008` 在 Rust/SQLite transaction 中实现相同 Port，负责真实 durability、crash old/new 与 Tauri security。
- `WO-ITEM-02-009` 直接组合本任务的 kernels 形成 MemoryHost，不得扩大安全能力声明。
- `WO-ITEM-02-010` 在 typed call boundary 注入 receipt-loss fault，不向 production kernel 加测试分支。
- `WO-ITEM-02-011` 用两个 OS process 验证 shared SQLite contention；本任务只证明单进程 deterministic semantics。
- ITEM-04 可把 canonical event bytes 写入 Journal，但 event ID、event sequence、cursor、subscription、retention、backpressure 与 emitter 全部归 ITEM-04。

### 2.4 明确非目标

- 不实现或导出 canonical Event、domain sequence、event cursor、subscription、retention、backpressure、scheduler、heartbeat、Pending、Session、Artifact 或产品 repository。
- 不实现 SQLite、文件、fsync、Rust transaction、Tauri IPC、ACL、authentication、多窗口/多进程锁。
- 不读取 `Date.now()`、`new Date()`、timer、`performance`、process/environment/path/random；所有 lease time 只来自注入的同步 `ClockPort.now()`。
- 不增加 Journal idempotency key、receipt ledger 或自动 retry。CTR-ITEM-02-004 没有这类字段；安全恢复依赖 exact physical offset 与 bytes digest。
- 不增加 package export、subpath、dependency、lockfile、shared utility、debug state 或 test-only production hook。
- 不把新建 JS kernel 解释为重启后恢复；它是新的空内存 Host state。fixture 中的 restart 只用同一 kernel 上的 `clockFingerprint` 漂移验证旧授权 fail closed，真实 fence/journal 跨进程重启持久性只由 `WO-ITEM-02-008` 证明。

## 3. 架构位置与调用链

### 3.1 Journal 正常链路

```text
ITEM-04 / migration / effect owner
→ JournalStorePort.append({owner, streamKey, expectedPhysicalOffset, bytes, leaseFence?})
→ closed input validation + immediate bytes copy
→ deriveOwnerNamespaceDigest(owner)                         # WO-001 unique owner
→ optional LeaseStoreKernel.assertCurrentFence(...)         # synchronous; no await window
→ compare expectedPhysicalOffset with private next-offset model
→ sha256Digest(copiedBytes)                                  # WO-001 unique SHA
→ atomically publish complete entry + advance next offset
→ copied/frozen receipt
```

### 3.2 Lease 正常链路

```text
Runtime / migration / background coordinator
→ LeaseStorePort.acquire | renew | release
→ closed command copy
→ deriveOwnerNamespaceDigest(owner)
→ exactly one injected ClockPort.now()
→ closed reading + same-fingerprint + non-regression + checked arithmetic
→ serialized current-holder/historical-fence transition
→ copied/frozen LeaseSnapshot or stable RuntimeHostError
```

### 3.3 Receipt 丢失恢复链路

```text
append call loses receipt
→ do not replay append
→ JournalStorePort.read exact expected offset
   ├─ entry absent and stream has not advanced through it → old / not applied
   ├─ same offset + exact bytes digest                    → applied; reconstruct same receipt
   ├─ same offset + another complete entry               → SEQUENCE_CONFLICT; use current state
   └─ gap / half entry / digest mismatch                  → STORAGE_CORRUPT; manual repair
```

异常类型本身不是 commit verdict。JS kernel 只证明其内存状态每次 transition 是完整 old/new；真实 Host 内部 crash window 由 `WO-ITEM-02-008` 验收。

### 3.4 组件与副作用边界

| # | 组件 | 输入 → 输出 | 线性化 / 副作用边界 |
|---:|---|---|---|
| 1 | owner validator | exact `OwnerScope` → namespace digest | pure；invalid owner 不创建 map row |
| 2 | `createLeaseStoreKernel` | injected `ClockPort` → `LeaseStoreKernel` | private lease state；每个 public mutation 在一个 FIFO critical section 内完成 |
| 3 | `assertCurrentFence` | owner/key/fence → `void` 或 stable error | 同步完成 clock check + current fence verdict；不返回 boolean，不复制 lease state |
| 4 | `createJournalStoreKernel` | optional accepted fence validator → `JournalStorePort` | private journal state；append/read 在一个 FIFO critical section 内线性化 |
| 5 | journal append | copied bytes + expected offset → receipt/error | fence assertion到entry publish之间不得 `await`、callback 或 yield |
| 6 | fixture/test | frozen oracle/schedule + candidate modules → assertions | synthetic public data only；不证明真实 Host durability |

## 4. 技术逻辑

### 4.1 Exact source exports 与依赖

`packages/sdk/src/storage/lease-store.ts` 只能 source-export 下列四个 symbol；它们不进入 package root/API Report：

```ts
import type {
  ClockPort,
  LeaseSnapshot,
  LeaseStorePort,
  OwnerScope,
} from "../host/contract.js";

export interface LeaseFenceAssertion {
  readonly owner: OwnerScope;
  readonly key: string;
  readonly fence: bigint;
}

export type LeaseFenceValidator = (input: LeaseFenceAssertion) => void;

export interface LeaseStoreKernel extends LeaseStorePort {
  assertCurrentFence(input: LeaseFenceAssertion): void;
}

export function createLeaseStoreKernel(input: Readonly<{
  clock: ClockPort;
}>): LeaseStoreKernel;
```

`packages/sdk/src/storage/journal-store.ts` 只能 source-export 下列两个 symbol；它们不进入 package root/API Report：

```ts
import type { JournalStorePort } from "../host/contract.js";
import type { LeaseFenceValidator } from "./lease-store.js";

export interface JournalStoreKernelOptions {
  readonly assertCurrentFence?: LeaseFenceValidator;
}

export function createJournalStoreKernel(
  input: Readonly<JournalStoreKernelOptions>,
): JournalStorePort;
```

约束：

- 两个 factory input 都是 plain、closed、exact object；缺少必填、extra/symbol/inherited/accessor key 或不可调用 seam 为 `RUNTIME_OPTIONS_INVALID`。`clock` 值必须是 non-null object，其 `now` 必须是 own enumerable data property 且 value 为 function；`createLeaseStoreKernel` 只以 descriptor 捕获该 callable一次，factory 阶段不调用它。之后每次 sample 以原 clock object 为 receiver 调用已捕获 callable，caller 后续替换 `now` property不改变 kernel。`ClockPort` object 可包含 `VirtualClock` 的额外 testing-control own methods，kernel 不读它们、不将它们视为 clock truth。
- `createJournalStoreKernel({})` 合法；只有 append 携带 `leaseFence` 时才要求 validator。显式 `{assertCurrentFence: undefined}` 非法。
- 返回 Port object 与其 method properties 冻结；所有 state、queue 和 map 都留在 closure 内，无 snapshot/debug/reset/import 方法。
- `LeaseStoreKernel.assertCurrentFence` 是 closure-bound own method，不读 dynamic `this`；直接作为 `LeaseFenceValidator` 传递仍访问同一 Lease state owner。
- 除上述 source exports 外不得新增 validator、backend、transaction、clock、digest、event 或 idempotency export。
- 两个文件必须分别 type-import `host/contract.ts`，并调用既有 `deriveOwnerNamespaceDigest`、`sha256Digest`、`createRuntimeHostError`；不得复制其类型、算法或 policy。

### 4.2 Shared closed validation

每个 public method 在进入 FIFO critical section前同步读取 exact own data descriptors并复制输入；异步排队期间 caller mutation不能改变 command。method 返回 rejected/fulfilled `Promise`；不得把 raw `TypeError` 暴露给 caller。

| 值 | Exact 规则 |
|---|---|
| command / nested owner | `Object.prototype` plain object；own enumerable data keys exact；拒绝 array/class/`null`/symbol/inherited/accessor/Proxy trap/coercion |
| owner | exact `{appId,ownerSubjectId}`；调用 `deriveOwnerNamespaceDigest` 验证并得到 key；任何失败归一 `RUNTIME_OPTIONS_INVALID`，不回显输入 |
| stream / lease key、holder | UTF-8 1..256 bytes；ASCII regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；不 trim、不作为 path/SQL identifier |
| offset / fence | primitive `bigint`，范围 `0n..18446744073709551615n`；不接受 number/string/coercion |
| ttl | integer `1000..300000` ms |
| limit | integer `1..200` |
| bytes | exact `Uint8Array`，长度 `1..1048576`；进入 queue 前 `new Uint8Array(input)` 独立复制；Buffer/其他 TypedArray 不作为等价输入 |
| clock times | integer `0..Number.MAX_SAFE_INTEGER` |
| clock fingerprint | UTF-8 1..256 bytes，safe ASCII regex `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$` |

optional key 若缺省可以不出现；若 own key 存在，则其 value 必须合法，显式 `undefined` 不是缺省。所有拒绝发生在 journal/lease state、historical fence、last clock checkpoint 与 injected validator 调用之前。

物理 owner key 不是字符串拼接：两个 kernel 都使用嵌套结构 `Map<namespaceDigest, Map<streamOrLeaseKey, State>>`。相同业务 key 在不同 owner namespace 中完全独立；Owner B 的 read 返回空 stream，lease 操作按 Owner B 自己的 absent state处理，不泄露 Owner A 是否存在。

### 4.2.1 唯一 FIFO 与可同步 fence 线性化

两个 kernel 各自只有一个 private synchronous serialized gate，不使用会把 state transition 推迟到未来 microtask 的 Promise-tail 作为唯一 owner。exact 规则是：

1. public async method 先在当前 call stack closed-validate/copy input，再按 method invocation sequence 进入 gate；transition 在 method 返回 Promise 前完整执行，最后用 fulfilled/rejected Promise 交付 copied result/stable error。因此 `Promise.all([op1(),op2()])` 的相对线性化顺序 exact 等于两次 method invocation 顺序。
2. gate callback 不 `await`、不排新 microtask、不做 I/O。Lease gate 的唯一 injected callback 是 exact-once `clock.now()`；Journal append gate 的唯一 injected callback 是 optional `assertCurrentFence`，且它同步完成。
3. `assertCurrentFence` 进入与 acquire/renew/release 同一 Lease gate，所以它一定观察到所有先于它调用的 lease transition；Journal 从 assertion 成功返回到 entry publish 间无 yield/callback，构成单 JS process 的连续线性化区间。
4. injected clock/validator 若尝试同步 re-enter 当前 busy kernel，reentrant call 在零 clock/state mutation 下得到 `STORAGE_UNAVAILABLE`（public method 为 rejected Promise，synchronous assertion 为 throw）；不得绕过 gate、递归改 state 或死锁。
5. transition success/error 后 gate 必须在 `finally` 释放；一个 rejected operation 不得阻塞后续 invocation。

### 4.2.2 Fixed deterministic kernel capacity

这些是 JS semantic kernel 的 private resource limits，不 export、不接受 caller override，也不约束未来 SQLite Host 的物理容量：

| 资源 | exact 上限 | 满载行为 |
|---|---:|---|
| journal stream rows | `4096` / kernel | 新 stream 的 append 零 mutation `STORAGE_UNAVAILABLE`；existing stream read 仍可用 |
| journal entry rows | `8192` / kernel | 任何新 entry 零 entry/next mutation `STORAGE_UNAVAILABLE`；read 仍可用 |
| journal private copied bytes | `67_108_864` / kernel | 超出总 bytes budget 的 append 零 mutation `STORAGE_UNAVAILABLE`；不删除旧 entry |
| lease record rows（含 released/expired historical fence row） | `4096` / kernel | existing key 的 acquire/renew/release/assert 仍按 state machine；新 key 首次有效 acquire 零 mutation `STORAGE_UNAVAILABLE` |

capacity lookup 发生在 input/clock/fence/private invariant 验证之后、首次 publish 之前。已存在 stream/key 不因其他 owner/key 满载被 eviction；无 TTL/GC/LRU/reset/import，也不通过删除 released/expired lease row 复用 historical fence。计数、总 bytes 或 owner/key 不进入 public error context。

### 4.3 Journal canonical state 与算法

每个 `(namespaceDigest, streamKey)` 的 private state exact 为：

```ts
type JournalEntryState = {
  readonly physicalOffset: bigint;
  readonly bytes: Uint8Array;             // private copy, never returned directly
  readonly digest: `sha256:${string}`;
};

type JournalStreamState = {
  nextPhysicalOffset: bigint;             // 0..2^64; 2^64 is private exhausted sentinel
  readonly entries: Map<bigint, JournalEntryState>;
};
```

#### append 控制顺序

1. closed-validate command并复制 owner/stream/bytes/offset/fence；计算 namespace digest。
2. 进入 Journal FIFO critical section。
3. 若提供 `leaseFence`：
   - validator 缺失 → `LEASE_LOST`；
   - 同步调用 `assertCurrentFence({owner: copiedOwner,key: streamKey,fence})`；
   - caught value 只有在 descriptor-safe 读取后是 `LEASE_LOST` / `CLOCK_UNSAFE` / `STORAGE_CORRUPT` / `STORAGE_UNAVAILABLE` 之一时才按其 code 与合法 bounded `safeRef/causeRef` 重新调用唯一 `createRuntimeHostError`；不直接 throw caught object，不读 raw `message/stack/cause`，不允许 `currentRevision`。malformed、Proxy/accessor、其他 code 或任何其他 throw 统一为无 context `STORAGE_UNAVAILABLE`；
   - assertion返回到append publish之间不得 `await`、排新 microtask 或调用外部代码。
4. absent stream 的 next 是 `0n`。`expectedPhysicalOffset !== next` → `SEQUENCE_CONFLICT`，无 entry/offset mutation，`safeRef="journal-next:<decimal>"`；若 next 是 exhausted sentinel，使用 `safeRef="journal-exhausted"`。该 error 不得携带 `currentRevision`。
5. 验证 existing stream invariant、checked entry/byte counters与第4.2.2节容量。新 stream/entry/budget 不足时在零 stream/entry/next/counter mutation下 `STORAGE_UNAVAILABLE`；不先建空 stream row。
6. 对已复制 bytes 调用唯一 `sha256Digest`；digest 是 lowercase `sha256:<64 hex>`。不得 JSON/base64/string decode、generic serialize或读取 bytes 的 domain 含义。
7. 构造 complete entry、checked next/counters/byte total，在 callback 末尾一次 publish。offset=`u64::MAX` 的最后一条 entry 可以成功；随后 next 变为 private `2^64` exhausted sentinel，后续 append 一律 `SEQUENCE_CONFLICT/journal-exhausted`，不得 wrap 为 `0n`。由于 fresh JS kernel 会先命中 private entry/byte capacity，`u64::MAX` transition 是必须保留的 Contract guard，不得伪造 production import/debug hook 来动态制造该 state。
8. 返回全新 frozen `{streamKey,physicalOffset,digest}`。receipt 不含 owner、bytes、event identity 或 next offset。

并发相同 expected offset 按进入 FIFO 顺序线性化：一个成功，其他均看到已推进的 next 并得到 `SEQUENCE_CONFLICT`。不得 read-then-later-write、last-writer-wins 或覆盖已存在 entry。

#### read 控制顺序

1. closed-validate并复制 owner/stream/optional exclusive offset/limit，进入与 append 相同的 Journal FIFO。
2. 缺 `afterPhysicalOffset` 从 `0n` 开始；存在时从 `afterPhysicalOffset + 1n` 开始。`afterPhysicalOffset=u64::MAX` 直接返回空页、`end=true`。
3. 按 numeric offset 严格升序读取，最多 `limit` 条且 decoded bytes 合计最多 `8388608` bytes。单 entry 最大 1 MiB，因此只要有剩余 entry，页至少可返回一条。
4. 对每条 private bytes 重算 SHA-256；offset gap/duplicate、private length非法或 digest mismatch → `STORAGE_CORRUPT`，不返回 partial page。
5. 每条返回新的 `Uint8Array`；entry object、entries array、outer page冻结。TypedArray copy 可被 caller 修改，但不能 alias private bytes或改变 future read。
6. `end=true` 仅表示本次线性化点已读到该 stream 的 current next/exhausted tail；因为 Journal 没有 snapshot cursor，之后的新 append 可以出现在下一次 read。read 永不创建 stream row，也不改变容量计数。

#### Journal 的幂等与 receipt-loss 规则

Journal **没有** idempotency key、fingerprint record或“same call返回旧 receipt”语义。它与 AtomicStore 的 idempotency ledger是不同 owner，禁止复制。

一条 append 的恢复 identity 仅是 `(namespaceDigest,streamKey,expectedPhysicalOffset,sha256(copiedBytes))`：

- 成功后原样重放 append 必须得到 `SEQUENCE_CONFLICT`，不能静默当作成功；
- receipt 丢失后，caller 先用 read 定位 exact expected offset：offset=`0n` 时省略 `afterPhysicalOffset`，offset>`0n` 时传 `afterPhysicalOffset=expectedPhysicalOffset-1n`，两者都传 `limit=1`；相同 offset+digest+bytes 才可重建 `{streamKey,physicalOffset,digest}`；
- exact offset不存在且 contiguous tail尚未越过它，表示未提交；caller若要重试必须显式发起新的 attempt；
- exact offset被其他完整 bytes占用，进入 current-state conflict；
- tail已越过但 entry缺失、gap、半值或 digest不符为 `STORAGE_CORRUPT`；
- kernel不自动 read、append、retry，也不保存第二份 recovery ledger。

### 4.4 Lease canonical state 与算法

每个 `(namespaceDigest,key)` 的 private state exact 为：

```ts
type LeaseRecordState = {
  historicalMaxFence: bigint;             // starts at 0n; never decreases/resets
  current: LeaseSnapshot | null;           // private frozen snapshot
  lastAcceptedClock: ClockReading | null;  // private frozen copy, per owner+key
};
```

row 只能由首次成功 acquire 发布。release 只清空 `current`，expired current 也不会被后台删除；两者都保留 historical fence、last accepted clock 与 capacity row。新建 kernel 是新的空内存 Host，不是对原 kernel 的 restart/reopen；同一 kernel 观察到新 clock fingerprint 时必须保持原 lease state并 `CLOCK_UNSAFE`，不得因“重启”自动清状态、归零 fence 或接管。

#### Clock 读取与 checkpoint

每次 `acquire`、`renew`、`release`、`assertCurrentFence`：

1. 在该操作的 critical section 内调用注入的 `clock.now()` **exactly once**；不读取其他 clock。
2. 复制并验证 closed exact `{wallTimeMs,monotonicMs,clockFingerprint}`。clock throw、shape/value非法、相对该 key `lastAcceptedClock` 的 wall rollback、monotonic regression或fingerprint不同，均为 `CLOCK_UNSAFE`。
3. 需要计算 expiry 时，用同一 reading 做 checked addition：`expiresAtMs=wallTimeMs+ttlMs`、`expiresAtMonotonicMs=monotonicMs+ttlMs`；任一超过 `Number.MAX_SAFE_INTEGER` 为 `CLOCK_UNSAFE`。
4. 任一 `CLOCK_UNSAFE` 不修改 current、historical fence或last clock。
5. reading、所需 arithmetic和内部 fence/state invariant均安全后，才把它保存为新的 `lastAcceptedClock`。合法但无权的 `LEASE_HELD/LEASE_LOST` 可以推进 clock checkpoint，但不能改变 holder/deadline/fence；这防止后续接受早于已观察时间的 reading。`CLOCK_UNSAFE`、`STORAGE_CORRUPT` 和 fence exhaustion不得推进 checkpoint。
6. 对尚无 `LeaseRecordState` 的无效 `renew/release/assert` 不创建 row；返回 `LEASE_LOST`。第一次有效 `acquire` 才建立 row并保存 reading。

active verdict必须同时满足：

```text
reading.wallTimeMs < current.expiresAtMs
AND
reading.monotonicMs < current.expiresAtMonotonicMs
AND
reading.clockFingerprint == current.clockFingerprint
```

任一时间达到或超过 deadline 即 expired；不得 grace、clamp、timer retry或只看单一 clock。

#### acquire

- no current或expired：分配 `historicalMaxFence+1n`。first fence=`1n`；若 historical max 已是 `u64::MAX`，返回 `STORAGE_CORRUPT`且不修改 state，绝不 wrap/reuse。
- absent key 在验证 reading/deadline/fence arithmetic 后、publish 前检查 lease row capacity；满载时 `STORAGE_UNAVAILABLE`，不创建 row、不保存 clock checkpoint。existing released/expired key 不重新消耗 row capacity。
- active且同 holder：即使新 `ttlMs` 不同，也返回原 frozen snapshot的全新等价 copy；不延长 deadline、不增 fence。
- active且其他 holder：`LEASE_HELD`，holder/deadline/fence不变；可带 `safeRef="lease-fence:<currentFence>"`，不得回显 current holder。
- expired takeover 可以由同 holder或其他 holder发起；都必须得到严格更大的新 fence和基于本次唯一 reading的新 deadlines。

#### renew

- 只接受 active current holder + exact current fence。
- 使用本次唯一 safe reading和 ttl 重算两个 deadline；holder/fence不变。
- absent、expired、holder/fence不匹配或 takeover 后旧调用 → `LEASE_LOST`；可安全携带 current fence，不回显 holder。

#### release

- 只接受 active current holder + exact current fence。
- success 原子把 `current=null`，保留 historical max与last clock，返回 frozen `{key,holder,fence,released:true}`。
- absent、expired、holder/fence不匹配 → `LEASE_LOST`；release 不分配 fence、不删除历史 max。

#### assertCurrentFence

- 它是 synchronous internal authorization check，不是 public Port method，不返回 lease、holder或 boolean。
- exact input + 一次 safe clock reading + active current + exact fence时返回 `void`。
- absent/expired/stale/unknown fence → `LEASE_LOST`；clock不可信 → `CLOCK_UNSAFE`。
- Journal 以 `streamKey` 作为 `key` 调用它。若领域要用不同 lease key，必须在调用 Journal 前由领域 owner完成映射；不得扩展 public append shape。
- 在单线程 JS kernel 中，assert 与 Journal publish之间无 await，所以可作为一个线性化区间。真实 Host 必须在一个 Rust/SQLite transaction 内重新验证，不能把 JS precheck当 durable authority。

### 4.5 Stable error mapping

所有错误必须由已验收 `createRuntimeHostError` 创建。Journal 捕获 injected `assertCurrentFence` error 时按第4.3节只重建 accepted code/bounded context，绝不把 caught object 原样 throw 给 caller。`message===code`，无 enumerable raw cause/input/path/bytes/holder；本任务的所有 error 都必须满足 `"currentRevision" in error === false`。

| Trigger | code | retry / recovery | safe context |
|---|---|---|---|
| factory/command/owner/key/holder/ttl/offset/fence/bytes/limit非法 | `RUNTIME_OPTIONS_INVALID` | `never / fix_input` | none |
| expected offset不等于next或stream exhausted | `SEQUENCE_CONFLICT` | `never / retry_with_current_state` | `journal-next:<decimal>` 或 `journal-exhausted` |
| active lease由其他holder acquire | `LEASE_HELD` | `same_input / retry_with_current_state` | optional `lease-fence:<decimal>`；无holder |
| absent/expired/stale holder或fence、append缺validator | `LEASE_LOST` | `never / retry_with_current_state` | optional current `lease-fence:<decimal>` |
| clock throw/invalid/rollback/regression/fingerprint drift/arithmetic overflow | `CLOCK_UNSAFE` | `after_restart / reopen_runtime` | none |
| gap/half entry/digest mismatch、fence exhaustion或不可能内部state | `STORAGE_CORRUPT` | `never / manual_storage_repair` | fixed safe ref only；无bytes/path |
| injected validator或内部依赖发生未知失败、reentrant gate、private capacity不足 | `STORAGE_UNAVAILABLE` | `after_restart / reopen_runtime` | none |

`safeRef` 是当前 call 的安全提示，不是第二 receipt 或 authority。caller仍须读 durable current fact后才能创建新 command；Port不自动重放。

### 4.6 Concurrency 与状态转换

两个 kernel 各有一个 private FIFO critical-section owner。input在入队前复制；每个 queued transition内部不得 await。失败也必须释放 queue，不能让后续操作永久挂起。

| From | 事件 | To | 不变量 |
|---|---|---|---|
| absent journal, next `0` | append expected `0` | entry `0`, next `1` | one complete bytes copy + digest |
| journal next `N` | 两个 append expected `N` | 一个 entry `N`; loser conflict | no overwrite; next exact `N+1` |
| any journal | read | same journal | numeric order; copied bytes; bounded page |
| no lease, historical `0` | acquire A | A/fence `1` active | one reading; dual deadline |
| A/F active | acquire A | same A/F snapshot | no deadline/fence change |
| A/F active | acquire B | same A/F + `LEASE_HELD` | no authority change |
| A/F active | renew A/F | A/F with new deadlines | one reading; same fence |
| A/F active | release A/F | no current, historical F | F retained forever |
| A/F expired | acquire B | B/F+1 active | A/F permanently stale |
| B/F+1 active | old A/F append/renew/release | unchanged + `LEASE_LOST` | no journal/lease mutation |
| any lease | unsafe clock | exact prior state + `CLOCK_UNSAFE` | no clock checkpoint or authority verdict |

禁止：unguarded `Map.set`、last-writer-wins、fence reset/reuse、same-holder TTL extension、后台 retry、sleep-based race test、exception-as-commit-verdict，以及用两个 object 声称 multi-process proof。

### 4.7 `FX-ITEM-02-007` fixture 定义

`packages/sdk/test/fixtures/item-02/lease-race-v1.json` 必须手写，顶层 own keys exact：

```text
schemaVersion, fixtureId, owners, journalOracles, leaseSchedule, negativeCases
```

- `schemaVersion=1`；`fixtureId="FX-ITEM-02-007"`。
- `owners` exact 为：
  - `ownerA={"appId":"test.prologue","ownerSubjectId":"owner-a"}`；
  - `ownerB={"appId":"test.prologue","ownerSubjectId":"owner-b"}`。
- `journalOracles` 按 `caseId` code-unit升序；每 row exact `{caseId,streamKey,physicalOffset,bytesBase64,digest}`。固定三条 oracle：
  - `J01 / physical-events / "0" / YWxwaGE= / sha256:8ed3f6ad685b959ead7022518e1af76cd816f8e8ec7ccdda1ed4018e8f2223f8`；
  - `J02 / physical-events / "1" / AAEC/w== / sha256:3d1f57c984978ef98a18378c8166c1cb8ede02c03eeb6aee7e2f121dfeee3e56`；
  - `J03 / physical-events / "2" / ZmVuY2VkLWVudHJ5 / sha256:444819d0d193d3c5f2910f6e0970b8f9732adf3e7ef8b9125141fa796e4cd3fb`。
- JSON 中的 bigint 全部用 canonical unsigned decimal string；测试显式解析，不接受前导零、sign、number或coercion。
- `leaseSchedule` 每 row exact `{stepId,key,operation,holder,fence,ttlMs,reading,expected}`，不适用字段用 `null`，不得 missing/extra。`reading` exact 三字段；`expected` 是 closed discriminated union：
  - success snapshot：`{kind:"snapshot",holder,fence,expiresAtMs,expiresAtMonotonicMs,clockFingerprint}`；
  - release：`{kind:"released",holder,fence}`；
  - assertion：`{kind:"asserted"}`；
  - error：`{kind:"error",code}`。

主 lease key=`physical-events`、holder A=`runtime-a`、holder B=`runtime-b`、fingerprint=`clock-fixture-01`，固定 schedule：

| step | operation / input | reading wall / mono | expected |
|---|---|---:|---|
| `L01` | acquire A ttl 1000 | `10000 / 5000` | A fence 1, expiry `11000 / 6000` |
| `L02` | acquire A ttl 2000 | `10010 / 5010` | original L01 snapshot, no extension |
| `L03` | acquire B ttl 1000 | `10020 / 5020` | `LEASE_HELD` |
| `L04` | renew A fence 1 ttl 1000 | `10030 / 5030` | A fence 1, expiry `11030 / 6030` |
| `L05` | assert fence 1 | `11029 / 6029` | asserted |
| `L06` | acquire B ttl 1000 | `11029 / 6030` | exact monotonic expiry, B fence 2, expiry `12029 / 7030` |
| `L07` | renew A fence 1 ttl 1000 | `11030 / 6031` | `LEASE_LOST` |
| `L08` | assert fence 1 | `11031 / 6032` | `LEASE_LOST` |
| `L09` | assert fence 2 | `11032 / 6033` | asserted |
| `L10` | release B fence 2 | `11033 / 6034` | released B/2 |
| `L11` | acquire A ttl 1000 | `11034 / 6035` | A fence 3, expiry `12034 / 7035` |
| `L12` | assert fence 3 | `11033 / 6036` | wall rollback → `CLOCK_UNSAFE` |
| `L13` | assert fence 3, fingerprint `clock-fixture-02` | `11035 / 6037` | epoch drift → `CLOCK_UNSAFE` |
| `L14` | assert fence 3 | `11035 / 6034` | monotonic regression → `CLOCK_UNSAFE` |
| `L15` | acquire A on key `lease-overflow`, ttl 1000 | `9007199254740492 / 9007199254740492` | checked deadline overflow → `CLOCK_UNSAFE`, no row |
| `L16` | release A fence 3 | `11036 / 6037` | released A/3；prior unsafe rows did not mutate main key |

`negativeCases` 按 `caseId` code-unit升序，每 row exact `{caseId,mutation,expectedCode}`；`mutation` 必须是测试内 closed union，不得 JSON path/eval/generic patch。至少覆盖：extra/accessor/symbol command、invalid owner/key/holder、empty/oversize/wrong typed bytes、negative/number/u64-overflow offset或fence、ttl 999/300001、limit 0/201、invalid clock shape、missing fence validator、owner-crossing read/assert。

测试中的 SHA oracle必须用 fixture literal并以 test-only `node:crypto` 交叉验证；不得调用 candidate 的 `sha256Digest` 来证明 candidate 自己正确。base64只存在于 fixture/test transport；production Journal保存并digest原始 bytes。

## 5. Contract

### CTR-ITEM-02-004

- **Surface：** 既有 public `JournalStorePort` / `LeaseStorePort`；本任务只 source-export internal `createJournalStoreKernel`、`createLeaseStoreKernel` 与窄 `LeaseFenceValidator`，不新增 package export。
- **输入 / 输出：** owner-bound opaque bytes、expected physical offset、exclusive read position/limit、optional current lease fence，以及 owner/key/holder/ttl/fence；返回 copied physical entry page、append receipt、lease snapshot或release receipt。Journal bytes逐 byte canonical，offset从`0n`连续递增；Journal没有idempotency key/ledger，receipt-loss只用exact offset+digest检查。Lease用一次ClockPort reading、双deadline、per-key historical max fence和同步current-fence assertion。
- **稳定错误：** validation=`RUNTIME_OPTIONS_INVALID`；mechanism=`SEQUENCE_CONFLICT`、`LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`；全部复用既有 exact retry/recovery policy并只含bounded safe ref。
- **Mock / 消费方：** deterministic MemoryHost kernels；ITEM-04 event owner、ITEM-06 migration/admin storage、ITEM-10/23 background/effect consumers；真实 Tauri/SQLite/multi-process证据分别由后续 Host/Process任务提供。
- **版本：** capabilities `storage.journal@1`、`storage.lease@1`；Port method/field、offset/fence范围、digest bytes、expiry/fingerprint、error、owner mapping或internal seam变化必须 contract review。

## 6. 行为与边界

| Behavior | 本任务必须证明 | 本任务不能声称 |
|---|---|---|
| `BEH-ITEM-02-006` Crash / recovery | append transition只产生完整old/new；receipt-loss不能自动重放；exact offset+bytes digest可区分applied/conflict/corrupt | JS Map test不证明fsync、process crash或SQLite transaction |
| `BEH-ITEM-02-009` Lease fencing | exact-expiry takeover递增fence；old fence的assert/renew/release/journal append在mutation前失败 | 单进程kernel不证明两个OS process互斥；不关闭R-09 |
| `BEH-ITEM-02-013` Event ownership | Journal只存opaque bytes、physical offset和digest | 不生成event ID/sequence/cursor/subscription/backpressure/emitter |

补充边界：

- caller修改append源bytes、read返回bytes、receipt或snapshot，不能改变private state或future result。
- owner isolation在map第一层完成；相同stream/lease key不能跨owner读、续租、释放或assert。
- same-holder reacquire是查询式幂等，但不更新deadline；Journal append不是幂等command。
- clock anomaly、fence exhaustion、corruption均fail closed；不修复、clamp、wrap、重置epoch/fence或后台retry。
- Mock与真实Host共享Contract/fixture，但Mock不得广告真实durability、authentication、sandbox或multi-process保证。

## 7. 验收

### 7.1 唯一允许修改

- `packages/sdk/src/storage/journal-store.ts`
- `packages/sdk/src/storage/lease-store.ts`
- `packages/sdk/test/fixtures/item-02/lease-race-v1.json`
- `packages/sdk/test/item-02/journal-lease.contract.test.ts`

不得修改或新增其他文件。尤其禁止修改 `host/contract.ts`、`host/errors.ts`、`kernel/identity.ts`、`kernel/sha256.ts`、`atomic-store.ts`、package entrypoint、package.json、lockfile、其他测试、任何 docs、Rust/Tauri或其他 Item。不得新增第五个文件。

### 7.2 Focused 验收案例

`journal-lease.contract.test.ts` 必须逐项给出独立 assertion；不得只检查“没有 throw”或调用 candidate 自己的 helper生成 expected。

| Case | Trigger | Exact expected result |
|---|---|---|
| `CASE-01` | valid fixture journal bytes按0/1 append | exact Node-oracle digest、offset 0/1、copied source；read numeric order、fresh bytes、frozen wrappers |
| `CASE-02` | 两个 append并发使用同owner/stream/current expected offset | exact一个success；另一个`SEQUENCE_CONFLICT/never/retry_with_current_state`；无overwrite/gap |
| `CASE-03` | mutate append source、first read bytes、entry array/receipt | future read与digest不变；private bytes无alias |
| `CASE-04` | owner B读取owner A同名stream并独立append | B先看到empty/end；B offset从0开始；A内容/next不变 |
| `CASE-05` | read缺省/exclusive position、limit 1/200、9个1MiB entries | exclusive numeric order；单页不超过8MiB；有剩余时`end=false`；invalid limit零状态变化 |
| `CASE-06` | 成功append的receipt被测试丢弃后原样重放，再read exact offset | replay=`SEQUENCE_CONFLICT`；exact entry可重建receipt；无second entry/ledger/auto-retry |
| `CASE-07` | first acquire A；same holder以不同ttl reacquire | fence1与双deadline exact；reacquire返回原等价snapshot且clock调用一次、不延长 |
| `CASE-08` | active A期间B acquire；两个holder同时acquire fresh key | B=`LEASE_HELD`且无holder leak；race exact一winner/一held，只有一个current fence |
| `CASE-09` | A exact renew后release，再acquire | renew保留fence并重算deadline；release保留historical max；下一次fence严格增加 |
| `CASE-10` | 任一clock达到deadline后B takeover | expired verdict成立；B fence2；A旧renew/release/assert均`LEASE_LOST`且B不变 |
| `CASE-11` | Journal用old/current fence append | old fence在offset/bytes publish前`LEASE_LOST`；current fence成功；validator exact一次且使用owner+streamKey |
| `CASE-12` | wall rollback、monotonic regression、fingerprint drift（模拟clock restart）、clock throw/invalid、deadline overflow | 每项`CLOCK_UNSAFE/after_restart/reopen_runtime`；current/historical/last-good与journal均不变；每operation只sample一次；同一kernel不把fingerprint漂移当takeover，也不把新kernel当durable restart proof |
| `CASE-13` | owner B用owner A的fence/key assert或journal append | `LEASE_LOST`，不泄露A holder/fence，A state/journal不变 |
| `CASE-14` | malformed closed objects、wrong bounds/types、missing validator；validator抛spoofed/raw/accessor/Proxy/`REVISION_CONFLICT(currentRevision)`；clock/validator尝试re-enter busy kernel | exact safe error；accessor/raw context不透出；所有WO-004 error无currentRevision；reentrant call=`STORAGE_UNAVAILABLE`且无递归state mutation/deadlock；preflight失败的state/clock/validator计数为0 |
| `CASE-15` | 填满journal stream/entry/private-byte与lease-row exact capacity；在existing key/stream上read上继续操作；同key多次release/reacquire；u64越界input与exhaustion guard静态分支 | 新journal row/entry/budget=`STORAGE_UNAVAILABLE`且journal计数/next不变；新lease row满载时current/historical/last clock不变；existing read与state-machine operation仍按Contract；无eviction/fence reset；越界input=`RUNTIME_OPTIONS_INVALID`；source guard使用u64 max/private exhausted sentinel且无wrap/import/debug hook，不声称fresh kernel能从0动态走到u64 max |
| `CASE-16` | static source/export/diff check | 无Date/timer/random/locale/node crypto、无SHA/error/type复制、无AtomicStore import/modify、无event/domain/public/debug/restart/import export；LeaseFenceValidator只在lease-store声明；两factory各一serialized gate；只四文件改动 |

### 7.3 Definition of Done

- [ ] exact internal API与四文件allowlist实现；无第五个文件、package export或前置 owner修改。
- [ ] Journal closed validation、owner隔离、copied canonical bytes、SHA oracle、contiguous offset、exclusive bounded read、one-winner concurrency与receipt-loss规则全部通过。
- [ ] Lease one-reading clock检查、same-holder reacquire、renew/release、exact-expiry takeover、historical fence、owner isolation与同步assert全部通过。
- [ ] old fence不能修改Journal；clock anomaly与u64 exhaustion guard不改变authority/state；容量满载无eviction/partial publish；所有错误来自唯一safe factory且无`currentRevision`。
- [ ] 两个 kernel 各自的 single synchronous serialized gate、invocation-order FIFO、reentrancy deny与failure release全部通过；Journal fence assertion到publish无yield。
- [ ] fixture exact schema、3个 Node SHA literal oracle、16个focused cases、ES2024 strict TypeScript与scoped diff check全部通过；测试结论只是single-process memory semantics，不扩大到真实Host/restart/multi-process durability。

### 7.4 必跑命令

`VAL-ITEM-02-012`：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/journal-lease.contract.test.ts"]
timeout: 120s
expected exit: 0
```

本 Action strict typecheck：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/storage/journal-store.ts","packages/sdk/src/storage/lease-store.ts","packages/sdk/test/item-02/journal-lease.contract.test.ts"]
timeout: 120s
expected exit: 0
```

上述命令与根 `tsconfig.base.json` 的 ES2024/NodeNext 和全部 strict safety options exact 一致，且只编译本任务两个 source与focused test；不得改回当前不存在的 `packages/sdk/tsconfig.json`，不得扩大allowlist或降低strictness。

Scoped diff whitespace check：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["git","diff","--check","--","packages/sdk/src/storage/journal-store.ts","packages/sdk/src/storage/lease-store.ts","packages/sdk/test/fixtures/item-02/lease-race-v1.json","packages/sdk/test/item-02/journal-lease.contract.test.ts"]
timeout: 30s
expected exit: 0
```

## 8. 失败与恢复

- 页首仍为 `blocked` 或 `WO-ITEM-02-003` 未验收：零产品写入，只报告 blocker。
- 任何前置 symbol/type/error policy/digest signature与第2/4节不一致：停止并报告 `contract_review_required`；不得在本任务复制替代品。
- 实现需要 public `assertCurrentFence`、Journal idempotency key、lease key字段、backend handle或第五个文件：说明现有Contract不足，停止实现；不得私自扩面。
- 实现要求 `AtomicStore` 新导出、修改 `AtomicStoreKernelOptions`、把 Journal `streamKey` 以外的值当 lease key，或为 `SEQUENCE_CONFLICT/LEASE_*` 携带 `currentRevision`：立即报告 `contract_review_required`，不用 cast/duplicate type/error 绕过。
- 测试失败：修正四个allowlist文件中的实现、fixture或test construction；不得删除case、改oracle、修改Contract或用sleep制造通过。
- append receipt未知：不自动重放；按exact offset+digest读取分类。无法证明old/new时进入上层`reconciliation_required`；kernel不伪造receipt。
- `CLOCK_UNSAFE`、`STORAGE_CORRUPT`、fence exhaustion不能回滚、clamp或自动修复；按stable recovery交还上层。
- 部分实现可留在working tree供review，但不得把WO标done或声称真实Tauri/SQLite/process能力已完成。

## 9. 开工顺序

1. 确认页首 `设计状态=ready`；只有主 Session在`WO-ITEM-02-003`验收后把执行状态改为`ready`才可写产品代码。
2. 核对第2.1节四个前置source owner和exact signatures；不一致立即停止。
3. 先实现`lease-store.ts`的closed input、single clock、state machine与同步fence assertion，并跑lease focused cases。
4. 再实现`journal-store.ts`的copy/hash/offset/read和无await fence gate，并跑journal focused cases。
5. 按第4.7节手写fixture与独立oracle test；不得从candidate运行结果回填expected。
6. 运行第7.4节三条命令，检查实际diff只有四条allowlist path。
7. 交付只报告改动文件、命令结果和未解决Contract冲突；不生成额外目录或结果清单。
