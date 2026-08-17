# WO-ITEM-04-004-AL Product Function dispatch-auth persist

> 本页是 ACT-ITEM-04-004 的 **004-AL** 唯一开工入口。实现者只读本页、CTR-ITEM-04-066、已验收 004-AK / 008-AUTH。这是一份可独立观察的切片：在 `prompt_persisted` 且已有 `run.route` 之后记下 `method=POST` 与 P0 `authScheme`，inspect 仍是 `prompt_persisted` 并带 `run.auth`。不得改 `transitions.ts`，不得 import `function/**`，不得 `mark-dispatched`，不得发明 origin / digest，不得把 04-011 / 05-007 / 05-008 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AL` / `CTR-ITEM-04-066` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordProductFunctionDispatchAuth`：`prompt_persisted` 上一次 CAS 追加 `record-product-function-dispatch-auth`，inspect 投影 `run.auth`。**不覆盖** transport、`mark-dispatched`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AK` / `WO-ITEM-05-008-AUTH` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-CLAMP`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CLAMP.md) 与 [`WO-ITEM-04-004-AM`](./WO-ITEM-04-004-AM.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-WRAP`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WRAP.md)。05-008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AK after-record + 012-D `method` / `authScheme`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AK / 008-AUTH | **closed** |
| `02` mark-dispatched / origin / transport | **out of scope** |
| `03` 04-011 / 007 / 008 / 03-010 / 03-012 | **out of scope** |

## 1. 功能与目标

P0 `method` / `authScheme` 必须 durable，重启只凭 Operation 看到同一字面：

- extra-key：`OPERATION_INVALID`，Clock/commit=0
- 未 `run.route`：`RECONCILIATION_REQUIRED`
- `method` 只接受 `POST`
- `authScheme` 只接受 `bearer` / `x-api-key`
- origin / path / url / authorization：`OPERATION_INVALID`
- 成功：facts+1 / rev+1，inspect `run.stage=prompt_persisted`，`run.auth={method:"POST",authScheme,providerEffect:0}`
- Attempt 仍 `prepared`
- 同 key replay
- 禁止改 `transitions.ts`，不 import `function/**`

### 1.1 非目标

dispatch / Host / execute / origin；改 stage 到 `model_call_active`；008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。复用 finalize after-record。无 `Date`。不发明 digest：只存 caller 给的 `method`、`authScheme` 与 `providerEffect`。

## 3. 架构位置与调用链

```text
recordProductFunctionDispatchAuth({
  operationRef, expectedStage:"prompt_persisted",
  method:"POST", authScheme, providerEffect:0, stageIdempotencyKey
})
→ inspect prompt_persisted + run.route
→ one CAS
→ inspect run.auth 三键
```

prefix facts 14 / op rev 14 / attempt rev 13；after facts 15 / op rev 15 / attempt rev 14。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AK.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AL.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-AUTH.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/item-04/product-function-dispatch-auth.test.ts
packages/sdk/test/fixtures/item-04/product-function-dispatch-auth.v1.json
```

禁止改 `transitions.ts` / `function/**`。数字字面不得下划线。fixture `FX-ITEM-04-076`。command kind 必须加入 `OperationCommandKindV1` 与 `COMMAND_KINDS`。inspect 允许 facts.length===15。内部 persist 与 inspect 留在本 WO。

## 5. Contract

### CTR-ITEM-04-066

**Surface：** `recordProductFunctionDispatchAuth`。无 public export。

**输入 / 输出：** 六键 → mutation receipt；inspect `run.auth` 三键。

**稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused + 008 后继编排。

**版本：** `1`。改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不写 Resource 正文。

## 7. 验收

008-AUTH 形状 `method=POST` + openai `authScheme=bearer` persist → inspect `run.auth` 相等。extra-key Clock/commit=0。未 route `RECONCILIATION_REQUIRED`。004-AK 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-dispatch-auth.test.ts packages/sdk/test/item-04/product-function-dispatch-route.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未 route 不写 auth。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。04-011 / 007 / 008 / 03-012 整页保持 blocked。
