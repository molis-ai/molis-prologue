# WO-ITEM-05-007-P ProductFunction inspectPreparation Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-P** 唯一开工入口。实现者只读本页、CTR-ITEM-05-033、已验收 004-S / 007-O。不得改 ITEM-04 source，不得从 callContext、完整 binding 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-P` / `CTR-ITEM-05-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `inspectPreparation`：closed `{ operationRef }` → 一次已有 `inspectProductFunctionPreparation()`。**不覆盖** callContext、完整 binding、007 整页 Port |
| 已完成前置 | `WO-ITEM-04-004-S` / `WO-ITEM-05-007-O` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 008 / 04-011 标 ready |
| 迁移分类 | `适配复用` 已有 004-S inspect；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-S inspect fail 投影 | **closed**（本页只转发，含 `outcome=failed`） |
| `02` 004-H/L/O/Q resume 路径 | **closed**（本页原样转发） |
| `03` callContext / 完整 binding / 007 整页 Port | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-O 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不 value-import `createOperationApplicationService`。

## 1. 功能与目标

给 05-007 一条不带 callContext 的 inspect：closed `{ operationRef }` → 一次已有 `inspectProductFunctionPreparation()`。

007 §6.2 写死：fail response loss → inspect original terminal。004-S 已让 fail 后返回 `{ outcome:"failed", errorCode }`。本刀只转发，不重算、不映射、不丢 resume。

用户结果：

- 合法：一次 inspect，原样返回 004 receipt（resume 或 failed）
- extra-key / 非法 ref：`FUNCTION_PREPARE_INPUT_INVALID`，inspect=0
- 004 inspect 业务错误原样抛出

### 1.1 非目标

callContext；完整 binding；改 ITEM-04；source→public 映射；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `ProductFunctionPreparationInspectReceipt` / 方法形状。不改 `operation-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareInspect({ operationInspect })
inspectPreparation({ operationRef })
→ closed decode
→ operationInspect.inspectProductFunctionPreparation({ operationRef })
→ ProductFunctionPreparationInspectReceipt
```

不 import `adapters`。不 import ITEM-04 Domain。

### 3.1 只读 accepted source

004-S / 004-Q inspect；`FUNCTION_PREPARE_INPUT_INVALID`；007-O factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`035`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-P.md
packages/sdk/src/function/application/prepare-inspect.ts
packages/sdk/test/fixtures/item-05/prepare-inspect.v1.json
packages/sdk/test/item-05/prepare-inspect.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。

闭集：`operationRef`。禁止键：`binding`、`expectedStage`、`failureFingerprint`、`callback`、`execute`、`Date`、`schemaVersion`、`currentStage`、`errorCode`、`attemptRef`、`facts`、`outcome`、`terminalFingerprint`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`operationInspect`。非法 factory → `RUNTIME_OPTIONS_INVALID`。必须自有 `inspectProductFunctionPreparation` 方法。

`operationRef` 走 `canonicalExactRefBytes`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

数字字面不得使用下划线。不重算 fingerprint。resume 与 failed 都原样返回。

## 5. Contract

### CTR-ITEM-05-033

**Surface：** `packages/sdk/src/function/application/prepare-inspect.ts#createProductFunctionPrepareInspect` / `inspectPreparation`。无 public export。

**输入 / 输出：** closed `{ operationRef }` → 已有 `ProductFunctionPreparationInspectReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 inspect。

**Mock / 消费方：** focused `FX-ITEM-05-036`。后继 05-007 inspect Port。

**版本：** `1`。callContext / 完整 binding / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。inspect 最多一次。无 `Date`。Clock/CAS=0。

## 7. 验收

`prepare-inspect.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-036",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 inspect 原样转发 failed receipt、resume 路径仍转发、extra-key 时 inspect=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-inspect.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-inspect.ts packages/sdk/test/fixtures/item-05/prepare-inspect.v1.json packages/sdk/test/item-05/prepare-inspect.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、完整 binding、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + inspectPreparation + focused test。
3. 跑 §7。
