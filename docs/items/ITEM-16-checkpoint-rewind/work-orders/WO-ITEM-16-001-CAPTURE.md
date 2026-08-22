# WO-ITEM-16-001-CAPTURE Host-internal disk capture → 001-K snapshot（assert_path + no-follow read / 无新 command）

> 本页是 ACT-ITEM-16-001 的 **001-CAPTURE** 唯一开工入口。实现者只读本页、CTR-ITEM-16-035、已验收 [`001-K`](./WO-ITEM-16-001-K.md)、已验收 [`WO-ITEM-13-002`](../../ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-002.md) `assert_path`、CTR-ITEM-13-002 `relativeSegments` 维界。这是一份可独立观察的 **Host 读盘 capture** 切片：闭集七键 → **同一 native 调用内** `assert_path` → no-follow 读字节 → 调用 001-K `apply`（计算出 `bytesHash` / `logicalSize`）→ 可 `assert_ready`。**不是** 001-K 再注入 bytes。**不是** 新 Tauri command。**不是** `005-E` 零 touch 再 assert。**不是** `SandboxLeaseState.assert_active`。**不是** 13-004 Host commit / atomic replace。**不是** 16-003 durable blob。**不是** list / per-file。**不得把 16-001 / 13-004 / 12-005 / 10-003 整页标 ready。** 不得改 001-A～J / CREATE～JOIN / 001-K `apply`/`inspect`/`revoke`/`assert_ready` 函数体。不得占用 `FX-ITEM-16-001`～`029`。字母名是 **`CAPTURE`**。路径 `WO-ITEM-16-001-CAPTURE`。不得用 `L`。不得用 `DISK`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-CAPTURE` / `CTR-ITEM-16-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`；focused Rust capture 7/7 + snapshot 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 未含 `checkpoint_capture`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Host-internal `capture_from_path`：assert_path + no-follow 读盘 + 001-K apply。**不覆盖** 写 command / `lib.rs` / lease `assert_active` / PolicyReceipt lookup / 13-004 commit / 16-003 durable / list / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-K` `done`。`WO-ITEM-13-002` `done/accepted`。本刀必须调用 `assert_path` 与 001-K `apply`。**禁止**调用 `SandboxLeaseState.assert_active`。**禁止**改 001-K 四函数体 |
| 直接后继 | 16-003 durable / list / per-file / 13-004 Host commit 仍开。001 / 13-004 / 12-005 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 001-K 表 + 13-002 `assert_path` + 13-003 no-follow 读字节姿势（`read_bytes_no_follow` 行为，不改 `files.rs`）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-K 表 + 13-002 `assert_path` + CTR-13-002 segments 维界 | **closed**（本刀消费） |
| `02` 12-005 `005-E` / SandboxLeaseState.assert_active / 13-004 write command | **out of scope** |
| `03` 新 Tauri command / `lib.rs` / 改 42/13 / 16-003 durable / list | **out of scope** |
| `04` 16-001 / 13-004 / 12-005 / 10-003 整页 | **out of scope** |

本页关闭 16-001 leftover 的 **Host-internal disk capture 半边**（`BLOCK-16-001-03` 读盘半边）。不把 001 标 ready。不关 `BLOCK-13-004-03`（无 JS Port、无 write-path 绑定 proposal；001-K 注入仍不是 13-004 `checkpointRef` ready）。禁止发明读盘 Tauri command。禁止 `005-E`。禁止把 capture 写成 001-K 注入的别名（缺文件时 001-K 仍可注入；capture 必须失败）。

13-003 只读裁决：只读 I/O 用 `assert_path` + lease **own-key**，完整 OS isolation / `SandboxLeaseState.assert_active` 约束未来 **write/process**，不是本只读 capture source。本刀 **不** parse `sandboxLeaseRef`（那是 13-003 JS Port 信封）。Grant 以 `HostPrivateGrant` 参数进入，不进 JSON。

## 1. 功能与目标

给 checkpoint 一条 Host-internal 同步 capture：closed 七键 + attested grant → 同一函数内 `assert_path`（Existing / Read）→ no-follow 读完整 bytes → 计算 `bytesHash=sha256_digest(bytes)` 与 `logicalSize=bytes.len()` → 调 001-K `apply` → 九键 snapshot（不含 bytes）。随后同一表上 `assert_ready` 可成功。写文件次数 = 0。

### 1.1 leftover / 控制顺序

```text
capture_from_path(state, authority, grant, payload)
→ 根七键
→ assert_path(Existing, Read, relativeSegments, targetFingerprint)
→ no-follow 读 GuardedPath.host_path()
→ apply(authority, {…001-K 七键, bytesHash, logicalSize}, bytes)
→ 九键 snapshot 或稳定错误
```

根闭集恰好七键：`{ schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey }`。

- `schemaVersion` leftover 钉数字 `1`
- `checkpointId` / `rootRef` / `pathRef` / `idempotencyKey` 维界同 001-K apply（id UTF-8 1..256 无 NUL；root/path ExactRef kind；revision 1..2147483647 非 `-0`；`pathRef` shape-only）
- `relativeSegments` leftover 钉 CTR-ITEM-13-002 已写维界：`1..256` 段；每段 UTF-8 `1..255`；合计 `<=4096`；禁止 `.` / `..` / NUL / `/` `\`
- `targetFingerprint` leftover 钉 `sha256:` + 64 小写 hex，**原样交给** `assert_path`；本刀不发明预像公式（复用 root_guard 已有比较）
- **禁止** payload 含 `bytes` / `bytesHash` / `logicalSize` / `content` / `text` / `path` / `origin` / `execute` / `lease` / `fence` / `grant` / `list` / `cursor` / `persist` / `Date`
- extra-key → `CHECKPOINT_INPUT_INVALID`
- 缺任一七键 → `CHECKPOINT_INPUT_INVALID`
- `assert_path` 错误 **原样**返回其 `code`（`PATH_STALE` / `PATH_OUTSIDE_ROOT` / `PATH_UNSUPPORTED_TYPE` / `PATH_INPUT_INVALID` 等）。禁止发明 `CAPTURE_INVALID`
- leaf 必须是 regular file；directory / absent → path 码，apply=0
- `logicalSize > 16777216` → `CHECKPOINT_INPUT_INVALID`，apply=0
- 读盘后必须调用 001-K `apply`；禁止 capture 自己 mint ref / 自己写表
- 001-K 错误原样返回
- **禁止** `SandboxLeaseState.assert_active` / `PolicyReceiptState.assert_active` / 查 `AuthorizedRootState`
- **禁止** 改 `files.rs`。no-follow 读字节 **适配复用** 13-003 `read_bytes_no_follow` 行为，写在本模块私有函数
- **禁止** 改 `lib.rs` / `COMMAND_NAMES` / ACL
- 001-K 合法注入（无文件）对本刀非法。本刀合法七键对 001-K `apply` 非法（缺 `bytesHash`）

成功九键同 001-K snapshot。inspect / error 不得含 bytes / 绝对路径 / owner body。

### 1.2 非目标

`005-E`；13-004 commit / atomic replace / 新 file-write handler；16-003 durable；list；per-file planned/started；JS Port；`lib.rs`；发明读盘 command；把 13-004 `checkpointRef` 标 ready。

## 2. 必要背景与系统边界

001-K 只注入 bytes，13-004 不得把它当 `checkpointRef` ready。`BLOCK-16-001-03` 要真实读盘走 `files.rs` 姿势，且 **不得发明读盘 command**。本刀 Host-internal、`#[path]` 测试，42/13 不变。

13-003：只读 I/O 不必等 12-005 整页；`assert_path` 是 path authority。本刀是 capture 读盘，不是 write touch。`BLOCK-13-004-08` 仍 forbidden。

## 3. 架构位置与调用链

```text
future 13-004 write command（本页不存在）
→ capture_from_path
   → assert_path
   → no-follow read
   → CheckpointSnapshotState.apply
→ assert_ready
→ 然后才 atomic replace（本页不实现）
```

无 public facade。无 Promise。无新 Port。Owner：ITEM-16 Host-internal 表 + capture；ITEM-13 保持 `files.rs` / `root_guard.rs` 写 owner。本刀只 **调用** `assert_path`，不改 root_guard。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-K.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-JOIN.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-CAPTURE.md
crates/prologue-host-tauri/src/checkpoint_capture.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_capture.rs
packages/sdk/test/fixtures/item-16/checkpoint-capture.v1.json
```

禁止改 `checkpoint.rs` 的 `apply`/`inspect`/`revoke`/`assert_ready`/`restart` 函数体。禁止改 `files.rs` / `lib.rs` / `root_guard.rs` / `sandbox.rs`。禁止占用 `FX-ITEM-16-001`～`029`。禁止把 16-001 / 13-004 / 12-005 / 10-003 整页标 ready。数字字面不得下划线。禁止改 `roadmap.md`。

`grant` 参数：`HostPrivateGrant`（root_guard）。测试用 temp workspace 构造，与 `item_13_root_guard.rs` 同形。live snapshot 用 `FrozenGrantSnapshot` 或 `CallbackGrantSnapshot`。

## 5. Contract

### CTR-ITEM-16-035

**Surface：** `crates/prologue-host-tauri/src/checkpoint_capture.rs#capture_from_path`。无 public JS export。无 Tauri command。无 `HostState` 字段。

**输入 / 输出：** closed 七键 + attested grant + authority → 001-K 九键 snapshot。`bytesHash` / `logicalSize` 由磁盘计算，不进输入闭集。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_*`（001-K 原样）及 `assert_path` 原样 path 码。本切片不发 `CAPTURE_INVALID` / `SANDBOX_*` / `REWIND_*`。

**Mock / 消费方：** focused `FX-ITEM-16-030` + Rust `item_16_checkpoint_capture`。001-K 回归。不要冻 001 整页。不要冻 13-004。

**版本：** `1`。加 JS command / 改 `lib.rs` / 改 42/13 / `SandboxLeaseState.assert_active` / 标 001 或 13-004 ready 为 breaking。

## 6. 行为与边界

- 不 persist Store。001-K 表仍 process-private；`restart()` 清空。
- N/A：secret（bytes 不进 inspect / error / JS）。
- OS：只读 regular file；symlink fail closed；不 follow。P0 macOS no-follow flag 同 13-003。
- 无网络。无 `Date`。
- 并发：capture 调 001-K 同一 mutex。
- 崩溃：同 001-K，非 durable。
- 写计数：目标文件内容 capture 前后逐字节相同。

## 7. 验收

`checkpoint-capture.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-030",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | temp regular file `"hello"` → `ok`，`logicalSize=5`，`bytesHash` 匹配磁盘 |
| `missing-file` | 无 leaf → path 码，`apply` 行数不变 |
| `symlink` | leaf symlink → `PATH_OUTSIDE_ROOT` 或 `PATH_STALE` |
| `extra-hash` | 根含 `bytesHash` → `CHECKPOINT_INPUT_INVALID` |
| `extra-bytes` | 根含 `bytes` → `CHECKPOINT_INPUT_INVALID` |
| `too-large` | 文件 `16777217` 字节 → `CHECKPOINT_INPUT_INVALID` |
| `extra-path` | 根含 `path` → `CHECKPOINT_INPUT_INVALID` |
| `extra-lease` | 根含 `lease` → `CHECKPOINT_INPUT_INVALID` |

另证：源码必须含 `assert_path` 与 `CheckpointSnapshotState` / `.apply(`。源码不得含 `assert_active` / `COMMAND_NAMES` 增员 / `lib.rs`。001-K 回归仍绿。001-K 对不存在的 path 注入仍成功；本刀对缺文件失败。capture 后原文件 bytes 不变。`COMMAND_NAMES.len()==42`。`lib.rs` 不含 `checkpoint_capture`。

```bash
cargo test -p tauri-plugin-prologue-host --test item_16_checkpoint_capture --test item_16_checkpoint_snapshot -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Host-internal；必须先 `assert_path` 再读盘再 001-K `apply`；不改 001-K 四函数体；不改 `files.rs` / `lib.rs` / 42/13
- [x] legal-min 读盘成功；缺文件 / symlink / extra hash/bytes/path/lease / too-large 失败；写计数 0
- [x] 不调用 `SandboxLeaseState.assert_active`；16-001 / 13-004 / 12-005 / 10-003 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要新 command / 改 `lib.rs` / `005-E` / 写 touch / 把 001-K 注入冒充 capture / 把 16-001 或 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 实现 `checkpoint_capture.rs` + focused Rust 测试 + fixture，跑 §7。
3. 不得改 16-001 / 13-004 / 12-005 / 10-003 页首为 ready。
