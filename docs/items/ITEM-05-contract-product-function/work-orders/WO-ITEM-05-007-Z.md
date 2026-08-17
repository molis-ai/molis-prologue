# WO-ITEM-05-007-Z Preparation context 装配（DeadlineV1 + live signal）

> 本页是 ACT-ITEM-05-007 的 **007-Z** 唯一开工入口。实现者只读本页、CTR-ITEM-05-047、已验收 007-W / 004-AB。不得改 ITEM-04 source，不得写入 phantom own key，不得从 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-Z` / `CTR-ITEM-05-047` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `mintPreparationContext`：closed 四键 → 一次 007-W + 一次 004-AB → `{ sessionRef, operationRef, attemptRef, deadline, signal }`。**不覆盖** phantom symbol own key、改 007-V/R、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-W` / `WO-ITEM-04-004-AB` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-V2`](./WO-ITEM-05-007-V2.md) 从本页 context 调 checkDeadline。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-W + 004-AB；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-W DeadlineV1 | **closed** |
| `02` 004-AB live signal | **closed** |
| `03` phantom symbol / 007 整页 Port | **out of scope**（007：declaration-only，runtime own key 不存在） |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-W 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不写 phantom own key。不改 007-V/R。

## 1. 功能与目标

007 §3.3 context 五键：`sessionRef`、`operationRef`、`attemptRef`、`deadline`、`signal`。deadline 已由 007-W 装配；live signal 已由 004-AB 在 resume 下 mint。phantom symbol 不是 runtime own key。

本刀：

- 闭集四键：`sessionRef`、`operationRef`、`attemptRef`、`operationTotalMs`
- 一次 `assembleDeadline(operationRef, attemptRef, operationTotalMs)`
- 一次 `readProductFunctionPreparationLiveSignal({ operationRef })`
- 成功 → 冻结外层 `{ sessionRef, operationRef, attemptRef, deadline, signal }`（`signal` 不 freeze）
- extra-key / 非法 ref / 非法 total：`FUNCTION_PREPARE_INPUT_INVALID`，两宿主=0
- 007-W / 004-AB 业务错误原样抛出

### 1.1 非目标

phantom own key；改 007-V/R 闭集；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import 007-W Deadline 与 004-AB receipt。不 value-import `createOperationApplicationService`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareContext({ deadlineAssemble, liveSignal })
mintPreparationContext(四键)
→ assembleDeadline(三键)
→ readProductFunctionPreparationLiveSignal({ operationRef })
→ { sessionRef, operationRef, attemptRef, deadline, signal }
```

### 3.1 只读 accepted source

007-W；004-AB；007 §3.3 五键（无 phantom own key）。禁止占用 `FX-ITEM-05-001`～`049`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-W.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AB.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-Z.md
packages/sdk/src/function/application/prepare-context.ts
packages/sdk/test/fixtures/item-05/prepare-context.v1.json
packages/sdk/test/item-05/prepare-context.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。禁止 `Date`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

factory 闭集：`deadlineAssemble`、`liveSignal`。必须自有 `assembleDeadline` 与 `readProductFunctionPreparationLiveSignal`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`operationTotalMs` 先 `canonicalSafeIntegerDecimalBytes`，再 `1..900000`，拒绝 `-0`。refs 走 `canonicalExactRefBytes`。

## 5. Contract

### CTR-ITEM-05-047

**Surface：** `packages/sdk/src/function/application/prepare-context.ts#createProductFunctionPrepareContext` / `mintPreparationContext`。无 public export。

**输入 / 输出：** closed 四键 → `{ sessionRef, operationRef, attemptRef, deadline, signal }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 007-W / 004-AB。

**Mock / 消费方：** focused `FX-ITEM-05-050`。后继 checkDeadline/recordStage 吃 context。

**版本：** `1`。phantom own key / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-W 最多一次；004-AB 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-050",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 007-W + 一次 004-AB；extra-key 时两者=0。007-W 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-context.test.ts packages/sdk/test/item-05/prepare-deadline-assemble.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-context.ts packages/sdk/test/fixtures/item-05/prepare-context.v1.json packages/sdk/test/item-05/prepare-context.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 phantom own key、改 007-V/R、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + focused。
3. 跑 §7。
