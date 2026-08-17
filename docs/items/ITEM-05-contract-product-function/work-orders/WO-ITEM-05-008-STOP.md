# WO-ITEM-05-008-STOP Product Function dispatch stop

> 本页是 ACT-ITEM-05-008 的 **008-STOP** 唯一开工入口。实现者只读本页、CTR-ITEM-05-113、已验收 008-TIE / 008-QUIT。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-TIE，再 008-QUIT，交出 cancelled handle，**execute 恒 0**。不得调 Host，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-STOP` / `CTR-ITEM-05-113` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptStop`：008-TIE → 008-QUIT。**不覆盖** Host execute、012 整页 |
| 已完成前置 | `WO-ITEM-05-008-TIE` / `008-QUIT` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-FAIL`](./WO-ITEM-05-008-FAIL.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-HALT`](./WO-ITEM-05-008-HALT.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` TIE + QUIT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-TIE / 008-QUIT | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 后一条编排同时完成 prepare 并在 Host 前取消：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，TIE persist=0，cancel=0
- SEAL 后 persist：inspect `cancelled`，`FUNCTION_CANCELLED`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 `terminalFingerprint`

### 1.1 非目标

execute / Host / 改 `transitions.ts`；改 TIE / QUIT 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchPrepare}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptStop({
  operation, requestPrepare, dispatchIntent, dispatchPrepare
})
persist({ 五键 TIE + terminalFingerprint, idempotencyKey })
→ 008-TIE persist
→ 008-QUIT quit({ operationRef, terminalFingerprint, idempotencyKey })
→ cancelled handle
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-TIE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-QUIT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STOP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-stop.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-stop.test.ts
```

禁止改 TIE / QUIT 产品文件。数字字面不得下划线。不发明 digest。

factory 四键。七键输入。

## 5. Contract

### CTR-ITEM-05-113

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-stop.ts#createProductFunctionRunPreparedAttemptStop`。无 public export。

**输入 / 输出：** 七键 → cancelled handle。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-FAIL。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → cancelled，execute=0。extra-key 零 persist。008-TIE / 008-QUIT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-stop.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-tie.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-quit.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

TIE 失败不 cancel。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
