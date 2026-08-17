# WO-ITEM-03-010-E existing-attempt adapter.prepare

> 本页是 ACT-ITEM-03-010 的 **010-E** 唯一开工入口。实现者只读本页、CTR-ITEM-03-023、已验收 010-D / 008-SEAL。这是一份可独立观察的切片：existing Product Function Attempt 上注入 adapter.prepare，交出 wire request 与 `requestBodyDigest`，**Provider effect 恒 0**。不得调用 execute / Host / `mark-dispatched`，不得把 010 / 012 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-E` / `CTR-ITEM-03-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createPreparedAttemptRequestPrepare`：注入 `adapter.prepare`。**不覆盖** execute、Host network、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-D` / `WO-ITEM-05-008-SEAL` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-WIRE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WIRE.md) 已 `done`；下一主链路 [`WO-ITEM-03-010-F`](./WO-ITEM-03-010-F.md) 已冻 `ready/ready`。010 / 012 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 010-D 三键 + 已有 `ProviderAdapter.prepare`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-D / 008-SEAL | **closed** |
| `02` 012 Host execute | **out of scope** |
| `03` 010 / 008 / 04-011 整页 | **out of scope** |

## 1. 功能与目标

010 §4 步骤 5：adapter.prepare 是纯 request bytes，Provider effect=0。本页先把这条冻成可观察缝：

- extra-key / `execute` / 新 `operationId`：`MODEL_INPUT_INVALID`，prepare=0
- 合法：`intent.disposition=existing_attempt`，计数恒 0，`prepare=1`，`execute=0`，`requestBodyDigest` 等于 wire `bodyDigest`
- 禁止键含 `prepareOrReplay` / `dispatch` / `fetch` / `Date`
- 不 import `adapters/` / `session/application` / `function/**`

### 1.1 非目标

Host / execute / `mark-dispatched`；改 010-D / adapter 产品文件；010 整页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。`adapter.prepare` 由 composition 注入。无 `Date`。不发明 digest：只投影 adapter 已有 `bodyDigest`。

## 3. 架构位置与调用链

```text
createPreparedAttemptRequestPrepare({ adapter })
prepare({
  intent:{ disposition:"existing_attempt", newOperationCount:0, newAttemptCount:0 },
  request: CanonicalModelRequest
})
→ adapter.prepare(request) 一次
→ { request: ProviderWireRequest, requestBodyDigest, providerEffect:0 }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-D.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-E.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/application/prepared-attempt-request-prepare.ts
packages/sdk/test/item-03/prepared-attempt-request-prepare.test.ts
```

禁止改 010-D / adapter 产品文件。数字字面不得下划线。

factory `{adapter}` 须有 `prepare`。intent 必须 010-D 三键。`requestBodyDigest` 取 `wire.bodyDigest`。

## 5. Contract

### CTR-ITEM-03-023

**Surface：** `packages/sdk/src/model/application/prepared-attempt-request-prepare.ts#createPreparedAttemptRequestPrepare`。无 public export。

**输入 / 输出：** `{intent,request}` → `{request,requestBodyDigest,providerEffect:0}`。

**稳定错误：** extra-key / 非法 intent `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继 012 prepare / 004 persist。

**版本：** `1`。调用 execute / Host / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。adapter.prepare 失败按 `MODEL_INPUT_INVALID` 关闭。

## 7. 验收

合法闭集 prepare=1、execute=0、digest 相等。extra-key 零 prepare。010-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/prepared-attempt-request-prepare.test.ts packages/sdk/test/item-03/prepared-attempt-model-call.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 intent 不进入 prepare。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。010 / 012 / 008 整页保持 blocked。
