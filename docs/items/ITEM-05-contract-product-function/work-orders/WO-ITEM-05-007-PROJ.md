# WO-ITEM-05-007-PROJ Product Function BindingV1 从 ready facts 投影

> 本页是 ACT-ITEM-05-007 的 **007-PROJ** 唯一开工入口。实现者只读本页、CTR-ITEM-05-076、已验收 007-BIND / 007-COMPILE / 007-P。这是一份可独立观察的 Application 投影，不是单函数微 WO。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-PROJ` / `CTR-ITEM-05-076` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionPrepareBindingProject`：ready inspect 的 facts + binding digest + 调用方 receipts → 一次 007-COMPILE。**不覆盖** persist、改 ITEM-04 inspect、007/008/04-011 整页 |
| 已完成前置 | `WO-ITEM-05-007-BIND` / `007-COMPILE` / `007-P` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-007-PUT`](./WO-ITEM-05-007-PUT.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` BIND facts + COMPILE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` BIND ready facts / 两 digest | **closed** |
| `02` COMPILE BindingV1 | **closed** |
| `03` persist BindingV1 / 改 inspect 投影 | **out of scope** |
| `04` 007 / 008 / 04-011 整页 / FX-015 | **out of scope** |

## 1. 功能与目标

ready Operation 上只凭 inspect + 调用方 receipts 得到可观察 BindingV1：

- `functionBundle*` / `contractBundle*` 只来自 facts，调用方再传这两对为 extra-key
- `bindingDigest` / `preparedFingerprint` 只来自 inspect.binding
- `functionEntries` / `contractEntries` 由 function/contract ref+fingerprint 派生
- 一次 `compileProductFunctionPreparationBindingV1`
- 非 ready / 缺 fact / 无 binding → `RECONCILIATION_REQUIRED`，COMPILE=0，零写
- extra-key → `FUNCTION_NOT_EXECUTABLE`，inspect=0

### 1.1 非目标

改 BIND/COMPILE/ITEM-04；persist BindingV1；007/008/04-011 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。不 import `session/application`。不发明 digest。inputResource / modelResolution 正文由调用方提供（facts 只有 ref+digest）。

## 3. 架构位置与调用链

```text
project({ operationRef, receipts... })
→ inspect
→ require ready + 4 facts + binding
→ 填 bundle 自 facts；digest 自 inspect.binding
→ 一次 compile
→ BindingV1
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-COMPILE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-PROJ.md
packages/sdk/src/function/application/prepare-product-function-binding-project.ts
packages/sdk/test/item-05/prepare-product-function-binding-project.test.ts
```

禁止改 007/008/04-011 整页页首；禁止改 BIND/COMPILE 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory：`operation`（须有 inspect）。input：`operationRef`、`commandFingerprint`、`inputResource`、`inputValidationReceipt`、`promptBuilder`、`functionRef`、`inputContractRef`、`outputContractRef`、`functionFingerprint`、`inputContractFingerprint`、`outputContractFingerprint`、`operationDeadlineDigest`、`modelResolution`。可选 `outputSemanticValidator`。

禁止键含 `bindingDigest`、`preparedFingerprint`、`functionBundleRef`、`contractBundleRef`、`functionEntries`、`contractEntries`、`execute`。

COMPILE 外层三 ref = `inputResource` 内嵌三 ref。`inputResource.resourceRef` 必须与 facts `input_resource.ref` exact，否则 `RECONCILIATION_REQUIRED`。

## 5. Contract

### CTR-ITEM-05-076

**Surface：** `packages/sdk/src/function/application/prepare-product-function-binding-project.ts#createProductFunctionPrepareBindingProject`。无 public export。

**输入 / 输出：** `{ operationRef }` + receipts → `{ status:"ok", value: BindingV1 }` 或 mapped error。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；非 ready / 缺 fact `RECONCILIATION_REQUIRED`；COMPILE 失败 `CONTRACT_MISMATCH`。

**Mock / 消费方：** 组合测试：BIND 到 ready 后 project，BindingV1.bundle 等于 facts，digest 等于 inspect.binding。

**版本：** `1`。信任调用方 bundle/digest / persist / 007 整页进入本切片为 breaking。

## 6. 行为与边界

只读。每输入结果唯一。N/A：Host secret。无 `Date`。

## 7. 验收

真实 Operation Store：BIND 到 ready 后 project。

- extra-key：`FUNCTION_NOT_EXECUTABLE`，inspect=0
- ready：BindingV1 own key 闭集；`functionBundleRef` = facts[0].ref；`bindingDigest` = inspect.binding.bindingDigest
- 停在 `function_frozen`：`RECONCILIATION_REQUIRED`，零写
- project 不增加 function freeze

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-binding-project.test.ts packages/sdk/test/item-05/prepare-binding-compile.test.ts packages/sdk/test/item-05/prepare-product-function-bind.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非 ready / 缺 fact / resourceRef 对不上 → `RECONCILIATION_REQUIRED`。不写 fail。

## 9. 开工顺序

页首已 `ready / ready`。007 / 008 / 04-011 整页保持 blocked。
