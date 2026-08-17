# WO-ITEM-05-008-BEGIN Product Function run begin 编排

> 本页是 ACT-ITEM-05-008 的 **008-BEGIN** 唯一开工入口。实现者只读本页、CTR-ITEM-05-080、已验收 004-AD / 004-AE / 007-PIPE。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-BEGIN` / `CTR-ITEM-05-080` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunBegin`：注入 04 begin/release/inspect，把 ready Operation 编到 `execute` / `join_running` / `resume`。**不覆盖** builder fence、leaseDigest、public `run`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AD` / `004-AE` / `007-PIPE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-FENCE`](./WO-ITEM-05-008-FENCE.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AD/AE + 007 source 映射；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AD reserve | **closed** |
| `02` 004-AE execute/join/resume | **closed** |
| `03` builder fence / public run | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

调用方拿着已 ready 的 Operation ref 开始 run，不必自己碰 ITEM-04 mutation 形状：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，begin=0
- ready：`execute`，inspect `run.stage=run_reserved`
- 同 key 再 begin：`join_running`，零写
- release 后再 begin：`resume`
- 未 ready / 缺 object：`RECONCILIATION_REQUIRED`
- 不同 key：`FUNCTION_RUN_ALREADY_BOUND`
- 不 import `session/application`

### 1.1 非目标

builder fence；leaseDigest；public facade；改 004-AD/AE 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation 由 composition 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunBegin({ operation })
begin({ schemaVersion:1, operationRef, commandFingerprint, idempotencyKey })
→ operation.beginProductFunctionRun
→ { runOutcome, stage:"run_reserved", operationRef, attemptRef }

release({ operationRef })
→ operation.releaseProductFunctionRunLease
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-PIPE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BEGIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-begin.ts
packages/sdk/test/item-05/run-product-function-begin.test.ts
```

禁止改 004 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory `{operation}` 须有 `beginProductFunctionRun`、`releaseProductFunctionRunLease`、`inspectProductFunctionPreparation`。begin 四键同 004-AD。禁止键含 `execute`、`attemptRef`、`binding`、`owner`。

`FUNCTION_RUN_ALREADY_BOUND` 本页闭集映射：`retry=never`，`recovery=refresh_ref`。其余 04 `{code}` 走已有 007 source 映射。

## 5. Contract

### CTR-ITEM-05-080

**Surface：** `packages/sdk/src/function/application/run-product-function-begin.ts#createProductFunctionRunBegin`。无 public export。

**输入 / 输出：** begin 四键 → `{runOutcome,stage,operationRef,attemptRef}` 或 mapped error。release `{operationRef}` → `{released:true}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 ready `RECONCILIATION_REQUIRED`；换 key `FUNCTION_RUN_ALREADY_BOUND`。

**Mock / 消费方：** 组合测试。后继 008 fence。

**版本：** `1`。新建第二 Operation / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不 dispatch。N/A：Host secret。无 JS timer。不自动重放。

## 7. 验收

真实 Operation Store：004-AC ready 后 begin=`execute`；同 key `join_running`；release 后 `resume`；inspect `run_reserved`。extra-key 零 begin。未 ready `RECONCILIATION_REQUIRED`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-begin.test.ts packages/sdk/test/item-04/product-function-run-lease.test.ts packages/sdk/test/item-05/prepare-product-function-outcome.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

04 抛错按映射返回。不自动 second begin。

## 9. 开工顺序

**最终验收：`ACCEPT`。** focused 5/5；004-AE 6/6；PIPE 5/5；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。007 / 008 / 04-011 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 builder fence / public `run`。不得把 007 / 008 / 04-011 整页标 ready。
