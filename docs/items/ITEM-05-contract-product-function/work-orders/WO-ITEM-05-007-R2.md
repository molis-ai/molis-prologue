# WO-ITEM-05-007-R2 recordStage 从 007-Z context（无改 007-R 六键）

> 本页是 ACT-ITEM-05-007 的 **007-R2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-049、已验收 007-Z / 007-R / 007-V2。不得改 007-R 六键，不得改 ITEM-04 source，不得从 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-R2` / `CTR-ITEM-05-049` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordStageFromContext`：007-Z 五键 + `currentStage` + `nextStage` + `fact` + `stageIdempotencyKey` → 一次 007-R 六键。**不覆盖** 改 007-R、finalize from context、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-Z` / `WO-ITEM-05-007-R` / `WO-ITEM-05-007-V2` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-S3`](./WO-ITEM-05-007-S3.md) 从 context 调 finalize。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-Z 五键 + 007-R；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-Z context 五键 | **closed** |
| `02` 007-R / 004-J/K 六键 | **closed**（本页只调一次） |
| `03` 007-V2 checkDeadline from context | **closed**（邻接切片，本页不改） |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-R 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-R 六键。不改 ITEM-04 source。

## 1. 功能与目标

007 §3.3 `recordStage` 吃同一 context。007-R 仍只吃六键。本刀把 context 里的 refs 抽出来转发：

- 闭集九键：`sessionRef`、`operationRef`、`attemptRef`、`deadline`、`signal`、`currentStage`、`nextStage`、`fact`、`stageIdempotencyKey`
- `deadline` / `signal` / `sessionRef` 只校验存在与 session/deadline 形状（deadline 同 007-V2 五键），不采样 Clock、不 abort
- 一次 `recordProductFunctionPreparationStage({ operationRef, attemptRef, currentStage, nextStage, fact, stageIdempotencyKey })`
- extra-key / 非法 ref / 非法 stage-fact / 非法 key：`FUNCTION_PREPARE_INPUT_INVALID`，004=0
- 004-J/K 业务错误原样抛出

### 1.1 非目标

改 007-R 六键；finalize from context；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `OperationMutationReceipt`。不改 `prepare-record-stage.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareRecordStageFromContext({ operationRecordStage })
recordStageFromContext(九键)
→ 校验 007-Z 五键
→ recordProductFunctionPreparationStage(007-R 六键)
```

### 3.1 只读 accepted source

007-Z；007-R；007-V2 deadline 形状。禁止占用 `FX-ITEM-05-001`～`051`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-R.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-V2.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-R2.md
packages/sdk/src/function/application/prepare-record-stage-context.ts
packages/sdk/test/fixtures/item-05/prepare-record-stage-context.v1.json
packages/sdk/test/item-05/prepare-record-stage-context.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source；禁止改 007-R 源码。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

factory 闭集：`operationRecordStage`。必须自有 `recordProductFunctionPreparationStage`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`currentStage` / `nextStage` / `fact` / `stageIdempotencyKey` 校验与 007-R 相同。`deadline` 形状与 007-V2 相同。`signal` 必须是 own enumerable 键（本页不 `instanceof`）。

## 5. Contract

### CTR-ITEM-05-049

**Surface：** `packages/sdk/src/function/application/prepare-record-stage-context.ts#createProductFunctionPrepareRecordStageFromContext` / `recordStageFromContext`。无 public export。

**输入 / 输出：** 007-Z 五键 + 007-R 后四键 → 已有 `OperationMutationReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-J/K。

**Mock / 消费方：** focused `FX-ITEM-05-052`。后继 finalize from context。

**版本：** `1`。改 007-R 六键 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。004 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-record-stage-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-052",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 004，六键 refs 来自 context；extra-key 时 004=0。007-R 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-record-stage-context.test.ts packages/sdk/test/item-05/prepare-record-stage.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-record-stage-context.ts packages/sdk/test/fixtures/item-05/prepare-record-stage-context.v1.json packages/sdk/test/item-05/prepare-record-stage-context.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-R 六键、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + focused。
3. 跑 §7。
