# WO-ITEM-05-007-E Prepared-input receipt domain（§4.7 预像，无 Resource / Host）

> 本页是 ACT-ITEM-05-007 的 **007-E** 唯一开工入口。实现者只读本页、CTR-ITEM-05-022、以及 007 §4.7 已写死的 `preparedInputResourceReceiptDigest` 预像。不得从 007 整页 prepare、ITEM-04 persist seam、FX-015 或 Host 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-E` / `CTR-ITEM-05-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `digestProductFunctionPreparedInputResourceReceiptV1`：闭集 `{ resourceRef, sessionRef, operationRef, attemptRef, canonicalJsonUtf8Bytes, valueFingerprint, contentDigest }`。**不覆盖** Resource write、Port、007 整页、`preparedCoreBytes` |
| 已完成前置 | `WO-ITEM-05-007-D` / `WO-ITEM-02-017` / `WO-ITEM-05-007-B` `done/accepted`。本刀不改它们的产品文件 |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-E2`](./WO-ITEM-05-007-E2.md) 导出 canonical bytes。BindingV1 `inputResource` 对账见 [`WO-ITEM-05-007-AA`](./WO-ITEM-05-007-AA.md)。007 整页仍 blocked。不得把它标 ready。不得占用 `FX-ITEM-05-015` |
| 迁移分类 | `全新实现` 已冻结预像；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §4.7 receipt 预像 | **closed**（本页按已写死 tag/FRAME/SHA/字面 role/type 收口） |
| `02` ExactRef bytes / 整数 bytes | **closed**（007-B / 02-017 accepted） |
| `03` ITEM-04 `preparation_input` persist seam | **out of scope** |
| `04` prepare / Ports / `FX-ITEM-05-015` / `preparedCoreBytes` | **out of scope** |
| `05` 05-007 / 10-002 / 08-004 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-D 回归 6/6；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得实现 Resource persist / Ports / Host。不得把 007 整页标 ready。非法输入只发 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

给 prepared-input receipt 一条同步 Domain 预像：closed 七键 → 冻结 `{ preparedInputResourceReceiptDigest }` 或稳定错误。

007 §4.7 已写死：

- `core = UTF8("prologue-product-function-prepared-input-resource-v1\0") || FRAME(canonicalExactRefBytes(resourceRef,"result-resource")) || FRAME(canonicalExactRefBytes(sessionRef,"session")) || FRAME(canonicalExactRefBytes(operationRef,"operation")) || FRAME(canonicalExactRefBytes(attemptRef,"attempt")) || FRAME(UTF8("preparation_input")) || FRAME(UTF8("application/json")) || FRAME(canonicalSafeIntegerDecimalBytes(canonicalJsonUtf8Bytes)) || FRAME(UTF8(valueFingerprint)) || FRAME(UTF8(contentDigest))`
- `preparedInputResourceReceiptDigest = SHA256(UTF8("prologue-product-function-prepared-input-resource-receipt-v1\0") || FRAME(core))`
- `UTF8` 无 BOM；`FRAME` = 4-byte unsigned big-endian length + bytes；SHA 只调用 `sha256Digest`
- `preparation_input` 与 `application/json` 是预像字面量，不是输入键
- `canonicalExactRefBytes` throw 映射为本页码，源码字符串不得出现 `ADMIN_INPUT_INVALID`
- 整数 helper `undefined` → `FUNCTION_PREPARE_INPUT_INVALID`
- `valueFingerprint` / `contentDigest` 已是 `sha256:` + 64 lowercase hex

extra-key / 缺字段 / 非法 ref / 非法 digest / 整数非法 / 禁止键 `purpose` / `input` / `callback` / `execute` / `body` / `fingerprint` → `FUNCTION_PREPARE_INPUT_INVALID`。

成功递归 freeze。不占用 `FX-ITEM-05-015`。不返回 core/canonical bytes。

### 1.1 非目标

007 prepare / Ports；ITEM-04 Resource persist；`preparedCoreBytes` / binding digest；007-A/B/C/D 产品文件。

## 2. 必要背景与系统边界

007 整页仍 blocked。§4.7 receipt digest 只依赖已验收 ExactRef/integer/SHA 与已写死字面 role/type，是 007-D 之后最近可解切片。ITEM-04 persist seam 仍 open，不阻塞本预像。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。kernel helper 只读 import。

## 3. 架构位置与调用链

```text
digestProductFunctionPreparedInputResourceReceiptV1({ resourceRef, sessionRef, operationRef, attemptRef, canonicalJsonUtf8Bytes, valueFingerprint, contentDigest })
→ closed decode
→ ExactRef bytes + integer bytes + 字面 role/type
→ FRAME + sha256Digest
→ frozen { preparedInputResourceReceiptDigest } 或 FUNCTION_PREPARE_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `prepare-deadline.ts` / application / Host / adapters。

### 3.1 只读 accepted source

007 §4.7；`canonicalExactRefBytes`；`canonicalSafeIntegerDecimalBytes`；`sha256Digest`。禁止发明新 tag / 新码。禁止占用 `FX-ITEM-05-001`～`024`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/plan.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-E.md
packages/sdk/src/function/domain/prepare-input-receipt.ts
packages/sdk/test/fixtures/item-05/prepare-input-receipt.v1.json
packages/sdk/test/item-05/prepare-input-receipt.test.ts
```

禁止改 007 整页页首为 ready；禁止改 007-A/B/C/D 产品文件；禁止改 kernel。

root 闭集：`resourceRef`、`sessionRef`、`operationRef`、`attemptRef`、`canonicalJsonUtf8Bytes`、`valueFingerprint`、`contentDigest`。

## 5. Contract

### CTR-ITEM-05-022

**Surface：** `packages/sdk/src/function/domain/prepare-input-receipt.ts#digestProductFunctionPreparedInputResourceReceiptV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ preparedInputResourceReceiptDigest }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-025`。后继 007 prepare。

**版本：** `1`。prepare / Resource persist / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。

## 7. 验收

`prepare-input-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-025",contractVersion:1,cases:[...]}`。至少：一组独立 oracle 合法、非法 ref kind、extra-key。expected digest 必须是 fixture 字面量，不得由 candidate 生成。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-input-receipt.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-deadline.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-input-receipt.ts packages/sdk/test/fixtures/item-05/prepare-input-receipt.v1.json packages/sdk/test/item-05/prepare-input-receipt.test.ts
```

DoD：仅本切片；007 整页仍 blocked；`FX-ITEM-05-015` 未占用；review Blocker/P1=0。

## 8. 失败与恢复

需要 Resource persist / Host，或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 整页页首。
