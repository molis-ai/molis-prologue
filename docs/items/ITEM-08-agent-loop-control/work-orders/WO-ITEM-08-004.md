# WO-ITEM-08-004 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发整页。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-004` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发整页。** 不得标 `ready/ready`。完整 ACT-004 仍含 model→broker 真调度、Loop driver port、Host/broker execute 与 scripted-loop 整表。

独立切片 [`WO-ITEM-08-004-A`](./WO-ITEM-08-004-A.md) 已 `done`：只交付 observation→next-turn 信封 Domain 编译。**本页仍 `incomplete/blocked`，不得标 ready。** 03-012 / 14-004 / 10-002 / 12-005 不得借本页标 ready。

## leftover（004 整页仍开）

**本轮已交付的 Domain 半边：**

- 004-A：`compileNextTurnObservationEnvelopeV1` 已 `done`。闭集 calls+observations → `continue` 信封或 `reconcile`。fixture `FX-ITEM-08-020`。不调 Host / broker。

**本轮明确不另冻：**

- **model→broker / Loop driver port（CTR-ITEM-08-006 整表）**：`wait-input|terminal`、`MAX_ITERATIONS_REACHED`、`MODEL_CALL_FAILED` 绑 03-012 execute（不可达）、006 迭代记账接线与 10 Pending。冻整表会提前冻不稳定后继。
- **001 lifecycle 航海词孪生 / 空 classify**：`mark-awaiting-tools` / `observationsCommitted` 布尔已在 001。再切一层 turn 状态 classify 不关 leftover。
- **14-004-C 提交序孪生**：004-C 已按 `logicalIndex` 排序。本刀只做集合级 bijection / cancelled 规则，不得再切一个只 sort 的微函数。
- **14 真实 dispatch / observation persist**：被 12-005 / 13-004 / 14-003 leftover 挡住。规则禁止在此开放写/命令 Tool dispatch。
- **10-002 verified hash**：不得假装可冻。

**整页仍开、不得标 ready：**

- `agent-loop.ts` Application orchestrator
- `model-caller.ts` / `tool-broker.ts` / `pending-owner.ts`
- 发网、Host execute、14 真实 dispatch
- `FX-ITEM-08-002` scripted-loop / `FX-ITEM-08-004` crash fences（归 008）
- CTR-006 `continue|wait-input|terminal|reconcile` 全决策

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。A 切片不替代本页。

## 1. 功能与目标

loop orchestrator；model→broker→observation→next turn 稳定 transcript

> 这是候选描述，不代表 Contract 已冻结。004-A 只冻 observation 信封半边。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。004-A 不替代本页。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码整页；实现者不能自行补猜公共 API 或 Port 语义。004-A 只实现 CTR-ITEM-08-022。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。

## 8. 失败与恢复

- 当前状态下除已 ready 的 004-A 外，任何整页产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 不得借 004-A 把本页标 ready。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改整页代码。
4. `WO-ITEM-08-004-A` 只领自己的 allowlist，不得改本页页首。
