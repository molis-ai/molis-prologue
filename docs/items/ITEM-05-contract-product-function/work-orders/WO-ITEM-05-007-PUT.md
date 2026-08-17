# WO-ITEM-05-007-PUT Product Function BindingV1 persist（004-AC）

> 本页是 ACT-ITEM-05-007 的 **007-PUT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-077、已验收 007-BIND / 007-PROJ / 007-COMPILE / 004-AC。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-PUT` / `CTR-ITEM-05-077` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionPrepareBindPersist`：007-BIND 控制序，finalize 一次 L2 + 一次 COMPILE + 一次 004-AC。**不覆盖** 改 004-P、007/008/04-011 整页 |
| 已完成前置 | `WO-ITEM-05-007-BIND` / `007-PROJ` / `007-COMPILE` / `WO-ITEM-04-004-AC` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-007-HALT`](./WO-ITEM-05-007-HALT.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` BIND + COMPILE + 004-AC；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` BIND 接续 / L2 | **closed** |
| `02` COMPILE BindingV1 | **closed** |
| `03` 004-AC finalize object | **closed** |
| `04` 007 / 008 / 04-011 整页 | **out of scope** |

## 1. 功能与目标

从 `function_frozen`（或更后未 ready）恢复并一次 finalize，使 inspect 带上 BindingV1 对象：

- 控制序同 BIND（inspect / recover / deadline / 接续）
- finalize **不再走 004-P/S2**；一次 L2 得两 digest，一次 COMPILE 得 BindingV1，一次 004-AC
- `inspect.binding.object` 存在，且 `object.bindingDigest === inspect.binding.bindingDigest`
- 重启后 object 相等
- 调用方 `bindingDigest` extra-key
- 已提交 Function freeze 不重放

### 1.1 非目标

改 BIND/S2/004-P；改 04-011；007/008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。`operation` 必须有 `finalizeProductFunctionPreparationBindingObject`。不 import `session/application`。COMPILE 外层三 ref 取 `inputResource` 内嵌三 ref（与 PROJ 相同）。L2 用 finalize 当时 live refs。`inputResource.resourceRef` 必须等于本轮写入/recover 的 resource ref。

## 3. 架构位置与调用链

```text
persist({ BIND 键 + PROJ receipts })
→ BIND 接续到 model_resolved
→ assemble L2
→ compile BindingV1
→ finalizeProductFunctionPreparationBindingObject
→ inspect（binding.object）
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-PROJ.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-PUT.md
packages/sdk/src/function/application/prepare-product-function-bind-persist.ts
packages/sdk/test/item-05/prepare-product-function-bind-persist.test.ts
```

禁止改 BIND/S2/004-AC 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory 同 BIND 七键。input = BIND 键 + `inputResource`、`inputValidationReceipt`、`promptBuilder`、`modelResolution`。禁止键含 `bindingDigest`、`preparedFingerprint`。

ready / failed / cancelled 只 inspect。

## 5. Contract

### CTR-ITEM-05-077

**Surface：** `packages/sdk/src/function/application/prepare-product-function-bind-persist.ts#createProductFunctionPrepareBindPersist`。无 public export。

**输入 / 输出：** BIND 键 + receipts → ready inspect（含 `binding.object`）或 mapped error。

**稳定错误：** 同 BIND；COMPILE 失败 `CONTRACT_MISMATCH`；resourceRef 对不上 `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试：function_frozen 后 persist，inspect.object.bindingDigest 等于 inspect.binding.bindingDigest；function freeze=1。

**版本：** `1`。仍走 004-P 导致 object 缺失为 breaking。

## 6. 行为与边界

一次 finalize。已确定副作用不重放。N/A：Host secret。

## 7. 验收

真实 Operation Store：begin+function freeze+stage 后 persist。

- extra-key：`FUNCTION_NOT_EXECUTABLE`，零写
- ready：`binding.object` 存在且 digest 对齐；function freeze=1
- Store 重建 inspect.object 相等
- BIND 回归仍无 object 键

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-bind-persist.test.ts packages/sdk/test/item-05/prepare-product-function-bind.test.ts packages/sdk/test/item-04/preparation-finalize-binding-object.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

缺 fact / resourceRef 对不上 → `RECONCILIATION_REQUIRED`。COMPILE 失败不 004-AC。

## 9. 开工顺序

页首已 `ready / ready`。007 / 008 / 04-011 整页保持 blocked。
