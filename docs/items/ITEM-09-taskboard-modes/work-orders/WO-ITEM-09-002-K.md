# WO-ITEM-09-002-K Board listNodes states filter Domain（LIMIT_INVALID，无 persist / cursor）

> 本页是 ACT-ITEM-09-002 的 **002-K** 唯一开工入口。实现者只读本页、CTR-ITEM-09-025、CTR-002 `LIMIT_INVALID`、合同 `NodeState` 十一字面、已验收 [`001-D`](./WO-ITEM-09-001-D.md) leftover `state` 字面。这是一份可独立观察的 **Domain** 切片：闭集 `{ states }` → 冻结 unique NodeState 数组或 `LIMIT_INVALID`。**不是** persist / journal。**不是** afterCursor。**不是** fingerprint。**不是** classify 微 WO。**不是** ingest。**不得把 001 / 002 整页标 ready。** 不得改 001-B / 001-D / 002-A～J / 003-A 产品函数体。不得占用 `FX-ITEM-09-001`～`023`。字母是 **`K`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-K` / `CTR-ITEM-09-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-B 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateBoardNodeStatesFilterV1`。**不覆盖** afterCursor、limit、boardRef、Store、002 整页 |
| 已完成前置 | `WO-ITEM-09-003-A` `done/accepted`。本刀不调用 003-A / 001-D / 001-B |
| 直接后继 | leftover listNodes 002-K+boardRef 信封已由 [`WO-ITEM-09-002-L`](./WO-ITEM-09-002-L.md) 领取。extra `boardRef` 仍为本刀 extra。leftover limit / afterCursor / persist 仍开。001 / 002 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-002 `LIMIT_INVALID` + 合同 / 001-D `NodeState` 十一字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `NodeState` 十一字面 + CTR-002 `LIMIT_INVALID` | **closed** |
| `02` persist / journal / fingerprint | **out of scope** |
| `03` afterCursor / subscribe / Host token | **out of scope** |
| `04` 001 / 002 整页 | **out of scope** |

本页关闭 002 leftover 的 **listNodes `states` 错误映射半边**。未知字面 / 非 dense / 重复 / extra-key 一律 `LIMIT_INVALID`（query filter bound，与 001-B 同族）。不发明 `STATES_INVALID`。不发 `DEPENDENCY_INVALID`。不把 002 标 ready。

## 1. 功能与目标

给 listNodes 一条同步 Domain 过滤校验：closed `{ states }` → 冻结 unique `NodeState[]` 或稳定错误。不写 Store，不算 digest，不读 `Date`。不读 `afterCursor`。

- 根闭集恰好一键：`states`
- `states`：`Array.prototype`、dense、数据描述符、own keys 仅下标+`length`；长度 `0..11`（合同十一字面 leftover）
- 成员必须是合同 `NodeState` 十一字面之一：`created` / `waiting-dependencies` / `ready` / `running` / `waiting-children` / `waiting-user` / `blocked` / `succeeded` / `failed` / `cancelled`
- 成员必须唯一；重复 identity → `LIMIT_INVALID`
- extra-key / accessor / 非 `Object.prototype` / 非数组 / 非 dense / 未知字面 / `length>11` → `LIMIT_INVALID`
- 空数组合法
- 不发明 `STATES_INVALID` / `NODE_STATE_INVALID`。不发 `CURSOR_INVALID` / `DEPENDENCY_INVALID` / `BOARD_NOT_FOUND`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`
- **禁止**调用 `validateBoardQueryLimitV1` / `reduceBoardDagV1` / `validatePlanGraphSizeV1` / `sha256Digest`

成功 `{ status:"ok", value:{ states } }`，递归 freeze，保持输入序。

### 1.1 非目标

afterCursor codec；limit（001-B 已关）；boardRef get；persist；subscribe；002 整页。

## 2. 必要背景与系统边界

002 leftover 在 002-J 之后仍开 persist / journal / listNodes / subscribe。`ListBoardNodesInput.states` 是可选 query filter。CTR-002 没有 `STATES_INVALID`；query 输入界的已有码是 `LIMIT_INVALID`（001-B leftover）。本刀把 `states` 钉成 query filter bound，不发明新码。afterCursor 仍是 Host token，本刀不解。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
validateBoardNodeStatesFilterV1({ states })
→ 根闭集一键
→ dense unique NodeState 0..11
→ freeze 或 LIMIT_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-K.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/node-states-filter.ts
packages/sdk/test/fixtures/item-09/node-states-filter.v1.json
packages/sdk/test/item-09/p0/node-states-filter.test.ts
```

禁止改 001-B / 001-D / 002-A～J / 003-A 产品函数体。禁止占用 `FX-ITEM-09-001`～`023`。禁止把 001 / 002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `afterCursor` / `fingerprint` / `callback` / `grant` / `limit` / `boardRef` / `latest` / `owner`。

## 5. Contract

### CTR-ITEM-09-025

**Surface：** `packages/sdk/src/taskboard/domain/node-states-filter.ts#validateBoardNodeStatesFilterV1`。无 public export。

**输入 / 输出：** closed `{ states }` → frozen unique `NodeState[]`。

**稳定错误：** `LIMIT_INVALID`。不发 `CURSOR_INVALID` / `DEPENDENCY_INVALID` / `STATES_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-024`。001-B 回归。后继 002 list service。不要冻 002 整页。

**版本：** `1`。Store / afterCursor / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`node-states-filter.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-024",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-empty` | `states=[]` → `ok` |
| `extra-key` | 根 extra → `LIMIT_INVALID` |
| `unknown-state` | `states=["worker"]` → `LIMIT_INVALID` |
| `duplicate-state` | `states=["ready","ready"]` → `LIMIT_INVALID` |
| `too-many` | `length=12` → `LIMIT_INVALID` |

另证：数组 extra own key 在 focused 测为 `LIMIT_INVALID`；源码不含 `validateBoardQueryLimitV1` / `reduceBoardDagV1` / `validatePlanGraphSizeV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。001-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/node-states-filter.test.ts packages/sdk/test/item-09/p0/query-limit.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/node-states-filter.ts packages/sdk/test/item-09/p0/node-states-filter.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/node-states-filter.ts packages/sdk/test/fixtures/item-09/node-states-filter.v1.json packages/sdk/test/item-09/p0/node-states-filter.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不发明 `STATES_INVALID`
- [x] 空数组合法；未知 / 重复 / extra / length=12 为 `LIMIT_INVALID`
- [x] 不改 001-B / 001-D / 002-A～J 产品；001 / 002 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / afterCursor / 发明 `STATES_INVALID`，或把 001 / 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 整页保持 blocked。
