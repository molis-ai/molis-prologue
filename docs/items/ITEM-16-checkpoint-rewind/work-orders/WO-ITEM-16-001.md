# WO-ITEM-16-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-16` / `ACT-ITEM-16-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

**不可开始开发整页。** 不得标 `ready/ready`。完整 ACT-001 含 checkpoint/rewind state machine。

独立切片 [`WO-ITEM-16-001-A`](./WO-ITEM-16-001-A.md)～[`WO-ITEM-16-001-J`](./WO-ITEM-16-001-J.md) 已 `done/accepted`。[`WO-ITEM-16-001-K`](./WO-ITEM-16-001-K.md) 已 `done`：已实现 Host-private snapshot 表半边（注入 bytes，`#[path]`，不领写 command、不 list）。独立切片 [`WO-ITEM-16-001-CREATE`](./WO-ITEM-16-001-CREATE.md) 已验收 leftover **create 输入信封 Domain** 半边（闭集恰好 `{ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey }`；必须抽出 `{ reason }` 调用 001-D；三枚 ExactRef leftover；不解 persist / Host / targetRefs / 001 整页）。独立切片 [`WO-ITEM-16-001-PREVIEW`](./WO-ITEM-16-001-PREVIEW.md) 已验收 leftover **rewind preview 输入信封 Domain** 半边（闭集恰好 `{ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey }`；两枚 ExactRef leftover；`conflictPolicy` leftover 钉字面 `"fail"`；不解 persist / Host / 调用 CREATE / 001 整页）。独立切片 [`WO-ITEM-16-001-CONFIRM`](./WO-ITEM-16-001-CONFIRM.md) 已验收 leftover **rewind confirm 输入信封 Domain** 半边（闭集恰好 `{ proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey }`；两枚 ExactRef leftover；不解 persist / Host / 调用 PREVIEW / 001 整页）。独立切片 [`WO-ITEM-16-001-SNAP`](./WO-ITEM-16-001-SNAP.md) 已验收 leftover **Checkpoint snapshot 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision }`；四枚 ExactRef leftover；`schemaVersion` leftover 钉数字 `1`；不解 persist / Host / state 转移 / 抽出 CREATE / 001 整页）。独立切片 [`WO-ITEM-16-001-TIME`](./WO-ITEM-16-001-TIME.md) 已验收 leftover **Checkpoint snapshot createdAt 信封 Domain** 半边（闭集恰好 SNAP 六键 + `createdAt`；必须抽出 SNAP 六键；`createdAt` leftover 钉 identity；不解 Date / persist / Host / 抽出 CREATE / 缺 createdAt 退回 SNAP / leftover 钉 parentCheckpointRef / 001 整页）。独立切片 [`WO-ITEM-16-001-PARENT`](./WO-ITEM-16-001-PARENT.md) 已验收 leftover **Checkpoint snapshot parentCheckpointRef 信封 Domain** 半边（闭集恰好 TIME 七键 + `parentCheckpointRef`；必须抽出 TIME 七键；`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`；不解 Date / persist / Host / 抽出 SNAP / 缺 parentCheckpointRef 退回 TIME / leftover 钉 state / 001 整页）。独立切片 [`WO-ITEM-16-001-PROPOSAL`](./WO-ITEM-16-001-PROPOSAL.md) 已验收 leftover **Rewind proposal 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt }`；三枚 ExactRef leftover；`expiresAt` leftover 钉 identity；不解 persist / Host / entries / fingerprint / 抽出 PREVIEW / 001 整页）。独立切片 [`WO-ITEM-16-001-TRACE`](./WO-ITEM-16-001-TRACE.md) 已验收 leftover **Rewind snapshot 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, revision, proposalRef, effectRef }`；三枚 ExactRef leftover；不解 persist / Host / leftover 钉 state / 抽出 PROPOSAL / 001 整页）。独立切片 [`WO-ITEM-16-001-COVER`](./WO-ITEM-16-001-COVER.md) 已验收 leftover **Checkpoint snapshot coveredCount 信封 Domain** 半边（闭集恰好 TIME 七键 + `coveredCount`；必须抽出 TIME 七键；`coveredCount` leftover 钉整数 `0..2147483647` 非 `-0`；extra `parentCheckpointRef` 仍 extra；wrapping leftover 已由 JOIN 领取；extra-parent 仍为 COVER extra；不解 Date / persist / Host / 抽出 PARENT / 缺 coveredCount 退回 TIME / leftover 钉 excludedCount / leftover 钉 state / 001 整页）。独立切片 [`WO-ITEM-16-001-SKIP`](./WO-ITEM-16-001-SKIP.md) 已验收 leftover **Checkpoint snapshot excludedCount 信封 Domain** 半边（闭集恰好 COVER 八键 + `excludedCount`；必须抽出 COVER 八键；`excludedCount` leftover 钉整数 `0..2147483647` 非 `-0`；不解 Date / persist / Host / 抽出 TIME / 缺 excludedCount 退回 COVER / leftover 钉数组 / leftover 钉 state / 001 整页）。独立切片 [`WO-ITEM-16-001-LINE`](./WO-ITEM-16-001-LINE.md) 已验收 leftover **Checkpoint snapshot SKIP+parentCheckpointRef 信封 Domain** 半边（闭集恰好 SKIP 九键 + `parentCheckpointRef`；必须抽出 SKIP 九键；`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`；不解 Date / persist / Host / 缺 parentCheckpointRef 退回 SKIP / 抽出 PARENT/COVER/TIME / leftover 钉数组 / leftover 钉 state / 001 整页）。独立切片 [`WO-ITEM-16-001-JOIN`](./WO-ITEM-16-001-JOIN.md) 已验收 leftover **Checkpoint snapshot COVER+parentCheckpointRef 信封 Domain** 半边（闭集恰好 COVER 八键 + `parentCheckpointRef`；必须抽出 COVER 八键；`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`；PARENT 已 leftover 钉 TIME+parentCheckpointRef 兄弟信封；JOIN 抽出 COVER 不是 wrapping PARENT leftover-pin coveredCount；不解 Date / persist / Host / 缺 parentCheckpointRef 退回 COVER / 抽出 PARENT/SKIP/LINE/TIME / leftover 钉数组 / leftover 钉 state / 001 整页）。独立切片 [`WO-ITEM-16-001-CAPTURE`](./WO-ITEM-16-001-CAPTURE.md) 已实现 leftover **Host-internal disk capture** 半边（同一 native 调用内 `assert_path` + no-follow 读盘 + 001-K `apply`；无新 command；不调 `SandboxLeaseState.assert_active`）。独立切片 [`WO-ITEM-16-001-SHOT`](./WO-ITEM-16-001-SHOT.md) 已验收 leftover **Host inspect 九键 Domain** 半边。独立切片 [`WO-ITEM-16-001-FACT`](./WO-ITEM-16-001-FACT.md) 已验收 leftover **Host `assert_ready` 四键 Domain** 半边。独立切片 [`WO-ITEM-16-001-DRAW`](./WO-ITEM-16-001-DRAW.md) 已验收 leftover **CAPTURE 输入七键 Domain** 半边（不是 CAPTURE wrap，不是 leftover 钉 `state`）。独立切片 [`WO-ITEM-16-001-PACK`](./WO-ITEM-16-001-PACK.md) 已验收 leftover **001-K apply 输入七键 Domain** 半边（不是 001-K wrap，不是 leftover 钉 `state`）。独立切片 [`WO-ITEM-16-001-REEF`](./WO-ITEM-16-001-REEF.md) 已验收 leftover **001-K revoke 输入三键 Domain** 半边（不是 001-K wrap，不是 leftover 钉 `state`）。独立切片 [`WO-ITEM-16-001-PEER`](./WO-ITEM-16-001-PEER.md) 已验收 leftover **001-K inspect 输入两键 Domain** 半边（不是 001-K wrap，不是 SHOT wrap，不是 leftover 钉 `state`）。**本页仍 `incomplete/blocked`，不得标 ready。** leftover：toolReceiptRefs / effectRefs 数组界未写；persist；state 转移表；list / per-file；16-003 durable；secret-scan / Grant / Host commit 仍开。13-004 / 10-002 / 12-005 不得借本页、001-K、CAPTURE、SHOT、FACT、DRAW、PACK、REEF 或 PEER 标 ready。001-K 注入、CAPTURE 读盘、SHOT 九键、FACT 四键、DRAW 七键、PACK 七键、REEF 三键与 PEER 两键都不得被当成 13-004 的 `checkpointRef` ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 0. Leftover / blocker

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-16-001-01` Domain / persist / get / index | A～J 分类、三态/六态、reason、record、exact get、session 索引 | ITEM-16 / 001-A～J | **closed**（accepted） |
| `BLOCK-16-001-02` Host-private snapshot 表 | process-private apply/inspect/revoke + `assert_ready`；注入 bytes，不读盘 | ITEM-16 / [`001-K`](./WO-ITEM-16-001-K.md) | **已实现**（001-K `done`）。不关整页 |
| `BLOCK-16-001-03` disk capture / 13 file-read touch | 真实读盘要 `files.rs`；native path touch 仍可能绑 12-005 lease | ITEM-16 / [`001-CAPTURE`](./WO-ITEM-16-001-CAPTURE.md) 读盘半边；lease `assert_active` 仍归 13-004 write | **读盘半边已实现**（001-CAPTURE `ready/done`：Host-internal `assert_path` + no-follow 读 + 001-K apply；无新 command）。**不**关 12-005 `assert_active`，**不**关 13-004 `checkpointRef` ready。001-K 不领。不得发明读盘 command |
| `BLOCK-16-001-04` per-file planned/started | rewind dispatch 五态矩阵 | ITEM-16 后继 | **open。** 001-K 单条 snapshot handle 不是 per-file |
| `BLOCK-16-001-05` list / cursor | session 过滤、cursor 编解码、public snapshot 投影 | ITEM-16 / 003·005 | **open。** 001-I/J 索引不是 list |
| `BLOCK-16-001-06` 16-003 durable blob | `prologue-storage/src/checkpoint/` 持久化 | ITEM-16 / 16-003 | **open。** 001-K restart 清空，不是权威 |
| `BLOCK-16-001-07` 13-004 / 12-005 整页 | 写拓扑、lease 产品接线仍开 | ITEM-13 / ITEM-12 | **open。** file-write **登记**半边已由 [`WO-ITEM-02-027`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-027.md) 关闭；产品/touch/lease 仍开。本页不得标它们 ready |
| `BLOCK-16-001-08` 写 command / 02 write topology | 无 checkpoint/write Host command | ITEM-02 | **write 登记半边 closed**（[`WO-ITEM-02-027`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-027.md) `file-write@1` 两 command；accepted 仍 42/13）。checkpoint Host command 仍开。001-K 不领、不改 42/13，不得发明读盘 command |

`BLOCK-16-001-02` 只关 Host-private 表半边。03～08 足以阻止整页 ready。不要用 fixture/Mock/注入 bytes 冒充 disk / write / lease。

## 1. 功能与目标

Deliver Checkpoint, rewind and file-support domain state with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-16-001 boundary.

> 这是候选描述，不代表 Contract 已冻结。001-A～J / 001-K 只关闭上表已标半边。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

已冻半边只在对应字母切片。整页仍不做：开放写/command Tool、disk capture、list、把 13-004 / 12-005 标 ready。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

001-K 只覆盖 `#[path] CheckpointSnapshotState`；不进 `lib.rs` / JS Port。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

整页未冻。禁止实现者从 001-K 补猜 disk / per-file / list。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码整页；已冻子集见 CTR-ITEM-16-012～022。执行者不能自行补猜 public facade 或 HostPort disk 语义。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

整页未冻。001-K 产品 allowlist 不得被本页扩大到写 command / `files.rs`。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。

整页无开工命令。001-K 的门只证明 Host-private 表，不能当本页 DoD。

## 8. 失败与恢复

- 当前状态下任何整页产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。
- 需要真实 write touch / 开放 command Tool / 绕过 12-005 / 把本页标 ready 时停止。

## 9. 开工顺序

1. 001-A～J 已 accepted；001-K 已 `done`。Host-private 表半边已实现，整页仍 blocked。
2. 外国 03～08 关闭前，本页保持 `incomplete/blocked`。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改整页代码。
