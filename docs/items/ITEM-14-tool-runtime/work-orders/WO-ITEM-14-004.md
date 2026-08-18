# WO-ITEM-14-004 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-004` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发整页。** 不得标 `ready/ready`。完整 ACT-004 仍含真实 dispatch、occurredAt journal persist、sibling 运行时接线与 fingerprint 复验。

独立切片 [`WO-ITEM-14-004-A`](./WO-ITEM-14-004-A.md) 已 `done/accepted`：只交付 Domain 波次分类。独立切片 [`WO-ITEM-14-004-B`](./WO-ITEM-14-004-B.md) 已验收 sibling cancel 表。独立切片 [`WO-ITEM-14-004-C`](./WO-ITEM-14-004-C.md) 已 `done`：只交付 Domain completion 提交序（`occurredAtMs` 是事实，不调 ClockPort）。**本页仍 `incomplete/blocked`，不得标 ready。** 13-004 / 10-002 / 12-005 / 08-004 不得借本页标 ready。

## leftover（004 整页仍开）

**已关闭的 Domain 半边：**

- 004-A：`classifyToolScheduleV1` 波次。fixture `FX-ITEM-14-010`。
- 004-B：`classifyToolSiblingCancelV1` sibling 表。fixture `FX-ITEM-14-013`。
- 004-C：`classifyToolCompletionOrderV1` commit 序。`occurredAt` / Clock 边界的纯 Domain 分类。fixture `FX-ITEM-14-015`。墙钟倒序不得改 `commitRefs`。

**本轮明确不另冻：**

- **A+B 组合纯函数**：004-B 不读依赖图、不收 `failedRef`、不调用 004-A。波次打洞 vs 重装箱、sibling 是否跨波，合同未写死。不得假装一次收口。
- **dispatch 信封 Domain**：下一波何时可发，依赖「前波是否终态」与 fingerprint 复验。真实 execute 被 12-005 / 13-004 挡住；规则禁止在 12+13 通过前开放写/命令 Tool dispatch。003-B 已有单 call `begin-dispatch` 状态，004 再冻 scheduler 信封会与未冻的波次完成门打架。
- **fingerprint 复验**：依赖 `BLOCK-10-002-02`（permission snapshot hash / verified `{ref,hash}` handoff）。不得假装可冻。

**整页仍开、不得标 ready：**

- `tool-scheduler.ts` 真实 dispatch 与 `resource-locks.ts` 运行时租约
- ITEM-04 journal persist / transcript 真写入
- same-lock 下一波前的 fingerprint 复验
- 写/命令 Tool 真实 execute（等 12-005 + 13-004）
- 08-004 agent-loop 对 observation 的消费接线

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver Conflict-aware parallel Tool scheduler with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-14-004 boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。A/B/C 三份独立切片不替代本页。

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

- 当前状态下任何产品写入都属于越界。整页实现必须等 leftover 关闭。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。不得借 004-C 把本页标 ready。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。
