# WO-ITEM-09-002-A Board create command Domain（CreateBoardCommand 闭集，无 persist）

> 本页是 ACT-ITEM-09-002 的 **002-A** 唯一开工入口。实现者只读本页、CTR-ITEM-09-014、已验收 [`001-A`](./WO-ITEM-09-001-A.md)、合同 `CreateBoardCommand`。这是一份可独立观察的 **Domain** 切片：闭集 create 命令 → 冻结 `boardState=created` 预备或稳定错误。**必须调用** `classifyBoardFailurePolicyV1`。**不是** persist / journal / AtomicStore。**不是** 001-D 空图（空图折 `succeeded`，create 必须是 `created`）。**不是** classify 微 WO。**不得发明** `prologue.taskboard.*` fingerprint tag。**不得把 001 / 002 / 10-002 / 08-004 整页标 ready。** 不得改 001-A / 001-D 产品。不得占用 `FX-ITEM-09-001`～`012`。字母是 **`A`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-A` / `CTR-ITEM-09-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-A 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `prepareBoardCreateV1`。**不覆盖** Store、journal、001-D、Goal、Exit Plan、002 整页 |
| 已完成前置 | `WO-ITEM-09-001-A` `done/accepted`。001-D 已验收但不调用。001 / 002 整页仍 blocked |
| 直接后继 | [`WO-ITEM-09-002-B`](./WO-ITEM-09-002-B.md) 领取 node draft。后继 persist / service 才写 journal。001 / 002 整页仍 blocked |
| 迁移分类 | `适配复用` CreateBoardCommand + 必须调用 001-A；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-A 三字面 `FAILURE_POLICY_INVALID` | **closed**（本刀调用，不复制） |
| `02` persist / CAS / journal / ITEM-04 | **out of scope** |
| `03` 001-D 空图 / running-node cancel / Goal / Exit Plan | **out of scope** |
| `04` 001 / 002 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **create 命令闭集 Domain 半边**（persist 仍归 002）。不把 001 / 002 标 ready。不新建 `001-E`。不发明 HMAC / queryDigest / list Port。

## 1. 功能与目标

给 Board create 一条同步 Domain 预备：closed `CreateBoardCommand` → 冻结 `{ runRef, failurePolicy, idempotencyKey, revision:1, boardState:"created", titleSummary? }` 或稳定错误。不写 Store，不算 digest，不读 `Date`。

- 根闭集：`runRef`、`failurePolicy`、`idempotencyKey`；可选 `titleSummary`
- 三键齐全后，**只**把 `{ failurePolicy }` 交给 `classifyBoardFailurePolicyV1`；非法字面 → `FAILURE_POLICY_INVALID`。缺 `failurePolicy` → `DEPENDENCY_INVALID`。禁止把整命令丢给 001-A（001-A 闭集不含 `runRef`）
- `runRef`：闭集 `{kind,id,revision}`；`kind` 必须是 `"agent-run"`；id 文法同已验收 ExactRef；revision `1..2147483647` 非 `-0`
- `idempotencyKey`：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate
- `titleSummary` 若出现：非空 string，UTF-8 `1..1024`，无 NUL / unpaired surrogate（合同「有界摘要」leftover 钉；不发明第二正文）
- extra-key / accessor / 非 `Object.prototype` / 坏 `runRef` / 空或越界摘要/key → `DEPENDENCY_INVALID`（不发明 `BOARD_INPUT_INVALID`）
- 成功 `revision===1` 且非 `-0`；`boardState==="created"`。**禁止**调用 `reduceBoardDagV1`（空图会折 `succeeded`）
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `character/**`
- 不发 `BOARD_CYCLE` / `NODE_TRANSITION_INVALID` / `BOARD_NOT_FOUND`

成功：

```text
{
  status: "ok",
  value: {
    runRef, failurePolicy, idempotencyKey,
    revision: 1, boardState: "created",
    titleSummary?   // 仅当输入出现
  }
}
```

### 1.1 非目标

persist / CAS / journal / ExactRef<"task-board"> mint；001-D；fingerprint tag；Goal；Exit Plan；add-nodes / mutate；002 整页。

## 2. 必要背景与系统边界

001 leftover：persist / Board service / journal 归 002。001-D 明文禁止 001-E/F。本刀是 002 的独立 Domain 预备，不是 001-A 再包一层：多了 `runRef` / key / 有界摘要 / `boardState=created`。Owner 从 Runtime/Run 派生，本刀不收 owner override。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
prepareBoardCreateV1({ runRef, failurePolicy, idempotencyKey, titleSummary? })
→ 根闭集
→ classifyBoardFailurePolicyV1({ failurePolicy })
→ runRef / key / 摘要
→ freeze { ..., revision:1, boardState:"created" }
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/board-create.ts
packages/sdk/test/fixtures/item-09/board-create.v1.json
packages/sdk/test/item-09/p0/board-create.test.ts
```

禁止改 001-A / 001-D 产品。禁止占用 `FX-ITEM-09-001`～`012`。禁止把 001 / 002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `nodes` / `dependencies` / `latest` / `owner` / `boardRef`。

## 5. Contract

### CTR-ITEM-09-014

**Surface：** `packages/sdk/src/taskboard/domain/board-create.ts#prepareBoardCreateV1`。无 public export。

**输入 / 输出：** closed CreateBoardCommand → frozen create 预备。

**稳定错误：** `FAILURE_POLICY_INVALID`、`DEPENDENCY_INVALID`。不发 `BOARD_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-09-013`。001-A 回归。后继 002 persist。不要冻 002 整页。

**版本：** `1`。Store / journal / fingerprint tag / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`board-create.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-013",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-create` | 三键合法 → `ok`，`revision=1`，`boardState=created` |
| `extra-key` | 根 extra → `DEPENDENCY_INVALID` |
| `unknown-policy` | `skip-dependents` → `FAILURE_POLICY_INVALID` |
| `bad-run-kind` | `kind=session` → `DEPENDENCY_INVALID` |
| `empty-key` | `idempotencyKey=""` → `DEPENDENCY_INVALID` |

另证：带合法 `titleSummary` 成功且原样回写；源码含 `classifyBoardFailurePolicyV1` 调用、不含 `reduceBoardDagV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。001-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/board-create.test.ts packages/sdk/test/item-09/p0/failure-policy.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/board-create.ts packages/sdk/src/taskboard/domain/failure-policy.ts packages/sdk/test/item-09/p0/board-create.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/board-create.ts packages/sdk/test/fixtures/item-09/board-create.v1.json packages/sdk/test/item-09/p0/board-create.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-A；不调用 001-D；I/O=0；不算 SHA
- [x] 合法 create → `boardState=created` `revision=1`；坏政策走 001-A 码；extra-key / 坏 ref 为 `DEPENDENCY_INVALID`
- [x] 不改 001-A / 001-D 产品；001 / 002 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / journal / fingerprint tag，或把 001 / 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。002 整页保持 blocked。
