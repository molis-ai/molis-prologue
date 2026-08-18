# WO-ITEM-02-024 durable model-network `claimed` 原语

> 本页是 ITEM-02 storage **durable `claimed`** 的唯一开工入口。实现者只读本页、CTR-ITEM-02-017、已验收 02-008/013 reserved-kind 姿势、[`WO-ITEM-03-012`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md) §4.4/§6.2（2026-08-19 方案 1）。关闭 012 leftover 的 reserved-kind + `claimed` 表半边。**不得把 02-008 / 03-012 / 03-010 / 12-005 / 10-003 整页标 ready。** 不得再切 Host-private 表。不得 consume token。不得 live send。不得写 `dispatching_ambiguous`。不得改 42/13。不得发明第五 model-network command。字母 **不是** `012-U`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-024` / `CTR-ITEM-02-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | reserved `model-network-dispatch` + 专用表 + `claim_dispatch` / `inspect_dispatch`。**不覆盖** 012-U 接线、consume、`dispatching_ambiguous`、live send、JS command |
| 已完成前置 | 02-008 / 013 / 023 `done/accepted`；012.md 方案 1 已修订 §4.4/§6.2 |
| 直接后继 | `012-U` execute 接线到本页 claim 后仍 `SEND_CLOSED`。consume+ambiguous 同事务是再后一刀 |
| 迁移分类 | `借鉴` 013 reserved-kind + `BEGIN IMMEDIATE`；`全新实现` `claimed` 表。vendor copy=`0` |

**最终验收：`ACCEPT`。** focused `model_network_dispatch_claim` 1/1（`FX-ITEM-02-019` 10 cases）；`storage_conformance` 10/10；`ARCHITECTURE_VALID`。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。一次 claim=`claimed`、同 fingerprint replay 行数=1、异 fingerprint=`IDEMPOTENCY_CONFLICT` 原行不变、`open(path)` inspect 仍 `claimed`、缺行 inspect=`None`、空 id/非法 digest/revision=0=`RUNTIME_OPTIONS_INVALID`、两线程 1 winner+1 replay、`claim_dispatch_in` rollback 后可再 standalone claim、generic `atomic::commit/list` 拒 `model-network-dispatch`。JS/host 无 `claimDispatch` / `claim_dispatch` / `model_network_dispatch` command。42/13 不变。无 consume、无 HTTP、无 `dispatching_ambiguous`、无 `012-U`。

**已完成。** 不得把 02-008 / 03-012 / 03-010 / 12-005 / 10-003 整页标 ready。不解 012-U / consume+ambiguous / live send。

**025 修订：** `inspect_dispatch` / `claim_dispatch` 现对 `claimed` 与 `dispatching_ambiguous` 返回该 status 的 receipt。本页仍只 INSERT `claimed`，不 consume。写入 `dispatching_ambiguous` 归 [`WO-ITEM-02-025`](./WO-ITEM-02-025.md)。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012.md 方案 1 + 008 schema + 013 reserved-kind | **closed** |
| `02` 012-U 接线 / consume+ambiguous / live send / 12-005 | **out of scope** |
| `03` 改 42/13、JS command、P/Q 改态、`012-U` | **out of scope** |

**为什么能冻：** 父页已正式允许 `claimed`。generic atomic 可被 JS 伪造 executor 行，所以必须专用表 + reserved kind。本刀在无 Host execute 的 SQLite 测试里证明 claim / replay / conflict / reopen。不 consume、不 send。

## 1. 功能与目标

给后继 012-U 一条 **crate 内、durable、single-winner** claim：

1. 唯一 key = `ownerDigest + runtimeInstance + attemptId + attemptRevision`。
2. 唯一 fingerprint = `dispatchFingerprint`（`sha256:` + 64 小写 hex）。
3. 首次合法 claim：一次 `BEGIN IMMEDIATE` 写入 `status=claimed`。
4. 同 key 同 fingerprint：replay 同一 receipt，mutation=0。
5. 同 key 异 fingerprint：`IDEMPOTENCY_CONFLICT`，mutation=0。
6. 关库 `open(path)` 后 inspect 仍 `claimed`。

用户可观察结果只有：focused Rust `Ok(claimed)`、replay、conflict、reopen。无 token、无 HTTP。

### 1.1 非目标

consume / `consume_use_token_in` 同事务写 claim、`dispatching_ambiguous` / `streaming` / `ended`、live send、JS / Tauri command、改 42/13、改 P/Q、标 03-012 ready、占用 `012-U` / `FX-ITEM-03-022`。

## 2. 必要背景与系统边界

012.md §4.4：`claimed` 在 `prepared` 与 `dispatching_ambiguous` 之间；token 未 consume；0 request byte；不是 ambiguous。ITEM-02 拥有 SQLite 与 reserved-kind fence。ITEM-03 拥有 execute 语义，本页不接线。

```text
future 012-U execute
→ claim_dispatch / claim_dispatch_in
→ 本页只写 status=claimed
→ 012-U 仍 SEND_CLOSED
→ 后继才 consume + dispatching_ambiguous
```

## 3. 架构位置与调用链

```text
Host-internal caller（本页测试或后继 012-U）
→ prologue_storage::model_network_dispatch::claim_dispatch(store, input)
   └ store.immediate
      → claim_dispatch_in(tx, input)
         SELECT existing
         same fingerprint → replay
         different fingerprint → IdempotencyConflict
         absent → INSERT claimed
← DispatchClaimReceipt {status:"claimed", attempt_id, attempt_revision, dispatch_fingerprint}
```

无 public facade、无新 Port、无 IPC。

## 4. 技术逻辑

### 4.1 允许修改

```text
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/src/atomic.rs
crates/prologue-storage/src/model_network_dispatch.rs
crates/prologue-storage/tests/model_network_dispatch_claim.rs
crates/prologue-storage/tests/storage_conformance.rs
packages/sdk/test/fixtures/item-02/model-network-dispatch-claim-v1.json
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-024.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
```

禁止改 host-tauri `lib.rs`、JS Port、012-S/T 产品、`default.toml`、roadmap、`scripts/check-docs.mjs`。fixture `FX-ITEM-02-019`。禁止占用 `FX-ITEM-02-001`～`018`。

### 4.2 表与 reserved kind

`sqlite.rs` `CREATE TABLE IF NOT EXISTS` 增加：

```sql
CREATE TABLE IF NOT EXISTS model_network_dispatch_claims (
  owner_digest TEXT NOT NULL,
  runtime_instance TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  attempt_revision INTEGER NOT NULL,
  dispatch_fingerprint TEXT NOT NULL,
  status TEXT NOT NULL,
  PRIMARY KEY (owner_digest, runtime_instance, attempt_id, attempt_revision)
);
```

`status` 本刀只许字面 `claimed`。`atomic.rs` `reject_reserved_kind` 增加 `"model-network-dispatch"`。generic `commit` / `list` 对该 kind = `OptionsInvalid`。generic `get` 可观察 raw 行但无 claim authority。

### 4.3 Exact API

```rust
pub const DISPATCH_KIND: &str = "model-network-dispatch";

pub struct DispatchClaim<'a> {
    pub owner_digest: &'a str,
    pub runtime_instance: &'a str,
    pub attempt_id: &'a str,
    pub attempt_revision: u32,
    pub dispatch_fingerprint: &'a str,
}

pub struct DispatchClaimReceipt {
    pub status: &'static str,
    pub attempt_id: String,
    pub attempt_revision: u32,
    pub dispatch_fingerprint: String,
}

pub fn claim_dispatch(store: &SqliteStore, input: DispatchClaim<'_>) -> Result<DispatchClaimReceipt, StorageError>;
pub fn claim_dispatch_in(transaction: &rusqlite::Transaction<'_>, input: DispatchClaim<'_>) -> Result<DispatchClaimReceipt, StorageError>;
pub fn inspect_dispatch(store: &SqliteStore, owner_digest: &str, runtime_instance: &str, attempt_id: &str, attempt_revision: u32) -> Result<Option<DispatchClaimReceipt>, StorageError>;
```

- `claim_dispatch` = 一次 `BEGIN IMMEDIATE` + `claim_dispatch_in` + commit。
- `claim_dispatch_in` 不 commit。本刀测试用它证明 rollback 后可再 claim。**禁止**本刀在同一 tx 调 `consume_use_token_in`。
- `status` 恒为 `"claimed"`。不返回 owner / token / path / SQL。

### 4.4 输入闸（`OptionsInvalid`）

任一失败则 SQL=0：

| 字段 | Exact |
|---|---|
| `owner_digest` | `sha256:` + 64 小写 hex |
| `runtime_instance` | safe identifier `1..256`（与 023 `token_ref` 同形，无 `/`） |
| `attempt_id` | 同上 |
| `attempt_revision` | `1..=2147483647` |
| `dispatch_fingerprint` | `sha256:` + 64 小写 hex |

数字字面不得下划线。

### 4.5 控制顺序（同一 tx）

1. 输入闸。
2. `SELECT dispatch_fingerprint, status FROM model_network_dispatch_claims WHERE owner_digest=? AND runtime_instance=? AND attempt_id=? AND attempt_revision=?`。
3. 有行且 fingerprint 相同且 `status=claimed` → 返回 replay receipt，UPDATE=0。
4. 有行且 fingerprint 不同 → `IdempotencyConflict`，UPDATE=0。
5. 有行且 `status` 不是 `claimed` → `Corrupt`（本刀不得写入其它 status；防御）。
6. 无行 → `INSERT` `status=claimed`。
7. 返回 owned copy。

### 4.6 幂等 / 并发 / 崩溃

| 窗口 | 事实 |
|---|---|
| 首次合法 claim | 唯一 winner；`status=claimed` |
| 同输入再 claim | 同一 receipt；不是新行 |
| 异 fingerprint | `IDEMPOTENCY_CONFLICT` |
| 两线程同 key | 恰好 1×INSERT + 1×replay 或 1×conflict；无双行 |
| commit 后关库重开 | inspect=`claimed`；再 claim=replay |
| `claim_dispatch_in` 后 rollback | inspect=`None`；standalone 可再成功 |

不得自动 replay 到 send。不得 consume。

## 5. Contract

### CTR-ITEM-02-017

**Surface：** `prologue_storage::model_network_dispatch::{claim_dispatch,claim_dispatch_in,inspect_dispatch}`。无 public JS export。无 `PrologueHost` field。无新 Tauri command。42/13 不变。

**输入 / 输出：** closed `{owner_digest,runtime_instance,attempt_id,attempt_revision,dispatch_fingerprint}` → `{status:"claimed",attempt_id,attempt_revision,dispatch_fingerprint}` 或 `OptionsInvalid` / `IdempotencyConflict` / `Unavailable` / `Corrupt`。

**稳定错误：** 形错=`RUNTIME_OPTIONS_INVALID`。异 fingerprint=`IDEMPOTENCY_CONFLICT`。SQLite busy=`STORAGE_UNAVAILABLE`。损坏 status=`STORAGE_CORRUPT`。本刀不发 `KEY_NOT_FOUND`（absent inspect = `Ok(None)`）。

**Mock / 消费方：** focused `FX-ITEM-02-019` + reopen。直接消费者是后继 `012-U`。本页不得被说成 execute 已通、可 send、或 08 三态已关。

**版本：** `1`。加 JS command / 改 42/13 / 写入 `dispatching_ambiguous` / consume / 把 03-012 标 ready 为 breaking。

## 6. 行为与边界

- N/A secret：receipt/error 无 token、key、plaintext、绝对路径。
- N/A JS clock：不读 `Date` / Host Clock。
- 并发：无最后写入者获胜。
- 不得自动 replay send。
- `packages/sdk/src/host/**` 与 `prologue-host-tauri/src/lib.rs` 不得出现 `claim_dispatch` / `model_network_dispatch` command。
- generic atomic 对 `model-network-dispatch` fail closed。

## 7. 验收

`packages/sdk/test/fixtures/item-02/model-network-dispatch-claim-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-02-019",contractVersion:1,cases:[...]}`。fixture 不得含 `https://` / `authorization` / plaintext。

| id | Trigger | expected |
|---|---|---|
| `claim-ok` | 合法首次 claim | `Ok`；`status=claimed` |
| `claim-replay` | 同五键再 claim | 同一 receipt；行数=1 |
| `claim-conflict` | 同 key 异 fingerprint | `IDEMPOTENCY_CONFLICT`；原行不变 |
| `claim-reopen` | 关库 `open(path)` 再 inspect / claim | inspect=`claimed`；claim=replay |
| `claim-missing` | inspect 未 claim 的 key | `Ok(None)` |
| `claim-invalid` | 空 id / 非法 digest / revision=0 | `RUNTIME_OPTIONS_INVALID` |
| `claim-race` | 两线程同 key 同 fingerprint | 1 winner + 1 replay；行数=1 |
| `claim-rollback` | `claim_dispatch_in` 后 tx `Err` | inspect=`None`；standalone=`Ok` |
| `reserved-kind` | generic `atomic::commit/list` kind=`model-network-dispatch` | `RUNTIME_OPTIONS_INVALID` |
| `js-no-claim` | 源码扫描 §6 | 无 JS/command；42/13 字面不改 |

cwd `/Users/yijunwang/code/prologue`，exit 0：

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test model_network_dispatch_claim -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_conformance -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

`check-docs.mjs` 可跑；既有失败不要改脚本掩盖。

### Definition of Done

- [x] 专用表 + reserved kind；generic atomic 拒写
- [x] 一次 claim、replay、conflict、reopen 仍 claimed；rollback 未落行
- [x] 无 consume / 无 HTTP / 无 JS command；42/13 不变
- [x] 03-012 整页仍 blocked

## 8. 失败与恢复

输入闸失败 = 无 SQL。conflict = 原行不变。commit 前 rollback = 仍可 claim。commit 后 receipt 丢失 = 再 claim 只能 replay，不得当未占席。需要 JS command、写 `dispatching_ambiguous`、consume 或标 03-012 ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`；03-012 仍 `incomplete/blocked`。
2. 先加表 + reserved kind，再写 API 与 focused 测试。
3. 跑 §7。不得改 012-S/T、host-tauri handler、roadmap。
