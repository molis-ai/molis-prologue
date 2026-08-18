# WO-ITEM-13-005-A Host-private mutation queue 表

> 本页是 ACT-ITEM-13-005 的 **005-A** 唯一开工入口。实现者只读本页、CTR-ITEM-13-016、已验收 001/002/003/004-A/004-B/010，以及 12-005-C / 16-001-K / 03-012-P `#[path]` 表姿势。这是一份可独立观察的组合切片：process-private queue 表 apply/inspect/revoke + private `assert_head`。**不得把 13-005 / 13-004 / 12-005 / 10-003 整页标 ready。** 不得 touch、不得领 02-016 §4.3、不得登记 JS command、不得改 accepted 34/11、不得占用 `FX-ITEM-13-003` / `FX-ITEM-13-008` / `FX-ITEM-13-009`。不得再拆 inspect/revoke 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-A` / `CTR-ITEM-13-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Rust `FileMutationQueueState` apply/inspect/revoke + private `assert_head` + focused Rust 测试。**不覆盖** durable `prologue-storage` 表、cross-process lease/journal、claim 复验 proposal、started reconcile、touch、005 整页 |
| 已完成前置 | 001 / 002 / 003 / 004-A / 004-B / 010 `done/accepted`；12-005-C / 16-001-K / 03-012-P 表姿势 `done`。**不**等 12-005 lease 产品 / 13-004 Host commit / 10-003 Grant |
| 直接后继 | 13-005 / 13-004 / 12-005 / 10-003 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `借鉴` Pi `file-mutation-queue` 的同 key 串行、不同 key 互不阻塞；`适配复用` 12-005-C mutex/CSPRNG/16384/restart/`#[path]`。ExactRef / shape-only path identity / cancel tombstone / `assert_head` 全新。vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001/002/003/004-A/B/010 + Host-private 表姿势 | **closed** |
| `02` 12-005 lease 产品 / 13-004 Host commit / 10-003 Grant | **out of scope** |
| `03` durable storage / claim / started reconcile / touch / 02 write command | **out of scope** |
| `04` 13-005 / 13-004 / 12-005 / 10-003 整页 | **out of scope** |

本页关闭 13-005 leftover 的 **Host-private FIFO 表 + cancel + `assert_head` 半边**。不把 13-005 标 ready。不关 `BLOCK-13-004-06` 整行（004 仍不能假装 Host commit 已有 queue）。不关 BEH-009 reclaim。

**实现结果：** focused Rust 11/11；`COMMAND_NAMES.len()==34`；`lib.rs` 未挂模块；`ARCHITECTURE_VALID`。13-005 / 13-004 / 12-005 / 10-003 整页仍 blocked。

**为什么能冻：** CTR-ITEM-13-008 的 FIFO 键是 `owner + root id/revision + canonical opaque path identity`。identity 已是 CTR-002 `identityFingerprint`（`sha256:` 原样绑定），不是 OS path。同 fingerprint 入队顺序可用 `queuePosition` + `assert_head` 观察；不同 fingerprint 可同时为 head。不必 `realpath`、不必 touch、不必 12-005 lease。Pi 把 resolver 和 queue 揉成一次 `realpath`；Prologue 已拆到 13-002，本表只消费已给出的 identity。

**为什么不是空 classify：** 本刀是一张有状态表（mint/replay/cancel/FIFO/容量/restart），不是 `classifyQueueV1` 微函数。

**为什么不是 03-012-R：** 本刀不把 process-private 行写成 durable crash ledger。`restart()` 清空；旧 ref `QUEUE_ITEM_NOT_FOUND`。BEH-009 unstarted reclaim / started-without-receipt 仍开，不得用本表冒充。

**最终验收：`ACCEPT`。** focused Rust 11/11；`COMMAND_NAMES.len()==34`；`lib.rs` 未挂模块；`ARCHITECTURE_VALID`。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。13-005 / 13-004 / 12-005 / 10-003 整页仍 blocked。

## 1. 功能与目标

在 crate 内放一张与 12-005-C / 16-001-K 同构的 process-private 表。测试用 `#[path]` 直接编译，**不**把模块挂进 `lib.rs` / `HostState`。

1. `apply(authority, payload)`：六键 → mint `qitem:`+URL_SAFE_NO_PAD(32) → 按 queue group 追加 FIFO
2. `inspect(authority, payload)`：两键 ref → 九键 snapshot
3. `revoke(authority, payload)`：三键 → `queued` 推 `cancelled`；已 cancelled 回放
4. `assert_head(authority, item_id, root_id, root_revision, path_identity_fingerprint)`：同一 mutex；成功只返回四键 bounded fact

不注册 Tauri command，accepted 34/11 不变。JS 不能走 Port。测试直接调 `FileMutationQueueState`。无 `now_ms`、无 TTL、无 Clock。

### 1.1 控制顺序

- 闭集 decode（apply 六键 / inspect 两键 / revoke 三键）→ attested authority → 幂等/容量 → mint/inspect/revoke/assert
- apply 六键：`schemaVersion, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, idempotencyKey`
- `schemaVersion=1`
- `rootRef`：`{kind:"authorized-root",id,revision}`；id 1..256 UTF-8、无 NUL；revision 安全整数 `1..2147483647`，禁 `-0`
- `pathIdentityFingerprint`：`sha256:` + 64 小写 hex，**原样绑定**。不是 OS path，不发明 inode 预像
- `operationRef`：`{kind:"operation",id,revision}`；id / revision 同上
- `expectedTargetFingerprint`：`sha256:` + 64 小写 hex，**原样绑定**。表**不得**要求它等于 `pathIdentityFingerprint`，也不得发明内容预像
- `idempotencyKey`：ITEM-13 Host safe-ASCII，UTF-8 `1..256`，文法 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra-key / `path` / `url` / `cwd` / `argv` / `apply` / `execute` / `touch` / `lease` / `fence` / `grant` / `policy` / `origin` / `fetch` / `content` / `text` / `Date` / `command` / `prepare` / `commit` / `queue` / `list` → `QUEUE_INPUT_INVALID`
- FIFO group = 同一 attested + `rootRef` exact + `pathIdentityFingerprint`
- 同 attested + 同 idempotencyKey + 同绑定（root exact + path identity + operation exact + expectedTargetFingerprint）replay 同一 ref，不二次 CSPRNG
- 同 key 换任一绑定字段 → `QUEUE_IDEMPOTENCY_CONFLICT`
- revoke 同 key 同 ref replay；换 ref conflict
- cancel 是 tombstone：行仍占 16384；该 item 退出 live FIFO；后项 `queuePosition` 重算
- restart 清空表；旧 ref `QUEUE_ITEM_NOT_FOUND`
- 每 attested 上限复用 12-008 `16384`，满则 `QUEUE_UNAVAILABLE`
- 不查 `AuthorizedRootState` / `SandboxLeaseState` / `CheckpointSnapshotState` / 004 信封产品

状态机（本刀收窄：只有 unstarted；无 claim/started/committed）：

```text
absent → queued
queued → cancelled
cancelled → 该 exact ref terminal
restart → 空表；旧 ref NOT_FOUND
```

### 1.2 非目标

`file_mutation.rs` touch、`FilePort.preparePatch` / `commitPatch`、command argv、12-005 lease 表 / assert+touch、10-003 Grant、16-001 Host `ready`、24-009 写闸、02 file-write topology、durable `crates/prologue-storage/src/file_mutation_queue.rs`、claim 复验 proposal、started 无 receipt reconcile、heartbeat/TTL/journal、`FX-ITEM-13-003` / `008` / `009` / `005`、list/cursor、改 `lib.rs` / 34/11、13-005 整页 ready。

## 2. 必要背景与系统边界

| 已验收 | 本页怎么用 |
|---|---|
| CTR-002 `identityFingerprint` | 只收 shape-only hex；不走 `assert_path` |
| 004-A/B 信封 | 不改、不 import、不把信封当 proposal |
| 12-005-C / 16-001-K | mutex / CSPRNG / 16384 / restart / `#[path]` |
| 12-005 lease / 13-004 Host / 10-003 | **不消费** |

ITEM-13 拥有表字段与 assert。ITEM-02 拥有 `lib.rs` 长期 owner；本切片 **不得** additive `mod file_mutation_queue`。plan 的 durable `prologue-storage/src/file_mutation_queue.rs` 仍归后继，本刀不领取。无 JS。无 13→12→13 环。无网。无盘。

## 3. 架构位置与调用链

```text
test（及未来 native command，本页不接线）
→ #[path] FileMutationQueueState.apply|inspect|revoke|assert_head
→ 九键 snapshot / 四键 bounded fact / QUEUE_*

未来 handshake（本页不改 lib.rs）
→ 不得在本刀 bind_transport 进 HostState
```

`restart` 留在表上供测试；本刀测试直接构造 authority。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005.md
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-A.md
crates/prologue-host-tauri/src/file_mutation_queue.rs
crates/prologue-host-tauri/tests/item_13_file_mutation_queue.rs
packages/sdk/test/fixtures/item-13/file-mutation-queue-table.v1.json
```

禁止改 001/002/003/004-A/B/010 产品、`file-port.ts`、`lib.rs`、`COMMAND_NAMES`、ACL / default.toml、`files.rs`、`file_mutation.rs`、`sandbox.rs`、`checkpoint.rs`、`prologue-storage/**`、roadmap、13-004 / 12-005 / 10-003 页首。fixture `FX-ITEM-13-010`。禁止占用 `FX-ITEM-13-003` / `008` / `009` / `005`。

Rust 测试必须：

```rust
#[path = "../src/file_mutation_queue.rs"]
mod file_mutation_queue;
```

不得 `mod file_mutation_queue;` 进 `lib.rs`。不得 `use` `files` / `sandbox` / `authorized_root` / `dispatch_fence` / `checkpoint`。

mint：`id = "qitem:" || URL_SAFE_NO_PAD(CSPRNG(32))`；`kind=file-mutation-queue-item`；`revision=1`；最多 8 次；失败 `QUEUE_UNAVAILABLE`。禁止 caller id / AtomicStore / `sha256:` 当 id。

无 `Date` / `SystemTime` / `now_ms`。幂等比较用绑定 struct `PartialEq`，不另发明 fingerprint tag。

apply / inspect snapshot 键序恰好九键：

`schemaVersion, queueVersion, ref, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, queuePosition, status`

`queueVersion` 字面 `file-mutation-queue-v1`。`status`=`queued|cancelled`。`queuePosition` 对 `queued` 是同 group 中 uncancelled 的 1-based 序；对 `cancelled` 为 JSON `null`。无 owner / path 字符串 / sessionRef / bytes。

`assert_head` 成功四键：`schemaVersion, queueVersion, ref, status`（`status` 仅 `queued`）。判定顺序：缺行 `QUEUE_ITEM_NOT_FOUND` → authority mismatch `QUEUE_AUTHORITY_INVALID` → `cancelled` `QUEUE_ITEM_CANCELLED` → 绑定不等 `QUEUE_ASSERT_MISMATCH` → 不是该 group 当前 head `QUEUE_NOT_HEAD`。该 fact 不能授权写盘或 13-004 commit。

源码不得出现 `https://`、`fetch(`、`new Date`、`sandbox-exec`、`alwaysAllow`、`std::fs`、`std::process`。fixture / Rust 数字字面不得下划线。

## 5. Contract

### CTR-ITEM-13-016

**Surface：** `crates/prologue-host-tauri/src/file_mutation_queue.rs` 的 `FileMutationQueueState`。无 public JS export。无 Tauri command。无 `HostState` 字段。

**输入 / 输出：** apply=六键 → 九键 snapshot；inspect 两键；revoke 三键；`assert_head` 无 IPC，成功四键 bounded fact。authority 三字段 `owner_digest, runtime_instance, host_instance_epoch` 只从调用方 attested 值来，不从 payload 读。

**稳定错误：**

| code | retry | recovery |
|---|---|---|
| `QUEUE_INPUT_INVALID` | `never` | `fix_input` |
| `QUEUE_ITEM_NOT_FOUND` | `never` | `fix_input` |
| `QUEUE_ITEM_CANCELLED` | `never` | `fix_input` |
| `QUEUE_NOT_HEAD` | `never` | `fix_input` |
| `QUEUE_ASSERT_MISMATCH` | `never` | `fix_input` |
| `QUEUE_AUTHORITY_INVALID` | `never` | `reopen_runtime` |
| `QUEUE_IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `QUEUE_UNAVAILABLE` | `after_restart` | `reopen_runtime` |
| `QUEUE_PROTOCOL_INVALID` | `after_restart` | `reopen_runtime` |

本刀不发 `FILE_*` / `PATCH_*` / `SANDBOX_*` / `CHECKPOINT_*` / `PATH_*`。error 不得含 path / bytes / owner / digest 预像。focused 测试只断言 `code`。

**Mock / 消费方：** focused `FX-ITEM-13-010` + Rust `item_13_file_mutation_queue`。不要冻 13-005 整页。CTR-ITEM-13-008 durable lease/journal 仍 candidate。

**版本：** `1`。改 34/11 / 加 JS command / 改 `lib.rs` / touch / 把 TTL/claim/started 写进本表 / 把 005 整页标 ready 为 breaking。

## 6. 行为与边界

- 不 persist Store。AtomicStore / JS Map / `prologue-storage` 行不是权威。
- N/A：secret（本表无 secret）。
- N/A：OS / 网络 / 12 lease / 10 Grant（executor=0，不发网，不 touch）。
- 无 `Date`。无 TTL。
- 并发：apply/inspect/revoke/assert 同一 mutex；同 group 按锁内到达序 FIFO；不同 group 可同时为 head；changed-input same key conflict；revoke-vs-assert_head 唯一线性化；revoke winner 后该 item head assert=0。
- 崩溃/重启：`restart()` 清空；旧 ref 不恢复。本刀不挂 handshake，测试显式 `restart`。不得声称 cross-process reclaim。
- 回滚：不能复活 cancelled item。本刀不声称 durable / 跨进程。

## 7. 验收

`file-mutation-queue-table.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-010",contractVersion:1,cases:[...]}`。只放 hex / ref 字面，不得写绝对路径。

至少：同 path 先 A 后 B，`queuePosition` 为 1/2 且只有 A `assert_head` 成功；不同 path 两个 head 都成功；replay 同 ref 且 `mint_count=1`；同 key 换 fingerprint=`QUEUE_IDEMPOTENCY_CONFLICT`；revoke A 后 B 变为 position 1 且 `assert_head(B)` 成功、`assert_head(A)`=`QUEUE_ITEM_CANCELLED`；inspect 九键且 cancelled 的 `queuePosition=null`；restart=`QUEUE_ITEM_NOT_FOUND`；authority mismatch；extra-key / `path` / `lease`=`QUEUE_INPUT_INVALID`；`pathIdentityFingerprint` 非 `sha256:` 非法。`COMMAND_NAMES.len()==34`。

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_file_mutation_queue -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] `FileMutationQueueState` 可经 `#[path]` 独立观察；`lib.rs` / `COMMAND_NAMES` / ACL / 34/11 未被本刀改写
- [x] apply/inspect/revoke/assert 满足 §1.1 与九码；成功 assert 只有四键 fact；测试不写盘
- [x] 不查 12 lease、不 lookup 004 Host、不占用 `FX-ITEM-13-003` / `008` / `009` / `005`
- [x] 上列两条命令 exit 0；13-005 / 13-004 / 12-005 / 10-003 整页仍 blocked

## 8. 失败与恢复

需要改 `lib.rs`、领 02-016 §4.3、touch、查 12 lease、做 durable persist、把 TTL/claim/started 写进本表、或把 13-005 / 13-004 / 12-005 / 10-003 整页标 ready 时停止 `contract_review`。

apply 在 mint 前失败为零 item。revoke/restart 后旧 live 位不复活。本刀无外部 effect，无自动重放。

## 9. 开工顺序

页首已 `ready / done`。13-005 整页保持 `incomplete/blocked`。
