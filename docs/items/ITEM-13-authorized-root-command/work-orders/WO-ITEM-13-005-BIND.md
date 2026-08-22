# WO-ITEM-13-005-BIND MATCH 然后 LOCK capture+STAGE（零内容写 / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-BIND** 唯一开工入口。实现者只读本页、CTR-ITEM-13-028、已验收 [`005-MATCH`](./WO-ITEM-13-005-MATCH.md)、已验收 [`004-LOCK`](./WO-ITEM-13-004-LOCK.md)。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `assert_head_held_proposal`，立刻 `preflight_held_capture_then_stage`。**不是** durable。**不是** `005-B`。**不是** claim/started。**不是** atomic replace。**不是** 内容写。**不是** `005-E`。**不是** SEAL。**不是** 新 command。**不得把 13-005 / 13-004 / 12-005 整页标 ready。** 字母名是 **`BIND`**。不得用 `B` / `C` / `E` / `Z`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-BIND` / `CTR-ITEM-13-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 10/10；MATCH 10/10；LOCK 6/6；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `assert_head_then_lock`：MATCH → LOCK。**不覆盖** durable、claim/started、SEAL、atomic replace、`005-B`、005 整页 |
| 已完成前置 | `005-MATCH` / `004-LOCK` `done`。**不**等 SEAL / durable / 12-005 整页 |
| 直接后继 | leftover durable / started / 内容写仍开。13-005 / 13-004 整页仍 blocked |
| 迁移分类 | `适配复用` MATCH + LOCK；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` MATCH head×held 然后 LOCK capture+STAGE | **closed**（本刀组合） |
| `02` durable / started / touch / `005-B` / SEAL / 二次 `assert_active` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 `BLOCK-13-005-03` 的 **process-private matched 后再 write-prep** 半边。MATCH 不 capture。LOCK 不看 queue。本刀先 MATCH，立刻 LOCK。必须调用 `assert_head_held_proposal` 与 `preflight_held_capture_then_stage`，不得复制二者函数体。本文件不得出现 `assert_active`。不是 durable claim。

**实现结果：** focused Rust 10/10；MATCH 回归 10/10；LOCK 回归 6/6；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_bind`；`ARCHITECTURE_VALID`。13-005 / 13-004 整页仍 blocked。不得标 ACCEPT。

**为什么能冻：** CTR-008 要求 claim 前复验 head×proposal。MATCH 已关 process-private CAS。LOCK 已关 capture 后再 STAGE。合在一次调用内：queue 非 head 时不得 capture。LOCK 十一键对本刀非法。

**为什么不是 005-B durable：** `restart()` 后仍 `NOT_FOUND`。不写 `prologue-storage`。`assert_head` 只读，不 claim、不 started。

**为什么不是 005-E：** LOCK/SCAN 内有真实 Write walk + 读盘；本刀不写内容。

**为什么不是 LOCK 再包一层：** LOCK 合法十一键不看 queue。本刀缺 `queueRef` 非法；非 head → `QUEUE_NOT_HEAD` 且 001-K 不加行。独立可观察。

## 1. 功能与目标

新文件 `patch_bind.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
assert_head_then_lock(queue, proposals, leases, snapshots,
  queue_authority, proposal_authority, lease_authority, checkpoint_authority,
  grant, now_ms, payload)
→ 根十二键（SCAN 十一键 + queueRef）
→ assert_head_held_proposal({schemaVersion, queueRef, proposalRef, idempotencyKey})
→ preflight_held_capture_then_stage(SCAN 十一键子集)
→ STAGE 八键 fact
```

根闭集十二键：SCAN 十一键 + `queueRef`。`queueRef` leftover 钉 MATCH 已写 `{kind:"file-mutation-queue-item",id,revision}`；id 以 `qitem:` 开头；revision=`1`。

- SCAN 十一键维界同 SCAN / LOCK
- MATCH 四键用 `queueRef` + `proposalRef` + SCAN `idempotencyKey`（MATCH 不 persist 该 key）
- extra `resultIdempotencyKey` / `text` / `bytes` / `kind` / `execute` / `touch` → `PATCH_INVALID`
- LOCK 十一键对本刀非法（缺 `queueRef`）
- MATCH 四键对本刀非法
- MATCH 错误原样；此时不得 LOCK（001-K 不加行）
- LOCK 错误原样（含 `PATCH_ASSERT_MISMATCH`）
- 禁止本文件 `assert_active` / `assert_path(` / `capture_from_path` / `stored_text` / `materialize_result_snapshot` / `fs::write`
- 禁止改 MATCH / LOCK / SCAN / STAGE / queue 函数体
- 禁止 `lib.rs` / 新 command / durable / started
- 写文件次数=0
- 成功：STAGE 八键 fact；001-K 有 capture 行；目标 bytes 不变

非 head：`QUEUE_NOT_HEAD`，bytes 不变，001-K 不加行。这不是内容写。

### 1.2 非目标

durable；`005-B`；started；SEAL；atomic replace；13-005 / 13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`file_mutation_queue.rs`、`patch_proposal.rs`、`patch_queue_match.rs`、`sandbox.rs`、`root_guard.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`patch_preflight.rs`、`patch_scan.rs`、`staged_patch.rs`、`patch_lock.rs`、`patch_bind.rs`。不得 `#[path]` `patch_next.rs`。TempWorkspace：pid + nanos + **atomic seq**。COMMAND_NAMES 保持 42。

legal-min：queue + HOLD + lease 同 `rootRef.id = grant.id = "root.workspace"`；queue `operationRef` 等于 HOLD `operationRef`；queue `expectedTargetFingerprint` 等于 HOLD `baseFingerprint` 等于 `sha256(disk bytes)`。MATCH 测试里的 `root-1` **不得**原样搬来——必须与 SCAN grant 对齐。

mismatch 磁盘：MATCH 仍过（fingerprint 比的是 queue×HOLD，不是磁盘），LOCK 返回 `PATCH_ASSERT_MISMATCH`，capture 行可保留，bytes 不变。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-BIND.md
crates/prologue-host-tauri/src/patch_bind.rs
crates/prologue-host-tauri/tests/item_13_patch_bind.rs
packages/sdk/test/fixtures/item-13/patch-bind.v1.json
```

禁止改 MATCH / LOCK / SCAN / STAGE / queue / HOLD / `lib.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `005` / `008`～`021`。fixture `FX-ITEM-13-022`。禁止 rustfmt 非 allowlist 文件。

与 SEAL 正交：SEAL 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-028

**Surface：** `crates/prologue-host-tauri/src/patch_bind.rs#assert_head_then_lock`。无 JS export。无 Tauri command。

**输入 / 输出：** SCAN 十一键 + `queueRef` → STAGE 八键 fact 或 MATCH/LOCK 原样码。必须调用 `assert_head_held_proposal` 与 `preflight_held_capture_then_stage`。

**Mock：** `FX-ITEM-13-022` + Rust `item_13_patch_bind`。不要冻 13-005 / 13-004。

## 6. 行为

N/A：内容写、网络、secret。无 `Date`。目标 bytes 不变。非 head 时不得 capture。restart 后旧 ref 仍 NOT_FOUND。

## 7. 验收

至少：legal-min → STAGE fact 且 `nextFingerprint=textHash` 且 bytes 不变；LOCK 十一键非法；非 head → `QUEUE_NOT_HEAD` 且 001-K 不加行；revoked → `PATCH_PROPOSAL_REVOKED` 且不加行；extra `resultIdempotencyKey`/`bytes` → `PATCH_INVALID`；磁盘 hash ≠ HOLD `baseFingerprint` → `PATCH_ASSERT_MISMATCH` 且 bytes 不变；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_bind`。源码必须含 `assert_head_held_proposal` 与 `preflight_held_capture_then_stage`。源码不得含 `assert_active` / `stored_text` / `materialize_result_snapshot`。error 无绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_bind --test item_13_patch_queue_match --test item_13_patch_lock -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 10/10；MATCH 回归 10/10；LOCK 回归 6/6；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_bind`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] MATCH 然后 LOCK；非 head 不 capture；零内容写
- [x] 不是 durable / `005-B` / `005-E` / atomic replace；不改 42/13
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 durable / started / touch / `005-B` / 标 13-005 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
