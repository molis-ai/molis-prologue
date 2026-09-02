# WO-ITEM-05-007-BIND Product Function prepare finalize 装配 binding

> 本页是 ACT-ITEM-05-007 的 **007-BIND** 唯一开工入口。实现者只读本页、CTR-ITEM-05-074、已验收 007-GATE / 007-S2 / 007-L2 / 007-RESUME。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-BIND` / `CTR-ITEM-05-074` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionPrepareBind`：007-GATE 的 inspect/recover/deadline/接续，finalize 走一次 007-S2。**不覆盖** 完整 BindingV1、public facade、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-GATE` / `007-S2` / `007-L2` / `007-RESUME` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-007-COMPILE`](./WO-ITEM-05-007-COMPILE.md)。007 / 008 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` GATE 控制序 + 007-S2/L2；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` GATE inspect/recover/deadline | **closed** |
| `02` 007-S2 / 007-L2 装配 finalize | **closed** |
| `03` 完整 BindingV1 / callContext | **out of scope** |
| `04` 007 整页 / FX-015 | **out of scope** |

## 1. 功能与目标

停在 `function_frozen`（或更后未 ready 的 prepared stage）后恢复并走到 ready，但 **ready 上的两 digest 必须来自 007-S2/L2**，不得信任调用方 `bindingDigest` / `preparedFingerprint`：

- 传入这两键 = extra-key，映射为 `FUNCTION_NOT_EXECUTABLE`，零写
- facts 提供已提交 bundle/model ref+digest；调用方只补 L2 仍缺的预像键
- `inspect.binding` 与同键一次 L2 结果相等
- 已提交 Function freeze 不重放；`ready` 再调用零写

### 1.1 非目标

完整 BindingV1 对象；改 007-S2/L2 键；改已验收 GATE/RESUME 产品文件；007 整页；`callContext`。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。L2 需要的 `operationRef`/`attemptRef` 用 finalize 当时的 live refs（`model_resolved`），不是 caller 的起始 `operationRef`。不发明 digest 算法，不打开 FrozenResourceReceipt。不 import `session/application`。

## 3. 架构位置与调用链

```text
bind({ operationRef, operationTotalMs, L2 仍缺的预像键, ...GATE 剩余非 digest 键 })
→ inspect / recover / 007-V / 接续 同 GATE
→ finalizePreparationBindingAssembled(S2 闭集)
    function/contract/model ref+digest 来自 facts 或本轮 freeze/resolve
    其余预像键来自调用方
→ ready inspect
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-GATE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-BIND.md
packages/sdk/src/function/application/prepare-product-function-bind.ts
packages/sdk/test/item-05/prepare-product-function-bind.test.ts
```

禁止改 007 整页页首；禁止改 GATE/RESUME/S2 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。源码字符串不得出现 `callContext`。

factory 同 GATE 七键。input = GATE 去掉 `bindingDigest`/`preparedFingerprint`，加上 `prepareCommandFingerprint`、`preparedInputResourceReceiptCanonicalBytes`、`inputValidationReceiptDigest`、`promptBuilderDescriptorCanonicalBytes`、`operationDeadlineDigest`。禁止键含 `bindingDigest`、`preparedFingerprint`。

facts / 本轮 receipt 填：`functionBundleRef`、`functionBundleReceiptDigest`、`contractBundleRef`、`contractBundleReceiptDigest`、`modelResolutionRef`、`modelResolutionReceiptDigest`。缺任一 → `RECONCILIATION_REQUIRED`，不 fail。

## 5. Contract

### CTR-ITEM-05-074

**Surface：** `packages/sdk/src/function/application/prepare-product-function-bind.ts#createProductFunctionPrepareBind`。无 public export。

**输入 / 输出：** `{ operationRef, operationTotalMs }` + GATE 剩余非 digest 键 + L2 预像键 → ready inspect 或 mapped error。

**稳定错误：** 同 007-ORCH/TERM/GATE。`bindingDigest` extra-key → `FUNCTION_NOT_EXECUTABLE`。

**Mock / 消费方：** 组合测试：`function_frozen` 后 bind，`inspect.binding` 等于同键 L2；function freeze=1。

**版本：** `1`。信任调用方 `bindingDigest` 写入 ready 为 breaking。

## 6. 行为与边界

每输入结果唯一。已确定副作用不重放。N/A：Host secret。不重算 007-B/K/L，只调一次已有 S2。

## 7. 验收

真实 Operation Store：begin+function freeze+stage 后 bind。

- extra-key `bindingDigest`：`FUNCTION_NOT_EXECUTABLE`，freeze/write/check=0
- active total 走到 `ready`；`inspect.binding` 与一次 `assembleProductFunctionPreparationBindingDigestV1` 相等；function freeze=1
- `ready` 上再 bind 零写
- 同 Store 重建 inspect 相等

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-bind.test.ts packages/sdk/test/item-05/prepare-product-function-gate.test.ts packages/sdk/test/item-05/prepare-finalize-binding-assemble.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

缺 fact / recover 对不上 → `RECONCILIATION_REQUIRED`。S2/L2 形状错 → 映射后若属终态闭集则 TERM。不重建 latest。

## 9. 开工顺序

页首已 `ready / ready`。007 整页保持 `incomplete/blocked`。
