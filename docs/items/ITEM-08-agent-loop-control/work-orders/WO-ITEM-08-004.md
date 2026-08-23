# WO-ITEM-08-004 技术任务书

> 本页是 ACT-ITEM-08-004 **父页**剩余 activate-turn persist 的唯一开工入口。**不得**新建 `004-B`。实现者只读本页 §0.7、CTR-ITEM-08-025、已验收 001 `activate-turn`、002 codec、011 `currentBinding`。004-A 信封保持 accepted。不得把 12-005 / 14-004 / 03-010 / 05-007 / 05-009 整页标 ready。不得发明 `005-E`。不得 `fetch` / `origin` / `path`。不得开放写/命令 Tool dispatch。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

独立切片 [`WO-ITEM-08-004-A`](./WO-ITEM-08-004-A.md) 已 `done`：observation→next-turn 信封 Domain。002/003 生产源 `activate-turn` 次数必须为 0。011 已写：activate-turn 无 `currentBinding` 必须拒绝。本页领取 **Application `activateAgentTurnV1`**：读 002 同行 → 要求 sibling `currentBinding` → 001 `activate-turn` → 同 codec CAS，Turn lease 诞生。

**Foreign seam 排除：** `activateAgentTurnV1` 既不是 CTR-ITEM-08-033 Run-root get，也不是 `SessionEnd` production writer。prepared→running 不产生 terminal lifecycle fact；本页不得增加 retained transition fact、ITEM-04 Operation fact或 event append。

**仍否决：** CTR-006 整表、`agent-loop.ts`、model/broker、14 真实 dispatch、001 classify 孪生、`004-B`。12-005 leftover 仍 blocked（OS / digest 预像）；本页不消费 sandbox lease。

03-012 planted send 与 13-004 file-write 已 `ready/done`：08-004 leftover 原文「03-012 execute 不可达 / 13-004 写闸开」已过期。本页仍不因此开放 model/Tool execute。

### 2026-08-23 leftover 核对（03-010 leftover settle 之后；不冻）

本页 leftover `activateAgentTurnV1` **已经 `ready/done`**。本轮再核 CTR-006 loop 整表：

- **不能再冻本页 leftover。** wrapping `activateAgentTurnV1` 过薄。CTR-006 `wait-input|terminal` / `MAX_ITERATIONS_REACHED` / `MODEL_CALL_FAILED` 仍绑 14 dispatch / 03-010 全 orchestrator / output sink。
- 禁止 `004-B`。不得开放写/命令 Tool dispatch。不得把 12-005 / 14-004 / 03-010 / 08-006 整页标 ready。

### 2026-08-23 leftover 核对（13-004 leftover writeCount=1 之后；不冻）

13-004 leftover 公共 SWAP `writeCount=1` 已关。本页 leftover `activateAgentTurnV1` **已经 `ready/done`**。本轮再核 CTR-006 loop 整表：

- **不能再冻本页 leftover。** wrapping `activateAgentTurnV1` 过薄。CTR-006 `wait-input|terminal` / `MAX_ITERATIONS_REACHED` / `MODEL_CALL_FAILED` 仍绑 14 dispatch / 03-010 全 orchestrator / output sink。
- 禁止 `004-B`。不得开放写/命令 Tool dispatch。不得把 12-005 / 14-004 / 03-010 / 24-009 整页标 ready。

### 2026-08-23 leftover 核对（14-004 leftover subsequent-wave 设计冻结之后；不冻）

14-004 leftover 领取后续波。本页 leftover `activateAgentTurnV1` **已经 `ready/done`**。本轮再核 CTR-006 loop 整表：

- **KEEP_BLOCKED。** wrapping `activateAgentTurnV1` 过薄。CTR-006 仍绑 14 真实 dispatch / 03-010 全 orchestrator / output sink。
- 禁止 `004-B`。不得把 12-005 / 14-004 / 03-010 整页标 ready。

## leftover（004 剩余唯一产品）

**已关闭的半边：**

- 004-A：`compileNextTurnObservationEnvelopeV1` 已 `done`。fixture `FX-ITEM-08-020`。不调 Host / broker。

**本轮明确不另冻：**

- **model→broker / Loop driver port（CTR-ITEM-08-006 整表）**：`wait-input|terminal`、`MAX_ITERATIONS_REACHED`、`MODEL_CALL_FAILED` 仍绑 14 dispatch / output sink。冻整表会提前冻不稳定后继。归 008 scripted-loop。
- **001 lifecycle 航海词孪生 / 空 classify**：`mark-awaiting-tools` / `observationsCommitted` 布尔已在 001。再切一层 turn 状态 classify 不关 leftover。
- **14 真实 dispatch / observation persist**：被 12-005 leftover / 14-004 leftover 挡住。本页禁止开放写/命令 Tool dispatch。
- **12-009 revalidate**：architecture 禁止 `agent/application` import `policy/**`。本页只读 08-owned `currentBinding` sibling；不调 ITEM-12。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

**覆盖：** `activateAgentTurnV1`：002 同行 + 011 sibling → 001 `kind=activate-turn` → 同 codec CAS。prepared → `running` 且持 `activeTurnRef`。缺 `currentBinding` → `PERMISSION_CURRENT_NOT_FOUND` 且 commit=0。**不覆盖** model、broker、14 dispatch、CTR-006 四向、public facade。

```text
activateAgentTurnV1({ store, clock, owner, command:{ runRef, idempotencyKey, turnId? } })
→ get AGENT_RUN_STORE_CODEC
→ readAttachedBindingV1 缺 → PERMISSION_CURRENT_NOT_FOUND（clock=0, commit=0）
→ transitionAgentV1({ record, command:{ kind:"activate-turn", turnId? }, facts })
→ copyAgentRunStoreValueV1 保 relationRevision
→ { status:"activated", handle:{ state:"running", activeTurnRef } }
```

**CTR-ITEM-08-025。** fixture `FX-ITEM-08-023`。不得占用 `FX-ITEM-08-002`。不得新建 `004-B`。

允许修改：

```text
packages/sdk/src/agent/application/activate-agent-turn.ts
packages/sdk/test/fixtures/item-08/activate-agent-turn.v1.json
packages/sdk/test/item-08/p0/activate-agent-turn.test.ts
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-004.md
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/plan.md
```

禁止改 001/002/003 产品文件、`permissions/default.toml`、public `@prologue/sdk/agent`、12-005 / 14-004 页首。

A 切片不替代本页。本页剩余唯一产品见 §0.7；CTR-006 整表 / model / 14 仍 out of scope。

## 1. 功能与目标

loop orchestrator；model→broker→observation→next turn 稳定 transcript

> 这是候选描述，不代表 Contract 已冻结。004-A 只冻 observation 信封半边。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。004-A 不替代本页。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码整页；实现者不能自行补猜公共 API 或 Port 语义。004-A 只实现 CTR-ITEM-08-022。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

§0.7 leftover 验收：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/activate-agent-turn.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-transitions.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/permission-current.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/start-agent.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/continue-agent.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/agent-control.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：prepared+binding → running lease；缺 currentBinding 写 0；relationRevision 不推进；无 `004-B`；无 model/broker/14 dispatch；12-005 整页仍 blocked。

## 8. 失败与恢复

- 越出 §0.7 allowlist 的 model/broker/14 dispatch / `agent-loop.ts` 属于越界。
- 缺 `currentBinding` 不得 CAS。不得 import `policy/**`。
- 不得借本页把 12-005 / 14-004 标 ready。

## 9. 开工顺序

1. 页首已 `ready / done`。
2. focused `FX-ITEM-08-023` 11/11；001 回归 50/50；`ARCHITECTURE_VALID`。
3. 不得新建 `004-B`。CTR-006 / model / 14 仍 out of scope。12-005 整页仍 blocked。
