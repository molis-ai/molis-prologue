# WO-ITEM-09-002-D Board add-nodes 命令 Domain（闭集，无 persist / fingerprint）

> 本页是 ACT-ITEM-09-002 的 **002-D** 唯一开工入口。实现者只读本页、CTR-ITEM-09-017、合同 `BoardCommand` 的 `add-nodes` 变体、已验收 [`002-B`](./WO-ITEM-09-002-B.md) / [`002-C`](./WO-ITEM-09-002-C.md)、001-D leftover 数组上界。这是一份可独立观察的 **Domain** 切片：闭集 add-nodes 命令 → 冻结命令或稳定错误。**不是** persist / journal。**不是** fingerprint tag。**不是** 001-D。**不是** classify 微 WO。**不得把 001 / 002 整页标 ready。** 不得改 002-A / 002-B / 002-C / 001-D 产品函数体。不得占用 `FX-ITEM-09-001`～`015`。字母是 **`D`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-D` / `CTR-ITEM-09-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 002-C 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `prepareBoardAddNodesV1`。**不覆盖** Store、journal、listNodes、001-D、002 整页 |
| 已完成前置 | `WO-ITEM-09-002-C` `done/accepted`。本刀**必须调用** 002-B 与 002-C；不调用 001-D / 002-A |
| 直接后继 | [`WO-ITEM-09-002-E`](./WO-ITEM-09-002-E.md) 领取 replace-dependencies 命令闭集。leftover persist / journal / listNodes 仍开。001 / 002 整页仍 blocked |
| 迁移分类 | `适配复用` 合同 add-nodes + 002-B/C + 001-D 数组上界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 add-nodes 六键 + 002-B/C | **closed** |
| `02` persist / journal / fingerprint tag | **out of scope** |
| `03` 001-D 成图 reduce / node id mint | **out of scope** |
| `04` 001 / 002 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 002 leftover 的 **add-nodes 命令闭集 Domain 半边**。persist / journal / listNodes 仍开。不把 001 / 002 标 ready。不发明 `prologue.taskboard.*` tag。

## 1. 功能与目标

给 Board 一条同步 Domain 预备：closed add-nodes 命令 → 冻结命令或稳定错误。不写 Store，不算 digest，不读 `Date`。不 mint `task-node` ref。

- 根闭集恰好六键：`kind`、`boardRef`、`expectedRevision`、`idempotencyKey`、`nodes`、`dependencies`
- `kind` 必须是 `"add-nodes"`。其它字面 → `DEPENDENCY_INVALID`。不发明 `COMMAND_KIND_INVALID`
- `boardRef`：闭集 `{kind,id,revision}`，`kind="task-board"`；id 文法同 002-A ExactRef；revision `1..2147483647` 非 `-0`
- `expectedRevision`：同一 revision 界
- `idempotencyKey`：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate（002-A leftover 钉）
- `nodes`：`Array.prototype`、dense、数据描述符、own keys 仅下标+`length`；长度 `0..32`（001-D leftover）；**每个成员必须**调用 `validateTaskNodeDraftV1`；任一失败 → `DEPENDENCY_INVALID`
- `dependencies`：同上数组规则；长度 `0..64`（001-D leftover）；**每个成员必须**调用 `validateDependencyDraftV1`
- `clientNodeKey` 在 `nodes` 内必须唯一；重复 → `DEPENDENCY_INVALID`
- 边的 from/to 必须落在本命令 node key 集；悬空 → `DEPENDENCY_INVALID`
- 重复边（同一 `(from,to)` 对）→ `DEPENDENCY_INVALID`。去重用成对 Set，禁止 NUL 拼接
- client-key 图自边已由 002-C 拒绝。长度≥2 的环 → `BOARD_CYCLE`。**禁止**调用 `reduceBoardDagV1`（输入形状不同，且空图会折 `succeeded`）
- extra-key / accessor / 非 `Object.prototype` / 坏 ref / 坏数组 → `DEPENDENCY_INVALID`
- 不发 `FAILURE_POLICY_INVALID` / `NODE_TRANSITION_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `character/**`
- **禁止** `sha256Digest` / `AtomicStore` / `prepareBoardCreateV1`

成功 `{ status:"ok", value:{ kind:"add-nodes", boardRef, expectedRevision, idempotencyKey, nodes, dependencies } }`，递归 freeze。`nodes`/`dependencies` 用 002-B/C 的 frozen value，保持输入数组顺序。

### 1.1 非目标

persist / CAS / journal / fingerprint；node id mint；001-D；start/complete/fail/cancel 其它命令；002 整页。

## 2. 必要背景与系统边界

002 leftover 在 002-C 之后仍开 persist / journal / listNodes / subscribe。add-nodes 命令可以在不写 Store 的前提下独立观察：闭集信封 + 已验收 draft 校验 + leftover 钉死的数组上界 / 唯一 key / 悬空 / 环。001-D 吃的是已编号 `id`+`state`，本刀不得把 draft 假装成 DAG 节点。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
prepareBoardAddNodesV1({ kind, boardRef, expectedRevision, idempotencyKey, nodes, dependencies })
→ 根闭集六键
→ kind=add-nodes / boardRef / revision / key
→ 每个 node → validateTaskNodeDraftV1
→ 每个 edge → validateDependencyDraftV1
→ 唯一 key / 悬空 / 重复边 / 环
→ freeze 或 DEPENDENCY_INVALID | BOARD_CYCLE
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-C.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/add-nodes.ts
packages/sdk/test/fixtures/item-09/add-nodes.v1.json
packages/sdk/test/item-09/p0/add-nodes.test.ts
```

禁止改 002-A / 002-B / 002-C / 001-D 产品函数体。禁止占用 `FX-ITEM-09-001`～`015`。禁止把 001 / 002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `latest` / `owner` / `runRef` / `failurePolicy` / `titleSummary`。

## 5. Contract

### CTR-ITEM-09-017

**Surface：** `packages/sdk/src/taskboard/domain/add-nodes.ts#prepareBoardAddNodesV1`。无 public export。

**输入 / 输出：** closed add-nodes 命令 → frozen 命令。

**稳定错误：** `DEPENDENCY_INVALID`、`BOARD_CYCLE`。不发 `FAILURE_POLICY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-016`。002-C 回归。后继 002 persist。不要冻 002 整页。

**版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`add-nodes.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-016",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-one` | 一 node 零边 → `ok`，`kind=add-nodes` |
| `extra-key` | 根 extra → `DEPENDENCY_INVALID` |
| `unknown-kind` | `kind=start-node` → `DEPENDENCY_INVALID` |
| `dangling-edge` | 边 to 不在 node 集 → `DEPENDENCY_INVALID` |
| `cycle-two` | `n1→n2` 且 `n2→n1` → `BOARD_CYCLE` |

另证：重复 `clientNodeKey` 在 focused 测为 `DEPENDENCY_INVALID`；源码**必须**含 `validateTaskNodeDraftV1` 与 `validateDependencyDraftV1`；源码不含 `reduceBoardDagV1` / `prepareBoardCreateV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。002-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/add-nodes.test.ts packages/sdk/test/item-09/p0/dependency-draft.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/add-nodes.ts packages/sdk/test/item-09/p0/add-nodes.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/add-nodes.ts packages/sdk/test/fixtures/item-09/add-nodes.v1.json packages/sdk/test/item-09/p0/add-nodes.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；必须调用 002-B/C
- [x] 合法一 node → freeze；extra / 未知 kind / 悬空 为 `DEPENDENCY_INVALID`；两节点环为 `BOARD_CYCLE`
- [x] 不改 002-A / 002-B / 002-C / 001-D 产品；001 / 002 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / journal / fingerprint / 001-D，或把 001 / 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 整页保持 blocked。
