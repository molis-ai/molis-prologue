# WO-ITEM-04-004-M ProductFunction finalize after-record domain（ready，无转移表 / binding）

> 本页是 ACT-ITEM-04-004 的 **004-M** 唯一开工入口。实现者只读本页、CTR-ITEM-04-038、已验收 004-I。不得改 `transitions.ts` / `operation.ts`，不得从 callContext、ITEM-05 binding 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-M` / `CTR-ITEM-04-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `proposeProductFunctionPreparationFinalizeV1`：闭集 `{ record, nowMs }` → after 投影，`preparationStage=ready`。revision +1，状态仍 `running` / `prepared`。**不覆盖** binding、CAS、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-I` / `004-L` `done/accepted`。本刀不改 `transitions.ts` / `operation.ts` / `operation-service.ts` |
| 直接后继 | 004-N Application CAS。05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 标 ready |
| 迁移分类 | `全新实现` 复用 004-I revision 公式；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-I revision 公式 | **closed** |
| `02` 003 转移表 / fail-validation | **out of scope**（`fail-validation` 只认无 Attempt 的 prepared；本刀不 fail） |
| `03` ITEM-05 binding / callContext | **out of scope** |
| `04` 05-007 / 04-011 / 12-009 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；004-I 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。非法只发 `OPERATION_INVALID`。不改 `transitions.ts`。

## 1. 功能与目标

给 finalize 一条同步 Domain after-record：`ready` 不是 003-D `recordStage` 邻接，所以另页收口。做法与 004-I 相同——只涨 revision，不改状态。

- 合法 `product_function` + `running` + 一个 Attempt `prepared` ordinal 1 + 合法 nowMs：after Operation/Attempt rev +1，`preparationStage="ready"`
- extra-key / 非法 record / nowMs &lt; `updatedAtMs`：`OPERATION_INVALID`

成功冻结：

```text
{
  operationRef, attemptRef, sessionRef,
  operationState: "running",
  attemptState: "prepared",
  attemptOrdinal: 1,
  preparationStage: "ready",
  updatedAtMs,
  after
}
```

`after` 必须再过 `copyOperationRecordForDomain`。本刀不存 binding、不存 facts。

### 1.1 非目标

Store CAS / Clock；ITEM-05 binding；callContext；fail；扩 003 转移表；007 整页。

## 2. 必要背景与系统边界

05-007 finalize 还要 binding。本刀只收口 ITEM-04 aggregate after-record。Application 后继负责「已有 4 条 stage fact」闸。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
proposeProductFunctionPreparationFinalizeV1({ record, nowMs })
→ copyOperationRecordForDomain(record)
→ running / prepared / 单 Attempt 闸
→ Attempt rev+1 / Operation rev+1 / updatedAtMs=nowMs
→ copyOperationRecordForDomain(after)
→ frozen 投影
```

无 I/O、无 Promise、无 `Date`。不 import `operation-service.ts` / Host / `function/**`。不调用 003-D（`ready` 不是 recordStage 邻接）。

### 3.1 只读 accepted source

004-I；`copyOperationRecordForDomain`；`copyAttemptRecordForDomain`；`canonicalSafeIntegerDecimalBytes`；`OPERATION_INVALID`。禁止占用 `FX-ITEM-04-001`～`047`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-M.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/preparation-finalize-proposal.ts
packages/sdk/test/fixtures/item-04/preparation-finalize-proposal.v1.json
packages/sdk/test/item-04/preparation-finalize-proposal.test.ts
```

禁止改 `transitions.ts` / `operation.ts` / `operation-service.ts`。禁止改 007 整页页首。

root 闭集：`record`、`nowMs`。禁止键：`callback`、`execute`、`lease`、`clock`、`Date`、`callContext`、`binding`、`facts`。

数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-038

**Surface：** `packages/sdk/src/session/domain/preparation-finalize-proposal.ts#proposeProductFunctionPreparationFinalizeV1`。无 public export。

**输入 / 输出：** closed `{ record, nowMs }` → frozen after 投影（含 `after`）或 `{ status:"error", code }`。

**稳定错误：** `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-048`。后继 004-N CAS。

**版本：** `1`。CAS / binding / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host。无 `Date`。不改 003 转移表。

## 7. 验收

`preparation-finalize-proposal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-048",contractVersion:1,cases:[...]}`。至少：合法（op rev +1 / attempt rev +1 / `ready`）、非法 nowMs、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-finalize-proposal.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-proposal.test.ts
git diff --check -- packages/sdk/src/session/domain/preparation-finalize-proposal.ts packages/sdk/test/fixtures/item-04/preparation-finalize-proposal.v1.json packages/sdk/test/item-04/preparation-finalize-proposal.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 `transitions.ts`、写 binding、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
