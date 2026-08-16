# WO-ITEM-04-004-H ProductFunction inspect Application（operation_prepared 投影，无 callContext）

> 本页是 ACT-ITEM-04-004 的 **004-H** 唯一开工入口。实现者只读本页、CTR-ITEM-04-033、已验收 004-F / 004-G。不得从 callContext、recordStage、finalize 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-H` / `CTR-ITEM-04-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `inspectProductFunctionPreparation`：读 004-F begin 记录，投影 `operation_prepared` + 空 facts。**不覆盖** callContext、recordStage、ready binding、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-F` / `004-G` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 / 04-011 标 ready |
| 迁移分类 | `全新实现` 投影已验收 004-F 形状；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-F begin 记录 | **closed** |
| `02` recordStage CAS / facts 前缀 | **out of scope**（不扩 003 转移表就无法多写 fact；本页只投影空前缀） |
| `03` callContext / ready binding / fail | **out of scope** |
| `04` 05-007 / 04-011 / 12-009 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；004-F 回归 7/7；004-G 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts` / `operation.ts`。不采样 Clock。不写 Store。

## 1. 功能与目标

给 05-007 `inspect` / begin resume 一条只读 Application 投影：closed 一键 `operationRef` → `operation_prepared` 进度。

004-D 已写死 `preparationStage="operation_prepared"` 且 facts 前缀空。004-F 已把该 after-record 写成唯一 aggregate。本刀只读出来：

- 合法 004-F 形状：`{ outcome:"resume", stage:"operation_prepared", facts:[], operationRef, attemptRef }`
- extra-key / 非法 ref：`OPERATION_INVALID`，I/O=0
- 无记录：`OPERATION_NOT_FOUND`
- 有记录但不是 004-F 形状：`RECONCILIATION_REQUIRED`
- 调用方 `operationRef.revision` 对不上 stored rev 2：`RECONCILIATION_REQUIRED`

### 1.1 非目标

callContext / `signal`；`recordStage` / finalize / fail / checkDeadline；ready binding；Clock；persist facts。

## 2. 必要背景与系统边界

05-007 `inspect` 还要 callContext 与后续 stage facts。本刀只覆盖 begin 刚完成、尚未 recordStage 的 resume 半边。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。写 owner 仍是 `operation-service.ts`。

## 3. 架构位置与调用链

```text
inspectProductFunctionPreparation({ operationRef })
→ closed decode
→ repository.get(operationId)
→ 004-F 形状闸
→ frozen resume 投影
```

Application 不 import `adapters` / Host / `function/**`。Clock/commit=0。

### 3.1 只读 accepted source

004-D `preparationStage`；004-F 形状；`OPERATION_INVALID` / `OPERATION_NOT_FOUND` / `RECONCILIATION_REQUIRED`。禁止占用 `FX-ITEM-04-001`～`042`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-H.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-inspect.v1.json
packages/sdk/test/item-04/preparation-inspect.test.ts
```

禁止改 007 / 011 / 12-009 / 07-009 整页页首；禁止改 `transitions.ts` / `operation.ts`。

闭集：`operationRef`。禁止键：`callContext`、`attemptRef`、`signal`、`facts`、`binding`、`callback`、`execute`。

004-F 形状同 004-G：`kind=product_function`、Operation `running` rev 2、两条 fact `prepare-operation`+`prepare-attempt`、Attempt `prepared` ordinal 1。

`facts` 必须是空数组字面，不能从 store 猜 function_bundle。

## 5. Contract

### CTR-ITEM-04-033

**Surface：** `packages/sdk/src/session/application/operation-service.ts#inspectProductFunctionPreparation`。加入 `OperationCommandPort`。无 public facade export。

**输入 / 输出：** closed `{ operationRef }` → frozen `{ outcome:"resume", stage:"operation_prepared", facts:[], operationRef, attemptRef }`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-043`。后继 05-007 `inspect` / begin resume。

**版本：** `1`。callContext / recordStage / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get，零 Clock，零 CAS。N/A：Host secret、dispatch fence。

## 7. 验收

`preparation-inspect.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-043",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-F begin 后 resume 空 facts、absent not-found、Clock/commit=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-inspect.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-cas.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-deadline-check.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-inspect.v1.json packages/sdk/test/item-04/preparation-inspect.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、recordStage persist、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 inspect + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
