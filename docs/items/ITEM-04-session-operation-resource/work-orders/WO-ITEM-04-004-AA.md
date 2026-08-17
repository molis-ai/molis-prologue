# WO-ITEM-04-004-AA ProductFunction cancelled → 已中止 process-local signal

> 本页是 ACT-ITEM-04-004 的 **004-AA** 唯一开工入口。实现者只读本页、CTR-ITEM-04-054、已验收 004-Z。不得改 `transitions.ts` / `cancel` 闭集，不得装配 `callContext`，不得建 controller 登记表，不得从 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AA` / `CTR-ITEM-04-054` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `projectProductFunctionPreparationCancelledSignal`：闭集 004-Z cancelled 收据 → `{ signal }` 且 `signal.aborted===true`。**不覆盖** live controller 登记、`callContext` 装配、`reasonCode`、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-Z` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-Y`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-Y.md) 已验收转发。live in-flight abort / `callContext` / 05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-Z cancelled 字面 + 平台 `AbortController`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-Z inspect cancelled 收据 | **closed**（本页只消费该闭集，不改 inspect） |
| `02` live controller 登记 / begin 发 signal | **out of scope** |
| `03` `callContext` / `DeadlineV1` 装配 | **out of scope**（terminal 007 形状没有 `callContext`） |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；inspect 回归 34/34；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不写 Store。不采样 Clock。不改 `cancel` 闭集。不建 controller 登记。不装配 `callContext`。

## 1. 功能与目标

007 §3.3 / §6.1：`callContext.signal` 是 ITEM-04 按 durable cancel truth 创建的 process-local 传播；不编码、不 hash、不写 binding。004-Z 已给出 cancel 赢了之后的 inspect 字面 `{ outcome:"cancelled", errorCode:"FUNCTION_CANCELLED" }`。缺的是这条 durable 结果到 `AbortSignal` 的闭集 I/O。

本刀补：

- 输入必须是 004-Z cancelled 收据五键：`outcome`、`facts`、`operationRef`、`attemptRef`、`errorCode`
- `outcome` 必须是 `"cancelled"`
- `errorCode` 必须是 `"FUNCTION_CANCELLED"`
- `facts` 必须是 length `0` 的数组
- `operationRef` / `attemptRef` 走已有 exact validator
- 成功 → frozen `{ signal }`，其中 `signal` 是平台 `AbortSignal` 且 `aborted===true`
- 用 `new AbortController(); controller.abort();` 构造；**不传 reason**。cancelled 公共真相留在 004-Z 收据，signal 不编码 `FUNCTION_CANCELLED`
- 调用方拿不到 `AbortController`
- extra-key（含 `signal` / `reasonCode` / `terminalFingerprint` / `stage` / `binding`）→ `OPERATION_INVALID`
- fail / resume 收据 → `OPERATION_INVALID`（不要把 `fail-preparation` + `FUNCTION_CANCELLED` 投影成 aborted signal）
- Clock/commit=0；不 get、不 CAS

### 1.1 非目标

`callContext` 装配；begin/inspect 发放未中止 signal；process-local controller 登记表；`cancel()` 查找并 abort 先前 signal；`AbortSignal.abort(reason)`；`reasonCode`；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。007 `ProductFunctionPreparationTerminalOutcomeV1` cancelled 臂没有 `callContext`。本页因此只投影 signal，不假装拼出完整 context。007 写死：除 process-local `AbortSignal` 外全部 deep-frozen；故外层 `{ signal }` 冻结，`signal` 本身是活的 host 对象。

## 3. 架构位置与调用链

```text
projectProductFunctionPreparationCancelledSignal(004-Z cancelled 收据)
→ closed decode 五键
→ 校验 cancelled + FUNCTION_CANCELLED + 空 facts + exact refs
→ new AbortController(); abort(); 返回 freeze { signal }
```

无 repository。无 Clock。无 CAS。

### 3.1 只读 accepted source

004-Z 收据；007 process-local signal 字面。禁止占用 `FX-ITEM-04-001`～`063`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-Z.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AA.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/preparation-cancel-signal.ts
packages/sdk/test/fixtures/item-04/preparation-cancel-signal.v1.json
packages/sdk/test/item-04/preparation-cancel-signal.test.ts
```

禁止改 `operation-service.ts` / `transitions.ts` / `cancel` 闭集。禁止改 007 整页页首。禁止新建 controller Map。禁止 `function/**`。禁止 `adapters/`。

闭集：`outcome`、`facts`、`operationRef`、`attemptRef`、`errorCode`。禁止键：`signal`、`reasonCode`、`terminalFingerprint`、`stage`、`binding`、`callContext`、`callback`、`execute`、`Date`。数字字面不得使用下划线。源码字符串不得出现 `callContext`。

独立导出函数，不挂 `OperationCommandPort`。非法输入只发 `OPERATION_INVALID`。

## 5. Contract

### CTR-ITEM-04-054

**Surface：** `packages/sdk/src/session/application/preparation-cancel-signal.ts#projectProductFunctionPreparationCancelledSignal`。无 public facade export。

**输入 / 输出：** closed 004-Z cancelled 五键 → frozen `{ signal }` 且 `signal.aborted===true`。fail / resume / extra-key → `OPERATION_INVALID`。

**稳定错误：** `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-064`。后继 05 wrap / live in-flight abort。

**版本：** `1`。controller 登记 / `callContext` / abort reason / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。零 get，零 Clock，零 CAS。N/A：Host secret。`signal` 不出现在输入。不写 binding。

## 7. 验收

`preparation-cancel-signal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-064",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-Z cancelled 收据 → `{ signal }` 且 `aborted===true` 且无 `reasonCode` 键；fail 收据与 resume 收据均为 `OPERATION_INVALID`；Clock/commit 不适用（无 service）。源码无 `callContext` / `adapters/` / `Date.now` / controller Map。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-cancel-signal.test.ts packages/sdk/test/item-04/preparation-inspect.test.ts
git diff --check -- packages/sdk/src/session/application/preparation-cancel-signal.ts packages/sdk/test/fixtures/item-04/preparation-cancel-signal.v1.json packages/sdk/test/item-04/preparation-cancel-signal.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 controller 登记、装配 `callContext`、给 signal 编码 reason、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加独立函数 + focused。
3. 跑 §7。
