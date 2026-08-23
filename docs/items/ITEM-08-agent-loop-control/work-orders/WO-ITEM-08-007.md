# WO-ITEM-08-007 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-007` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。完整 ACT-007 含 subscribe 与 ITEM-04 cursor。

独立切片 [`WO-ITEM-08-007-A`](./WO-ITEM-08-007-A.md) 已 `done/accepted`：只交付 Domain closed payload 投影。独立切片 [`WO-ITEM-08-007-B`](./WO-ITEM-08-007-B.md) 已验收 `limit` / `bufferSize` `1..1000`。**本页仍 `incomplete/blocked`，不得标 ready。** 完整 ACT-007 仍缺 subscribe / cursor。08-004 / 10-002 不得借本页标 ready。

### 2026-08-23 leftover 核对（本轮；不冻）

007-A projector 与 007-B window 已 `ready/done`。ITEM-04 ACT-006 canonical subscribe 已 `ready/done`。本轮核对：

- **不能冻本页 ready。** 剩余 08-owned unique 仍是 Agent 投影订阅：CanonicalEvent → 007-A 事实映射、`runRef` → `event-stream` 身份，均未冻。再冻「007-B 后再调 007-A」过薄，不解 cursor owner。
- **不得新建 `007-C`。**
- **不得占用** `FX-ITEM-08-002`。不得把 12-005 / 04-011 / 08-006 整页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Agent event projector；不写 sequence/cursor owner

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
