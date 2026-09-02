# WO-ITEM-04-004-AI Product Function prepared-request persist

> 本页是 ACT-ITEM-04-004 的 **004-AI** 唯一开工入口。实现者只读本页、CTR-ITEM-04-063、已验收 004-AH / 008-WIRE。这是一份可独立观察的切片：在 `prompt_persisted` 且已有 `run.attempt` 之后记下 `requestBodyDigest`，inspect 仍是 `prompt_persisted` 并带 `run.request`。不得改 `transitions.ts`，不得 import `function/**`，不得 `mark-dispatched`，不得把 04-011 / 05-007 / 05-008 / 03-010 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AI` / `CTR-ITEM-04-063` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordProductFunctionPreparedRequest`：`prompt_persisted` 上一次 CAS 追加 `record-product-function-prepared-request`。**不覆盖** transport、`mark-dispatched`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AH` / `WO-ITEM-05-008-WIRE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PROOF`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PROOF.md) 已 `done`；下一主链路 [`WO-ITEM-04-004-AJ`](./WO-ITEM-04-004-AJ.md)。05-008 / 04-011 / 03-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AH after-record + 010-E digest；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AH / 008-WIRE | **closed** |
| `02` mark-dispatched / transport | **out of scope** |
| `03` 04-011 / 007 / 008 / 03-010 | **out of scope** |

## 1. 功能与目标

wire request 身份必须 durable，重启只凭 Operation 看到同一 digest：

- extra-key：`OPERATION_INVALID`，Clock/commit=0
- 未 `run.attempt`：`RECONCILIATION_REQUIRED`
- 成功：facts+1 / rev+1，inspect `run.stage=prompt_persisted`，`run.request={requestBodyDigest,providerEffect:0}`
- Attempt 仍 `prepared`
- 同 key replay
- 禁止改 `transitions.ts`，不 import `function/**`

### 1.1 非目标

dispatch；改 stage 到 `model_call_active`；008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。复用 finalize after-record。无 `Date`。不发明 digest：只存 caller 给的 `requestBodyDigest`。

## 3. 架构位置与调用链

```text
recordProductFunctionPreparedRequest({
  operationRef, expectedStage:"prompt_persisted",
  requestBodyDigest, providerEffect:0, stageIdempotencyKey
})
→ inspect prompt_persisted + run.attempt
→ one CAS
→ inspect run.request 两键
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AH.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AI.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/item-04/product-function-prepared-request.test.ts
packages/sdk/test/fixtures/item-04/product-function-prepared-request.v1.json
```

禁止改 `transitions.ts` / `function/**`。数字字面不得下划线。fixture `FX-ITEM-04-073`。command kind 必须加入 `COMMAND_KINDS`。inspect 允许 facts.length===12。

## 5. Contract

### CTR-ITEM-04-063

**Surface：** `recordProductFunctionPreparedRequest`。无 public export。

**输入 / 输出：** 五键 → mutation receipt；inspect `run.request` 两键。

**稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused + 008 后继编排。

**版本：** `1`。改 run.stage / mark-dispatched / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不写 Resource 正文。

## 7. 验收

008-WIRE 形状 digest persist → inspect `run.request` 相等。extra-key Clock/commit=0。未 attempt `RECONCILIATION_REQUIRED`。004-AH 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-prepared-request.test.ts packages/sdk/test/item-04/product-function-prepared-attempt.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

失败不改 stage。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。04-011 / 007 / 008 / 03-010 整页保持 blocked。
