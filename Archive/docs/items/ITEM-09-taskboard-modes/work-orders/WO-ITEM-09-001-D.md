# WO-ITEM-09-001-D Board DAG reducer domain（cycle / readiness / terminal propagation）

> 本页是 ACT-ITEM-09-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-09-013、合同 §3、已验收 [`001-A`](./WO-ITEM-09-001-A.md) `classifyBoardFailurePolicyV1`。这是一份可独立观察的 **Domain reducer**：闭图 in → 冻结 node/board 状态或稳定错误。**不是** 001-A/B/C 那种 classify 微切片。**不得把 001 / 002 / 10-002 / 08-004 整页标 ready。** 不得实现 persist、Board service、journal、Exit Plan、Goal、public facade、loop、Tool dispatch、Host。不得发明 HMAC / queryDigest / `AtomicStore.list`。不得占用 `FX-ITEM-09-001` 整页矩阵或 `009`/`010`/`011`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-001` 切片 `09-001-D` / `CTR-ITEM-09-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`（复核 P2 边去重改为成对 Set 后定点回归）；focused 15/15 + 001-A/B/C 24/24；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `reduceBoardDagV1`：cycle、readiness、三政策 terminal 传播、Board 折叠。**不覆盖** persist/CAS、running-node cancel、Goal、Exit Plan、001 整页 |
| 已完成前置 | `WO-ITEM-09-001-A` / `001-B` / `001-C` `done/accepted`。本刀**必须调用** `classifyBoardFailurePolicyV1`；不重写三字面分类体；不调用 001-B/C |
| 直接后继 | 后继 002 service 才接 journal/CAS。001 / 002 整页仍 blocked。不得把它们标 ready。不要冻 FX-ITEM-09-001 44 案 |
| 迁移分类 | `借鉴` Adeptify TaskBoard DAG（acyclic DFS + 依赖就绪 + 传递终态）；vendor copy=`0`；禁止抄 CodePilot |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-A `classifyBoardFailurePolicyV1` 三字面 | **closed**（本刀调用，不复制） |
| `02` persist / CAS / journal / ITEM-04 | **out of scope** |
| `03` running-node cancel / ITEM-08 Host | **out of scope**（未开始节点仍按 cancel-dependents 分类） |
| `04` 001 / 002 / 10-002 / 08-004 整页；Goal；Exit Plan | **out of scope** |

本页关闭 ACT-001 leftover 的 **Domain reducer 半边**。persist / service 仍开。不把 001 整页标 ready。不新建 `001-E` / `001-F`。

## 1. 功能与目标

给 Board 一条同步 Domain reduce：closed `{ failurePolicy, nodes, dependencies }` → 冻结 `{ failurePolicy, boardState, nodes }` 或稳定错误。不写 Store，不算 digest，不读 `Date`，不 import `session/**` / `host/**`。

- 根闭集恰好三键：`failurePolicy`、`nodes`、`dependencies`
- 三键齐全后，**只**把 `{ failurePolicy }` 交给 `classifyBoardFailurePolicyV1`；非法字面 → `FAILURE_POLICY_INVALID`。缺 `failurePolicy` 键 → `DEPENDENCY_INVALID`。禁止把整图丢给 001-A（001-A 闭集不含 `nodes`）
- `nodes`：`Array.prototype`、dense、数据描述符；长度 `0..32`；成员闭集 `{ id, state, optional }`
- `id`：非空 string，长度 `1..64`；重复 id → `DEPENDENCY_INVALID`
- `state`：合同 `NodeState` 十一字面之一
- `optional`：boolean（不是 `0`/`1`）
- `dependencies`：同上数组规则；长度 `0..64`；成员闭集 `{ from, to }`；`from` 是前置，`to` 是依赖方（边 `A→B` 表示 B 依赖 A）
- 自边 `from===to`、长度≥2 的环 → `BOARD_CYCLE`（整图失败，零状态写出）
- 悬空 `from`/`to`、重复边、坏形状、根 extra-key / accessor / 非 `Object.prototype` → `DEPENDENCY_INVALID`
- 成功输出按输入 node 序；递归 freeze。policy 写入的节点才带 `reason`

`parent允许`：本刀 **无** `parentId`。全部节点当 Board-root，parent 门恒真。不生产 `waiting-children`。父子树留给 002 ingest，不另开字母切片。

### 1.1 非目标

persist / CAS / journal / revision / ExactRef；Board service / public facade；running 节点的 cancel request（ITEM-08；本刀不得发明 cancel-port 或调 Host）；Goal；Exit Plan；FX-ITEM-09-001 整页矩阵；`board.ts` / `node.ts` / `dependency.ts` / `snapshot.ts`（这些文件不存在，禁止假装已有）。

## 2. 必要背景与系统边界

合同 §3 已写死 readiness、环/自边/悬空/重复 identity 整 mutation 失败、三政策传播、Board 终态。001-A 只分类字面，不跑图。Adeptify `runner-graph`/`runner-state` 可借鉴 DFS 与“依赖全成功才 ready”，但 Adeptify 无三政策、就地 mutate、读 `Date`；Prologue 必须纯函数 + 冻结输出。plan.md 写过 `src/agent/taskboard/domain/`；架构 `classifyPath` 只认 `src/{module}/domain/`，且 001-A 已落在 `src/taskboard/domain/`。本刀冻 **`packages/sdk/src/taskboard/domain/dag-reduce.ts`**，同域 import 001-A。不得改 plan.md。`src/agent/taskboard/domain/` 会被标成 `other`，不能当 Domain 门。

## 3. 架构位置与调用链

```text
reduceBoardDagV1({ failurePolicy, nodes, dependencies })
→ 根闭集三键
→ classifyBoardFailurePolicyV1({ failurePolicy })
→ 校验 node/边、自边/环/悬空/重复
→ 政策传播（未开始 / 尚未 terminal）
→ 剩余未开始节点 readiness
→ 按政策折叠 boardState
→ freeze 或 { status:"error", code }
```

无 public facade。无 Promise。无 `Date`。无 Port。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/taskboard/domain/dag-reduce.ts
packages/sdk/test/item-09/p0/dag-reduce.test.ts
packages/sdk/test/fixtures/item-09/dag-reduce.v1.json
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001-D.md
```

禁止改 001 / 002 / 10-002 / 08-004 页首为 ready。禁止改 `failure-policy.ts` 产品体。禁止占用 `FX-ITEM-09-001`～`011`。禁止新建 `001-E`/`001-F`。禁止改 plan.md / roadmap.md。数字字面不得下划线。

### 4.2 API

```ts
export function reduceBoardDagV1(input: unknown): BoardDagReduceResultV1
```

成功 `{ status:"ok", value:{ failurePolicy, boardState, nodes } }`。失败 `{ status:"error", code }`，code 仅三选一：`FAILURE_POLICY_INVALID` | `BOARD_CYCLE` | `DEPENDENCY_INVALID`。不抛。不发 `NODE_TRANSITION_INVALID`。

未开始 = `created` | `waiting-dependencies` | `ready` | `blocked`。进行中 = `running` | `waiting-children` | `waiting-user`。终态 = `succeeded` | `failed` | `cancelled`。传递 dependent = 沿 `from→to` 从故障种子可达、不含种子自身。

政策（种子 = `failed`，cancel/block 另含输入 `cancelled`）：

1. `fail-dependents`：尚未终态的传递 dependent → `failed` + `reason:"upstream-failed"`（含进行中；本刀改状态，不发 Host cancel）
2. `cancel-dependents`：未开始的传递 dependent → `cancelled` + `reason:"upstream-cancelled"`。进行中 **保持原状态**，输出不得出现 cancel-port / Host 字段
3. `block-dependents`：未开始的传递 dependent → `blocked`（无 reason）。进行中保持原状态

然后只对「本轮未被政策改写」的未开始节点做 readiness：每个 `from` 前置均为 `succeeded` → `ready`，否则 `waiting-dependencies`。已终态 / 进行中 / 本轮政策改写的节点不重算。兄弟节点无边则不动。

Board 折叠（节点已定）：

1. 任节点进行中 → `running`
2. 否则政策为 `block-dependents` 且任节点 `blocked` → `blocked`（即使种子 `failed`）
3. 否则任非可选 `failed` → `failed`
4. 否则全部非可选 `succeeded` → `succeeded`（可选失败不挡；空图视为成功）
5. 否则全部非可选 ∈ `{succeeded, cancelled}` 且至少一个 `cancelled` → `cancelled`
6. 否则任节点 `ready` → `waiting`
7. 否则 `created`

输出 node 无 reason 时键恰好 `id,state,optional`；有 reason 时恰好 `id,state,optional,reason`。`reason` 仅 `upstream-failed` | `upstream-cancelled`。

## 5. Contract

### CTR-ITEM-09-013

**Surface：** `packages/sdk/src/taskboard/domain/dag-reduce.ts#reduceBoardDagV1`。无 public export。无 Port。

**输入 / 输出：** closed `{ failurePolicy, nodes, dependencies }` → frozen `{ failurePolicy, boardState, nodes }` 或 `{ status:"error", code }`。

**稳定错误：** `FAILURE_POLICY_INVALID`（只来自 001-A）、`BOARD_CYCLE`、`DEPENDENCY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-012`。后继 002 service。不得当 persist / 001 整页已通。Memory ≠ Host。

**版本：** `1`。把 persist / running cancel-port / ExactRef / FX-ITEM-09-001 整页 / 标 001 或 002 整页 ready 放进本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、CAS、secret、网络。并发：纯函数。无 durable 状态。JSON 无 prompt/path/secret。running 节点在 `cancel-dependents` 下保持 `running` 不是漏实现，是 ITEM-08 边界。

## 7. 验收

`dag-reduce.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-012",contractVersion:1,cases:[...]}`。独立手写 expected；禁止 import 被测模块生成 oracle。至少：

| id | expected |
|---|---|
| `linear-ready` | A `succeeded` → B、B `created` → B 变 `ready`；`boardState=waiting` |
| `cycle` | A→B→A → `BOARD_CYCLE` |
| `self-edge` | A→A → `BOARD_CYCLE` |
| `dangling` | 边指向缺失 id → `DEPENDENCY_INVALID` |
| `duplicate-id` | 两节点同一 `id` → `DEPENDENCY_INVALID` |
| `fail-dependents` | A `failed`，B 依赖 A，C 依赖 B，D 无边 → B/C `failed`+`upstream-failed`，D 不动；`boardState=failed` |
| `block-dependents` | 同上 A `failed` → B/C `blocked`；`boardState=blocked` |
| `cancel-dependents` | 同上 A `failed`、B/C 未开始 → B/C `cancelled`+`upstream-cancelled`；`boardState=failed` |
| `unknown-policy` | 合法图 + `skip-dependents` → `FAILURE_POLICY_INVALID` |
| `extra-key` | 根带 `grant` → `DEPENDENCY_INVALID` |

测试另证（不必进 JSON）：根 accessor；`nodes[0].id` accessor；`cancel-dependents` 且 B `running` → B 仍 `running`、`boardState=running`、源码无 cancel-port。源码必须含 `reduceBoardDagV1` 与 `classifyBoardFailurePolicyV1`。不得含 `AtomicStore` / `HMAC` / `queryDigest` / `new Date` / `from "../../session` / `from "../../host`。

```bash
cd /Users/yijunwang/code/prologue
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/dag-reduce.test.ts packages/sdk/test/item-09/p0/failure-policy.test.ts packages/sdk/test/item-09/p0/query-limit.test.ts packages/sdk/test/item-09/p0/execution-mode.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/dag-reduce.ts packages/sdk/src/taskboard/domain/failure-policy.ts packages/sdk/test/item-09/p0/dag-reduce.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/taskboard/domain/dag-reduce.ts packages/sdk/test/item-09/p0/dag-reduce.test.ts packages/sdk/test/fixtures/item-09/dag-reduce.v1.json
```

### Definition of Done

- [x] linear-ready / 三政策传播 / cycle / self-edge / dangling / duplicate / extra-key / accessor / unknown-policy 符合上表
- [x] 调用 001-A；不改 `failure-policy.ts`；running cancel = 0
- [x] 001 / 002 / 10-002 / 08-004 整页仍 `incomplete/blocked`
- [x] review Blocker/P1=`0`

## 8. 失败与恢复

需要 persist、HMAC、running cancel-port、标 001 / 002 整页 ready、占用 `FX-ITEM-09-001`、或新建 `001-E` 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready / ready`。001 / 002 整页仍 blocked。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 / 002 页首。不得 commit。
