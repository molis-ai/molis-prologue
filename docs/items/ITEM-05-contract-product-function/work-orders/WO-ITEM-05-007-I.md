# WO-ITEM-05-007-I ProductFunction recoverFunction Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-I** 唯一开工入口。实现者只读本页、CTR-ITEM-05-026、已验收 `AdminFreezeService.readBundle` / 007-G。不得改 `freeze-service.ts`，不得从 callContext、resolveForUse 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-I` / `CTR-ITEM-05-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recoverFunctionForPreparation`：closed 四键 → 一次已有 `readBundle()`。**不覆盖** callContext、recoverContracts、resolveForUse、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-G` / `WO-ITEM-06-005` / `WO-ITEM-04-004-F` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-I2`](./WO-ITEM-05-007-I2.md) 从 007-Z context 调本页。05-007 整页仍 blocked。不得把它或 008 / 04-011 / 06-008 标 ready |
| 迁移分类 | `适配复用` 已有 `readBundle()`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 06-005 `readBundle()` | **closed**（本页只调一次 Function readBundle） |
| `02` 007-G factory / digest 形状 | **closed** |
| `03` callContext / 05-007 整页 Port | **out of scope** |
| `04` recoverContracts / resolveForUse / model.resolve | **out of scope** |
| `05` 05-007 / 08-004 / 06-008 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-G 回归 6/6；007-H 回归 8/8；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 `freeze-service.ts`。不 import `adapters`。不调用 `freeze()` / `resolveForUse`。capability digest 只 factory 注入。

## 1. 功能与目标

给 05-007 控制序 resume 里的 `recoverFunctionBundle` 一条不带 callContext 的 Application 命令：closed 四键 → 一次 Function `readBundle()`。

05-007 §3.5 / §4.5 已写死：

- `recover*` 只取 exact committed receipt
- 禁止 latest lookup 或新建替代 row
- public/application 不提供 capability digest / owner / callback
- 本刀不覆盖 Contract recover

用户结果：

- 合法：一次 `readBundle()`，scope/ref/digest 与输入 exact
- extra-key / 非法 ref / 非法 digest：`FUNCTION_PREPARE_INPUT_INVALID`，`readBundle`=0
- `readBundle()` 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；recoverContracts；`freeze()`；`resolveForUse`；007 整页 Port；model.resolve。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `FrozenResourceReceipt` / readBundle 方法形状。不 value-import `createAdminFreezeService`。不改 `freeze-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareFunctionRecover({ functionFreeze, capabilityContextDigest })
recoverFunction({ sessionRef, operationRef, bundleRef, expectedReceiptDigest })
→ closed decode
→ functionFreeze.readBundle({
    sessionRef, operationRef, bundleRef, expectedReceiptDigest,
    capabilityContextDigest: 注入
  })
→ FrozenResourceReceipt<"product-function", …>
```

`operationRef` 必选。本页不把 `capabilityContextDigest` 放进调用闭集。

### 3.1 只读 accepted source

`AdminFreezeService.readBundle`；`FUNCTION_PREPARE_INPUT_INVALID`；007-G factory/digest 形状；004-F `operationRef`。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`028`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-I.md
packages/sdk/src/function/application/prepare-function-recover.ts
packages/sdk/test/fixtures/item-05/prepare-function-recover.v1.json
packages/sdk/test/item-05/prepare-function-recover.test.ts
```

禁止改 007 整页页首；禁止改 `freeze-service.ts`；禁止 `freeze()` / `resolveForUse`。

闭集：`sessionRef`、`operationRef`、`bundleRef`、`expectedReceiptDigest`。禁止键：`callContext`、`capabilityContextDigest`、`owner`、`callback`、`execute`、`functionRef`、`Date`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`functionFreeze`、`capabilityContextDigest`。digest 必须 `sha256:`+64 hex。非法 factory → `RUNTIME_OPTIONS_INVALID`。`functionFreeze` 必须自有 `readBundle` 方法。

`bundleRef` 走 `canonicalExactRefBytes(..., "frozen-resource-bundle")`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。revision=1 / id digest 等更严规则仍归已有 `readBundle()`。

数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-026

**Surface：** `packages/sdk/src/function/application/prepare-function-recover.ts#createProductFunctionPrepareFunctionRecover` / `recoverFunction`。无 public export。

**输入 / 输出：** closed 四键 → 已有 Function `FrozenResourceReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `readBundle()`。

**Mock / 消费方：** focused `FX-ITEM-05-029`。后继 05-007 recoverContracts / resume。

**版本：** `1`。callContext / recoverContracts / 007 整页 / 改 `freeze-service.ts` 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。capability digest 只来自 factory。N/A：Host secret。`readBundle` 最多一次。`freeze`=0。无 `Date`。

## 7. 验收

`prepare-function-recover.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-029",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 `readBundle` 且注入 factory digest、forbidden capability 键 `readBundle`=0、`freeze`=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-function-recover.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-function-recover.ts packages/sdk/test/fixtures/item-05/prepare-function-recover.v1.json packages/sdk/test/item-05/prepare-function-recover.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、`resolveForUse`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + recoverFunction + focused test。
3. 跑 §7。
