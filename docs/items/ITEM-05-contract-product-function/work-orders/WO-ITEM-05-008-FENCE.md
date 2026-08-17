# WO-ITEM-05-008-FENCE Product Function builder-fence 编排

> 本页是 ACT-ITEM-05-008 的 **008-FENCE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-081、已验收 004-AF / 008-BEGIN。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-FENCE` / `CTR-ITEM-05-081` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunFence`：注入 04 fence/inspect，把 `run_reserved` 编到 `builder_invocation_fenced`。**不覆盖** PromptBuilder 调用、prompt persist、public `run`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AF` / `008-BEGIN` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PROMPT`](./WO-ITEM-05-008-PROMPT.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AF + 008-BEGIN 映射；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AF fence CAS | **closed** |
| `02` 008-BEGIN begin 编排 | **closed** |
| `03` PromptBuilder / prompt intent | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

`run_reserved` 之后、调 PromptBuilder 之前，05 负责落下 fence：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，fence=0
- reserved 后 fence：inspect `run.stage=builder_invocation_fenced`
- same key replay 仍 fenced
- 未 reserved：`RECONCILIATION_REQUIRED`
- 禁止键含 `callback` / `builder`；builder 调用恒 0
- 不 import `session/application`

### 1.1 非目标

调用 PromptBuilder；写 prompt intent；改 004-AF；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation 由 composition 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunFence({ operation })
fence({ operationRef, expectedStage:"run_reserved", fact, stageIdempotencyKey })
→ operation.fenceProductFunctionBuilderInvocation
→ inspect run.stage===builder_invocation_fenced
→ { stage, operationRef, attemptRef, invocationFingerprint }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BEGIN.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FENCE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-fence.ts
packages/sdk/test/item-05/run-product-function-fence.test.ts
```

禁止改 004-AF / 008-BEGIN 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory `{operation}` 须有 `fenceProductFunctionBuilderInvocation` 与 `inspectProductFunctionPreparation`。04 `{code}` 走已有 007 source 映射。

## 5. Contract

### CTR-ITEM-05-081

**Surface：** `packages/sdk/src/function/application/run-product-function-fence.ts#createProductFunctionRunFence`。无 public export。

**输入 / 输出：** 四键 → `{stage:"builder_invocation_fenced",operationRef,attemptRef,invocationFingerprint}` 或 mapped error。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 reserved `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 prompt persist。

**版本：** `1`。调用 builder / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 callback。N/A：Host secret。无 JS timer。

## 7. 验收

008-BEGIN execute 后 fence → inspect `builder_invocation_fenced`。extra-key 零 fence。未 reserved `RECONCILIATION_REQUIRED`。004-AF / 008-BEGIN 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-fence.test.ts packages/sdk/test/item-04/product-function-builder-fence.test.ts packages/sdk/test/item-05/run-product-function-begin.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

04 抛错按映射返回。不自动 second fence。不重调 builder。

## 9. 开工顺序

**最终验收：`ACCEPT`。** focused 4/4；004-AF 7/7；008-BEGIN 5/5；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。007 / 008 / 04-011 整页仍 `incomplete/blocked`。

**已完成。** 不得调用 PromptBuilder / 写 prompt intent。不得把 007 / 008 / 04-011 整页标 ready。
