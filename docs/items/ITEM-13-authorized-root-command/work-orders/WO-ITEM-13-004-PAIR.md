# WO-ITEM-13-004-PAIR same-command Write `assert_path` 然后 CAPTURE（零内容写）

> 本页是 ACT-ITEM-13-004 的 **004-PAIR** 唯一开工入口。实现者只读本页、CTR-ITEM-13-022、已验收 [`004-GATE`](./WO-ITEM-13-004-GATE.md)、已验收 [`004-PATH`](./WO-ITEM-13-004-PATH.md) Write `assert_path`、已验收 [`16-001-CAPTURE`](../../ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-CAPTURE.md)。这是一份可独立观察的 **Host-internal 组合**：同一函数内一次 `assert_active`，立刻 Write `assert_path(Existing)`，立刻 `capture_from_path`。**不是** atomic replace。**不是** 内容写。**不是** `005-E`。**不是** GATE 再包一层。**不是** GATE+STAGE+RESULT。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`PAIR`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-PAIR` / `CTR-ITEM-13-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 7/7；GATE 6/6；PATH 9/9；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `preflight_capture_with_write_lease`：assert_active → Write Existing `assert_path` → CAPTURE。**不覆盖** atomic replace、PATH `absent-leaf`、STAGE/RESULT、`004-C`、`005-E`、004 整页 |
| 已完成前置 | `004-GATE` / `004-PATH` / `16-001-CAPTURE` `done`。**不**等 12-005 整页 |
| 直接后继 | leftover 内容写 / atomic replace 仍 forbidden。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` PATH Write `assert_path` + GATE CAPTURE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` PATH Write Existing + GATE CAPTURE | **closed**（本刀组合） |
| `02` atomic replace / 内容写 / `005-E` / 二次 `assert_active` | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 `BLOCK-13-004-02` 的 **same-command Write 路径后再读盘 capture** 半边（零内容写）。不关 `BLOCK-13-004-08`。禁止调用 `assert_write_path_with_lease` / `capture_with_lease`（二者各自含 `assert_active`；本刀只许一次 `assert_active`）。禁止二次 `assert_active`。

**为什么能冻：** GATE 可读盘但不先查 Write。PATH 查 Write 但不读盘。本刀一次 lease 后先 Write walk、再 CAPTURE。只读 grant：GATE 能成功，本刀在 capture 前 `ROOT_GRANT_REQUIRED` 且 001-K 不加行。

**为什么不是 005-E：** 真实 Write walk + 真实 no-follow 读。

**为什么不是 atomic replace：** 文件 bytes 不变。源码不得 `fs::write` / `rename` / `OpenOptions` write。

## 1. 功能与目标

新文件 `patch_preflight.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
preflight_capture_with_write_lease(leases, snapshots, lease_authority, checkpoint_authority, grant, now_ms, payload)
→ GATE 十键
→ assert_active
→ assert_path(Write, Existing, relativeSegments, targetFingerprint)
→ capture_from_path(CAPTURE 七键子集)
→ CAPTURE 九键 snapshot
```

根闭集十键同 GATE：`{schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey, leaseRef, mode, expectedCapabilityDigest}`。

- 维界同 GATE / CAPTURE。`now_ms` / grant 是函数参数
- extra `kind` / `text` / `bytes` / `path` / `execute` / `touch` / `commit` / `proposalRef` → `PATCH_INVALID`
- PATH 九键对本刀非法（缺 `checkpointId`/`pathRef`）
- `assert_active` 错误原样；此时不得 `assert_path`、不得 capture
- Write `assert_path` 错误原样；此时不得 capture / apply
- CAPTURE 错误原样
- GuardedPath.kind 必须是 File，否则 `PATH_UNSUPPORTED_TYPE`，capture=0
- 禁止本文件第二次 `assert_active`
- 禁止 `capture_with_lease` / `assert_write_path_with_lease` / `stored_text` / `stage_proposal`
- 禁止 `lib.rs` / 新 command / 改 GATE/PATH/CAPTURE/sandbox/root_guard 产品
- 写文件次数=0
- 成功输出同 CAPTURE 九键 snapshot

### 1.2 非目标

atomic replace；PATH `absent-leaf`；STAGE/RESULT；`004-C`；`005-E`；13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`sandbox.rs`、`root_guard.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`patch_preflight.rs`。不得 `#[path]` `patch_lease_capture.rs` / `patch_write_path.rs`。TempWorkspace 目录名必须含 pid + nanos + **atomic seq**（避免并行碰撞）。COMMAND_NAMES 保持 42。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-PAIR.md
crates/prologue-host-tauri/src/patch_preflight.rs
crates/prologue-host-tauri/tests/item_13_patch_preflight.rs
packages/sdk/test/fixtures/item-13/patch-preflight.v1.json
```

禁止改 `lib.rs` / `files.rs` / `sandbox.rs` / `root_guard.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / `patch_lease_capture.rs` / `patch_write_path.rs` / `patch_proposal.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`015`。fixture `FX-ITEM-13-016`。禁止 rustfmt 非 allowlist 文件。

## 5. Contract

### CTR-ITEM-13-022

**Surface：** `crates/prologue-host-tauri/src/patch_preflight.rs#preflight_capture_with_write_lease`。无 JS export。无 Tauri command。

**输入 / 输出：** GATE 十键 + grant + now_ms → CAPTURE 九键 snapshot 或 `SANDBOX_*` / `ROOT_*` / `PATH_*` / CAPTURE / `PATCH_INVALID`。

**Mock：** `FX-ITEM-13-016` + Rust `item_13_patch_preflight`。不要冻 13-004 / 12-005。

## 6. 行为

N/A：内容写、网络、secret。无 `Date`。目标 bytes 不变。capture 后原文件仍在。

## 7. 验收

至少：legal-min Write grant → snapshot ready 且文件 bytes 不变；missing-lease → `SANDBOX_LEASE_NOT_FOUND` 且 001-K 不加行；只读 grant → `ROOT_GRANT_REQUIRED` 且 001-K 不加行；PATH 九键非法；extra `kind`/`proposalRef`/`bytes` → `PATCH_INVALID`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_preflight`。源码必须含一次 `assert_active`、`RootCapability::Write`、`capture_from_path`。源码不得含 `capture_with_lease` / `assert_write_path_with_lease` / 第二次 `assert_active` / `fs::write` / `rename`。error 无绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_preflight --test item_13_patch_lease_capture --test item_13_patch_write_path -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 7/7；GATE 回归 6/6；PATH 回归 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_preflight`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] 一次 assert_active，再 Write Existing assert_path，再 CAPTURE；lease/Write 失败 capture=0；零内容写
- [x] 不是 `005-E` / `004-C` / atomic replace；不改 42/13
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 atomic replace / 二次 assert_active / `005-E` / 标 13-004 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
