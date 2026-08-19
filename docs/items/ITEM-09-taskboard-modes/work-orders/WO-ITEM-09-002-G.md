# WO-ITEM-09-002-G Board complete-node 命令 Domain（闭集，无 persist / fingerprint）

> 本页是 ACT-ITEM-09-002 的 **002-G** 唯一开工入口。实现者只读本页、CTR-ITEM-09-020、合同 `BoardCommand` 的 `complete-node` 变体、已验收 [`002-F`](./WO-ITEM-09-002-F.md) 的 ExactRef/key 界与 002-B leftover `inputResourceRefs` 上界。这是一份可独立观察的 **Domain** 切片：闭集 complete-node 命令 → 冻结命令或稳定错误。**不是** persist / journal。**不是** fingerprint tag。**不是** 001-D。**不是** classify 微 WO。**不得把 001 / 002 整页标 ready。** 不得改 002-A～F / 001-D 产品函数体。不得占用 `FX-ITEM-09-001`～`018`。字母是 **`G`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-G` / `CTR-ITEM-09-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 002-F 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `prepareBoardCompleteNodeV1`。**不覆盖** 当前 node state 求交、Store、journal、001-D、002 整页 |
| 已完成前置 | `WO-ITEM-09-002-F` `done/accepted`。本刀不调用 002-F / 001-D |
| 直接后继 | [`WO-ITEM-09-002-H`](./WO-ITEM-09-002-H.md) 领取 fail-node 命令闭集。leftover persist / journal / listNodes / cancel 仍开。001 / 002 整页仍 blocked |
| 迁移分类 | `适配复用` 合同 complete-node + 002-F ExactRef/key 界 + 002-B refs `0..32`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 complete-node 七键 | **closed** |
| `02` persist / journal / fingerprint tag | **out of scope** |
| `03` 当前 node state / `NODE_TRANSITION_INVALID` 求交 | **out of scope** |
| `04` 001 / 002 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 002 leftover 的 **complete-node 命令闭集 Domain 半边**。persist / journal / listNodes 仍开。不把 001 / 002 标 ready。本刀看不到当前 `NodeState`，因此不发 `NODE_TRANSITION_INVALID`。

## 1. 功能与目标

给 Board 一条同步 Domain 预备：closed complete-node 命令 → 冻结命令或稳定错误。不写 Store，不算 digest，不读 `Date`。不读当前 node 行。

- 根闭集恰好七键：`kind`、`boardRef`、`expectedRevision`、`idempotencyKey`、`nodeRef`、`expectedNodeRevision`、`resultRefs`
- `kind` 必须是 `"complete-node"`。其它字面 → `DEPENDENCY_INVALID`
- `boardRef`：闭集 `{kind,id,revision}`，`kind="task-board"`；id 文法同 002-A/F ExactRef；revision `1..2147483647` 非 `-0`
- `nodeRef`：同上，`kind="task-node"`
- `expectedRevision` 与 `expectedNodeRevision`：同一 revision 界
- `idempotencyKey`：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate
- `resultRefs`：`Array.prototype`、dense、数据描述符、own keys 仅下标+`length`；长度 `0..32`（002-B leftover）；成员闭集 `{kind,id,revision}`，`kind="result-resource"`
- `resultRefs` 内 `id` 必须唯一；重复 → `DEPENDENCY_INVALID`
- extra-key / accessor / 非 `Object.prototype` / 坏 ref / 坏数组 → `DEPENDENCY_INVALID`
- 不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID` / `NODE_TRANSITION_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `character/**`
- **禁止**调用 `prepareBoardStartNodeV1` / `prepareBoardAddNodesV1` / `reduceBoardDagV1` / `sha256Digest`

成功 `{ status:"ok", value:{ kind:"complete-node", boardRef, expectedRevision, idempotencyKey, nodeRef, expectedNodeRevision, resultRefs } }`，递归 freeze。

### 1.1 非目标

persist / CAS / journal / fingerprint；当前 state 求交；fail/cancel；listNodes；002 整页。

## 2. 必要背景与系统边界

002 leftover 在 002-F 之后仍开 persist / journal / listNodes / subscribe。complete-node 是合同已写死的命令变体，可在不写 Store、不读当前 state 的前提下独立观察。`NODE_TRANSITION_INVALID` 要当前 `NodeState`，归 persist/service。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
prepareBoardCompleteNodeV1({ kind, boardRef, expectedRevision, idempotencyKey, nodeRef, expectedNodeRevision, resultRefs })
→ 根闭集七键
→ kind / refs / 两个 revision / key
→ dense resultRefs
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
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-F.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-G.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/complete-node.ts
packages/sdk/test/fixtures/item-09/complete-node.v1.json
packages/sdk/test/item-09/p0/complete-node.test.ts
```

禁止改 002-A～F / 001-D 产品函数体。禁止占用 `FX-ITEM-09-001`～`018`。禁止把 001 / 002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `latest` / `owner` / `runRef` / `failurePolicy` / `nodes` / `dependencies` / `attemptRef`。

## 5. Contract

### CTR-ITEM-09-020

**Surface：** `packages/sdk/src/taskboard/domain/complete-node.ts#prepareBoardCompleteNodeV1`。无 public export。

**输入 / 输出：** closed complete-node 命令 → frozen 命令。

**稳定错误：** `DEPENDENCY_INVALID`。不发 `NODE_TRANSITION_INVALID` / `BOARD_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-09-019`。002-F 回归。后继 002 persist。不要冻 002 整页。

**版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`complete-node.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-019",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-empty` | 空 `resultRefs` → `ok` |
| `extra-key` | 根 extra → `DEPENDENCY_INVALID` |
| `unknown-kind` | `kind=fail-node` → `DEPENDENCY_INVALID` |
| `bad-result-kind` | `resultRefs[0].kind=task-node` → `DEPENDENCY_INVALID` |
| `zero-node-revision` | `expectedNodeRevision=0` → `DEPENDENCY_INVALID` |

另证：重复 result `id` 在 focused 测为 `DEPENDENCY_INVALID`；源码不含 `prepareBoardStartNodeV1` / `prepareBoardAddNodesV1` / `reduceBoardDagV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。002-F 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/complete-node.test.ts packages/sdk/test/item-09/p0/start-node.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/complete-node.ts packages/sdk/test/item-09/p0/complete-node.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/complete-node.ts packages/sdk/test/fixtures/item-09/complete-node.v1.json packages/sdk/test/item-09/p0/complete-node.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不发 `NODE_TRANSITION_INVALID`
- [x] 空 resultRefs 合法；extra / 未知 kind / 坏 result kind / revision=0 为 `DEPENDENCY_INVALID`
- [x] 不改 002-A～F / 001-D 产品；001 / 002 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / journal / fingerprint / 当前 state 求交，或把 001 / 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 整页保持 blocked。
