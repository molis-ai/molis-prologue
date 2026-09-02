# WO-ITEM-09-011-F Goal persist-intent AtomicStore CAS（无 journal / 不标 011 ready）

> 本页是 ACT-ITEM-09-011 的 **011-F** 唯一开工入口。实现者只读本页、CTR-ITEM-09-031、已验收 [`011-E`](./WO-ITEM-09-011-E.md)、18-003-A AtomicStore 姿势、CTR-008 `BOARD_REVISION_CONFLICT` / `IDEMPOTENCY_CONFLICT`。这是一份可独立观察的 **Application** 切片：先 011-E，再把 persist-intent CAS 进 AtomicStore。**必须调用** `prepareBoardGoalPersistIntentV1`。**不是** journal。**不是** 发明 `goal-entry`。**不是** Host 发网。**不得把 011 / 002 / 001 整页标 ready。** 不得改 011-A～E 产品函数体。不得占用 `FX-ITEM-09-001`～`029`。字母是 **`F`**。

> 后继 owner 裁决（不改写本页 accepted 历史）：下文证明的是现存 legacy Goal-only wire/CAS行为，不是未来 Store owner。实现 `CTR-ITEM-09-041` 时，本文件在 WO-002 exact allowlist内重构为 injected authoritative Board mutation consumer；codec移至 `board-codec.ts`，本文件不再接收 Store/owner、不 direct CAS。legacy fixture保留用于 strict decode/adoption/old-writer fail-closed回归；不得恢复第二 codec/journal。

### CTR-ITEM-09-041 consumer replacement（实现 002 时生效）

```ts
interface PreparedGoalMutationPort {
  mutateGoal(input: Readonly<{schemaVersion:1;command:"set"|"update"|"clear";
    idempotencyKey:string;expectedRevision:number;persistIntent:BoardGoalPersistIntentV1}>):
    Promise<TaskBoardResultV1<BoardMutationReceipt>>;
}
function persistBoardGoalWriteV1(input: Readonly<{application:PreparedGoalMutationPort;
  command:"set"|"update"|"clear";envelope:unknown}>):
  Promise<TaskBoardResultV1<BoardMutationReceipt>>;
```

root closed keys只有 `application/command/envelope`。consumer恰调用 `prepareBoardGoalPersistIntentV1({command,envelope})` 一次；失败原样返回且 application调用0。成功只从同一 accepted envelope取得 `idempotencyKey/expectedRevision`，且要求 `persistIntent.command/boardRef` 与 command/envelope逐字段相等、`boardRef.revision===expectedRevision`，再调用 `mutateGoal`；Board service只校验 prepared relation，不再调用 Goal validator。legacy row无可信 create/Run seed时写入返回 `BOARD_MIGRATION_REQUIRED`、write=0。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-011` 切片 `09-011-F` / `CTR-ITEM-09-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 6/6 + 011-E 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `persistBoardGoalWriteV1`。**不覆盖** journal、list、get-by-ref 整页、011 整页 |
| 已完成前置 | `WO-ITEM-09-011-E` `done/accepted`。必须调用 011-E |
| 直接后继 | `WO-ITEM-09-002` 收口 authoritative CAS并把本 surface改为 Goal consumer；011-G同改 query consumer |
| 迁移分类 | `适配复用` 011-E + 18-003-A AtomicStore CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 011-E persist-intent kind/codec/fingerprint | **closed** |
| `02` journal / ITEM-04 outbox | **out of scope** |
| `03` `goal-entry` / 第二 Goal 仓 | **out of scope** |
| `04` 011 / 002 / 001 整页 | **out of scope** |

本页关闭 011 leftover 的 **persist-intent 可 durable 半边**。不把 011 标 ready。

## 1. 功能与目标

调用方给出 `store` + Runtime owner + `{ command, envelope }`（**不带 `current`**）。本刀先 011-E，再 get/CAS。

### 1.1 leftover 钉

- 根闭集：`store`、`runtimeOwner`、`command`、`envelope`
- `store` 必须有 `get` / `commit`
- `runtimeOwner`：闭集 `{appId,ownerSubjectId}`（kernel `OwnerScope` leftover；ITEM-09「Owner 从 Runtime 派生」）
- `command` / `envelope` 原样交给 011-E。禁止把 `store` 传进 011-E
- kind/codec leftover 钉自 011-E：`task-board-entry` / `task-board-entry-v1`。id=`persistIntent.boardRef.id`
- 无行：首次 persist，store `expectedRevision=0`
- 有行：`envelope.expectedRevision !== row.ref.revision` → `BOARD_REVISION_CONFLICT`，写 0
- 同 key + 同 fingerprint replay：写 0，交回 stored persistIntent
- 同 key + 异 fingerprint → `IDEMPOTENCY_CONFLICT`，写 0
- 行 envelope `{schemaVersion:1, boardRef, persistIntent, lastCommand:{idempotencyKey,command,inputFingerprint}}`
- Store `REVISION_CONFLICT` → `BOARD_REVISION_CONFLICT`；`IDEMPOTENCY_CONFLICT` 原样
- commit `inputFingerprint` 只走 `computeAtomicCommitFingerprint`。不发明第二套 Goal digest
- 011-E 错误原样返回，写 0
- extra-key / 非法 store / 非法 owner → `GOAL_INVALID`，011-E=0，写 0
- 无 `Date`；不 import `host/` 路径、`storage/`、`session/**`、`agent/**`、`character/**`
- **禁止**改 011-E 产品函数体

成功 `{ status:"ok", value:{ persistIntent, boardRef, storeRevision } }`。

### 1.2 非目标

journal；list；get 整页；`goal-entry`；011 整页。

## 2. 必要背景与系统边界

A-40：Goal 是 Board 字段。BEH-016：Board revision CAS；同 key+同 fingerprint replay。Store Port 来自 `kernel/store.js`。`taskboard/application` 只许 kernel 或同域 domain/application/ports。

## 3. 架构位置与调用链

```text
persistBoardGoalWriteV1({ store, runtimeOwner, command, envelope })
→ 011-E({ command, envelope })
→ get task-board-entry / boardRef.id
→ replay 或 CAS commit
```

无 public facade。无 Host 发网。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-E.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-F.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/application/persist-goal.ts
packages/sdk/test/fixtures/item-09/persist-goal.v1.json
packages/sdk/test/item-09/p0/persist-goal.test.ts
```

禁止改 011-A～E 产品函数体。禁止占用 `FX-ITEM-09-001`～`029`。禁止把 011 / 002 / 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `callback` / `grant` / `latest` / `owner` / `current` / `fingerprint`。

## 5. Contract

### CTR-ITEM-09-031

**Surface：** `packages/sdk/src/taskboard/application/persist-goal.ts#persistBoardGoalWriteV1`。无 public export。

**输入 / 输出：** store + owner + 011-E 输入（无 current）→ persistIntent + boardRef + storeRevision。

**稳定错误：** 011-E 码 + `GOAL_INVALID` + `BOARD_REVISION_CONFLICT` + `IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-09-030`。011-E 回归。后继 get/journal。不要冻 011 整页。

**版本：** `1`。journal / `goal-entry` / 标 011 ready 为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只写 AtomicStore 一行。无 `Date`。

## 7. 验收

`persist-goal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-030",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-set` | 首次 set → `ok`，`storeRevision=1`，`kind=task-board-entry` |
| `set-replay` | 同 key 同 envelope 再写 → `ok`，`storeRevision=1`，`commitCalls=1` |
| `extra-key` | 根 extra → `GOAL_INVALID`，写 0 |

另证：有行且 `expectedRevision` 错 → `BOARD_REVISION_CONFLICT` 写 0；源码必须调用 `prepareBoardGoalPersistIntentV1` 与 `computeAtomicCommitFingerprint`；不含 `goal-entry` / `new Date` / `from "../../session` / `from "../../host`。011-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/persist-goal.test.ts packages/sdk/test/item-09/p0/goal-persist-intent.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/application/persist-goal.ts packages/sdk/test/item-09/p0/persist-goal.test.ts
git diff --check -- packages/sdk/src/taskboard/application/persist-goal.ts packages/sdk/test/fixtures/item-09/persist-goal.v1.json packages/sdk/test/item-09/p0/persist-goal.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] Application CAS；必须调用 011-E；不发明 `goal-entry`
- [x] 首次 set storeRevision=1；replay 写 0；extra-key 写 0
- [x] 不改 011-E 产品；011 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 journal / `goal-entry` / 把 011 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。011 整页仍 blocked。
2. 新建 `persist-goal.ts` + FX-030 + focused。
3. 跑 §7。不得 commit。
