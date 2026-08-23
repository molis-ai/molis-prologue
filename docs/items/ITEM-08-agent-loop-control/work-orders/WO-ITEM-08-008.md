# WO-ITEM-08-008 技术任务书

> 本页是 ACT-ITEM-08-008 **父页**剩余 **tools.dispatch duck-type** 的唯一开工入口。**不得**新建 `008-A`。实现者只读本页 leftover remaining unique、CTR-ITEM-08-031、已验收 `driveScriptedAgentTurnV1`、14-004 leftover subsequent-wave。不得 import `tool/**` / `model/**`。不得 Host execute。不得 observation persist。不得占用 `FX-ITEM-08-002`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-008` leftover tools dispatch |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover tools.dispatch：tools dispatchCount=1 仍 wait-input；text dispatch=0；rejected LOOP_PROTOCOL_VIOLATION；wired dispatchToolWaveV1 invokeCount=1；focused 15/15；activate 11/11；isolated tsc 0；ARCHITECTURE_VALID；无 `008-A` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

08-004 leftover 已把 CTR-006 整表交给本页。`driveScriptedAgentTurnV1` 已交付：tools → wait-input 且 dispatch=0。14-004 leftover subsequent-wave 已 `ready/done`。wrapping wait-input 再当产品 **过薄**。剩余 unique 是 **kind=tools 时 duck-type `tools.dispatch` 恰好一次**。observation persist / Host model / crash-fence **诚实 out of scope**。禁止 `008-A`。不得占用 `FX-ITEM-08-002`。

### 2026-08-23 leftover 核对（14-004 leftover subsequent-wave 之后；冻 tools dispatch）

14-004 leftover 后续波已关。本轮再核 008：

- wrapping `driveScriptedAgentTurnV1` 再走 wait-input **过薄**。今天 `kind=tools` dispatch=0。
- **剩余 unique 现可独立观察：** duck-type `tools.dispatch`；production 不得 import `tool-wave`。测试可把 shipped `dispatchToolWaveV1` 注入。
- 仍 `enter-waiting-input`。observation persist 仍 out of scope。禁止 `008-A`。

## leftover（008 剩余 unique：tools.dispatch）

**本轮领取：**

```text
driveScriptedAgentTurnV1({ store, clock, owner, model, tools, command })
→ activateAgentTurnV1
→ model.complete
→ kind=text → dispatch=0 → settle-turn completed
→ kind=tools
   complete 闭集 {kind, calls, siblingFailurePolicy}
   tools.dispatch({ calls, siblingFailurePolicy, invoke: tools }) 恰好一次
   status=dispatched → enter-waiting-input
   status≠dispatched / throw → LOOP_PROTOCOL_VIOLATION，wait-input=0
→ kind=fail → dispatch=0 → mark-unknown
```

- `tools` 必有 `dispatch` 与 `invoke` 方法。缺 → `AGENT_INPUT_INVALID`。
- 禁止 import `tool/**` / `dispatchToolWaveV1` / `model/**`。禁止 `Date`。禁止 `008-A`。
- text/fail 不得调 dispatch。tools complete 缺 `calls` 非法。

**CTR-ITEM-08-031。** fixture `FX-ITEM-08-029`。FX-024 必须仍绿（tools 用例补 leftover-pin calls）。

允许修改：

```text
packages/sdk/src/agent/application/scripted-agent-turn.ts
packages/sdk/test/fixtures/item-08/scripted-agent-turn.v1.json
packages/sdk/test/fixtures/item-08/scripted-agent-turn-dispatch.v1.json
packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-008.md
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
```

禁止改 004 leftover 产品、14-004 产品、Host crate、public `@prologue/sdk/agent`。不得新建 `008-A`。数字字面不得下划线。

### leftover 验收

`scripted-agent-turn-dispatch.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-029",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `tools-dispatch-once` | kind=tools；dispatchCount=1；wait-input |
| `text-no-dispatch` | kind=text；dispatchCount=0；terminal |
| `tools-dispatch-rejected` | dispatch `rejected` → `LOOP_PROTOCOL_VIOLATION`；wait-input=0 |
| `tools-wired-wave` | 测试注入 shipped `dispatchToolWaveV1`；read-file invokeCount=1 |

另证：SOURCE 含 `tools`/`dispatch`；不含 `dispatchToolWaveV1` / `tool/application` / `from "../../model`。FX-024 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/activate-agent-turn.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-wave.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：tools dispatch=1 且仍 wait-input；text dispatch=0；无 `008-A`；无 `FX-ITEM-08-002`；14-004 / 12-005 页首未改成整页 ready。

### 2026-08-23 leftover 核对（tools.dispatch 产品之后；不冻）

leftover `tools.dispatch` 已交付。本轮再核 observation persist / Host model / CTR-006 整表：

- wrapping wait-input 当 observation persist **过薄**。ITEM-04 journal 仍开。
- wrapping duck-type complete 当 Host model execute **过薄**。03-010 / 03-012 整页仍开。
- **不能冻本页再开 leftover ready。** 禁止 `008-A`。不得占用 `FX-ITEM-08-002`。不得把 12-005 / 03-010 整页标 ready。

### 2026-08-23 leftover 核对（03-012 leftover Channel 译帧之后；不冻）

03-012 leftover JS Channel 译帧已关。03-010 leftover adapter.finalize 已关。本轮再核 observation persist：

- wrapping wait-input 当 observation persist **过薄**。ITEM-04 journal 仍开。
- wrapping duck-type complete 当 Host Channel 译帧 **过薄**。03-012 leftover 已做。
- **KEEP_BLOCKED。** 禁止 `008-A`。不得占用 `FX-ITEM-08-002`。

## leftover（008 已关闭 unique：scripted single-turn driver）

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
