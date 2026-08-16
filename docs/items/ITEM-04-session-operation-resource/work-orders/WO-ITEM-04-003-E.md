# WO-ITEM-04-003-E ProductFunction fail-preparation Domain（running + prepared → failed）

> 本页是 ACT-ITEM-04-003 的 **003-E** 唯一开工入口。实现者只读本页、CTR-ITEM-04-043、已验收 `fail-validation` / 007-F 七码 / 004-F begin。不得从 callContext、binding、011 整页或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-003` 切片 `04-003-E` / `CTR-ITEM-04-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `transitionOperation` 新命令 `fail-preparation`：running + 最后 Attempt `prepared` → Operation/Attempt `failed`。**不覆盖** CAS、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-003` / `003-D` / `004-F` / `WO-ITEM-05-007-F` `done/accepted` |
| 直接后继 | 05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 fail-validation / cancel-operation 形状；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §4.6 any non-ready → failed | **closed**（本页只收 running+prepared 这一条已写死边） |
| `02` `fail-validation` 只认 prepared+零 Attempt | **closed as design**（本页另开 `fail-preparation`，不改 fail-validation） |
| `03` CAS / callContext / binding | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 12/12；003 state 36/36；003-D 10/10；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。003 整页仍 `ready/done`。

**已完成。** 不得把 003 / 007 / 011 整页标 ready。不改 `fail-validation` 语义。不实现 Application CAS。

## 1. 功能与目标

007 §4.6 写死：any non-ready 的 deterministic deny 终结 Operation/Attempt 为 failed。004-F begin 之后 Operation=`running`、Attempt=`prepared`，现有 `fail-validation` 会 `INVALID_TRANSITION`。

本刀在 003 转移表加一条命令：

- `fail-preparation`
- 仅当 `operation.state=running` 且最后 Attempt `prepared` 且 `attemptRef` exact
- after：Operation `failed`、Attempt `failed`，revision +1
- `errorCode` 只接受 007-F 七字面

用户结果：

- 合法：after running→failed，attempt prepared→failed，rev+1
- 未知 errorCode / extra-key / 缺字段：`OPERATION_INVALID`
- 非 running / Attempt 非 prepared / 无 Attempt：`INVALID_TRANSITION`
- 不改 003 其余 36 行 oracle

### 1.1 非目标

Application CAS；callContext；改 `fail-validation`；007 整页；011。

## 2. 必要背景与系统边界

ITEM-04 Domain 独占 `transitions.ts` 转移表。本页是 fail 从 begin 之后进入 failed 的唯一 Domain owner。

## 3. 架构位置与调用链

```text
transitionOperation({
  record,
  command: { kind:"fail-preparation", operationRef, attemptRef, terminalFingerprint, errorCode, nowMs }
})
→ 闭集 decode
→ running + last prepared + exact attemptRef
→ after failed / failed，rev+1
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

003 `fail-validation` / `cancel-operation` running+prepared 边；007-F 七码。禁止占用 `FX-ITEM-04-001`～`052`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003-E.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/transitions.ts
packages/sdk/test/fixtures/item-04/preparation-fail-transition.v1.json
packages/sdk/test/item-04/preparation-fail-transition.test.ts
```

禁止改 003 整页页首为未完成；禁止改 `fail-validation` 条件；禁止改 007 整页页首；禁止 CAS。

`errorCode` 闭集：`FUNCTION_REVISION_UNAVAILABLE`、`FUNCTION_NOT_EXECUTABLE`、`MODEL_RESOLUTION_FAILED`、`FUNCTION_TIMEOUT`、`FUNCTION_CANCELLED`、`FUNCTION_PREPARE_UNAVAILABLE`、`RECONCILIATION_REQUIRED`。

禁止键：`callContext`、`binding`、`callback`、`execute`、`Date`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-043

**Surface：** `packages/sdk/src/session/domain/transitions.ts` 命令 `fail-preparation`。无 public export。

**输入 / 输出：** closed fail-preparation 命令 → after-record failed/failed，或 `OPERATION_INVALID` / `INVALID_TRANSITION`。

**稳定错误：** `OPERATION_INVALID`、`INVALID_TRANSITION`。

**Mock / 消费方：** focused `FX-ITEM-04-053`。后继 004 fail CAS。

**版本：** `1`。改 fail-validation / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。无 I/O。无 `Date`。N/A：Host secret。

## 7. 验收

`preparation-fail-transition.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-053",contractVersion:1,cases:[...]}`。至少：extra-key、未知 errorCode。live：running+prepared 得 failed/failed rev+1；prepared+零 Attempt 为 `INVALID_TRANSITION`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-fail-transition.test.ts
git diff --check -- packages/sdk/src/session/domain/transitions.ts packages/sdk/test/fixtures/item-04/preparation-fail-transition.v1.json packages/sdk/test/item-04/preparation-fail-transition.test.ts
```

建议回归 003 state 36/36。DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 CAS、改 fail-validation、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 fail-preparation 命令 + focused test。
3. 跑 §7。
