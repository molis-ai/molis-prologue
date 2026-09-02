# WO-ITEM-13-004-RESULT 内存注入 replace-text-v1 下一份 001-K snapshot（零盘写）

> 本页是 ACT-ITEM-13-004 的 **004-RESULT** 唯一开工入口。实现者只读本页、CTR-ITEM-13-020、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md)、已验收 [`16-001-K`](../../ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-K.md) `apply`。这是一份可独立观察的 **Host-internal 组合**：crate-internal `stored_text` + 同一函数内把 UTF-8 text 注入 001-K `apply`，得到下一份 snapshot。**不是** atomic replace。**不是** 盘写。**不是** `004-C`。**不是** `005-E`。**不是** hunk apply。**不是** 新 Tauri command。**不得把 13-004 / 12-005 / 16-001 / 10-003 整页标 ready。** 字母名是 **`RESULT`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-RESULT` / `CTR-ITEM-13-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 15/15；HOLD 9/9；001-K 9/9；STAGE 回归 12/12；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | HOLD 追加 `stored_text` + `materialize_result_snapshot` 注入 001-K。**不覆盖** atomic replace、`FilePort.commitPatch`、STAGE 表、`004-C`、`005-E`、004 整页 |
| 已完成前置 | `004-HOLD` / `16-001-K` `done`。**不**等 STAGE 产品、12-005 整页、写触点、24 写闸、10 Grant |
| 直接后继 | write touch / Host commit / atomic replace 仍开。13-004 整页仍 blocked。本刀 **不是** `checkpointRef` ready |
| 迁移分类 | `适配复用` HOLD 私有 text + 001-K apply；`replace-text-v1` 新文件内容 IS `patch.text`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` HOLD 私有 text + 001-K apply 七键 | **closed**（本刀组合） |
| `02` atomic replace / 盘写 / `004-C` / `005-E` / 新 command / 改 HOLD 四函数体 | **out of scope** |
| `03` 13-004 / 12-005 / 16-001 整页 ready | **out of scope** |

本页关闭 `BLOCK-13-004-09` 的 **replace-text-v1 下一份内容注入** 半边（内存 001-K apply，零盘）。不关 Host commit、不关 `BLOCK-13-004-08`、不关 `BLOCK-13-004-03`（inject 不是 `checkpointRef` ready）。禁止改 HOLD `apply`/`inspect`/`revoke`/`assert_held` **函数体**；只允许在 `impl PatchProposalState` 末尾追加 `stored_text`。禁止调用 [`004-STAGE`](./WO-ITEM-13-004-STAGE.md)（allowlist 不重叠时仍不得 import `staged_patch.rs`）。

**为什么能冻：** 004-A 已冻 grammar=`replace-text-v1`，新文件内容就是 `patch.text`。HOLD 已把 text 存私有。001-K 已接收注入 bytes。本刀只把二者接上。P0 没有 hunk。

**为什么不是 atomic replace：** 不碰 `files.rs`、不 `capture_from_path`、目标文件 bytes 不变。只在 process-private 表多一行 snapshot。

**为什么不是 004-C / 005-E：** 不是 Domain 信封；不是零 touch 再 assert。

**与 STAGE 的独立观察：** STAGE 成功时 001-K 不加行；本刀成功时 001-K 新行 `bytesHash == proposal.textHash`。共享 `patch_proposal.rs` 写 owner，**不得与 STAGE 并行**。

## 1. 功能与目标

### 1.1 `stored_text`（HOLD 追加，非四函数体）

```text
PatchProposalState.stored_text(authority, proposal_id) -> Result<String, PatchProposalFault>
```

- 同一 mutex；authority 不等 → `PATCH_AUTHORITY_INVALID`
- 缺行 → `PATCH_PROPOSAL_NOT_FOUND`
- `revoked` → `PATCH_PROPOSAL_REVOKED`（不得返回 text）
- `held` → 返回私有 UTF-8 `String`（与 apply 时存入的 text 全等）
- 禁止把 text 写进 `snapshot()` / inspect / error / assert_held fact
- 禁止改 apply/inspect/revoke/assert_held 函数体、`snapshot()`、`decode_*`

### 1.2 `materialize_result_snapshot`

新文件 `patch_result_snapshot.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
materialize_result_snapshot(proposals, snapshots, proposal_authority, checkpoint_authority, payload)
→ 根四键
→ inspect proposal；status 必须 held
→ inspect snapshot；status 必须 ready
→ rootRef 相等；baseFingerprint == bytesHash
→ stored_text
→ CheckpointSnapshotState.apply(下一份七键, text.as_bytes())
→ 001-K 九键 snapshot
```

根闭集四键：`{schemaVersion, proposalRef, snapshotRef, idempotencyKey}`（形同 STAGE，**本刀独立 decode**，不调用 `stage_proposal`）。

- `schemaVersion` / 两枚 ref 维界同 STAGE / HOLD inspect / 001-K inspect
- `idempotencyKey`：ITEM-13 Host safe-ASCII。它是 **下一份** 001-K apply key，不得复用测试预置 base snapshot 的 apply key（否则走既有 `CHECKPOINT_IDEMPOTENCY_CONFLICT`）
- extra `text` / `bytes` / `path` / `lease` / `execute` / `touch` / `commit` / `queue` / `grant` / `content` / `patch` → `PATCH_INVALID`
- inspect / stored_text / apply 错误原样
- proposal 非 held → `PATCH_PROPOSAL_REVOKED`；snapshot 非 ready → `CHECKPOINT_SNAPSHOT_REVOKED`
- root / fingerprint 不等 → `PATCH_ASSERT_MISMATCH`；此时 **不得** `stored_text`、**不得** `apply`
- `sha256_digest(text.as_bytes())` 必须等于 inspect 的 `textHash`，`text.len()` 必须等于 `textLength`；否则 `PATCH_PROTOCOL_INVALID`，apply=0
- 下一份 apply 七键：
  - `schemaVersion=1`
  - `checkpointId` / `rootRef` / `pathRef` 取 **snapshot inspect**（shape-only path，不是 path authority）
  - `bytesHash` = proposal `textHash`
  - `logicalSize` = proposal `textLength`
  - `idempotencyKey` = 本刀根键
  - bytes = `text.as_bytes()`（UTF-8；与 HOLD 私有 text 全等）
- 成功九键同 001-K snapshot；`bytesHash` 必须等于 `textHash`；原 base snapshot 仍可 inspect
- 禁止 `capture_from_path` / `assert_active` / `assert_path` / 改 `files.rs` / 改 `checkpoint.rs` apply 函数体
- 禁止 `lib.rs` / 新 command
- 写 **磁盘** 次数=0（001-K 内存 apply 不算盘写）
- inspect / error 不得含 text / bytes / 绝对路径

### 1.3 非目标

atomic replace；STAGE import；hunk；`004-C`；`005-E`；Host commit command；16-001 / 13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`patch_proposal.rs`、`checkpoint.rs`、`patch_result_snapshot.rs`。先 HOLD apply、001-K apply 预置匹配的 base，再 RESULT。回归 `item_13_patch_proposal`（inspect 仍无 text）与 `item_16_checkpoint_snapshot`。COMMAND_NAMES 保持 42。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-RESULT.md
crates/prologue-host-tauri/src/patch_proposal.rs
crates/prologue-host-tauri/src/patch_result_snapshot.rs
crates/prologue-host-tauri/tests/item_13_patch_result_snapshot.rs
packages/sdk/test/fixtures/item-13/patch-result-snapshot.v1.json
```

`patch_proposal.rs` **只允许追加** `stored_text`。禁止改 `lib.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / `staged_patch.rs` / `files.rs` / `sandbox.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`013`。fixture `FX-ITEM-13-014`。禁止 rustfmt 非 allowlist 文件。

与 STAGE 串行：STAGE 未 accepted 前本页可保持 `ready/ready` 缓冲，**不得**同时开 writer。

## 5. Contract

### CTR-ITEM-13-020

**Surface：** `PatchProposalState.stored_text` + `crates/prologue-host-tauri/src/patch_result_snapshot.rs#materialize_result_snapshot`。无 JS export。无 Tauri command。

**输入 / 输出：** closed 四键 + 两 attested authority → 001-K 九键 snapshot 或 `PATCH_*` / `CHECKPOINT_*`。`stored_text` 只 crate-internal。

**稳定错误：** HOLD / 001-K 既有码 + `PATCH_INVALID` + `PATCH_ASSERT_MISMATCH` + `PATCH_PROTOCOL_INVALID`。

**Mock：** `FX-ITEM-13-014` + Rust `item_13_patch_result_snapshot`。不要冻 13-004 / 16-001。

## 6. 行为

N/A：OS touch、网络、secret。无 `Date`。盘写=0。原文件 / base snapshot 不变。新 snapshot 行在 restart 后 `NOT_FOUND`（001-K 既有）。

## 7. 验收

至少：legal-min → 新 snapshot `ready` 且 `bytesHash=sha256(text)` 且 `logicalSize=text.len()` 且 base snapshot 仍在；fingerprint mismatch → `PATCH_ASSERT_MISMATCH` 且 001-K 不加行且源码失败路径在 `stored_text`/`apply` 之前返回；revoked proposal → `PATCH_PROPOSAL_REVOKED`；missing proposal → `PATCH_PROPOSAL_NOT_FOUND`；extra `text`/`bytes`/`path` → `PATCH_INVALID`；inspect 九键仍无 `text`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_result_snapshot` / `stored_text`；空 text 合法。源码必须含 `stored_text` 与 `.apply(`。源码不得含 `capture_from_path` / `assert_active` / `assert_path`。error 无 text / 绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_result_snapshot --test item_13_patch_proposal --test item_16_checkpoint_snapshot -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 15/15；`item_13_patch_proposal` 9/9；`item_16_checkpoint_snapshot` 9/9；`item_13_staged_patch` 12/12；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_result_snapshot` / `stored_text`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] `stored_text` 追加且 HOLD 四函数体不变；同一函数 CAS 后注入 001-K；零盘写
- [x] 不是 atomic replace / `004-C` / `005-E`；不改 42/13
- [x] 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 atomic replace / 改 HOLD 四函数体 / `004-C` / `005-E` / 新 command / 标 13-004 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
