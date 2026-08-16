# WO-ITEM-04-004-K ProductFunction recordStage 后继三边 CAS

> 本页是 ACT-ITEM-04-004 的 **004-K** 唯一开工入口。实现者只读本页、CTR-ITEM-04-036、已验收 004-I / 004-J。不得改 `transitions.ts`，不得从 callContext、finalize 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-K` / `CTR-ITEM-04-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application 把 `recordProductFunctionPreparationStage` 从第一邻接扩到其余三边。当前 stage 按已有 `record-preparation-stage` fact 条数推导。**不覆盖** callContext、finalize、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-J` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-U`](./WO-ITEM-04-004-U.md) 写入 stage fact payload。05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 标 ready |
| 迁移分类 | `全新实现` 复用 004-I/J CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-J 第一邻接 CAS | **closed** |
| `02` callContext / finalize / 007 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused `preparation-stage-cas` 10/10（含 004-J 回归 5 + 后继 5）；004-I 5/5；004-F 7/7；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。

## 1. 功能与目标

004-J 只收口 `operation_prepared → function_frozen`。本刀允许其余三边，推导规则：

| 已有 `record-preparation-stage` 条数 | currentStage |
|---:|---|
| 0 | `operation_prepared` |
| 1 | `function_frozen` |
| 2 | `contracts_frozen` |
| 3 | `input_persisted` |

请求的 `currentStage` 必须等于推导值，否则 `RECONCILIATION_REQUIRED`。边仍走 004-I / 003-D。每次仍一次 Clock + 一次 CAS，revision +1，状态仍 `running` / `prepared`。

### 1.1 非目标

callContext；finalize / fail / inspect 多 stage；007 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。写 owner 仍是 `operation-service.ts`。

## 3. 架构位置与调用链

```text
recordProductFunctionPreparationStage(closed 六键)
→ 按 fact 条数推导 currentStage
→ 004-I propose
→ 一次 CAS
```

## 4. 技术逻辑

允许修改：`operation-service.ts`、`WO-ITEM-04-004-J.md` 页内后继说明、本页、contract/behavior/README、`WO-ITEM-04-004.md`、`WO-ITEM-05-007.md`、`preparation-stage-cas.test.ts` / fixture 增补后继三边 live 案。禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。

闭集同 004-J 六键。`fact.kind` 必须等于目标边。`operationRevision` / `attemptRevision` 用当前 Domain rev。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-036

**Surface：** 同一 `recordProductFunctionPreparationStage`。无 public export。

**输入 / 输出：** closed 六键 → `OperationMutationReceipt`。四邻接均可。

**稳定错误：** 同 004-J。

**Mock / 消费方：** focused `FX-ITEM-04-046`。后继 05-007 其余 recordStage。

**版本：** `1`。callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每边一次 CAS。same key replay。N/A：Host secret。

## 7. 验收

`preparation-stage-follow.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-046",contractVersion:1,cases:[...]}`。至少：extra-key。live：第一边后再写 `contracts_frozen` 得 rev 4。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-cas.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-proposal.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、finalize、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 放开后继三边 + focused。
3. 跑 §7。
