# WO-ITEM-04-004-AB ProductFunction live signal 登记（cancel CAS）

> 本页是 ACT-ITEM-04-004 的 **004-AB** 唯一开工入口。实现者只读本页、CTR-ITEM-04-055、已验收 004-Z / 004-AA / 007-X。不得装配完整 `callContext`，不得改 `cancel` 闭集，不得从 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AB` / `CTR-ITEM-04-055` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | process-local `AbortController` 按 `operationId` 登记；`readProductFunctionPreparationLiveSignal` 在 inspect resume 前缀下惰性 mint；`cancel` disposition=`applied` 后 `abort()` 且不传 reason。**不覆盖** 完整 `callContext`、DeadlineV1 拼装、fail/finalize abort、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-Z` / `004-AA` / `WO-ITEM-05-007-X` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AC`](./WO-ITEM-04-004-AC.md)；[`WO-ITEM-05-007-Z`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-Z.md)。05-007 / 05-008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007 §3.3/§6.1 已写死句子 + 004 inspect resume 前缀；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §3.3/§6.1 ITEM-04 创建 context、cancel 先线性化、signal 只传播 durable truth | **closed**（本页只落实这三句，不另写第二套语义） |
| `02` 004-Z inspect resume / cancelled 前缀 | **closed** |
| `03` 004-AA 已中止投影 | **out of scope**（本页 live 读在 cancelled 上走 `RECONCILIATION_REQUIRED`） |
| `04` 完整 `callContext` / 007 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；inspect 回归 34/34；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `cancel` 输入闭集。不装配 `callContext`。

## 1. 功能与目标

007 §3.3：`callContext` 只能由 ITEM-04 按 durable Operation/Attempt/Clock/cancel 创建；`signal` 不编码、不 hash、不写 binding；restart 由 begin/inspect 换新 context。§6.1：cancel 先线性化，signal 只是该 durable 结果的 process-local 传播。004-AA 已覆盖 cancelled → 已中止 signal。缺的是 **in-flight** 半边：谁持有 `AbortController`，以及 cancel CAS 赢了之后谁 `abort()`。

本页从已有句子闭合、不发明第二套语义：

| 字面 | 唯一来源 | 本页取值 |
|---|---|---|
| 谁 `new AbortController` | 「ITEM-04 创建 context」+ inspect/begin 换新 context | `createOperationApplicationService` 实例 |
| 登记键 | cancel/inspect 都按 Operation identity；revision 在 CAS 后变化 | `operationRef.id` |
| 何时 mint | signal 只服务 in-flight await；无人读则无需 controller | `readProductFunctionPreparationLiveSignal` 在 inspect **resume** 前缀下惰性创建 |
| 同一进程同一 id | process-local 传播，不是每次新 CAS | 未 abort 时返回**同一** `signal` 实例 |
| 谁 abort | 「cancel 先线性化 → 再传播」 | `cancel` 返回 `disposition="applied"` 之后 `abort()` |
| abort reason | 004-AA：公共真相留在收据 | **不传** reason |
| replay cancel | 未再赢 CAS | 不第二次 abort |
| cancelled/failed 后再读 live | inspect 不再 resume | `RECONCILIATION_REQUIRED` |
| 完整 callContext / deadline / symbol | 007 另有键 | **不做** |

### 1.1 非目标

装配 `{ sessionRef, deadline, symbol }`；改 begin/007-Q 输出；004-AA 收据投影；fail/finalize 时 abort；controller 持久化；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。登记表只活在一个 service 实例里，不进 Store。`operation-service.ts` 源码字符串不得出现 `AbortSignal`（004-Z inspect 扫描整文件）；AbortController 放独立 sidecar。

## 3. 架构位置与调用链

```text
createOperationApplicationService(...)
  liveSignals = createPreparationLiveSignalRegistry()

readProductFunctionPreparationLiveSignal({ operationRef })
→ inspectProductFunctionPreparation 同前缀
→ outcome!==resume → RECONCILIATION_REQUIRED
→ liveSignals.read(operationId) → { signal } 且 aborted===false

cancel(...) 现有闭集
→ 现有 executeExisting
→ disposition==="applied" → liveSignals.abort(operationId)
```

读路径 Clock/commit=0。cancel 的 Clock/CAS 次数不变。

### 3.1 只读 accepted source

007 §3.3 / §6.1；004-Z resume 前缀；004-AA 不传 reason。禁止占用 `FX-ITEM-04-001`～`064`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AA.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AB.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/preparation-live-signal.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-live-signal.v1.json
packages/sdk/test/item-04/preparation-live-signal.test.ts
```

禁止改 `transitions.ts` / `cancel` 输入闭集。禁止改 007 整页页首。禁止 `function/**`。数字字面不得使用下划线。`operation-service.ts` 不得出现源码字符串 `AbortSignal`。sidecar 源码不得出现 `callContext`。

读闭集：`{ operationRef }`。禁止 extra-key。稳定错误：`OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

`liveSignals.abort` 在已 abort / 无登记时为零操作。

## 5. Contract

### CTR-ITEM-04-055

**Surface：** `readProductFunctionPreparationLiveSignal`；`createPreparationLiveSignalRegistry`。无 public facade export。

**输入 / 输出：** closed `{ operationRef }` → resume 下 `{ signal }` 且 `aborted===false`；同 id 同实例。cancel `applied` 后该实例 `aborted===true`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-065`。后继 callContext 装配 / 05 wrap。

**版本：** `1`。完整 callContext / abort reason / fail-abort / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。读：一次 inspect 前缀，零 Clock，零 CAS。cancel Clock/CAS 与 007-X 相同。N/A：Host secret。不写 binding。

## 7. 验收

`preparation-live-signal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-065",contractVersion:1,cases:[...]}`。至少：extra-key。live：begin 后两次 read 为同一未中止 signal；cancel applied 后该 signal `aborted===true`；cancel 后再 read 为 `RECONCILIATION_REQUIRED`；fail 后再 read 同码；读路径 Clock/commit=0。004-Z inspect 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-live-signal.test.ts packages/sdk/test/item-04/preparation-inspect.test.ts
git diff --check -- packages/sdk/src/session/application/preparation-live-signal.ts packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-live-signal.v1.json packages/sdk/test/item-04/preparation-live-signal.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要装配完整 `callContext`、给 abort 编码 reason、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 registry sidecar + read + cancel abort + focused。
3. 跑 §7。
