# WO-ITEM-05-008-PROOF Product Function prepared-request proof

> 本页是 ACT-ITEM-05-008 的 **008-PROOF** 唯一开工入口。实现者只读本页、CTR-ITEM-05-103、已验收 008-STORE / 008-CONFIRM。这是一份可独立观察的编排切片：只凭 Operation ref 投影 same handle，且必须带 durable `run.request` 两键。不得 execute，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PROOF` / `CTR-ITEM-05-103` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptProof`：inspect → handle + `run.request`。**不覆盖** execute、Host、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-STORE` / `008-CONFIRM` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-CLOSE`](./WO-ITEM-05-008-CLOSE.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` CONFIRM + 004-AI inspect；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-STORE / 008-CONFIRM | **closed** |
| `02` 012 execute / Host | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

request digest 必须能只凭 Operation ref 确认已经 durable：

- extra-key：`FUNCTION_NOT_EXECUTABLE`
- STORE 后：`runStage=prompt_persisted`，`attempt` 三键，`request` 两键
- 仅 SEAL / 未 store：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

execute / Host / `mark-dispatched`；改 CONFIRM / STORE 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptProof({ operation })
project({ operationRef })
→ inspect
→ { ...CONFIRM handle, request:{requestBodyDigest,providerEffect:0} }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STORE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PROOF.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-proof.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-proof.test.ts
```

禁止改 STORE / CONFIRM 产品文件。数字字面不得下划线。

factory `{operation}`。一键 `operationRef`。`run.request` 缺失则 reconcile。

## 5. Contract

### CTR-ITEM-05-103

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-proof.ts#createProductFunctionRunPreparedAttemptProof`。无 public export。

**输入 / 输出：** 一键 → CONFIRM handle + `request` 两键。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 store `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 012 prepare。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

STORE 后 project → `run.request` 两键。extra-key。仅 SEAL `RECONCILIATION_REQUIRED`。008-STORE / 008-CONFIRM 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-proof.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-store.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-confirm.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

inspect 失败不 invent proof。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
