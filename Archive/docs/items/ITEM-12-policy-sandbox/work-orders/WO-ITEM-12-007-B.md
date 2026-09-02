# WO-ITEM-12-007-B 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-12` / `ACT-ITEM-12-007` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |

## 当前结论

**不可开始开发。** 本页仍是 P1 OS isolation / split-policy conformance。Memory MockSandboxHost 已由 [`007-C`](./WO-ITEM-12-007-C.md) 领取，且必须保持 `osAdapter="none"`。本页不得因 007-C 改成 ready。不得建 `crates/prologue-sandbox`。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 P1 OS isolation：

- wrapping leftover-pin finalize 当 OS isolation **过薄**。
- wrapping leftover-pin 当 `prologue-sandbox` / OS `sandbox-exec` **过薄**。005-D / 007-C 诚实 `osAdapter="none"`。不得把 `osAdapter="none"` 写成 isolation。
- wrapping 007-C/D Memory Mock 再当产品 **过薄**。P0 Mock 已关。
- wrapping `assert_active` 当 005-E **过薄**。12-005 leftover 仍否决 `005-E`。字母 E 仍空。
- **KEEP_BLOCKED。** 本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。不得建 `crates/prologue-sandbox`。不得把 12-005 / 007-B / 13-004 / 03-010 整页标 ready。

### leftover remaining unique（2026-08-24 M3；KEEP_BLOCKED）

本 leftover remaining unique 仍是 P1 OS isolation / `sandbox-exec` / `prologue-sandbox`。P0 Mock 已由 007-A/C/D 关。005-D / 007-C 诚实 `osAdapter="none"`。wrapping Memory Mock / `assert_active` / 13-008-A virtual grant 当 isolation **过薄**。**KEEP_BLOCKED。** 页首保持 `incomplete/blocked`。不得建 crate。不得把 12-005 / 007-B 整页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver P1 split policy and optional OS isolation conformance with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-12-007 boundary.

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
