# WO-ITEM-09-002-N listNodes 002-M+afterCursor 信封 Domain（抽出 002-M / identity 1..256 / 无 persist）

> 本页是 ACT-ITEM-09-002 的 **002-N** 唯一开工入口。实现者只读本页、CTR-ITEM-09-048、公共类型 `ListBoardNodesInput` 的 002-M 三键 + `afterCursor`、已验收 [`002-M`](./WO-ITEM-09-002-M.md)、已验收 [`002-A`](./WO-ITEM-09-002-A.md) 的 identity 界。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ states, boardRef, limit, afterCursor }` → **必须抽出** 002-M 三键。**不是** 002-M 再包一层 limit。**不是** 独立 `{ afterCursor }` wrap。**不是** 抽出 002-L。**不是** wrapping 002-M leftover-pin afterCursor。**不是** leftover 钉 cursor digest tag/FRAME。**不是** persist。**不是** 002 整页。**不是** classify 微 WO。**不得把 002 / 001 / 003 整页标 ready。** 不得改 001-A～D / 002-A～M / 003-A～I 产品函数体。不得占用 `FX-ITEM-09-001`～`042`。字母是 **`N`**。路径 `WO-ITEM-09-002-N`。不得用 JOIN。不得用 O。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-N` / `CTR-ITEM-09-048` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateBoardListCursorV1`。**不覆盖** cursor digest tag / persist / wrapping 002-M leftover-pin afterCursor / 002 整页 |
| 已完成前置 | `WO-ITEM-09-002-M` `done/accepted`。本刀必须调用 002-M。不得把 `afterCursor` 喂给 002-M。**禁止**调用 002-L / 002-K / 001-B / kernel `validateExactRef` |
| 直接后继 | leftover persist / cursor digest tag 仍开。不得把 002 / 001 / 003 标 ready |
| 迁移分类 | `适配复用` 002-M 抽出纪律 + identity leftover（UTF-8 `1..256`，无 NUL / unpaired surrogate）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 002-M 三键 + `afterCursor` identity leftover | **closed**（本刀 leftover 钉 UTF-8 `1..256`，无 NUL / unpaired surrogate；不算 digest） |
| `02` cursor digest tag / persist | **out of scope** |
| `03` wrapping 002-M leftover-pin afterCursor / 独立 `{ afterCursor }` / 缺 afterCursor 退回 002-M | **out of scope** |
| `04` 002 / 001 / 003 整页 | **out of scope** |

本页关闭 002 leftover 的 **listNodes 002-M+afterCursor 信封 Domain** 半边。不把 002 标 ready。persist / digest tag 仍开。禁止独立 `{ afterCursor }` wrap。禁止可选缺省退回 002-M（缺 `afterCursor` 必须 `LIMIT_INVALID`）。禁止发明 `LIST_CURSOR_INVALID` / `CURSOR_INVALID` / `BOARD_REF_INVALID`。禁止 leftover 钉 cursor digest tag/FRAME。禁止 leftover 钉 persist。禁止 wrapping 002-M leftover-pin afterCursor。禁止 wrapping 002-A leftover-pin afterCursor。禁止 dual-required。禁止调用 002-L / 002-K / 001-B / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。

002-M 已收口三键，把 `afterCursor` 当 extra（FORBIDDEN 含 `afterCursor`）。公共类型 `ListBoardNodesInput.afterCursor` 已写 `string`；digest tag/FRAME 未钉到本 Domain，本刀 leftover 钉 identity，不算 digest。本刀 leftover 钉该 identity 为 listNodes 信封必填键（sequential **一枚 NEW 键**）。`persist` 仍 extra。本刀独立可观察：002-M 合法三键对本刀非法。本刀合法四键对 002-M 非法。缺 `afterCursor` 不得退回 002-M。缺 `limit` 必须 `LIMIT_INVALID`，不得 wrapping 002-M leftover-pin afterCursor。002-L 合法两键对本刀非法。

## 1. 功能与目标

给 listNodes 一条同步 Domain：closed 四键 → 抽出 002-M 三键，leftover 钉 `afterCursor` identity，冻结 002-M 成功值 + `afterCursor` 或稳定错误。不算 digest，不 persist。

### 1.1 leftover 钉

根闭集恰好四键：`{ states, boardRef, limit, afterCursor }`。

LEGAL_N = LEGAL_M + `afterCursor:"cur.1"`。LEGAL_M 取自 `FX-ITEM-09-039` `legal-min`。

- **必须**调用 `validateBoardListLimitV1`。只传 002-M 三键。002-M 错误原样返回。**禁止**把 `afterCursor` 放进喂给 002-M 的对象
- **禁止**整包喂 002-M。**禁止**独立 `{ afterCursor }`。**禁止**调用 `validateBoardListBoardRefV1` / `validateBoardQueryLimitV1` / `validateBoardNodeStatesFilterV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `afterCursor` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。本刀本地检查
- extra including `persist` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `LIMIT_INVALID`
- 002-M 合法三键缺 `afterCursor` → 本刀 `LIMIT_INVALID`
- 本刀合法四键对 002-M 非法
- 缺 `limit` 不得 wrapping 002-M leftover-pin afterCursor
- 空串 / 超长 / NUL / unpaired surrogate → `LIMIT_INVALID`
- 不发明 `LIST_CURSOR_INVALID` / `CURSOR_INVALID` / `BOARD_REF_INVALID`
- **禁止** leftover 钉 persist / Date / digest tag
- **禁止** wrapping 002-M leftover-pin afterCursor
- **禁止** dual-required。本刀只 NEW `afterCursor`

成功 `{ status:"ok", value:{ states, boardRef, limit, afterCursor } }`，前三键为 002-M frozen 成功值。成功值不得含 `persist` / `cursor`。

调用顺序：根四键 → 抽出 002-M 三键 → `validateBoardListLimitV1` → identity 检查 `afterCursor`。002-M 失败不得再验 cursor。

### 1.2 非目标

cursor digest tag；persist；抽出 002-L；独立 `{ afterCursor }` wrap；缺 afterCursor 退回 002-M；wrapping 002-M leftover-pin afterCursor；002 整页。

## 2. 必要背景与系统边界

公共类型已写死 `ListBoardNodesInput.afterCursor?: string`。digest tag/FRAME 未钉到本 Domain。002-M FORBIDDEN 含 `afterCursor`。架构 `classifyPath` 只认 `taskboard/core/domain/`。002-M 三键信封保持关闭。本刀不解 persist / digest / Date。不发 `CURSOR_INVALID`（那是 002 service opaque cursor）。

## 3. 架构位置与调用链

```text
validateBoardListCursorV1(LEGAL_N)
→ 根四键
→ extract 002-M 三键
→ validateBoardListLimitV1
→ afterCursor identity UTF-8 1..256
→ freeze 002-M value + afterCursor
   或 LIMIT_INVALID / 002-M 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：002-M。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-M.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-N.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/taskboard/core/domain/list-nodes-cursor.ts
packages/sdk/src/taskboard/core/index.ts
packages/sdk/test/fixtures/item-09/list-nodes-cursor.v1.json
packages/sdk/test/item-09/p0/list-nodes-cursor.test.ts
```

禁止改 001-A～D / 002-A～M / 003-A～I 产品函数体。禁止占用 `FX-ITEM-09-001`～`042`。禁止把 002 / 001 / 003 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`persist` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-048

**Surface：** `packages/sdk/src/taskboard/core/domain/list-nodes-cursor.ts#validateBoardListCursorV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen 002-M 成功值 + `afterCursor`。`afterCursor` leftover identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不算 digest。

**稳定错误：** `LIMIT_INVALID` 及 002-M 原样码。本切片不发 `LIST_CURSOR_INVALID` / `CURSOR_INVALID` / `BOARD_REF_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-043`。002-M 回归。不要冻 002 整页。

**版本：** `1`。cursor digest tag / persist / wrapping 002-M leftover-pin afterCursor / 独立 `{ afterCursor }` / 整包喂 002-M / 缺 afterCursor 退回 002-M / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。空 cursor 不是默认生成。

### BEH-ITEM-09-032

Given 002-M 合法三键 + `afterCursor` identity，When `validateBoardListCursorV1`，Then frozen 四键。Given 缺 `afterCursor` 或 extra `persist`，Then `LIMIT_INVALID`。Host command 增量=0。

## 7. 验收

`list-nodes-cursor.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-043",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 002-M 三键 + `afterCursor="cur.1"` → `ok` |
| `extra-persist` | 根含 `persist` → `LIMIT_INVALID` |
| `missing-cursor` | 无 `afterCursor`（002-M 三键）→ `LIMIT_INVALID` |
| `missing-limit` | 有 `afterCursor`、无 `limit` → `LIMIT_INVALID` |
| `empty-cursor` | `afterCursor=""` → `LIMIT_INVALID` |
| `extra-root` | 根含 `fingerprint` → `LIMIT_INVALID` |
| `extra-execute` | 根含 `execute` → `LIMIT_INVALID` |

另证：源码必须含 `validateBoardListLimitV1`。源码不得含 `validateBoardListBoardRefV1` / `validateBoardQueryLimitV1` / `validateBoardNodeStatesFilterV1` / `validateExactRef` / `LIST_CURSOR_INVALID` / `CURSOR_INVALID` / `BOARD_REF_INVALID` / `sha256Digest` / `new Date`。002-M 回归仍绿。002-M 合法三键对本刀非法。本刀合法四键对 002-M 非法。LEGAL_L + `afterCursor` 缺 `limit` 为本刀 `LIMIT_INVALID`（不得 wrapping 002-M leftover-pin afterCursor）。UTF-8 257 / NUL / unpaired surrogate 在 focused TS 另证 `LIMIT_INVALID`，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/list-nodes-cursor.test.ts packages/sdk/test/item-09/p0/list-nodes-limit.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 digest tag / leftover 钉 persist / wrapping 002-M leftover-pin afterCursor / 调用 002-L / 001-B 产品 / 独立 `{ afterCursor }` wrap / 缺 afterCursor 退回 002-M / 把 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

002-M accepted → 冻结 CTR-ITEM-09-048 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
