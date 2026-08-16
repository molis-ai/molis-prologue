# WO-ITEM-04-004-R ProductFunction fail-preparation 一次 CAS

> 本页是 ACT-ITEM-04-004 的 **004-R** 唯一开工入口。实现者只读本页、CTR-ITEM-04-044、已验收 003-E / 004-F。不得改 `fail-validation`，不得从 callContext、binding 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-R` / `CTR-ITEM-04-044` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `failProductFunctionPreparation`：一次 Clock + 一次 CAS 提交 003-E after-record。**不覆盖** callContext、binding、007 整页 |
| 已完成前置 | `WO-ITEM-04-003-E` / `WO-ITEM-04-003-F` / `004-F` `done/accepted` |
| 直接后继 | 05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 003-E + 004 CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-E fail-preparation Domain | **closed** |
| `01b` 003-F after-record copy | **closed** |
| `02` 004-F begin | **closed** |
| `03` callContext / binding / 007 整页 | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；003-E 12/12；003-F 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `fail-validation`。不改 003-E 产品文件。

## 1. 功能与目标

给 begin 之后的 deterministic deny 一条 Application 命令：closed 五键 → 一次 Clock + 一次 CAS，把 003-E after-record 写成唯一 `operation.aggregate`。

- 合法：004-F begin 之后 fail，Operation/Attempt `failed`，rev+1（begin 后 op rev 2 / attempt rev 1 → after 3 / 2）
- same key / same fingerprint：`replayed`
- same key 不同 errorCode：`IDEMPOTENCY_CONFLICT`
- extra-key / 非法 digest / 未知 errorCode：`OPERATION_INVALID`
- prepared+零 Attempt：`INVALID_TRANSITION`

### 1.1 非目标

改 `fail-validation`；callContext；binding；007 整页。

## 2. 必要背景与系统边界

新 command kind `fail-preparation` 加入 Application/repository catalog。ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
failProductFunctionPreparation({
  operationRef, attemptRef, terminalFingerprint, errorCode, idempotencyKey
})
→ closed decode
→ openMutation
→ sampleClock 一次
→ transitionOperation(fail-preparation)
→ 一次 guard.commit
```

不 import `adapters` / `function/**`。

### 3.1 只读 accepted source

003-E；004-F；`OPERATION_INVALID` / `OPERATION_NOT_FOUND` / `ATTEMPT_NOT_FOUND` / `INVALID_TRANSITION` / `IDEMPOTENCY_CONFLICT` / `CLOCK_UNSAFE`。禁止占用 `FX-ITEM-04-001`～`053`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-R.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/preparation-fail-cas.v1.json
packages/sdk/test/item-04/preparation-fail-cas.test.ts
```

禁止改 `transitions.ts` / `fail-validation` 方法。禁止改 007 整页页首。

闭集：`operationRef`、`attemptRef`、`terminalFingerprint`、`errorCode`、`idempotencyKey`。禁止键：`callContext`、`binding`、`callback`、`execute`、`Date`。

`errorCode` 只接受 003-E 七字面。数字字面不得使用下划线。replay fingerprint 必须覆盖 errorCode。

## 5. Contract

### CTR-ITEM-04-044

**Surface：** `packages/sdk/src/session/application/operation-service.ts#failProductFunctionPreparation`。加入 `OperationCommandPort`。无 public facade export。

**输入 / 输出：** closed 五键 → `OperationMutationReceipt`（`commandKind=fail-preparation`）。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-054`。后继 05-007 fail Port。

**版本：** `1`。callContext / binding / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 Clock、最多一次 CAS。无 `Date`。N/A：Host secret。

## 7. 验收

`preparation-fail-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-054",contractVersion:1,cases:[...]}`。至少：extra-key。live：begin 后 fail 得 failed/failed；same-key replay；未知 errorCode `OPERATION_INVALID`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-fail-cas.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-fail-transition.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/fixtures/item-04/preparation-fail-cas.v1.json packages/sdk/test/item-04/preparation-fail-cas.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、改 fail-validation、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory 方法 + focused test。
3. 跑 §7。
