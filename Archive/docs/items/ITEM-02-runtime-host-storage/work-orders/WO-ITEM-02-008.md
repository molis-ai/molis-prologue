# WO-ITEM-02-008 — Tauri v2 macOS production Host

> 本页是 ACT-ITEM-02-008 **父页**剩余 **opaque `StorageTransactionHandle` + BEGIN IMMEDIATE / read-snapshot hooks** 的唯一开工入口。**不得**新建 `008-E`。revision 3 Tauri Host 保持 accepted。实现者只读本 leftover remaining unique、CTR-ITEM-02-022、已验收 `SqliteStore::immediate` / reserved-kind fence。不得 wrapping `immediate()` 当 rename。不得 wrapping `02-013` resource-ref txn 当 011 attach。不得 `commitMany`。不得写 ITEM-04 Session/Operation/Event 表。不得向 JS 暴露 connection/SQL/path。不得把 04-011 / 03-019 / 05-012 / 07-009 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-008` leftover `StorageTransactionHandle` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover handle：两 probe 一次提交；failpoint 全回滚；generic commit/list fail-closed；focused 1/1；conformance 10/10；ARCHITECTURE_VALID；无 `008-E`；未占用 `FX-ITEM-02-017`～`022` |
| 优先级 / Milestone | `P0` / `M2` |
| 迁移分类 | `借鉴` 008 `BEGIN IMMEDIATE` + 013 reserved-kind；`全新实现` opaque handle。vendor copy=`0` |

## leftover（008 剩余 unique：opaque StorageTransactionHandle）

**2026-08-24 leftover 核对（04-011 KEEP_BLOCKED wrapping AtomicStore 当 native Session ledger；冻 handle）：** wrapping leftover-pin `immediate()` 当 rename **过薄**。wrapping `02-013` resource-ref typed txn 当 011 attach **过薄**。generic `commitMany` **禁止**。Host-private `item04_*` 表 **禁止**。codec-only `session.rs` **微 WO**。dedicated Session/Operation 多表 ledger **不能冻**（仍缺 Host ITEM-04 command / schema）。**剩余 unique 现可独立观察：** `sqlite.rs` 只有 crate 内 `FnOnce(&Transaction)`；仓库无 `StorageTransactionHandle`；`BLOCK-04-011-07` 要 ITEM-02 接受 opaque、owner-bound、不可跨 crate 构造的 handle 及 BEGIN IMMEDIATE / read-snapshot hooks。本 leftover 领取该 handle。禁止 `008-E` / `04-011-A`。

**本轮领取：**

```text
SqliteStore → transaction::attach(ownerDigest)
→ StorageTransactionHandle（opaque；无私有构造；不 Clone；不 Serialize；Debug 无 path/SQL）
→ handle.write  = BEGIN IMMEDIATE
→ handle.read   = read-snapshot（BEGIN DEFERRED）
→ 同一 write 内两条 reserved kind `storage-txn-handle` probe 记录原子提交
→ failpoint AfterFirstUpsert → 两条都回滚
→ generic atomic::commit / list 对该 kind = RUNTIME_OPTIONS_INVALID
```

- 两条 logical record 只证明 handle 一次 commit 的 old/new；**不是** Session/Operation ledger，**不是** 013 fence。
- `write` / `read` session 对 **外 crate** 不暴露 `rusqlite::Transaction` / SQL / path。同 crate `pub(crate) transaction()` 只给后继 ITEM-04 module 消费，本 leftover 不写 item04 表。
- 既有 `SqliteStore::immediate` 保持；本 leftover 不改其签名、不把它改名当 handle。
- 禁止 JS Port / Tauri command / `PrologueHost` field / package / API Report。
- 禁止 `008-E`。不得占用 `FX-ITEM-02-017`～`022`。

**CTR-ITEM-02-022。** fixture `FX-ITEM-02-023`。不得占用 `FX-ITEM-02-017`～`022`。

允许修改：

```text
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/src/atomic.rs
crates/prologue-storage/src/transaction.rs
crates/prologue-storage/tests/storage_transaction_handle.rs
packages/sdk/test/fixtures/item-02/storage-transaction-handle-v1.json
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-008.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-011.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/product/architecture.md
```

禁止改 host-tauri、JS Port、package.json、API Report、Runtime、013 产品、`immediate` 签名。不得新建 `008-E` / `04-011-A`。数字字面不得下划线。

### leftover 验收

`storage-transaction-handle-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-02-023",contractVersion:1,cases:[...]}`。至少：

1. `commit-two-ok`：同一 write 写 `probe.a` + `probe.b`；read-snapshot 两条都在
2. `failpoint-after-first`：第一条 upsert 后 failpoint → 两条都 absent
3. `reserved-kind`：generic `atomic::commit` / `list` 对 `storage-txn-handle` = `RUNTIME_OPTIONS_INVALID`
4. `attach-invalid`：空 / 非 `sha256:` owner = `RUNTIME_OPTIONS_INVALID` 且 SQL=0
5. `reopen`：`open(path)` 后 read 仍两条
6. `cross-owner`：owner B read 看不到 owner A 的 probe
7. `js-no-handle`：JS/host 无 `StorageTransactionHandle` / `storage-txn-handle` / `attachWrite` command

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_transaction_handle -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
git diff --check -- crates/prologue-storage/src/lib.rs crates/prologue-storage/src/sqlite.rs crates/prologue-storage/src/atomic.rs crates/prologue-storage/src/transaction.rs crates/prologue-storage/tests/storage_transaction_handle.rs packages/sdk/test/fixtures/item-02/storage-transaction-handle-v1.json docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-008.md docs/items/ITEM-02-runtime-host-storage/contract.md docs/items/ITEM-02-runtime-host-storage/behavior.md docs/items/ITEM-02-runtime-host-storage/README.md docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-011.md docs/items/ITEM-04-session-operation-resource/README.md docs/product/architecture.md
```

### leftover DoD

- [x] opaque `StorageTransactionHandle`；无私有构造；不 wrapping `immediate()` / 013 / Session ledger
- [x] 两 probe 一次 commit；failpoint 全回滚；generic commit/list fail-closed
- [x] 无 JS / command / item04 表 / `commitMany` / `008-E` / `04-011-A`
- [x] `FX-ITEM-02-023` / `CTR-ITEM-02-022`；未占用 `FX-ITEM-02-017`～`022`
- [x] 008 revision 3 保持 `done`；04-011 整页仍 `incomplete / blocked`

---

> 这是本 Work Order 的 revision 3 唯一开工入口。执行者只需读取本文件及第2.2.1节列出的current accepted source；不得从聊天、旧revision、相邻Item或未来实现猜设计。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-008` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Work Order revision | `3` |
| current Item design | Plan `1.0.0-rc.21`；Contract `1.0.0-rc.23`；Behavior `1.0.0-rc.18` |
| 已完成 source 前置 | `WO-ITEM-02-002/003/004/005/005-A/006` 均 `done` |
| current blocker | 无；实现与独立交叉复审均已通过 |

**实现验收：** exact 29-file allowlist 已完成并经 Terra 自测与 Grok 独立对抗复审接受。VAL-024 5/5、Tauri adapter focused 6/6、strict TypeScript 与真实 macOS Keychain smoke 1/1 均通过；true-NUL domain separator、canonical content/wrapped-key AAD、malformed secure response terminal quarantine、Keychain attestation HMAC 与 length-framed write-idempotency HMAC 已实际覆盖。临时 generated permissions/schema 已清理，仅保留 `permissions/default.toml`。执行状态据此更新为 `done`。

## 1. 功能与目标

Desktop App 通过已发布的 `@prologue/sdk/host/tauri` 创建一个真实 macOS Host。该 Host 在完成 nonce-bound、capability-bound 握手后，提供 AtomicStore、physical Journal、Lease fencing、schema migration、SecureContent 与 Host-derived Clock；Runtime JavaScript 永远不能获得 raw command/path、Keychain key、DEK/KEK、明文读取或 generic invoke。

本 Action 的目标交付是：

- resolver-3、edition-2024、Rust 1.96 的 exact 三成员 locked workspace；
- protocol 1.0 / wire schema 1 的 closed Rust/TypeScript codec 与 exact 16-command map；
- SQLite 单 transaction owner 的 CAS、journal、lease、migration、secure ledger；
- macOS Keychain identity/wrapping authority、AES-256-GCM、Host-only Session key provisioning 与 key-first destroy；
- Tauri v2 generated ACL，只通过 `prologue-host:default` 授予 exact 16 commands；
- handshake-first、same-input replay、changed-input conflict、Host clock projection与 terminal quarantine；
- public JavaScript runtime export 恰好只有无参数 `createTauriHost(): PrologueHost`，Rust library export 恰好只有 `prologue_host_tauri::init()`。

本任务不实现 Provider、Tool、file/network/command/shell/process/sandbox、Headless Host、MemoryHost、public Clock ergonomics或多进程 P1 conformance。后两类分别归后续 `WO-ITEM-02-009/011/012`。

## 2. 必要背景与系统边界

### 2.1 Readiness fixed point

前置 source 已全部存在；Plan rc.21、Contract rc.23与Behavior rc.18共同关闭revision 2的三项owner blocker。下表是本revision的可执行裁决，不再留给implementation选择：

| revision 2 gap | current closure | execution consequence |
|---|---|---|
| closed bridge漏Session key provision | Contract rc.23把`secureProvisionKeyScope`冻结为第16个method，并定义exact input、untrusted output validation、safe receipt/error、no-timeout/explicit-replay与mock/consumer边界 | bridge/manifest/handler/permission均按16-set实现；不得删method或另造key API |
| exact 28-file scope漏public source | Plan rc.21把`packages/sdk/src/host/tauri.ts`指定为ITEM-02唯一public source并把allowlist重签为exact 29 paths；Contract固定same-identity named re-export及current package binding | implementation创建该source且不改`package.json`；public runtime export exact只有`createTauriHost` |
| `VAL-ITEM-02-024`无定义 | Plan/Contract rc.21/rc.23定义focused `plugin_contract.rs` direct Cargo gate、300s和positive/negative/recovery oracle | 必跑且不能由workspace compile、VAL-008、VAL-032或real smoke互相替代 |

`VAL-ITEM-02-032` 继续只回归accepted JS Session key-scope source；`VAL-024`只证明focused Rust plugin/ACL，`VAL-029`才证明real macOS Keychain。三者claim互斥且全部必跑。

当前无剩余Contract/file-owner/validation blocker，因此本revision可签 `ready/ready`。

### 2.2 已完成前置与 current source truth

#### 2.2.1 必须直接消费的 accepted source

实现者不得复制这些 owner 的类型、validator、digest、error policy或内存算法：

```text
packages/sdk/src/kernel/identity.ts
packages/sdk/src/kernel/clock.ts
packages/sdk/src/kernel/runtime-error.ts
packages/sdk/src/kernel/sha256.ts
packages/sdk/src/host/contract.ts
packages/sdk/src/host/errors.ts
packages/sdk/src/host/manifest.ts
packages/sdk/src/host/secure-content.ts
packages/sdk/src/storage/atomic-store.ts
packages/sdk/src/storage/journal-store.ts
packages/sdk/src/storage/lease-store.ts
packages/sdk/src/storage/schema-migration.ts
```

当前权威事实：

- `ExactRef<K>` / `OwnerScope` 只在 `kernel/identity.ts` 声明；Host仅type compatibility re-export。
- stable runtime error implementation/policy/factory只在 `kernel/runtime-error.ts`；`host/errors.ts` 仅 exact compatibility re-export。
- `manifest.ts` 的 known capability registry当前包含 16 commands，其中 `secure-content@1` 有四个 business commands。
- `SecureContentHostPort.provisionKeyScope`、`createSecureContentBoundary` 与 single accepted AAD/identifier validators 已由 `WO-ITEM-02-005-A` 完成；Rust Host只能实现它们的 backend truth，不能另写JS validator。
- Atomic、Journal、Lease、Schema current source是语义 oracle/consumer，不证明 SQLite、Keychain、Tauri ACL或crash durability。

#### 2.2.2 current package/tool boundary

- Node `24.14.0`、TypeScript `5.9.3`、Vitest `4.1.10` 来自 current root package/lock；验收只调用 checked-in `node_modules` 的 direct binary。
- JavaScript Tauri peer/runtime import版本是 current exact `@tauri-apps/api@2.11.1`；`bridge.ts` 只动态加载 `@tauri-apps/api/core` 的 `invoke`。
- Rust Tauri contract是 exact `tauri = "=2.11.5"`；不得把 JS API `2.11.1` 与 Rust Tauri `2.11.5` 合并成一个模糊的“Tauri v2”版本。
- Cargo/Rust toolchain是 `1.96.0`；所有 Rust acceptance使用 `--locked`。`crates/Cargo.lock` 是唯一 Rust dependency lock，禁止 git dependency、absolute/path escape 或 member-local workspace。
- implementation可按 Contract选择完成 backend 所必需的 registry crates/features，但必须锁入 `crates/Cargo.lock`，不允许浮动major、未使用依赖或绕过exact Tauri version；dependency choice不得改变公开/Port/wire/security Contract。

不使用普通 source SHA、全树 snapshot、zero-drift wrapper、独立结果目录、模型/Runtime绑定或额外签名链。产品语义中的 manifest/negotiated/input/value/receipt/snapshot digest 仍按各自 Contract 保留。

## 3. 架构位置与调用链

```text
App capability grants prologue-host:default
→ public createTauriHost()
→ adapter closed input + lifecycle gate
→ bridge exact method + exact command-specific envelope
→ @tauri-apps/api/core invoke(exact constant, exact payload)
→ Tauri generated ACL
→ exact Rust command decoder
→ process-owned HostState
→ prologue-storage one BEGIN IMMEDIATE transaction when mutating
→ closed success | stable typed-error envelope
→ bridge exact output validation
→ frozen PrologueHost receipt / terminal quarantine
```

| owner | 只负责 | 不得负责 |
|---|---|---|
| `prologue-host-contract` | protocol/wire DTO、closed codec、canonical u64/base64、安全error envelope、fixture parity | OS、Tauri、SQLite、Keychain |
| `prologue-storage` | SQLite schema/connection/transaction、Atomic/Journal/Lease/Schema/Secure durable rows、idempotency/fence/recovery fact | Tauri ACL、App identity、JS/public API |
| `tauri-plugin-prologue-host` | plugin state、nonce/identity proof、Host clock、Keychain/key provider、exact command handlers与safe conversion | public JS、第二份Port语义、generic handler |
| `bridge.ts` | internal exact typed transport与command-specific wire encode/decode | public export、generic dispatch、owner authorization |
| `adapter.ts` | handshake-first state、replay、Clock projection、Port composition、quarantine | raw Host state、Keychain/SQLite、system wall clock |
| public `host/tauri.ts` | ITEM-02唯一public source；只做 `export { createTauriHost } from "./tauri/adapter.js"` 并保持same function identity | transport/decoder/factory dependency injection、wrapper或第二Host composition |

## 4. 技术逻辑

### 4.1 exact command map

总数是 **16**：bootstrap 1 + business 15。manifest/capability rows和generated permission按code-unit排序；method到command必须一一固定，禁止alias、fallback、extra、duplicate或跨capability复用。

| bridge method | exact command | scope |
|---|---|---|
| `handshake` | `plugin:prologue-host|handshake_v1` | bootstrap |
| `clockSample` | `plugin:prologue-host|clock_sample_v1` | `clock.monotonic@1` |
| `atomicCommit` | `plugin:prologue-host|atomic_commit_v1` | `storage.atomic@1` |
| `atomicGet` | `plugin:prologue-host|atomic_get_v1` | `storage.atomic@1` |
| `atomicList` | `plugin:prologue-host|atomic_list_v1` | `storage.atomic@1` |
| `journalAppend` | `plugin:prologue-host|journal_append_v1` | `storage.journal@1` |
| `journalRead` | `plugin:prologue-host|journal_read_v1` | `storage.journal@1` |
| `leaseAcquire` | `plugin:prologue-host|lease_acquire_v1` | `storage.lease@1` |
| `leaseRelease` | `plugin:prologue-host|lease_release_v1` | `storage.lease@1` |
| `leaseRenew` | `plugin:prologue-host|lease_renew_v1` | `storage.lease@1` |
| `secureAuthorizeUse` | `plugin:prologue-host|secure_authorize_use_v1` | `secure-content@1` |
| `secureDestroy` | `plugin:prologue-host|secure_destroy_v1` | `secure-content@1` |
| `secureProvisionKeyScope` | `plugin:prologue-host|secure_provision_key_scope_v1` | `secure-content@1` |
| `secureWrite` | `plugin:prologue-host|secure_write_v1` | `secure-content@1` |
| `schemaApply` | `plugin:prologue-host|schema_apply_v1` | `storage.schema-migration@1` |
| `schemaInspect` | `plugin:prologue-host|schema_inspect_v1` | `storage.schema-migration@1` |

`build.rs` 只为上述16个 snake_case command生成allow/deny permission；`permissions/default.toml` 的 `default` set只聚合对应16个 `allow-*`。不得增加wildcard、core/fs/path/network/process/shell/window/global permission，也不得由App复制handler。

### 4.2 closed wire

- request exact `{schemaVersion:1,payload:<command-specific exact object>}`；success exact `{schemaVersion:1,status:"ok",value:<exact object>}`；failure exact `{schemaVersion:1,status:"error",error:{code,retry,recovery,safeRef?,causeRef?,currentRevision?}}`。
- missing/extra/symbol/accessor/inherited key、unknown discriminant、duplicate row、非法field-code relation全部拒绝；raw Rust error、OS stack、绝对路径、AAD、plaintext、key material或payload不得复制进public error。
- `currentRevision` 仅对 `REVISION_CONFLICT` required，wire为非negative-zero integer `0..2147483647`；其他code携带该字段或任意非法值都使envelope为 `HOST_RESPONSE_INVALID`。
- public `bigint` 使用 canonical unsigned decimal `0|[1-9][0-9]*`，最大 `u64::MAX`；bytes使用无换行RFC 4648 standard base64并decode后复算canonical form/limit。
- journal entry最大1 MiB；page最大200 entries / 8 MiB；secure plaintext最大64 KiB；optional字段只允许缺省，不得用 `undefined/null` 代替。
- provisioning request只含 accepted owner、AAD、literal `purpose="session"` 与 idempotency key；response只含opaque ref和safe receipt digest，绝无key/seed bytes。
- adapter ready时capture handshake-attested exact owner；每个owner-bound Port先做same-owner gate，mismatch=`RUNTIME_IDENTITY_REJECTED`且IPC=0。accepted `createSecureContentBoundary`随后验证provision input并把private `{owner,ownerDigest,aad,purpose,idempotencyKey}`交给adapter backend；backend只向bridge/wire发送closed `{owner,aad,purpose:"session",idempotencyKey}`，Rust从attested owner重算digest，caller/JS-derived `ownerDigest`不跨IPC。
- success投影为copied/deep-frozen `{ref:ExactRef<"secure-content">,digest:"sha256:<64 lowercase hex>"}`。invalid/pre-ready分别`RUNTIME_OPTIONS_INVALID/RUNTIME_NOT_READY`且IPC=0，changed fingerprint=`IDEMPOTENCY_CONFLICT`，backend/transport/malformed response分别按`SECURE_CONTENT_UNAVAILABLE/HOST_TRANSPORT_UNAVAILABLE/HOST_RESPONSE_INVALID`。
- provision Port/bridge无caller `AbortSignal`、deadline或hidden per-call timer；pending invoke可永久pending，Runtime lifecycle budget只报告unfinished而不settle/cancel/retry underlying mutation。commit-response-loss不自动retry，caller只可显式same-input/key replay；terminal adapter只能创建new `createTauriHost()`恢复。source-level fake bridge只验证Contract且`securityEvidence=none`，不能证明Rust ACL/CSPRNG/Keychain。

### 4.3 adapter state

```text
created → handshaking → sampling_clock → ready
   └──────── malformed/transport/unsafe clock ─────→ quarantined
```

- 首次handshake才生成并freeze一个Web Crypto CSPRNG 32-byte nonce，编码为43-character unpadded base64url；public/caller不能传nonce、proof、ownerSubjectId、runtimeInstanceId或hostInstanceId override。
- `created/handshaking/sampling_clock` 的任一business Port call返回 `RUNTIME_NOT_READY`，IPC=0。
- same adapter + byte-equivalent accepted request返回same frozen receipt，第二次handshake/clock IPC=0；changed request返回 `IDEMPOTENCY_CONFLICT`，原identity不变；new adapter必须新nonce和runtimeInstanceId。
- accepted handshake后exact调用一次 `clock_sample_v1`。first finite nonnegative `performance.now()`只建origin，elapsed=0；后续用 `floor(current-origin)`同时投影wall/monotonic。
- transport/malformed envelope/nonce-proof-binding/manifest/clock regression、nonfinite、negative或safe overflow使adapter terminal quarantine；后续全部调用在IPC前拒绝。不得读取 `Date.now()`、`new Date()`、`performance.timeOrigin`、timezone、process identity或fallback clock。

### 4.4 Durable Host 与安全机制

#### 4.4.1 SQLite transaction owner

- owner namespace digest进入每个primary/unique key；业务kind/id只能是prepared value，永不拼SQL identifier/path。
- schema至少分离 `atomic_records`、`atomic_idempotency`、`journal_entries`、`journal_streams`、`leases`（含historical max fence）、`schema_state`、`schema_steps`、`secure_content`、`secure_idempotency`、`secure_use_tokens`。
- CAS+idempotency、journal entry+next offset、lease current+historical fence、migration step transition、secure key deletion+tombstone各自由同一 `BEGIN IMMEDIATE` transaction compare→mutate→receipt。
- retained idempotency key先于current record/fence/capacity检查；same key/same fingerprint replay原receipt，changed fingerprint=`IDEMPOTENCY_CONFLICT`。mutation response丢失时不得自动重放；只有caller新调用以same key显式恢复。
- Atomic list按 `(kind,id,revision)` code-unit/numeric稳定顺序，在first page冻结完整raw window与constant snapshot digest；cursor one-shot并绑定owner/kind/query/codec/window/last raw tuple。Host不得decode domain value。
- stale lease/fence、clock fingerprint drift、CAS loser与migration takeover必须在publish前fail closed；不得read-then-write、last-writer-wins或process-local mutex冒充transaction。

#### 4.4.2 Keychain、AEAD 与 SecureContent

- production Host identity/HMAC/wrapping authority存于owner-scoped macOS Keychain service/account；SQLite/JS/log/error不保存identity key、KEK、DEK、plaintext或authorization bearer。
- content使用OS CSPRNG fresh 32-byte DEK + fresh 96-bit nonce做AES-256-GCM；DEK由Keychain KEK以独立fresh nonce包装。content/wrapped-key AAD分别绑定owner/ref/revision/cipher format与accepted caller AAD。
- `secureProvisionKeyScope` 在Rust Host内exact一次生成32-byte key，与write共用accepted owner/AAD/idempotency/ref/token/destroy ledger；same input replay，changed fingerprint conflict，并发只一个durable fact，cross-owner与不存在同形。
- authorize token Host-state内opaque、60秒、single-use，只能由future Host-owned operation按exact purpose+requestDigest consume；JS不获得plaintext或可回读bearer。
- destroy transaction先删除/不可逆失效wrapped key并提交destroyed tombstone，再best-effort清理ciphertext；cleanup pending也不能恢复。key deletion不确定=`PURGE_UNCERTAIN`，不得重建key或自动重放。
- plaintext/DEK/KEK/transport copy在success/error/cancel/panic guard中zeroize；测试只能断言边界，不得把synthetic KeyProvider声称为真实Keychain。

## 5. Contract

本 Action 只实现 current owner 已冻结的 Contract，不新增第二种 public/Port/wire 解释。

### CTR-ITEM-02-002

- **Surface：** `packages/sdk/src/host/tauri.ts`、无参数 `createTauriHost`、`Host.handshake` 与exact closed IPC/ACL bridge。
- **输入 / 输出：** public source只same-identity re-export adapter factory；factory input为空；每adapter内部生成nonce，接收current frozen handshake request，通过第4.1节exact 16-method/16-command map与`prologue-host:default`返回frozen attested identity、manifest和Host clock baseline；ready前或quarantine后business Port IPC=0。
- **稳定错误：** `HOST_PROTOCOL_INCOMPATIBLE`、`HOST_MANIFEST_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`RUNTIME_IDENTITY_REJECTED`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** VAL-008 typed fake bridge、VAL-024 Rust plugin/ACL、VAL-029 real Keychain；Runtime/App/Tauri thin consumer只从`@prologue/sdk/host/tauri`导入。
- **版本：** Host protocol `1.0`、wire schema `1`、JS API `2.11.1`、Rust Tauri `=2.11.5`；public export、bridge/command/permission set或trust boundary变化先做Contract review。

### CTR-ITEM-02-003

- **Surface：** owner-bound `AtomicStorePort`的get/list/commit与Rust SQLite backend。
- **输入 / 输出：** exact owner/key/query、canonical value、expected revision、retained idempotency key与optional exact lease pair；返回immutable envelope、frozen raw window/single-use cursor或commit receipt，mutation在single transaction内CAS并复验fence。
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`NOT_FOUND`、`REVISION_CONFLICT`、`CURSOR_INVALID`、`IDEMPOTENCY_CONFLICT`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`。
- **Mock / 消费方：** accepted JS deterministic kernel用于parity，ITEM-02 Rust conformance证明durability；Runtime repositories与ITEM-27消费。
- **版本：** envelope schema `1`、capability `storage.atomic@1`；codec、revision、cursor、idempotency或lease语义变化先做Contract review。

### CTR-ITEM-02-004

- **Surface：** physical `JournalStorePort`、`LeaseStorePort`与Rust SQLite transaction owner。
- **输入 / 输出：** exact physical offset/bytes或lease key/holder/dual-clock reading/fence；返回append或lease receipt；takeover递增fence，所有迟到mutation在同一transaction内拒绝。
- **稳定错误：** `SEQUENCE_CONFLICT`、`LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`。
- **Mock / 消费方：** accepted deterministic stores用于parity，Rust storage conformance证明真实transaction；ITEM-04/10/23消费。
- **版本：** capabilities `storage.journal@1`、`storage.lease@1`；offset/fence/clock authority变化先做Contract review。

### CTR-ITEM-02-005

- **Surface：** `SecureContentHostPort`、typed `secureProvisionKeyScope` bridge、Rust secure ledger与macOS Keychain authority。
- **输入 / 输出：** adapter先以handshake-attested identity做same-owner gate，再接收exact `{owner,aad,purpose:"session",idempotencyKey}`；wire不传derived `ownerDigest`，Rust从attested owner重算；成功只返回frozen exact secure-content ref与receipt digest。该method无`AbortSignal`、deadline或hidden timeout，pending invoke保持pending；response loss只允许caller显式same-input replay，terminal adapter只由new Host恢复。write/authorize/destroy共用owner/AAD/idempotency/ref/token/destroy truth，永无plaintext/key read。
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RUNTIME_NOT_READY`、`RUNTIME_IDENTITY_REJECTED`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`SECURE_CONTENT_UNAVAILABLE`、`AAD_MISMATCH`、`KEY_NOT_FOUND`、`PURGE_UNCERTAIN`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** VAL-032只回归accepted JS key-scope boundary；VAL-008证明typed adapter，VAL-024证明Rust plugin/ACL，VAL-029证明real Keychain；ITEM-04 Session及Credential/Resource/ITEM-27消费。
- **版本：** capability `secure-content@1`、Host protocol仍`1.0`；input/receipt/owner、timeout/replay、key/destroy boundary变化先做Contract review，cipher format独立版本。

### CTR-ITEM-02-006

- **Surface：** accepted Runtime lifecycle只读消费本任务的ready/quarantined Host与Clock事实。
- **输入 / 输出：** 本任务交付Host methods及其pending/terminal事实，不复制shutdown gate、deadline、detach order或receipt state owner，也不新增shutdown IPC command。
- **稳定错误：** Host-side调用只返回各Port stable code；Runtime的`SHUTDOWN_TIMEOUT`、`SHUTDOWN_INCOMPLETE`、`RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT`继续由accepted lifecycle owner归一。
- **Mock / 消费方：** VAL-008可观察Host pending/quarantine；accepted lifecycle tests与App/process是实际consumer。
- **版本：** shutdown receipt schema仍`1`；本任务不得改变gate/order/budget/cut/replay语义。

### CTR-ITEM-02-007

- **Surface：** `schemaInspect`、`schemaApply`与Rust forward-only migration transaction。
- **输入 / 输出：** namespace、current/target integer version、ordered exact step IDs、stable idempotency identity与current fence；返回每步receipt和final version，只有Host验证的更高current fence可接管。
- **稳定错误：** `SCHEMA_NEWER_THAN_RUNTIME`、`SCHEMA_PATH_UNAVAILABLE`、`MIGRATION_LEASE_LOST`、`MIGRATION_STEP_FAILED`、`STORAGE_CORRUPT`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** accepted scripted migration Host用于parity，Rust storage conformance证明transaction；startup与ITEM-30消费。
- **版本：** migration protocol `1`；step/idempotency path immutable，fence只作为可替换authorization epoch。

### CTR-ITEM-02-009

- **Surface：** `ClockPort`、handshake Host baseline、same-adapter projection与Rust mutation clock复验。
- **输入 / 输出：** accepted baseline加同adapter `performance.now()` elapsed生成closed reading；durable mutation携带reading并由Rust current clock/fence复验；任何invalid/regressing/new-epoch reading fail closed且无system fallback。
- **稳定错误：** `CLOCK_UNSAFE`、`HOST_CAPABILITY_MISSING`、`HOST_RESPONSE_INVALID`、`RUNTIME_NOT_READY`。
- **Mock / 消费方：** deterministic Clock validator/VirtualClock与VAL-008 fake monotonic source；Runtime、lease、timeout、Heartbeat与retry消费。
- **版本：** capability `clock.monotonic@1`、reading/wire schema `1`；baseline/projection/epoch或error解释变化先做Contract review。

改变public factory、Port signature、bridge closed surface、command map、wire/schema、error relation、nonce/proof/digest preimage、transaction/key authority或recovery规则都必须先回到ITEM-02 Contract/Behavior revision，不能在implementation内兼容扩张。

## 6. 行为与边界

Behavior binding固定为 `BEH-ITEM-02-001/002/003/004/005/006/007/008/009/010/011/016/017`：happy path只能发布完整ready Host；validation/ACL/wire/clock fail closed；owner/cursor/key/ref隔离；mutation unknown进入reconcile；replay、concurrency、fence、migration/corruption、redaction和Host-only key scope按第4节保持。Mock/fixture只可复验相同Contract，不取得真实Host安全claim。

### 6.1 exact 29-file output scope

Current Plan列出以下 **29** 个 candidate-owned output；除此之外产品、测试、package/lock或文档均禁止修改：

```text
crates/Cargo.lock
crates/Cargo.toml
crates/prologue-host-contract/Cargo.toml
crates/prologue-host-contract/src/lib.rs
crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json
crates/prologue-host-contract/tests/protocol_v1.rs
crates/prologue-host-tauri/Cargo.toml
crates/prologue-host-tauri/build.rs
crates/prologue-host-tauri/permissions/default.toml
crates/prologue-host-tauri/src/clock.rs
crates/prologue-host-tauri/src/handshake.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/src/secure_content.rs
crates/prologue-host-tauri/src/storage.rs
crates/prologue-host-tauri/tests/item_02_macos_keychain.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
crates/prologue-storage/Cargo.toml
crates/prologue-storage/src/atomic.rs
crates/prologue-storage/src/journal.rs
crates/prologue-storage/src/lease.rs
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/schema.rs
crates/prologue-storage/src/secure_content.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/tests/storage_conformance.rs
packages/sdk/src/host/tauri.ts
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
```

该清单是revision 3的完整可执行allowlist。`packages/sdk/src/host/tauri.ts`只允许same-identity named re-export；不得修改 `packages/sdk/package.json` 或另建barrel/wrapper绕开public mapping。

明确禁止：

- 修改 current predecessor source/fixture/test、root/package lock、API report、Item design或roadmap；
- public/internal generic `invoke(name,payload)`、raw decoder/command constants export、arbitrary `Record<string,unknown>` payload seam；
- fourth workspace member、member-local workspace、git dependency、absolute/path escape、unlocked validation；
- production Keychain smoke以外的真实OS record；测试record必须使用 `com.prologue.test.item02.` prefix并finally逐record确认不存在；
- 把compile、fixture、mock transport、Tauri MockRuntime或candidate-owned test扩大解释成真实WebView/navigation、ACL enforcement、Keychain、SQLite crash或OS restart结论。

## 7. 验收

### 7.1 验收案例

`tauri-host-adapter.contract.test.ts`、Rust workspace tests与real macOS smoke至少覆盖以下 closed cases；同一case可table-drive多个invalid variant，但不能删减oracle：

| Case | trigger | exact oracle |
|---|---|---|
| `CASE-01` | business Port before ready | `RUNTIME_NOT_READY`；IPC=0 |
| `CASE-02` | nonce wrong length/alphabet/padding、caller override或nonce generator malformed | safe handshake failure；不进入ready；不回显input |
| `CASE-03` | same adapter repeats byte-equivalent handshake | same frozen receipt；handshake/clock各只IPC一次 |
| `CASE-04` | same adapter repeats changed handshake | `IDEMPOTENCY_CONFLICT`；原identity/receipt不变；IPC不增加 |
| `CASE-05` | new adapter uses same public request | new 32-byte nonce、runtimeInstanceId与Host proof binding |
| `CASE-06` | method↔command alias/swap、missing/extra/duplicate command或generic dispatch | test拒绝；exact 16-method/16-command set保持 |
| `CASE-07` | `prologue-host:default` absent/partial、permission/handler/manifest set drift | ACL/static contract拒绝；无wildcard/core alias/App handler fallback |
| `CASE-08` | success/error envelope missing/extra/inherited/accessor/symbol/discriminant或currentRevision relation非法 | local `HOST_RESPONSE_INVALID`；terminal quarantine；raw context不泄漏 |
| `CASE-09` | transport reject含secret/path/stack/raw args | `HOST_TRANSPORT_UNAVAILABLE`；terminal quarantine；public error redacted |
| `CASE-10` | local clock regression/nonfinite/negative/overflow或Host fingerprint drift | `CLOCK_UNSAFE`；last accepted不替换；之后IPC=0 |
| `CASE-11` | two writers same expected revision、stale lease fence或clock-unsafe fence | one transaction wins；loser stable frozen code；record/ledger零partial mutation |
| `CASE-12` | retained A→B→replay A、same key changed fingerprint | replay original A receipt且B current不回退；changed=`IDEMPOTENCY_CONFLICT` |
| `CASE-13` | mutation可能commit后transport loss | 不自动重放/不猜success；只返回stable reconciliation-required facts |
| `CASE-14` | list mutation between pages、cursor owner/query/window/replay/tamper mismatch | frozen raw window/constant digest；invalid=`CURSOR_INVALID`；无live fallback |
| `CASE-15` | provision exact boundary、replay/conflict/concurrency/cross-owner/response-loss/destroy replay | accepted single AAD/identifier validator；Host-only one 32-byte generation；same durable ledger；destroy不复活；IPC/error/log无key bytes |
| `CASE-16` | secure write/authorize/destroy happy/failure/crash boundaries | opaque output、single-use token、key-first truth；plaintext/key buffers清理；unknown key deletion=`PURGE_UNCERTAIN` |
| `CASE-17` | Rust protocol fixture roundtrip/canonical negative variants | 16 command/capability map和closed envelope逐byte相等；u64/base64 noncanonical全部拒绝 |
| `CASE-18` | real macOS Keychain roundtrip任一assert/panic/early failure | isolatedrecords/database finally清理；返回前逐record absence verified；不输出secret/path |

`FX-ITEM-02-008` 必须固定 protocol schema 1、bootstrap + 15 business commands、capability→command exact set、success/error envelopes、canonical decimal u64与RFC4648 base64，以及unknown/duplicate/missing/extra/field-relation negatives。`FX-ITEM-02-011` 已由 predecessor存在且保持18-case Host-only key-scope oracle；本任务消费它，不修改它。

### 7.2 必跑命令

全部命令 `cwd=/Users/yijunwang/code/prologue`、expected exit `0`。不得运行JavaScript package manager/install或改变root/package lock；Cargo仅消费本任务创建并review的 `crates/Cargo.lock`。普通命令不接触真实Keychain；只有显式smoke使用隔离test prefix并强制cleanup。

1. **VAL-ITEM-02-003 — Rust workspace**，timeout 900s：

   ```text
   cargo test --locked --manifest-path crates/Cargo.toml --workspace --all-targets -- --test-threads=1
   ```

2. **VAL-ITEM-02-008 — focused Tauri adapter contract**，timeout 180s：

   ```text
   node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
   ```

3. **VAL-ITEM-02-024 — focused Rust plugin/ACL contract**，timeout 300s：

   ```text
   cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1
   ```

   Positive：Tauri 2.11.5 test app安装`prologue_host_tauri::init()`，manifest/handler/generated/default-permission exact 16-set相等，handshake/clock/provision typed happy path到synthetic backend可达。Negative：absent/partial/extra/swap ACL/handler、malformed wire与attested-owner mismatch safe deny且key generation/storage mutation=0。Recovery：同一installed test app在denied call后接受correctly-bound valid request，command/permission set不变。它不证明real WebView/Keychain，也不能由VAL-032替代。

4. **VAL-ITEM-02-029 — real macOS Keychain smoke**，timeout 300s：

   ```text
   env PROLOGUE_RUN_REAL_HOST_SMOKE=1 cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_macos_keychain -- --ignored --exact item_02_macos_keychain_roundtrip --test-threads=1
   ```

5. **VAL-ITEM-02-032 — accepted Session key-scope regression**，timeout 180s：

   ```text
   node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/secure-key-scope.contract.test.ts packages/sdk/test/item-02/secure-content.contract.test.ts packages/sdk/test/item-02/handshake.test.ts
   ```

6. **direct scoped ES2024 strict TypeScript**，timeout 180s：

   ```text
   node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/host/tauri.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/src/host/tauri/bridge.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-02/secure-key-scope.contract.test.ts packages/sdk/test/item-02/secure-content.contract.test.ts packages/sdk/test/item-02/handshake.test.ts
   ```

上述strict argv必须包含public source、internal adapter/bridge、focused Tauri test与accepted key-scope regressions；不得删路径、降strictness或改用package-manager wrapper制造通过。

### 7.3 Definition of Done

完成实现后逐项勾选：

- [x] exact public source owner与完整allowlist已重签；实际diff只落在该清单。
- [x] exact三成员workspace、single lock、Rust 1.96、Tauri `=2.11.5`、JS API `2.11.1`与16-command generated ACL全部一致。
- [x] protocol/bridge/plugin manifest/permission/handler五个set逐项相等，Host-only provision method存在且无generic seam。
- [x] Atomic/Journal/Lease/Schema/Secure durable mutation分别由single SQLite transaction owner线性化，idempotency/crash/reconcile/fence oracle通过。
- [x] Keychain/AEAD/provision/authorize/destroy真实安全边界通过；real smoke无残留record且不泄漏secret/path。
- [x] CASE-01～18、resolved `VAL-024`、本页其余direct Node/Cargo命令全部exit 0；未决项为空。

## 8. 失败与恢复

失败规则：

- 开工前任一 predecessor/source/allowlist不满足：零产品写入，报告exact mismatch。
- command/test失败：保留聚焦diff供review，不删assert、不改Contract/Behavior/fixture制造通过。
- transport/crash结果不确定：按durable fact进入 `reconciliation_required`，不自动重放、不从exception猜commit。
- implementation需要改变public/Port/wire/error/security/recovery/file owner：停止实现，先修订ITEM-02 Plan/Contract/Behavior和本WO。
- Keychain smoke无论success/assert/panic都必须finally清理；无法确认absence时测试失败，不能报告完成。

## 9. 开工顺序

1. 确认页首 `ready/ready`、六项source前置仍为`done`，并直接重读第2.2.1节current source；不计算普通source SHA或全树snapshot。
2. 只在第6.1节exact 29 paths内按 protocol→storage→plugin/ACL→adapter 四个checkpoint小步实现，每阶段先跑focused check。
3. 运行第7.2节全部direct Node/Cargo命令；任一失败按第8节处理，不改需求/assertion制造通过。
4. code review逐项核对16-method/command set、public one-export、transaction/key authority、redaction与真实claim边界。
5. 全部通过后报告改动文件、命令结果和未决项；review accepted后再把execution更新为`done`。
