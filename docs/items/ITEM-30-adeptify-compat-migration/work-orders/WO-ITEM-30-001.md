# WO-ITEM-30-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-30` / `ACT-ITEM-30-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M8` |

## 当前结论

**不可开始开发。** leftover ACT-001 仍捆着 freezeSnapshot、API Report 复算、external evidence verifier（CTR-015/016）与 live consumer HEAD。外国 blocker（Elsewhere lock `ebd723…` vs HEAD `3ddfb1…`、目标 revision 未确认、live Host、双写 cutover、WO-008～011 投影）未解除。

独立切片 [`WO-ITEM-30-001-A`](./WO-ITEM-30-001-A.md) 已验收已捕获 JSON 的 5/442/289 闭包 Domain 半边。独立切片 [`WO-ITEM-30-001-B`](./WO-ITEM-30-001-B.md) 已验收注入 catalog 的 target Contract 闭集 Domain 半边。**本页保持 `incomplete/blocked`，不得标 ready。** 不得把 002 / 015 / 016 整页标 ready。

## 1. 功能与目标

Implement the ITEM-30 snapshot/inventory validators from the frozen 5-entrypoint/442-row/289-symbol Adeptify surface contract without creating a legacy runtime owner.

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
