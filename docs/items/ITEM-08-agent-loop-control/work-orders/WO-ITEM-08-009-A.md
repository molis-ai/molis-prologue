# WO-ITEM-08-009-A Steer queue domain（enqueue/consume，无 persist / loop）

> 本页是 ACT-ITEM-08-009 的 **009-A** 唯一开工入口。实现者只读本页、CTR-ITEM-08-013、001 `applySteer` 资格规则，以及 CTR-ITEM-08-007 错误码。不得从 009 整页 persist、004 loop 或 public `steer()` 补猜 journal。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-009` 切片 `08-009-A` / `CTR-ITEM-08-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `transitionSteerQueueV1`：enqueue / consume。**不覆盖** persist、loop、public |
| 已完成前置 | `WO-ITEM-08-001` `done/accepted`（steer-eligible：running + receiving/awaiting-tools） |
| 直接后继 | [`WO-ITEM-08-009-B`](./WO-ITEM-08-009-B.md) 已冻 `ready/ready`。009 整页 / 004 仍 blocked。不得把 08-004 / 08-009 整页 / 10-002 / 12-005 / 13-004 标 ready |
| 迁移分类 | `全新实现` 队列 reducer；资格规则借鉴 001；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001 steer-eligible 规则 | **closed** |
| `02` 009 persist / ITEM-04 journal | **out of scope** |
| `03` 004 loop / safe-boundary 调度 | **out of scope** |
| `04` public `runtime.agent.steer` | **out of scope** |

**最终验收：`ACCEPT`。** focused 11/11；001 回归 50/50；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。004 / 009 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 persist / loop / public / raw message。不得把 009 / 004 整页标 ready。enqueue 不写正文；consume 弹出最小 ordinal。

## 1. 功能与目标

给脚本 Turn 一条同步 Domain 队列：closed `{ queue, command, facts }` → 下一 queue 或稳定错误。不存 raw message，只存 `size` + `fingerprint`。

- `enqueue`：资格通过且未满则追加 ordinal；同 key 同 fingerprint replay 原 queue。
- `consume`：弹出最小 ordinal 的 queued 项，标为 consumed 结果（返回该项，queue 去掉它）。
- 不新建 Turn，不改 Run/Turn 产品文件。

### 1.1 非目标

`steer-agent.ts` persist；004 loop 消费边界；改 001 `lifecycle.ts`；public facade；raw `message` 正文。

## 2. 必要背景与系统边界

001 已规定：仅 `running` 且 active Turn 为 `receiving` / `awaiting-tools` 才 steer-eligible。本刀把资格做成 facts，队列本身是独立 Domain 对象。ITEM-04 仍是 sequence owner；本页不写 sequence。

## 3. 架构位置与调用链

```text
transitionSteerQueueV1({ queue, command, facts })
→ decode closed queue / command / facts
→ enqueue | consume
→ frozen { queue, receipt? } 或稳定错误
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

001 `applySteer` 资格（running + receiving/awaiting-tools）。禁止改 `lifecycle.ts`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-009.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-009-A.md
packages/sdk/src/agent/domain/steer.ts
packages/sdk/test/fixtures/item-08/steer-queue.v1.json
packages/sdk/test/item-08/p0/steer-queue.test.ts
```

禁止改 001/002/003/005-A/006-A/007-A 产品文件、004/009 整页页首。

常量：`MAX_STEER_BYTES=65536`，`MAX_STEER_QUEUE=8`。

queue 闭集：`schemaVersion=1`、`items`（数组）。

item 闭集：`ordinal`（从 1 起的正整数）、`idempotencyKey`（domain id）、`size`（非负整数，禁 `-0`）、`fingerprint`（`sha256:` + 64 hex）。

command：

- `enqueue`：`kind` + `idempotencyKey` + `size` + `fingerprint`
- `consume`：`kind`

facts 闭集：`runState`（001 Run state）、`turnState`（001 Turn state）。enqueue/consume 都要带。

资格：`runState=running` 且 `turnState∈{receiving,awaiting-tools}`，否则 `RUN_NOT_RUNNING` / `TURN_NOT_ACTIVE`（与 001 一致）。

`size > 65536` → `STEER_TOO_LARGE`。队列已有 8 项且非 replay → `STEER_QUEUE_FULL`。同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`。同 key 同 fingerprint → replay，写 0。`consume` 空队列 → `STEER_QUEUE_EMPTY`。extra-key / 缺字段 / `message`/`text`/`prompt` 键 → `STEER_INPUT_INVALID`。

enqueue 成功 `accounting` 不需要；receipt：`{ ordinal, state:"queued" }`；consume receipt：`{ ordinal, state:"consumed" }`。

## 5. Contract

### CTR-ITEM-08-013

**Surface：** `packages/sdk/src/agent/domain/steer.ts#transitionSteerQueueV1`。无 public export。

**输入 / 输出：** closed `{ queue, command, facts }` → frozen `{ status:"ok", value:{ queue, receipt } }` 或 `{ status:"error", code }`。

**稳定错误：** `STEER_INPUT_INVALID`、`STEER_TOO_LARGE`、`STEER_QUEUE_FULL`、`STEER_QUEUE_EMPTY`、`IDEMPOTENCY_CONFLICT`、`RUN_NOT_RUNNING`、`TURN_NOT_ACTIVE`。

**Mock / 消费方：** focused `FX-ITEM-08-012`。后继 009 persist。Memory ≠ Host。

**版本：** `1`。把 persist / loop / public / raw message 放进本切片，或把 009/004 整页标 ready，均须 review。

## 6. 行为与边界

每命令结果唯一。N/A：Store、journal、loop、Host。无 `Date`。不新建 Turn。

## 7. 验收

`steer-queue.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-012",contractVersion:1,cases:[...]}`。至少：enqueue 成功、same-key replay、异 fingerprint 冲突、size 超限、queue 满、run 非 running、forbidden `message` 键。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/steer-queue.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-transitions.test.ts
git diff --check -- packages/sdk/src/agent/domain/steer.ts packages/sdk/test/fixtures/item-08/steer-queue.v1.json packages/sdk/test/item-08/p0/steer-queue.test.ts
```

DoD：仅本切片；persist/loop/public=0；004/009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist、loop 或把 009/004 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 004/009 整页页首。
