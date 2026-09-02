# WO-ITEM-09-002-E Board replace-dependencies 命令 Domain（闭集，无 persist / fingerprint）

> 本页是 ACT-ITEM-09-002 的 **002-E** 唯一开工入口。实现者只读本页、CTR-ITEM-09-018、合同 `BoardCommand` 的 `replace-dependencies` 变体、已验收 [`002-D`](./WO-ITEM-09-002-D.md) 的 ref/key 界与 001-D leftover 边数组上界。这是一份可独立观察的 **Domain** 切片：闭集 replace-dependencies 命令 → 冻结命令或稳定错误。**不是** persist / journal。**不是** fingerprint tag。**不是** 001-D 成图。**不是** classify 微 WO。**不得把 001 / 002 整页标 ready。** 不得改 002-A / 002-B / 002-C / 002-D / 001-D 产品函数体。不得占用 `FX-ITEM-09-001`～`016`。字母是 **`E`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-E` / `CTR-ITEM-09-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 002-D 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `prepareBoardReplaceDependenciesV1`。**不覆盖** Store、journal、listNodes、001-D、002 整页 |
| 已完成前置 | `WO-ITEM-09-002-D` `done/accepted`。本刀不调用 002-D / 001-D |
| 直接后继 | [`WO-ITEM-09-002-F`](./WO-ITEM-09-002-F.md) 领取 start-node 命令闭集。leftover persist / journal / listNodes 仍开。001 / 002 整页仍 blocked |
| 迁移分类 | `适配复用` 合同 replace-dependencies + 002-D ExactRef/key 界 + 001-D 边数组上界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 replace-dependencies 六键 | **closed** |
| `02` persist / journal / fingerprint tag | **out of scope** |
| `03` 001-D 成图 / 全图 cycle | **out of scope** |
| `04` 001 / 002 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 002 leftover 的 **replace-dependencies 命令闭集 Domain 半边**。persist / journal / listNodes 仍开。不把 001 / 002 标 ready。不发明 `prologue.taskboard.*` tag。

## 1. 功能与目标

给 Board 一条同步 Domain 预备：closed replace-dependencies 命令 → 冻结命令或稳定错误。不写 Store，不算 digest，不读 `Date`。不看全图，因此不发 `BOARD_CYCLE`。

- 根闭集恰好六键：`kind`、`boardRef`、`expectedRevision`、`idempotencyKey`、`nodeRef`、`dependencyRefs`
- `kind` 必须是 `"replace-dependencies"`。其它字面 → `DEPENDENCY_INVALID`
- `boardRef`：闭集 `{kind,id,revision}`，`kind="task-board"`；id 文法同 002-A/D ExactRef；revision `1..2147483647` 非 `-0`
- `nodeRef`：同上，`kind="task-node"`
- `expectedRevision`：同一 revision 界
- `idempotencyKey`：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate
- `dependencyRefs`：`Array.prototype`、dense、数据描述符、own keys 仅下标+`length`；长度 `0..64`（001-D leftover）；成员闭集 `{kind,id,revision}`，`kind="task-node"`
- `nodeRef.id` 不得出现在 `dependencyRefs`（自依赖）→ `DEPENDENCY_INVALID`
- `dependencyRefs` 内 `id` 必须唯一；重复 identity → `DEPENDENCY_INVALID`
- extra-key / accessor / 非 `Object.prototype` / 坏 ref / 坏数组 → `DEPENDENCY_INVALID`
- 不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID` / `NODE_TRANSITION_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `character/**`
- **禁止**调用 `prepareBoardAddNodesV1` / `reduceBoardDagV1` / `validateDependencyDraftV1` / `sha256Digest`

成功 `{ status:"ok", value:{ kind:"replace-dependencies", boardRef, expectedRevision, idempotencyKey, nodeRef, dependencyRefs } }`，递归 freeze。

### 1.1 非目标

persist / CAS / journal / fingerprint；001-D 全图 cycle；start/complete/fail/cancel；listNodes；002 整页。

## 2. 必要背景与系统边界

002 leftover 在 002-D 之后仍开 persist / journal / listNodes / subscribe。replace-dependencies 是合同已写死的另一条命令变体，可在不写 Store、不看全图的前提下独立观察。全图 cycle 仍归 persist 后的 001-D。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
prepareBoardReplaceDependenciesV1({ kind, boardRef, expectedRevision, idempotencyKey, nodeRef, dependencyRefs })
→ 根闭集六键
→ kind / refs / revision / key
→ dense dependencyRefs
→ 自依赖 / 重复 id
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
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-D.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/replace-dependencies.ts
packages/sdk/test/fixtures/item-09/replace-dependencies.v1.json
packages/sdk/test/item-09/p0/replace-dependencies.test.ts
```

禁止改 002-A / 002-B / 002-C / 002-D / 001-D 产品函数体。禁止占用 `FX-ITEM-09-001`～`016`。禁止把 001 / 002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `latest` / `owner` / `runRef` / `failurePolicy` / `nodes` / `dependencies`。

## 5. Contract

### CTR-ITEM-09-018

**Surface：** `packages/sdk/src/taskboard/domain/replace-dependencies.ts#prepareBoardReplaceDependenciesV1`。无 public export。

**输入 / 输出：** closed replace-dependencies 命令 → frozen 命令。

**稳定错误：** `DEPENDENCY_INVALID`。不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-017`。002-D 回归。后继 002 persist。不要冻 002 整页。

**版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`replace-dependencies.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-017",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-empty` | 空 `dependencyRefs` → `ok` |
| `extra-key` | 根 extra → `DEPENDENCY_INVALID` |
| `unknown-kind` | `kind=add-nodes` → `DEPENDENCY_INVALID` |
| `self-ref` | `nodeRef.id` 出现在 `dependencyRefs` → `DEPENDENCY_INVALID` |
| `bad-node-kind` | `nodeRef.kind=task-board` → `DEPENDENCY_INVALID` |

另证：重复 dependency `id` 在 focused 测为 `DEPENDENCY_INVALID`；源码不含 `prepareBoardAddNodesV1` / `reduceBoardDagV1` / `validateDependencyDraftV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。002-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/replace-dependencies.test.ts packages/sdk/test/item-09/p0/add-nodes.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/replace-dependencies.ts packages/sdk/test/item-09/p0/replace-dependencies.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/replace-dependencies.ts packages/sdk/test/fixtures/item-09/replace-dependencies.v1.json packages/sdk/test/item-09/p0/replace-dependencies.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不发 `BOARD_CYCLE`
- [x] 空依赖合法；extra / 未知 kind / 自依赖 / 坏 kind 为 `DEPENDENCY_INVALID`
- [x] 不改 002-A～D / 001-D 产品；001 / 002 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / journal / fingerprint / 001-D 全图，或把 001 / 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 整页保持 blocked。
