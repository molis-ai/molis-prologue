# WO-ITEM-10-005 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-005` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发整页。** 独立切片 [`WO-ITEM-10-005-A`](./WO-ITEM-10-005-A.md) 已验收：safe snapshot get。独立切片 [`WO-ITEM-10-005-B`](./WO-ITEM-10-005-B.md) 已验收：Effect recovery view。独立切片 [`WO-ITEM-10-005-C`](./WO-ITEM-10-005-C.md) 已验收：Pending recovery view。独立切片 [`WO-ITEM-10-005-D`](./WO-ITEM-10-005-D.md) 已验收 leftover **PendingResponseReceipt 核心信封 Domain** 半边（闭集恰好 `{ ref, pendingRef, responseRevision, outcome, operationRef }`；必须调用 `validateExactRef`；`responseRevision` leftover 钉整数 `1..2147483647` 非 `-0` 且不要求等于 `ref.revision`；`outcome` leftover 钉三字面 `accepted|rejected|deferred`；`fingerprint` / `respondedAt` extra；不解 persist / Clock / facade / digest / 001 decoder wrap / 10-005 整页）。独立切片 [`WO-ITEM-10-005-TIME`](./WO-ITEM-10-005-TIME.md) 已验收 leftover **PendingResponseReceipt respondedAt 信封 Domain** 半边（闭集恰好 `{ ref, pendingRef, responseRevision, outcome, operationRef, respondedAt }`；必须抽出 005-D 五键；`respondedAt` leftover 钉 identity UTF-8 `1..256`；不解 Date；`fingerprint` extra；不解 persist / Clock / facade / digest / 缺 respondedAt 退回 005-D / 整包喂 005-D / 10-005 整页）。**本页仍 `incomplete/blocked`，不得标 ready。** leftover：public facade / Clock / persist / fingerprint digest。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

respond/get/reconcile public facade + safe projections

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
