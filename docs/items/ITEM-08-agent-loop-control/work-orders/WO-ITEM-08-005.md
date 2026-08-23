# WO-ITEM-08-005 技术任务书

> 本页是 ACT-ITEM-08-005 **父页**剩余 retry persist 的唯一开工入口。**不得**新建 `005-B`。实现者只读本页 §0.7、CTR-ITEM-08-027、已验收 005-A `controlAgentRunV1`、001 `applyRetry` / `decodeAgentDomainCommandV1` kind=`retry`、002 codec。不得把 12-005 / 03-010 / 04-011 / 13-005 / 16-001 整页标 ready。不得 Host execute。不得 14 真实 dispatch。不得占用 `FX-ITEM-08-002`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-005` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

005-A 已交付 stop/pause/resume persist。001 `applyRetry` 与 Domain `kind:"retry"` 信封已验收。`controlAgentRunV1` 现把 `kind:"retry"` 拒为 `retry_not_in_scope`。本页 leftover 剩余唯一产品已交付 **同一** `controlAgentRunV1` 的 retry persist：解码 001 retry 闭集 → duck-type 001 三枚 safety facts → `transitionAgentV1` → 同 codec CAS。loop / public / `narrowerOverrides` / crash-fence **out of scope**。无 `facts` 的 retry 仍 `retry_not_in_scope`（005-A `FX-ITEM-08-009` 回归）。

**Foreign lifecycle 边界：** 005-A 的 stop 路径只可作为未来 `Stop | StopFailure` production writer 候选；当前 control CAS 不保留 transition fact，也没有 ITEM-04 Operation-fact handoff。retry/pause/resume 不得被映射成这两类 lifecycle event；本页不是 `BLOCK-ITEM-08-LIFECYCLE-01` 的 accepted producer。

## leftover（005 剩余唯一产品，已交付）

**已关闭：** 005-A stop/pause/resume persist。fixture `FX-ITEM-08-009`。

**本轮明确不另冻：**

- **public `retry()` / `AgentRetryCommand.narrowerOverrides`**：Domain 信封无 overrides。不得发明。
- **ITEM-10 Effect / 006 budget 真源**：本刀 duck-type 001 已冻 facts 名 `retryable` / `allEffectsKnownTerminal` / `budgetReservable`。不得 import `function/**` / `policy/**` / `tool/**`，不得读 006-B ledger 当本刀前置。
- **failed 转移表**：`settle-turn failed` 已在 001。本刀不新发明 failed 命令。
- **loop / 008 scripted / model Host / 14 dispatch**：out of scope。
- **005-B 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
controlAgentRunV1({ store, clock, owner, command, facts? })
command.kind="retry"
  闭集 kind, runRef, idempotencyKey, failedTurnRef, turnId
  reasonCode 可选
facts 闭集 { retryable, allEffectsKnownTerminal, budgetReservable }  仅 retry 必填
→ 去掉 005-A `retry_not_in_scope` 短拒
→ decodeAgentDomainCommandV1(001 retry)
→ transitionAgentV1 applyRetry
→ copyAgentRunStoreValueV1 保 relationRevision
→ CAS 同 AGENT_RUN_STORE_CODEC
→ failed + 三 facts true + retryEligible≠false → after.state="prepared"，新 turn=prepared
```

stop/pause/resume 路径保持 005-A：无 `facts` 键仍合法。retry 缺 facts / 任一 fact ≠ true / turn `retryEligible===false` → `RETRY_NOT_SAFE` 且 commit=0。`reconciliation-required` → `RETRY_RECONCILIATION_REQUIRED` 且 commit=0。非 failed → `INVALID_RUN_TRANSITION`。extra `origin`/`path`/`fetch`/`execute`/`narrowerOverrides` 非法。architecture：application 只 import 同域 domain/application/ports/kernel。

**CTR-ITEM-08-027。** fixture `FX-ITEM-08-025`。不得占用 `FX-ITEM-08-002`。

允许修改：

```text
packages/sdk/src/agent/application/control-agent.ts
packages/sdk/test/fixtures/item-08/retry-agent.v1.json
packages/sdk/test/item-08/p0/retry-agent.test.ts
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-005.md
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/plan.md
```

禁止改 001/002/003 产品文件、005-A fixture `FX-ITEM-08-009`、public `@prologue/sdk/agent`、12-005 / 16-001 页首。不得新建 `005-B`。

## 1. 功能与目标

control service；stop/pause/resume/retry 每状态结果唯一

> 候选描述。本 leftover 只冻 retry persist 半边。stop/pause/resume 保持 005-A。

## 2. 必要背景与系统边界

005-A 已 persist 三控制命令。001 已有 `applyRetry`：仅 `failed` Run、匹配 `failedTurnRef`、三枚 safety facts 全 true、且 failed turn `retryEligible!==false` 才追加 prepared `turnId`。Application 尚未把该命令送进 CAS。本页是那条 persist，不是 loop，不是 public facade。

## 3. 架构位置与调用链

```text
controlAgentRunV1
→ get AGENT_RUN_STORE_CODEC
→ decode 001 retry 信封
→ facts 仅 retry 三键
→ transitionAgentV1
→ CAS
```

## 4. 技术逻辑

见 §0.7。禁止硬编码 `retryable=true`。禁止 `Date.now` / `fetch` / `origin` / `path`。005-A 回归必须绿。

## 5. Contract

本 leftover 冻结 CTR-ITEM-08-027。`narrowerOverrides` / public retry / 006 ledger 不得由执行者补猜。

## 6. 行为与边界

覆盖：failed+safe facts → prepared 新 Turn；unsafe facts → `RETRY_NOT_SAFE` commit=0；reconcile → `RETRY_RECONCILIATION_REQUIRED`；extra origin 非法；stop/pause/resume 无 facts 仍合法。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/retry-agent.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/agent-control.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：retry persist 走 001 applyRetry；三 facts 缺一 commit=0；005-A 回归绿；无 `005-B`；无 `FX-ITEM-08-002`。

## 8. 失败与恢复

- 越出 §0.7 的 public retry / narrowerOverrides / 006 ledger / `005-B` 属于越界。
- 不得借本页把 12-005 / 04-011 / 16-001 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-08-025` + 005-A 回归 + `ARCHITECTURE_VALID`。
3. 不得新建 `005-B`。
