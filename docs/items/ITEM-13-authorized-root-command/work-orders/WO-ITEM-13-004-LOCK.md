# WO-ITEM-13-004-LOCK SCAN capture 然后 STAGE fingerprint CAS（零内容写）

> 本页是 ACT-ITEM-13-004 的 **004-LOCK** 唯一开工入口。实现者只读本页、CTR-ITEM-13-026、已验收 [`004-SCAN`](./WO-ITEM-13-004-SCAN.md)、已验收 [`004-STAGE`](./WO-ITEM-13-004-STAGE.md)。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `preflight_held_capture`，立刻 `stage_proposal`（`baseFingerprint == bytesHash`）。**不是** atomic replace。**不是** 内容写。**不是** `005-E`。**不是** 二次 `assert_active`。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`LOCK`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-LOCK` / `CTR-ITEM-13-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 6/6；SCAN 6/6；STAGE 12/12；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `preflight_held_capture_then_stage`：SCAN → STAGE。**不覆盖** atomic replace、RESULT、`004-C`、`005-E`、004 整页 |
| 已完成前置 | `004-SCAN` / `004-STAGE` `done`。**不**等 NEXT / 12-005 整页 |
| 直接后继 | leftover 内容写 / atomic replace 仍 forbidden。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` SCAN + STAGE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` SCAN capture + STAGE inspect CAS | **closed**（本刀组合） |
| `02` atomic replace / RESULT / 二次 `assert_active` / 复制 SCAN/STAGE 函数体 | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 `BLOCK-13-004-09` 的 **capture 后再 next-content identity bind** 半边。SCAN 不比对磁盘 hash；STAGE 不 capture。本刀先 capture 再 CAS。必须调用 `preflight_held_capture` 与 `stage_proposal`，不得复制二者函数体。本文件不得出现 `assert_active`。

**为什么能冻：** X-08 要求 mutation 前 capture/bind。SCAN 已 capture。STAGE 已能比对 `proposal.baseFingerprint == snapshot.bytesHash`。合在一次调用内：capture 成功后若 fingerprint 不配，返回 `PATCH_ASSERT_MISMATCH`，snapshot 行可保留（真实磁盘 checkpoint），内容写仍为 0。

**为什么不是 005-E：** SCAN/PAIR 内有真实 Write walk + 读盘。

**为什么不是 SCAN 再包一层：** SCAN 合法十一键在磁盘 hash 不等于 `baseFingerprint` 时仍 capture 成功。本刀该输入必须失败。独立可观察。

## 1. 功能与目标

新文件 `patch_lock.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
preflight_held_capture_then_stage(proposals, leases, snapshots, proposal_authority, lease_authority, checkpoint_authority, grant, now_ms, payload)
→ SCAN 十一键
→ preflight_held_capture(...) → CAPTURE 九键
→ stage_proposal(..., {schemaVersion:1, proposalRef, snapshotRef: capture.ref, idempotencyKey})
→ STAGE 八键 fact
```

根闭集十一键同 SCAN。

- SCAN 维界原样。grant / now_ms 是函数参数
- extra `resultIdempotencyKey` / `text` / `bytes` / `kind` / `execute` / `touch` → `PATCH_INVALID`
- NEXT 十二键对本刀非法
- SCAN 错误原样；此时不得 STAGE
- STAGE 错误原样（含 `PATCH_ASSERT_MISMATCH`）
- 禁止本文件 `assert_active` / `assert_path(` / `capture_from_path` / `stored_text` / `materialize_result_snapshot`
- 禁止改 SCAN / STAGE 函数体
- 禁止 `lib.rs` / 新 command
- 写文件次数=0
- 成功：STAGE 八键 fact；001-K 仍有 capture 行（`bytesHash == proposal.baseFingerprint`）；目标 bytes 不变

fingerprint 不配：STAGE 失败，capture 行可以已存在（测试：mismatch 时 `row_count>=1` 且错误码 `PATCH_ASSERT_MISMATCH`，bytes 不变）。这不是内容写。

### 1.2 非目标

atomic replace；RESULT inject；NEXT；`004-C`；`005-E`；13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`patch_proposal.rs`、`sandbox.rs`、`root_guard.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`patch_preflight.rs`、`patch_scan.rs`、`staged_patch.rs`、`patch_lock.rs`。TempWorkspace：pid + nanos + **atomic seq**。COMMAND_NAMES 保持 42。

legal-min：HOLD `baseFingerprint = sha256(disk bytes)`。mismatch：HOLD 用其它 fingerprint，磁盘写不同 bytes。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-LOCK.md
crates/prologue-host-tauri/src/patch_lock.rs
crates/prologue-host-tauri/tests/item_13_patch_lock.rs
packages/sdk/test/fixtures/item-13/patch-lock.v1.json
```

禁止改 SCAN / STAGE / PAIR / HOLD / `lib.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`019`。fixture `FX-ITEM-13-020`。禁止 rustfmt 非 allowlist 文件。

与 NEXT 正交：NEXT 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-026

**Surface：** `crates/prologue-host-tauri/src/patch_lock.rs#preflight_held_capture_then_stage`。无 JS export。无 Tauri command。

**输入 / 输出：** SCAN 十一键 → STAGE 八键 fact 或 SCAN/STAGE 原样码。必须调用 `preflight_held_capture` 与 `stage_proposal`。

**Mock：** `FX-ITEM-13-020` + Rust `item_13_patch_lock`。不要冻 13-004 / 12-005。

## 6. 行为

N/A：内容写、网络、secret。无 `Date`。目标 bytes 不变。mismatch 时 capture 行可保留。

## 7. 验收

至少：legal-min → STAGE fact 且 `baseFingerprint == snapshot.bytesHash` 且 `nextFingerprint=textHash` 且 bytes 不变；mismatch HOLD fingerprint ≠ disk → `PATCH_ASSERT_MISMATCH` 且 bytes 不变；revoked → `PATCH_PROPOSAL_REVOKED` 且 001-K 不加行；extra `resultIdempotencyKey`/`bytes` → `PATCH_INVALID`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_lock`。源码必须含 `preflight_held_capture` 与 `stage_proposal`。源码不得含 `assert_active` / `stored_text` / `materialize_result_snapshot`。error 无绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_lock --test item_13_patch_scan --test item_13_staged_patch -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 6/6；SCAN 回归 6/6；STAGE 回归 12/12；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_lock`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] SCAN 然后 STAGE；mismatch 不写内容；零内容写
- [x] 不是 `005-E` / `004-C` / atomic replace；不改 42/13
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 atomic replace / 改 SCAN/STAGE 函数体 / 标 13-004 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
