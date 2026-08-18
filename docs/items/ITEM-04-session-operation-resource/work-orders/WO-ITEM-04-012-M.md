# WO-ITEM-04-012-M Session directory P0 首页投影半边

> 本页是 ACT-ITEM-04-012-A 的 **012-M** 唯一开工入口。实现者只读本页、CTR-ITEM-04-079、已验收 [`012-J`](./WO-ITEM-04-012-J.md)/[`012-L`](./WO-ITEM-04-012-L.md)/[`012-H`](./WO-ITEM-04-012-H.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.2。这是 directory 的 **P0 首页投影**半边：规范化 query + 已编译 entry → 过滤 / 排序 / `limit`。**不**编 cursor、**不** queryDigest、**不** list Port、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`088`。字母是 **`M`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-M` / `CTR-ITEM-04-079` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryFirstPageV1`。**不覆盖** nextCursor / HMAC / list Port / 012-A 整页 |
| 已完成前置 | 012-J query；012-L entry；012-H sort 主字段 |
| 直接后继 | get/list Application。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.2；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-J / 012-L / 012-H | **closed** |
| `02` cursor / queryDigest / native window | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **首页投影**半边。`nextCursor` / Application 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryFirstPageV1(input)`：

1. 闭集键恰好 `schemaVersion, query, entries`。`schemaVersion` 恰好 `1`。
2. `query` 必须过 `compileSessionDirectoryQueryV1`。
3. `entries` 必须是 `Array.prototype` 数组；每项必须过 `compileSessionDirectoryEntryV1`。任一项失败 → `SESSION_INVALID`。
4. 过滤：`entry.state` ∈ query.states；若 query 有 `persistence` 则相等；若有 `updatedAfterMs` 则 `entry.updatedAtMs > updatedAfterMs`（不是 `>=`）。
5. 排序：`compileSessionDirectorySortPrimaryV1` 的 `primary` 从 entry 取值；方向恒 descending；并列按 `ref.id` UTF-16 升序，再 `ref.revision` 降序。
6. 截断：最多 `query.limit` 条。输出 **无** `nextCursor`。
7. extra-key / `cursor` / `title` / `Date` / 非 data descriptor → `SESSION_INVALID`。

合法输出冻结：`{ schemaVersion:1, items }`。`items` 是冻结数组，元素为 012-L 冻结 entry。

必须调用 012-J / 012-L / 012-H，不得复制 filter/sort 表。禁止发明 queryDigest。禁止 HMAC。

### 1.1 非目标

cursor token、queryDigest、list Port、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.2：page 最多 `limit` 项。本刀只做首页，不断页。ITEM-04 独占 `session/**`。

## 3. 架构位置

```text
future listDirectory first page
→ 012-J query
→ 012-L entries
→ 012-H primary
→ frozen items, no cursor
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-first-page.ts
packages/sdk/test/item-04/session-directory-first-page.test.ts
packages/sdk/test/fixtures/item-04/session-directory-first-page.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-M.md
```

禁止改 012-C～L 产品、roadmap。禁止占用 `FX-009` / `080`～`088`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryFirstPageV1(input: unknown): Result;
```

稳定错误仅 `SESSION_INVALID`。012-J 的 `SESSION_FILTER_UNSUPPORTED` 原码返回。

## 5. Contract

### CTR-ITEM-04-079

**Surface：** Domain `compileSessionDirectoryFirstPageV1`。无 public export。

**输入 / 输出：** query + entries → 冻结首页 `items`。P1 filter 原码。其它 → `SESSION_INVALID`。

**稳定错误：** `SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED`。

**Mock / 消费方：** `FX-ITEM-04-089`。后继 list。不得当 cursor/list Port 已通。

**版本：** `1`。发明 nextCursor/HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。

## 7. 验收

fixture `FX-ITEM-04-089`。至少：`limit-cut`；`filter-state`；`favorite-false`；`extra-key`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-first-page.test.ts packages/sdk/test/item-04/session-directory-entry.test.ts packages/sdk/test/item-04/session-directory-query.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-first-page.ts packages/sdk/test/item-04/session-directory-first-page.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 过滤/排序/limit 成立；无 nextCursor；P1 filter 原码
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 6/6；012-L 回归 5/5；012-J 回归 8/8；allowlist tsc 0；`ARCHITECTURE_VALID`。P2：并列 id/revision、persistence 过滤、`lastActivity≠updatedAt` 未进 fixture。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 cursor、queryDigest、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
