# WO-ITEM-09-002-I Board cancel-node 命令 Domain（闭集，无 persist / fingerprint）

> 本页是 ACT-ITEM-09-002 的 **002-I** 唯一开工入口。实现者只读本页、CTR-ITEM-09-022、合同 `BoardCommand` 的 `cancel-node` 变体、已验收 [`002-H`](./WO-ITEM-09-002-H.md) / [`002-F`](./WO-ITEM-09-002-F.md) 的 ExactRef/key 界。这是一份可独立观察的 **Domain** 切片：闭集 cancel-node 命令 → 冻结命令或稳定错误。**不是** persist / journal。**不是** fingerprint tag。**不是** cancel-board。**不是** 001-D。**不是** classify 微 WO。**不得把 001 / 002 整页标 ready。** 不得改 002-A～H / 001-D 产品函数体。不得占用 `FX-ITEM-09-001`～`020`。字母是 **`I`**，不要用 `J` 当本刀名。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-I` / `CTR-ITEM-09-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 002-H 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `prepareBoardCancelNodeV1`。**不覆盖** cancel-board、当前 node state 求交、Store、journal、001-D、002 整页 |
| 已完成前置 | `WO-ITEM-09-002-H` `done/accepted`。本刀不调用 002-H / 001-D |
| 直接后继 | [`WO-ITEM-09-002-J`](./WO-ITEM-09-002-J.md) 领取 cancel-board 命令闭集。leftover persist / journal / listNodes 仍开。001 / 002 整页仍 blocked |
| 迁移分类 | `适配复用` 合同 cancel-node + 002-F/H ExactRef/key 界 + 002-A `idempotencyKey` 字符串界套到 `reasonCode`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 cancel-node 七键 | **closed** |
| `02` persist / journal / fingerprint tag | **out of scope** |
| `03` 当前 node state / `NODE_TRANSITION_INVALID` 求交 | **out of scope** |
| `04` cancel-board / 001 / 002 整页 | **out of scope** |

本页关闭 002 leftover 的 **cancel-node 命令闭集 Domain 半边**。cancel-board 是另一条五键命令，另刀。persist / journal / listNodes 仍开。不把 001 / 002 标 ready。本刀看不到当前 `NodeState`，因此不发 `NODE_TRANSITION_INVALID`。

## 1. 功能与目标

给 Board 一条同步 Domain 预备：closed cancel-node 命令 → 冻结命令或稳定错误。不写 Store，不算 digest，不读 `Date`。不读当前 node 行。

- 根闭集恰好七键：`kind`、`boardRef`、`expectedRevision`、`idempotencyKey`、`nodeRef`、`expectedNodeRevision`、`reasonCode`
- `kind` 必须是 `"cancel-node"`。其它字面（含 `cancel-board`）→ `DEPENDENCY_INVALID`
- `boardRef`：闭集 `{kind,id,revision}`，`kind="task-board"`；id 文法同 002-A/F ExactRef；revision `1..2147483647` 非 `-0`
- `nodeRef`：同上，`kind="task-node"`
- `expectedRevision` 与 `expectedNodeRevision`：同一 revision 界
- `idempotencyKey`：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate
- `reasonCode`：同一 leftover 钉（002-A `idempotencyKey` 界）。合同只写 `string`，本刀不发明闭集字面。空 / NUL / unpaired surrogate / UTF-8 越界 → `DEPENDENCY_INVALID`
- extra-key / accessor / 非 `Object.prototype` / 坏 ref → `DEPENDENCY_INVALID`
- 不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID` / `NODE_TRANSITION_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `character/**`
- **禁止**调用 `prepareBoardFailNodeV1` / `prepareBoardCompleteNodeV1` / `reduceBoardDagV1` / `sha256Digest`

成功 `{ status:"ok", value:{ kind:"cancel-node", boardRef, expectedRevision, idempotencyKey, nodeRef, expectedNodeRevision, reasonCode } }`，递归 freeze。

### 1.1 非目标

persist / CAS / journal / fingerprint；当前 state 求交；cancel-board；listNodes；002 整页。

## 2. 必要背景与系统边界

002 leftover 在 002-H 之后仍开 persist / journal / listNodes / subscribe / cancel-board。cancel-node 是合同已写死的命令变体，可在不写 Store、不读当前 state 的前提下独立观察。cancel-board 少 `nodeRef` / `expectedNodeRevision`，不得混进本刀。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
prepareBoardCancelNodeV1({ kind, boardRef, expectedRevision, idempotencyKey, nodeRef, expectedNodeRevision, reasonCode })
→ 根闭集七键
→ kind / refs / 两个 revision / key / reasonCode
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
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-H.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-I.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/cancel-node.ts
packages/sdk/test/fixtures/item-09/cancel-node.v1.json
packages/sdk/test/item-09/p0/cancel-node.test.ts
```

禁止改 002-A～H / 001-D 产品函数体。禁止占用 `FX-ITEM-09-001`～`020`。禁止把 001 / 002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `latest` / `owner` / `runRef` / `failurePolicy` / `nodes` / `dependencies` / `attemptRef` / `resultRefs` / `errorRef`。

## 5. Contract

### CTR-ITEM-09-022

**Surface：** `packages/sdk/src/taskboard/domain/cancel-node.ts#prepareBoardCancelNodeV1`。无 public export。

**输入 / 输出：** closed cancel-node 命令 → frozen 命令。

**稳定错误：** `DEPENDENCY_INVALID`。不发 `NODE_TRANSITION_INVALID` / `BOARD_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-09-021`。002-H 回归。后继 cancel-board / persist。不要冻 002 整页。

**版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`cancel-node.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-021",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-cancel` | 七键合法 → `ok` |
| `extra-key` | 根 extra → `DEPENDENCY_INVALID` |
| `unknown-kind` | `kind=cancel-board` → `DEPENDENCY_INVALID` |
| `empty-reason` | `reasonCode=""` → `DEPENDENCY_INVALID` |
| `zero-node-revision` | `expectedNodeRevision=0` → `DEPENDENCY_INVALID` |

另证：`reasonCode` 含 NUL 在 focused 测为非法；源码不含 `prepareBoardFailNodeV1` / `prepareBoardCompleteNodeV1` / `reduceBoardDagV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。002-H 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/cancel-node.test.ts packages/sdk/test/item-09/p0/fail-node.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/cancel-node.ts packages/sdk/test/item-09/p0/cancel-node.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/cancel-node.ts packages/sdk/test/fixtures/item-09/cancel-node.v1.json packages/sdk/test/item-09/p0/cancel-node.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不发 `NODE_TRANSITION_INVALID`
- [x] 合法七键 → freeze；extra / `cancel-board` kind / 空 reason / revision=0 为 `DEPENDENCY_INVALID`
- [x] 不改 002-A～H / 001-D 产品；001 / 002 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / journal / fingerprint / 当前 state 求交 / cancel-board，或把 001 / 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 整页保持 blocked。
