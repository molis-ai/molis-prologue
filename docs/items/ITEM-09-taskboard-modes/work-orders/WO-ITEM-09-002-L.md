# WO-ITEM-09-002-L listNodes 002-K+boardRef 信封 Domain（抽出 002-K / ExactRef task-board / 无 persist）

> 本页是 ACT-ITEM-09-002 的 **002-L** 唯一开工入口。实现者只读本页、CTR-ITEM-09-039、公共类型 `ListBoardNodesInput` 的 `states?` + `boardRef`、已验收 [`002-K`](./WO-ITEM-09-002-K.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ states, boardRef }` → **必须抽出** `{ states }` 调用 `validateBoardNodeStatesFilterV1`。**不是** 002-K 再包一层 states。**不是** 独立 `{ boardRef }` wrap。**不是** leftover 钉 `limit`。**不是** leftover 钉 `afterCursor`。**不是** persist。**不是** 002 整页。**不是** classify 微 WO。**不得把 002 / 001 / 003 整页标 ready。** 不得改 001-A～D / 002-A～K / 003-A～G 产品函数体。不得占用 `FX-ITEM-09-001`～`037`。字母是 **`L`**。路径 `WO-ITEM-09-002-L`。不得用 JOIN。不得用 M。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-L` / `CTR-ITEM-09-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 002-K 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateBoardListBoardRefV1`。**不覆盖** limit / afterCursor / persist / 002 整页 |
| 已完成前置 | `WO-ITEM-09-002-K` `done/accepted`。本刀必须调用 002-K。不得把 `boardRef` 喂给 002-K。**禁止**调用 001-B / 001-D / 002-A / kernel `validateExactRef` |
| 直接后继 | leftover listNodes 002-L+limit 信封已由 [`WO-ITEM-09-002-M`](./WO-ITEM-09-002-M.md) 领取。extra `limit` 仍为本刀 extra。leftover afterCursor / persist 仍开。002 整页仍 blocked。不得把 002 / 001 / 003 标 ready |
| 迁移分类 | `适配复用` 002-K 抽出纪律 + ExactRef leftover（003-C `runRef` 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 两键 `{ states, boardRef }` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"task-board"`） |
| `02` limit / afterCursor / persist | **out of scope** |
| `03` 独立 `{ boardRef }` / 缺 boardRef 退回 002-K / wrapping 001-B leftover-pin boardRef | **out of scope** |
| `04` 002 / 001 / 003 整页 | **out of scope** |

本页关闭 002 leftover 的 **listNodes 002-K+boardRef 信封 Domain** 半边。不把 002 标 ready。limit / afterCursor / persist 仍开。禁止独立 `{ boardRef }` wrap。禁止缺 `boardRef` 退回 002-K。禁止 leftover 钉 `limit`。禁止 leftover 钉 `afterCursor`。禁止 dual-required。禁止调用 001-B。禁止发明 `BOARD_REF_INVALID` / `STATES_INVALID`。错误码沿用 002-K：`LIMIT_INVALID`。不发 `BOARD_NOT_FOUND`（无 lookup）。

002-K 已收口 `{ states }`，FORBIDDEN 含 `boardRef`。公共类型 `ListBoardNodesInput.boardRef: ExactRef<"task-board">` 已写。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential **一枚 NEW 键**）。`limit` 仍 extra。本刀独立可观察：002-K 合法 `{ states }` 对本刀非法。本刀合法两键对 002-K 非法。

## 1. 功能与目标

给 listNodes 一条同步 Domain：closed 两键 → 抽出 `{ states }`，leftover 钉 `boardRef` ExactRef `"task-board"`，冻结 002-K 成功值 + `boardRef` 或稳定错误。不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好两键：`{ states, boardRef }`。

LEGAL_L = `{ states:[], boardRef:{kind:"task-board",id:"board.1",revision:1} }`。LEGAL_K 取自 `FX-ITEM-09-024` `legal-empty`。

- **必须**调用 `validateBoardNodeStatesFilterV1`。只传 `{ states }`。002-K 错误原样返回。**禁止**把 `boardRef` 喂给 002-K
- `boardRef` leftover 钉 ExactRef `"task-board"` 三键 `{kind,id,revision}`：`kind==="task-board"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`
- extra including `limit` / `afterCursor` / `cursor` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `LIMIT_INVALID`
- 002-K 合法一键缺 `boardRef` → 本刀 `LIMIT_INVALID`
- 本刀合法两键对 002-K 非法
- 不发明 `BOARD_REF_INVALID` / `STATES_INVALID`
- **禁止** leftover 钉 limit / afterCursor / persist
- **禁止** dual-required。本刀只 NEW `boardRef`
- **禁止**调用 `validateBoardQueryLimitV1` / `validateExactRef` / `sha256Digest` / `new Date`

成功 `{ status:"ok", value:{ states, boardRef } }`，`states` 为 002-K frozen 成功值。成功值不得含 `limit` / `afterCursor`。

### 1.2 非目标

limit；afterCursor；persist；002 整页；lookup Board。

## 2. 必要背景与系统边界

`ListBoardNodesInput.boardRef` 已写 `ExactRef<"task-board">`。002-K FORBIDDEN 含 `boardRef`。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
validateBoardListBoardRefV1(LEGAL_L)
→ 根两键
→ extract { states }
→ validateBoardNodeStatesFilterV1
→ boardRef ExactRef "task-board"
→ freeze 002-K value + boardRef
   或 LIMIT_INVALID / 002-K 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-K.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-L.md
packages/sdk/src/taskboard/domain/list-nodes-board-ref.ts
packages/sdk/test/fixtures/item-09/list-nodes-board-ref.v1.json
packages/sdk/test/item-09/p0/list-nodes-board-ref.test.ts
```

禁止改 001-A～D / 002-A～K / 003-A～G 产品函数体。禁止占用 `FX-ITEM-09-001`～`037`。禁止把 002 / 001 / 003 整页标 ready。数字字面不得下划线。禁止改 `roadmap.md`。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`limit` / `afterCursor` / `cursor` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-039

**Surface：** `packages/sdk/src/taskboard/domain/list-nodes-board-ref.ts#validateBoardListBoardRefV1`。无 public export。

**输入 / 输出：** closed `{ states, boardRef }` → frozen 002-K 成功值 + `boardRef`。`boardRef` leftover ExactRef `"task-board"`。

**稳定错误：** `LIMIT_INVALID` 及 002-K 原样码。不发 `BOARD_NOT_FOUND` / `BOARD_REF_INVALID` / `STATES_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-038`。002-K 回归。不要冻 002 整页。

**版本：** `1`。limit / afterCursor / persist / 独立 `{ boardRef }` / 整包喂 002-K / 缺 boardRef 退回 002-K / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`list-nodes-board-ref.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-038",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `{states:[], boardRef={kind:"task-board",id:"board.1",revision:1}}` → `ok` |
| `missing-ref` | 仅 `{states:[]}` → `LIMIT_INVALID` |
| `wrong-kind` | `boardRef.kind="agent-run"` → `LIMIT_INVALID` |
| `extra-limit` | 根含 `limit` → `LIMIT_INVALID` |
| `extra-cursor` | 根含 `afterCursor` → `LIMIT_INVALID` |
| `unknown-state` | `states=["worker"]` + 合法 boardRef → `LIMIT_INVALID` |
| `extra-root` | 根含 `fingerprint` → `LIMIT_INVALID` |
| `extra-persist` | 根含 `persist` → `LIMIT_INVALID` |

另证：源码必须含 `validateBoardNodeStatesFilterV1`。源码不得含 `validateBoardQueryLimitV1` / `validateExactRef` / `BOARD_NOT_FOUND` / `BOARD_REF_INVALID` / `STATES_INVALID` / `sha256Digest` / `new Date`。002-K 回归仍绿。002-K 合法一键对本刀非法。本刀合法两键对 002-K 非法。`boardRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/list-nodes-board-ref.test.ts packages/sdk/test/item-09/p0/node-states-filter.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/list-nodes-board-ref.ts packages/sdk/test/item-09/p0/list-nodes-board-ref.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/list-nodes-board-ref.ts packages/sdk/test/fixtures/item-09/list-nodes-board-ref.v1.json packages/sdk/test/item-09/p0/list-nodes-board-ref.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 002-K；抽出 `{ states }`；leftover 钉 `boardRef`；不 persist；不钉 limit / afterCursor；不发明 `BOARD_REF_INVALID`
- [x] legal-min 合法；missing-ref / wrong-kind / extra limit/cursor/root/persist / unknown-state 为 `LIMIT_INVALID`
- [x] 不改 002-K 产品；002 / 001 / 003 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 limit / leftover 钉 afterCursor / 调用 001-B / 独立 `{ boardRef }` / 缺 boardRef 退回 002-K / 把 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。002 整页保持 blocked。
