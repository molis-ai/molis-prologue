# WO-ITEM-05-007-AA BindingV1 inputResource 闭集与 scope 对账（无完整 compiler）

> 本页是 ACT-ITEM-05-007 的 **007-AA** 唯一开工入口。实现者只读本页、CTR-ITEM-05-058、已验收 007-E / 007-U2 与 007 §3.4 / §4.2 已写死句子。不得改 007-E 七键，不得发明 descriptor encoder，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AA` / `CTR-ITEM-05-058` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingInputResourceV1`：外层三 ref + 嵌套 `inputResource` 十一键 → 一次 007-E 对账 `receiptDigest`，三 ref exact 相等。**不覆盖** 完整 BindingV1 compiler、descriptor encoder、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-E` / `WO-ITEM-05-007-U2` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AB`](./WO-ITEM-05-007-AB.md) 对账 `inputValidationReceipt`。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-E digest + §3.4 十一键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §3.4 `PreparedInputResourceReceiptV1` 十一键 | **closed** |
| `02` 007-E receipt digest | **closed**（本页只调一次，不复制 FRAME/SHA） |
| `03` §4.2 `Operation/Attempt/session一致` 与 input receipt 一致 | **closed**（kind/id/revision exact；007-E digest === 声称 `receiptDigest`） |
| `04` Function/Contract bundle / model receipt / descriptor encoder | **out of scope** |
| `05` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-E 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-E 七键。不实现完整 BindingV1 compiler。

本页是 BindingV1 compiler 的第一扇闭集闸，不是 `compileProductFunctionPreparationBindingV1`。不得返回 `bindingKind` / `bindingDigest` / 完整 BindingV1。

## 1. 功能与目标

007 §4.2 已写死：binding compiler closed-check 每个 receipt 与 in-value cross-link。§3.4 已写死 `PreparedInputResourceReceiptV1` 十一键。007-E 已写死 receipt digest。本刀只收 input receipt 这一扇：

- 外层闭集四键：`sessionRef`、`operationRef`、`attemptRef`、`inputResource`
- `inputResource` 闭集十一键：`schemaVersion`、`resourceRef`、`sessionRef`、`operationRef`、`attemptRef`、`role`、`mediaType`、`canonicalJsonUtf8Bytes`、`valueFingerprint`、`contentDigest`、`receiptDigest`
- `schemaVersion === 1`；`role === "preparation_input"`；`mediaType === "application/json"`
- 嵌套三 ref 与外层三 ref `kind`/`id`/`revision` exact 相等
- 一次 `digestProductFunctionPreparedInputResourceReceiptV1`（007-E 七键：`resourceRef` + 三 ref + `canonicalJsonUtf8Bytes` + 两 fingerprint）
- 007-E `ok` 且 digest === 声称 `receiptDigest` 才成功
- extra-key / 缺字段 / 非法 ref / 非法字面 / 007-E error / digest 不等 / scope 不等：`CONTRACT_MISMATCH`
- 成功返回冻结 `{ inputResource }`（fresh copy，无 phantom own key）

### 1.1 非目标

完整 BindingV1；`preparedFingerprint` / `bindingDigest` 重算；Function/Contract bundle 对账；model receipt 对账；descriptor encoder；Ports；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用已验收 007-E。无 I/O、无 Promise、无 `Date`。compiler standalone 用已写死 `CONTRACT_MISMATCH`，不发明第二码，不把 007-E 的 `FUNCTION_PREPARE_INPUT_INVALID` 泄漏为本页成功码。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingInputResourceV1(四键)
→ closed decode 外层
→ closed decode inputResource 十一键
→ 字面 + 三 ref exact
→ digestProductFunctionPreparedInputResourceReceiptV1(007-E 七键)
→ digest === receiptDigest
→ frozen { inputResource }
```

### 3.1 只读 accepted source

007 §3.4 / §4.2；007-E。禁止占用 `FX-ITEM-05-001`～`060`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-E.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-U2.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AA.md
packages/sdk/src/function/domain/prepare-binding-input-resource.ts
packages/sdk/test/fixtures/item-05/prepare-binding-input-resource.v1.json
packages/sdk/test/item-05/prepare-binding-input-resource.test.ts
```

禁止改 007 整页页首；禁止改 007-E 源码；禁止改 ITEM-04 source。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

`canonicalJsonUtf8Bytes` 只经 007-E 已有整数闸，本页不另发明 16MiB 界。`receiptDigest` / 两 fingerprint：`sha256:` + 64 lowercase hex。

## 5. Contract

### CTR-ITEM-05-058

**Surface：** `packages/sdk/src/function/domain/prepare-binding-input-resource.ts#verifyProductFunctionPreparationBindingInputResourceV1`。无 public export。

**输入 / 输出：** 外层三 ref + 十一键 `inputResource` → `{ status:"ok", value:{ inputResource } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-061`。后继 bundle/model 对账 / BindingV1 compiler。

**版本：** `1`。改 007-E 七键 / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-E 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-input-resource.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-061",contractVersion:1,cases:[...]}`。至少：extra-key。live：007-E digest 相等且三 ref exact，返回冻结 `inputResource`；extra-key / 不等 ref / 不等 digest 为 `CONTRACT_MISMATCH`。007-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-input-resource.test.ts packages/sdk/test/item-05/prepare-input-receipt.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-input-resource.ts packages/sdk/test/fixtures/item-05/prepare-binding-input-resource.v1.json packages/sdk/test/item-05/prepare-binding-input-resource.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-E 七键、完整 BindingV1 compiler、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
