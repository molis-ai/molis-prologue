# WO-ITEM-02-013 Owner-bound resource-reference transaction

> 本文件是 ACT-ITEM-02-013 的唯一开工入口。实现者只读本页、ITEM-02 Contract 增补与第 3.1 节 listed source。不扩 `AtomicStorePort.commit`，不发明第二 AtomicStore，不实现 004-B / 008 / 011 产品文件。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-013` / `CTR-ITEM-02-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 关闭 `BLOCK-04-004-B-01` 与 `BLOCK-04-008-19` 的 Host primitive；不关 `BLOCK-04-008-05/06/17`（content destroy） |
| 已完成前置 | `WO-ITEM-02-003` / `008` / `008-C` / `009` `done/accepted`；`WO-ITEM-04-007-B` `done/accepted`（`e91d855`）提供 guard 字段形状 |
| 直接后继 | `WO-ITEM-04-004-B` 可改 `ready`；`WO-ITEM-04-008` 仍 blocked on 05/06/17/02 |
| 迁移分类 | `借鉴` 008-C `BEGIN IMMEDIATE` + reserved-kind；`全新实现` typed resource-reference txn。vendor copy=`0` |

**最终验收：`ACCEPT`。** JS 11-row fixture + 2/2；Rust integration 5/5；failpoint 1/1。一次 `BEGIN IMMEDIATE`；generic Atomic 拒 reserved kind；CAS 失败 Memory 回滚 uses=0。

## 1. 功能与目标

给 ITEM-04 一条 **opaque、owner-bound、单连接事务**：

1. **fence**：重读 published-head → 比对照 caller 的 007-B bindings/batch → 打开 per-ref in-use → CAS `operation` Atomic row。
2. **close**：同一 Attempt 下全部 `open` uses 改为 `closed`，可选再 CAS `operation`。
3. **purge-prepare**：inspect open uses；若 `in-use` 则 `RESOURCE_IN_USE` 且零 mutation；否则关闭 new-reference gate（refgate=`closed`）。
4. **inspect**：按 resource exact ref 返回 `"none" | "in-use"`，无 count / consumer / digest。

用户结果：004-B 不必再顺序 `getPublished` + `Atomic.commit`；008 不必两个 Atomic commit 假装 reference-close。purge 与 fence 在同一 SQLite 锁上只有一个 winner。

### 1.1 非目标

- 不扩 `AtomicStorePort`，不加 `commitMany`。
- 不实现 chunk/密文/Keychain destroy（仍 008-05/06/17）。
- 不改 004-B / 007 / 008 产品 allowlist，不关 `BLOCK-03-009-04`。
- 不加 `PrologueHost` field；不激活 package / API Report。
- Memory 不声称 crash / 跨进程 durability。Tauri command/ACL 不在本切片（后继 additive topology）。
- 不写 ResultResource 正文；published-head 只存 metadata 目录。

## 2. 必要背景与系统边界

accepted `AtomicStorePort.commit` 一次一个 logical record。008-C 已证明：跨 row 一致性必须走 **typed** crate-private `BEGIN IMMEDIATE`，并把专用 kind 从 generic `atomic_commit_v1` / `atomic_list_v1` 保留出去。本页同一模式。

`operation` **不** reserved：无 `resourceUse` 的 004 继续 `AtomicStore.commit`。有 use 的 fence 用 crate-private `upsert_record_in_transaction` 写同一 `atomic_records` 行，与 JS Atomic 共享一把 SQLite 锁。

007 的 Memory publish 仍不写 Host。本页提供 `putPublishedHead` 供测试种植、供后继 007/011 在 publish 时写入。head 缺席 = 对 fence 同形 `RESOURCE_NOT_FOUND`。

## 3. 架构位置与调用链

```text
future 004-B markDispatched(resourceUse)
→ ResourceReferenceTxnPort.commitDispatchedWithUse   # 本 WO
   └ one BEGIN IMMEDIATE
      re-read result-resource-head
      compare caller bindings/batch
      open result-resource-use + index
      CAS atomic_records(kind=operation)
→ 004-B 只在 applied 后 external dispatch

future 008 preparePublishedPurge
→ ResourceReferenceTxnPort.preparePublishedPurge
   └ same lock: inspectOpen → close refgate | RESOURCE_IN_USE
```

### 3.1 只读 accepted source

| Owner | 只消费 |
|---|---|
| kernel identity | `ExactRef` / `OwnerScope` / `deriveOwnerNamespaceDigest` |
| `crates/prologue-storage` atomic/sqlite | `BEGIN IMMEDIATE`、`upsert_record_in_transaction`、`get_record_in_transaction`、`RESERVED_SNAPSHOT_KIND` 模式 |
| 007-B | binding 八字段与 purpose 闭集；本页不重算 §5.2 hex，只 byte-equal 比较 caller 字面 |

禁止 import ITEM-04 Domain/Application、ITEM-03、`node:fs`、第二 SQLite。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/storage/resource-reference-txn.ts
packages/sdk/test/fixtures/item-02/resource-reference-txn-v1.json
packages/sdk/test/item-02/resource-reference-txn.contract.test.ts
crates/prologue-storage/src/resource_reference.rs
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/atomic.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/tests/resource_reference.rs
crates/prologue-host-tauri/src/lib.rs
```

`lib.rs` 只为新 `StorageError` 三码补 exhaustive map，不加 command/ACL/`PrologueHost` field。

`lib.rs` 只 `mod` + `pub use` 本模块需要的符号。`atomic.rs` 只把三个 reserved kind 加入 generic commit/list 拒绝。`sqlite.rs` 只加 `resource_use_index` 表（见 4.2）。

### 4.0 唯一 TypeScript surface

```ts
type ResourceUsePurposeV1 =
  | "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";

type ResourceHeadRetentionV1 =
  | Readonly<{ kind: "session" }>
  | Readonly<{ kind: "pinned" }>
  | Readonly<{ kind: "until"; expiresAtMs: number }>;

interface ResourceUseBindingV1 {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: string;          // closed-read only; not interpreted
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
}

interface OpaqueAtomicPutV1 {
  readonly id: string;            // safe identifier 1..256
  readonly expectedRevision: number; // 0 = create
  readonly codecId: string;       // atomic kind grammar
  readonly codecVersion: 1;
  readonly value: Uint8Array;     // 1..1048576
}

function createResourceReferenceTxn(input: Readonly<{
  owner: OwnerScope;
}>): ResourceReferenceTxnPort;

interface ResourceReferenceTxnPort {
  putPublishedHead(input: unknown): Promise<
    | { status: "ok"; revision: number }
    | { status: "error"; error: ResourceReferenceTxnError }
  >;
  commitDispatchedWithUse(input: unknown): Promise<
    | { status: "ok"; opened: number; aggregateRevision: number }
    | { status: "error"; error: ResourceReferenceTxnError }
  >;
  closeAttemptUses(input: unknown): Promise<
    | { status: "ok"; closed: number; aggregateRevision?: number }
    | { status: "error"; error: ResourceReferenceTxnError }
  >;
  preparePublishedPurge(input: unknown): Promise<
    | { status: "ok"; gate: "closed" }
    | { status: "error"; error: ResourceReferenceTxnError }
  >;
  inspectOpen(input: unknown): Promise<
    | { status: "ok"; state: "none" | "in-use" }
    | { status: "error"; error: ResourceReferenceTxnError }
  >;
}
```

factory 只收 `{owner}`。Memory：`createResourceReferenceMemoryTxn({owner})` 同 Port，进程内 mutex，`securityEvidence="none"`。Rust：`SqliteStore` 上的同名函数。owner 只来自 factory，命令不得再传 owner。

`putPublishedHead` own keys 恰好：`ref, sessionRef, retention, manifestDigest, expectedRevision, idempotencyKey, inputFingerprint, acceptedClock`。`visibility` **不是**独立字段；head 存在且 refgate 非 closed = published。

`commitDispatchedWithUse` own keys 恰好：`aggregate`（`OpaqueAtomicPutV1` 且语义 kind 恒 `operation.aggregate`）、`attemptRef`、`sessionRef`、`purpose`、`bindings`、`batchGuardDigest`、`idempotencyKey`、`inputFingerprint`、`acceptedClock`。

`closeAttemptUses` own keys 恰好：`attemptRef, idempotencyKey, inputFingerprint, acceptedClock` 与 optional `aggregate`（出现则 CAS）。

`preparePublishedPurge` own keys 恰好：`ref, idempotencyKey, inputFingerprint, acceptedClock` 与 optional `retentionControl` / `commandFact`（均为 `OpaqueAtomicPutV1`）。二者在 **同一** txn 里于 refgate close 之后 CAS，从而关闭 `BLOCK-04-008-19`（reference-close + control + command fact）。不 destroy 正文。

`inspectOpen` own keys 恰好：`ref`。

### 4.1 reserved kinds 与物理身份

| kind | Atomic `id` | codecId | value |
|---|---|---|---|
| `result-resource-head` | `ref.id`（resource id） | `prologue.result-resource-head.v1` | canonical JSON `{sessionRef,manifestDigest,retention,revision:ref.revision}` |
| `result-resource-use` | `${attemptRef.id}\\0${ref.id}\\0${ref.revision}` | `prologue.result-resource-use.v1` | `{ref,sessionRef,attemptRef,purpose,useGuardDigest,batchGuardDigest,state}` |
| `result-resource-refgate` | `ref.id` | `prologue.result-resource-refgate.v1` | `{state:"open"|"closed"}` |

`operation.aggregate` **不** reserved。fence/close 的 `aggregate.id` 必须是 operation id；crate-private upsert 写 `kind="operation.aggregate"`。

generic Atomic commit/list 对三个 `result-resource-*` kind 在 SQL 前 `RUNTIME_OPTIONS_INVALID`。

`resource_use_index` exact DDL（`sqlite.rs` open-time `CREATE TABLE IF NOT EXISTS`）：

```sql
CREATE TABLE IF NOT EXISTS resource_use_index (
  owner_digest TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  resource_rev INTEGER NOT NULL,
  attempt_id TEXT NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY (owner_digest, resource_id, resource_rev, attempt_id)
);
```

open：插/更新 `state='open'` 并 upsert use row。close：同 PK `state='closed'` 并更新 use row。inspect：存在任一行 `state='open'` → `in-use`。

idempotency：`atomic_idempotency.operation` 分别为
`resource-reference-head-put-v1` / `resource-reference-fence-v1` / `resource-reference-close-v1` / `resource-reference-purge-prepare-v1`。
scope=`(owner_digest, operation, idempotencyKey)`。fingerprint = caller `inputFingerprint`（必须 `sha256:` + 64 hex）。same key same fingerprint replay；same key different fingerprint → `IDEMPOTENCY_CONFLICT`。

### 4.2 控制顺序与 first-error

全程 getter=0。一个方法 ≤ 一次 `BEGIN IMMEDIATE`。acceptedClock：`wallTimeMs`/`monotonicMs` 为有限整数 `>=0` 且非 `-0`，`clockFingerprint` 非空 safe identifier；否则 **在开事务前** `CLOCK_UNSAFE`。

**公共 first-error（各方法适用的子集）：**

| # | 条件 | code |
|---:|---|---|
| 1 | extra/missing/shape/bindings 空或 >32 / duplicate ref | `RUNTIME_OPTIONS_INVALID` |
| 2 | clock 非法 | `CLOCK_UNSAFE` |
| 3 | same-key 不同 fingerprint | `IDEMPOTENCY_CONFLICT` |
| 4 | same-key 同 fingerprint | replay 原 ok receipt，写=0 |
| 5 | head 缺席 / session 不符 / ref.revision 不符 / refgate=`closed` | `RESOURCE_NOT_FOUND` |
| 6 | `retention.kind==="until"` 且 `expiresAtMs <= wallTimeMs` | `RESOURCE_EXPIRED` |
| 7 | binding.`sessionRef`/`manifestDigest`/`ref` 与 head 不等 | `RECONCILIATION_REQUIRED` |
| 8 | 该 `(attempt,ref)` 已 `open`（fence）或 purge 见任一 `open` | fence=`REVISION_CONFLICT`；purge=`RESOURCE_IN_USE` |
| 9 | aggregate/control/fact CAS revision 不符 | `REVISION_CONFLICT` |
| 10 | 保留行 bytes 无法按上表 decode | `RECONCILIATION_REQUIRED` |

**putPublishedHead**：1–4 → CAS head（`expectedRevision`）。

**commitDispatchedWithUse**：1–4 → 对 bindings 声明序做 5–8 → 写 use+index → 9 CAS `operation.aggregate`。Host **不**重跑 007-B encoder；`useGuardDigest`/`batchGuardDigest` 原样写入 use row。与 durable head 比的是 `ref`/`sessionRef`/`manifestDigest`。

**closeAttemptUses**：1–4 → 将该 `attemptRef` 全部 `open` 标 `closed`（0 条也 ok）→ 若有 `aggregate` 则 9。

**preparePublishedPurge**：1–4 → 8 若 in-use 则零写 → 否则 upsert refgate=`closed` → optional 9 两次（先 `retentionControl` 再 `commandFact`）。这是 008-19 的单 owner txn。

**inspectOpen**：1 → 读 index。

Rust test-only failpoint `after_open_before_cas`：步 8 之后、步 9 之前返回 `STORAGE_UNAVAILABLE` 并 rollback。

### 4.3 明确拒绝

- 两个 Atomic commit / 补偿 delete。
- JS `Map`/boolean in-use。
- 把 use 写入 published-head 或 007 manifest。
- Memory 成功当 crash 证据。
- 在本切片加 Tauri command/ACL 或 `PrologueHost` field。

## 5. Contract

### CTR-ITEM-02-013

**Surface：** source-internal `createResourceReferenceTxn` / `ResourceReferenceTxnPort`。不进入 `@prologue/sdk`、`PrologueHost`、testing package。

**输入 / 输出：** factory `{owner}`。`putPublishedHead` / `commitDispatchedWithUse`（`operation.aggregate` opaque CAS）/ `closeAttemptUses` / `preparePublishedPurge`（refgate + optional retention/command-fact CAS）/ `inspectOpen`。成功 `{status:"ok",...}`；失败 `{status:"error",error}`。无 SQL、path、body、key。

**稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RESOURCE_NOT_FOUND`、`RESOURCE_EXPIRED`、`RESOURCE_IN_USE`、`REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`CLOCK_UNSAFE`、`STORAGE_UNAVAILABLE`、`RECONCILIATION_REQUIRED`（head/use bytes 畸形）。`message===code`。safe context 最多 `resourceRef`；无 digest/owner/path。

**Mock / 消费方：** JS Memory 串行实现只证明 Port 形状与 first-error；Rust `SqliteStore` 是 one-winner / rollback 证据。004-B / 008 只消费 Port。Memory `securityEvidence="none"`。

**版本：** kinds / index schema / purpose 闭集 `1`。把 Atomic 改成 multi-record、把 in-use 嵌进 operation Domain、或把 SQL 暴露给 JS 均须 security review。

## 6. 行为与边界

- 同连接上 fence 与 purge-prepare 互斥：先提交的 winner；后到者见 in-use 或 refgate closed。
- failpoint（Rust test-only）：open uses 之后、CAS 之前 abort → reopen 后 uses=0 且 operation revision 旧。
- close 失败不得留下 terminal Attempt + 仍 open；unknown → `STORAGE_UNAVAILABLE`，不补偿 delete。
- 并发：Mutex + `BEGIN IMMEDIATE`；无 last-writer-wins。
- 无 `Date.now` / `Math.random`。Clock 只接受调用方 `acceptedClock`。

## 7. 验收

`FX-ITEM-02-014` path：`packages/sdk/test/fixtures/item-02/resource-reference-txn-v1.json`。root `{schemaVersion:1,fixtureId:"FX-ITEM-02-014",contractVersion:1,cases}`。每行 `{id,operation,input,expected}`。

| id | 区分 | expected |
|---|---|---|
| `head-put-ok` | 合法 head | upsert revision 1 |
| `fence-one-ref` | 已 put head + 一 binding | `opened=1`；inspect=`in-use` |
| `fence-missing-head` | 无 head | `RESOURCE_NOT_FOUND`；operation 未变 |
| `fence-expired` | until `expiresAtMs < clock` | `RESOURCE_EXPIRED` |
| `fence-gate-closed` | 先 purge-prepare | `RESOURCE_NOT_FOUND` |
| `purge-while-open` | fence 后再 purge | `RESOURCE_IN_USE`；refgate 仍 open |
| `purge-when-none` | 无 open | refgate closed |
| `close-then-purge` | fence → close → purge | inspect=`none`；purge ok |
| `idempotent-replay` | 同 key 再 fence | 原 receipt；opened 不双计 |
| `aggregate-cas-conflict` | expectedRevision 错 | `REVISION_CONFLICT`；uses=0 |
| `invalid-extra-key` | extra | `RUNTIME_OPTIONS_INVALID`；I/O 语义写=0 |

Rust 另加 test-only failpoint：`after_open_before_cas` abort → 恢复后 uses=0（**one-winner 证据，JS Memory 不算**）。

cwd 仓库根，`CI=1`，`NO_COLOR=1`，exit 0：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/resource-reference-txn.contract.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/storage/resource-reference-txn.ts","packages/sdk/test/item-02/resource-reference-txn.contract.test.ts"]
```

```json
["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-storage","--test","resource_reference","--","--test-threads=1"]
```

```json
["git","diff","--check","--","packages/sdk/src/storage/resource-reference-txn.ts","packages/sdk/test/fixtures/item-02/resource-reference-txn-v1.json","packages/sdk/test/item-02/resource-reference-txn.contract.test.ts","crates/prologue-storage/src/resource_reference.rs","crates/prologue-storage/src/lib.rs","crates/prologue-storage/src/atomic.rs","crates/prologue-storage/src/sqlite.rs","crates/prologue-storage/tests/resource_reference.rs"]
```

### 7.1 Definition of Done

- [ ] 仅八文件；无 Tauri/ACL/`PrologueHost`/004-B/008 产品写入。
- [ ] JS fixture 11 行全部驱动 production Memory Port；expected 手写。
- [ ] Rust failpoint 证明 rollback；fence vs purge 单 winner。
- [ ] generic Atomic 对三 reserved kind fail closed。
- [ ] review Blocker/P1=0。不关闭 `BLOCK-03-009-04`（仍等 004-B accepted）。

## 8. 失败与恢复

验证失败只修 allowlist。必须改 Atomic 多记录 API、公开 SQL、或把 in-use 放进 ITEM-04 Domain 时停止并 `contract_review_required`。提交前失败 = 旧 head/use/operation。response loss = same-key replay。

## 9. 开工顺序

1. 先 `resource-reference-txn.ts` Port + Memory 串行实现 + fixture。
2. reserved kinds + `resource_use_index` + Rust txn。
3. failpoint 与 purge/fence 对打。
4. 跑第 7 节四条命令。不改 004-B / 03-009 页首（主 Session 在本页 accepted 后改 004-B）。
