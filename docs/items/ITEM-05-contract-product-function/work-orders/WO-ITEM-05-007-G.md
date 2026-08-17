# WO-ITEM-05-007-G ProductFunction freezeFunction Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-G** 唯一开工入口。实现者只读本页、CTR-ITEM-05-024、已验收 `AdminFreezeService.freeze` / 06-005-B。不得改 `freeze-service.ts`，不得从 callContext、1+2 persist 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-G` / `CTR-ITEM-05-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `freezeFunctionForPreparation`：closed 五键 → 一次已有 `freeze()`，Function bundle 恰好 1 entry。**不覆盖** callContext、freezeContracts、007 整页 |
| 已完成前置 | `WO-ITEM-06-005-B` / `WO-ITEM-04-004-F` / `WO-ITEM-05-007-A` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-G2`](./WO-ITEM-05-007-G2.md) 从 007-Z context 调本页。05-007 整页仍 blocked。不得把它或 008 / 04-011 / 06-008 标 ready |
| 迁移分类 | `适配复用` 已有 `freeze()`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 06-005-B / `freeze()` | **closed**（本页只调一次 Function freeze，不走 1+2 persist） |
| `02` callContext / 05-007 整页 Port | **out of scope** |
| `03` freezeContracts / model.resolve | **out of scope** |
| `04` 05-007 / 08-004 / 06-008 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 `freeze-service.ts`。不 import `adapters`。capability digest 只 factory 注入。不走 1+2 persist。

## 1. 功能与目标

给 05-007 控制序里的 `freezeFunction` 一条不带 callContext 的 Application 命令：closed 五键 → 一次 Function `freeze()`。

05-007 §3.5 / §4.5 已写死：

- Function bundle exact 1 entry
- public/application 不提供 capability digest / owner / callback
- 本刀不和 Contract 捆在一次 persist 里（中间还要 `recordStage`）

用户结果：

- 合法：一次 `freeze()`，receipt 1 entry，scope/ref/fingerprint 与输入 exact
- same key replay 由已有 `freeze()` 决定
- extra-key / 非法 ref / 非法 digest：`FUNCTION_PREPARE_INPUT_INVALID`，`freeze`=0
- `freeze()` 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；freezeContracts；06-005-B 1+2 persist；007 整页 Port；model.resolve。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `FrozenResourceReceipt` / freeze 方法形状。不 value-import `createAdminFreezeService`。不改 `freeze-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareFunctionFreeze({ functionFreeze, capabilityContextDigest })
freezeFunction({ sessionRef, operationRef, functionRef, expectedFingerprint, idempotencyKey })
→ closed decode
→ functionFreeze.freeze({
    sessionRef, operationRef,
    resources: [{ ref: functionRef, expectedFingerprint }],
    capabilityContextDigest: 注入,
    idempotencyKey
  })
→ FrozenResourceReceipt<"product-function", …>
```

### 3.1 只读 accepted source

`AdminFreezeService.freeze`；`FUNCTION_PREPARE_INPUT_INVALID`；004-F `operationRef`。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`026`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-G.md
packages/sdk/src/function/application/prepare-function-freeze.ts
packages/sdk/test/fixtures/item-05/prepare-function-freeze.v1.json
packages/sdk/test/item-05/prepare-function-freeze.test.ts
```

禁止改 007 整页页首；禁止改 `freeze-service.ts`；禁止 1+2 persist。

闭集：`sessionRef`、`operationRef`、`functionRef`、`expectedFingerprint`、`idempotencyKey`。禁止键：`callContext`、`capabilityContextDigest`、`owner`、`callback`、`execute`、`contracts`、`Date`。

factory 闭集：`functionFreeze`、`capabilityContextDigest`。digest 必须 `sha256:`+64 hex。非法 factory → `RUNTIME_OPTIONS_INVALID`。

数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-024

**Surface：** `packages/sdk/src/function/application/prepare-function-freeze.ts#createProductFunctionPrepareFunctionFreeze` / `freezeFunction`。无 public export。

**输入 / 输出：** closed 五键 → 已有 Function `FrozenResourceReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `freeze()`。

**Mock / 消费方：** focused `FX-ITEM-05-027`。后继 05-007 freeze Port / recordStage。

**版本：** `1`。callContext / 007 整页 / 改 `freeze-service.ts` 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。capability digest 只来自 factory。N/A：Host secret。`freeze` 最多一次。无 `Date`。

## 7. 验收

`prepare-function-freeze.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-027",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 `freeze` 且 `resources.length=1`、same-key 不二次 commit、forbidden capability 键 `freeze`=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-function-freeze.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-function-freeze.ts packages/sdk/test/fixtures/item-05/prepare-function-freeze.v1.json packages/sdk/test/item-05/prepare-function-freeze.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、1+2 persist、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + freezeFunction + focused test。
3. 跑 §7。
