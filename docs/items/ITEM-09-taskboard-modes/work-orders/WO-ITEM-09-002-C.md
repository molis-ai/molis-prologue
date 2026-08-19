# WO-ITEM-09-002-C Board DependencyDraft Domain（闭集，无 persist / fingerprint）

> 本页是 ACT-ITEM-09-002 的 **002-C** 唯一开工入口。实现者只读本页、CTR-ITEM-09-016、合同 `DependencyDraft`、已验收 [`002-B`](./WO-ITEM-09-002-B.md) 的 `clientNodeKey` 界。这是一份可独立观察的 **Domain** 切片：闭集边 draft → 冻结边或稳定错误。**不是** persist / journal。**不是** fingerprint tag。**不是** add-nodes 整命令。**不是** 001-D。**不是** classify 微 WO。**不得把 001 / 002 整页标 ready。** 不得改 002-A / 002-B / 001-D 产品。不得占用 `FX-ITEM-09-001`～`014`。字母是 **`C`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-C` / `CTR-ITEM-09-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 002-B 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateDependencyDraftV1`。**不覆盖** add-nodes 数组、Store、journal、001-D、002 整页 |
| 已完成前置 | `WO-ITEM-09-002-B` `done/accepted`。本刀不调用 002-B / 002-A / 001-D |
| 直接后继 | [`WO-ITEM-09-002-D`](./WO-ITEM-09-002-D.md) 领取 add-nodes 命令闭集。leftover persist / journal / listNodes 仍开。001 / 002 整页仍 blocked |
| 迁移分类 | `适配复用` 合同 `DependencyDraft` 两键 + 002-B `clientNodeKey` 界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `DependencyDraft` 两键 | **closed** |
| `02` persist / journal / fingerprint tag | **out of scope** |
| `03` add-nodes 数组 / 001-D / 悬空 key | **out of scope** |
| `04` 001 / 002 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 002 leftover 的 **单条依赖边 draft 闭集 Domain 半边**。persist / journal / listNodes 仍开。不把 001 / 002 标 ready。不发明 `prologue.taskboard.*` tag。

## 1. 功能与目标

给 add-nodes 一条同步 Domain 边校验：closed `DependencyDraft` → 冻结边或稳定错误。不写 Store，不算 digest，不读 `Date`。不查节点是否存在。

- 根闭集恰好两键：`fromClientNodeKey`、`toClientNodeKey`
- 两键都复用 002-B leftover 钉：非空 string，JS 长度 `1..64`，无 NUL / unpaired surrogate
- 自依赖（两键字符串相等）→ `DEPENDENCY_INVALID`（合同 §3 点名 mutation 拒绝自依赖；单边即可观察，不发 `BOARD_CYCLE`）
- extra-key / accessor / 非 `Object.prototype` / 缺键 / 空 key / 过长 / NUL → `DEPENDENCY_INVALID`
- 不发明 `EDGE_INVALID` / `SELF_DEPENDENCY`。不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID` / `NODE_TRANSITION_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `character/**`
- **禁止**调用 `validateTaskNodeDraftV1` / `reduceBoardDagV1` / `prepareBoardCreateV1` / `sha256Digest`

成功 `{ status:"ok", value:{ fromClientNodeKey, toClientNodeKey } }`，递归 freeze。

### 1.1 非目标

persist / CAS / journal / fingerprint；add-nodes 整命令（nodes 数组 + 边数组）；001-D 成图 cycle / dangling；002 整页。

## 2. 必要背景与系统边界

002 leftover 在 002-B 之后仍开 persist / journal / listNodes / subscribe。add-nodes 要先有单条边闭集，才能组数组。001-D 吃的是已编号 `id` 边，不是 `clientNodeKey` 边。本刀不假装 001-D 能校验 draft 边。悬空 key 要对照 node 数组，归后继 add-nodes。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
validateDependencyDraftV1({ fromClientNodeKey, toClientNodeKey })
→ 根闭集
→ 两键 clientNodeKey 文法
→ 自依赖拒绝
→ freeze 或 DEPENDENCY_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-B.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/dependency-draft.ts
packages/sdk/test/fixtures/item-09/dependency-draft.v1.json
packages/sdk/test/item-09/p0/dependency-draft.test.ts
```

禁止改 002-A / 002-B / 001-D 产品。禁止占用 `FX-ITEM-09-001`～`014`。禁止把 001 / 002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `id` / `state` / `latest` / `owner` / `boardRef` / `nodes` / `kind`。

## 5. Contract

### CTR-ITEM-09-016

**Surface：** `packages/sdk/src/taskboard/domain/dependency-draft.ts#validateDependencyDraftV1`。无 public export。

**输入 / 输出：** closed `{ fromClientNodeKey, toClientNodeKey }` → frozen 边。

**稳定错误：** `DEPENDENCY_INVALID`。不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-015`。002-B 回归。后继 002 add-nodes。不要冻 002 整页。

**版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`dependency-draft.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-015",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-edge` | `from=n1` `to=n2` → `ok` |
| `extra-key` | 根 extra → `DEPENDENCY_INVALID` |
| `empty-from` | `fromClientNodeKey=""` → `DEPENDENCY_INVALID` |
| `missing-to` | 缺 `toClientNodeKey` → `DEPENDENCY_INVALID` |
| `self-loop` | 两键相等 → `DEPENDENCY_INVALID` |

另证：`fromClientNodeKey` 含 NUL 在 focused 测为非法；源码不含 `validateTaskNodeDraftV1` / `reduceBoardDagV1` / `prepareBoardCreateV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。002-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/dependency-draft.test.ts packages/sdk/test/item-09/p0/node-draft.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/dependency-draft.ts packages/sdk/test/item-09/p0/dependency-draft.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/dependency-draft.ts packages/sdk/test/fixtures/item-09/dependency-draft.v1.json packages/sdk/test/item-09/p0/dependency-draft.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不发明 fingerprint
- [x] 合法边 → freeze；extra-key / 空 from / 缺 to / 自依赖 为 `DEPENDENCY_INVALID`
- [x] 不改 002-A / 002-B / 001-D 产品；001 / 002 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / journal / fingerprint / add-nodes 整命令，或把 001 / 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 整页保持 blocked。
