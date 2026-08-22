# WO-ITEM-09-002 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-09` / `ACT-ITEM-09-002` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M4` |

## 当前结论

**不可开始开发整页。** 独立切片 [`WO-ITEM-09-002-A`](./WO-ITEM-09-002-A.md) 已验收 CreateBoard 命令闭集 Domain 半边。独立切片 [`WO-ITEM-09-002-B`](./WO-ITEM-09-002-B.md) 已验收 leftover **TaskNodeDraft 闭集 Domain** 半边（不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-C`](./WO-ITEM-09-002-C.md) 已验收 leftover **DependencyDraft 闭集 Domain** 半边（不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-D`](./WO-ITEM-09-002-D.md) 已验收 leftover **add-nodes 命令闭集 Domain** 半边（必须调用 002-B/C，不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-E`](./WO-ITEM-09-002-E.md) 已验收 leftover **replace-dependencies 命令闭集 Domain** 半边（不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-F`](./WO-ITEM-09-002-F.md) 已验收 leftover **start-node 命令闭集 Domain** 半边（不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-G`](./WO-ITEM-09-002-G.md) 已验收 leftover **complete-node 命令闭集 Domain** 半边（不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-H`](./WO-ITEM-09-002-H.md) 已验收 leftover **fail-node 命令闭集 Domain** 半边（不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-I`](./WO-ITEM-09-002-I.md) 已验收 leftover **cancel-node 命令闭集 Domain** 半边（不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-J`](./WO-ITEM-09-002-J.md) 已验收 leftover **cancel-board 命令闭集 Domain** 半边（不 persist、不发明 fingerprint、不标本页 ready）。独立切片 [`WO-ITEM-09-002-K`](./WO-ITEM-09-002-K.md) 已验收 leftover **listNodes `states` 错误映射 Domain** 半边（`LIMIT_INVALID`，不 persist、不发明 `STATES_INVALID`、不标本页 ready）。独立切片 [`WO-ITEM-09-002-L`](./WO-ITEM-09-002-L.md) 已落地 leftover **listNodes 002-K+boardRef 信封 Domain** 半边（必须抽出 `{ states }`；`boardRef` leftover 钉 ExactRef `"task-board"`；不解 limit / afterCursor / persist；未标 ACCEPT）。独立切片 [`WO-ITEM-09-002-M`](./WO-ITEM-09-002-M.md) 已落地 leftover **listNodes 002-L+limit 信封 Domain** 半边（必须抽出 `{ states, boardRef }`；只把 `{ limit }` 交给 001-B；不解 afterCursor / persist；未标 ACCEPT）。**本页仍 `incomplete/blocked`，不得标 ready。** persist / journal / subscribe / afterCursor 仍开。BoardCommand 变体 Domain 已关完。不得把 001 整页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Board command/query service；stable snapshot/page/events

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
