# WO-ITEM-05-007-U ProductFunction recoverPreparedInput Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-U** 唯一开工入口。实现者只读本页、CTR-ITEM-05-038、已验收 04-007-I / 007-T。不得改 ITEM-04 source，不得从 callContext、read、007-E 装配或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-U` / `CTR-ITEM-05-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recoverPreparedInputForPreparation`：closed 五键 → 一次已有 `recoverPreparedInput()`。**不覆盖** callContext、read、007-E 装配、007 整页 |
| 已完成前置 | `WO-ITEM-04-007-I` / `WO-ITEM-05-007-T` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-V`](./WO-ITEM-05-007-V.md) 转发 004-T checkDeadline。05-007 整页仍 blocked。不得把它或 008 / 04-011 标 ready |
| 迁移分类 | `适配复用` 已有 04-007-I；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 04-007-I `recoverPreparedInput` | **closed**（本页只调一次，不复制 Store） |
| `02` read Port | **out of scope**（ACT-007 call count 恒 0，归 WO-008） |
| `03` 007-E receiptDigest / callContext | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-T 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不 value-import `createPreparedInputResourceWriter`。不重算 007-E。不包 read。

## 1. 功能与目标

给 05-007 §4.5 重启段一条不带 callContext 的 input recover：closed 五键 → 一次已有 `recoverPreparedInput()`。

04-007-I receipt **没有** `valueFingerprint`，也没有 `receiptDigest`。本刀原样返回。

用户结果：

- 合法：一次 `recoverPreparedInput()`，五键原样转发
- extra-key / 非法 ref / 非法 digest：`FUNCTION_PREPARE_INPUT_INVALID`，recover=0
- 04-007-I 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；read 正文；007-E 装配；rewrite；改 ITEM-04；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `PreparedInputRecoverReceipt` / 方法形状。不改 `resource-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareInputRecover({ inputResourceRecover })
recoverPreparedInputForPreparation({
  sessionRef, operationRef, attemptRef, resourceRef, expectedContentDigest
})
→ closed decode
→ inputResourceRecover.recoverPreparedInput(same five keys)
→ PreparedInputRecoverReceipt
```

不 import `adapters`。不 import ITEM-04 Domain。

### 3.1 只读 accepted source

04-007-I 五键与 receipt；`FUNCTION_PREPARE_INPUT_INVALID`；007-T factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`040`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-U.md
packages/sdk/src/function/application/prepare-input-recover.ts
packages/sdk/test/fixtures/item-05/prepare-input-recover.v1.json
packages/sdk/test/item-05/prepare-input-recover.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。

闭集：`sessionRef`、`operationRef`、`attemptRef`、`resourceRef`、`expectedContentDigest`。禁止键：`body`、`source`、`receiptDigest`、`expectedReceiptDigest`、`valueFingerprint`、`signal`、`Date`、`schemaVersion`、`binding`、`dispatchFence`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`inputResourceRecover`。非法 factory → `RUNTIME_OPTIONS_INVALID`。必须自有 `recoverPreparedInput` 方法。

`sessionRef` / `operationRef` / `attemptRef` / `resourceRef` 走 `canonicalExactRefBytes`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

`expectedContentDigest`：`sha256:` + 64 lowercase hex。不要改成 007-E 的 `expectedReceiptDigest`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-038

**Surface：** `packages/sdk/src/function/application/prepare-input-recover.ts#createProductFunctionPrepareInputRecover` / `recoverPreparedInputForPreparation`。无 public export。

**输入 / 输出：** closed 五键 → 已有 `PreparedInputRecoverReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 04-007-I。

**Mock / 消费方：** focused `FX-ITEM-05-041`。后继 05-007 recover Port。

**版本：** `1`。callContext / read / 007-E 装配 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。`recoverPreparedInput` 最多一次。无 `Date`。

## 7. 验收

`prepare-input-recover.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-041",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 recover 且五键原样、非法 digest 时 recover=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-input-recover.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-input-recover.ts packages/sdk/test/fixtures/item-05/prepare-input-recover.v1.json packages/sdk/test/item-05/prepare-input-recover.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、read、007-E 装配、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + recoverPreparedInputForPreparation + focused test。
3. 跑 §7。
