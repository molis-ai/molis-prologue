# WO-ITEM-04-004-Z ProductFunction inspect cancel 投影

> 本页是 ACT-ITEM-04-004 的 **004-Z** 唯一开工入口。实现者只读本页、CTR-ITEM-04-053、已验收 004-S / 007-X 与 ITEM-04 `cancel`。不得改 `transitions.ts`，不得注入 `AbortSignal`，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-Z` / `CTR-ITEM-04-053` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `inspectProductFunctionPreparation`：最后 fact 是 `cancel-operation` 时投影 `{ outcome:"cancelled", errorCode:"FUNCTION_CANCELLED" }`。**不覆盖** `AbortSignal`、`reasonCode`、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-S` / `WO-ITEM-05-007-X` / ITEM-04 `cancel` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-AA`](./WO-ITEM-04-004-AA.md) 把 cancelled 收据投影为已中止 signal。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-S inspect 闸 + 003 cancel after-record；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` ITEM-04 `cancel` running+prepared | **closed** |
| `02` 004-S fail inspect 闸 | **closed**（本页不得改 fail / resume） |
| `03` `AbortSignal` / `reasonCode` / callContext | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused inspect 34/34（含 004-H/L/O/Q/S/V 回归）；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不写 Store。不采样 Clock。不注入 `AbortSignal`。

## 1. 功能与目标

007 §6.1 / §6.2：ITEM-04 cancel 赢了之后，inspect 必须给出 original cancelled truth。007 `ProductFunctionPreparationTerminalOutcomeV1` 已写死 `{ outcome:"cancelled", errorCode:"FUNCTION_CANCELLED" }`。004-S 只处理 `fail-preparation`；`cancel-operation` 后仍要求 `running`/`prepared`，会 `RECONCILIATION_REQUIRED`。

本刀补：

- 最后 fact 是 `cancel-operation`
- Operation/Attempt `cancelled/cancelled`
- `operation.ref.revision === facts.length === operationRef.revision`
- `attempt.revision === operation.ref.revision - 1`
- 投影 `{ outcome:"cancelled", facts:[], operationRef, attemptRef, errorCode:"FUNCTION_CANCELLED" }`
- 不投影 `reasonCode` / `terminalFingerprint` / `stage` / `binding`
- 004-S fail 与 004-V resume 不变
- 不要把 `fail-preparation` + `FUNCTION_CANCELLED` 投影成 `cancelled`（004-S 已钉死）

### 1.1 非目标

`AbortSignal`；`reasonCode`；改 `cancel` 闭集；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。cancel terminal 是 `{ kind:"cancelled", terminalFingerprint, reasonCode? }`，没有 `errorCode`。public 码只用已写死的 `FUNCTION_CANCELLED`。

## 3. 架构位置与调用链

```text
inspectProductFunctionPreparation({ operationRef })
→ get
→ 若最后 fact 是 cancel-operation：核对 cancelled/cancelled → outcome cancelled + FUNCTION_CANCELLED
→ 若最后 fact 是 fail-preparation：保持 004-S
→ 否则保持 004-V
```

Clock/commit=0。

### 3.1 只读 accepted source

004-S；003 cancel 边；007 cancelled 字面。禁止占用 `FX-ITEM-04-001`～`062`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-S.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-Z.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-X.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-inspect-cancel.v1.json
packages/sdk/test/item-04/preparation-inspect.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。禁止改 `cancel` 闭集。禁止 `AbortSignal`。

闭集仍是 `{ operationRef }`。`outcome` 增加已写死字面 `cancelled`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-053

**Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。

**输入 / 输出：** closed `{ operationRef }` → cancel 后 `{ outcome:"cancelled", facts:[], operationRef, attemptRef, errorCode:"FUNCTION_CANCELLED" }`；fail / resume 保持 004-S / 004-V。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-063`。后继 05-007 inspect / signal。

**版本：** `1`。signal / reasonCode / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get，零 Clock，零 CAS。N/A：Host secret。

## 7. 验收

`preparation-inspect-cancel.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-063",contractVersion:1,cases:[...]}`。至少：extra-key。live：begin+cancel 后 inspect 得 `cancelled` + `FUNCTION_CANCELLED`；fail 路径仍 `failed`；resume 不变；Clock/commit=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-inspect.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-inspect-cancel.v1.json packages/sdk/test/item-04/preparation-inspect.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 `AbortSignal`、投影 `reasonCode`、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 cancelled 臂 + focused。
3. 跑 §7。
