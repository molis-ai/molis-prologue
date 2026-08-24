# WO-ITEM-16-002 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-16` / `ACT-ITEM-16-002` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

**不可开始开发。** 当前只有候选目标，尚未把 Item 级设计收敛成可执行任务。本页保持 `incomplete / blocked`。

### 2026-08-23 leftover 核对（16-001 leftover lookup + 13-004 leftover HOLD hash + 03-010 leftover structuredOutput.finalize 之后；不冻）

16-001 leftover `lookup_ready_by_checkpoint_id` 已交付。13-004 leftover 已消费该 shipped 函数并关 HOLD hash bind。03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 Opaque repository / Host Port：

- wrapping `lookup_ready_by_checkpoint_id` 当 13-004 leftover **过薄**。13-004 已消费。
- wrapping lookup 当 JS Port 无 Host topology **过薄**。duck-type Port 只投影 crate-internal lookup 仍无 16-owned 消费者（16-004 service 仍开）；`CheckpointRepositoryPort.get` 要 `CheckpointSnapshot` 不是 FACT 四键；`CheckpointHostPort.inspect` 要 pathRefs 不是 `checkpointId`。无 Host command topology。
- wrapping leftover-pin 当 rewind confirm / list / public facade **过薄**。16-003 durable / 16-005 list / 16-007 apply / 16-009 public 仍开。
- wrapping leftover-pin `structuredOutput.finalize` 当 checkpoint Port **过薄**。
- **KEEP_BLOCKED。** 禁止 `002-*`。不得占用 `FX-ITEM-16-001`～`038` / `CTR-ITEM-16-043`。不得把 16-001 / 16-002 / 13-004 / 12-005 整页标 ready。

### leftover remaining unique（2026-08-24 M3；KEEP_BLOCKED）

本 leftover remaining unique 仍是 Opaque repository / Host Port。16-001 leftover `lookup_ready_by_checkpoint_id` 已关且 13-004 已消费。wrapping lookup 当 JS Port 无 Host topology **过薄**；duck-type Port 无 16-owned 消费者（16-004 service 仍开）。`CheckpointRepositoryPort.get` 要 `CheckpointSnapshot` 不是 FACT 四键；`CheckpointHostPort.inspect` 要 pathRefs 不是 `checkpointId`。无 Host command topology。wrapping rewind confirm / list / public facade **过薄**。**KEEP_BLOCKED。** 禁止 `002-*`。页首保持 `incomplete/blocked`。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver Opaque checkpoint repository and Host ports with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-16-002 boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码；实现者不能自行补猜公共 API 或 Port 语义。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。
