# WO-ITEM-16-001 Host checkpointRef 查找缝（inspect / assert_ready）

> 本页是 ACT-ITEM-16-001 的 **parent 开工入口**，剩余 **crate-internal unique point lookup by `checkpointId`**。inspect / `assert_ready` 产品缝已交付。**不得**再开 leftover-pin 字母 WO（禁止 `001-LOOKUP` / `001-L`）。完整 rewind / list / 16-003 durable / public facade / 13-004 commit **不是**本页。**不得把 13-004 / 12-005 / 16-003 标 ready。**

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` leftover checkpointId lookup / `CTR-ITEM-16-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `lookup_ready_by_checkpoint_id`：唯一点查 FACT 四键；duplicate ready=`CHECKPOINT_PROTOCOL_INVALID`；focused lookup 6/6；capture 7/7；snapshot 9/9；ARCHITECTURE_VALID；无 `001-LOOKUP`；未改 13-004 / 49/16 |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | pub(crate) `lookup_ready_by_checkpoint_id`。**不覆盖** rewind confirm、list/cursor、per-file 五态、public facade、`sandbox-exec`、16-003 durable、13-004 commit / `file_write.rs` |
| 已完成前置 | inspect/`assert_ready` 产品缝 `ready/done`（CTR-ITEM-16-042 / FX-ITEM-16-037）。001-A～K / CREATE～PEER `done/accepted`。**不**等 13-004 / 12-005 / 16-003 整页 |
| 直接后继 | 13-004 leftover 已消费本函数（ITEM-13，本页不改）。16-002 Port、16-003 durable、rewind/list 仍开 |
| 迁移分类 | `适配复用` 已验收 001-K 表 + CAPTURE + FACT 四键；vendor copy=`0` |

## leftover（001 剩余 unique point lookup）

上一轮 leftover-check 把 wrapping `assert_ready` 当 13-004 leftover **过薄**是对的：004-B 没有 `snapshot_id`，且禁止按 Domain checkpoint ref 返回集合。本轮 **Contract/owner 纠偏**：inspect/`assert_ready` producer 已关；剩余 16-owned unique 是 **crate-internal 按 `checkpointId` 做唯一点查**。list/cursor 仍归 16-002/005。13-004 commit / secret-scan **诚实 out of scope**。禁止 `001-LOOKUP` / `001-L`。不得占用 `FX-ITEM-16-001`～`037`。

**已关闭：** Host inspect/`assert_ready` 产品缝（CTR-ITEM-16-042 / FX-ITEM-16-037）。字母切片 A～K / CREATE～PEER。

**本轮领取：**

```text
lookup_ready_by_checkpoint_id(authority, checkpointId)
→ 恰好 1 行 ready（同 attested authority + 同 checkpointId）
   → FACT 四键 {schemaVersion:1, snapshotVersion:"checkpoint-snapshot-v1", ref, status:"ready"}
→ 0 行 → CHECKPOINT_SNAPSHOT_NOT_FOUND
→ 仅 revoked、无 ready → CHECKPOINT_SNAPSHOT_REVOKED
→ 多于 1 行 ready → CHECKPOINT_PROTOCOL_INVALID（fail-closed，不是 list）
→ checkpointId 空 / 含 NUL / UTF-8 长度 >256 → CHECKPOINT_INPUT_INVALID
```

- `checkpointId` 是 001-E owner_part，即未来 13-004 `checkpointRef.id`。**不是** inspect 的 `ref.kind`。`kind="checkpoint"` 仍不得进 inspect。
- 禁止返回数组 / cursor / 多行。同一 mutex 内点查；不得把 `rows` 暴露给 JS。
- 禁止改 `apply` / `inspect` / `revoke` / `assert_ready` 函数体。只许 **additive** 新方法。
- 禁止新 Tauri command。49/16 不变。`COMMAND_NAMES` 仍不含 `checkpoint`。
- 本 FACT 不授权写盘。本页不改 `file_write.rs`。

**CTR-ITEM-16-043。** fixture `FX-ITEM-16-038`。已验收 `FX-ITEM-16-037` 必须仍绿。

允许修改：

```text
crates/prologue-host-tauri/src/checkpoint.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_lookup.rs
packages/sdk/test/fixtures/item-16/checkpoint-id-lookup.v1.json
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
```

禁止改 `checkpoint_capture.rs` 函数体、`file_write.rs`、`lib.rs` 接线、`COMMAND_NAMES`、ACL、`prologue-storage`、ITEM-13 文档、`roadmap.md`。禁止占用 `FX-ITEM-16-001`～`037`。禁止 `001-LOOKUP` / `001-L`。数字字面不得下划线。

### leftover 验收

`checkpoint-id-lookup.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-038",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-capture-lookup` | CAPTURE 后 `lookup_ready_by_checkpoint_id` FACT 四键 `status=ready`，无 bytes |
| `missing-checkpoint-id` | 未 CAPTURE 的 id → `CHECKPOINT_SNAPSHOT_NOT_FOUND` |
| `revoked-lookup` | revoke 后 lookup → `CHECKPOINT_SNAPSHOT_REVOKED` |
| `duplicate-ready` | 同一 authority+checkpointId 两行 ready → `CHECKPOINT_PROTOCOL_INVALID` |
| `restart-lookup` | `restart()` 后 lookup → `CHECKPOINT_SNAPSHOT_NOT_FOUND` |
| `empty-checkpoint-id` | `""` → `CHECKPOINT_INPUT_INVALID` |

另证（源码）：`checkpoint.rs` 含 `lookup_ready_by_checkpoint_id`；不含 `sandbox-exec`；`COMMAND_NAMES.len()==49` 且无 `checkpoint` command。FX-037 八案仍绿。

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_16_checkpoint_lookup --test item_16_checkpoint_capture --test item_16_checkpoint_snapshot -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

DoD：上列门 0；无新 command；不改 001-K 四函数体语义；不改 CAPTURE；13-004 / 12-005 / 16-003 页首未改；无 `001-LOOKUP`。

### 2026-08-23 leftover 核对（13-004 leftover HOLD hash + 03-010 leftover structuredOutput.finalize 之后；不冻）

leftover `lookup_ready_by_checkpoint_id` 已 `ready/done`（CTR-ITEM-16-043 / FX-ITEM-16-038）。13-004 leftover 已消费该 shipped 函数。本轮再核 HOLD hash / structuredOutput.finalize / Port / rewind / list：

- wrapping `lookup_ready_by_checkpoint_id` 当 13-004 leftover **过薄**。13-004 leftover remaining unique 已关 HOLD hash bind；checkpoint 消费 leftover 已关。
- wrapping leftover-pin lookup 当 rewind confirm / list / public facade **过薄**。16-003 durable / 16-005 list / 16-009 public 仍开。
- wrapping lookup 当 JS Port 无 Host topology **过薄**。16-002 仍 `incomplete/blocked`。
- wrapping leftover-pin `structuredOutput.finalize` 当 checkpoint **过薄**。03-010 leftover remaining unique 不消费 Host checkpoint。
- **KEEP_BLOCKED。** 本页 leftover remaining unique 保持 `ready/done`。禁止再冻本页 leftover ready。禁止 `001-LOOKUP` / `001-L`。不得占用 `FX-ITEM-16-001`～`038` / `CTR-ITEM-16-043`。不得把 16-002 / 13-004 / 12-005 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `BLOCK-16-001-01` Domain / persist / get / index | **closed**（001-A～J） |
| `BLOCK-16-001-02` Host-private snapshot 表 | **closed**（001-K）。本页只挂 crate 图 / `HostState` |
| `BLOCK-16-001-03` disk capture | **读盘半边 closed**（CAPTURE）。本页不改 CAPTURE 函数体 |
| `BLOCK-16-001-09` Host inspect/assert_ready 产品缝 | **closed**（CTR-ITEM-16-042 / FX-ITEM-16-037） |
| `BLOCK-16-001-10` checkpointId unique point lookup | **closed**（本 leftover）。crate-internal `lookup_ready_by_checkpoint_id`。不是 list。13-004 commit 不在本页 |
| `BLOCK-16-001-04` per-file 五态 | **out of scope**（后继 rewind） |
| `BLOCK-16-001-05` list / cursor | **out of scope**（16-005 / 002） |
| `BLOCK-16-001-06` 16-003 durable blob | **out of scope**。本页保持 process-private；restart 后 fail-closed |
| `BLOCK-16-001-07` / `08` 13-004 / 12-005 / write command | **out of scope**。本页不标它们 ready，不发明 checkpoint Tauri command |

外国 13-004 / 12-005 / 16-003 仍开 **不**阻止本缝开工。字母信封已抽完，禁止再拆 DRAW/PACK/REEF/PEER 式微 WO。

## 1. 功能与目标

给 13-004 file-write 一条 **crate-internal** 查找：同一 Host process 里 CAPTURE 成功后，`inspect` 交出 SHOT 九键（`status=ready`），`assert_ready` 交出 FACT 四键。缺行 / revoked / restart / binding 不符 → 稳定 `CHECKPOINT_*`，写盘权 = 0。无新 JS command。无 public facade。

用户结果：后续 13-004 commit 能 fail-closed 查到真实 Host fact；查不到则不得写盘。本 fact **不**授权写盘。

### 1.1 控制顺序

```text
handshake_v1
→ HostState.checkpoints.bind_transport(label, attested CheckpointAuthority)

future 13-004 file-write（本页不实现）
→ authority = checkpoints.authority_for(label)
→ capture_from_path(state, authority, grant, DRAW 七键)
→ inspect(authority, PEER 两键) → SHOT 九键 status=ready
→ assert_ready(authority, snapshot_id, checkpointId, root, path, bytesHash, logicalSize)
   → FACT 四键 status=ready
→ 然后才 atomic replace（13-004，本页不写）
```

- `checkpointId` = 13-004 commit 信封 leftover-pin 的 `checkpointRef.id`（001-E owner_part）。**不是** inspect 的 `ref.kind`。
- Host inspect `ref.kind` 仅 `checkpoint-snapshot`，id 以 `snapshot:` 开头，`revision=1`（PEER）。`kind="checkpoint"` → `CHECKPOINT_INPUT_INVALID`。
- `assert_ready` 的 `checkpointId` 与行绑定不等 → `CHECKPOINT_ASSERT_MISMATCH`。
- **Contract 纠偏：** 禁止 list/cursor/返回集合（仍归 16-002/005）。crate-internal unique point lookup 由本 leftover `lookup_ready_by_checkpoint_id` 领取，见 CTR-ITEM-16-043。内部 mutex 点查不是扫表 API。
- 禁止 `SandboxLeaseState.assert_active`。禁止新 `COMMAND_NAMES`。accepted 拓扑仍 **49/16**（本 leftover 不改长度）。
- 禁止改 001-K `apply`/`inspect`/`revoke`/`assert_ready` 函数体；只许 **additive** 新方法。
- 禁止改 CAPTURE 函数体。

### 1.2 非目标

rewind confirm；preview；list/cursor；per-file planned/started；public `runtime.agent.checkpoints`；`CheckpointHostPort` JS；16-003 `prologue-storage/src/checkpoint/`；新 Tauri command；`sandbox-exec`；secret-scan / Grant / Host commit；标 13-004 / 12-005 / 16-003 ready；toolReceiptRefs / effectRefs 数组界；001-B Domain `state` 转移。

## 2. 必要背景与系统边界

001-K / CAPTURE 只经 `#[path]` 编译，不在 `lib.rs` / `HostState`。13-004 crate-internal write（LOCK/SWAP）已能在测试里 `#[path]` 调表，但 **生产 file-write handler 看不见同一张表**。SHOT/FACT/PEER 是 Domain 编译器，不是 Host fact。

`CTR-ITEM-13-004` commit leftover-pin `checkpointRef: ExactRef<"checkpoint">`。Host 行的 `ref` 是 `checkpoint-snapshot`。映射只允许：same-command 把 `checkpointRef.id` 传入 `assert_ready` 的 `checkpointId`。JS 不得持有 `snapshot:` 当写权。

耐久：`prologue-storage/src/checkpoint/` 不存在；16-003 仍 blocked。本页 **不**接线 durable blob。restart / 新 `HostState` / 新 process 后旧行永不恢复。13-004 跨进程必须 fail-closed，不得把注入 bytes 或 Domain 001-E 行冒充 Host ready。

ITEM-16 拥有表字段与 fact。ITEM-02 拥有 `lib.rs` 长期 owner；本页只许 additive `mod` + `HostState.checkpoints` + handshake bind + 测试 helper。13-004 **不得**再挂第二张 snapshot 表。无 16→13→16 环。无网。无 JS Port。

## 3. 架构位置与调用链

```text
tauri-plugin-prologue-host
  lib.rs
    mod checkpoint;            // 001-K 表
    mod checkpoint_capture;    // CAPTURE
    HostState.checkpoints: CheckpointSnapshotState
    handshake_v1 → bind_transport

src/files.rs 与未来 file-write handler（13-004 领取）
  → use crate::checkpoint::{CheckpointSnapshotState, ...}
  → use crate::checkpoint_capture::capture_from_path
  → inspect / assert_ready
```

无 Promise。无 `PrologueHost` field。`COMMAND_NAMES` 不含 `checkpoint`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
crates/prologue-host-tauri/src/checkpoint.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_lookup.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_capture.rs
packages/sdk/test/fixtures/item-16/checkpoint-lookup.v1.json
```

`checkpoint.rs` 只许 additive `transports` + `bind_transport` + `authority_for`；禁止改 apply/inspect/revoke/assert_ready/restart 语义。`lib.rs` 只许：`mod checkpoint;`、`mod checkpoint_capture;`、`HostState.checkpoints`、`production`/`in_memory` 初始化、handshake `checkpoints.bind_transport`（005-D 同 attested 三字段）、`#[cfg(test)]` `test_checkpoint_row_count` / `test_restart_checkpoints`。

禁止改 `checkpoint_capture.rs` 函数体、`files.rs`、`sandbox.rs`、`root_guard.rs`、`patch_*.rs`、ITEM-13 文档、`roadmap.md`、`COMMAND_NAMES`、ACL、`prologue-storage`。禁止占用 `FX-ITEM-16-001`～`036`。fixture `FX-ITEM-16-037`。数字字面不得下划线。

`item_16_checkpoint_capture.rs` 的 `lib_does_not_register_capture` **必须翻转为**：`lib.rs` **含** `mod checkpoint;` 与 `mod checkpoint_capture;`，`COMMAND_NAMES` 仍不含 `checkpoint`，len 仍 42。001-K / CAPTURE focused 回归仍绿；它们可继续 `#[path]`。

源码不得 `https://` / `fetch(` / `new Date` / `sandbox-exec` / `alwaysAllow` / `assert_active`。

## 5. Contract

消费 `CTR-ITEM-16-022` / `035` / `036` / `037` / `041`。本页冻 `CTR-ITEM-16-042`。

**Surface：** `HostState.checkpoints` + pub(crate) `inspect` / `assert_ready` / `capture_from_path` / `bind_transport` / `authority_for`。无 JS export。无 Tauri command。

**输入 / 输出：** §1.1。SHOT 九键 / FACT 四键键序与字面不得改。inspect / error 无 bytes / 绝对路径 / owner 预像。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_SNAPSHOT_NOT_FOUND`、`CHECKPOINT_SNAPSHOT_REVOKED`、`CHECKPOINT_ASSERT_MISMATCH`、`CHECKPOINT_AUTHORITY_INVALID`、`CHECKPOINT_IDEMPOTENCY_CONFLICT`、`CHECKPOINT_UNAVAILABLE`、`CHECKPOINT_PROTOCOL_INVALID`，及 CAPTURE/`assert_path` 原样码。不发 `CHECKPOINT_REQUIRED` / `CHECKPOINT_NOT_FOUND` / `REWIND_*` / `SANDBOX_*` / `CAPTURE_INVALID`。`CHECKPOINT_REQUIRED` 由 13-004 映射，本页不发明。

**Mock / 消费方：** `FX-ITEM-16-037` + `item_16_checkpoint_lookup`。真实消费者 = 13-004 same-command file-write。不要冻 13-004。

**版本：** `1`。加 checkpoint command / 改 42/13 / durable / list / rewind / 第二张表 / 标 13-004 ready 为 breaking。

## 6. 行为与边界

- 不 persist Store。001-E AtomicStore **不是**本表权威。
- N/A：secret（bytes 不进 inspect / error / JS）。
- N/A：OS write / 网络 / 12 lease（本缝 executor write=0，不发网，不 `assert_active`）。CAPTURE 仍只读 regular file。
- 无 `Date` / TTL。
- 并发：同一 mutex；bind/inspect/assert/capture 线性化。
- 崩溃/重启：`restart()` 与新 `HostState` 清空；旧 `snapshot:` → `CHECKPOINT_SNAPSHOT_NOT_FOUND`。handshake 只 bind，不清行。跨进程不恢复。
- 回滚：revoked 不复活。本页不声称 durable。
- 本 FACT 不能授权 13-004 atomic replace。

## 7. 验收

`checkpoint-lookup.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-037",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-capture-ready` | CAPTURE 后 inspect 九键 `status=ready`，assert_ready 四键 `status=ready`，无 bytes |
| `kind-checkpoint` | inspect `ref.kind="checkpoint"` → `CHECKPOINT_INPUT_INVALID` |
| `missing-row` | 未 CAPTURE 的 `snapshot:` → `CHECKPOINT_SNAPSHOT_NOT_FOUND` |
| `binding-mismatch` | 换 `checkpointId` 或 hash → `CHECKPOINT_ASSERT_MISMATCH` |
| `revoked` | revoke 后 assert → `CHECKPOINT_SNAPSHOT_REVOKED` |
| `restart` | `restart()` 后 inspect/assert → `CHECKPOINT_SNAPSHOT_NOT_FOUND` |
| `authority` | 未 bind 的 label → `CHECKPOINT_AUTHORITY_INVALID`；错 attested → 同行 `CHECKPOINT_AUTHORITY_INVALID` |
| `revoke-vs-assert` | 同一 mutex 上 revoke 胜出后 ready assert=0，码 `CHECKPOINT_SNAPSHOT_REVOKED` |

另证（源码）：`lib.rs` 含 `mod checkpoint;`、`mod checkpoint_capture;`、`checkpoints:`、`checkpoints.bind_transport`；`COMMAND_NAMES.len()==42`；无 command 名含 `checkpoint`；无 `assert_active` 进 `checkpoint.rs`。001-K 9/9 与 CAPTURE 7/7 回归。CAPTURE 后原文件 bytes 不变。

```bash
cargo test -p tauri-plugin-prologue-host --test item_16_checkpoint_lookup --test item_16_checkpoint_capture --test item_16_checkpoint_snapshot -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [ ] crate 图可 `use crate::checkpoint` / `checkpoint_capture`；`HostState.checkpoints` 是唯一 Host snapshot 表
- [ ] CAPTURE 后 inspect/assert_ready 为 ready fact；restart / 缺行 / kind=checkpoint / mismatch fail-closed
- [ ] 无新 command；42/13 不变；不改 CAPTURE/001-K 四函数体语义
- [ ] 16-003 / rewind / list / 13-004 / 12-005 整页仍 blocked
- [ ] 上列命令 exit 0；review Blocker/P1=0

## 8. 失败与恢复

需要新 command、durable 冒充 ready、按 Domain `checkpoint` kind 扫表、改 001-K 四函数体、标 13-004 / 12-005 / 16-003 ready 时停止 `contract_review`。CAPTURE 失败 apply=0。restart 后旧 ref 不复活，13-004 必须 write=0。

## 9. 开工顺序

1. 页首已 `ready / ready`。确认不改 ITEM-13 文件、不改 `roadmap.md`。
2. additive bind + `lib.rs` 挂表 + focused `item_16_checkpoint_lookup` + 翻转 CAPTURE 的 lib 断言。
3. 跑 §7。不得把 13-004 / 12-005 / 16-003 页首改为 ready。
