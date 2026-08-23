# WO-ITEM-08-009 技术任务书

> 本页是 ACT-ITEM-08-009 **父页**剩余 safe-boundary consume 的唯一开工入口。**不得**新建 `009-D`。实现者只读本页 §0.7、CTR-ITEM-08-028、已验收 009-A/B/C、001 steer-eligible、002 codec。不得把 12-005 / 04-011 / 08-004 整页标 ready。不得 Host execute。不得 14 真实 dispatch。不得占用 `FX-ITEM-08-002`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-009` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

009-A/B/C 已交付 Domain 队列、persist enqueue/consume、get。009-B **不读 Run state**，资格靠 caller facts。本页 leftover 剩余唯一产品已交付 **Application `consumeAgentSteerAtBoundaryV1`**：读 002 同行 → 从 Run/Turn 派生 `{ runState, turnState }` → 必须调用 shipped `persistAgentSteerV1` consume。public `steer()` / model Host / 14 dispatch **out of scope**。

## leftover（009 剩余唯一产品，已交付）

**已关闭：** 009-A reducer；009-B persist；009-C get。

**本轮明确不另冻：**

- **public `runtime.agent.steer`**：out of scope。
- **enqueue 正文 / raw message**：009-A 已禁。
- **model Host / 14 dispatch / 004 loop 整表**：out of scope。
- **009-D 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
consumeAgentSteerAtBoundaryV1({ store, owner, runRef, idempotencyKey })
→ get AGENT_RUN_STORE_CODEC
→ facts = { runState: record.state, turnState: activeTurn.state }
→ persistAgentSteerV1({ store, owner, runRef, command:{ kind:"consume" }, facts, idempotencyKey })
```

缺 Run / 无 activeTurn → `TURN_NOT_ACTIVE` 且 persist consume=0。extra `origin`/`path`/`fetch`/`message`/`text`/`prompt` 非法。必须调用 shipped persist，不得复制 CAS。architecture：application 只 import 同域 domain/application/ports/kernel。

**CTR-ITEM-08-028。** fixture `FX-ITEM-08-026`。不得占用 `FX-ITEM-08-002`。

允许修改：

```text
packages/sdk/src/agent/application/consume-agent-steer.ts
packages/sdk/test/fixtures/item-08/consume-agent-steer.v1.json
packages/sdk/test/item-08/p0/consume-agent-steer.test.ts
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-009.md
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/plan.md
```

禁止改 009-A/B/C 产品文件、001 lifecycle、public facade。不得新建 `009-D`。

## 1. 功能与目标

Add durable bounded steer for an active Turn with exact safe-boundary and frozen-resolution semantics.

> 候选描述。本 leftover 只冻 consume 读 Run 再 persist 半边。

## 2. 必要背景与系统边界

009-B persist 故意不读 Run。本页补那条边界：资格事实来自 durable Run，不是 caller 手填。

## 3. 架构位置与调用链

见 §0.7。

## 4. 技术逻辑

见 §0.7。测试必须调用 shipped `persistAgentSteerV1`。009-B 回归绿。

## 5. Contract

本 leftover 冻结 CTR-ITEM-08-028。public steer / model Host 不得由执行者补猜。

## 6. 行为与边界

覆盖：running+receiving consume persist；prepared persist=0；extra origin persist=0。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/consume-agent-steer.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/steer-ledger.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：读 Run 派生 facts 再 consume；prepared persist=0；无 `009-D`；无 `FX-ITEM-08-002`。

## 8. 失败与恢复

- 越出 §0.7 的 public steer / 14 dispatch / `009-D` 属于越界。
- 不得借本页把 12-005 / 04-011 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-08-026` + 009-B 回归 + `ARCHITECTURE_VALID`。
3. 不得新建 `009-D`。
