# WO-ITEM-08-005-A Control persist（stop/pause/resume，无 loop / retry）

> 本页是 ACT-ITEM-08-005 的 **005-A** 唯一开工入口。实现者只读本页、CTR-ITEM-08-010、以及已验收 001 `transitionAgentV1` 与 002 `AGENT_RUN_STORE_CODEC`。不得从 004 loop、005 整页 retry 或 public facade 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-005` 切片 `08-005-A` / `CTR-ITEM-08-010` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | persist `stop` / `pause` / `resume`；每状态结果唯一。**不覆盖** retry、loop、steer、public |
| 已完成前置 | `WO-ITEM-08-001` / `002` / `003` `done/accepted` |
| 直接后继 | 005 整页 / 004 仍 blocked。不得把 08-004 / 10-002 / 12-005 / 13-004 标 ready |
| 迁移分类 | `借鉴` 001 reducer + 002 store；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001 transition / 002 codec | **closed** |
| `02` 004 loop | **out of scope** |
| `03` retry / failed-turn | **out of scope** |
| `04` public facade | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001 回归 `run-transitions` 50/50；002/003 回归 37/37；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。004 / 005 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 retry / loop / public。不得把 004 / 005 整页标 ready。same-key replay 返回 durable after-state（`state` + `runRevision`）；`previousState` 在 replay 上等于当前 state，因为 002 record 不存 prior state。§7 的 001 回归文件是 `run-transitions.test.ts`（仓库内无 `lifecycle.test.ts`）。

## 1. 功能与目标

给已 persist 的 Run 一条 `controlAgentRunV1`：读 002 同行 → `transitionAgentV1` → 同一 codec CAS。调用方得到 closed control receipt：`previousState` / `state` / `runRevision`。

### 1.1 非目标

retry；004 loop / Model / Tool；steer；public `runtime.agent`；改 001/002/003 产品文件。

## 2. 必要背景与系统边界

001 已有 stop/pause/resume reducer。003 已 persist running/continue。本刀只把这三条控制命令落到同一 store。004 loop 不是本切片前置。

## 3. 架构位置与调用链

```text
controlAgentRunV1({ store, clock, owner, command })
→ get AGENT_RUN_STORE_CODEC
→ transitionAgentV1({ record, command: stop|pause|resume })
→ CAS commit 同 codec
```

### 3.1 只读 accepted source

001 `transitionAgentV1`；002 `AGENT_RUN_STORE_CODEC` / start persist 形状。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-005.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-005-A.md
packages/sdk/src/agent/application/control-agent.ts
packages/sdk/test/fixtures/item-08/agent-control.v1.json
packages/sdk/test/item-08/p0/agent-control.test.ts
```

禁止改 001/002/003 产品文件、004/005 整页页首。

命令闭集 `stop|pause|resume`。`retry` → `AGENT_INPUT_INVALID`。reducer 拒绝则原码上抛，Store 写 0。same key replay 返回原 receipt。

## 5. Contract

### CTR-ITEM-08-010

**Surface：** `controlAgentRunV1`。无 public export。

**输入 / 输出：** closed `{ store, clock, owner, command }` → frozen control receipt 或稳定错误。

**稳定错误：** `AGENT_INPUT_INVALID`；其余保持 001 码。无新 retry 码。

**Mock / 消费方：** focused test 接 002 store。后继 005 retry。Memory ≠ Host。

**版本：** `1` / `FX-ITEM-08-009`。把 retry/loop/004 放进本切片，或把 005/004 整页标 ready，均须 review。

## 6. 行为与边界

每状态结果唯一，由 001 reducer 决定。N/A：loop、Tool、Model。无 `Date`。

## 7. 验收

`agent-control.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-009",contractVersion:1,cases:[...]}`。至少：running→pause、paused→resume、running→stop、prepared 上 pause 的 001 结果、retry 拒绝、extra-key、same-key replay。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/agent-control.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-transitions.test.ts
git diff --check -- packages/sdk/src/agent/application/control-agent.ts packages/sdk/test/fixtures/item-08/agent-control.v1.json packages/sdk/test/item-08/p0/agent-control.test.ts
```

DoD：仅本切片；retry/loop=0；004/005 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 retry、loop，或把 004/005 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 service + fixture + focused test。
3. 跑 §7。
4. 不得改 004/005 整页页首。
