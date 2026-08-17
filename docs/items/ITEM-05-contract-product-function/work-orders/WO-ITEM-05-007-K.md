# WO-ITEM-05-007-K Prepared-core domain（§4.7 预像，无 binding / Host）

> 本页是 ACT-ITEM-05-007 的 **007-K** 唯一开工入口。实现者只读本页、CTR-ITEM-05-028、以及 007 §4.7 已写死的 `preparedCoreBytes` / `preparedFingerprint` 预像。不得从 callContext、binding persist、model.resolve 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-K` / `CTR-ITEM-05-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `digestProductFunctionPreparedCoreV1`：闭集十九必选键 + 可选 `outputSemanticValidatorDescriptorCanonicalBytes` → `preparedFingerprint`。**不覆盖** `bindingDigest`、Ports、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-E` / `007-F` / `WO-ITEM-02-017` `done/accepted`。本刀不改它们的产品文件 |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-K2`](./WO-ITEM-05-007-K2.md) 导出 `preparedCoreBytes`。05-007 整页仍 blocked。不得把它或 008 / 04-011 / 06-008 标 ready |
| 迁移分类 | `全新实现` 已冻结预像；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §4.7 preparedCore 预像 | **closed**（本页按已写死 tag/FRAME/SHA/65536 界收口） |
| `02` ExactRef bytes / SHA | **closed**（007-E / kernel accepted） |
| `03` descriptor encoder / model.resolve | **out of scope**（本页把已编码 bytes / 已有 digest 当输入） |
| `04` `bindingDigest` / binding persist | **out of scope** |
| `05` 05-007 / 10-002 / 08-004 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；007-E 回归 6/6；007-F 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得实现 `bindingDigest` / Ports / Host。不得把 007 整页标 ready。非法输入只发 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

给 prepared-core 一条同步 Domain 预像：closed 十九必选键 + 可选 validator bytes → 冻结 `{ preparedFingerprint }` 或稳定错误。

007 §4.7 已写死：

```text
preparedCoreBytes =
  UTF8("prologue-product-function-prepared-core-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(canonicalExactRefBytes(functionRef,"product-function"))
  || FRAME(UTF8(functionFingerprint))
  || FRAME(canonicalExactRefBytes(functionBundleRef,"frozen-resource-bundle"))
  || FRAME(UTF8(functionBundleReceiptDigest))
  || FRAME(canonicalExactRefBytes(inputContractRef,"contract"))
  || FRAME(UTF8(inputContractFingerprint))
  || FRAME(canonicalExactRefBytes(outputContractRef,"contract"))
  || FRAME(UTF8(outputContractFingerprint))
  || FRAME(canonicalExactRefBytes(contractBundleRef,"frozen-resource-bundle"))
  || FRAME(UTF8(contractBundleReceiptDigest))
  || FRAME(preparedInputResourceReceiptCanonicalBytes)
  || FRAME(UTF8(inputValidationReceiptDigest))
  || FRAME(canonicalExactRefBytes(modelResolutionRef,"model-resolution-receipt"))
  || FRAME(UTF8(modelResolutionReceiptDigest))
  || FRAME(promptBuilderDescriptorCanonicalBytes)
  || FRAME(outputSemanticValidatorDescriptorCanonicalBytesOrEMPTY)
  || FRAME(UTF8(operationDeadlineDigest))

preparedFingerprint = SHA256(
  UTF8("prologue-product-function-prepared-fingerprint-v1\0")
  || FRAME(preparedCoreBytes)
)
```

- `UTF8` 无 BOM；`FRAME` = 4-byte unsigned big-endian length + bytes；SHA 只调用 `sha256Digest`
- `preparedCoreBytes` hard max `65536`；必须在 append 下一 FRAME 前拒绝超限
- 缺省 output validator 用 zero-length `EMPTY`，不是 literal null/undefined
- `canonicalExactRefBytes` throw 映射为本页码，源码字符串不得出现 `ADMIN_INPUT_INVALID`
- digest 已是 `sha256:` + 64 lowercase hex
- 三份 canonical bytes 输入是已编码 `Uint8Array`；本页不发明 descriptor / receipt encoder

用户结果：

- 合法：冻结 `{ preparedFingerprint }`
- extra-key / 缺字段 / 非法 ref / 非法 digest / 非法 bytes / 超限：`FUNCTION_PREPARE_INPUT_INVALID`
- 成功不返回 `preparedCoreBytes`

### 1.1 非目标

`bindingDigest`；007 prepare / Ports；ITEM-04 binding persist；descriptor encoder；model.resolve；007-A～J 产品文件。

## 2. 必要背景与系统边界

007 整页仍 blocked。§4.7 prepared-core 只依赖已验收 ExactRef/SHA 与已写死 tag/FRAME/65536。descriptor / model owner 未落地不阻塞本预像，因为本页消费已编码 bytes 与已有 digest。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。kernel helper 只读 import。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
digestProductFunctionPreparedCoreV1(closed 十九必选 + 可选 validator bytes)
→ closed decode
→ ExactRef bytes + digest UTF-8 + 已编码 Uint8Array
→ 按 §4.7 顺序 FRAME；append 前检查 65536
→ sha256Digest(UTF8(prepared-fingerprint tag) || FRAME(core))
→ frozen { preparedFingerprint } 或 FUNCTION_PREPARE_INPUT_INVALID
```

### 3.1 只读 accepted source

007 §4.7；`canonicalExactRefBytes`；`sha256Digest`；007-E FRAME 形状。禁止发明新 tag / 新码。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`030`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-K.md
packages/sdk/src/function/domain/prepare-core.ts
packages/sdk/test/fixtures/item-05/prepare-core.v1.json
packages/sdk/test/item-05/prepare-core.test.ts
```

禁止改 007 整页页首；禁止改 007-A～J 产品文件；禁止改 kernel。

必选闭集：`operationRef`、`attemptRef`、`sessionRef`、`functionRef`、`functionFingerprint`、`functionBundleRef`、`functionBundleReceiptDigest`、`inputContractRef`、`inputContractFingerprint`、`outputContractRef`、`outputContractFingerprint`、`contractBundleRef`、`contractBundleReceiptDigest`、`preparedInputResourceReceiptCanonicalBytes`、`inputValidationReceiptDigest`、`modelResolutionRef`、`modelResolutionReceiptDigest`、`promptBuilderDescriptorCanonicalBytes`、`operationDeadlineDigest`。

可选：`outputSemanticValidatorDescriptorCanonicalBytes`。缺省 = `EMPTY`。值为 `null` / `undefined` 非法。

禁止键：`bindingDigest`、`preparedCoreBytes`、`owner`、`callback`、`execute`、`input`。

三份 bytes 必须是独立 `Uint8Array`（`Object.prototype.toString` 为 `[object Uint8Array]`）。不得 `Object.freeze` 带元素的 `Uint8Array`。数字字面不得使用下划线。`65536` 写成十进制。

## 5. Contract

### CTR-ITEM-05-028

**Surface：** `packages/sdk/src/function/domain/prepare-core.ts#digestProductFunctionPreparedCoreV1`。无 public export。

**输入 / 输出：** closed 十九必选 + 可选 validator bytes → frozen `{ preparedFingerprint }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-031`。后继 007 bindingDigest / 007 整页。

**版本：** `1`。bindingDigest / Ports / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。无 I/O。无 `Date`。不返回 core bytes。

## 7. 验收

`prepare-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-031",contractVersion:1,cases:[...]}`。至少：extra-key。live：合法 digest 稳定、缺省 validator 等于显式 `EMPTY`、append 超 `65536` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-core.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-core.ts packages/sdk/test/fixtures/item-05/prepare-core.v1.json packages/sdk/test/item-05/prepare-core.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 `bindingDigest`、descriptor encoder、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain digest + focused test。
3. 跑 §7。
