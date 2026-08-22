# WO-ITEM-13-005-MATCH queue head 对上 held proposal（零写 / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-MATCH** 唯一开工入口。实现者只读本页、CTR-ITEM-13-025、已验收 [`005-A`](./WO-ITEM-13-005-A.md) inspect/`assert_head`、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md) inspect。这是一份可独立观察的 **Host-internal 组合**：inspect queue + `assert_head`，inspect HOLD 且 `held`，核对 `expectedTargetFingerprint == baseFingerprint` 与 root/operation。**不是** durable。**不是** `005-B`。**不是** claim/started。**不是** touch。**不是** atomic replace。**不是** `005-E`。**不是** 新 command。**不得把 13-005 / 13-004 / 12-005 / 10-003 整页标 ready。** 字母名是 **`MATCH`**。不得用 `B` / `C` / `E` / `Z`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-MATCH` / `CTR-ITEM-13-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 10/10；queue 11/11；HOLD 9/9；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `assert_head_held_proposal`：queue head × held proposal。**不覆盖** durable、claim/started、touch、`005-B`、005 整页 |
| 已完成前置 | `005-A` / `004-HOLD` `done`。**不**等 13-004 整页 / durable |
| 直接后继 | leftover durable / started / touch 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` 005-A `assert_head` + HOLD inspect；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A `assert_head` + HOLD inspect 九键 | **closed**（本刀组合） |
| `02` durable / started / touch / `005-B` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 `BLOCK-13-005-03` 的 **claim 前复验 proposal/fingerprint** 半边（process-private，零写）。不关 durable reclaim。HOLD persist 已验收，本刀只 inspect。禁止改 005-A / HOLD 四函数体。禁止发明 `QUEUE_PROPOSAL_MISMATCH`。

**实现结果：** focused Rust 10/10；`item_13_file_mutation_queue` 11/11；`item_13_patch_proposal` 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_queue_match`；`ARCHITECTURE_VALID`。13-005 / 13-004 整页仍 blocked。不得标 ACCEPT。

**为什么能冻：** 005-A leftover 写明 claim 复验等 13-004 Host persist。HOLD 已验收。queue inspect 已公开 `expectedTargetFingerprint` / `rootRef` / `operationRef`；HOLD inspect 已公开 `baseFingerprint` / `rootRef` / `operationRef` / `status`。本刀只比对已公开键。

**为什么不是 005-B durable：** `restart()` 后仍 `NOT_FOUND`。不写 `prologue-storage`。

**为什么不是 005-E：** 无 touch。本刀是表间 CAS。

## 1. 功能与目标

新文件 `patch_queue_match.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
assert_head_held_proposal(queue, proposals, queue_authority, proposal_authority, payload)
→ 根四键
→ queue.inspect({schemaVersion:1, ref: queueRef})
→ proposals.inspect({schemaVersion:1, ref: proposalRef})
→ proposal status 必须 held
→ rootRef 相等；operationRef 相等
→ queue.expectedTargetFingerprint == proposal.baseFingerprint
→ queue.assert_head(item_id, root_id, root_revision, pathIdentityFingerprint)
→ 六键 fact
```

根闭集四键：`{schemaVersion, queueRef, proposalRef, idempotencyKey}`。

- `schemaVersion=1`
- `queueRef`：`{kind:"file-mutation-queue-item",id,revision}`；id 以 `qitem:` 开头；revision=`1`
- `proposalRef`：`{kind:"patch-proposal",id,revision}`；id 以 `proposal:` 开头；revision=`1`
- `idempotencyKey`：ITEM-13 Host safe-ASCII。本刀不 persist
- extra `path` / `lease` / `execute` / `touch` / `commit` / `bytes` / `text` → `PATCH_INVALID`
- inspect 错误原样（`QUEUE_*` / `PATCH_*`）
- proposal 非 held → `PATCH_PROPOSAL_REVOKED`；此时不得 `assert_head`
- root / operation / fingerprint 不等 → `PATCH_ASSERT_MISMATCH`；此时不得 `assert_head`
- `assert_head` 错误原样（`QUEUE_NOT_HEAD` 等）
- 成功六键：`schemaVersion=1`、`snapshotVersion="queue-proposal-match-v1"`、`queueRef` 回显 inspect ref、`proposalRef` 回显 inspect ref、`baseFingerprint`、`status="matched"`
- 禁止输出 text / 绝对路径
- 禁止改 queue / HOLD 表函数体
- 禁止 `lib.rs` / 新 command / durable / `assert_path` / capture
- 写文件次数=0；两表行数成功路径不变（测试预置除外）

### 1.2 非目标

durable `prologue-storage`；`005-B`；started；touch；atomic replace；13-005 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`file_mutation_queue.rs`、`patch_proposal.rs`、`patch_queue_match.rs`。先 queue apply + HOLD apply（同 root / operation / fingerprint），再 MATCH。COMMAND_NAMES 保持 42。禁止占用 `FX-ITEM-13-005`。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-MATCH.md
crates/prologue-host-tauri/src/patch_queue_match.rs
crates/prologue-host-tauri/tests/item_13_patch_queue_match.rs
packages/sdk/test/fixtures/item-13/patch-queue-match.v1.json
```

禁止改 `file_mutation_queue.rs` / `patch_proposal.rs` / `lib.rs` / SCAN 产品 / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `005` / `008`～`018`。fixture `FX-ITEM-13-019`。禁止 rustfmt 非 allowlist 文件。

与 SCAN 正交：SCAN 读盘，本刀不读盘。

## 5. Contract

### CTR-ITEM-13-025

**Surface：** `crates/prologue-host-tauri/src/patch_queue_match.rs#assert_head_held_proposal`。无 JS export。无 Tauri command。

**输入 / 输出：** closed 四键 → 六键 fact 或 `PATCH_*` / `QUEUE_*`。必须调用 `assert_head`。`expectedTargetFingerprint` leftover 钉等于 HOLD `baseFingerprint`。

**Mock：** `FX-ITEM-13-019` + Rust `item_13_patch_queue_match`。不要冻 13-005 / 13-004。

## 6. 行为

N/A：OS touch、网络、secret。无 `Date`。无新 mutex。写文件次数=0。restart 后旧 ref 仍 NOT_FOUND（005-A 既有）。

## 7. 验收

至少：legal-min head+held 同 fingerprint → `status=matched` 且两表行数不变；fingerprint 或 root 不等 → `PATCH_ASSERT_MISMATCH` 且未成功 `assert_head` 副作用（行数不变）；revoked proposal → `PATCH_PROPOSAL_REVOKED`；非 head → `QUEUE_NOT_HEAD`；extra `bytes`/`path` → `PATCH_INVALID`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_queue_match`。源码必须含 `.inspect(`（两张表）与 `assert_head`。源码不得含 `assert_path` / `capture_from_path` / `stored_text`。error 无 text / 绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_queue_match --test item_13_file_mutation_queue --test item_13_patch_proposal -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 10/10；`item_13_file_mutation_queue` 11/11；`item_13_patch_proposal` 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_queue_match`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] inspect queue + inspect HOLD；fingerprint CAS；调用 `assert_head`；零写
- [x] 不是 durable / `005-B` / `005-E` / atomic replace；不改 42/13
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 durable / started / touch / `005-B` / 标 13-005 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。
