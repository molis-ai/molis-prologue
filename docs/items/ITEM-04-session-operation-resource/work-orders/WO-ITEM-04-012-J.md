# WO-ITEM-04-012-J Session directory P0 query 规范化半边

> 本页是 ACT-ITEM-04-012-A 的 **012-J** 唯一开工入口。实现者只读本页、CTR-ITEM-04-077、已验收 [`012-G`](./WO-ITEM-04-012-G.md)/[`012-H`](./WO-ITEM-04-012-H.md)/[`012-I`](./WO-ITEM-04-012-I.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.2 字面。这是 directory 的 **P0 query 规范化**半边：states / persistence / updatedAfterMs / sort / limit。**不**发明 `queryDigest` preimage、**不**编 cursor、**不** list、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`086`。字母是 **`J`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-J` / `CTR-ITEM-04-077` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryQueryV1`。**不覆盖** queryDigest 公式、list、cursor token、012-A 整页 |
| 已完成前置 | 012-A §4.2 字面；012-G filter 拒绝；012-H sort |
| 直接后继 | queryDigest（须另冻 preimage）。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.2；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §4.2 + 012-G/H | **closed** |
| `02` queryDigest 字节公式 | **out of scope**（012-A 未写死 tag/FRAME） |
| `03` list / cursor token / Host / 12-005 / execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **P0 query 输入规范化**半边（不是 public API 命名）。list / getDirectoryEntry 仍开。不把 012-A 标 ready。

## 1. 功能与目标

012-A §4.2 已写死。`compileSessionDirectoryQueryV1(input)`：

1. 先 `classifySessionDirectoryP0FilterV1`；unsupported / invalid 原码返回（`SESSION_FILTER_UNSUPPORTED` | `SESSION_INVALID`）。
2. 闭集允许键：`schemaVersion, states, persistence, updatedAfterMs, sort, limit`。`schemaVersion` 恰好 `1`。`sort`/`limit` 必填。
3. `states` 缺省 → `["active","archived","purging"]`。出现则：非空、最多 3、无重复、只含三字面；输出按 `active,archived,purging` 排序。
4. `persistence` 缺省则输出不含该键；出现则必须过 `classifySessionPersistenceV1`。
5. `updatedAfterMs` 缺省则输出不含该键；出现则整数 `0..9007199254740991`，拒绝 `-0`。
6. `sort` 必须过 `compileSessionDirectorySortPrimaryV1`。
7. `limit` 整数 `1..100`，拒绝 `-0`。
8. extra-key / `cursor` / `title` / `Date` / 非 data descriptor → `SESSION_INVALID`。
9. `purged` 出现在 states → `SESSION_INVALID`。

合法输出冻结：

`{ schemaVersion:1, states, sort, limit, persistence?, updatedAfterMs? }`

禁止发明 `queryDigest`。禁止 `Date.now`。必须调用 012-G 与 012-H。

### 1.1 非目标

queryDigest 公式、cursor token、list、Host、12-005、标 012-A ready。

## 2. 必要背景

`queryDigest` 的 tag/FRAME 尚未写死，本刀不得发明。ITEM-04 独占 `session/**`。

## 3. 架构位置

```text
future listDirectory
→ classifySessionDirectoryP0FilterV1
→ compileSessionDirectoryQueryV1
→ 012-H sort
→ frozen query
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-query.ts
packages/sdk/test/item-04/session-directory-query.test.ts
packages/sdk/test/fixtures/item-04/session-directory-query.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-J.md
```

禁止改 012-C～I 产品、roadmap。禁止占用 `FX-009` / `080`～`086`。

### 4.2 API

```ts
export function compileSessionDirectoryQueryV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED`。

## 5. Contract

### CTR-ITEM-04-077

**Surface：** Domain `compileSessionDirectoryQueryV1`。无 public export。

**输入 / 输出：** 上表规范化 query。`favorite`/`tagsAny` → `SESSION_FILTER_UNSUPPORTED`。其它非法 → `SESSION_INVALID`。

**稳定错误：** `SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED`。

**Mock / 消费方：** `FX-ITEM-04-087`。后继 list。不得当 queryDigest/list 已通。

**版本：** `1`。发明 queryDigest / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。

## 7. 验收

fixture `FX-ITEM-04-087`。至少：`defaults`（无 states → 三字面）；`states-reorder`；`favorite-false`；`purged-state`；`extra-key`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-query.test.ts packages/sdk/test/item-04/session-directory-p0-filter.test.ts packages/sdk/test/item-04/session-directory-sort-primary.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-query.ts packages/sdk/test/item-04/session-directory-query.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 缺省 states 为三字面；P1 filter 原码拒绝；不发明 queryDigest
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；012-G 回归 8/8；012-H 回归 6/6；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要发明 queryDigest、list、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
