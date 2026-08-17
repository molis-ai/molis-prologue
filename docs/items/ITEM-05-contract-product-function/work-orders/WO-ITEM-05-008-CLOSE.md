# WO-ITEM-05-008-CLOSE Product Function prepared-request close

> 本页是 ACT-ITEM-05-008 的 **008-CLOSE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-104、已验收 008-STORE / 008-PROOF。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-STORE，再 008-PROOF，交出 handle + durable `request`。不得 execute，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-CLOSE` / `CTR-ITEM-05-104` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptClose`：008-STORE → 008-PROOF。**不覆盖** execute、Host、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-STORE` / `008-PROOF` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PREP`](./WO-ITEM-05-008-PREP.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-PRIME`](./WO-ITEM-05-008-PRIME.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` STORE + PROOF；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-STORE / 008-PROOF | **closed** |
| `02` 012 execute / Host | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 后一条编排同时持久化 request digest 并交出 same handle：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，STORE persist=0
- SEAL 后 persist：`runStage=prompt_persisted`，`request` 两键，operation rev 12
- 同 factory 再调：STORE prepare=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / `mark-dispatched`；改 STORE / PROOF 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare}` 与 STORE 相同。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptClose({ operation, requestPrepare })
persist({ 四键 STORE })
→ 008-STORE persist
→ 008-PROOF project({ operationRef })
→ PROOF handle + request 两键
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STORE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PROOF.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CLOSE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-close.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-close.test.ts
```

禁止改 STORE / PROOF 产品文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-05-104

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-close.ts#createProductFunctionRunPreparedAttemptClose`。无 public export。

**输入 / 输出：** 四键 → PROOF handle + `request` 两键。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 012 prepare。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + `request` 两键，rev 12。再调 STORE prepare=0。extra-key 零 persist。008-STORE / 008-PROOF 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-close.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-store.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-proof.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

STORE 失败不 project proof。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
