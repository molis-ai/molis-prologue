# WO-ITEM-05-007-N ProductFunction resolveModel Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-N** 唯一开工入口。实现者只读本页、CTR-ITEM-05-031、已验收 `createModelResolutionService.resolve` / 03-008。不得改 ITEM-03 source，不得从 callContext、`recover` 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-N` / `CTR-ITEM-05-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `resolveModelForPreparation`：closed 五键 → 一次已有 `resolve()`。**不覆盖** callContext、`recover`、007 整页 |
| 已完成前置 | `WO-ITEM-03-008` / `WO-ITEM-04-004-F` / `WO-ITEM-05-007-A` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-N2`](./WO-ITEM-05-007-N2.md) 从 007-Z context 调本页。05-007 整页仍 blocked。不得把它或 008 / 04-011 / 03-010 标 ready |
| 迁移分类 | `适配复用` 已有 `resolve()`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 03-008 `resolve()` | **closed**（本页只调一次，不复制 resolution） |
| `02` 03-008 禁止 `model-resolution-receipt` ref | **closed as design**（本页不实现 `recover`） |
| `03` callContext / 05-007 整页 Port | **out of scope** |
| `04` modelPolicy 抽取 / binding persist | **out of scope**（selection/requirements 当已派生输入） |
| `05` 05-007 / 03-010 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-03 source。不 value-import `createModelResolutionService`。不实现 `recover`。

## 1. 功能与目标

给 05-007 控制序里的 `model.resolve` 一条不带 callContext 的 Application 命令：closed 五键 → 一次已有 `resolve()`。

05-007 §4.5 已写死：deadline check 之后 `model.resolve`，selection/requirements 只从 frozen Function，session/operation exact，key=`subkey(model)`。本刀不读 Function；composition 稍后传入已派生 `selection` / `requiredCapabilities`。

03-008 已写死：receipt 没有 `ExactRef<"model-resolution-receipt">`。本刀因此不覆盖 `recover`。

用户结果：

- 合法：一次 `resolve()`，注入 `schemaVersion: 1` 与必选 `operationRef`
- same key replay 由已有 `resolve()` 决定
- extra-key / 非法 ref / 非法 key：`FUNCTION_PREPARE_INPUT_INVALID`，`resolve`=0
- `resolve()` 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；`recover`；改 ITEM-03；modelPolicy compiler；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `ModelResolutionReceiptV1` / `resolve` 方法形状。不 value-import `createModelResolutionService`。不改 `resolve-model.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareModelResolve({ modelResolve })
resolveModel({ sessionRef, operationRef, selection, requiredCapabilities, idempotencyKey })
→ closed decode
→ modelResolve.resolve({
    schemaVersion: 1,
    sessionRef, operationRef,
    selection, requiredCapabilities, idempotencyKey
  })
→ ModelResolutionReceiptV1
```

### 3.1 只读 accepted source

`createModelResolutionService.resolve`；`FUNCTION_PREPARE_INPUT_INVALID`；007-G factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`033`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-N.md
packages/sdk/src/function/application/prepare-model-resolve.ts
packages/sdk/test/fixtures/item-05/prepare-model-resolve.v1.json
packages/sdk/test/item-05/prepare-model-resolve.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-03 source；禁止 `recover`。

闭集：`sessionRef`、`operationRef`、`selection`、`requiredCapabilities`、`idempotencyKey`。禁止键：`callContext`、`schemaVersion`、`owner`、`callback`、`execute`、`modelOverride`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`modelResolve`。非法 factory → `RUNTIME_OPTIONS_INVALID`。`modelResolve` 必须自有 `resolve` 方法。

`sessionRef` / `operationRef` 走 `canonicalExactRefBytes`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。`selection` / `requiredCapabilities` 原样交给已有 `resolve()`，本页不解释 capability 比较。

数字字面不得使用下划线。`schemaVersion` 只注入字面 `1`。

## 5. Contract

### CTR-ITEM-05-031

**Surface：** `packages/sdk/src/function/application/prepare-model-resolve.ts#createProductFunctionPrepareModelResolve` / `resolveModel`。无 public export。

**输入 / 输出：** closed 五键 → 已有 `ModelResolutionReceiptV1`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `resolve()`。

**Mock / 消费方：** focused `FX-ITEM-05-034`。后继 05-007 model Port / recordStage。

**版本：** `1`。callContext / recover / 007 整页 / 改 ITEM-03 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。`resolve` 最多一次。无 `Date`。

## 7. 验收

`prepare-model-resolve.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-034",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 `resolve` 且注入 `schemaVersion:1` 与 `operationRef`、same-key 不二次 commit、forbidden `schemaVersion` 键 `resolve`=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-model-resolve.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-model-resolve.ts packages/sdk/test/fixtures/item-05/prepare-model-resolve.v1.json packages/sdk/test/item-05/prepare-model-resolve.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、`recover`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + resolveModel + focused test。
3. 跑 §7。
