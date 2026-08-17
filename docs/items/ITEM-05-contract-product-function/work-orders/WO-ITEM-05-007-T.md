# WO-ITEM-05-007-T ProductFunction writePreparedInput Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-T** 唯一开工入口。实现者只读本页、CTR-ITEM-05-037、已验收 04-007-H / 007-S。不得改 ITEM-04 source，不得从 callContext、007-E 装配或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-T` / `CTR-ITEM-05-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `writePreparedInputForPreparation`：closed 八键 → 一次已有 `writePreparedInput()`。**不覆盖** callContext、recover/read、007-E 装配、007 整页 |
| 已完成前置 | `WO-ITEM-04-007-H` / `WO-ITEM-05-007-S` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-T2`](./WO-ITEM-05-007-T2.md) 从 007-Z context 调本页。05-007 整页仍 blocked。不得把它或 008 / 04-011 标 ready |
| 迁移分类 | `适配复用` 已有 04-007-H；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 04-007-H `writePreparedInput` | **closed**（本页只调一次，不复制 Store） |
| `02` recover / read Port | **out of scope** |
| `03` 007-E receiptDigest / callContext | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-S 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不 value-import `createPreparedInputResourceWriter`。不重算 007-E。不包 recover/read。

## 1. 功能与目标

给 05-007 §4.5 第 9 步一条不带 callContext 的 input write：closed 八键 → 一次已有 `writePreparedInput()`。

04-007-H receipt **没有** `receiptDigest`。本刀原样返回，不装配 007-E。

用户结果：

- 合法：一次 `writePreparedInput()`，八键原样转发
- extra-key / 非法 ref / 非法 digest / 非法 key / 非法 `sourceHex` / `canonicalJsonUtf8Bytes` 越界：`FUNCTION_PREPARE_INPUT_INVALID`，write=0
- 04-007-H 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；recover / read；007-E 装配；改 `sourceHex` 为 `source` bytes；改 ITEM-04；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `PreparedInputWriteReceipt` / 方法形状。不改 `resource-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareInputWrite({ inputResourceWrite })
writePreparedInputForPreparation({
  sessionRef, operationRef, attemptRef, resourceId,
  sourceHex, canonicalJsonUtf8Bytes, valueFingerprint, idempotencyKey
})
→ closed decode
→ inputResourceWrite.writePreparedInput(same eight keys)
→ PreparedInputWriteReceipt
```

不 import `adapters`。不 import ITEM-04 Domain。

### 3.1 只读 accepted source

04-007-H 八键与 receipt；`FUNCTION_PREPARE_INPUT_INVALID`；007-S factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`039`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-T.md
packages/sdk/src/function/application/prepare-input-write.ts
packages/sdk/test/fixtures/item-05/prepare-input-write.v1.json
packages/sdk/test/item-05/prepare-input-write.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。

闭集：`sessionRef`、`operationRef`、`attemptRef`、`resourceId`、`sourceHex`、`canonicalJsonUtf8Bytes`、`valueFingerprint`、`idempotencyKey`。禁止键：`dispatchFence`、`body`、`source`、`chunks`、`callback`、`execute`、`ciphertext`、`role`、`mediaType`、`kind`、`receiptDigest`、`signal`、`Date`、`schemaVersion`、`binding`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`inputResourceWrite`。非法 factory → `RUNTIME_OPTIONS_INVALID`。必须自有 `writePreparedInput` 方法。

`sessionRef` / `operationRef` / `attemptRef` 走 `canonicalExactRefBytes`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

`resourceId` / `idempotencyKey`：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`。`valueFingerprint`：`sha256:` + 64 lowercase hex。`canonicalJsonUtf8Bytes` 先 `canonicalSafeIntegerDecimalBytes`，再整数 `1..16777216`，拒绝 `-0`。`sourceHex` 只验 04-007-H 已写死的偶数 hex 形状，不解码正文。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-037

**Surface：** `packages/sdk/src/function/application/prepare-input-write.ts#createProductFunctionPrepareInputWrite` / `writePreparedInputForPreparation`。无 public export。

**输入 / 输出：** closed 八键 → 已有 `PreparedInputWriteReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 04-007-H。

**Mock / 消费方：** focused `FX-ITEM-05-040`。后继 05-007 write Port。

**版本：** `1`。callContext / recover / read / 007-E 装配 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。`writePreparedInput` 最多一次。无 `Date`。

## 7. 验收

`prepare-input-write.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-040",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 write 且八键原样、越界 bytes 时 write=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-input-write.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-input-write.ts packages/sdk/test/fixtures/item-05/prepare-input-write.v1.json packages/sdk/test/item-05/prepare-input-write.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、007-E 装配、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + writePreparedInputForPreparation + focused test。
3. 跑 §7。
