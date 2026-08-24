# WO-ITEM-11-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-11` / `ACT-ITEM-11-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M4` |

## 当前结论

**不可开始开发整页。** 不得标 `ready/ready`。完整 ACT-001 含最终 `ContextPackSnapshot`、Tokenizer 接线与 Session receipt。

独立切片 [`WO-ITEM-11-001-A`](./WO-ITEM-11-001-A.md)～[`WO-ITEM-11-001-E`](./WO-ITEM-11-001-E.md) 均 `done/accepted`：reduce / classification / provenance / TokenCountResult / prepared builder core。**prepared builder 已关。** **本页仍 `incomplete/blocked`，不得标 ready。** 08-004 / 13-004 / 11-009 不得借本页标 ready。

### leftover remaining unique（2026-08-24；KEEP_BLOCKED）

001-A～E 已关。本 leftover remaining unique 仍是最终 `ContextPackSnapshot` + Tokenizer 类型 + system-tooling/rule/ignore receipts + single-writer Session pack writer。对照 `03-012-S`：只有「独立可观察半边 + 外国 Tokenizer/Session CAS/path-body-read 可诚实标 out of scope」才能冻。本 leftover 不是那种半边。禁止 `001-F`。不得占用 `FX-ITEM-11-001`。不得把 001 / 009 / 002 整页标 ready。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping leftover-pin 001-E 再加 receipt refs 当最终 snapshot / `packFingerprint` | **过薄，不冻** | 001-E 明文禁止在 model/rule/ignore/system-tooling receipts 与 Session CAS 稳定前派生 final `context-pack` ref 或 `packFingerprint` |
| `TokenizerPort` / `CanonicalModelMessage` / `ModelToolDefinition` | **不能冻** | ITEM-11 CTR-012 尚未落到唯一 current symbol。ITEM-03 拥有 `ResolvedCanonicalModelMessageV1`。不得发明 TokenizerPort |
| wrapping leftover-pin 001-D 当 `TokenCountReceipt` | **过薄 / 微 WO** | 不调 Port 的三键已关。漂移码需要 live count |
| `context-budget.ts` 单独校验 `{maxTokens,reservedOutputTokens}` | **过薄 / 微 WO** | 001-A reduce 已校验 budget |
| wrapping leftover-pin 当 public facade / persist | **不能冻** | 禁止 wrapping leftover-pins as public barrels / Session CAS |

**剩余 unique 与 owner：**

| remaining unique | owner | 状态 |
|---|---|---|
| `TokenizerPort.count` + `TokenCountReceipt`；`CanonicalModelMessage` / `ModelToolDefinition` 唯一 current symbol | ITEM-11 ACT-009；消息类型 current owner = ITEM-03 `ResolvedCanonicalModelMessageV1`；Tool freeze = ITEM-14 `FrozenModelToolBundleV1` | open |
| `system-tooling` atom / `tool-snapshot` receipt | ACT-008；消费 ITEM-14 freeze、ITEM-10 pending/effect、ITEM-01 strategy-resolution | open |
| rule receipts | ACT-002；002-B 只关 nested precedence，loader/glob dialect/path 仍开 | open |
| ignore receipts | ACT-003；matcher + ITEM-13 load + sensitive deny | open |
| single-writer Session pack persist / CAS | ITEM-04；尚无 ContextPack writer Contract | open |

**KEEP_BLOCKED。** 本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。禁止 `001-F`。不得占用 `FX-ITEM-11-001`。不得把 001 / 009 / 08-004 / 13-004 整页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver ContextPack reducer, budget and build receipt with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-11-001 boundary.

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
