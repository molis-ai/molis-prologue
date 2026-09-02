# WO-ITEM-04-004-S ProductFunction inspect fail 投影

> 本页是 ACT-ITEM-04-004 的 **004-S** 唯一开工入口。实现者只读本页、CTR-ITEM-04-046、已验收 004-R / 004-Q / 007-O。不得改 `transitions.ts` / `fail-validation`，不得从 callContext、完整 binding 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-S` / `CTR-ITEM-04-046` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `inspectProductFunctionPreparation`：最后 fact 是 `fail-preparation` 时投影 `{ outcome:"failed", errorCode }`。**不覆盖** callContext、完整 binding、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-R` / `004-Q` / `WO-ITEM-05-007-O` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-Z`](./WO-ITEM-04-004-Z.md) 投影 cancel。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-Q inspect 闸 + 004-R after-record；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-R fail CAS | **closed** |
| `02` 004-Q inspect resume 路径 | **closed**（本页不得改 resume 形状） |
| `03` callContext / 完整 binding | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused inspect 21/21（含 004-H/L/O/Q 回归）；004-R 7/7；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不写 Store。不采样 Clock。

## 1. 功能与目标

007 §6.2 写死：deterministic deny 后 fail response loss → inspect original terminal。004-R 已把 `fail-preparation` 写成唯一 aggregate。当前 inspect 仍要求 `running` + `prepared`，fail 之后会 `RECONCILIATION_REQUIRED`。

本刀补：

- 最后 fact 是 `fail-preparation`，Operation/Attempt `failed/failed`，`operation.ref.revision === facts.length === operationRef.revision`，`attempt.revision === operation.ref.revision - 1`
- 投影 `{ outcome:"failed", facts:[], operationRef, attemptRef, errorCode }`
- `errorCode` 只从已写入的 `operation.terminal.errorCode` 投影，必须是 003-E 七字面
- 无 `stage`、无 `binding`、无 `terminalFingerprint`
- 004-H/L/O/Q resume 路径形状不变

### 1.1 非目标

callContext；完整 binding；改 004-R；cancel/reconcile inspect；007 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
inspectProductFunctionPreparation({ operationRef })
→ get
→ 若最后 fact 是 fail-preparation：核对 failed/failed → outcome failed + errorCode
→ 否则保持 004-H/L/O/Q
```

Clock/commit=0。

### 3.1 只读 accepted source

004-R after-record；004-Q inspect；007 §6.2。禁止占用 `FX-ITEM-04-001`～`055`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-S.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-inspect-fail.v1.json
packages/sdk/test/item-04/preparation-inspect.test.ts
```

禁止改 `transitions.ts` / `operation.ts` / `fail-validation`。禁止改 007 整页页首。禁止改 004-R 方法闭集。

闭集仍是 `{ operationRef }`。`outcome` 增加已写死字面 `failed`。数字字面不得使用下划线。

不要把 `FUNCTION_CANCELLED` 投影成 `cancelled`：004-R after-record 永远是 failed/failed。

## 5. Contract

### CTR-ITEM-04-046

**Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。

**输入 / 输出：** closed `{ operationRef }` → fail 后 `{ outcome:"failed", facts:[], operationRef, attemptRef, errorCode }`；其余保持 004-Q。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-056`。后继 05-007 inspect fail。

**版本：** `1`。callContext / 完整 binding / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get，零 Clock，零 CAS。N/A：Host secret。

## 7. 验收

`preparation-inspect-fail.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-056",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-R fail 后 inspect 得 `failed` + 原 `errorCode`；resume 路径不变；Clock/commit=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-inspect.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-fail-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-inspect-fail.v1.json packages/sdk/test/item-04/preparation-inspect.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、完整 binding、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 放开 inspect fail + focused。
3. 跑 §7。
