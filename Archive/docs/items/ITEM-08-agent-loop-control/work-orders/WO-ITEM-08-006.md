# WO-ITEM-08-006 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-006` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。完整 ACT-006 含 persist ledger 与 loop 消费。

独立切片 [`WO-ITEM-08-006-A`](./WO-ITEM-08-006-A.md) / [`WO-ITEM-08-006-B`](./WO-ITEM-08-006-B.md) / [`WO-ITEM-08-006-C`](./WO-ITEM-08-006-C.md) 已 `done/accepted`。**本页仍 `incomplete/blocked`，不得标 ready。** 完整 ACT-006 仍缺 loop 消费与 03-017。08-004 不得借本页标 ready。

### 2026-08-23 leftover 核对（本轮；不冻）

08-009 leftover 已把 Run-derived facts → persist consume 关了。本页若再冻「读 Run 再 persistAgentBudgetV1」会与 006-B（第二 kind CAS、不读 Run）加一层过薄包装，仍不解 03-017 public 与 unknown 全额入账的 loop 接线。不得新建 `006-D`。不得把 006 / 12-005 / 04-011 整页标 ready。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 产品之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 loop 消费 / 03-017：

- wrapping leftover-pin finalize 当 budget ledger **过薄**。03-017 仍 `incomplete / blocked`。
- wrapping leftover-pin 006-B 再 persist **过薄**。
- **KEEP_BLOCKED。** 不得新建 `006-D`。不得把 006 / 12-005 / 04-011 / 03-010 整页标 ready。

### leftover remaining unique（2026-08-24；KEEP_BLOCKED）

本 leftover remaining unique 仍是 loop 消费 + 03-017。006-A/B/C 已关。本轮再核独立可观察半边：08-009 leftover consume、08-010 leftover verify、08-008 leftover remaining unique `journal.append` 已关。对照 `03-012-S`：只有「独立可观察半边 + 外国 blocker 可诚实标 out of scope」才能冻。本 leftover 不是那种半边。wrapping leftover-pins as loop orchestrator / native ledger / public facade / typed `T` **过薄**。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping leftover-pin 006-B 当「读 Run 再 persistAgentBudgetV1」 | **过薄，不冻** | 009 leftover consume 关的是 009-B 不读 Run 的资格 facts。006-B 已是第二 kind CAS、不读 Run。再包一层不解 03-017 public 与 unknown 全额入账。不得新建 `006-D` |
| wrapping leftover-pin `driveScriptedAgentTurnV1` 当 persistAgentBudget | **过薄，不冻** | wrapping leftover-pins as loop orchestrator。今天 `model.complete` 闭集只有 `kind`（tools 加 `calls`/`siblingFailurePolicy`），无 usage facts。journal.append leftover-pin 无 observation refs。03-017 仍 `incomplete/blocked`。shipped `createModelCallV1` 无 `budget`/`reserve` |
| wrapping leftover-pin 006-C get 再当产品 | **过薄，不冻** | get 已交付 |
| wrapping leftover-pin `startAgentRunV1` 当 `initialLedger` | **过薄，不冻** | 001 Run 闭集禁止 `budgetReceiptRef`。006-B 禁止改 `start-agent.ts` |
| wrapping leftover-pin 当 public facade / typed `T` / native ledger | **不能冻** | 禁止 wrapping leftover-pins as public barrels / typed `T` / native ledger。`WO-ITEM-04-011` 仍 `incomplete/blocked` |

**KEEP_BLOCKED。** 本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。不得把 08-006 / 07-009 / 04-011 / 03-019 / 05-012 整页标 ready。不得占用 `FX-ITEM-08-002`。禁止 `006-D`。

### 2026-08-24 M3 leftover-check（13-008-A / 14-008 leftover unique 冻结之后；不冻）

本 leftover remaining unique 仍是 loop 消费 + 03-017。006-A/B/C 已关。`model.complete` 仍无 usage facts。03-017 仍 `incomplete/blocked`。wrapping 006-B persist / `driveScriptedAgentTurnV1` 当 loop orchestrator / native ledger / public facade / typed `T` **过薄**。**KEEP_BLOCKED。** 页首保持 `incomplete/blocked`。禁止 `006-D`。不得占用 `FX-ITEM-08-002`。不得把 08-006 父页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

reservation ledger；unknown 按 full reservation commit，不退款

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
