# WO-ITEM-04-004-AF Product Function builder-invocation fence

> 本页是 ACT-ITEM-04-004 的 **004-AF** 唯一开工入口。实现者只读本页、CTR-ITEM-04-059、已验收 004-AD / 004-AE。这是 008 `fenceBuilderInvocation` 的第一份可独立观察切片：在 `run_reserved` 之后、PromptBuilder 之前落 durable fence。不得改 `transitions.ts`，不得 import `function/**`，不得调用 builder，不得把 04-011 / 05-007 / 05-008 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AF` / `CTR-ITEM-04-059` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `fenceProductFunctionBuilderInvocation`：`run_reserved` 上一次 CAS 追加 `fence-builder-invocation`。inspect `run.stage=builder_invocation_fenced`。Attempt 仍 `prepared`。**不覆盖** PromptBuilder 调用、callContext、leaseDigest、`mark-dispatched`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AD` / `004-AE` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AG`](./WO-ITEM-04-004-AG.md)。05-008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AD after-record + 闭集 fact 形状闸；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AD `run_reserved` | **closed** |
| `02` builder callback / 003 lease | **out of scope** |
| `03` callContext / leaseDigest | **out of scope** |
| `04` 04-011 / 007 / 008 整页 | **out of scope** |

## 1. 功能与目标

008 要求 PromptBuilder 调用前有 durable fence；callback 最多一次。本刀只落 fence，不调 builder：

- extra-key：`OPERATION_INVALID`，Clock/commit=0
- 未 `run_reserved`：`RECONCILIATION_REQUIRED`，不写
- 合法：facts 8→9，rev 9，Attempt 仍 prepared，inspect `run.stage=builder_invocation_fenced`
- same key + 同一 fact：`replayed`
- same key + 不同 fact：`IDEMPOTENCY_CONFLICT`
- 已 fence 再换 key：`OPERATION_INVALID`
- 调用方不得传 builder callback；本页 builder 调用次数恒 0

### 1.1 非目标

调用 PromptBuilder；装配 callContext；leaseDigest；`mark-dispatched`；008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。不 import `function/**`。不重算 digest。无 `Date`。

## 3. 架构位置与调用链

```text
fenceProductFunctionBuilderInvocation({
  operationRef, expectedStage:"run_reserved", fact, stageIdempotencyKey
})
→ 前缀：facts.length===8 且 facts[7]===begin-product-function-run
→ 一次 004-M after-record（rev+1，状态不变）
→ fact kind fence-builder-invocation
→ inspect ready + run.builder_invocation_fenced
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AE.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AF.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/product-function-builder-fence.v1.json
packages/sdk/test/item-04/product-function-builder-fence.test.ts
```

禁止改 `transitions.ts`；禁止改 004-AD 四键；禁止占用 `FX-ITEM-04-001`～`068`。数字字面不得下划线。源码不得出现 `function/domain`、`adapters/`、`Date.now`。

command kind 字面 `fence-builder-invocation`。`fact` 闭集：

```text
schemaVersion===1
builderDescriptor 为 plain object，kind==="prompt_builder_v1"，fingerprint 为 sha256
attachmentReceiptDigest
attachmentLeaseDigest
functionUseDecisionDigest
inputContractUseDecisionDigest
outputContractUseDecisionDigest
modelUseDecisionDigest
builderDeadlineDigest
invocationFingerprint
```

七个 digest 只验 `sha256:`+64 hex，不重算。inspect 以 `facts[8]` 为 fence；`facts.length` 允许 7 / 8 / 9。`run.stage` 在 9 时为 `builder_invocation_fenced`。复用 `proposeProductFunctionPreparationFinalizeV1`。

## 5. Contract

### CTR-ITEM-04-059

**Surface：** `operation-service.ts#fenceProductFunctionBuilderInvocation`；inspect `run.stage`。

**输入 / 输出：** 四键 → mutation receipt；inspect `builder_invocation_fenced`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-069`。后继 008 builder。

**版本：** `1`。调用 builder / 发明 digest / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

不 dispatch，不调 callback。N/A：Host secret。无 JS timer。

## 7. 验收

`product-function-builder-fence.v1.json` 至少 extra-key。live：004-AD reserve 后 fence → rev 9、Attempt prepared、inspect `builder_invocation_fenced`；same key replay；未 reserved `RECONCILIATION_REQUIRED`。004-AE / 008-BEGIN 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-builder-fence.test.ts packages/sdk/test/item-04/product-function-run-lease.test.ts packages/sdk/test/item-05/run-product-function-begin.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未 reserved 不写。不自动 second fence。不重调 builder（本页 builder=0）。

## 9. 开工顺序

**最终验收：`ACCEPT`。** focused 7/7；004-AE 6/6；004-AD 8/8；008-BEGIN 5/5；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。04-011 / 007 / 008 整页仍 `incomplete/blocked`。

**已完成。** 不得调用 PromptBuilder / 装配 callContext / `mark-dispatched`。不得把 04-011 / 007 / 008 整页标 ready。
