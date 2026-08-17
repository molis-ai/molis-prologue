# WO-ITEM-05-007-E2 Prepared-input receipt canonical bytes（§4.7，无 Port）

> 本页是 ACT-ITEM-05-007 的 **007-E2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-043、已验收 007-E。不得改 007-E 返回形状，不得从 callContext、Resource persist 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-E2` / `CTR-ITEM-05-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `encodeProductFunctionPreparedInputResourceReceiptV1`：007-E 同七键 → `{ preparedInputResourceReceiptCanonicalBytes }`。**不覆盖** 改 007-E digest 返回、`preparedCoreBytes`、Ports、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-E` `done/accepted` |
| 直接后继 | 独立切片可再导出 007-K `preparedCoreBytes`。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` 已冻结公式；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-E digest / core | **closed**（本页复用同一 core + digest，不重发明 SHA） |
| `02` 007 §4.7 canonical bytes 公式 | **closed** |
| `03` `preparedCoreBytes` / binding / Ports | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-E 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-E digest 返回。不导出 `preparedCoreBytes`。

## 1. 功能与目标

007-K 吃预编码 `preparedInputResourceReceiptCanonicalBytes`。007-E 只返回 digest，并写死「不返回 core/canonical bytes」。

007 §4.7 已写死：

```text
preparedInputResourceReceiptCanonicalBytes =
  preparedInputResourceReceiptCoreBytes
  || FRAME(UTF8(preparedInputResourceReceiptDigest))
```

本刀补：同七键 → 冻结 `{ preparedInputResourceReceiptCanonicalBytes }` 或 `FUNCTION_PREPARE_INPUT_INVALID`。bytes 是 fresh `Uint8Array`（V8 不能 freeze 带元素的 typed array）。wrapper 冻结。007-E digest 函数返回形状不变。

### 1.1 非目标

改 007-E public 返回；`preparedCoreBytes`；Ports；callContext；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
encodeProductFunctionPreparedInputResourceReceiptV1(七键)
→ 007-E 同一 closed decode + core + digest
→ core || FRAME(UTF8(digest))
→ { status:"ok", value:{ preparedInputResourceReceiptCanonicalBytes } }
```

### 3.1 只读 accepted source

007-E；007 §4.7。禁止占用 `FX-ITEM-05-001`～`045`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-E.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-E2.md
packages/sdk/src/function/domain/prepare-input-receipt.ts
packages/sdk/test/fixtures/item-05/prepare-input-receipt-bytes.v1.json
packages/sdk/test/item-05/prepare-input-receipt-bytes.test.ts
```

禁止改 007 整页页首。禁止改 kernel。禁止发明新 tag。

闭集同 007-E 七键。非法只发 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-043

**Surface：** `packages/sdk/src/function/domain/prepare-input-receipt.ts#encodeProductFunctionPreparedInputResourceReceiptV1`。无 public export。

**输入 / 输出：** closed 七键 → `{ status:"ok", value:{ preparedInputResourceReceiptCanonicalBytes } }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-046`。后继 007-K2 `preparedCoreBytes`。

**版本：** `1`。改 007-E digest 返回 / `preparedCoreBytes` / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。无 I/O。N/A：Host secret。

## 7. 验收

`prepare-input-receipt-bytes.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-046",contractVersion:1,cases:[...]}`。至少：extra-key。live：合法七键的 bytes = 007-E core ‖ FRAME(UTF8(007-E digest))；007-E digest 回归仍只返回 digest。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-input-receipt-bytes.test.ts packages/sdk/test/item-05/prepare-input-receipt.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-input-receipt.ts packages/sdk/test/fixtures/item-05/prepare-input-receipt-bytes.v1.json packages/sdk/test/item-05/prepare-input-receipt-bytes.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-E 返回、导出 `preparedCoreBytes`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 encode + focused。
3. 跑 §7。
