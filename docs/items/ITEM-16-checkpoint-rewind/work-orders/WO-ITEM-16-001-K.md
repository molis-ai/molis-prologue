# WO-ITEM-16-001-K Host-private checkpoint snapshot 表

> 本页是 ACT-ITEM-16-001 的 **001-K** 唯一开工入口。实现者只读本页、CTR-ITEM-16-022、已验收 001-A/E、12-005-C / 10-003-A-E `#[path]` 表姿势。这是一份可独立观察的组合切片：process-private snapshot 表 apply/inspect/revoke + private `assert_ready`。**不得把 16-001 / 13-004 / 12-005 整页标 ready。** 不得领写 command、不得 list、不得读盘、不得 touch、不得改 accepted 34/11，不得占用 `FX-ITEM-16-001`～`016`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-K` / `CTR-ITEM-16-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Rust `CheckpointSnapshotState` apply/inspect/revoke + private `assert_ready` + focused Rust 测试。**不覆盖** disk capture、per-file、list、写 command、001 整页 |
| 已完成前置 | 001-A～J `done/accepted`；12-005-C / 10-003-A-E / 12-008 表姿势 `done`；13-001 root 形已验收。**不**等 13-004 写拓扑 / 12-005 lease 产品 |
| 直接后继 | leftover Host-internal disk capture 已由 [`WO-ITEM-16-001-CAPTURE`](./WO-ITEM-16-001-CAPTURE.md) 实现。本刀仍不读盘。001 / 002 / 003 整页仍 blocked。不得把 13-004 / 12-005 / 10-002 标 ready |
| 迁移分类 | `适配复用` 12-005-C mutex/CSPRNG/16384/restart/`#[path]` + 001-A 16 MiB + 001-E id 文法；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-A 16 MiB + 001-E id + 12-005-C 表姿势 | **closed** |
| `02` 13-004 写拓扑 / 12-005 lease / 02 write command | **out of scope** |
| `03` disk capture / per-file / list / 16-003 durable store | **out of scope** |
| `04` 16-001 / 13-004 / 12-005 整页 | **out of scope** |

本页关闭 001 leftover 的 **Host-private 表 + private assert_ready 半边**。不把 001 标 ready。不关 disk / per-file / list。不让 13-004 把本表当 `checkpointRef` ready。

**最终验收：`ACCEPT`。** focused Rust 9/9；`COMMAND_NAMES.len()==34`；`lib.rs` 未挂模块；`ARCHITECTURE_VALID`。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。16-001 / 13-004 / 12-005 整页仍 blocked。

## 1. 功能与目标

在 crate 内放一张与 12-005-C 同构的 process-private 表。测试用 `#[path]` 直接编译，**不**把模块挂进 `lib.rs` / `HostState`。bytes 由调用方注入，**不**读盘、**不**调 `files.rs` / `sandbox.rs`。

1. `apply(authority, payload, bytes)`：七键 + 注入 bytes → mint `snapshot:`+URL_SAFE_NO_PAD(32) → 绑 checkpointId + root/path exact + `bytesHash` 原样 + `logicalSize`
2. `inspect(authority, payload)`：两键 ref → 九键 snapshot，**不含** bytes
3. `revoke(authority, payload)`：三键 → `ready` 推 `revoked`；已 revoked 回放
4. `assert_ready(...)`：同一 mutex；revoked/mismatch/缺行失败；成功只返回四键 bounded fact

不注册 Tauri command，accepted 34/11 不变。JS 不能走 Port。测试直接调 `CheckpointSnapshotState`。

### 1.1 控制顺序

- 闭集 decode（apply 七键 / inspect 两键 / revoke 三键）→ attested authority → 幂等/容量 → mint/inspect/revoke/assert
- apply 七键：`schemaVersion, checkpointId, rootRef, pathRef, bytesHash, logicalSize, idempotencyKey`
- `schemaVersion=1`
- `checkpointId`：1..256 UTF-8，无 NUL（同 001-E owner part）
- `rootRef`：`{kind:"authorized-root",id,revision}`；id 同 owner part；revision 安全整数 `>=1`，禁 `-0`
- `pathRef`：`{kind:"opaque-path",id,revision}`；id / revision 同上。shape-only，不是 path 权威
- `bytesHash`：`sha256:` + 64 小写 hex，**原样绑定**。Host 用已有 `sha256_digest(bytes)` 核对，不发明新 tag
- `logicalSize`：整数、finite、safe、非 `-0`、`0..16777216`；必须等于 `bytes.len()`
- extra-key / `path` / `origin` / `execute` / `lease` / `fence` / `grant` / `list` / `cursor` / `content` / `text` / `queue` / `fetch` / `Date` → `CHECKPOINT_INPUT_INVALID`
- 同 attested + 同 key + 同绑定（checkpointId + root exact + path exact + bytesHash + logicalSize）replay 同一 ref，不二次 CSPRNG
- 同 key 换任一绑定字段 → `CHECKPOINT_IDEMPOTENCY_CONFLICT`
- revoke 同 key 同 ref replay；换 ref conflict
- restart 清空表；旧 ref `CHECKPOINT_SNAPSHOT_NOT_FOUND`
- 每 attested 上限复用 12-008 `16384`，满则 `CHECKPOINT_UNAVAILABLE`
- 不查 `AuthorizedRootState` / `SandboxLeaseState` / `DispatchFenceState` / 001-E AtomicStore

状态机（本刀收窄：注入完整 bytes，无 capturing / TTL）：

```text
absent → ready
ready → revoked
revoked → 该 exact ref terminal
restart → 空表；旧 ref NOT_FOUND
```

### 1.2 非目标

disk capture、`files.rs` touch、13-004 写拓扑、12-005 lease assert、写 command / ACL / `COMMAND_NAMES`、`lib.rs` / handshake bind、list / cursor、per-file planned/started、16-003 durable store、改 001-A～J 产品、把 13-004 的 `checkpointRef` 标 ready、`FX-ITEM-16-001`～`016`。

## 2. 必要背景与系统边界

| 已验收 | 本页怎么用 |
|---|---|
| 001-A 16 MiB | Host 独立再校验 `logicalSize`；不调 JS classify |
| 001-E id 文法 | 只复用 `checkpointId` 形；不读 `checkpoint-entry` 行 |
| 12-005-C 表 | mutex / CSPRNG / 16384 / restart / `#[path]` |
| 13-001 root 形 | shape-only `rootRef`；不查 grant |
| 12-005 lease / 13-004 写 | **不消费**。本刀无 native path touch |

ITEM-16 拥有表字段与 assert。ITEM-02 拥有 `lib.rs` 长期 owner；本切片 **不得** additive `mod checkpoint`。无 JS。无 16→13→16 环。无网。001-E AtomicStore **不是**本表权威。本表也 **不是** 13-004 commit 的 ready 证明。

## 3. 架构位置与调用链

```text
test（及未来 native command，本页不接线）
→ #[path] CheckpointSnapshotState.apply|inspect|revoke|assert_ready
→ 九键 snapshot / 四键 bounded fact / CHECKPOINT_*

未来 handshake（本页不改 lib.rs）
→ 不得在本刀 bind_transport 进 HostState
```

`restart` 留在表上供测试与未来接线；本刀测试直接构造 authority。durable blob 仍归 16-003 `prologue-storage/src/checkpoint/`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-K.md
crates/prologue-host-tauri/src/checkpoint.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_snapshot.rs
packages/sdk/test/fixtures/item-16/checkpoint-snapshot-table.v1.json
```

禁止改 001-A～J 产品、`lib.rs`、`COMMAND_NAMES`、`files.rs`、`sandbox.rs`、`dispatch_fence.rs`、ACL / default.toml、roadmap、13-004 / 12-005 页首。fixture `FX-ITEM-16-017`。禁止占用 `FX-ITEM-16-001`～`016`。

Rust 测试必须：

```rust
#[path = "../src/checkpoint.rs"]
mod checkpoint;
```

不得 `mod checkpoint;` 进 `lib.rs`。不得 `use` `files` / `sandbox` / `dispatch_fence` / `authorized_root`。

mint：`id = "snapshot:" || URL_SAFE_NO_PAD(CSPRNG(32))`；`kind=checkpoint-snapshot`；`revision=1`；最多 8 次；失败 `CHECKPOINT_UNAVAILABLE`。禁止 caller id / AtomicStore / `sha256:` 当 id。

bytes **不是** payload 键。fixture 可用测试夹具字段 `bytesHex` 注入；空文件用已有 `sha256_digest(b"")`。验收不得放 16 MiB blob：先拒 `logicalSize>16777216`，再比 `bytes.len()`。

无 `Date` / `SystemTime` / TTL。幂等比较用绑定 struct `PartialEq`，不另发明 fingerprint tag。表内可暂存 bytes，inspect / error **不得**回传。

apply / inspect snapshot 键序：

`schemaVersion, snapshotVersion, ref, checkpointId, rootRef, pathRef, bytesHash, logicalSize, status`

`snapshotVersion` 字面 `checkpoint-snapshot-v1`。`status`=`ready|revoked`。无 owner / path 字符串 / bytes / sessionRef。

`assert_ready` 成功四键：`schemaVersion, snapshotVersion, ref, status`（`status` 仅 `ready`）。该 fact 不能授权写盘或 13-004 commit。

源码不得出现 `https://`、`fetch(`、`new Date`、`sandbox-exec`、`alwaysAllow`。fixture / Rust 数字字面不得下划线。

## 5. Contract

### CTR-ITEM-16-022

**Surface：** `crates/prologue-host-tauri/src/checkpoint.rs` 的 `CheckpointSnapshotState`。无 public JS export。无 Tauri command。无 `HostState` 字段。

**输入 / 输出：** apply=七键 + 注入 bytes → 九键 snapshot；inspect 两键；revoke 三键；`assert_ready` 无 IPC，成功四键 bounded fact。authority 三字段 `owner_digest, runtime_instance, host_instance_epoch` 只从调用方 attested 值来，不从 payload 读。

**稳定错误：**

| code | retry | recovery |
|---|---|---|
| `CHECKPOINT_INPUT_INVALID` | `never` | `fix_input` |
| `CHECKPOINT_SNAPSHOT_NOT_FOUND` | `never` | `fix_input` |
| `CHECKPOINT_SNAPSHOT_REVOKED` | `never` | `fix_input` |
| `CHECKPOINT_ASSERT_MISMATCH` | `never` | `fix_input` |
| `CHECKPOINT_AUTHORITY_INVALID` | `never` | `reopen_runtime` |
| `CHECKPOINT_IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `CHECKPOINT_UNAVAILABLE` | `after_restart` | `reopen_runtime` |
| `CHECKPOINT_PROTOCOL_INVALID` | `after_restart` | `reopen_runtime` |

本刀不发 `CHECKPOINT_NOT_FOUND` / `CHECKPOINT_REQUIRED` / `REWIND_*` / `SANDBOX_*`。error 不得含 path / bytes / owner / digest 预像。focused 测试只断言 `code`。

**Mock / 消费方：** focused `FX-ITEM-16-017` + Rust `item_16_checkpoint_snapshot`。不要冻 001 整页。不要冻 list。CTR-ITEM-16-002 HostPort/disk 仍 candidate。

**版本：** `1`。改 34/11 / 加 JS command / 改 `lib.rs` / 读盘 / 把 001 整页标 ready 为 breaking。

## 6. 行为与边界

- 不 persist Store。AtomicStore / JS Map / 001-E 行不是权威。
- N/A：secret（本表无 secret；bytes 不进 JS / inspect / error）。
- N/A：OS / 网络 / 12 lease（本刀 executor=0，不发网，不 touch）。
- 无 `Date`。
- 并发：apply/inspect/revoke/assert 同一 mutex；changed-input same key conflict；revoke-vs-assert 唯一线性化；revoke winner 后 ready assert=0。
- 崩溃/重启：`restart()` 清空；旧 ref 不恢复。本刀不挂 handshake，测试显式 `restart`。
- 回滚：不能复活 terminal snapshot。本刀不声称 durable / 跨进程。

## 7. 验收

`checkpoint-snapshot-table.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-017",contractVersion:1,cases:[...]}`。`bytesHex` 只在夹具层；payload 闭集无 `bytes`/`content`。

至少：apply 空文件；replay 同 ref；同 key 换 hash=`CHECKPOINT_IDEMPOTENCY_CONFLICT`；inspect 九键且无 bytes；revoke 后 assert=`CHECKPOINT_SNAPSHOT_REVOKED`；restart=`CHECKPOINT_SNAPSHOT_NOT_FOUND`；authority mismatch；extra-key / `path` / `lease`=`CHECKPOINT_INPUT_INVALID`；`logicalSize=16777217`=`CHECKPOINT_INPUT_INVALID`；hash 不符=`CHECKPOINT_INPUT_INVALID`。`COMMAND_NAMES.len()==34`。

```bash
cargo test -p tauri-plugin-prologue-host --test item_16_checkpoint_snapshot -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] `CheckpointSnapshotState` 可经 `#[path]` 独立观察；`lib.rs` / `COMMAND_NAMES` / ACL / 34/11 未被本刀改写
- [x] apply/inspect/revoke/assert 满足 §1.1 与八码；inspect / error 无 bytes；成功 assert 只有四键 fact
- [x] 不读盘、不领写 command、不 list、不查 12 lease、不占用 `FX-ITEM-16-001`～`016`
- [x] 上列两条命令 exit 0；16-001 / 13-004 / 12-005 整页仍 blocked

## 8. 失败与恢复

需要改 `lib.rs`、领写 command、读盘、查 12 lease、做 list/per-file、把 16-001 / 13-004 / 12-005 整页标 ready 时停止 `contract_review`。

apply 在 mint 前失败为零 snapshot。revoke/restart 后旧 ref 不复活。本刀无外部 effect，无自动重放。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 `incomplete/blocked`。
