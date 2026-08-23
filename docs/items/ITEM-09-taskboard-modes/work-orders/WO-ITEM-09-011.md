# WO-ITEM-09-011 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-09` / `ACT-ITEM-09-011` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

**不可开始开发整页。** 011-A～E 已验收 Goal closed validators/legacy persist-intent；011-F的 Goal-only CAS只保留为 legacy wire/回归证据，011-G的合法 legacy exact-read仍是必须兼容行为。`CTR-ITEM-09-041` / WO-002 已把 sole codec、authoritative snapshot/CAS/idempotency/event/migration归 ACT-002，并在其 exact allowlist内把 F/G 改为 frozen status-union Board mutation/query consumer：F恰调用011-E一次，G合法 legacy行返回原persistIntent。ACT-011 不再拥有 journal、codec、Store、cursor/digest验证或 recovery，也不得另建 011-H/第二事实源。

**唯一精确 blocker `BLOCK-09-011-01`：** 先等待 WO-002 `done/accepted` 提供稳定的内部 Goal mutation/query application；之后本父页仍需另行冻结 Goal public facade/真实 composition 与 `getGoal` projection的 exact owner/allowlist/验收。本页因此保持 `incomplete/blocked`；这不影响 WO-002 已 `ready/ready`。

开工前必须关闭 `BLOCK-09-011-01` 并补齐 parent Goal facade 的必要背景、架构调用链、文件范围、组合验收与测试命令；不得重复 WO-002 已冻结的持久化/事件/迁移设计。

## 1. 功能与目标

Add Goal as the TaskBoard-owned execution objective without creating a second goal repository or state owner.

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

- 当前状态下任何 011 parent/public 产品写入都属于越界；WO-002 writer只按其自身 allowlist改 F/G consumer。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。
