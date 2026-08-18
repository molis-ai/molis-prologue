# WO-ITEM-07-009 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-07` / `ACT-ITEM-07-009` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。`WO-ITEM-18-001-E` 已验收 preset 三字面，**不解** 本页。本页仍是 refinement + Character execution profile → frozen receipt，不是再切一个 classify。

| ID | 事实 | 状态 |
|---|---|---|
| `BLOCK-07-009-01` | `ModelReasoningEffort` 闭集与非法码的 owner 是 ITEM-03，本页不得复制 | **closed**（`WO-ITEM-03-010-B` `done/accepted`：`classifyModelReasoningEffortV1`。本页只 import，不复制 union） |
| `BLOCK-07-009-02` | `SandboxMode` / posture ceiling 的 owner 是 ITEM-12，本页不得复制 | **closed**（`WO-ITEM-12-001-A` `done/accepted`：`classifySandboxModeV1`。posture→ceiling 已在 12-003。本页只 import，不复制 union） |
| `BLOCK-07-009-03` | profile fingerprint 算法未写死；禁止发明 digest | **公式半边已关**（[`WO-ITEM-07-009-A`](./WO-ITEM-07-009-A.md) `done/accepted`）。**merge 半边已关**（[`WO-ITEM-07-009-B`](./WO-ITEM-07-009-B.md)）。**deny 求交半边已关**（[`WO-ITEM-07-009-C`](./WO-ITEM-07-009-C.md)）。**clip 半边已关**（[`WO-ITEM-07-009-E`](./WO-ITEM-07-009-E.md)）。**receipt 名投影半边已关**（[`WO-ITEM-07-009-F`](./WO-ITEM-07-009-F.md) `done/accepted`）。**非 live ref 绑定半边已关**（[`WO-ITEM-07-009-G`](./WO-ITEM-07-009-G.md) `done/accepted`）。**live-registry Port 半边已冻**（[`WO-ITEM-07-009-H`](./WO-ITEM-07-009-H.md) `ready/ready`）。createRuntime 接线仍开 |
| `BLOCK-07-009-04` | 18-E 只证明 `{ preset }`，不解 effort/sandbox/merge/receipt | **closed**（消费方，不是本页开工条件） |

精确后继：`BLOCK-07-009-01/02` 已关。独立切片 [`WO-ITEM-07-009-A`](./WO-ITEM-07-009-A.md) / [`009-B`](./WO-ITEM-07-009-B.md) / [`009-C`](./WO-ITEM-07-009-C.md) / [`009-D`](./WO-ITEM-07-009-D.md) / [`009-E`](./WO-ITEM-07-009-E.md) / [`009-F`](./WO-ITEM-07-009-F.md) 已验收。[`009-G`](./WO-ITEM-07-009-G.md) 已验收。[`009-H`](./WO-ITEM-07-009-H.md) 已冻 `ready/ready`。effort/sandbox 全序 / createRuntime 接线仍开。**本页仍 `incomplete/blocked`，不得标 ready。** 不得把 07-009 / 18-001 / 10-002 / 08-004 / 12-005 标 ready。

## 1. 功能与目标

Resolve refinement and Character execution profile inputs into the same frozen Agent execution receipt used by the Run.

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
