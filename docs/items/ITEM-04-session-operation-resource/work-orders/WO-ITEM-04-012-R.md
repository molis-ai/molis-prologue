# WO-ITEM-04-012-R Session directory continuation page 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-R** 唯一开工入口。实现者只读本页、CTR-ITEM-04-084、已验收 [`012-N`](./WO-ITEM-04-012-N.md)、[`012-P`](./WO-ITEM-04-012-P.md)、[`012-Q`](./WO-ITEM-04-012-Q.md)、[`012-L`](./WO-ITEM-04-012-L.md)、[`012-M`](./WO-ITEM-04-012-M.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.2 / §4.3。这是 directory 的 **continuation page**半边：只返回严格排在 cursor 之后的条目。**不**编 nextCursor、**不** HMAC、**不**发明 queryDigest、**不** list Port、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`093`。字母是 **`R`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-R` / `CTR-ITEM-04-084` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryContinuationPageV1`。**不覆盖** nextCursor / HMAC / list Port / 012-A 整页 |
| 已完成前置 | 012-N bind；012-P 窗口；012-Q after；012-L entry；012-M 首页过滤字面 |
| 直接后继 | list Application / nextCursor。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.2 / §4.3；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-N / 012-P / 012-Q / 012-L / 012-M 过滤字面 | **closed** |
| `02` HMAC / nextCursor / queryDigest / Port | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **continuation page**半边。`nextCursor` / Application 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryContinuationPageV1(input)`：

1. 闭集键恰好 `schemaVersion, query, cursor, entries`。`schemaVersion` 恰好 `1`。
2. 先 `compileSessionDirectoryCursorBindV1({schemaVersion:1, query, cursor})`。其 error 原码返回（`SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED` | `CURSOR_INVALID`）。
3. `cursor` 再过 `compileSessionDirectoryCursorWindowV1`。失败 → `CURSOR_INVALID`（012-N 只走 012-I，越界由本步关）。
4. `entries` 必须是 `Array.prototype` 数组。
5. 对每个 raw entry：
   - `classifySessionDirectoryAfterCursorV1({schemaVersion:1, cursor, observation: raw})`
   - `CURSOR_INVALID` / `SESSION_INVALID` 原码失败整页
   - `before` / `equal` 丢弃
   - `after` 再过 `compileSessionDirectoryEntryV1`；失败 → `SESSION_INVALID`
6. 过滤（与 012-M §1.4 / 012-A §4.2 同文，不得另发明）：`entry.state` ∈ bind.query.states；若 query 有 `persistence` 则相等；若有 `updatedAfterMs` 则 `entry.updatedAtMs > updatedAfterMs`。
7. 排序：`compileSessionDirectorySortPrimaryV1` 的 `primary`；方向恒 descending；并列 `ref.id` UTF-16 升序，再 `ref.revision` 降序。
8. 截断：最多 `bind.query.limit` 条。输出 **无** `nextCursor`。
9. extra-key / `title` / `token` / `Date` / 非 data descriptor → `SESSION_INVALID`。

合法输出冻结：`{ schemaVersion:1, items }`。`items` 是冻结数组，元素为 012-L 冻结 entry。

必须调用 012-N / 012-P / 012-Q / 012-L / 012-H。不得复制 012-Q 比较。禁止 HMAC / `Date.now` / 发明 queryDigest / 编 nextCursor。

### 1.1 非目标

nextCursor、HMAC token、queryDigest 公式、list Port、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.3：continuation 只返回严格排在 last tuple 之后的 rows。012-M 只做首页、无 cursor。本刀不调用 012-M（它会先 `limit` 切掉后页）。012-L `active-legal`：`lastActivityAtMs=500`、`id=sess1`、`revision=2`。

## 3. 架构位置

```text
future listDirectory continuation
→ compileSessionDirectoryContinuationPageV1
→ 012-N bind + 012-P window + 012-Q after
→ items (no nextCursor)
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-continuation-page.ts
packages/sdk/test/item-04/session-directory-continuation-page.test.ts
packages/sdk/test/fixtures/item-04/session-directory-continuation-page.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-R.md
```

禁止改 012-C～Q 产品、roadmap。禁止占用 `FX-009` / `080`～`093`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryContinuationPageV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED` | `CURSOR_INVALID`。

## 5. Contract

### CTR-ITEM-04-084

**Surface：** Domain `compileSessionDirectoryContinuationPageV1`。无 public export。

**输入 / 输出：** query + cursor + entries → `{schemaVersion:1, items}`。只含 012-Q `after`。

**稳定错误：** `SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED` | `CURSOR_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-094`。后继 list Application。不得当 HMAC / nextCursor 已通。

**版本：** `1`。发明 HMAC / nextCursor / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。空 `items` 合法。不得输出 `nextCursor`。

## 7. 验收

fixture `FX-ITEM-04-094`。至少：

- `after-keep`：cursor 落在 sess1/500/2；entries 含该条 + 一条更后（例如 lastActivity 400 / id sess2）→ 只返回后一条
- `equal-drop`：仅 equal tuple → `items=[]`
- `limit-cut`：两条 after，`limit=1` → 1 条
- `sort-mismatch`：query.sort ≠ cursor.sort → `CURSOR_INVALID`
- `over-bound`：`lastPrimaryAtMs > snapshotUpperBoundAtMs` → `CURSOR_INVALID`
- `favorite-false`：query 带 `favorite:false` → `SESSION_FILTER_UNSUPPORTED`

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-continuation-page.test.ts packages/sdk/test/item-04/session-directory-after-cursor.test.ts packages/sdk/test/item-04/session-directory-first-page.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-continuation-page.ts packages/sdk/test/item-04/session-directory-continuation-page.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 只保留 `after`；`equal`/`before` 丢弃；无 `nextCursor`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；012-Q 回归 8/8；012-M 回归 6/6；allowlist tsc 0；`ARCHITECTURE_VALID`。调用 012-N / 012-P / 012-Q / 012-L / 012-H。未调用 012-M。输出无 `nextCursor`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、queryDigest、nextCursor、list Port、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
