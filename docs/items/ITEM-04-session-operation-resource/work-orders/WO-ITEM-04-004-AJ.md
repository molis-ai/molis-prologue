# WO-ITEM-04-004-AJ Product Function dispatch-prepare persist

> 本页是 ACT-ITEM-04-004 的 **004-AJ** 唯一开工入口。实现者只读本页、CTR-ITEM-04-064、已验收 004-AI / 008-PRIME。这是一份可独立观察的切片：在 `prompt_persisted` 且已有 `run.request` 之后记下 `phase=prepare`，inspect 仍是 `prompt_persisted` 并带 `run.prepare`。不得改 `transitions.ts`，不得 import `function/**`，不得 `mark-dispatched`，不得把 04-011 / 05-007 / 05-008 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AJ` / `CTR-ITEM-04-064` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordProductFunctionDispatchPrepare`：`prompt_persisted` 上一次 CAS 追加 `record-product-function-dispatch-prepare`。**不覆盖** transport、`mark-dispatched`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AI` / `WO-ITEM-05-008-PRIME` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-STAMP`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STAMP.md) 已 `done`；下一主链路 [`WO-ITEM-04-004-AK`](./WO-ITEM-04-004-AK.md)。05-008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AI after-record + 012-A phase；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AI / 008-PRIME | **closed** |
| `02` mark-dispatched / transport | **out of scope** |
| `03` 04-011 / 007 / 008 / 03-010 / 03-012 | **out of scope** |

## 1. 功能与目标

dispatch-prepare 身份必须 durable，重启只凭 Operation 看到同一 phase：

- extra-key：`OPERATION_INVALID`，Clock/commit=0
- 未 `run.request`：`RECONCILIATION_REQUIRED`
- 成功：facts+1 / rev+1，inspect `run.stage=prompt_persisted`，`run.prepare={phase:"prepare",providerEffect:0}`
- Attempt 仍 `prepared`
- 同 key replay
- 禁止改 `transitions.ts`，不 import `function/**`

### 1.1 非目标

dispatch / Host / execute；改 stage 到 `model_call_active`；008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。复用 finalize after-record。无 `Date`。不发明 digest：只存 caller 给的 `phase` 与 `providerEffect`。

## 3. 架构位置与调用链

```text
recordProductFunctionDispatchPrepare({
  operationRef, expectedStage:"prompt_persisted",
  phase:"prepare", providerEffect:0, stageIdempotencyKey
})
→ inspect prompt_persisted + run.request
→ one CAS
→ inspect run.prepare 两键
```

prefix facts 12 / op rev 12 / attempt rev 11；after facts 13 / op rev 13 / attempt rev 12。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AI.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AJ.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/item-04/product-function-dispatch-prepare.test.ts
packages/sdk/test/fixtures/item-04/product-function-dispatch-prepare.v1.json
```

禁止改 `transitions.ts` / `function/**`。数字字面不得下划线。fixture `FX-ITEM-04-074`。command kind 必须加入 `OperationCommandKindV1` 与 `COMMAND_KINDS`。inspect 允许 facts.length===13。

## 5. Contract

### CTR-ITEM-04-064

**Surface：** `recordProductFunctionDispatchPrepare`。无 public export。

**输入 / 输出：** 五键 → mutation receipt；inspect `run.prepare` 两键。

**稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused + 008 后继编排。

**版本：** `1`。改 run.stage / mark-dispatched / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不写 Resource 正文。

## 7. 验收

008-PRIME 形状 phase persist → inspect `run.prepare` 相等。extra-key Clock/commit=0。未 request `RECONCILIATION_REQUIRED`。004-AI 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-dispatch-prepare.test.ts packages/sdk/test/item-04/product-function-prepared-request.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

失败不改 stage。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。04-011 / 007 / 008 / 03-010 / 03-012 整页保持 blocked。
