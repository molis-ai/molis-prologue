# WO-ITEM-09-002-M listNodes 002-L+limit 信封 Domain（抽出 002-L / 调用 001-B / 无 persist）

> 本页是 ACT-ITEM-09-002 的 **002-M** 唯一开工入口。实现者只读本页、CTR-ITEM-09-040、公共类型 `ListBoardNodesInput` 的 002-L 两键 + `limit`、已验收 [`002-L`](./WO-ITEM-09-002-L.md)、已验收 [`001-B`](./WO-ITEM-09-001-B.md)。这是一份可独立观察的 **widen** 切片：闭集 `{ states, boardRef, limit }` → **必须抽出** 002-L 两键，且 **只**把 `{ limit }` 交给 `validateBoardQueryLimitV1`。**不是** leftover 钉 `afterCursor`。**不是** persist。**不是** 002 整页。**不得把 002 / 001 / 003 整页标 ready。** 不得改 002-L / 002-K / 001-B 产品函数体。不得占用 `FX-ITEM-09-001`～`038`。字母是 **`M`**。不得用 JOIN。不得用 N。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-M` / `CTR-ITEM-09-040` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`；focused 12/12 + 002-L 12/12 + 001-B 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateBoardListLimitV1`。**不覆盖** afterCursor / persist / 002 整页 |
| 已完成前置 | `002-L` / `001-B` `done/accepted`。必须调用二者。不得把 `limit` 喂给 002-L。不得把整包喂给 001-B |
| 直接后继 | leftover listNodes 002-M+afterCursor 信封已由 [`WO-ITEM-09-002-N`](./WO-ITEM-09-002-N.md) 领取。extra `afterCursor` 仍为本刀 extra。leftover persist / cursor digest tag 仍开。002 整页仍 blocked。不得把 002 / 001 / 003 标 ready |
| 迁移分类 | `适配复用` 002-L 抽出 + 001-B limit leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 002-L 两键 + `limit` | **closed**（本刀 leftover 钉 `1..500`，走 001-B） |
| `02` afterCursor / persist | **out of scope** |
| `03` 002 / 001 / 003 整页 | **out of scope** |

禁止 dual-required。禁止 leftover 钉 `afterCursor`。禁止缺 `limit` 退回 002-L。非法 limit 原样 `LIMIT_INVALID`。不发明 `LIST_LIMIT_INVALID`。

## 1. 功能与目标

给 listNodes 一条同步 Domain：closed 三键 → 抽出 002-L 两键，leftover 钉 `limit` `1..500`（走 001-B），冻结 002-L 成功值 + `limit` 或稳定错误。不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好三键：`{ states, boardRef, limit }`。

LEGAL_M = LEGAL_L + `limit:1`。LEGAL_L 取自 `FX-ITEM-09-038` `legal-min`。

- **必须**调用 `validateBoardListBoardRefV1`，只传 `{ states, boardRef }`。002-L 错误原样返回。**禁止**把 `limit` 喂给 002-L
- **必须**调用 `validateBoardQueryLimitV1`，只传 `{ limit }`。001-B 错误原样返回（`LIMIT_INVALID`）。**禁止**把整包、根对象或 002-L 两键喂给 001-B
- 顺序：根三键 → 抽出 002-L → 001-B。002-L 失败不得再调 001-B
- extra `afterCursor` / `cursor` / `fingerprint` / `persist` → `LIMIT_INVALID`
- 002-L 合法两键缺 `limit` → `LIMIT_INVALID`
- 本刀合法三键对 002-L 非法
- `limit=0` / `501` / 非整数 → 001-B `LIMIT_INVALID`
- 禁止调用 `validateBoardNodeStatesFilterV1`（由 002-L 调）
- 禁止 `validateExactRef` / `sha256Digest` / `new Date`
- **禁止** leftover 钉 afterCursor / persist
- **禁止** dual-required。本刀只 NEW `limit`

成功 `{ status:"ok", value:{ states, boardRef, limit } }`。成功值不得含 `afterCursor` / `persist`。

### 1.2 非目标

afterCursor；persist；002 整页；独立 `{ limit }` wrap；缺 limit 退回 002-L；wrapping 001-B leftover-pin limit；wrapping 002-L leftover-pin limit。

## 2. 必要背景与系统边界

`ListBoardNodesInput.limit` 已写 `number`。001-B 已验收 `limit 1..500`。002-L FORBIDDEN 含 `limit`。架构 `classifyPath` 只认 `taskboard/domain/`。本刀不解 persist / afterCursor / Date。缺 `limit` 不是默认 002-L。

## 3. 架构位置与调用链

```text
validateBoardListLimitV1(LEGAL_M)
→ 根三键
→ extract { states, boardRef }
→ validateBoardListBoardRefV1
→ validateBoardQueryLimitV1({ limit })
→ freeze 002-L value + limit
   或 LIMIT_INVALID / 002-L / 001-B 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：002-L、001-B。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-L.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-M.md
packages/sdk/src/taskboard/domain/list-nodes-limit.ts
packages/sdk/test/fixtures/item-09/list-nodes-limit.v1.json
packages/sdk/test/item-09/p0/list-nodes-limit.test.ts
```

禁止改 002-L / 002-K / 001-B 产品。禁止占用 `FX-ITEM-09-001`～`038`。禁止把 002 / 001 / 003 整页标 ready。数字字面不得下划线。禁止改 `roadmap.md`。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`afterCursor` / `cursor` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-040

**Surface：** `packages/sdk/src/taskboard/domain/list-nodes-limit.ts#validateBoardListLimitV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen 002-L 成功值 + `limit`。`limit` leftover 钉 `1..500`，分类走 001-B。

**稳定错误：** `LIMIT_INVALID` 及 002-L / 001-B 原样码。本切片不发 `LIST_LIMIT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-039`。002-L 回归。001-B 回归。不要冻 002 整页。

**版本：** `1`。afterCursor / persist / 独立 `{ limit }` / 整包喂 002-L 或 001-B / 缺 limit 退回 002-L / leftover 钉 afterCursor / wrapping 001-B leftover-pin limit / wrapping 002-L leftover-pin limit / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。缺 `limit` 不是默认 002-L。

## 7. 验收

闭序：`legal-min`、`extra-cursor`、`missing-limit`、`limit-zero`、`limit-too-big`、`missing-ref`、`extra-persist`、`extra-root`。

`limit-zero` / `limit-too-big` → `LIMIT_INVALID`。`missing-limit`（002-L 两键）→ `LIMIT_INVALID`。

另证：源码含 `validateBoardListBoardRefV1` 与 `validateBoardQueryLimitV1`。不得含 `validateBoardNodeStatesFilterV1` / `validateExactRef` / `new Date`。002-L 合法两键对本刀非法。本刀合法三键对 002-L 非法。`limit=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/list-nodes-limit.test.ts packages/sdk/test/item-09/p0/list-nodes-board-ref.test.ts packages/sdk/test/item-09/p0/query-limit.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/list-nodes-limit.ts packages/sdk/test/item-09/p0/list-nodes-limit.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/list-nodes-limit.ts packages/sdk/test/fixtures/item-09/list-nodes-limit.v1.json packages/sdk/test/item-09/p0/list-nodes-limit.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 必须调用 002-L 与 001-B；不钉 afterCursor；不改 002-L 产品
- [x] 002 / 001 / 003 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 afterCursor / leftover 钉 persist / 独立 `{ limit }` / 缺 limit 退回 002-L / wrapping 001-B leftover-pin limit / wrapping 002-L leftover-pin limit / 把 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。002 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品（除本页与文档同步）。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
