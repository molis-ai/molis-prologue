# WO-ITEM-13-004-SCAN held proposal 然后 PAIR Write+CAPTURE（零内容写）

> 本页是 ACT-ITEM-13-004 的 **004-SCAN** 唯一开工入口。实现者只读本页、CTR-ITEM-13-024、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md) inspect、已验收 [`004-PAIR`](./WO-ITEM-13-004-PAIR.md)。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 inspect HOLD 且 `held`，立刻调用 `preflight_capture_with_write_lease`。**不是** atomic replace。**不是** 内容写。**不是** `005-E`。**不是** 二次 `assert_active`。**不是** STAGE/RESULT。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`SCAN`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-SCAN` / `CTR-ITEM-13-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 6/6；PAIR 7/7；HOLD 9/9；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `preflight_held_capture`：inspect HOLD held → PAIR。**不覆盖** atomic replace、`absent-leaf`、STAGE/RESULT、`004-C`、`005-E`、004 整页 |
| 已完成前置 | `004-HOLD` / `004-PAIR` `done`。**不**等 MATCH / 12-005 整页 |
| 直接后继 | leftover 内容写 / atomic replace 仍 forbidden。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` HOLD inspect + PAIR；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` HOLD inspect held + PAIR | **closed**（本刀组合） |
| `02` atomic replace / 二次 `assert_active` / 复制 PAIR 函数体 | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 `BLOCK-13-004-02` 的 **held 后再 Write 路径+CAPTURE** 半边（零内容写）。必须调用已验收 `preflight_capture_with_write_lease`，不得复制 PAIR 函数体，不得再调 `assert_active`。禁止改 PAIR / HOLD / PATH 函数体。

**为什么能冻：** PAIR 不看 proposal。HELD 不 capture。本刀要求 held 后才 PAIR。revoked → `PATCH_PROPOSAL_REVOKED` 且 001-K 不加行。PAIR 十键对本刀非法。

**为什么不是 005-E：** PAIR 内有真实 Write walk + 读盘。

**为什么不是二次 assert_active：** 只调用 PAIR；PAIR 内部一次 `assert_active`。本文件不得出现 `assert_active`。

## 1. 功能与目标

新文件 `patch_scan.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
preflight_held_capture(proposals, leases, snapshots, proposal_authority, lease_authority, checkpoint_authority, grant, now_ms, payload)
→ 根十一键
→ inspect HOLD {schemaVersion:1, ref: proposalRef}
→ status 必须 held
→ 抽出 PAIR 十键
→ preflight_capture_with_write_lease(...)
→ CAPTURE 九键 snapshot
```

根闭集十一键：GATE/PAIR 十键 + `proposalRef`。

- PAIR 十键维界同 PAIR / GATE
- `proposalRef`：`{kind:"patch-proposal",id,revision}`；id 以 `proposal:` 开头；revision=`1`
- extra `kind` / `text` / `bytes` / `path` / `execute` / `touch` / `commit` → `PATCH_INVALID`
- PAIR 十键对本刀非法（缺 `proposalRef`）
- inspect 错误原样；`status != "held"` → `PATCH_PROPOSAL_REVOKED`；此时 **不得**调用 PAIR
- PAIR 错误原样
- 禁止本文件 `assert_active` / `assert_path` / `capture_from_path` / `stored_text` / `stage_proposal`
- 禁止改 `patch_preflight.rs` / `patch_proposal.rs`
- 禁止 `lib.rs` / 新 command
- 写文件次数=0
- 成功九键同 CAPTURE snapshot

### 1.2 非目标

atomic replace；PATH `absent-leaf`；STAGE/RESULT；MATCH；`004-C`；`005-E`；13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`patch_proposal.rs`、`sandbox.rs`、`root_guard.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`patch_preflight.rs`、`patch_scan.rs`。先 HOLD apply，再真实文件 + lease，再 SCAN。TempWorkspace：pid + nanos + **atomic seq**。COMMAND_NAMES 保持 42。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-SCAN.md
crates/prologue-host-tauri/src/patch_scan.rs
crates/prologue-host-tauri/tests/item_13_patch_scan.rs
packages/sdk/test/fixtures/item-13/patch-scan.v1.json
```

禁止改 `lib.rs` / PAIR / PATH / HOLD / GATE / CAPTURE / sandbox / root_guard / MATCH 产品 / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`017`。fixture `FX-ITEM-13-018`。禁止 rustfmt 非 allowlist 文件。

与 MATCH 正交：MATCH 不读盘、不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-024

**Surface：** `crates/prologue-host-tauri/src/patch_scan.rs#preflight_held_capture`。无 JS export。无 Tauri command。

**输入 / 输出：** PAIR 十键 + `proposalRef` → CAPTURE 九键或 `PATCH_*` / PAIR 原样码。必须调用 `preflight_capture_with_write_lease`。

**Mock：** `FX-ITEM-13-018` + Rust `item_13_patch_scan`。不要冻 13-004 / 12-005。

## 6. 行为

N/A：内容写、网络、secret。无 `Date`。目标 bytes 不变。revoked 不加 snapshot 行。

## 7. 验收

至少：legal-min held + Write grant → snapshot ready 且 bytes 不变；revoked → `PATCH_PROPOSAL_REVOKED` 且 001-K 不加行且源码失败路径在 PAIR 调用之前；missing proposal → `PATCH_PROPOSAL_NOT_FOUND`；PAIR 十键非法；extra `kind`/`bytes` → `PATCH_INVALID`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_scan`。源码必须含 `.inspect(` 与 `preflight_capture_with_write_lease`。源码不得含 `assert_active` / `assert_path(` / `capture_from_path` / `stored_text`。error 无绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_scan --test item_13_patch_preflight --test item_13_patch_proposal -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 6/6；PAIR 回归 7/7；HOLD 回归 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_scan`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] inspect HOLD held 然后调用 PAIR；revoked capture=0；零内容写
- [x] 不是 `005-E` / `004-C` / atomic replace / 二次 `assert_active`；不改 42/13
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 atomic replace / 二次 `assert_active` / 改 PAIR 函数体 / 标 13-004 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
