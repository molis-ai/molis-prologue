# WO-ITEM-13-004-GATE same-command lease `assert_active` 然后 CAPTURE（零写）

> 本页是 ACT-ITEM-13-004 的 **004-GATE** 唯一开工入口。实现者只读本页、CTR-ITEM-13-018、已验收 [`12-005-C`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-C.md) `assert_active`、已验收 [`16-001-CAPTURE`](../../ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-CAPTURE.md)。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `SandboxLeaseState.assert_active`，立刻 `capture_from_path`。**不是** `005-E` 零 touch 再 assert。**不是** `004-C`。**不是** atomic replace。**不是** 新 Tauri command。**不得把 13-004 / 12-005 / 16-001 / 10-003 整页标 ready。** 字母名是 **`GATE`**。不得用 `C` / `E` / `Z`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-GATE` / `CTR-ITEM-13-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 6/6 + CAPTURE 7/7；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `capture_with_lease`：assert_active → CAPTURE。**不覆盖** atomic replace、`FilePort.commitPatch`、`005-E`、004 整页 |
| 已完成前置 | `12-005-C` / `005-D` 接线 / `16-001-CAPTURE` `done`。**不**等 12-005 整页 / OS sandbox-exec |
| 直接后继 | leftover write touch / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` 005-C `assert_active` + 16-001-CAPTURE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-C `assert_active` + CAPTURE 读盘 | **closed**（本刀组合） |
| `02` atomic replace / `005-E` 零 touch / 新 command | **out of scope** |
| `03` 13-004 / 12-005 整页 ready | **out of scope** |

本页关闭 `BLOCK-13-004-02` 的 **same-command lease assert + 读触点** 半边（零写）。不关 `BLOCK-13-004-08` atomic replace。禁止 `005-E`：必须在 assert 成功后立刻读盘；lease 失败则读盘=0、apply=0。

**为什么不是 005-E：** 005-E 是「同一 command 内复验 N 次、仍 0 touch」。本刀有真实 no-follow 读。CAPTURE 无 lease 仍可读盘；本刀无 active lease 必须失败。二者独立可观察。

**为什么不是 004-C：** 不是 Domain 信封。

## 1. 功能与目标

新文件 `patch_lease_capture.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
capture_with_lease(leases, snapshots, lease_authority, checkpoint_authority, grant, now_ms, payload)
→ 根十键
→ SandboxLeaseState.assert_active(leaseId, root id/revision, mode, digest, now_ms)
→ capture_from_path(snapshots, checkpoint_authority, grant, 七键 CAPTURE 子集)
```

根闭集十键：CAPTURE 七键 + `leaseRef` + `mode` + `expectedCapabilityDigest`。

- CAPTURE 七键维界同 `WO-ITEM-16-001-CAPTURE`
- `leaseRef`：`{kind:"sandbox-lease",id,revision}`；id UTF-8 1..256 无 NUL；revision 1..2147483647 非 `-0`
- `mode`：非空 string，原样交给 `assert_active`（005-C 已收 `workspace_write` 等）
- `expectedCapabilityDigest`：`sha256:`+64 小写 hex 原样
- `now_ms` 是函数参数，不进 JSON
- extra `execute` / `path` / `commit` / `touch` / `queue` / `grant` / `bytes` → `PATCH_INVALID`
- `assert_active` 错误 **原样**返回其 `SANDBOX_*` code；此时不得读盘、不得 `apply`
- CAPTURE 错误原样
- 禁止本文件出现第二次 `assert_active` 循环
- 禁止 `lib.rs` / 新 command / 改 `sandbox.rs` / `checkpoint_capture.rs` / `checkpoint.rs` / `root_guard.rs`
- 写文件次数=0（CAPTURE 后原文件 bytes 不变）
- CAPTURE 七键对本刀非法。本刀十键对 CAPTURE 非法

### 1.2 非目标

atomic replace；`commitPatch`；`005-E`；OS `sandbox-exec`；13-004 整页 ready。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-GATE.md
crates/prologue-host-tauri/src/patch_lease_capture.rs
crates/prologue-host-tauri/tests/item_13_patch_lease_capture.rs
packages/sdk/test/fixtures/item-13/patch-lease-capture.v1.json
```

禁止改 `sandbox.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / `files.rs` / `lib.rs` / `patch_proposal.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`011`。fixture `FX-ITEM-13-012`。

测试 `#[path]`：`sandbox.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`root_guard.rs`、`patch_lease_capture.rs`。先 `SandboxLeaseState.apply` 出 lease，再 GATE。无 lease / revoked / mismatch 必须失败且 apply 行数不变。有 active lease 的 legal-min 走 CAPTURE 成功路径。

## 5. Contract

### CTR-ITEM-13-018

**Surface：** `crates/prologue-host-tauri/src/patch_lease_capture.rs#capture_with_lease`。无 JS export。无 Tauri command。

**输入 / 输出：** closed 十键 + grant + now_ms → CAPTURE 九键 snapshot 或 `SANDBOX_*` / CAPTURE / `PATCH_INVALID`。

**Mock：** `FX-ITEM-13-012` + Rust `item_13_patch_lease_capture`。不要冻 13-004 / 12-005。

## 7. 验收

至少：legal-min 有 lease → snapshot ready；missing-lease → `SANDBOX_LEASE_NOT_FOUND` 且无新 snapshot；revoked → `SANDBOX_LEASE_REVOKED`；digest mismatch → `SANDBOX_ASSERT_MISMATCH`；extra `bytes`/`path` → `PATCH_INVALID`；CAPTURE 七键对本刀非法；写计数 0；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_lease_capture`。源码必须含 `assert_active` 与 `capture_from_path`。源码不得在 assert 失败后再 `read(` / `apply(`。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_lease_capture --test item_16_checkpoint_capture -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 6/6；`item_16_checkpoint_capture` 7/7；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_lease_capture`；`ARCHITECTURE_VALID`。

### Definition of Done

- [x] 同一函数 assert_active 然后 CAPTURE；lease 失败读盘=0
- [x] 不是 `005-E` / `004-C`；零写；不改 42/13
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 atomic replace / `005-E` / 新 command / 标 13-004 ready 时停止。页首 `ready/done`。整页保持 blocked。
