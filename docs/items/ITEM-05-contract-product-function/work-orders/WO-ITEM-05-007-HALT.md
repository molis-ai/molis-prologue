# WO-ITEM-05-007-HALT Product Function cancel-aware mid-stage resume

> 本页是 ACT-ITEM-05-007 的 **007-HALT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-078、已验收 007-PUT / 007-X / 007-F / 007-P。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-HALT` / `CTR-ITEM-05-078` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionPrepareHalt`：prepared stage 一次 007-F + 007-X，inspect `cancelled`。之后 PUT/BIND resume 只读 `FUNCTION_CANCELLED`。**不覆盖** AbortSignal、007/008/04-011 整页 |
| 已完成前置 | `WO-ITEM-05-007-PUT` / `007-X` / `007-F` / `007-P` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-007-PIPE`](./WO-ITEM-05-007-PIPE.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-X + 007-F + inspect；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-X cancel / 007-P inspect cancelled | **closed** |
| `02` 007-F fingerprint | **closed** |
| `03` PUT/BIND cancelled 只 inspect | **closed**（本页用组合验收） |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

进程停在 `function_frozen`（或更后未 ready 的 prepared stage）后，trusted lifecycle 取消这次 prepare：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，inspect=0，cancel=0
- prepared：一次 007-F（`FUNCTION_CANCELLED` + 当前 stage）+ 一次 007-X，inspect `cancelled`
- 已 cancelled / failed：只 inspect，cancel=0，返回 mapped
- ready：只 inspect，cancel=0，返回 ready
- 之后 PUT persist 同一 Operation：`FUNCTION_CANCELLED`，function freeze 不增

### 1.1 非目标

AbortSignal / `callContext`；改 PUT/BIND 产品文件；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。不 import `session/application`。无 `Date`。

## 3. 架构位置与调用链

```text
halt({ operationRef })
→ inspect
→ ready：返回 inspect
→ failed/cancelled：mapped error
→ prepared：digest 007-F → cancelPreparation → inspect cancelled → FUNCTION_CANCELLED
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-PUT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-HALT.md
packages/sdk/src/function/application/prepare-product-function-halt.ts
packages/sdk/test/item-05/prepare-product-function-halt.test.ts
```

禁止改 PUT/BIND/007-X 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory：`operation`（须有 inspect + cancel）。input 仅 `operationRef`。禁止键含 `execute`、`signal`、`reasonCode`。cancel `idempotencyKey` 固定 `pfp:cancel:halt`。

## 5. Contract

### CTR-ITEM-05-078

**Surface：** `packages/sdk/src/function/application/prepare-product-function-halt.ts#createProductFunctionPrepareHalt`。无 public export。

**输入 / 输出：** `{ operationRef }` → ready inspect 或 mapped error。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；prepared cancel 后 `FUNCTION_CANCELLED`。

**Mock / 消费方：** 组合测试：function_frozen → halt → cancelled；再 PUT → `FUNCTION_CANCELLED`，freeze=1。

**版本：** `1`。cancelled 后仍继续 freeze 为 breaking。

## 6. 行为与边界

每输入结果唯一。ready 零写。N/A：Host secret。无 JS timer。

## 7. 验收

真实 Operation Store：begin+function freeze+stage 后 halt。

- extra-key：`FUNCTION_NOT_EXECUTABLE`，cancel=0
- function_frozen → `FUNCTION_CANCELLED`；inspect `cancelled`
- 再 PUT persist：`FUNCTION_CANCELLED`；function freeze 仍为 1；contract freeze=0
- ready 上 halt 零 cancel

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-halt.test.ts packages/sdk/test/item-05/prepare-product-function-bind-persist.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

cancel 自身失败 → `RECONCILIATION_REQUIRED`。不自动重放。

## 9. 开工顺序

页首已 `ready / ready`。007 / 008 / 04-011 整页保持 blocked。
