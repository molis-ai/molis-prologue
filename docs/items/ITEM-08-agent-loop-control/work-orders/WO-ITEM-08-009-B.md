# WO-ITEM-08-009-B Steer queue persist（enqueue/consume CAS，无 loop）

> 本页是 ACT-ITEM-08-009 的 **009-B** 唯一开工入口。实现者只读本页、CTR-ITEM-08-017、已验收 009-A / 006-B。不得从 009 整页 safe-boundary、004 loop 或 public `steer()` 补猜 execute。不得把 08-004 / 08-009 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-009` 切片 `08-009-B` / `CTR-ITEM-08-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistAgentSteerV1`：第二 Atomic kind 的 enqueue/consume CAS。**不覆盖** loop、safe-boundary、public |
| 已完成前置 | `WO-ITEM-08-001` / `002` / `009-A` / `006-B` `done/accepted`。本刀只读 009-A reducer 与 006-B persist 姿势，不改它们 |
| 直接后继 | [`WO-ITEM-08-009-C`](./WO-ITEM-08-009-C.md)。009 整页 / 004 仍 blocked。不得把 08-004 / 08-009 整页标 ready |
| 迁移分类 | `借鉴` 006-B persist + 009-A reducer；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-A reducer / 006-B persist 姿势 | **closed** |
| `02` 004 loop / safe-boundary | **out of scope** |
| `03` public `runtime.agent.steer` | **out of scope** |
| `04` 009 / 004 整页 | **out of scope** |

**最终验收。** focused 17/17；009-A 回归 11/11；002 回归 16/16；`git diff --check` 0；`ARCHITECTURE_VALID`。004 / 009 整页仍 `incomplete/blocked`。主 Session 复核 Blocker/P1 未跑。

**已完成。** 不得实现 loop / safe-boundary / public。不得把 009 / 004 整页标 ready。lastCommand.receipt 落盘；同 key replay 原样交回且写 0。extra-key / 禁止键 / 无 Run 行 / 无行却无 `initialQueue` / 有行还带 `initialQueue` 写 0。只证明 Run 行存在，不读 Run state。

## 1. 功能与目标

给 Agent Run 一条 durable steer 队列：同一 `runRef` 至多一行 `kind="agent-steer"`。只证明 Run 行存在，不读 Run state。资格继续走脚本 facts。

- extra-key / 缺字段 / 无 Run 行 / 无行却无 `initialQueue` / 有行还带 `initialQueue` / 禁止键 `message|text|prompt`：`STEER_INPUT_INVALID`，写 0
- 同 `idempotencyKey` + 同 command：replay，写 0；`receipt` 必须随 lastCommand 落盘
- 同 key 异 command：`IDEMPOTENCY_CONFLICT`
- CAS loser 且非 replay：`RUN_REVISION_CONFLICT`
- consume 只弹出最小 ordinal，不是模型边界调度
- 无 `Date`、无 ClockPort、无 Host、不发明 digest

### 1.1 非目标

004 loop；改 `steer.ts` / `budget-ledger.ts` / `start-agent.ts`；public facade；raw message。

## 2. 必要背景与系统边界

ITEM-08 独占 `packages/sdk/src/agent/**` 与 `packages/sdk/test/item-08/**`。不改 002 codec。kind=`agent-steer`，id=`runRef.id`，`codecId="agent-steer-v1"`。

## 3. 架构位置与调用链

```text
persistAgentSteerV1({ store, owner, runRef, command, facts, idempotencyKey, initialQueue? })
→ store.get(kind="agent-run") 只确认存在
→ get kind="agent-steer" / id=runRef.id
→ transitionSteerQueueV1({ queue, command, facts })
→ CAS
```

Store envelope：`{ schemaVersion: 1, runRef, queue, lastCommand: { idempotencyKey, command, receipt } }`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-009.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-009-B.md
packages/sdk/src/agent/application/steer-agent.ts
packages/sdk/test/fixtures/item-08/steer-ledger.v1.json
packages/sdk/test/item-08/p0/steer-ledger.test.ts
```

禁止改 `steer.ts` / `budget-ledger.ts` / `start-agent.ts` / `function/**` / `session/operation-service.ts`。数字字面不得下划线。fixture `FX-ITEM-08-015`。禁止占用 `FX-ITEM-08-005`。

## 5. Contract

### CTR-ITEM-08-017

**Surface：** `packages/sdk/src/agent/application/steer-agent.ts#persistAgentSteerV1`。无 public export。

**输入 / 输出：** store + runRef + command + facts → `{ queue, receipt, runRef, storeRevision }`。

**稳定错误：** `STEER_INPUT_INVALID`、`STEER_TOO_LARGE`、`STEER_QUEUE_FULL`、`STEER_QUEUE_EMPTY`、`RUN_NOT_RUNNING`、`TURN_NOT_ACTIVE`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。

**版本：** `1`。loop / public / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不写 Run。无 `Date`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/steer-ledger.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/steer-queue.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/start-agent.test.ts
git diff --check -- packages/sdk/src/agent/application/steer-agent.ts packages/sdk/test/fixtures/item-08/steer-ledger.v1.json packages/sdk/test/item-08/p0/steer-ledger.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 / exhausted 写 0。不自动 loop。

## 9. 开工顺序

页首已 `ready / done`。009 / 004 整页保持 blocked。
