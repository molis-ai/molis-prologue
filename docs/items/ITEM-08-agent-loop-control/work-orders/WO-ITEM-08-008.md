# WO-ITEM-08-008 技术任务书

> 本页是 ACT-ITEM-08-008 **父页**剩余 **observation persist duck-type `journal.append`** 的唯一开工入口。**不得**新建 `008-A`。实现者只读本页 leftover remaining unique、CTR-ITEM-08-032、已验收 leftover tools.dispatch、04-005 `CanonicalEventJournalWriter.append`。不得 import `session/application` / `tool/**` / `model/**`。不得 Host execute。不得占用 `FX-ITEM-08-002`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-008` leftover observation persist |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover observation persist：tools dispatched append=1 仍 wait-input；text append=0；append throw `LOOP_PROTOCOL_VIOLATION` commit=1；缺 journal `AGENT_INPUT_INVALID` dispatch=0；focused 20/20；activate 11/11；isolated tsc 0；ARCHITECTURE_VALID；无 `008-A`；未占用 `FX-ITEM-08-002` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

08-004 leftover 已把 CTR-006 整表交给本页。`driveScriptedAgentTurnV1` 已交付：tools → wait-input 且 dispatch=0。14-004 leftover subsequent-wave 已 `ready/done`。wrapping wait-input 再当产品 **过薄**。剩余 unique 是 **kind=tools 时 duck-type `tools.dispatch` 恰好一次**。observation persist / Host model / crash-fence **诚实 out of scope**。禁止 `008-A`。不得占用 `FX-ITEM-08-002`。

**Foreign lifecycle 边界：** 本页始终是 scripted-only、无 public export。CTR-ITEM-08-032 的 duck-type `journal.append(kind="tool-observation")` 不保留 lifecycle transition fact、不生成 ITEM-04 Operation command fact，不能作为 SessionEnd 或其他 production lifecycle source。是否把本 driver 重写后复用必须等 `BLOCK-ITEM-08-LIFECYCLE-01` 的 exact writer/read-drain mapping 裁决；当前不复用、不新增 `008-A`。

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

- wrapping wait-input 当 observation persist **过薄**（当时判断 ITEM-04 journal 仍开）。
- wrapping duck-type complete 当 Host Channel 译帧 **过薄**。03-012 leftover 已做。
- **当时 KEEP_BLOCKED。** 禁止 `008-A`。不得占用 `FX-ITEM-08-002`。

### 2026-08-23 leftover 核对（04-005 writer 已关之后；冻 observation persist）

`WO-ITEM-04-005` canonical journal writer 已 `ready/done`。08-007 leftover subscribe 已消费 duck-type subscribe。本轮 **Contract/owner 纠偏**：producer 已关；剩余 08-owned unique 是 **kind=tools dispatched 后 duck-type `journal.append` 恰好一次**。仍 `enter-waiting-input`。typed T / public / 04-011 Rust **诚实 out of scope**。禁止 `008-A`。不得占用 `FX-ITEM-08-002`。

- wrapping wait-input 再当产品 **过薄**。今天 tools dispatch=1、journal append=0。
- wrapping `createCanonicalEventJournal` 当 Agent leftover **过薄**。04-005 已交付 writer。
- **剩余 unique 现可独立观察：** dispatched 后 `journal.append` 一次；text/fail append=0。production 不得 import `session/application`。测试可注入 shipped journal。

## leftover（008 剩余 unique：observation persist）

**已关闭：** leftover scripted driver；leftover tools.dispatch。

**本轮领取：**

```text
driveScriptedAgentTurnV1({ store, clock, owner, model, tools, journal, command })
→ leftover tools.dispatch 顺序不变
→ kind=tools 且 status=dispatched
   journal.append 闭集 leftover-pin
   { schemaVersion:1, kind:"tool-observation",
     streamRef:{ kind:"event-stream", id:sessionRef.id, revision:1 } }
   恰好一次 → 仍 enter-waiting-input
→ kind=text|fail → append=0
→ append throw / 缺 journal.append → LOOP_PROTOCOL_VIOLATION 或 AGENT_INPUT_INVALID
```

- envelope 必有 `journal` 且 `append` 为 function。缺 → `AGENT_INPUT_INVALID`。
- leftover-pin stream 身份与 08-007 leftover subscribe 相同：`id=sessionRef.id`、`revision=1`。
- 禁止 import `session/application` / `event-journal` / `CanonicalEventJournal` / `tool/**` / `model/**`。禁止 `Date`。禁止 `008-A`。
- text/fail 不得调 append。tools dispatch 未 dispatched 不得 append。

**CTR-ITEM-08-032。** fixture `FX-ITEM-08-030`。FX-024 / FX-029 必须仍绿（envelope 补 leftover-pin `journal`）。

允许修改：

```text
packages/sdk/src/agent/application/scripted-agent-turn.ts
packages/sdk/test/fixtures/item-08/scripted-agent-turn.v1.json
packages/sdk/test/fixtures/item-08/scripted-agent-turn-dispatch.v1.json
packages/sdk/test/fixtures/item-08/scripted-agent-turn-persist.v1.json
packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-008.md
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
```

禁止改 004 leftover 产品、14-004 产品、04-005 产品、Host crate、public `@prologue/sdk/agent`。不得新建 `008-A`。数字字面不得下划线。

### leftover 验收

`scripted-agent-turn-persist.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-030",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `tools-append-once` | kind=tools；dispatchCount=1；appendCount=1；wait-input |
| `text-no-append` | kind=text；appendCount=0；terminal |
| `tools-append-throw` | append throw → `LOOP_PROTOCOL_VIOLATION`；wait-input=0 |
| `missing-journal` | 缺 journal → `AGENT_INPUT_INVALID`；dispatch=0 append=0 |

另证：SOURCE 含 `journal`/`append`；不含 `event-journal` / `session/application` / `CanonicalEventJournal` / `dispatchToolWaveV1` / `from "../../model`。FX-024 / FX-029 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/scripted-agent-turn.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/activate-agent-turn.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：tools append=1 且仍 wait-input；text append=0；无 `008-A`；无 `FX-ITEM-08-002`；04-011 / 03-019 页首未改成整页 ready。

### 2026-08-23 leftover 核对（observation persist 产品之后；不冻）

leftover `journal.append` 已交付。本轮再核 typed T / public / 04-011 / crash-fence：

- wrapping append 当 typed `T` **过薄**。`WO-ITEM-05-009` / `WO-ITEM-03-011` output-mode 仍开。
- wrapping append 当 public facade **过薄**。`WO-ITEM-03-019` 仍开。
- wrapping duck-type append 当 04-011 native journal **过薄**。`WO-ITEM-04-011` 仍 `incomplete / blocked`。
- wrapping wait-input 当 14 persist / crash-fence / `committed-observations` **过薄**。
- **KEEP_BLOCKED。** 禁止 `008-A`。不得占用 `FX-ITEM-08-002`。不得把 04-011 / 03-019 / 03-010 / 03-012 整页标 ready。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 产品之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 typed T / public / 04-011 / crash-fence：

- wrapping leftover-pin finalize 当 typed `T` **过薄**。`WO-ITEM-05-009` / `WO-ITEM-03-011` output-mode 仍开。
- wrapping leftover-pin finalize 当 public facade **过薄**。`WO-ITEM-03-019` 仍开。
- wrapping leftover-pin append 当 04-011 native journal **过薄**。`WO-ITEM-04-011` 仍 `incomplete / blocked`。
- wrapping wait-input 当 14 persist / crash-fence **过薄**。
- **KEEP_BLOCKED。** 禁止 `008-A`。不得占用 `FX-ITEM-08-002`。不得把 04-011 / 03-019 / 03-010 / 03-012 整页标 ready。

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
