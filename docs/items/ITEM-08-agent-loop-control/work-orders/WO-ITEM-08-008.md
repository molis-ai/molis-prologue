# WO-ITEM-08-008 技术任务书

> 本页是 ACT-ITEM-08-008 **父页**剩余 scripted 单 Turn driver 的唯一开工入口。**不得**新建 `008-A`。实现者只读本页 §0.7、CTR-ITEM-08-026、已验收 08-004 `activateAgentTurnV1`、001 `settle-turn` / `enter-waiting-input` / `mark-unknown`、002 codec。不得把 12-005 / 14-004 / 03-012 整页标 ready。不得 Host execute。不得 14 真实 dispatch。不得占用 `FX-ITEM-08-002`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-008` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

08-004 leftover 已把 CTR-006 整表交给本页。activate-turn persist 已 `ready/done`。本页领取 **Application `driveScriptedAgentTurnV1`**：activate → duck-type `model.complete` → `terminal | wait-input | reconcile`。14 dispatch / 03-012 Host execute / crash-fence 整表 **out of scope**。

## leftover（008 剩余唯一产品）

**本轮明确不另冻：**

- **FX-ITEM-08-002 / FX-ITEM-08-004 整表**：scripted-loop 多 tool 与 crash fences。仍绑 14 persist / 04-011。不得占用这两个 ID。
- **Host model execute / 05-008 Function run**：duck-type `complete`，禁止 import `model/**` / `function/**`。
- **14 真实 dispatch / observation persist**：tools → `enter-waiting-input`，invoke=0。
- **recover-agent / process restart**：归后续 leftover。本刀只 process-local AtomicStore。
- **008-A 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
driveScriptedAgentTurnV1({ store, clock, owner, model, command:{ runRef, idempotencyKey } })
→ activateAgentTurnV1
→ model.complete({ runRef, turnRef }) duck-type
→ kind=text     → transitionAgentV1 settle-turn completed → persist running/completed
→ kind=tools    → enter-waiting-input（14 invoke=0）
→ kind=fail     → mark-unknown → reconcile
```

`model.complete` 结果闭集 `{ kind:"text"|"tools"|"fail" }`。`tools` 不得带 raw message。extra `origin`/`path`/`fetch`/`execute` 非法。

**CTR-ITEM-08-026。** fixture `FX-ITEM-08-024`。不得占用 `FX-ITEM-08-002`。

允许修改：

```text
packages/sdk/src/agent/application/scripted-agent-turn.ts
packages/sdk/test/fixtures/item-08/scripted-agent-turn.v1.json
packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-008.md
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/plan.md
```

## 1. 功能与目标

crash recovery + scripted conformance；terminal/reconcile 不重放

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

本 leftover 冻结 CTR-ITEM-08-026。Host / 14 dispatch / crash-fence 不得由执行者补猜。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/activate-agent-turn.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：text → settle；tools → wait-input 且 14 invoke=0；fail → reconcile；无 Host；无 `008-A`。

## 8. 失败与恢复

- 越出 §0.7 的 Host execute / 14 dispatch / crash-fence / `008-A` 属于越界。
- 不得借本页把 12-005 / 14-004 标 ready。

## 9. 开工顺序

1. 页首已 `ready / done`。
2. focused `FX-ITEM-08-024` 10/10；004 leftover 回归 11/11；`ARCHITECTURE_VALID`。
3. 不得新建 `008-A`。不得占用 `FX-ITEM-08-002`。Host / 14 dispatch 仍 out of scope。
