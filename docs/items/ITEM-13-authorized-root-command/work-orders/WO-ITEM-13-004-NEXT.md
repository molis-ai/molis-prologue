# WO-ITEM-13-004-NEXT SCAN capture 然后 RESULT 注入下一份 snapshot（零盘写）

> 本页是 ACT-ITEM-13-004 的 **004-NEXT** 唯一开工入口。实现者只读本页、CTR-ITEM-13-027、已验收 [`004-SCAN`](./WO-ITEM-13-004-SCAN.md)、已验收 [`004-RESULT`](./WO-ITEM-13-004-RESULT.md)。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `preflight_held_capture`，立刻 `materialize_result_snapshot`。**不是** atomic replace。**不是** 盘写。**不是** `005-E`。**不是** LOCK。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`NEXT`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-NEXT` / `CTR-ITEM-13-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 8/8；SCAN 6/6；RESULT 15/15；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `preflight_held_capture_then_result`：SCAN → RESULT。**不覆盖** atomic replace、LOCK/STAGE、`004-C`、`005-E`、004 整页 |
| 已完成前置 | `004-SCAN` / `004-RESULT` `done`。**不**等 LOCK / 12-005 整页 |
| 直接后继 | leftover 内容写 / atomic replace 仍 forbidden。13-004 整页仍 blocked。本刀 **不是** `checkpointRef` ready |
| 迁移分类 | `适配复用` SCAN + RESULT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` SCAN capture + RESULT inject | **closed**（本刀组合） |
| `02` atomic replace / LOCK / 二次 `assert_active` / 复制 SCAN/RESULT 函数体 | **out of scope** |
| `03` 13-004 / 12-005 / 16-001 整页 | **out of scope** |

本页关闭 `BLOCK-13-004-09` 的 **capture 后再 replace-text-v1 内存注入** 半边。SCAN 不 inject。RESULT 不 capture/lease。本刀先 capture 再注入下一份 001-K 行。必须调用 `preflight_held_capture` 与 `materialize_result_snapshot`。本文件不得出现 `assert_active`。`resultIdempotencyKey` leftover 钉 ITEM-13 Host safe-ASCII，且必须与 SCAN `idempotencyKey` 不同（否则走 001-K 既有 conflict）。

**为什么能冻：** RESULT 已能把 `patch.text` 注入下一份 snapshot。SCAN 已能 capture 当前磁盘。合在一起：base snapshot + next snapshot，磁盘 bytes 仍是旧内容。

**为什么不是 LOCK：** LOCK 做 STAGE CAS，不加 next 行。本刀加 next 行，`bytesHash == textHash`。

**为什么不是 atomic replace：** 零盘写。源码不得 `fs::write` / `rename`。

## 1. 功能与目标

新文件 `patch_next.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
preflight_held_capture_then_result(...)
→ 根十二键
→ preflight_held_capture(SCAN 十一键子集)
→ materialize_result_snapshot({schemaVersion:1, proposalRef, snapshotRef: capture.ref, idempotencyKey: resultIdempotencyKey})
→ RESULT 九键 snapshot（next）
```

根闭集十二键：SCAN 十一键 + `resultIdempotencyKey`。

- SCAN 十一键维界同 SCAN
- `resultIdempotencyKey` leftover 钉 ITEM-13 Host safe-ASCII `1..256`。必须 ≠ `idempotencyKey`，否则 001-K `CHECKPOINT_IDEMPOTENCY_CONFLICT` 原样
- extra `text` / `bytes` / `kind` / `execute` / `touch` / `stage` → `PATCH_INVALID`
- SCAN 十一键对本刀非法（缺 `resultIdempotencyKey`）
- SCAN 错误原样；此时不得 RESULT
- RESULT 错误原样
- 禁止本文件 `assert_active` / `assert_path(` / `capture_from_path` / `stage_proposal` / 直接 `stored_text`
- 禁止改 SCAN / RESULT / HOLD 四函数体
- 禁止 `lib.rs` / 新 command
- 写磁盘次数=0
- 成功：next 九键 snapshot；`bytesHash == proposal.textHash`；base snapshot 仍可 inspect；目标文件 bytes 仍是 capture 前内容

### 1.2 非目标

atomic replace；LOCK/STAGE；`004-C`；`005-E`；16-001 / 13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`patch_proposal.rs`、`sandbox.rs`、`root_guard.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`patch_preflight.rs`、`patch_scan.rs`、`patch_result_snapshot.rs`、`patch_next.rs`。不得 `#[path]` `staged_patch.rs`。TempWorkspace：pid + nanos + **atomic seq**。COMMAND_NAMES 保持 42。

legal-min：磁盘 `hello`，HOLD text=`next` 且 `baseFingerprint=sha256(hello)`。成功后磁盘仍 `hello`；next snapshot hash=`sha256(next)`。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-NEXT.md
crates/prologue-host-tauri/src/patch_next.rs
crates/prologue-host-tauri/tests/item_13_patch_next.rs
packages/sdk/test/fixtures/item-13/patch-next.v1.json
```

禁止改 SCAN / RESULT / HOLD / STAGE / `lib.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`020`。fixture `FX-ITEM-13-021`。禁止 rustfmt 非 allowlist 文件。

与 LOCK 正交：LOCK 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-027

**Surface：** `crates/prologue-host-tauri/src/patch_next.rs#preflight_held_capture_then_result`。无 JS export。无 Tauri command。

**输入 / 输出：** SCAN 十一键 + `resultIdempotencyKey` → 001-K 九键 next snapshot 或 SCAN/RESULT 原样码。必须调用 `preflight_held_capture` 与 `materialize_result_snapshot`。

**Mock：** `FX-ITEM-13-021` + Rust `item_13_patch_next`。不要冻 13-004 / 16-001。

## 6. 行为

N/A：盘写、网络、secret。无 `Date`。原文件不变。base + next 两行；restart 后二者 NOT_FOUND。

## 7. 验收

至少：legal-min → next snapshot `bytesHash=sha256(text)` 且 base 仍在且磁盘 bytes 不变；SCAN 十一键非法；revoked → `PATCH_PROPOSAL_REVOKED` 且 001-K 不加行；extra `bytes`/`kind` → `PATCH_INVALID`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_next`。源码必须含 `preflight_held_capture` 与 `materialize_result_snapshot`。源码不得含 `assert_active` / `stage_proposal` / `fs::write`。error 无 text / 绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_next --test item_13_patch_scan --test item_13_patch_result_snapshot -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**实现结果：** focused Rust 8/8；SCAN 回归 6/6；RESULT 回归 15/15；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_next`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] SCAN 然后 RESULT；两行 snapshot；零盘写
- [x] 不是 `005-E` / `004-C` / atomic replace；不改 42/13
- [x] 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 atomic replace / 改 SCAN/RESULT 函数体 / 标 13-004 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
