# WO-ITEM-09-011-G Goal persist-intent exact-ref get（无 journal / 不标 011 ready）

> 本页是 ACT-ITEM-09-011 的 **011-G** 唯一开工入口。实现者只读本页、CTR-ITEM-09-032、已验收 [`011-F`](./WO-ITEM-09-011-F.md)、18-003-B exact-ref get 姿势、CTR-002 `BOARD_NOT_FOUND`。这是一份可独立观察的 **Application** 切片：按 exact `boardRef` 从 AtomicStore 读回 011-F persist-intent。**必须复用** `TASK_BOARD_ENTRY_STORE_CODEC`。**不是** journal。**不是** 发明 `goal-entry`。**不是** silent latest。**不是** Host 发网。**不得把 011 / 002 / 001 整页标 ready。** 不得改 011-A～F 产品函数体。不得占用 `FX-ITEM-09-001`～`030`。字母是 **`G`**。

> 后继 owner 裁决（不改写本页 accepted 历史）：下文证明的 legacy exact-ref read继续是兼容行为。实现 `CTR-ITEM-09-041` 时，本文件在 WO-002 exact allowlist内重构为 injected Board query/Goal projection consumer；不再接收 Store/owner或导入 codec。合法 legacy exact row仍返回原 persistIntent、write=0；只有普通 Board get/list/mutate/subscribe与Goal write在无可信 create/Run seed时返回 `BOARD_MIGRATION_REQUIRED`。继续禁止 silent latest。

### CTR-ITEM-09-041 consumer replacement（实现 002 时生效）

```ts
type GetBoardGoalValueV1 =
  | Readonly<{goal:GoalSpec;boardRef:ExactRef<"task-board">;storeRevision:number}>
  | Readonly<{persistIntent:BoardGoalPersistIntentV1;boardRef:ExactRef<"task-board">;storeRevision:number}>;
interface BoardGoalQueryPort {getGoal(input:Readonly<{boardRef:ExactRef<"task-board">}>):
  Promise<TaskBoardResultV1<GetBoardGoalValueV1>>}
function getBoardGoalWriteV1(input: Readonly<{application:BoardGoalQueryPort;
  boardRef:ExactRef<"task-board">}>): ReturnType<BoardGoalQueryPort["getGoal"]>;
```

root closed keys只有 `application/boardRef`。root/application method/boardRef malformed、extra或accessor=`GOAL_INVALID`，application调用0；合法输入只委托一次且不读 Store，consumer不得改写application返回的closed status或让raw rejection越界。authoritative行无 goal=`GOAL_NOT_SET`；有Goal时返回 logical boardRef和 `storeRevision=StoredEnvelope.ref.revision`。合法 legacy行要求请求ref与顶层/intent逻辑 boardRef逐字段相等，返回 accepted原 `{persistIntent,boardRef,storeRevision:physicalRevision}`、write=0；请求逻辑revision不得被物理revision替代。missing/stale仍 `BOARD_NOT_FOUND`，不得 silent latest。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-011` 切片 `09-011-G` / `CTR-ITEM-09-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 7/7 + 011-F 6/6；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `getBoardGoalWriteV1`。**不覆盖** journal、list、Goal 投影、011 整页 |
| 已完成前置 | `WO-ITEM-09-011-F` `done/accepted`。必须复用 011-F codec |
| 直接后继 | `WO-ITEM-09-002` 收口 authoritative query；Goal public/composition另由 011 parent后继设计，011 整页仍 blocked |
| 迁移分类 | `适配复用` 011-F codec + 18-003-B exact-ref get；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 011-F persist-intent 落盘 | **closed** |
| `02` journal / ITEM-04 outbox | **out of scope** |
| `03` `goal-entry` / Goal 投影 / silent latest | **out of scope** |
| `04` 011 / 002 / 001 整页 | **out of scope** |

本页关闭 011 leftover 的 **exact-ref get persist-intent 半边**。不把 011 标 ready。

## 1. 功能与目标

调用方给出 `store` + Runtime owner + exact `boardRef`。本刀只读。

### 1.1 leftover 钉

- 根闭集：`store`、`runtimeOwner`、`boardRef`
- `store` 必须有 `get`。不要求 `commit`
- `runtimeOwner`：闭集 `{appId,ownerSubjectId}`（kernel `OwnerScope` leftover）
- `boardRef` 闭集 `{kind,id,revision}`：`kind="task-board"`；id 与 011-C 同构 `1..256` UTF-8 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 `1..2147483647`，禁 `-0`
- 复用 011-F `TASK_BOARD_ENTRY_STORE_CODEC`，`kind="task-board-entry"`，不发明第二 codec / `goal-entry`
- `store.get({ owner: runtimeOwner, kind, id: boardRef.id, codec })`
- 无行：`BOARD_NOT_FOUND`
- 行在，但 `boardRef.revision !== persistIntent.boardRef.revision`，或 envelope `boardRef` 与请求 id / persist-intent 对不上：`BOARD_NOT_FOUND`。**禁止 silent latest**
- 011-E persistIntent **无 owner 字段**。跨 owner AtomicStore miss = `BOARD_NOT_FOUND`。不发明 `GOAL_SCOPE_DENIED`，不读 `persistIntent.owner`
- extra-key / 非法 store / 非法 owner / 非法 ref → `GOAL_INVALID`，get=0
- Store `get` 抛错：`GOAL_INVALID`
- 不 persist、不 `commit`、不调 011-E
- 无 `Date`；不 import `host/` 路径、`storage/`、`session/**`、`agent/**`、`character/**`
- **禁止**改 011-F 产品函数体
- 不发 `BOARD_REVISION_CONFLICT` / `GOAL_NOT_SET` / `GOAL_NOT_FOUND`

成功 `{ status:"ok", value:{ persistIntent, boardRef, storeRevision } }`。`boardRef` 取 envelope 已存 ref。

### 1.2 非目标

journal；list；Goal 投影；`goal-entry`；011 整页。

## 2. 必要背景与系统边界

A-40：Goal 是 Board 字段。CTR-002：缺行 `BOARD_NOT_FOUND`。BEH-016：exact ref，禁止 latest。`taskboard/application` 只许 kernel 或同域 domain/application/ports。

## 3. 架构位置与调用链

```text
getBoardGoalWriteV1({ store, runtimeOwner, boardRef })
→ 闭集核验
→ store.get task-board-entry / task-board-entry-v1
→ exact revision 核验
→ persistIntent + boardRef + storeRevision
```

无 public facade。无 Host 发网。无写。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-F.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-G.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/application/get-goal.ts
packages/sdk/test/fixtures/item-09/get-goal.v1.json
packages/sdk/test/item-09/p0/get-goal.test.ts
```

禁止改 011-A～F 产品函数体。禁止占用 `FX-ITEM-09-001`～`030`。禁止把 011 / 002 / 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `callback` / `grant` / `latest` / `owner` / `current` / `fingerprint` / `command` / `envelope` / `goal`。

## 5. Contract

### CTR-ITEM-09-032

**Surface：** `packages/sdk/src/taskboard/application/get-goal.ts#getBoardGoalWriteV1`。无 public export。

**输入 / 输出：** store + owner + exact boardRef → persistIntent + boardRef + storeRevision。

**稳定错误：** `GOAL_INVALID`、`BOARD_NOT_FOUND`。不发 `BOARD_REVISION_CONFLICT`、`GOAL_NOT_SET`、`GOAL_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-09-031`。011-F 回归。后继 journal。不要冻 011 整页。

**版本：** `1`。journal / `goal-entry` / silent latest / 标 011 ready 为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只读一行。无 `Date`。不写。跨 owner miss = `BOARD_NOT_FOUND`。

## 7. 验收

`get-goal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-031",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `get-after-set` | persist 后再 get → `ok`，同一 persistIntent，`storeRevision=1` |
| `missing` | 缺行 → `BOARD_NOT_FOUND`，`getCalls=1` |
| `extra-key` | 根 extra → `GOAL_INVALID`，`getCalls=0` |

另证：有行且请求 revision 对不上 → `BOARD_NOT_FOUND`，禁止 silent latest；异 runtimeOwner → `BOARD_NOT_FOUND`；源码必须使用 `TASK_BOARD_ENTRY_STORE_CODEC`；不含 `persistBoardGoalWriteV1` / `goal-entry` / `new Date` / `from "../../session` / `from "../../host` / `from "../../storage`。011-F 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/get-goal.test.ts packages/sdk/test/item-09/p0/persist-goal.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/application/get-goal.ts packages/sdk/test/item-09/p0/get-goal.test.ts
git diff --check -- packages/sdk/src/taskboard/application/get-goal.ts packages/sdk/test/fixtures/item-09/get-goal.v1.json packages/sdk/test/item-09/p0/get-goal.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] Application get；必须复用 011-F codec；不发明 `goal-entry`
- [x] persist 后 get 同一 persistIntent；缺行 / stale revision `BOARD_NOT_FOUND`；extra-key 写 0
- [x] 不改 011-F 产品；011 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 journal / `goal-entry` / silent latest / 把 011 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。011 整页仍 blocked。
2. 新建 `get-goal.ts` + FX-031 + focused。
3. 跑 §7。不得 commit。
