# WO-ITEM-13-005-SEAL MATCH 然后 NEXT capture+RESULT（零盘写 / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-SEAL** 唯一开工入口。实现者只读本页、CTR-ITEM-13-029、已验收 [`005-MATCH`](./WO-ITEM-13-005-MATCH.md)、已验收 [`004-NEXT`](./WO-ITEM-13-004-NEXT.md)。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `assert_head_held_proposal`，立刻 `preflight_held_capture_then_result`。**不是** durable。**不是** `005-B`。**不是** claim/started。**不是** atomic replace。**不是** 盘写。**不是** `005-E`。**不是** BIND。**不是** 新 command。**不得把 13-005 / 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`SEAL`**。不得用 `B` / `C` / `E` / `Z`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。本刀 **不是** `checkpointRef` ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-SEAL` / `CTR-ITEM-13-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 10/10；MATCH 10/10；NEXT 8/8；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `assert_head_then_result`：MATCH → NEXT。**不覆盖** durable、claim/started、BIND、atomic replace、`005-B`、005 整页 |
| 已完成前置 | `005-MATCH` / `004-NEXT` `done`。**不**等 BIND / durable / 12-005 整页 |
| 直接后继 | leftover durable / started / 内容写仍开。13-005 / 13-004 整页仍 blocked。本刀 **不是** `checkpointRef` ready |
| 迁移分类 | `适配复用` MATCH + NEXT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` MATCH head×held 然后 NEXT capture+RESULT | **closed**（本刀组合） |
| `02` durable / started / touch / `005-B` / BIND / 二次 `assert_active` | **out of scope** |
| `03` 13-005 / 13-004 / 16-001 整页 | **out of scope** |

本页关闭 `BLOCK-13-005-03` 的 **process-private matched 后再 RESULT 注入** 半边。MATCH 不 capture。NEXT 不看 queue。本刀先 MATCH，立刻 NEXT。必须调用 `assert_head_held_proposal` 与 `preflight_held_capture_then_result`，不得复制二者函数体。本文件不得出现 `assert_active`。不是 durable claim。

**为什么能冻：** MATCH 已关 process-private CAS。NEXT 已关 capture 后再注入 next snapshot。合在一次调用内：queue 非 head 时不得 inject。NEXT 十二键对本刀非法。

**为什么不是 BIND：** BIND 返回 STAGE 八键 fact，不加 next 行。本刀加 next 行，`bytesHash == textHash`。

**为什么不是 005-B durable：** `restart()` 后仍 `NOT_FOUND`。不写 `prologue-storage`。

**为什么不是 atomic replace：** 零盘写。源码不得 `fs::write` / `rename`。

**为什么不是 NEXT 再包一层：** NEXT 合法十二键不看 queue。本刀缺 `queueRef` 非法；非 head → `QUEUE_NOT_HEAD` 且 001-K 不加行。独立可观察。

## 1. 功能与目标

新文件 `patch_seal.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
assert_head_then_result(...)
→ 根十三键（SCAN 十一键 + resultIdempotencyKey + queueRef）
→ assert_head_held_proposal({schemaVersion, queueRef, proposalRef, idempotencyKey})
→ preflight_held_capture_then_result(NEXT 十二键子集)
→ RESULT 九键 snapshot（next）
```

根闭集十三键：SCAN 十一键 + `resultIdempotencyKey` + `queueRef`。

- SCAN 十一键维界同 SCAN
- `queueRef` leftover 钉 MATCH 已写
- `resultIdempotencyKey` leftover 钉 ITEM-13 Host safe-ASCII `1..256`。必须 ≠ SCAN `idempotencyKey`，否则 001-K `CHECKPOINT_IDEMPOTENCY_CONFLICT` 原样
- extra `text` / `bytes` / `kind` / `execute` / `touch` / `stage` → `PATCH_INVALID`
- NEXT 十二键对本刀非法（缺 `queueRef`）
- BIND 十二键对本刀非法（缺 `resultIdempotencyKey`）
- MATCH 错误原样；此时不得 NEXT（001-K 不加行）
- NEXT 错误原样
- 禁止本文件 `assert_active` / `assert_path(` / `capture_from_path` / `stage_proposal` / 直接 `stored_text` / `fs::write`
- 禁止改 MATCH / NEXT / SCAN / RESULT / HOLD / queue 四函数体
- 禁止 `lib.rs` / 新 command / durable / started
- 写磁盘次数=0
- 成功：next 九键 snapshot；`bytesHash == proposal.textHash`；base snapshot 仍可 inspect；目标文件 bytes 仍是 capture 前内容

### 1.2 非目标

durable；`005-B`；started；BIND/STAGE；atomic replace；16-001 / 13-005 / 13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`file_mutation_queue.rs`、`patch_proposal.rs`、`patch_queue_match.rs`、`sandbox.rs`、`root_guard.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`patch_preflight.rs`、`patch_scan.rs`、`patch_result_snapshot.rs`、`patch_next.rs`、`patch_seal.rs`。不得 `#[path]` `staged_patch.rs` / `patch_lock.rs`。TempWorkspace：pid + nanos + **atomic seq**。COMMAND_NAMES 保持 42。

legal-min：同 BIND，queue/HOLD/grant 对齐 `root.workspace`；磁盘 `hello`，HOLD text=`next` 且 `baseFingerprint=sha256(hello)`。成功后磁盘仍 `hello`；next snapshot hash=`sha256(next)`。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-SEAL.md
crates/prologue-host-tauri/src/patch_seal.rs
crates/prologue-host-tauri/tests/item_13_patch_seal.rs
packages/sdk/test/fixtures/item-13/patch-seal.v1.json
```

禁止改 MATCH / NEXT / SCAN / RESULT / HOLD / BIND / `lib.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `005` / `008`～`022`。fixture `FX-ITEM-13-023`。禁止 rustfmt 非 allowlist 文件。

与 BIND 正交：BIND 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-029

**Surface：** `crates/prologue-host-tauri/src/patch_seal.rs#assert_head_then_result`。无 JS export。无 Tauri command。

**输入 / 输出：** SCAN 十一键 + `resultIdempotencyKey` + `queueRef` → 001-K 九键 next snapshot 或 MATCH/NEXT 原样码。必须调用 `assert_head_held_proposal` 与 `preflight_held_capture_then_result`。

**Mock：** `FX-ITEM-13-023` + Rust `item_13_patch_seal`。不要冻 13-005 / 13-004 / 16-001。

## 6. 行为

N/A：盘写、网络、secret。无 `Date`。原文件不变。非 head 时不得 inject。base + next 两行；restart 后二者 NOT_FOUND。

## 7. 验收

至少：legal-min → next snapshot `bytesHash=sha256(text)` 且 base 仍在且磁盘 bytes 不变；NEXT 十二键非法；非 head → `QUEUE_NOT_HEAD` 且不加行；revoked → `PATCH_PROPOSAL_REVOKED` 且不加行；extra `bytes`/`kind` → `PATCH_INVALID`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_seal`。源码必须含 `assert_head_held_proposal` 与 `preflight_held_capture_then_result`。源码不得含 `assert_active` / `stage_proposal` / `fs::write`。error 无 text / 绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_seal --test item_13_patch_queue_match --test item_13_patch_next -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 10/10；MATCH 回归 10/10；NEXT 回归 8/8；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_seal`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] MATCH 然后 NEXT；两行 snapshot；零盘写
- [x] 不是 durable / `005-B` / `005-E` / atomic replace；不改 42/13
- [x] 13-005 / 13-004 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 durable / started / touch / `005-B` / 标 13-005 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
