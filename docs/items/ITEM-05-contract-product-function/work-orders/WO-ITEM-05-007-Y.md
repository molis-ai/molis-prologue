# WO-ITEM-05-007-Y ProductFunction cancelled signal Application

> 本页是 ACT-ITEM-05-007 的 **007-Y** 唯一开工入口。实现者只读本页、CTR-ITEM-05-042、已验收 004-AA / 007-X。不得改 ITEM-04 source，不得建 controller 登记，不得装配 `callContext`，不得从 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-Y` / `CTR-ITEM-05-042` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `projectCancelledSignal`：closed 004-Z 五键 → 一次 004-AA。**不覆盖** controller 登记、`callContext`、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-AA` / `WO-ITEM-05-007-X` `done/accepted` |
| 直接后继 | live in-flight abort / `callContext` 装配仍 blocked。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 004-AA；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AA cancelled → aborted signal | **closed**（本页只调一次） |
| `02` controller 登记 / live abort | **out of scope** |
| `03` `callContext` / 007 整页 Port | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；004-AA 回归 5/5；007-X 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不 value-import 004-AA 函数。不建 controller 登记。不装配 `callContext`。

## 1. 功能与目标

004-AA 已把 004-Z cancelled 五键投影成 `{ signal }` 且 `aborted===true`。本刀给 05 一条闭集转发：

- 闭集五键：`outcome`、`facts`、`operationRef`、`attemptRef`、`errorCode`
- 一次 `projectProductFunctionPreparationCancelledSignal()`，五键原样转发
- extra-key / 非法 ref / 非数组 facts：`FUNCTION_PREPARE_INPUT_INVALID`，004-AA=0
- 004-AA 业务错误原样抛出（含 fail / resume → `OPERATION_INVALID`）

### 1.1 非目标

controller 登记；`callContext` 装配；abort reason；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import 004-AA receipt。不改 `preparation-cancel-signal.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareCancelledSignal({ cancelledSignal })
projectCancelledSignal({ outcome, facts, operationRef, attemptRef, errorCode })
→ closed decode
→ cancelledSignal.projectProductFunctionPreparationCancelledSignal(same five keys)
→ { signal }
```

不 import `adapters`。

### 3.1 只读 accepted source

004-AA；`FUNCTION_PREPARE_INPUT_INVALID`。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`044`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-X.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-Y.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AA.md
packages/sdk/src/function/application/prepare-cancel-signal.ts
packages/sdk/test/fixtures/item-05/prepare-cancel-signal.v1.json
packages/sdk/test/item-05/prepare-cancel-signal.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。禁止新建 Map 登记。

闭集：`outcome`、`facts`、`operationRef`、`attemptRef`、`errorCode`。禁止键：`signal`、`reasonCode`、`terminalFingerprint`、`stage`、`binding`、`Date`、`schemaVersion`。源码字符串不得出现 `callContext`。数字字面不得使用下划线。

factory 闭集：`cancelledSignal`。必须自有 `projectProductFunctionPreparationCancelledSignal`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`operationRef` / `attemptRef` 走 `canonicalExactRefBytes`。`facts` 必须是数组（空数组原样冻结转发）。方法同步，不包 Promise。

## 5. Contract

### CTR-ITEM-05-042

**Surface：** `packages/sdk/src/function/application/prepare-cancel-signal.ts#createProductFunctionPrepareCancelledSignal` / `projectCancelledSignal`。无 public export。

**输入 / 输出：** closed 五键 → 已有 `{ signal }` 且 `aborted===true`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-AA。

**Mock / 消费方：** focused `FX-ITEM-05-045`。后继 live abort / `callContext`。

**版本：** `1`。controller 登记 / `callContext` / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。004-AA 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-cancel-signal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-045",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 004-AA 且五键原样、`aborted===true`；extra-key 时 004-AA=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-cancel-signal.test.ts packages/sdk/test/item-04/preparation-cancel-signal.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-cancel-signal.ts packages/sdk/test/fixtures/item-05/prepare-cancel-signal.v1.json packages/sdk/test/item-05/prepare-cancel-signal.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 controller 登记、装配 `callContext`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + projectCancelledSignal + focused。
3. 跑 §7。
