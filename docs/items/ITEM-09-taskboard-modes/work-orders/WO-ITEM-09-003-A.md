# WO-ITEM-09-003-A Plan graph size Domain（PLAN_TOO_LARGE 量纲）

> 本页是 ACT-ITEM-09-003 的 **003-A** 唯一开工入口。实现者只读本页、CTR-ITEM-09-024、CTR-003 的 `PLAN_TOO_LARGE`、已验收 [`001-D`](./WO-ITEM-09-001-D.md) leftover 数组上界。这是一份可独立观察的 **Domain** 切片：闭集 `{ nodes, dependencies }` 只验 **个数** → 冻结计数或 `PLAN_TOO_LARGE` / `PLAN_INVALID`。**不是** ingest 整命令。**不是** persist。**不是** fingerprint。**不是** 002-D 再包一层。**不是** classify 微 WO。**不得把 003 / 002 / 001 整页标 ready。** 不得改 001-D / 002-A～J 产品函数体。不得占用 `FX-ITEM-09-001`～`022`。字母是 **`A`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-A` / `CTR-ITEM-09-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-D 15/15；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanGraphSizeV1`。**不覆盖** draft 成员、ingest 整信封、Store、001-D、003 整页 |
| 已完成前置 | `WO-ITEM-09-002-J` `done/accepted`。本刀不调用 002-D / 001-D |
| 直接后继 | [`WO-ITEM-09-003-B`](./WO-ITEM-09-003-B.md) 已验收 graph 成员解码。leftover ingest 整命令 / persist / Policy 仍开。003 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-003 `PLAN_TOO_LARGE` + 001-D leftover `nodes 0..32` / `deps 0..64`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-003 `PLAN_TOO_LARGE` + 001-D 数组上界 | **closed**（本刀钉量纲） |
| `02` persist / journal / fingerprint | **out of scope** |
| `03` 002-B/C 成员 draft / 001-D 成图 / Policy | **out of scope** |
| `04` 003 / 002 / 001 整页 | **out of scope** |

本页关闭 003 leftover 的 **graph 个数量纲半边**：`PLAN_TOO_LARGE` = `nodes.length > 32` 或 `dependencies.length > 64`（001-D leftover，不发明第二墙上界）。不把 003 标 ready。不验成员是不是 TaskNodeDraft。

## 1. 功能与目标

给 ingest 一条同步 Domain 个数门：closed `{ nodes, dependencies }` → 冻结 `{ nodeCount, dependencyCount }` 或稳定错误。不写 Store，不算 digest，不读 `Date`。不调用 002-D（002-D 把超长数组折成 `DEPENDENCY_INVALID`，CTR-003 没有这码）。

- 根闭集恰好两键：`nodes`、`dependencies`
- 两键都必须是 `Array.prototype`、dense、数据描述符、own keys 仅下标+`length`
- `nodes.length` 范围 leftover 钉：`0..32`。`>32` → `PLAN_TOO_LARGE`
- `dependencies.length` 范围 leftover 钉：`0..64`。`>64` → `PLAN_TOO_LARGE`
- 空数组合法（个数 0 不是太大；零图 persist 仍归 003 整页）
- 成员值 **不读**：本刀不解 draft / 边文法。后继 ingest 才调 002-B/C
- extra-key / accessor / 非 `Object.prototype` / 非数组 / 非 dense → `PLAN_INVALID`
- 不发明 `PLAN_SIZE_INVALID`。不发 `DEPENDENCY_INVALID` / `BOARD_CYCLE` / `PLAN_POLICY_DENIED`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`
- **禁止**调用 `reduceBoardDagV1` / `prepareBoardAddNodesV1` / `validateTaskNodeDraftV1` / `sha256Digest`

成功 `{ status:"ok", value:{ nodeCount, dependencyCount } }`，递归 freeze。`nodeCount` / `dependencyCount` 是 `length`，非 `-0`。

### 1.1 非目标

ingest 整命令（runRef / planHash / budget / Policy）；成员 draft；001-D 成图；persist；003 整页。

## 2. 必要背景与系统边界

CTR-003 有 `PLAN_TOO_LARGE` 但没钉量纲。001-D leftover 已经钉死 Board 图 `nodes 0..32`、`dependencies 0..64`。ingest 与 add-nodes 共用同一图上界，不另发明 33 / 正文字节 / 预算墙。002-D 超长走 `DEPENDENCY_INVALID`，所以本刀必须自己量 length，禁止把 oversized 交给 002-D。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
validatePlanGraphSizeV1({ nodes, dependencies })
→ 根闭集两键
→ dense 数组
→ length>32 或 >64 → PLAN_TOO_LARGE
→ 否则 freeze { nodeCount, dependencyCount }
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/plan-graph-size.ts
packages/sdk/test/fixtures/item-09/plan-graph-size.v1.json
packages/sdk/test/item-09/p0/plan-graph-size.test.ts
```

禁止改 001-D / 002-A～J 产品函数体。禁止占用 `FX-ITEM-09-001`～`022`。禁止把 003 / 002 / 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `latest` / `owner` / `runRef` / `planHash` / `budget` / `failurePolicy`。

## 5. Contract

### CTR-ITEM-09-024

**Surface：** `packages/sdk/src/taskboard/domain/plan-graph-size.ts#validatePlanGraphSizeV1`。无 public export。

**输入 / 输出：** closed `{ nodes, dependencies }` → frozen `{ nodeCount, dependencyCount }`。

**稳定错误：** `PLAN_TOO_LARGE`、`PLAN_INVALID`。不发 `DEPENDENCY_INVALID` / `BOARD_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-09-023`。001-D 回归。后继 003 ingest。不要冻 003 整页。

**版本：** `1`。Store / 成员 draft / Policy / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`plan-graph-size.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-023",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | 1 个 node、0 条边 → `ok`，`nodeCount=1` `dependencyCount=0` |
| `extra-key` | 根 extra → `PLAN_INVALID` |
| `too-many-nodes` | `nodes.length=33` → `PLAN_TOO_LARGE` |
| `too-many-deps` | `dependencies.length=65` → `PLAN_TOO_LARGE` |
| `nodes-not-array` | `nodes={}` → `PLAN_INVALID` |

另证：数组 extra own key 在 focused 测为 `PLAN_INVALID`（不是 TOO_LARGE）；源码不含 `reduceBoardDagV1` / `prepareBoardAddNodesV1` / `validateTaskNodeDraftV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。001-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-graph-size.test.ts packages/sdk/test/item-09/p0/dag-reduce.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/plan-graph-size.ts packages/sdk/test/item-09/p0/plan-graph-size.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/plan-graph-size.ts packages/sdk/test/fixtures/item-09/plan-graph-size.v1.json packages/sdk/test/item-09/p0/plan-graph-size.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不验成员 draft
- [x] 1 node 合法；33 nodes / 65 deps 为 `PLAN_TOO_LARGE`；非数组为 `PLAN_INVALID`
- [x] 不改 001-D / 002 产品；003 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / 成员 draft / Policy / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003 整页保持 blocked。
