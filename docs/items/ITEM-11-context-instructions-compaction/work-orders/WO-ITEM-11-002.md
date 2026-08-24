# WO-ITEM-11-002 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-11` / `ACT-ITEM-11-002` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M4` |

## 当前结论

**不可开始开发整页。** 不得标 `ready/ready`。完整 ACT-002 含 nested resolver、glob match 与 path I/O。

独立切片 [`WO-ITEM-11-002-A`](./WO-ITEM-11-002-A.md) 已验收 Rules `mode` 四字面。独立切片 [`WO-ITEM-11-002-B`](./WO-ITEM-11-002-B.md) 现为 `ready / ready`：只关 pre-loaded snapshot 的 nested precedence（scope / four-mode 注入 / 同目录冲突 / 更深覆盖 / fingerprints）。**本页仍 `incomplete/blocked`，不得标 ready。** 08-004 / 13-004 / 11-001 不得借本页标 ready。不得占用 `FX-ITEM-11-002`。

### leftover remaining unique（2026-08-24；002-B 已冻 nested precedence）

002-A mode 分类已关。本轮领取的独立可观察半边是 nested precedence resolver：path-body-read / Tokenizer / Session CAS 诚实 out of scope；glob/auto 命中收成 caller 预计算布尔，不发明 dialect。父页剩余 unique：

| remaining unique | owner | 状态 |
|---|---|---|
| glob 方言与真实 display-path pattern match | ITEM-11 ACT-002 | open；不得 import ITEM-12 Policy glob |
| auto matcher（mode + safe file metadata + explicit intents） | ITEM-11；safe file metadata producer = ITEM-13 | open |
| instruction-loader / 虚拟 bundle / 真实 discovery | ITEM-11 `instruction-loader.ts`；path/read = ITEM-13 | open |
| `ContextSourcePort` | ITEM-32 独占 `packages/sdk/src/context-source/**`；本 Item 不得在 `agent/ports/context-source-port.ts` 另立第二 owner | open |
| persisted `context-rule-receipt` / `FX-ITEM-11-002` | ACT-002 整页 + ITEM-04 Session | open |

禁止 `002-C` 本轮。不得把 002 整页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver Nested instruction and scoped-rule resolver with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-11-002 boundary.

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
