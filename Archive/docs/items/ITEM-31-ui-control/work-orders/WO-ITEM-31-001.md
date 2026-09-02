# WO-ITEM-31-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-31` / `ACT-ITEM-31-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发。** 当前只有候选目标，尚未把 Item 级设计收敛成可执行任务。独立切片 [`WO-ITEM-31-001-A`](./WO-ITEM-31-001-A.md) 已验收 `UiObservationKind` 的 `dom|accessibility-tree|screenshot|window-metadata`。独立切片 [`WO-ITEM-31-001-B`](./WO-ITEM-31-001-B.md) 已验收 `UiAction.kind` 的 `pointer|key|text|navigate|wait`。独立切片 [`WO-ITEM-31-001-C`](./WO-ITEM-31-001-C.md) 已验收 pointer `button` 的 `primary|secondary`。独立切片 [`WO-ITEM-31-001-KINDS`](./WO-ITEM-31-001-KINDS.md) 已验收 leftover **observation kinds 数组 Domain** 半边（必须调用 001-A；不解 bounds / Host）。独立切片 [`WO-ITEM-31-001-TEXT`](./WO-ITEM-31-001-TEXT.md) 已验收 leftover **text action Domain** 半边（必须调用 001-B；不解坐标 / bounds / Host）。独立切片 [`WO-ITEM-31-001-KEY`](./WO-ITEM-31-001-KEY.md) 已验收 leftover **key action Domain** 半边（必须调用 001-B；不解 modifiers / 坐标 / Host）。独立切片 [`WO-ITEM-31-001-POINTER`](./WO-ITEM-31-001-POINTER.md) 已验收 leftover **pointer action Domain** 半边（必须调用 001-B / 001-C；不解 bounds 上界 / Host）。独立切片 [`WO-ITEM-31-001-NAVIGATE`](./WO-ITEM-31-001-NAVIGATE.md) 已验收 leftover **navigate action Domain** 半边（必须调用 001-B；不解 URL 解析器 / Host）。独立切片 [`WO-ITEM-31-001-OBSERVE`](./WO-ITEM-31-001-OBSERVE.md) 已验收 leftover **observe 信封 Domain** 半边（必须调用 KINDS；`targetRef` leftover 钉 ExactRef；不解 bounds / wait / Host）。独立切片 [`WO-ITEM-31-001-ACTION`](./WO-ITEM-31-001-ACTION.md) 已验收 leftover **UiAction 联合信封 Domain** 半边（必须调用 001-B 与四变体；`wait` extra；不解 modifiers / bounds / Host / 001 整页）。独立切片 [`WO-ITEM-31-001-PREPARE`](./WO-ITEM-31-001-PREPARE.md) 已验收 leftover **prepare 信封 Domain** 半边（闭集恰好 `{ targetRef, observationRef, action, idempotencyKey }`；必须抽出 `{ action }` 调用 ACTION；不解 wait / bounds / persist / 001 整页）。独立切片 [`WO-ITEM-31-001-COMMIT`](./WO-ITEM-31-001-COMMIT.md) 已验收 leftover **commit 信封 Domain** 半边（闭集恰好 `{ intentRef, grantRef, expectedTargetRevision, idempotencyKey }`；两枚 ExactRef + revision + identity；不解 wait / bounds / persist / grant 复验 / 001 整页）。独立切片 [`WO-ITEM-31-001-RECEIPT`](./WO-ITEM-31-001-RECEIPT.md) 已验收 leftover **action receipt 信封 Domain** 半边（闭集恰好 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary }`；四枚 ExactRef + 四字面 state + identity；不解 wait / persist / 可选 refs 缺省退回 / 001 整页）。独立切片 [`WO-ITEM-31-001-INTENT`](./WO-ITEM-31-001-INTENT.md) 已验收 leftover **action intent 核心信封 Domain** 半边（闭集恰好 `{ ref, effectClass, permissionInputRef }`；两枚 ExactRef + 五字面 effectClass；不解 fingerprint digest / preview / wait / persist / 001 整页）。独立切片 [`WO-ITEM-31-001-EXPIRE`](./WO-ITEM-31-001-EXPIRE.md) 已验收 leftover **action intent 过期串信封 Domain** 半边（闭集恰好 `{ ref, effectClass, permissionInputRef, expiresAt }`；必须抽出 INTENT 三键；`expiresAt` leftover 钉 identity；不解 Date / fingerprint digest / preview / wait / persist / 001 整页）。独立切片 [`WO-ITEM-31-001-EFFECT`](./WO-ITEM-31-001-EFFECT.md) 已验收 leftover **action receipt effectReceiptRef 信封 Domain** 半边（闭集恰好 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef }`；必须抽出 RECEIPT 六键；`effectReceiptRef` leftover 钉 ExactRef `"effect-receipt"`；不解 wait / persist / 缺 effectReceiptRef 缺省退回 RECEIPT / 调用 COMMIT / 001 整页）。独立切片 [`WO-ITEM-31-001-VIEW`](./WO-ITEM-31-001-VIEW.md) 已验收 leftover **action receipt resultingObservationRef 信封 Domain** 半边（闭集恰好 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef }`；必须抽出 EFFECT 七键；`resultingObservationRef` leftover 钉 ExactRef `"ui-observation"`；不解 wait / persist / 缺 resultingObservationRef 缺省退回 EFFECT / 调用 RECEIPT / 001 整页）。独立切片 [`WO-ITEM-31-001-SIGHT`](./WO-ITEM-31-001-SIGHT.md) 已验收 leftover **observation receipt 核心信封 Domain** 半边（闭集恰好 `{ ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef }`；三枚 ExactRef leftover；`targetKind` leftover 钉 `browser|desktop`；`untrusted` leftover 钉字面 `true`；不解 fingerprint digest / resourceRefs / wait / 调用 VIEW / 001 整页）。独立切片 [`WO-ITEM-31-001-JOIN`](./WO-ITEM-31-001-JOIN.md) 已验收 leftover **action receipt RECEIPT+resultingObservationRef 信封 Domain** 半边（闭集恰好 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, resultingObservationRef }`；必须抽出 RECEIPT 六键调用 `validateUiActionReceiptCoreV1`；`resultingObservationRef` leftover 钉 ExactRef `"ui-observation"`；不解 wait / persist / wrapping RECEIPT leftover-pin effectReceiptRef / wrapping EFFECT leftover-pin resultingObservationRef / 缺 resultingObservationRef 缺省退回 RECEIPT / 调用 EFFECT / VIEW / SIGHT / 001 整页）。独立切片 [`WO-ITEM-31-001-WAIT`](./WO-ITEM-31-001-WAIT.md) 已领取 leftover **wait action Domain** 半边（必须调用 001-B；`timeoutMs` leftover 钉 finite number 非 `-0`；`condition` extra；不解 modifiers / bounds / Host）。独立切片 [`WO-ITEM-31-001-MOD`](./WO-ITEM-31-001-MOD.md) 已领取 leftover **key+modifiers 信封 Domain** 半边（必须抽出 KEY `{kind,key}`；`modifiers` leftover 钉 dense identity 数组；空数组合法；不解键盘枚举 / 数组 max / uniqueness / `UiWaitCondition` / bounds / Host）。**本页仍 `incomplete/blocked`，不得标 ready。** leftover：`UiWaitCondition` / bounds / adapter / Host。10-002 / 12-005 / 13-004 / 08-004 不得借本页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Implement the UI-control domain, shared Port, Effect enforcement and safe observation resource contracts without adapter I/O.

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
