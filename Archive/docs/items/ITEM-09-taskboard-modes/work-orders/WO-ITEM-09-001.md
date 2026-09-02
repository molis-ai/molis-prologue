# WO-ITEM-09-001 Board DAG reducer

> 本页是 `ACT-ITEM-09-001` 的 accepted 父页投影。实际产品由 [`WO-ITEM-09-001-D`](./WO-ITEM-09-001-D.md) 交付；不得在本页重做 reducer，也不得把 persist、Board service、query、journal 或 public facade 放回 ACT-001。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-001` / `CTR-ITEM-09-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `ACCEPT`；继承 001-D final review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `M4` |
| 迁移分类 | `借鉴` Adeptify TaskBoard DAG；vendor copy=`0` |

## 1. 功能与目标

**ACT-001 已关闭。** `reduceBoardDagV1` 接受 closed DAG fact，确定性完成 cycle、readiness、三种 dependency failure policy 传播与 Board terminal 折叠，并调用已验收的 `classifyBoardFailurePolicyV1`。

稳定错误仅为 `FAILURE_POLICY_INVALID`、`BOARD_CYCLE`、`DEPENDENCY_INVALID`。明确非目标：Board/Node identity mint、AtomicStore、expected revision、idempotency ledger、node-page cursor、canonical event append/subscribe、Plan ingestion、Goal、Exit Plan、public facade。

## 2. 必要背景与系统边界

此前父页把 persist / Board service / journal 同时写成 001 与 002 leftover，造成 owner 漂移。当前唯一裁决是：

- ACT-001 只拥有 pure Domain reducer；I/O、Store、Clock、cursor、event、public export 均为 0。
- ACT-002 唯一拥有 Board authoritative snapshot/codec、CAS/idempotency、command/query service 与 Board event 生产/订阅组合。
- ITEM-04 继续唯一拥有 canonical event sequence/cursor/writer/subscriber；ITEM-08 继续唯一拥有 Run root。

001-A～D 历史页中的“不得把 001 整页标 ready”是切片执行时的防抢跑护栏；本父页在 001-D accepted 后同步最终状态，不改变任何切片代码或验收事实。

## 3. 架构位置与调用链

```text
closed { failurePolicy, nodes, dependencies }
→ classifyBoardFailurePolicyV1
→ validate unique nodes / closed edges / acyclic graph
→ propagate readiness and terminal dependency outcomes
→ freeze { failurePolicy, boardState, nodes }
```

产品位于 `packages/sdk/src/taskboard/domain/dag-reduce.ts`，只同域消费 `packages/sdk/src/taskboard/domain/failure-policy.ts`。无 public facade、Port、Promise 或外部副作用。

## 4. 技术逻辑

校验 closed root、node/edge identity、悬空/重复边和 cycle 后，按 `fail-dependents | cancel-dependents | block-dependents` 传播尚未终态节点，再计算 readiness 与 Board terminal state。输出保持输入 node 顺序并递归冻结。

running-node cancel request 仍由 ITEM-08 处理；reducer 只保留 running fact，不伪称已撤销外部副作用。后继 002 必须消费本 reducer，不复制 DAG 或政策分类。

## 5. Contract

### CTR-ITEM-09-013

**Surface：** `packages/sdk/src/taskboard/domain/dag-reduce.ts#reduceBoardDagV1`。无 public export。无 Port。

**输入 / 输出：** closed `{ failurePolicy, nodes, dependencies }` → frozen `{ failurePolicy, boardState, nodes }` 或 `{ status:"error", code }`。

**稳定错误：** `FAILURE_POLICY_INVALID`、`BOARD_CYCLE`、`DEPENDENCY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-012`。后继 [`WO-ITEM-09-002`](./WO-ITEM-09-002.md) service。

**版本：** `1`。persist、running cancel Port、ExactRef、Store 或 public surface 进入本 Contract 为 breaking。

## 6. 行为与边界

每个输入结果唯一；无 durable state、并发竞争、Host、Clock、secret 或网络。`cancel-dependents` 遇到 running node 保持 `running`，不是漏实现，而是 ITEM-08 副作用边界。

允许产品与测试 owner 仅为 `packages/sdk/src/taskboard/domain/dag-reduce.ts`、`packages/sdk/test/fixtures/item-09/dag-reduce.v1.json`、`packages/sdk/test/item-09/p0/dag-reduce.test.ts`。persist/service/query/event 均只归 002。

## 7. 验收

001-D 已记录并通过：focused 15/15，001-A/B/C 回归 24/24，isolated TypeScript 0，`ARCHITECTURE_VALID`；独立复核 `ACCEPT`。fixture 为 `FX-ITEM-09-012`。

- [x] pure reducer 的输入、输出、错误、状态传播和非目标已冻结
- [x] 001-D 产品与 fixture/test 已完成并通过独立复核
- [x] persist / service / query / event owner 已从 ACT-001 移除并唯一归 ACT-002
- [x] 无新微 WO、无第二 Store/journal、无 public/Host 越界

## 8. 失败与恢复

非法闭集或图返回稳定错误且没有部分输出；纯函数没有 crash recovery 或持久化恢复。若后续发现 reducer Contract、failure-policy 字面、running cancel 边或 terminal 折叠需要变化，重新打开 scoped design/review，不在 ACT-002 内补偿。

## 9. 开工顺序

本 WO 已 `done/accepted`，没有新的实现开工项。后继只按 [`WO-ITEM-09-002`](./WO-ITEM-09-002.md) 的 blocker/exit 推进；不得借本页改 ITEM-04/08/11、roadmap 或产品代码。
