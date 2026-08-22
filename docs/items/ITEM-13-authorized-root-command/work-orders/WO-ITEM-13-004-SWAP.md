# WO-ITEM-13-004-SWAP LOCK 后再 atomic replace stored_text（有内容写 / 无 command）

> 本页是 ACT-ITEM-13-004 的 **004-SWAP** 唯一开工入口。实现者只读本页、CTR-ITEM-13-036、已验收 [`004-LOCK`](./WO-ITEM-13-004-LOCK.md)、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md) `stored_text`。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `preflight_held_capture_then_stage`（SCAN capture + STAGE CAS），立刻 `stored_text`，立刻 Write `assert_path` 取 `GuardedPath`，立刻把 UTF-8 text **atomic replace** 到该文件。**不是** `FilePort.commitPatch`。**不是** 新 Tauri command。**不是** `005-E`。**不是** `004-C`。**不是** secret-scan 写闸。**不是** Grant mint。**不是** durable queue。**不得把 13-004 / 12-005 / 16-001 / 10-003 / 24-009 整页标 ready。** 字母名是 **`SWAP`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-SWAP` / `CTR-ITEM-13-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`（P2 later：测试 TempWorkspace 仍用 `SystemTime`，与 LOCK 测试同形）；focused Rust 10/10；LOCK 6/6；HOLD 9/9；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `apply_held_text_atomically`：LOCK → stored_text → Write walk → atomic replace。**不覆盖** commit command、`absent-leaf`、secret-scan、Grant、durable queue、004 整页 |
| 已完成前置 | `004-LOCK` / `004-HOLD` `stored_text` `done`。**不**等 12-005 整页 / 24-009 写闸 / 10-003 Grant / 16-001 整页 |
| 直接后继 | leftover secret-scan 写闸 / Grant / durable queue / Host commit command 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` LOCK + stored_text；atomic replace 为同目录 tempfile + `fsync` + `rename`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` LOCK capture+CAS + stored_text + 同目录 atomic replace | **closed**（本刀组合） |
| `02` `FilePort.commitPatch` / 新 command / `005-E` / `004-C` / secret-scan / Grant | **out of scope** |
| `03` 13-004 / 12-005 / 16-001 整页 | **out of scope** |

本页关闭 `BLOCK-13-004-08` 的 **Host-internal same-command 内容写** 半边，并关闭 `BLOCK-13-004-02` 剩余 **assert+touch** 半边与 `BLOCK-13-004-03` 的 **写路径 checkpoint bind** 半边（LOCK 已 capture+CAS，本刀写前不得跳过 LOCK）。不关 Host commit command、不关 secret-scan 写闸、不关 Grant、不关 `checkpointRef` 整页 ready。必须调用已验收 `preflight_held_capture_then_stage` 与 `stored_text`。禁止改 LOCK / SCAN / STAGE / HOLD 四函数体 / PAIR。本文件不得出现 `assert_active`。

**为什么能冻 / 最小设计纠偏：** leftover 曾把「内容写 / atomic replace」整块 forbidden，因为当时还没有 same-command Write walk + capture + CAS。GATE 已拆读触点；PATH 已拆 Write `assert_path`；LOCK 已拆 capture+fingerprint CAS。剩余可独立观察的 Host-execute 是：**磁盘 bytes 变成 proposal text**。本刀不是 public commit：无新 command、不挂 `lib.rs`、不读 secret-scan receipt、不 mint Grant。12-005 leftover 把 assert+touch 的产品写在 13 的 Host write 原语上，而不是 005-E。

**为什么不是 LOCK wrap：** LOCK 合法十一键成功时目标 bytes **不变**。本刀十二键成功时目标 bytes **全等** `stored_text`。LOCK 十一键对本刀非法。本刀合法十二键对 LOCK 非法。

**为什么不是 NEXT wrap：** NEXT 加下一份 001-K 行且磁盘不变。本刀不调用 `materialize_result_snapshot`。NEXT 十二键（`resultIdempotencyKey`）对本刀非法。

**为什么不是 005-E：** LOCK/PAIR 内有真实 Write walk + 读盘；本刀还有真实写盘。lease 失败走 LOCK 原样码，写文件次数=0。

**为什么不是 FilePort.commitPatch / 新 command：** 不改 `lib.rs` / `COMMAND_NAMES`。accepted 仍 42/13。

**为什么仍不是 `checkpointRef` ready：** 用的是 process-private 001-K capture 行。16-001 整页与 durable blob 仍开。

## 1. 功能与目标

新文件 `patch_swap.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
apply_held_text_atomically(proposals, leases, snapshots, proposal_authority, lease_authority, checkpoint_authority, grant, now_ms, payload)
→ 根十二键
→ preflight_held_capture_then_stage(SCAN 十一键子集)
→ stored_text(proposal_id)
→ assert_path(Write, Existing) 一次（不得 assert_active）
→ 同目录 tempfile 写入 text → fsync → rename 覆盖目标
→ 五键 fact
```

根闭集十二键：SCAN/LOCK 十一键 + `writeIdempotencyKey`。

- SCAN 十一键维界同 LOCK / SCAN。grant / now_ms 是函数参数
- `writeIdempotencyKey` leftover 钉 ITEM-13 Host safe-ASCII `1..256`。必须 ≠ `idempotencyKey`（SCAN 那把）。本刀 **不** persist 该 key，不建写幂等表
- extra `resultIdempotencyKey` / `text` / `bytes` / `kind` / `execute` / `touch` / `commit` / `grant` / `content` / `patch` → `PATCH_INVALID`
- LOCK/SCAN 十一键对本刀非法（缺 `writeIdempotencyKey`）
- NEXT 十二键对本刀非法（多 `resultIdempotencyKey`）
- LOCK 错误原样；此时 **不得** `stored_text`、**不得** `assert_path`、写文件次数=0
- `stored_text` 错误原样（`PATCH_PROPOSAL_REVOKED` 等）；写文件次数=0
- `assert_path` 错误原样；写文件次数=0
- 禁止本文件 `assert_active` / `capture_from_path` / `stage_proposal` / `materialize_result_snapshot`
- 禁止改 LOCK / SCAN / STAGE / HOLD 四函数体 / PAIR / `lib.rs`
- 禁止新 command / 改 42/13
- 成功：目标文件 bytes **全等** stored_text（含空 text）；写文件次数=1（覆盖目标一次）；同目录 canary 不变
- atomic replace：tempfile 必须与目标 **同一目录**；`write` + `sync_all` + `rename`；失败必须 `write=0` 且目标 bytes 仍是 LOCK 前内容；error / fact **不得**含绝对路径 / text
- 成功五键闭集：`schemaVersion=1`、`snapshotVersion="held-text-write-v1"`、`proposalRef` 回显 inspect ref、`snapshotRef` 回显 LOCK/STAGE 所用 capture ref、`status="written"`
- 只覆盖 PAIR/SCAN 的 Existing `file`。`absent-leaf` 不在本刀（SCAN 已拒）

### 1.2 非目标

`FilePort.commitPatch`；新 command；secret-scan 写闸；Grant；durable queue；16-001 整页 `checkpointRef` ready；13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`patch_proposal.rs`、`sandbox.rs`、`root_guard.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`patch_preflight.rs`、`patch_scan.rs`、`staged_patch.rs`、`patch_lock.rs`、`patch_swap.rs`。TempWorkspace：pid + nanos + **atomic seq**。COMMAND_NAMES 保持 42。

legal-min：磁盘旧 bytes 与 HOLD `baseFingerprint` 一致，HOLD text 与旧 bytes **不同**；成功后磁盘 == text。mismatch：HOLD fingerprint ≠ 磁盘，走 LOCK `PATCH_ASSERT_MISMATCH`，磁盘不变。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-SWAP.md
crates/prologue-host-tauri/src/patch_swap.rs
crates/prologue-host-tauri/tests/item_13_patch_swap.rs
packages/sdk/test/fixtures/item-13/patch-swap.v1.json
```

禁止改 LOCK / SCAN / STAGE / HOLD 四函数体 / PAIR / `lib.rs` / `files.rs` / `sandbox.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / 42/13 / roadmap。若 rustfmt 改了禁止文件，必须 `git checkout --` 还原。禁止占用 `FX-ITEM-13-001`～`029` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-030`。

与 MARK/WALK 正交：二者不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-036

**Surface：** `crates/prologue-host-tauri/src/patch_swap.rs#apply_held_text_atomically`。无 JS export。无 Tauri command。

**输入 / 输出：** SCAN 十一键 + `writeIdempotencyKey` → 五键 `{schemaVersion:1, snapshotVersion:"held-text-write-v1", proposalRef, snapshotRef, status:"written"}` 或 LOCK/`stored_text`/`assert_path` 原样码。必须调用 `preflight_held_capture_then_stage` 与 `stored_text`。成功路径目标 bytes 全等 stored_text。

**稳定错误：** `PATCH_INVALID`、以及 LOCK / HOLD / PATH 原样码（`PATCH_ASSERT_MISMATCH` / `PATCH_PROPOSAL_REVOKED` / `SANDBOX_*` / `PATH_*`）。禁止发明 `PATCH_SWAP_INVALID`。

**Mock：** `FX-ITEM-13-030` + Rust `item_13_patch_swap`。不要冻 13-004 / 12-005 / 16-001。不要占用 `FX-ITEM-13-005`。本刀不是 `checkpointRef` ready，不是 secret-scan 写闸。

**版本：** `1`。跳过 LOCK / 新 command / 标 004 ready / 把本刀当 `FilePort.commitPatch` 为 breaking。

## 6. 行为

有内容写：成功路径目标文件 UTF-8 bytes 全等 proposal text。N/A：网络、secret、Grant、Host journal。无 `Date`。无新 mutex。本文件不得 `assert_active`。error / fact 无绝对路径 / text。restart 后 001-K / HOLD 仍 process-private（既有）。

## 7. 验收

至少：legal-min 旧磁盘 ≠ text → 成功 `status=written` 且磁盘 == text 且 canary 不变；mismatch fingerprint → `PATCH_ASSERT_MISMATCH` 且磁盘不变；revoked → `PATCH_PROPOSAL_REVOKED` 且磁盘不变；extra `bytes`/`resultIdempotencyKey` → `PATCH_INVALID` 且磁盘不变；LOCK 十一键（缺 `writeIdempotencyKey`）→ `PATCH_INVALID`；NEXT 十二键非法；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_swap`。源码必须含 `preflight_held_capture_then_stage` 与 `stored_text` 与 `rename`。源码不得含 `assert_active` / `materialize_result_snapshot` / `stage_proposal(`。error 无绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_swap --test item_13_patch_lock --test item_13_patch_proposal -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

cwd 若 workspace 不在仓库根，用 `crates/prologue-host-tauri` 跑 focused cargo test。

**执行结果：** focused Rust 10/10；LOCK 回归 6/6；HOLD/proposal 回归 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_swap`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/1`（P2 later）。

### Definition of Done

- [x] LOCK 然后 stored_text 然后 atomic replace；成功磁盘 == text
- [x] 不是 `005-E` / `004-C` / 新 command / FilePort.commitPatch；不改 42/13
- [x] 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要新 command / 跳过 LOCK / secret-scan 当本刀写闸 / 把 13-004 标 ready / 改 LOCK 函数体时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-004 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。P2 later。禁止 `004-C` / `005-E`。
