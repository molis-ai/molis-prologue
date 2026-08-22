# WO-ITEM-13-004-HELD proposal `held` 然后 PATH Write `assert_path`（零内容写）

> 本页是 ACT-ITEM-13-004 的 **004-HELD** 唯一开工入口。实现者只读本页、CTR-ITEM-13-023、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md) inspect、已验收 [`004-PATH`](./WO-ITEM-13-004-PATH.md)。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `PatchProposalState.inspect` 且 `status=held`，立刻调用 `assert_write_path_with_lease`。**不是** atomic replace。**不是** 内容写。**不是** `005-E`。**不是** STAGE。**不是** RESULT。**不是** PAIR。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`HELD`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-HELD` / `CTR-ITEM-13-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 6/6；HOLD 9/9；PATH 9/9；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `assert_held_write_path`：inspect HOLD held → PATH。**不覆盖** atomic replace、CAPTURE、STAGE/RESULT、`004-C`、`005-E`、004 整页 |
| 已完成前置 | `004-HOLD` / `004-PATH` `done`。**不**等 PAIR / 12-005 整页 |
| 直接后继 | leftover 内容写 / atomic replace 仍 forbidden。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` HOLD inspect + PATH；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` HOLD inspect held + PATH | **closed**（本刀组合） |
| `02` atomic replace / CAPTURE / `005-E` / 改 PATH 函数体 | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 `BLOCK-13-004-09` 的 **held proposal 再 Write 路径** 半边（零内容写）。不关 Host commit、不关 `BLOCK-13-004-08`。必须调用已验收 `assert_write_path_with_lease`，不得复制 PATH 函数体。禁止改 PATH / HOLD 四函数体。

**为什么能冻：** PATH 不看 proposal。HOLD inspect 对 revoked 仍成功。本刀要求 held，revoked → `PATCH_PROPOSAL_REVOKED` 且不得调用 PATH。与 PATH 独立：PATH 九键对本刀非法。

**为什么不是 STAGE：** STAGE inspect 001-K 并比对 fingerprint。本刀不 inspect snapshot、不算 hash。

**为什么不是 005-E：** PATH 内有真实 Write walk。lease/path 失败走 PATH 原样码。

## 1. 功能与目标

新文件 `patch_held_path.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
assert_held_write_path(proposals, leases, proposal_authority, lease_authority, grant, now_ms, payload)
→ 根十键
→ inspect HOLD {schemaVersion:1, ref: proposalRef}
→ status 必须 held
→ 抽出 PATH 九键
→ assert_write_path_with_lease(...)
→ PATH 五键 fact
```

根闭集十键：PATH 九键 + `proposalRef`。

- PATH 九键维界同 PATH
- `proposalRef`：`{kind:"patch-proposal",id,revision}`；id 以 `proposal:` 开头；revision=`1`
- extra `text` / `bytes` / `checkpointId` / `pathRef` / `execute` / `touch` / `commit` → `PATCH_INVALID`
- PATH 九键对本刀非法（缺 `proposalRef`）
- inspect 错误原样 `PATCH_*`
- `status != "held"` → `PATCH_PROPOSAL_REVOKED`；此时 **不得**调用 PATH（不得 `assert_active` / `assert_path`）
- PATH 错误原样
- 禁止本文件直接 `assert_path` / `capture_from_path` / `.apply(` / `stored_text` / `stage_proposal`
- 禁止改 `patch_write_path.rs` / `patch_proposal.rs` 函数体
- 禁止 `lib.rs` / 新 command
- 写文件次数=0
- 成功五键同 PATH fact

### 1.2 非目标

atomic replace；CAPTURE；STAGE/RESULT；PAIR；`004-C`；`005-E`；13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`patch_proposal.rs`、`sandbox.rs`、`root_guard.rs`、`patch_write_path.rs`、`patch_held_path.rs`。先 HOLD `apply`，再 PATH 所需的真实文件 + lease，再 HELD。TempWorkspace 目录名必须含 pid + nanos + **atomic seq**。COMMAND_NAMES 保持 42。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-HELD.md
crates/prologue-host-tauri/src/patch_held_path.rs
crates/prologue-host-tauri/tests/item_13_patch_held_path.rs
packages/sdk/test/fixtures/item-13/patch-held-path.v1.json
```

禁止改 `lib.rs` / `patch_write_path.rs` / `patch_proposal.rs` / `sandbox.rs` / `root_guard.rs` / `patch_preflight.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`016`。fixture `FX-ITEM-13-017`。禁止 rustfmt 非 allowlist 文件。

与 PAIR 正交：PAIR 不读 HOLD、不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-023

**Surface：** `crates/prologue-host-tauri/src/patch_held_path.rs#assert_held_write_path`。无 JS export。无 Tauri command。

**输入 / 输出：** closed 十键 + 两 attested + grant + now_ms → PATH 五键 fact 或 `PATCH_*` / PATH 原样码。

**Mock：** `FX-ITEM-13-017` + Rust `item_13_patch_held_path`。不要冻 13-004 / 12-005。

## 6. 行为

N/A：内容写、网络、secret。无 `Date`。目标 bytes 不变。revoked proposal 不 walk。

## 7. 验收

至少：legal-min held + Write grant → PATH fact 且文件 bytes 不变；revoked proposal → `PATCH_PROPOSAL_REVOKED` 且源码失败路径在 `assert_write_path_with_lease` 之前；missing proposal → `PATCH_PROPOSAL_NOT_FOUND`；PATH 九键非法；extra `bytes`/`checkpointId` → `PATCH_INVALID`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_held_path`。源码必须含 `.inspect(` 与 `assert_write_path_with_lease`。源码不得含 `capture_from_path` / `stored_text` / `stage_proposal` / 直接 `assert_path(`。error 无绝对路径 / 无 text。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_held_path --test item_13_patch_write_path --test item_13_patch_proposal -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 6/6；`item_13_patch_proposal` 9/9；`item_13_patch_write_path` 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_held_path`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] inspect HOLD held 然后调用 PATH；revoked 不 walk；零内容写
- [x] 不是 `005-E` / `004-C` / atomic replace；不改 PATH/HOLD 函数体；不改 42/13
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 atomic replace / 改 PATH 函数体 / `005-E` / 标 13-004 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
