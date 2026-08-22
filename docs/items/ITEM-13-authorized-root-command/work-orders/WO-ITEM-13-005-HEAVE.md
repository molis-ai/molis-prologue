# WO-ITEM-13-005-HEAVE MATCH 然后 SWAP atomic replace（有内容写 / 无 command / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-HEAVE** 唯一开工入口。实现者只读本页、CTR-ITEM-13-046、已验收 [`005-MATCH`](./WO-ITEM-13-005-MATCH.md)、已验收 [`004-SWAP`](./WO-ITEM-13-004-SWAP.md)、已验收 [`005-BIND`](./WO-ITEM-13-005-BIND.md) 只作对照。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `assert_head_held_proposal`，立刻 `apply_held_text_atomically`。**不是** BIND+SEAL wrap。**不是** `FilePort.commitPatch`。**不是** 新 Tauri command。**不是** durable。**不是** `005-B`。**不是** claim/started。**不是** `005-E`。**不是** `004-C`。**不是** secret-scan 写闸。**不是** Grant mint。**不得把 13-005 / 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`HEAVE`**。不得用 `B` / `C` / `E` / `Z`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-HEAVE` / `CTR-ITEM-13-046` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 15/15；MATCH 10/10；SWAP 10/10；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `assert_head_then_swap`：MATCH → SWAP。**不覆盖** durable、claim/started、BIND wrap、SEAL wrap、commit command、`005-B`、005 整页 |
| 已完成前置 | `005-MATCH` / `004-SWAP` / `005-BIND` `done`。**不**等 durable / 12-005 整页 / secret-scan / Grant |
| 直接后继 | leftover durable / started / Host commit command / secret-scan / Grant 仍开。13-005 / 13-004 整页仍 blocked |
| 迁移分类 | `适配复用` MATCH + SWAP；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` MATCH head×held 然后 SWAP LOCK+stored_text+atomic replace | **closed**（本刀组合） |
| `02` durable / started / `005-B` / BIND+SEAL wrap / `FilePort.commitPatch` / 新 command / `005-E` / `004-C` | **out of scope** |
| `03` 13-005 / 13-004 / 12-005 / 16-001 整页 | **out of scope** |

本页关闭 `BLOCK-13-005-03` 的 **process-private matched 后再 Host-internal 内容写** 半边。MATCH 不写盘。BIND 成功时目标 bytes **不变**。SWAP 十二键不看 queue。本刀先 MATCH，立刻 SWAP。必须调用 `assert_head_held_proposal` 与 `apply_held_text_atomically`，不得复制二者函数体。本文件不得出现 `assert_active`。不是 durable claim。不是 public commit。

**执行结果：** focused Rust 15/15；MATCH 回归 10/10；SWAP 回归 10/10；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_heave`；`ARCHITECTURE_VALID`。13-005 / 13-004 整页仍 blocked。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。主 Session 已 `git checkout --` rustfmt 脏的 `sandbox.rs` / `checkpoint.rs` / `checkpoint_capture.rs`。

**为什么能冻 / 最小设计纠偏：** leftover 在 BIND 之后仍开 **MATCH 后再内容写**。SWAP 已关 crate-internal LOCK 后再 atomic replace。合在一次调用内：queue 非 head 时不得写盘。16-001 leftover-pin 已抽完，本刀是 Host-execute 主链路，不是再钉 001-K 信封。

**为什么不是 BIND wrap：** BIND 合法十二键成功时目标 bytes **不变**。本刀十三键成功时目标 bytes **全等** `stored_text`。BIND 十二键对本刀非法（缺 `writeIdempotencyKey`）。本刀合法十三键对 BIND 非法（多 `writeIdempotencyKey`）。

**为什么不是 SWAP wrap：** SWAP 合法十二键不看 queue。本刀缺 `queueRef` 非法。非 head → `QUEUE_NOT_HEAD` 且写文件次数=0、磁盘不变。独立可观察。

**为什么不是 BIND+SEAL wrap：** 不调用 `assert_head_then_lock` / `assert_head_then_result` / `materialize_result_snapshot`。SEAL 十三键是 SCAN 十一键 + `resultIdempotencyKey` + `queueRef`，对本刀非法。本刀十三键是 SWAP 十二键 + `queueRef`。

**为什么不是 005-E：** SWAP/LOCK/SCAN 内有真实 Write walk + 读盘 + 写盘。lease 失败走 SWAP/LOCK 原样码，写文件次数=0。

**为什么不是 FilePort.commitPatch / 新 command：** 不改 `lib.rs` / `COMMAND_NAMES`。accepted 仍 42/13。

**为什么不是 005-B durable：** `restart()` 后仍 `NOT_FOUND`。不写 `prologue-storage`。`assert_head` 只读，不 claim、不 started。

**为什么仍不是 `checkpointRef` ready：** 用的是 process-private 001-K capture 行。16-001 整页与 durable blob 仍开。

## 1. 功能与目标

新文件 `patch_heave.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
assert_head_then_swap(queue, proposals, leases, snapshots,
  queue_authority, proposal_authority, lease_authority, checkpoint_authority,
  grant, now_ms, payload)
→ 根十三键（SWAP 十二键 + queueRef）
→ assert_head_held_proposal({schemaVersion, queueRef, proposalRef, idempotencyKey})
→ apply_held_text_atomically(SWAP 十二键子集)
→ SWAP 五键 fact
```

根闭集十三键：SCAN 十一键 + `writeIdempotencyKey` + `queueRef`。

- SCAN 十一键维界同 SCAN / LOCK / SWAP。grant / now_ms 是函数参数
- `writeIdempotencyKey` leftover 钉由 SWAP decode：Host safe-ASCII `1..256`，必须 ≠ SCAN `idempotencyKey`。本刀 **不** persist 该 key，不建写幂等表，不在本文件重复 leftover 钉
- `queueRef` leftover 钉由 MATCH decode：`{kind:"file-mutation-queue-item",id,revision}`；id 以 `qitem:` 开头；revision=`1`
- MATCH 四键用 `queueRef` + `proposalRef` + SCAN `idempotencyKey`
- extra `resultIdempotencyKey` / `text` / `bytes` / `kind` / `execute` / `touch` / `commit` / `grant` / `content` / `patch` → `PATCH_INVALID`
- SWAP 十二键对本刀非法（缺 `queueRef`）
- BIND 十二键对本刀非法（缺 `writeIdempotencyKey`）
- LOCK/SCAN 十一键对本刀非法
- SEAL 十三键对本刀非法（`resultIdempotencyKey`，无 `writeIdempotencyKey`）
- MATCH 四键对本刀非法
- MATCH 错误原样；此时不得 SWAP（写文件次数=0，001-K 不加行，磁盘不变）
- SWAP/LOCK 错误原样（含 `PATCH_ASSERT_MISMATCH` / `PATCH_PROPOSAL_REVOKED`）；写文件次数=0；磁盘仍是 MATCH 前内容
- 禁止本文件 `assert_active` / `assert_path(` / `capture_from_path` / `stored_text` / `materialize_result_snapshot` / `stage_proposal(` / `preflight_held_capture_then_stage` / `assert_head_then_lock` / `assert_head_then_result` / `fs::write` / `OpenOptions` / `rename`
- 禁止改 MATCH / SWAP / LOCK / SCAN / STAGE / BIND / SEAL / HOLD / queue 函数体
- 禁止 `lib.rs` / 新 command / durable / started / 改 42/13
- 成功：SWAP 五键 `{schemaVersion:1, snapshotVersion:"held-text-write-v1", proposalRef, snapshotRef, status:"written"}`；目标文件 bytes **全等** stored_text（含空 text）；写文件次数=1（覆盖目标一次）；同目录 canary 不变
- 只覆盖 SWAP 的 Existing `file`。`absent-leaf` 不在本刀
- 无 `Date`。无新 mutex。error / fact **不得**含绝对路径 / text

非 head：`QUEUE_NOT_HEAD`，bytes 不变，001-K 不加行，写文件次数=0。

### 1.2 非目标

durable；`005-B`；started；BIND wrap；SEAL wrap；`FilePort.commitPatch`；新 command；secret-scan 写闸；Grant；13-005 / 13-004 / 12-005 / 16-001 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`file_mutation_queue.rs`、`patch_proposal.rs`、`patch_queue_match.rs`、`sandbox.rs`、`root_guard.rs`、`checkpoint.rs`、`checkpoint_capture.rs`、`patch_preflight.rs`、`patch_scan.rs`、`staged_patch.rs`、`patch_lock.rs`、`patch_swap.rs`、`patch_heave.rs`。不得 `#[path]` `patch_bind.rs` / `patch_next.rs` / `patch_seal.rs`。TempWorkspace：pid + nanos + **atomic seq**。COMMAND_NAMES 保持 42。

legal-min：queue + HOLD + lease 同 `rootRef.id = grant.id = "root.workspace"`；queue `operationRef` 等于 HOLD `operationRef`；queue `expectedTargetFingerprint` 等于 HOLD `baseFingerprint` 等于 `sha256(disk bytes)`；磁盘旧 bytes 与 HOLD text **不同**；`writeIdempotencyKey` ≠ SCAN `idempotencyKey`。MATCH 测试里的 `root-1` **不得**原样搬来——必须与 SCAN grant 对齐。成功后磁盘 == text。

mismatch 磁盘：MATCH 仍过（fingerprint 比的是 queue×HOLD，不是磁盘），SWAP 返回 `PATCH_ASSERT_MISMATCH`，capture 行可保留，bytes 不变。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-HEAVE.md
crates/prologue-host-tauri/src/patch_heave.rs
crates/prologue-host-tauri/tests/item_13_patch_heave.rs
packages/sdk/test/fixtures/item-13/patch-heave.v1.json
```

禁止改 MATCH / SWAP / LOCK / SCAN / STAGE / BIND / SEAL / HOLD / queue / `lib.rs` / `files.rs` / `sandbox.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / 42/13 / roadmap / README / behavior.md / contract.md / 13-004.md / 13-005.md。禁止占用 `FX-ITEM-13-001`～`039` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-040`。数字字面不得下划线。若 rustfmt 改了禁止文件，必须 `git checkout --` 还原。禁止 `git add -A`。

与 004-BOLT 正交：BOLT 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-046

**Surface：** `crates/prologue-host-tauri/src/patch_heave.rs#assert_head_then_swap`。无 JS export。无 Tauri command。

**输入 / 输出：** SWAP 十二键 + `queueRef` → 五键 `{schemaVersion:1, snapshotVersion:"held-text-write-v1", proposalRef, snapshotRef, status:"written"}` 或 MATCH/SWAP 原样码。必须调用 `assert_head_held_proposal` 与 `apply_held_text_atomically`。成功路径目标 bytes 全等 stored_text。

**稳定错误：** `PATCH_INVALID`、以及 MATCH / SWAP / LOCK / HOLD / PATH 原样码（`QUEUE_NOT_HEAD` / `PATCH_ASSERT_MISMATCH` / `PATCH_PROPOSAL_REVOKED` / `SANDBOX_*` / `PATH_*`）。禁止发明 `PATCH_HEAVE_INVALID`。

**Mock：** `FX-ITEM-13-040` + Rust `item_13_patch_heave`。不要冻 13-005 / 13-004 / 12-005 / 16-001。不要占用 `FX-ITEM-13-005`。本刀不是 `checkpointRef` ready，不是 secret-scan 写闸，不是 `FilePort.commitPatch`。

**版本：** `1`。跳过 MATCH / 跳过 SWAP / BIND wrap / SEAL wrap / 新 command / 标 005 ready / 把本刀当 `FilePort.commitPatch` 为 breaking。

## 6. 行为

有内容写：成功路径目标文件 UTF-8 bytes 全等 proposal text。N/A：网络、secret、Grant、Host journal。无 `Date`。无新 mutex。本文件不得 `assert_active`。error / fact 无绝对路径 / text。非 head 时不得 SWAP。restart 后 001-K / HOLD / queue 仍 process-private（既有）。

## 7. 验收

至少：legal-min 旧磁盘 ≠ text → 成功 `status=written` 且磁盘 == text 且 canary 不变；SWAP 十二键非法；BIND 十二键非法；SEAL 十三键非法；非 head → `QUEUE_NOT_HEAD` 且磁盘不变且 001-K 不加行；revoked → `PATCH_PROPOSAL_REVOKED` 且磁盘不变；extra `bytes`/`resultIdempotencyKey` → `PATCH_INVALID` 且磁盘不变；磁盘 hash ≠ HOLD `baseFingerprint` → `PATCH_ASSERT_MISMATCH` 且磁盘不变；`writeIdempotencyKey` 等于 SCAN `idempotencyKey` → `PATCH_INVALID` 且磁盘不变；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_heave`。源码必须含 `assert_head_held_proposal` 与 `apply_held_text_atomically`。源码不得含 `assert_active` / `assert_head_then_lock` / `assert_head_then_result` / `materialize_result_snapshot` / `stage_proposal(` / `preflight_held_capture_then_stage` / `OpenOptions` / `rename`。error 无绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_heave --test item_13_patch_queue_match --test item_13_patch_swap -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

cwd 若 workspace 不在仓库根，用 `crates/prologue-host-tauri` 跑 focused cargo test。architecture 可超过 120s，timeout ≥300s。

### Definition of Done

- [x] MATCH 然后 SWAP；非 head 不写盘；成功磁盘 == text
- [x] 不是 durable / `005-B` / `005-E` / `004-C` / BIND wrap / SEAL wrap / 新 command / FilePort.commitPatch；不改 42/13
- [x] 13-005 / 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 durable / started / touch / `005-B` / BIND wrap / 新 command / 跳过 MATCH / 把 13-005 标 ready / 把本刀当 `FilePort.commitPatch` 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。13-005 整页保持 `incomplete/blocked`。禁止 `004-C` / `005-E` / `005-B`。独立复核 ACCEPT。
