# WO-ITEM-04-004-AE Product Function run join / process-local lease

> 本页是 ACT-ITEM-04-004 的 **004-AE** 唯一开工入口。实现者只读本页、CTR-ITEM-04-058、已验收 004-AD / 004-AB。这是 008 begin 的 join/lease 切片，不是单函数微 WO。不得改 `transitions.ts`，不得发明 digest，不得 import `function/**`，不得把 04-011 / 05-007 / 05-008 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AE` / `CTR-ITEM-04-058` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 同一 service 实例上，`beginProductFunctionRun` 在 004-AD CAS 后发 `execute` / `resume` / `join_running`；`releaseProductFunctionRunLease` 放下 process-local hold。**不覆盖** leaseDigest 算法、builder fence、`mark-dispatched`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AD` / `004-AB` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AF`](./WO-ITEM-04-004-AF.md)。05-008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AD reserve + 004-AB process-local 登记；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AD reserve CAS | **closed** |
| `02` 004-AB process-local 登记 | **closed**（本页另表，不复用 AbortController） |
| `03` leaseDigest / handle / fence | **out of scope** |
| `04` 04-011 / 007 / 008 整页 | **out of scope** |

## 1. 功能与目标

008：只有一个 current execution lease holder 得到 `execute|resume`；并发其他 caller 得到 `join_running`。lease 只序列化本进程 worker，不进 Store。

- 第一次 begin（`applied`）→ `runOutcome=execute`，hold
- 同 key 再 begin 且 hold 仍在 → `join_running`，Clock/commit=0
- `releaseProductFunctionRunLease({operationRef})` 后同 key begin → `resume`，零写
- 新 service 实例（重启）无 hold → 同 key `resume`
- extra-key begin/release → `OPERATION_INVALID`
- 未 reserved 就 release → `RECONCILIATION_REQUIRED`
- 不发明 SHA；hold 键是 `operationRef.id`，值是已存 `runCommandFingerprint`

### 1.1 非目标

`leaseDigest` 预像；typed handle；builder fence；persist lease；008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。登记表只活在一个 service 实例。不 import `function/**`。无 `Date`。

## 3. 架构位置与调用链

```text
beginProductFunctionRun(004-AD 四键)
→ 004-AD mutate（applied / replayed / 错码）
→ applied：hold → execute
→ replayed + held：join_running
→ replayed + 未 hold：hold → resume

releaseProductFunctionRunLease({ operationRef })
→ 必须已有 begin-product-function-run fact
→ drop hold
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AD.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/application/product-function-run-lease.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/item-04/product-function-run-begin.test.ts
packages/sdk/test/item-04/product-function-run-lease.test.ts
packages/sdk/test/fixtures/item-04/product-function-run-lease.v1.json
```

禁止改 `transitions.ts` / 004-AD CAS 前缀；禁止占用 `FX-ITEM-04-001`～`067`。数字字面不得下划线。源码不得出现 `function/domain`、`adapters/`、`Date.now`。

`beginProductFunctionRun` 返回 `ProductFunctionRunBeginReceipt` = mutation receipt + `runOutcome`。004-AD 回归：第一次仍 `applied`+`execute`；原「第二次 replayed」改为 hold 下 `join_running`。

## 5. Contract

### CTR-ITEM-04-058

**Surface：** `beginProductFunctionRun` 的 `runOutcome`；`releaseProductFunctionRunLease`。

**输入 / 输出：** begin 同 004-AD 四键 → receipt+`execute|resume|join_running`。release `{operationRef}` → `{released:true}`。

**稳定错误：** 同 004-AD；release extra-key `OPERATION_INVALID`；未 reserved `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-068`。后继 008 begin。

**版本：** `1`。persist lease / 发明 digest / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

lease 不进 Store。N/A：Host secret。无 JS timer。不自动重放。

## 7. 验收

`product-function-run-lease.v1.json` 至少 extra-key。live：execute → join → release → resume；新 service resume。004-AD 回归仍绿（第一次 execute；同 key hold 下 join）。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-run-lease.test.ts packages/sdk/test/item-04/product-function-run-begin.test.ts packages/sdk/test/item-04/preparation-finalize-binding-object.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

进程退出 hold 丢失；新实例 resume 同一 durable fact。不自动 second reserve。

## 9. 开工顺序

**最终验收：`ACCEPT`。** focused 6/6；004-AD 8/8；004-AC 7/7；inspect 34/34；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。04-011 / 007 / 008 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 leaseDigest / builder fence / `mark-dispatched`。不得把 04-011 / 007 / 008 整页标 ready。
