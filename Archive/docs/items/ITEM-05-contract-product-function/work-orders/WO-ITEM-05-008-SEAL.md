# WO-ITEM-05-008-SEAL Product Function existing-attempt seal

> 本页是 ACT-ITEM-05-008 的 **008-SEAL** 唯一开工入口。实现者只读本页、CTR-ITEM-05-100、已验收 008-RECORD / 008-CONFIRM。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-RECORD，再 008-CONFIRM，交出 handle + durable `attempt`。不得 dispatch，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-SEAL` / `CTR-ITEM-05-100` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptSeal`：008-RECORD → 008-CONFIRM。**不覆盖** transport、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-RECORD` / `008-CONFIRM` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-010-E`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-E.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` RECORD + CONFIRM；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-RECORD / 008-CONFIRM | **closed** |
| `02` 012 transport / dispatch | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 后一条编排同时持久化 existing-attempt 并交出 same handle：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，RECORD persist=0
- fenced 后 persist：`runStage=prompt_persisted`，`attempt` 三键，operation rev 11
- 同 factory 再调：RECORD build=0
- 禁止键含 `prepare` / `callback` / `Date` / `execute` / `dispatch`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

dispatch / transport；改 RECORD / CONFIRM 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory 七键与 RECORD 相同。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptSeal({
  operation, resource, intent, builder, modelInput, timeouts, attemptIntent
})
persist({ 十三键 RECORD })
→ 008-RECORD persist
→ 008-CONFIRM project({ operationRef })
→ CONFIRM handle + attempt 三键
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RECORD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CONFIRM.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEAL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-seal.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-seal.test.ts
```

禁止改 RECORD / CONFIRM 产品文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-05-100

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-seal.ts#createProductFunctionRunPreparedAttemptSeal`。无 public export。

**输入 / 输出：** 十三键 → CONFIRM handle + `attempt` 三键。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 fenced `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 transport。

**版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。

## 7. 验收

fence 后 persist → handle + `attempt` 三键，rev 11。再调 RECORD build=0。extra-key 零 persist。008-RECORD / 008-CONFIRM 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-seal.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-record.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-confirm.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

RECORD 失败不 project handle。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
