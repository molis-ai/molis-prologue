# WO-ITEM-04-004-AN Product Function dispatch-profile persist

> 本页是 ACT-ITEM-04-004 的 **004-AN** 唯一开工入口。实现者只读本页、CTR-ITEM-04-068、已验收 004-AM / 008-SNAG。这是一份可独立观察的切片：在 `prompt_persisted` 且已有 `run.header` 之后，把官方 012-E 闭集写成 durable `run.profile`，inspect 仍是 `prompt_persisted` 并带 `run.profile`。不得改 `transitions.ts`，不得 import `function/**`，不得 `mark-dispatched`，不得发明 origin / digest，不得把 04-011 / 05-007 / 05-008 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AN` / `CTR-ITEM-04-068` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordProductFunctionDispatchProfile`：`prompt_persisted` 上一次 CAS 追加 `record-product-function-dispatch-profile`，inspect 投影 `run.profile`。**不覆盖** transport、`mark-dispatched`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AM` / `WO-ITEM-05-008-SNAG` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-CITE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CITE.md)、[`WO-ITEM-05-008-PEEK`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEEK.md)、[`WO-ITEM-05-008-NOTE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-NOTE.md)、[`WO-ITEM-05-008-SCAN`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SCAN.md)、[`WO-ITEM-05-008-CAST`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CAST.md)、[`WO-ITEM-05-008-LACE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-LACE.md)、[`WO-ITEM-05-008-STITCH`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STITCH.md) 与 [`WO-ITEM-05-008-REND`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-REND.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-YANK`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-YANK.md) 已冻 `ready/ready`。05-008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AM after-record + 012-E 闭集；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AM / 008-SNAG | **closed** |
| `02` mark-dispatched / origin / transport | **out of scope** |
| `03` 04-011 / 007 / 008 / 03-010 / 03-012 | **out of scope** |

## 1. 功能与目标

官方 012-E 闭集必须 durable，重启只凭 Operation 看到同一字面：

- extra-key：`OPERATION_INVALID`，Clock/commit=0
- 未 `run.header`：`RECONCILIATION_REQUIRED`
- `routeKey` 只接受 `openai.chat-completions.v1` / `anthropic.messages.v1`，且必须等于 durable `run.route`
- `authScheme` 只接受 `bearer` / `x-api-key`，且必须等于 durable `run.auth`
- 成功：facts+1 / rev+1，inspect `run.stage=prompt_persisted`，`run.profile={phase:"prepare",routeKey,method:"POST",authScheme,headerName:"content-type",headerValue:"application/json",providerEffect:0}`
- Attempt 仍 `prepared`
- 同 key replay
- origin / path / url / authorization：`OPERATION_INVALID`
- 禁止改 `transitions.ts`，不 import `function/**`

### 1.1 非目标

dispatch / Host / execute / origin；改 stage 到 `model_call_active`；008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。复用 finalize after-record。无 `Date`。不发明 digest：只存闭集 012-E 七键。

## 3. 架构位置与调用链

```text
recordProductFunctionDispatchProfile({
  operationRef, expectedStage:"prompt_persisted",
  routeKey, authScheme, providerEffect:0, stageIdempotencyKey
})
→ inspect prompt_persisted + run.header
→ routeKey / authScheme 必须等于 durable prefix
→ one CAS
→ inspect run.profile 七键
```

prefix facts 16 / op rev 16 / attempt rev 15；after facts 17 / op rev 17 / attempt rev 16。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AM.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AN.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SNAG.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/item-04/product-function-dispatch-profile.test.ts
packages/sdk/test/fixtures/item-04/product-function-dispatch-profile.v1.json
```

禁止改 `transitions.ts` / `function/**`。数字字面不得下划线。fixture `FX-ITEM-04-078`。command kind 必须加入 `OperationCommandKindV1` 与 `COMMAND_KINDS`。inspect 允许 facts.length===17。内部 persist 与 inspect 留在本 WO。

## 5. Contract

### CTR-ITEM-04-068

**Surface：** `recordProductFunctionDispatchProfile`。无 public export。

**输入 / 输出：** 六键 → mutation receipt；inspect `run.profile` 七键。

**稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused + 008 后继编排。

**版本：** `1`。改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不写 Resource 正文。

## 7. 验收

008-SEAM 形状 persist → inspect `run.profile` 等于官方 012-E 闭集。extra-key Clock/commit=0。未 header reconcile。004-AM 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-dispatch-profile.test.ts packages/sdk/test/item-04/product-function-dispatch-header.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未 header 不写 profile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。04-011 / 007 / 008 / 03-012 整页保持 blocked。
