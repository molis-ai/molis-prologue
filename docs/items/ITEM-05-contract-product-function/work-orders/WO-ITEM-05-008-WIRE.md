# WO-ITEM-05-008-WIRE Product Function existing-attempt wire prepare

> 本页是 ACT-ITEM-05-008 的 **008-WIRE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-101、已验收 008-SEAL / 008-CONFIRM / 010-E。这是一份可独立观察的编排切片：CONFIRM 后再注入 010-E prepare，交出 handle + wire digest，**Provider effect 恒 0**。不得 execute，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-WIRE` / `CTR-ITEM-05-101` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptWire`：008-CONFIRM → 010-E。**不覆盖** execute、Host、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-SEAL` / `008-CONFIRM` / `WO-ITEM-03-010-E` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-STORE`](./WO-ITEM-05-008-STORE.md) 已 `done`；官方两阶段后继 [`WO-ITEM-05-008-SPLICE`](./WO-ITEM-05-008-SPLICE.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` CONFIRM + 010-E；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-CONFIRM / 010-E | **closed** |
| `02` 012 execute / Host | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

existing-attempt 在 durable handle 之后才能编 wire request：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，prepare=0
- SEAL 后：`runStage=prompt_persisted`，`attempt` 三键，`providerEffect=0`，prepare=1
- 未 seal：`RECONCILIATION_REQUIRED`，prepare=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / `mark-dispatched`；改 CONFIRM / 010-E 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / requestPrepare 注入。`requestPrepare.prepare` 注入 010-E。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptWire({ operation, requestPrepare })
prepare({ operationRef, intent, request })
→ 008-CONFIRM project({ operationRef })
→ requestPrepare.prepare({ intent, request })
→ { ...handle, request, requestBodyDigest, providerEffect:0 }
```

04 `{code}` 与 010 `{code}` 走已有 007 source 映射。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEAL.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WIRE.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-wire.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-wire.test.ts
```

禁止改 CONFIRM / 010-E 产品文件。数字字面不得下划线。

factory `{operation,requestPrepare}`。三键 `{operationRef,intent,request}`。intent 必须 010-D 三键。

## 5. Contract

### CTR-ITEM-05-101

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-wire.ts#createProductFunctionRunPreparedAttemptWire`。无 public export。

**输入 / 输出：** 三键 → CONFIRM handle + `{request,requestBodyDigest,providerEffect:0}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 004 persist / 012 prepare。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 prepare → handle + digest，prepare=1，execute=0。extra-key 零 prepare。未 seal reconcile。008-CONFIRM / 010-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-wire.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-confirm.test.ts packages/sdk/test/item-03/prepared-attempt-request-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

CONFIRM 失败不 prepare。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
