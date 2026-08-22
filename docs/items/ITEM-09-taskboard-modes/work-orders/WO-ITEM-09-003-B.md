# WO-ITEM-09-003-B Plan graph drafts Domain（无 ingest 整命令 / 无 persist）

> 本页是 ACT-ITEM-09-003 的 **003-B** 唯一开工入口。实现者只读本页、CTR-ITEM-09-033、已验收 [`003-A`](./WO-ITEM-09-003-A.md)、[`002-B`](./WO-ITEM-09-002-B.md)、[`002-C`](./WO-ITEM-09-002-C.md)、[`002-D`](./WO-ITEM-09-002-D.md) leftover unique/exists/cycle。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ nodes, dependencies }` → **必须调用** 003-A / 002-B / 002-C。**不是** 002-D 再包一层。**不是** ingest 整命令。**不是** persist。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。** 不得改 001-D / 002-A～K / 003-A 产品函数体。不得占用 `FX-ITEM-09-001`～`031`。字母是 **`B`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-B` / `CTR-ITEM-09-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 003-A 8/8 + 002-B 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanGraphDraftsV1`。**不覆盖** ingest 整信封 / Policy / persist / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-A` `done/accepted`。本刀必须调用 003-A / 002-B / 002-C。不调用 002-D / 001-D |
| 直接后继 | leftover ingest 003-B+runRef 信封已由 [`WO-ITEM-09-003-C`](./WO-ITEM-09-003-C.md) 领取。extra `runRef` 仍为本刀 extra。leftover turnRef / planHash digest / budget / Policy / persist 仍开。003 整页仍 blocked |
| 迁移分类 | `适配复用` 003-A 个数门 + 002-B/C 成员 + 002-D unique/exists/cycle leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A 个数 + 002-B/C 成员 + 002-D unique/exists/cycle | **closed**（本刀 leftover 钉） |
| `02` ingest 整命令 `runRef` / `planHash` / budget / Policy | **out of scope** |
| `03` persist / journal / fingerprint | **out of scope** |
| `04` 003 / 002 / 001 整页 | **out of scope** |

本页关闭 003 leftover 的 **graph 成员解码 Domain** 半边。不把 003 标 ready。ingest 整命令 / Policy / persist 仍开。

## 1. 功能与目标

给 ingest 图一条同步 Domain：closed `{ nodes, dependencies }` → 冻结 draft 图或稳定错误。不 persist，不读 Policy，不调 002-D。

### 1.1 leftover 钉

根闭集恰好两键：`nodes`、`dependencies`。与 003-A 同一信封。

优先级：003-A 个数门 → 每员 002-B → unique `clientNodeKey` → 每员 002-C → exists / 重复边 → cycle。

- **必须**调用 `validatePlanGraphSizeV1(input)`。003-A 错误原样返回（含 `PLAN_TOO_LARGE` / `PLAN_INVALID`）。33 个空对象仍是 `PLAN_TOO_LARGE`，不得先调 002-B
- **必须**对每个 node 成员调用 `validateTaskNodeDraftV1(item)`。传入成员本身，不包 `{ node }`。002-B 错误原样 `DEPENDENCY_INVALID`
- **必须**对每个 dependency 成员调用 `validateDependencyDraftV1(item)`。传入成员本身。002-C 错误原样 `DEPENDENCY_INVALID`
- unique leftover 钉自 002-D：`clientNodeKey` 在 `nodes` 内必须唯一；重复 → `DEPENDENCY_INVALID`
- exists leftover 钉自 002-D：边的 from/to 必须落在本图 node key 集；悬空 → `DEPENDENCY_INVALID`
- 重复边 leftover 钉自 002-D：同一 `(from,to)` 对 → `DEPENDENCY_INVALID`。去重用成对 Set，禁止 NUL 拼接
- cycle leftover 钉自 002-D：client-key 图自边已由 002-C 拒绝。长度≥2 的环 → `BOARD_CYCLE`。算法 leftover 钉 002-D `visiting`/`visited` DFS。**禁止**调用 `reduceBoardDagV1`（空图会折 `succeeded`）。**禁止**调用 `prepareBoardAddNodesV1`（超长会折 `DEPENDENCY_INVALID`）
- extra-key / 非 dense 由 003-A 映射 `PLAN_INVALID`
- 不发明 `PLAN_GRAPH_INVALID`。不发 `PLAN_POLICY_DENIED` / `FAILURE_POLICY_INVALID`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`
- **禁止** `sha256Digest` / `AtomicStore`

成功 `{ status:"ok", value:{ nodes, dependencies } }`，递归 freeze。成员用 002-B/C 的 frozen value，保持输入数组顺序。空图（0 node / 0 dep）合法。

### 1.2 非目标

ingest 整命令；Policy；persist；001-D 成图；003 整页。

## 2. 必要背景与系统边界

003-A 已钉个数门且明文「后继 ingest 才调 002-B/C」。002-D 已钉 unique / exists / 成对 Set / DFS cycle，但 add-nodes 超长走 `DEPENDENCY_INVALID`。本刀独立可观察：超长仍 `PLAN_TOO_LARGE`。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
validatePlanGraphDraftsV1({ nodes, dependencies })
→ validatePlanGraphSizeV1
→ 每员 validateTaskNodeDraftV1
→ unique clientNodeKey
→ 每员 validateDependencyDraftV1
→ exists / 成对 Set
→ DFS cycle
→ freeze 或稳定错误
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
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/plan-graph-drafts.ts
packages/sdk/test/fixtures/item-09/plan-graph-drafts.v1.json
packages/sdk/test/item-09/p0/plan-graph-drafts.test.ts
```

禁止改 001-D / 002-A～K / 003-A 产品函数体。禁止占用 `FX-ITEM-09-001`～`031`。禁止把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `latest` / `owner` / `runRef` / `planHash` / `budget` / `failurePolicy`。

## 5. Contract

### CTR-ITEM-09-033

**Surface：** `packages/sdk/src/taskboard/domain/plan-graph-drafts.ts#validatePlanGraphDraftsV1`。无 public export。

**输入 / 输出：** closed `{ nodes, dependencies }` → frozen draft 图。

**稳定错误：** `PLAN_TOO_LARGE`、`PLAN_INVALID`、`DEPENDENCY_INVALID`、`BOARD_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-09-032`。003-A / 002-B 回归。后继 ingest 整命令。不要冻 003 整页。

**版本：** `1`。Policy / persist / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 Policy。

## 7. 验收

`plan-graph-drafts.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-032",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | 1 node、0 边 → `ok` |
| `legal-path` | n1→n2 无环 → `ok` |
| `too-many-nodes` | 33 个 `{}` → `PLAN_TOO_LARGE` |
| `extra-key` | 根 extra → `PLAN_INVALID` |
| `duplicate-key` | 两 node 同 `clientNodeKey` → `DEPENDENCY_INVALID` |
| `dangling-edge` | 边指向缺席 key → `DEPENDENCY_INVALID` |
| `cycle` | n1→n2→n1 → `BOARD_CYCLE` |
| `bad-draft` | node `kind="worker"` → `DEPENDENCY_INVALID` |

另证：源码含 `validatePlanGraphSizeV1` / `validateTaskNodeDraftV1` / `validateDependencyDraftV1` 调用；不得含 `prepareBoardAddNodesV1` / `reduceBoardDagV1` / `sha256Digest` / `new Date` / `from "../../host`。003-A 与 002-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-graph-drafts.test.ts packages/sdk/test/item-09/p0/plan-graph-size.test.ts packages/sdk/test/item-09/p0/node-draft.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/plan-graph-drafts.ts packages/sdk/test/item-09/p0/plan-graph-drafts.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/plan-graph-drafts.ts packages/sdk/test/fixtures/item-09/plan-graph-drafts.v1.json packages/sdk/test/item-09/p0/plan-graph-drafts.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 003-A / 002-B / 002-C；不调 002-D / 001-D
- [x] legal-min 合法；33 nodes 为 `PLAN_TOO_LARGE`；环为 `BOARD_CYCLE`；重复 key / 悬空为 `DEPENDENCY_INVALID`
- [x] 不改 001-D / 002 / 003-A 产品；003 / 20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Policy / persist / 把 003 或 20-001 / 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 003 / 20-001 / 31-001 页首为 ready。
