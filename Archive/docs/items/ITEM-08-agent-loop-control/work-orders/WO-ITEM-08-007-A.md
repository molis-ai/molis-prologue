# WO-ITEM-08-007-A Event domain（closed payload，无 pending / public / cursor）

> 本页是 ACT-ITEM-08-007 的 **007-A** 唯一开工入口。实现者只读本页、CTR-ITEM-08-012、Contract §5 词表，以及已验收 001 Run/Turn state 与 006-A `accounting`。不得从 007 整页 subscribe、ITEM-04 sequence owner、ITEM-10 pending 或 public facade 补猜 projector。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-007` 切片 `08-007-A` / `CTR-ITEM-08-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `projectAgentEventV1`：Contract §5 闭集 kind（**不含** `pending`）。**不覆盖** subscribe、cursor、ITEM-04 sequence、public |
| 已完成前置 | `WO-ITEM-08-001` `done/accepted`（Run/Turn state）。`WO-ITEM-08-006-A` `done/accepted`（budget `accounting`） |
| 直接后继 | 007 整页 / 004 / 10-002 仍 blocked。不得把 08-004 / 08-007 整页 / 10-002 / 12-005 / 13-004 标 ready |
| 迁移分类 | `全新实现` 投影；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` §5 payload 词表 / 001 states / 006-A accounting | **closed** |
| `02` ITEM-10 pending production | **out of scope** |
| `03` ITEM-04 sequence / cursor owner | **out of scope** |
| `04` public `subscribe` / 007 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001 回归 50/50；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。004 / 007 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 pending / subscribe / sequence。不得把 007 / 004 / 10-002 标 ready。输出无 sequence/cursor/raw 正文。

## 1. 功能与目标

给脚本事实一条同步 Domain 投影：closed `{ kind, ...facts }` → frozen Agent event 或稳定错误。投影不分配 sequence，不写 cursor，不携带 raw 正文。

允许 kind：`run-state`、`turn-state`、`text-delta`、`reasoning-metadata`、`tool-call`、`tool-observation`、`budget`、`result-ref`、`source-event-unknown`。

`pending` → `EVENT_INPUT_INVALID`（ITEM-10 未验收）。

### 1.1 非目标

`project-agent-event.ts` application I/O；`public/agent/event.ts`；ITEM-04 journal subscribe；ITEM-10 Pending；改 001/006-A 产品文件；004 loop。

## 2. 必要背景与系统边界

Contract §5 已列 payload 词表，并禁止 raw Provider 帧、完整 reasoning、secret、path 与大正文。ITEM-04 仍是 sequence/cursor 唯一 owner。本刀只做闭集投影。

## 3. 架构位置与调用链

```text
projectAgentEventV1({ kind, ...facts })
→ deny forbidden keys
→ decode kind-specific closed facts
→ frozen { kind, ...safe payload }
```

无 I/O、无 Promise、无 `Date`、无 sequence 字段。

### 3.1 只读 accepted source

001 `AgentRunState` / `AgentTurnState`；006-A `AgentBudgetAccountingV1`；kernel `ExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-007.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-007-A.md
packages/sdk/src/agent/domain/event.ts
packages/sdk/test/fixtures/item-08/agent-event.v1.json
packages/sdk/test/item-08/p0/agent-event.test.ts
```

禁止改 001/006-A 产品文件、004/007 整页页首。

全 kind 必有 `kind` + `runRef`（`ExactRef<"agent-run">`）。

按 kind 追加闭集：

| kind | 额外必填 | 禁止 |
|---|---|---|
| `run-state` | `state`（001 Run state） | 其余 |
| `turn-state` | `turnRef`、`state`（001 Turn state） | 其余 |
| `text-delta` | `turnRef`、`size`（非负整数，禁 `-0`） | `text` / `delta` / body |
| `reasoning-metadata` | `turnRef`、`size` | `reasoning` / body |
| `tool-call` | `turnRef`、`toolRef`、`index`（非负整数） | 其余 |
| `tool-observation` | `turnRef`、`observationRef`、`index` | 其余 |
| `budget` | `accounting`（`settled\|estimated\|uncertain`） | 其余 |
| `result-ref` | `resultRef`（`ExactRef<"result-resource">`） | 其余 |
| `source-event-unknown` | 无 | 其余 |

禁止键（任意层 own key）：`message`、`prompt`、`userMessage`、`text`、`delta`、`path`、`secret`、`reasoning`、`body`、`pending`、`sequence`、`cursor`。命中 → `EVENT_INPUT_INVALID`。

`pending` kind、extra-key、缺字段、非法 ref/state → `EVENT_INPUT_INVALID`。输出不得含 sequence/cursor/raw 正文。

## 5. Contract

### CTR-ITEM-08-012

**Surface：** `packages/sdk/src/agent/domain/event.ts#projectAgentEventV1`。无 public export。

**输入 / 输出：** closed kind+facts → frozen event 或 `{ status:"error", code:"EVENT_INPUT_INVALID" }`。成功 `{ status:"ok", value }`。

**稳定错误：** `EVENT_INPUT_INVALID`。无 cursor/gap 码。

**Mock / 消费方：** focused `FX-ITEM-08-011`。后继 007 subscribe。Memory ≠ Host。

**版本：** `1`。把 pending / public / sequence 放进本切片，或把 007/004/10-002 标 ready，均须 review。

## 6. 行为与边界

每 kind 结果唯一。N/A：Store、journal、Pending、Host。无 `Date`。

## 7. 验收

`agent-event.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-011",contractVersion:1,cases:[...]}`。至少：`run-state`、`text-delta`（无 raw text）、`budget` 消费 006-A accounting、`pending` 拒绝、forbidden `text` 键、extra-key、缺 `runRef`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/agent-event.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-transitions.test.ts
git diff --check -- packages/sdk/src/agent/domain/event.ts packages/sdk/test/fixtures/item-08/agent-event.v1.json packages/sdk/test/item-08/p0/agent-event.test.ts
```

DoD：仅本切片；pending/public/sequence=0；004/007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 pending、subscribe 或把 007/004/10-002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 004/007 整页页首。
