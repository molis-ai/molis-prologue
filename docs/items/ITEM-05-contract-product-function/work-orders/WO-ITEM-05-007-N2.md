# WO-ITEM-05-007-N2 resolveModel 从 007-Z context（无改 007-N 五键）

> 本页是 ACT-ITEM-05-007 的 **007-N2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-054、已验收 007-Z / 007-N / 007-T2。不得改 007-N 五键，不得改 ITEM-03 source，不得从 `recover` 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-N2` / `CTR-ITEM-05-054` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `resolveModelFromContext`：007-Z 五键 + `selection` + `requiredCapabilities` + `idempotencyKey` → 一次 007-N 同款 `resolve()`。**不覆盖** 改 007-N、`recover`、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-Z` / `WO-ITEM-05-007-N` / `WO-ITEM-05-007-T2` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-I2`](./WO-ITEM-05-007-I2.md) 从 context 调 recoverFunction。05-007 / 06-008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-Z 五键 + 007-N；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-Z context 五键 | **closed** |
| `02` 007-N / 03-008 `resolve()` 五键 | **closed**（本页只调一次，不复制 resolution） |
| `03` 007 §3.5 / §6.1 resolve 吃同一 context | **closed**（本页只抽 refs，不发明第二 resolve 语义） |
| `04` 05-007 / 03-010 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-N 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-N 五键。不实现 `recover`。不改 ITEM-03 source。

007 整页 `fail()` / `inspect()` / `begin()` 不吃 context，不得再切 fail-from-context 或 inspect-from-context。03-008 禁止 `model-resolution-receipt` 第二 ledger，本页不实现 `recover`。

## 1. 功能与目标

007 §3.5 `resolve` 与 §6.1 已写死：begin 后每个 model await 吃同一 context。007-N 仍只吃五键。本刀抽 refs 转发：

- 闭集八键：`sessionRef`、`operationRef`、`attemptRef`、`deadline`、`signal`、`selection`、`requiredCapabilities`、`idempotencyKey`
- `deadline` 形状同 007-V2；`signal` 只要求 own enumerable
- 一次 `resolve({ schemaVersion:1, sessionRef, operationRef, selection, requiredCapabilities, idempotencyKey })`
- `selection` / `requiredCapabilities` 原样交给已有 `resolve()`，本页不解释 capability
- extra-key / 非法 ref / 非法 key：`FUNCTION_PREPARE_INPUT_INVALID`，`resolve`=0
- `resolve()` 业务错误原样抛出

### 1.1 非目标

改 007-N 五键；`recover`；modelPolicy compiler；改 ITEM-03；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `ModelResolutionReceiptV1`。不改 `prepare-model-resolve.ts`。不 value-import `createModelResolutionService`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareModelResolveFromContext({ modelResolve })
resolveModelFromContext(八键)
→ 校验 007-Z 五键
→ resolve(007-N 同款 payload)
```

### 3.1 只读 accepted source

007-Z；007-N；007-V2 deadline 形状。禁止占用 `FX-ITEM-05-001`～`056`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-N.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-T2.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-N2.md
packages/sdk/src/function/application/prepare-model-resolve-context.ts
packages/sdk/test/fixtures/item-05/prepare-model-resolve-context.v1.json
packages/sdk/test/item-05/prepare-model-resolve-context.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-03 source；禁止改 007-N 源码；禁止 `recover`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

factory 闭集：`modelResolve`。必须自有 `resolve`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`idempotencyKey`：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`。`schemaVersion` 只注入字面 `1`，调用方不得自带该键。

## 5. Contract

### CTR-ITEM-05-054

**Surface：** `packages/sdk/src/function/application/prepare-model-resolve-context.ts#createProductFunctionPrepareModelResolveFromContext` / `resolveModelFromContext`。无 public export。

**输入 / 输出：** 007-Z 五键 + 007-N 后三键 → 已有 `ModelResolutionReceiptV1`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `resolve()`。

**Mock / 消费方：** focused `FX-ITEM-05-057`。后继 007 整页 orchestrator。

**版本：** `1`。改 007-N 五键 / recover / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。`resolve` 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-model-resolve-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-057",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 `resolve`，注入 `schemaVersion:1`，session/operation refs 来自 context；extra-key 时 `resolve`=0。007-N 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-model-resolve-context.test.ts packages/sdk/test/item-05/prepare-model-resolve.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-model-resolve-context.ts packages/sdk/test/fixtures/item-05/prepare-model-resolve-context.v1.json packages/sdk/test/item-05/prepare-model-resolve-context.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-N 五键、`recover`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + focused。
3. 跑 §7。
