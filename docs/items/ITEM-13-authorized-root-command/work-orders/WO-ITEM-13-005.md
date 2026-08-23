# WO-ITEM-13-005 技术任务书

> 本页是 ACT-ITEM-13-005 **父页**剩余 durable unstarted FIFO 的唯一开工入口。**不得**新建 `005-Z`。实现者只读本页 §0.7、CTR-ITEM-13-057、已验收 005-A 键形。不得把 12-005 / 13-004 / 03-010 整页标 ready。不得 wrapping `FileMutationQueueState`。不得 mint Host command。不得占用 `FX-ITEM-13-005` / `003` / `008` / `009`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-005` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 5/5；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

005-A 已交付 process-private FIFO；`restart()` 清空，不能冒充跨进程 reclaim。13-004 Host file-write 与 10-003 Grant 产品半边已关。再切字母 Domain 信封过薄。本页 leftover 剩余唯一产品是 **storage `apply_file_mutation_queue` / `inspect_file_mutation_queue` / `revoke_file_mutation_queue`**：同一 005-A 六/两/三键，SQLite 持久化 `queued|cancelled`，`SqliteStore::open` 再开后 inspect 仍见原行。started / claim / touch / OS / `assert_head` **out of scope**。

独立切片 005-A / MATCH / BIND / SEAL / LOOK / PEAK / MARK / DOCK / ENQ / FURL / SEEK / HEAVE / TOW / BEND / MOOR 保持 `done/accepted`。禁止 `005-Z`。不得把 005-A `restart()` 写成 durable。

### 2026-08-23 leftover 核对（本轮；冻父页 leftover）

上一轮「不能冻」把 durable queue 整页 ACT 与 12-005 OS 绑在一起。本轮 **Contract/owner 纠偏**：OS isolation / started 无 receipt / `FX-ITEM-13-005` crash windows 仍归 12-005 与后继；本 leftover 只冻 **durable unstarted persist**。wrapping 005-A 内存表过薄，不是本刀。剩余 13-owned unique 现可独立观察：reopen 后 queued 行仍在，005-A restart 则 `NOT_FOUND`。

- **本 leftover 已交付。** 产品见 §0.7。
- **不得新建 `005-Z`。**
- **不得占用** `FX-ITEM-13-005` / `003` / `008` / `009`。不得把 12-005 / 13-004 / 03-010 整页标 ready。

## leftover（005 剩余唯一产品，已交付）

**已关闭：** 005-A process-private 表；MATCH/BIND/SEAL/HEAVE process-private 写 prep；LOOK/PEAK/ENQ/FURL/SEEK/TOW/BEND/MOOR Domain 信封。

**本轮明确不另冻：**

- **wrapping `FileMutationQueueState` / `restart()` 冒充 reclaim：** 禁止。
- **started / claim / `assert_head` / lease heartbeat / OS `sandbox-exec`：** out of scope。
- **真实 touch / `FX-ITEM-13-005` crash windows：** forbidden。
- **第五 Host command：** 禁止。
- **005-Z 字母页：** 禁止。

### 0.7 剩余产品（本页 `ready/done` 唯一 allowlist）

```text
apply_file_mutation_queue(store, authority, { schemaVersion, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, idempotencyKey })
inspect_file_mutation_queue(store, authority, { schemaVersion, ref })
revoke_file_mutation_queue(store, authority, { schemaVersion, ref, idempotencyKey })
→ SQLite 行 queued|cancelled
→ SqliteStore::open 再开后 inspect 同一 ref
```

- 键形与 005-A 相同。`pathIdentityFingerprint` / `expectedTargetFingerprint` leftover 钉 `sha256:`+64 小写 hex 原样绑定，不得要求二者相等。
- FIFO group = attested + `rootRef` exact + path identity。
- `item_id` leftover 钉 `qitem:` + URL_SAFE_NO_PAD(SHA-256(apply 绑定))，不引入 getrandom。
- extra `path`/`touch`/`lease`/`execute`/`origin`/`Date` → `QUEUE_INPUT_INVALID` 且 persist=0。
- 无 `started` 态。无 `assert_head`。无 Host command。
- 必须走 `SqliteStore::immediate`；不得复制 005-A Mutex 表。

**CTR-ITEM-13-057。** fixture `FX-ITEM-13-051`。不得占用 `FX-ITEM-13-005` / `003` / `008` / `009` / `010`。

允许修改：

```text
crates/prologue-storage/src/file_mutation_queue.rs
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/tests/file_mutation_queue.rs
packages/sdk/test/fixtures/item-13/durable-file-mutation-queue.v1.json
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005.md
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
docs/items/ITEM-13-authorized-root-command/plan.md
```

禁止改 005-A Host 产品、`COMMAND_NAMES`、public facade。不得新建 `005-Z`。

## 验收

```bash
cargo test --manifest-path crates/Cargo.toml -p prologue-storage --test file_mutation_queue -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

DoD：reopen inspect 仍 queued；不得 wrapping 005-A；无 `005-Z`；无 `FX-ITEM-13-005`；`COMMAND_NAMES` 不新增。

## 1. 功能与目标

给 file mutation queue 一条 durable unstarted 表：apply/inspect/revoke 跨 `SqliteStore` 再开仍可观察。不解 OS，不 touch，不 claim。

## 2. 必要背景与系统边界

005-A 是 process-private，`restart()` 后 queued 与 crash 同形 `NOT_FOUND`。Plan 产品文件是 `crates/prologue-storage/src/file_mutation_queue.rs`。04 grant / model-network dispatch 已示范 storage 专用表。本页领取该文件，不改 Host-private 表。

## 3. 架构位置与调用链

见 §0.7。Owner：ITEM-13 storage leftover。上游：005-A 键形。下游：focused Rust 测试。不跨 12-005 Seatbelt。

## 4. 技术逻辑

见 §0.7。测试：legal apply → drop store → reopen inspect 同 id/`queued`；extra path persist=0；005-A 产品文件不得被 import。

## 5. Contract

本 leftover 冻结 CTR-ITEM-13-057。started / OS / `005-Z` 不得由执行者补猜。

## 6. 行为与边界

覆盖：legal apply/reopen；revoke tombstone 仍占行；idempotency conflict；extra path。N/A：secret。无 `Date`。无 Host command。

## 7. 验收

见页首命令。focused `FX-ITEM-13-051` 5/5；`ARCHITECTURE_VALID`。

## 8. 失败与恢复

- wrapping 005-A / 发明 Host command / 占用 `FX-ITEM-13-005` 属于越界。
- 不得借本页把 12-005 / 13-004 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused reopen 证明 + `ARCHITECTURE_VALID`。
3. 不得新建 `005-Z`。
