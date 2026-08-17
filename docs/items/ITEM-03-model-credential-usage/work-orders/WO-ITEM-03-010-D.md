# WO-ITEM-03-010-D existing-attempt ModelCall 预检

> 本页是 ACT-ITEM-03-010 的 **010-D** 唯一开工入口。实现者只读本页、CTR-ITEM-03-022、已验收 010-A/C 与 008-HANDLE。这是一份可独立观察的 Domain 切片：existing Product Function Attempt 的 ModelCall 只编译闭集 intent，**新 Operation/Attempt 计数恒 0**。不得调用 transport / `prepareOrReplay`，不得把 010 / 012 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-D` / `CTR-ITEM-03-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compilePreparedAttemptModelCallIntentV1`。**不覆盖** Host execute、两阶段 transport、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-A` / `010-C` / `WO-ITEM-05-008-HANDLE` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-010-E`](./WO-ITEM-03-010-E.md) 与 [`WO-ITEM-03-010-F`](./WO-ITEM-03-010-F.md) 已 `done`；官方收口 [`WO-ITEM-03-010-G`](./WO-ITEM-03-010-G.md) 已冻 `ready/ready`。010 / 012 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 010-A 空 tools + 008 policy 形状；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-A 空 tools / 010-C 三界 | **closed** |
| `02` 012 两阶段 transport | **out of scope** |
| `03` 010 / 008 / 04-011 整页 | **out of scope** |

## 1. 功能与目标

008 §3.7：existing-attempt 不得 `prepare` 新 Operation。本页先冻 intent：

- extra-key / `prepare` / 新 `operationId`：`MODEL_INPUT_INVALID`
- 合法闭集：`disposition=existing_attempt`，`newOperationCount=0`，`newAttemptCount=0`
- `tools` 必须 `[]`，`toolChoice="none"`，`parallelToolCalls=false`
- 禁止键含 `prepareOrReplay` / `execute` / `callback` / `Date`
- 不读 Resource 正文，不调 Host

### 1.1 非目标

dispatch / transport；改 010-A/C；010 整页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。无 `Date`。不 import `session/application` / `function/**`。

## 3. 架构位置与调用链

```text
compilePreparedAttemptModelCallIntentV1({
  schemaVersion:1, operationRef, attemptRef, sessionRef,
  promptContentDigest, messageIntentFingerprint, messagesFingerprint,
  policy:{ connectTimeoutMs, idleTimeoutMs, totalTimeoutMs, tools, toolChoice, parallelToolCalls }
})
→ { schemaVersion:1, disposition:"existing_attempt", newOperationCount:0, newAttemptCount:0 }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-D.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/prepared-attempt-model-call.ts
packages/sdk/test/item-03/prepared-attempt-model-call.test.ts
```

禁止改 010-A/C 产品文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-03-022

**Surface：** `packages/sdk/src/model/domain/prepared-attempt-model-call.ts#compilePreparedAttemptModelCallIntentV1`。无 public export。

**输入 / 输出：** 八键 → `{disposition:"existing_attempt",newOperationCount:0,newAttemptCount:0}`。

**稳定错误：** extra-key / 新 Operation 字段 `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused + 008 后继编排。后继 transport。

**版本：** `1`。调用 execute / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

合法闭集 new counts=0。extra-key / `prepare` 键失败。010-A 空 tools 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/prepared-attempt-model-call.test.ts packages/sdk/test/item-03/model-call-options.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 intent 不进入 transport。不自动新建 Attempt。

## 9. 开工顺序

页首已 `ready / done`。010 / 012 / 008 整页保持 blocked。
