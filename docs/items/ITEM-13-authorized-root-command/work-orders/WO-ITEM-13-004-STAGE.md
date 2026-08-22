# WO-ITEM-13-004-STAGE 内存绑定 HOLD proposal × 001-K snapshot（inspect-only / 零写）

> 本页是 ACT-ITEM-13-004 的 **004-STAGE** 唯一开工入口。实现者只读本页、CTR-ITEM-13-019、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md) inspect 九键、已验收 [`16-001-K`](../../ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-K.md) inspect 九键。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `PatchProposalState.inspect`，立刻 `CheckpointSnapshotState.inspect`，核对 `baseFingerprint == bytesHash` 后交出 staged fact。**不是** `004-C`。**不是** `005-E`。**不是** atomic replace。**不是** hunk apply。**不是** 新 Tauri command。**不得把 13-004 / 12-005 / 16-001 / 10-003 整页标 ready。** 字母名是 **`STAGE`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-STAGE` / `CTR-ITEM-13-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 12/12；HOLD 9/9；001-K 9/9；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `stage_proposal`：inspect HOLD + inspect 001-K → staged fact。**不覆盖** stored_text、001-K apply、atomic replace、`FilePort.commitPatch`、`004-C`、`005-E`、004 整页 |
| 已完成前置 | `004-HOLD` / `16-001-K` / `16-001-CAPTURE` / `004-GATE` `done`。**不**等 12-005 整页 / 写触点 / 24 写闸 / 10 Grant |
| 直接后继 | leftover 下一份内容注入见 [`004-RESULT`](./WO-ITEM-13-004-RESULT.md)。write touch / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` HOLD inspect + 001-K inspect；`replace-text-v1` 下一份身份 = `textHash`/`textLength`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` HOLD inspect 九键 + 001-K inspect 九键 | **closed**（本刀组合） |
| `02` stored_text / 001-K apply / atomic replace / `004-C` / `005-E` / 新 command | **out of scope** |
| `03` 13-004 / 12-005 / 16-001 整页 ready | **out of scope** |

本页关闭 `BLOCK-13-004-09` 的 **next-content identity bind** 半边（inspect 比对 + 冻结 `nextFingerprint=textHash`）。不关 inject、不关 Host commit、不关 `BLOCK-13-004-08`。禁止 `004-C`。禁止改 HOLD / 001-K 四函数体。

**为什么能冻：** HOLD inspect 已公开 `baseFingerprint`/`textHash`/`textLength`/`rootRef`/`status`；001-K inspect 已公开 `bytesHash`/`logicalSize`/`rootRef`/`status`。`replace-text-v1` 的下一份内容身份就是 patch text 的 hash/length，不必发明 hunk。本刀只比对已公开键，零盘、零 apply。

**为什么不是 004-C：** 不是 Domain 信封。

**为什么不是 005-E：** 本刀不 touch、也不假装 touch。GATE 已关读触点。本刀是表间 CAS 绑定。

**为什么不是 atomic replace / RESULT：** 成功路径 001-K `row_count` 不变（除测试预置）。不得 `stored_text`、不得 `.apply(`、不得 `capture_from_path`。

## 1. 功能与目标

新文件 `staged_patch.rs`，`#[path]` 测试。不挂 `lib.rs`。不建 staged 表、不 mint 新 ref。

```text
stage_proposal(proposals, snapshots, proposal_authority, checkpoint_authority, payload)
→ 根四键
→ PatchProposalState.inspect({schemaVersion:1, ref: proposalRef})
→ CheckpointSnapshotState.inspect({schemaVersion:1, ref: snapshotRef})
→ status / rootRef / baseFingerprint==bytesHash
→ 八键 staged fact
```

根闭集四键：`{schemaVersion, proposalRef, snapshotRef, idempotencyKey}`。

- `schemaVersion=1`
- `proposalRef`：`{kind:"patch-proposal",id,revision}`；id 必须以 `proposal:` 开头；revision 必须为 `1`（同 HOLD inspect）
- `snapshotRef`：`{kind:"checkpoint-snapshot",id,revision}`；id 必须以 `snapshot:` 开头；revision 必须为 `1`（同 001-K inspect）
- `idempotencyKey`：ITEM-13 Host safe-ASCII `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。本刀不 persist、不把它交给 001-K；只收口
- extra `text` / `bytes` / `path` / `lease` / `execute` / `touch` / `commit` / `queue` / `grant` / `content` / `patch` → `PATCH_INVALID`
- 缺任一四键 / 非 1 schema → `PATCH_INVALID`
- inspect 错误 **原样**返回其 `PATCH_*` / `CHECKPOINT_*` code
- proposal `status != "held"` → `PATCH_PROPOSAL_REVOKED`（inspect 本身对 revoked 仍成功；本刀拒绝）
- snapshot `status != "ready"` → `CHECKPOINT_SNAPSHOT_REVOKED`
- `proposal.rootRef` 与 `snapshot.rootRef`（kind/id/revision）不等 → `PATCH_ASSERT_MISMATCH`
- `proposal.baseFingerprint != snapshot.bytesHash` → `PATCH_ASSERT_MISMATCH`
- 失败路径不得再 inspect 另一张表之后的步骤：先 proposal inspect，再 snapshot inspect，再比对；第一处失败立即返回
- 成功八键闭集：`schemaVersion, snapshotVersion, proposalRef, snapshotRef, baseFingerprint, nextFingerprint, nextLogicalSize, status`
  - `schemaVersion=1`
  - `snapshotVersion="staged-patch-v1"`
  - `proposalRef` / `snapshotRef` 回显 inspect 的 `ref`（不得自造 id）
  - `baseFingerprint` = proposal.baseFingerprint = snapshot.bytesHash
  - `nextFingerprint` = proposal.textHash（不得重算、不得读 text）
  - `nextLogicalSize` = proposal.textLength（JSON 整数）
  - `status="staged"`
- 禁止输出 `text` / bytes / 绝对路径 / owner body / `idempotencyKey`
- 禁止本文件出现 `stored_text`、`.apply(`、`capture_from_path`、`assert_active`、`assert_held`、`assert_ready`
- 禁止 `lib.rs` / 新 command / 改 `patch_proposal.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / `files.rs`
- 写文件次数=0；001-K apply 次数=0（相对本函数）
- 两次相同合法输入必须交出相同八键（inspect 确定性；无 CSPRNG）

### 1.2 非目标

`stored_text`；001-K apply / RESULT；atomic replace；hunk grammar；`004-C`；`005-E`；Host commit command；把 13-004 `checkpointRef` 标 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`patch_proposal.rs`、`checkpoint.rs`、`staged_patch.rs`。先 HOLD `apply` 出 proposal，再 001-K `apply` 注入 **与 `baseFingerprint` 相同** 的 bytes，再 STAGE。不得 `#[path]` `checkpoint_capture.rs`。未来 native commit 才接线，本页不改 `lib.rs`。COMMAND_NAMES 保持 42。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-STAGE.md
crates/prologue-host-tauri/src/staged_patch.rs
crates/prologue-host-tauri/tests/item_13_staged_patch.rs
packages/sdk/test/fixtures/item-13/staged-patch.v1.json
```

禁止改 `lib.rs` / `files.rs` / `sandbox.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / `patch_proposal.rs` / `patch_lease_capture.rs` / 004-A/B/HOLD/GATE 产品 / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`012`。fixture `FX-ITEM-13-013`。禁止 rustfmt 非 allowlist 文件；若 cargo fmt 改动了禁止文件，必须还原。

## 5. Contract

### CTR-ITEM-13-019

**Surface：** `crates/prologue-host-tauri/src/staged_patch.rs#stage_proposal`。无 JS export。无 Tauri command。无新表。

**输入 / 输出：** closed 四键 → 八键 staged fact 或 `PATCH_*` / `CHECKPOINT_*`。`nextFingerprint` leftover 钉 HOLD `textHash`；`nextLogicalSize` leftover 钉 HOLD `textLength`。

**稳定错误：** `PATCH_INVALID`、`PATCH_PROPOSAL_NOT_FOUND`、`PATCH_PROPOSAL_REVOKED`、`PATCH_AUTHORITY_INVALID`、`PATCH_UNAVAILABLE`、`PATCH_ASSERT_MISMATCH`、`CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_SNAPSHOT_NOT_FOUND`、`CHECKPOINT_SNAPSHOT_REVOKED`、`CHECKPOINT_AUTHORITY_INVALID`、`CHECKPOINT_UNAVAILABLE`。

**Mock：** `FX-ITEM-13-013` + Rust `item_13_staged_patch`。不要冻 13-004 / 12-005。

## 6. 行为

N/A：OS touch、网络、secret。无 `Date`。无新 mutex。写文件次数=0。001-K / HOLD 行数在成功路径上不变（测试预置除外）。

## 7. 验收

至少：legal-min 匹配 → 八键 `status=staged` 且 `nextFingerprint=textHash` 且 HOLD/001-K `row_count` 不变；fingerprint 或 root 不等 → `PATCH_ASSERT_MISMATCH` 且行数不变；missing-proposal → `PATCH_PROPOSAL_NOT_FOUND`；revoked proposal → `PATCH_PROPOSAL_REVOKED`；revoked snapshot → `CHECKPOINT_SNAPSHOT_REVOKED`；extra `text`/`bytes`/`path` → `PATCH_INVALID`；HOLD 七键 / CAPTURE 七键 / GATE 十键对本刀非法；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `staged_patch`。源码必须对两张表各 `.inspect(` 一次。源码不得含 `stored_text` / `.apply(` / `capture_from_path` / `assert_active`。空 text 合法。两次调用同输入同输出。error / fact 无 text / 绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_staged_patch --test item_13_patch_proposal --test item_16_checkpoint_snapshot -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

cwd 若 workspace 不在仓库根，用 `crates/prologue-host-tauri` 跑 `cargo test --test item_13_staged_patch`。

**执行结果：** focused Rust 12/12；`item_13_patch_proposal` 9/9；`item_16_checkpoint_snapshot` 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `staged_patch`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] inspect HOLD 然后 inspect 001-K；比对 fingerprint；八键 staged fact；零 apply / 零写
- [x] 不是 `004-C` / `005-E`；不改 42/13；不改 HOLD/001-K 函数体
- [x] 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 stored_text / 001-K apply / atomic replace / `004-C` / `005-E` / 新 command / 标 13-004 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
