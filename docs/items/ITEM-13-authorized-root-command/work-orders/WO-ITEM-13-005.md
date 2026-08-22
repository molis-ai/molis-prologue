# WO-ITEM-13-005 技术任务书

> 本文件是 ACT-ITEM-13-005 的唯一父页，但整页逐任务设计尚未完成，不能用于开发。**不得把本页标 ready。** 独立切片 [`WO-ITEM-13-005-A`](./WO-ITEM-13-005-A.md) 只关闭 Host-private FIFO 表半边（apply/inspect/revoke + `assert_head`，不含 touch）。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-005` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发整页。** 完整 ACT-005 是 per-path FIFO mutation queue + cross-process lease/journal + crash reclaim。12-005 lease 产品、13-004 Host commit、10-003 Grant 与 durable `prologue-storage` 表仍开。ITEM-02 file-write topology **登记半边**已由 [`WO-ITEM-02-027`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-027.md) 关闭；产品半边仍开。12+13 未通过前禁止真实 touch / 开放写或 command Tool。

独立切片 [`WO-ITEM-13-005-A`](./WO-ITEM-13-005-A.md) 已交付 **不依赖 lease / Host commit / Grant** 的 process-private FIFO 表：shape-only `pathIdentityFingerprint` 入队、cancel tombstone、`assert_head`。它不 persist、不 claim、不 reclaim、不 touch。独立切片 [`WO-ITEM-13-005-MATCH`](./WO-ITEM-13-005-MATCH.md) 已验收 leftover **process-private head×held CAS** 半边。独立切片 [`WO-ITEM-13-005-BIND`](./WO-ITEM-13-005-BIND.md) 已验收 leftover **matched 后再 LOCK** 半边。独立切片 [`WO-ITEM-13-005-SEAL`](./WO-ITEM-13-005-SEAL.md) 已验收 leftover **matched 后再 NEXT** 半边。独立切片 [`WO-ITEM-13-005-LOOK`](./WO-ITEM-13-005-LOOK.md) 已验收 leftover **Host inspect 九键 Domain** 半边。独立切片 [`WO-ITEM-13-005-PEAK`](./WO-ITEM-13-005-PEAK.md) 已验收 leftover **Host `assert_head` 四键 Domain** 半边。独立切片 [`WO-ITEM-13-005-MARK`](./WO-ITEM-13-005-MARK.md) 已验收 leftover **MATCH 输入四键 Domain** 半边（不是 MATCH Host wrap，不是 durable）。独立切片 [`WO-ITEM-13-005-DOCK`](./WO-ITEM-13-005-DOCK.md) 已验收 leftover **MATCH 成功六键 Domain** 半边（不是 MATCH wrap，不是 durable）。独立切片 [`WO-ITEM-13-005-ENQ`](./WO-ITEM-13-005-ENQ.md) 已验收 leftover **queue apply 六键 Domain** 半边（不是 005-A wrap，不是 LOOK wrap，不是 durable）。独立切片 [`WO-ITEM-13-005-FURL`](./WO-ITEM-13-005-FURL.md) 已验收 leftover **queue revoke 三键 Domain** 半边（不是 005-A wrap，不是 PEAK wrap，不是 durable）。独立切片 [`WO-ITEM-13-005-SEEK`](./WO-ITEM-13-005-SEEK.md) 已验收 leftover **queue inspect 输入两键 Domain** 半边（不是 005-A wrap，不是 LOOK wrap，不是 FURL wrap，不是 durable）。独立切片 [`WO-ITEM-13-005-HEAVE`](./WO-ITEM-13-005-HEAVE.md) 已验收 leftover **matched 后再 SWAP 内容写** 半边（有内容写，无 command，不是 durable，不是 BIND wrap，不是 `FilePort.commitPatch`）。独立切片 [`WO-ITEM-13-005-TOW`](./WO-ITEM-13-005-TOW.md) 已验收 leftover **HEAVE 输入十三键 Domain** 半边（不是 HEAVE wrap，不是 BOLT wrap，不是 durable）。独立切片 [`WO-ITEM-13-005-BEND`](./WO-ITEM-13-005-BEND.md) 已验收 leftover **BIND 输入十二键 Domain** 半边（不是 BIND wrap，不是 CLEAT wrap，不是 durable）。独立切片 [`WO-ITEM-13-005-MOOR`](./WO-ITEM-13-005-MOOR.md) 已验收 leftover **SEAL 输入十三键 Domain** 半边（不是 SEAL wrap，不是 YAW wrap，不是 durable）。整页仍 `incomplete/blocked`。

**本页仍 `incomplete/blocked`。** 不得借 005-A、005-MATCH、005-BIND、005-SEAL、005-LOOK、005-PEAK、005-MARK、005-DOCK、005-ENQ、005-FURL、005-SEEK、005-HEAVE、005-TOW、005-BEND、005-MOOR、004-A/B、12-005-C 或 16-001-K 把本页标 ready。

### 2026-08-23 leftover 核对（本轮；不冻）

13-004 Host file-write 与 10-003 Grant mint 已 `ready/done`：原文「13-004 Host commit / 10-003 Grant 仍开」产品半边已过期，但 **durable queue / started 无 receipt / OS isolation** 仍开。本轮核对：

- **不能冻本页 ready。** 剩余 13-owned unique 仍是 `prologue-storage` durable mutation queue、started≠unstarted reclaim、`FX-ITEM-13-005` crash windows。不得发明 `sandbox-exec`、第五 Host command、或把 process-private 行写成跨进程 ledger。
- **不得新建字母页。** HEAVE/TOW/BEND/MOOR 已关 process-private 写 prep；再切 `005-Z` 过薄。
- **不得占用** `FX-ITEM-13-003` / `008` / `009` / `005`。
- 12-005 leftover 仍 blocked（OS / digest 预像）。本页不消费 Seatbelt。

## 0. Leftover / blocker

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-13-005-01` Host-private FIFO 表 | apply/inspect/revoke + `assert_head`；shape-only path identity；无 touch | ITEM-13 / [`005-A`](./WO-ITEM-13-005-A.md) | **closed**（005-A `ready/done`）。整页仍 blocked |
| `BLOCK-13-005-02` durable storage + cross-process lease/journal | plan 唯一产品文件 `crates/prologue-storage/src/file_mutation_queue.rs`；CTR-008 expiry/heartbeat/journal | ITEM-13 后继；durable primitive 消费 ITEM-02 | **open。** 005-A `restart()` 清空，不能冒充跨进程 reclaim |
| `BLOCK-13-005-03` claim 前复验 proposal/fingerprint | CTR-008 Claim 前复验；HOLD persist 已验收。process-private 复验半边 closed by [`005-MATCH`](./WO-ITEM-13-005-MATCH.md)。matched 后再 LOCK closed by [`005-BIND`](./WO-ITEM-13-005-BIND.md)。matched 后再 NEXT closed by [`005-SEAL`](./WO-ITEM-13-005-SEAL.md)。matched 后再 SWAP 内容写 closed by [`005-HEAVE`](./WO-ITEM-13-005-HEAVE.md) | ITEM-13 / MATCH/BIND/SEAL/HEAVE closed | **open（durable claim 仍开）。** MATCH 只关 process-private head×held CAS。BIND/SEAL 只关 matched 后再 write-prep。HEAVE 关 matched 后再 Host-internal 内容写，不是 durable / started，不是 `FilePort.commitPatch` |
| `BLOCK-13-005-04` started 无 receipt reconcile | BEH-009；holder crash 后 started≠unstarted | ITEM-13 后继 | **open。** 005-A 无 `started` 态。对照 03-012-R：不得把 process-private 行写成 durable crash ledger |
| `BLOCK-13-005-05` 12-005 lease 产品 + 13-004 Host commit + 10-003 Grant | 真实写链仍开 | ITEM-12 / 13-004 / ITEM-10 | **open。** 本页不得发明 lease Host，不得把外国整页标 ready |
| `BLOCK-13-005-06` file-write Host topology | 无 008-D 对等的 write capability/command/ACL 委托 | ITEM-02 | **登记半边 closed**（[`WO-ITEM-02-027`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-027.md) `ready/done`：`file-write@1`、两 command/method、`prologue-host:file-write`、internal `createTauriFileWritePort`）。产品半边仍开。本页不得发明第五/第六 Host command，不得把本页标 ready |
| `BLOCK-13-005-07` 真实 touch / `FX-ITEM-13-005` crash-queue | replace/fence/receipt/queue lease kill windows | ITEM-13 后继 | **forbidden** 直至 12+13 写闸关闭。禁止占用 `FX-ITEM-13-003` / `008` / `009` / `005` |

### 为何不能把整页标 ready

1. CTR-008 / BEH-009 要求 lease expiry 后 unstarted reclaim、started 无 receipt reconcile。005-A 是 process-private，`restart` 后两种崩溃同形 `NOT_FOUND`。这正是 03-012 leftover 否决「假 durable」的理由，不是可再切的微表。
2. Plan 产品文件是 `prologue-storage/src/file_mutation_queue.rs`。005-A 只冻 host-tauri `#[path]` 表，不领 storage、不改 `sqlite.rs`。
3. Claim 复验 proposal 仍绑 13-004 Host persist。005-A 不解本行。
4. 用户硬规则：不得把 13-005 / 13-004 / 12-005 / 10-003 整页标 ready。

### 为何本轮冻了 005-A 而不是否决

FIFO 不必绑真实 path/touch/lease：queue key 消费已给出的 `identityFingerprint`。空 `classifyQueueV1` 过薄，未建。航海词 apply/inspect/revoke 留在同一页。

## 1. 功能与目标

Deliver Per-path FIFO file mutation queue and recovery with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-13-005 boundary.

> 005-A 只冻 Host-private FIFO 表。上句仍是整页候选，不代表 CTR-008 durable 已冻结。

## 2. 必要背景与系统边界

整页仍待设计。已冻结的半边只在 [`005-A`](./WO-ITEM-13-005-A.md)。明确整页不做：开放 builtin Tool、shell/eval、把 checkpoint/secret-scan 改可选、领取 12-005 Host plugin、改 roadmap、占用 `FX-ITEM-13-003` / `008` / `009`。

## 3. 架构位置与调用链

整页目标链仍是 Item `plan.md` ACT-005：canonical root/path + lease clock/journal → per-path FIFO → cross-process reclaim。005-A 只覆盖 process-private 入队/取消/head。后续链未冻。

## 4. 技术逻辑

整页未冻。禁止实现者补猜 storage schema、claim 状态机或 touch。

## 5. Contract

整页仍消费草稿 CTR-ITEM-13-008。已冻子集见 CTR-ITEM-13-016。执行者不得自行补 queue Port 或 durable 行语义。

## 6. 行为与边界

整页未冻。005-A 产品 allowlist 不得被本页扩大到 `prologue-storage`、`lib.rs` 或 write command。

## 7. 验收

整页无开工命令。005-A 的门只证明 process-private FIFO 表，不能当本页 DoD，也不能当 BEH-009 证据。

## 8. 失败与恢复

当前任何整页产品写入都属于越界。需要真实 write touch / 开放 command Tool / 绕过 12-005 / 把 process-private 行写成 durable reclaim 时停止。

## 9. 开工顺序

1. 005-A 已 `ready / done`。整页仍 `incomplete/blocked`。
2. 外国 02～07 关闭前，本页保持 `incomplete/blocked`。
3. 只有本页页首同时为 `ready / ready` 时，才允许领取 durable queue / claim / touch。
