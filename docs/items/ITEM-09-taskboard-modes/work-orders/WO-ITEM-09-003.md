# WO-ITEM-09-003 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-09` / `ACT-ITEM-09-003` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M4` |

## 当前结论

**不可开始开发整页。** 独立切片 [`WO-ITEM-09-003-A`](./WO-ITEM-09-003-A.md) 已验收 leftover **`PLAN_TOO_LARGE` 量纲 Domain** 半边（`nodes 0..32` / `deps 0..64`，不 persist、不验成员 draft、不标本页 ready）。独立切片 [`WO-ITEM-09-003-B`](./WO-ITEM-09-003-B.md) 已验收 leftover **graph 成员解码 Domain** 半边（必须调用 003-A / 002-B / 002-C；不解 ingest 整命令 / Policy / persist）。独立切片 [`WO-ITEM-09-003-C`](./WO-ITEM-09-003-C.md) 已验收 leftover **ingest 003-B+runRef 信封 Domain** 半边（必须抽出 003-B 两键；`runRef` leftover 钉 ExactRef `"agent-run"`；不解 turnRef / planHash / budget / Policy / persist）。独立切片 [`WO-ITEM-09-003-D`](./WO-ITEM-09-003-D.md) 已闭合 leftover **ingest 003-C+turnRef 信封 Domain** 半边（必须抽出 003-C 三键；`turnRef` leftover 钉 ExactRef `"agent-turn"`；不解 planResourceRef / planHash / budget / Policy / persist）。独立切片 [`WO-ITEM-09-003-E`](./WO-ITEM-09-003-E.md) 已验收 leftover **ingest 003-D+planResourceRef 信封 Domain** 半边（必须抽出 003-D 四键；`planResourceRef` leftover 钉 ExactRef `"result-resource"`；不解 planHash / budget / Policy / persist）。独立切片 [`WO-ITEM-09-003-F`](./WO-ITEM-09-003-F.md) 已验收 leftover **ingest 003-E+failurePolicy 信封 Domain** 半边（必须抽出 003-E 五键；`failurePolicy` leftover 钉 closed-literal，必须调用 001-A；不解 planHash / budget / persist / idempotencyKey）。独立切片 [`WO-ITEM-09-003-G`](./WO-ITEM-09-003-G.md) 已验收 leftover **ingest 003-F+idempotencyKey 信封 Domain** 半边（必须抽出 003-F 六键；`idempotencyKey` leftover 钉 identity UTF-8 `1..256`；不解 planHash / budget / persist）。独立切片 [`WO-ITEM-09-003-H`](./WO-ITEM-09-003-H.md) 已验收 leftover **ingest 003-G+planHash 信封 Domain** 半边（必须抽出 003-G 七键；`planHash` leftover 钉 identity UTF-8 `1..256`，不算 digest；不解 budget / persist / digest tag）。独立切片 [`WO-ITEM-09-003-I`](./WO-ITEM-09-003-I.md) 已验收 leftover **ingest 003-H+budget 信封 Domain** 半边（必须抽出 003-H 八键；`budget` leftover 钉 AgentBudget 维界；不解 persist / digest tag）。独立切片 [`WO-ITEM-09-003-J`](./WO-ITEM-09-003-J.md) 已验收 leftover **ingest 003-I+boardRef 信封 Domain** 半边（必须抽出 003-I 九键；`boardRef` leftover 钉 ExactRef `"task-board"`；不解 expectedBoardRevision / persist / digest tag）。独立切片 [`WO-ITEM-09-003-K`](./WO-ITEM-09-003-K.md) 已验收 leftover **ingest 003-J+expectedBoardRevision 信封 Domain** 半边（必须抽出 003-J 十键；`expectedBoardRevision` leftover 钉整数 `1..2147483647` 非 `-0`；不解 persist / digest tag）。**本页仍 `incomplete/blocked`，不得标 ready。** ingest 整命令（persist / digest tag）仍开。不得把 001 / 002 / 20-001 / 31-001 整页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

atomic Plan ingestion；invalid graph leaves zero nodes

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
