# WO-ITEM-05-007-AG BindingV1 function/contract bundle refs（无整张 receipt）

> 本页是 ACT-ITEM-05-007 的 **007-AG** 唯一开工入口。实现者只读本页、CTR-ITEM-05-065、已验收 007-AF 与 007 §4.2 / §3.5 已写死的两 bundle 字段。不得改 007-AF / `freeze-service.ts`，不得复制 receipt FRAME/SHA，不得从完整 FrozenResourceReceipt 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AG` / `CTR-ITEM-05-065` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingBundleRefsV1`：007-AF 十三必选 ± 可选 validator + `functionBundleRef` + `functionBundleReceiptDigest` + `contractBundleRef` + `contractBundleReceiptDigest` → 一次 007-AF，两 bundle ref 经 `canonicalExactRefBytes(..., "frozen-resource-bundle")`，两 digest 只验语法，两 bundle ref 不得相同。**不覆盖** snapshot/clock/capability、entry 对账、06-008/010、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AF` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AH`](./WO-ITEM-05-007-AH.md) 闭集 `modelResolution`。05-007 / 06-008 / 06-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AF + exact-ref + §3.5 两 distinct bundle；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AF BindingV1 前段 | **closed**（本页只调一次） |
| `02` `canonicalExactRefBytes` kind `frozen-resource-bundle` | **closed**（007-K 已用；本页不复制 Admin 错误码） |
| `03` §3.5 / 06-005-A 两 distinct bundle | **closed**（function/contract bundle ref kind/id/revision 全等即 `CONTRACT_MISMATCH`） |
| `04` FrozenResourceReceipt snapshot / clock / capability / receiptDigest 重算 | **out of scope**（无独立 export；禁止复制 freeze-service FRAME） |
| `05` Function/Contract entry 对账 | **out of scope**（要读 bundle resources/snapshot） |
| `06` 05-007 / 04-011 / 06-008 / 06-010 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-AF 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 06-008 / 06-010 整页仍 blocked。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 / 06-008 / 06-010 整页标 ready。不改 007-AF / `freeze-service.ts`。不打开 FrozenResourceReceipt。

本页不是 `compileProductFunctionPreparationBindingV1`。不得返回 `bindingKind` / `bindingDigest`。不得读取 bundle row 或 snapshot。

## 1. 功能与目标

BindingV1 已写死 `functionBundleRef` / `functionBundleReceiptDigest` / `contractBundleRef` / `contractBundleReceiptDigest`。007 §3.5 已写死 Function 一束 + Contract 一束。本刀只收这四字段身份，不打开整张 receipt：

- 外层：007-AF 十三必选 + 四 bundle 字段；`outputSemanticValidator` 仍可缺
- 一次 007-AF（十三键 ± validator）
- 两 ref 各一次 `canonicalExactRefBytes(..., "frozen-resource-bundle")`
- 两 digest 匹配 `^sha256:[a-f0-9]{64}$`
- function 与 contract bundle ref 不得 kind/id/revision 全等
- extra-key / 007-AF error / 非法 ref / 非法 digest / 相同 bundle ref：`CONTRACT_MISMATCH`
- 成功返回冻结 AF value + 四字段（validator 规则与 007-AF 相同）

### 1.1 非目标

改 007-AF；复制 freeze-service receipt 预像；entry/fingerprint 对账；model receipt；完整 BindingV1；06-008 / 06-010 / 007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用 007-AF 与 exact-ref owner。无 I/O、无 Promise、无 `Date`。不改 `freeze-service.ts`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingBundleRefsV1(AF键 + 四 bundle 字段)
→ 一次 007-AF(AF键)
→ canonicalExactRefBytes(functionBundleRef, "frozen-resource-bundle")
→ canonicalExactRefBytes(contractBundleRef, "frozen-resource-bundle")
→ 两 digest 语法
→ reject same function/contract bundle ref
→ frozen { AF value, functionBundleRef, functionBundleReceiptDigest, contractBundleRef, contractBundleReceiptDigest }
```

### 3.1 只读 accepted source

007-AF；007 §4.2 / §3.5；`canonicalExactRefBytes`。禁止占用 `FX-ITEM-05-001`～`067`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AF.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AG.md
packages/sdk/src/function/domain/prepare-binding-bundle-refs.ts
packages/sdk/test/fixtures/item-05/prepare-binding-bundle-refs.v1.json
packages/sdk/test/item-05/prepare-binding-bundle-refs.test.ts
```

禁止改 007 整页页首；禁止改 007-AF / `freeze-service.ts` / 06-008 / 06-010。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

`canonicalExactRefBytes` 抛错一律映射为本页 `CONTRACT_MISMATCH`。成功 refs 为 fresh frozen `{ kind, id, revision }`。

## 5. Contract

### CTR-ITEM-05-065

**Surface：** `packages/sdk/src/function/domain/prepare-binding-bundle-refs.ts#verifyProductFunctionPreparationBindingBundleRefsV1`。无 public export。

**输入 / 输出：** 007-AF 键 + 四 bundle 字段 → `{ status:"ok", value:{ ...AF, functionBundleRef, functionBundleReceiptDigest, contractBundleRef, contractBundleReceiptDigest } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-068`。后继 entry 对账 / BindingV1 compiler。

**版本：** `1`。改 007-AF / exact-ref / 复制 receipt digest / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AF 最多一次。两 ref 各最多一次 exact-ref owner。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-bundle-refs.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-068",contractVersion:1,cases:[...]}`。至少：extra-key。live：两 distinct bundle ref frozen；extra-key / 相同 bundle ref 为 `CONTRACT_MISMATCH`。007-AF 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-bundle-refs.test.ts packages/sdk/test/item-05/prepare-binding-output-validator.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-bundle-refs.ts packages/sdk/test/fixtures/item-05/prepare-binding-bundle-refs.v1.json packages/sdk/test/item-05/prepare-binding-bundle-refs.test.ts
```

DoD：仅本切片；007 / 06-008 / 06-010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 freeze-service、复制 receipt 预像、完整 BindingV1、或把 007 / 06-008 / 06-010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
