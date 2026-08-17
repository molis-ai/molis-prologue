# WO-ITEM-04-004-AG Product Function prompt-intent persist（recordPrompt）

> 本页是 ACT-ITEM-04-004 的 **004-AG** 唯一开工入口。实现者只读本页、CTR-ITEM-04-060、已验收 004-AF。这是 008 `recordPrompt` 的第一份可独立观察切片：在 `builder_invocation_fenced` 之后、dispatch 之前，把 prompt-intent receipt 写入同一 Operation。不得改 `transitions.ts`，不得 import `function/**`，不得调用 PromptBuilder，不得发明 digest 算法，不得把 04-011 / 05-007 / 05-008 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AG` / `CTR-ITEM-04-060` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordProductFunctionPrompt`：`builder_invocation_fenced` 上一次 CAS 追加 `record-product-function-prompt`。inspect `run.stage=prompt_persisted`。Attempt 仍 `prepared`。**不覆盖** message codec、Resource 正文 write、PromptBuilder 调用、`mark-dispatched`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AF` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AH`](./WO-ITEM-04-004-AH.md)。05-008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AF after-record + 闭集 receipt 形状闸；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AF fence | **closed** |
| `02` ITEM-03 durable intent codec | **out of scope**（本页只存 caller 已给的 fingerprint/digest） |
| `03` 04-007 prompt-intent body writer | **out of scope**（正文仍归 007 Resource） |
| `04` 04-011 / 007 / 008 整页 | **out of scope** |

## 1. 功能与目标

fence 之后，Operation 必须能记下 prompt-intent 的 resource ref 与 digest，重启只凭 Operation 看到 `prompt_persisted`，且不重调 builder：

- extra-key：`OPERATION_INVALID`，Clock/commit=0
- 未 fenced：`RECONCILIATION_REQUIRED`，不写
- 合法：facts 9→10，rev 10，Attempt 仍 prepared
- inspect `run.stage=prompt_persisted`，并带 `prompt.{resourceRef,contentDigest,messageIntentFingerprint,promptFactDigest}`
- same key + 同一 payload：`replayed`
- same key + 不同 payload：`IDEMPOTENCY_CONFLICT`
- 已 persist 再换 key：`OPERATION_INVALID`
- 不发明 SHA；四个 digest 只验 `sha256:`+64 hex
- builder 调用恒 0

### 1.1 非目标

编码 `ModelMessageInputV1`；`writePreparedInput` 新角色；调用 PromptBuilder；`mark-dispatched`；008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。不 import `function/**`。正文不进 Operation。无 `Date`。

## 3. 架构位置与调用链

```text
recordProductFunctionPrompt({
  operationRef, expectedStage:"builder_invocation_fenced",
  resourceRef, contentDigest, messageIntentFingerprint, promptFactDigest,
  stageIdempotencyKey
})
→ 前缀：facts.length===9 且 facts[8]===fence-builder-invocation
→ 一次 004-M after-record
→ fact kind record-product-function-prompt
→ inspect ready + run.prompt_persisted
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AF.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AG.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/product-function-prompt-persist.v1.json
packages/sdk/test/item-04/product-function-prompt-persist.test.ts
```

禁止改 `transitions.ts`；禁止改 004-AF 四键；禁止占用 `FX-ITEM-04-001`～`069`。数字字面不得下划线。源码不得出现 `function/domain`、`adapters/`、`Date.now`。

command kind 字面 `record-product-function-prompt`。payload 闭集：

```text
expectedStage==="builder_invocation_fenced"
resourceRef kind==="result-resource"
contentDigest
messageIntentFingerprint
promptFactDigest
```

inspect 允许 `facts.length` 7 / 8 / 9 / 10。`run.stage` 在 10 时为 `prompt_persisted`。复用 `proposeProductFunctionPreparationFinalizeV1`。

## 5. Contract

### CTR-ITEM-04-060

**Surface：** `operation-service.ts#recordProductFunctionPrompt`；inspect `run.prompt`。

**输入 / 输出：** 七键 → mutation receipt；inspect `prompt_persisted`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-070`。后继 05 persist / 007 body writer。

**版本：** `1`。发明 digest / 调用 builder / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

不 dispatch，不调 callback，不写 Resource 正文。N/A：Host secret。

## 7. 验收

`product-function-prompt-persist.v1.json` 至少 extra-key。live：004-AF fence 后 record → rev 10、inspect `prompt_persisted` 且 prompt 四键相等；same key replay；未 fenced `RECONCILIATION_REQUIRED`。004-AF / 008-FENCE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-prompt-persist.test.ts packages/sdk/test/item-04/product-function-builder-fence.test.ts packages/sdk/test/item-05/run-product-function-fence.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未 fenced 不写。不自动 second record。不重调 builder。

## 9. 开工顺序

**最终验收：`ACCEPT`。** focused 7/7；004-AF 7/7；008-FENCE 4/4；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。04-011 / 007 / 008 整页仍 `incomplete/blocked`。

**已完成。** 不得写 Resource 正文 / 调用 PromptBuilder / `mark-dispatched`。不得把 04-011 / 007 / 008 整页标 ready。
