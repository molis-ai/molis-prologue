# WO-ITEM-04-012-H Session directory sort 主字段半边

> 本页是 ACT-ITEM-04-012-A 的 **012-H** 唯一开工入口。实现者只读本页、CTR-ITEM-04-075、已验收 [`012-G`](./WO-ITEM-04-012-G.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3 两行 sort。这是 directory 的 **sort → primary 字段**半边。**不** cursor 编解码、**不** HMAC、**不** list、**不** purge、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`084`。字母是 **`H`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-H` / `CTR-ITEM-04-075` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectorySortPrimaryV1`。**不覆盖** cursor token、list、012-A 整页 |
| 已完成前置 | 012-A §4.3 两行字面；012-G P0 filter 拒绝 |
| 直接后继 | cursor logical V1（A-06）。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §4.3 `updated_desc`/`created_desc` 主字段 | **closed** |
| `02` cursor wire / HMAC / list window | **out of scope** |
| `03` Host / 12-005 / execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-05` 的 **sort 主字段**半边。cursor 末项编解码仍开。不把 012-A 标 ready。

## 1. 功能与目标

012-A §4.3 已写死：

| sort | primary |
|---|---|
| `updated_desc` | `lastActivityAtMs` |
| `created_desc` | `createdAtMs` |

方向恒 `descending`。tie-break（session id / revision）不在本刀。

`compileSessionDirectorySortPrimaryV1({ schemaVersion:1, sort })`：

- `sort` 恰好上表两字面之一
- 合法 → `{ schemaVersion:1, sort, primary, direction:"descending" }`
- 未知字面 / extra-key / 缺字段 / `schemaVersion≠1` / 非 data descriptor → `SESSION_INVALID`

禁止 `Date.now`。不编 cursor。不改 012-G。

### 1.1 非目标

cursor token、HMAC、list、tie-break 比较器、Host、12-005、标 012-A ready。

## 2. 必要背景

ITEM-04 独占 `session/**`。本刀只映射 sort → primary。

## 3. 架构位置

```text
future listDirectory
→ compileSessionDirectorySortPrimaryV1
→ future cursor lastPrimary 字段名
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-sort-primary.ts
packages/sdk/test/item-04/session-directory-sort-primary.test.ts
packages/sdk/test/fixtures/item-04/session-directory-sort-primary.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-H.md
```

禁止改 012-C～G 产品、roadmap。禁止占用 `FX-009` / `080`～`084`。

### 4.2 API

```ts
export function compileSessionDirectorySortPrimaryV1(input: unknown): Result;
```

成功 `{ status:"ok", value:{ schemaVersion:1, sort, primary, direction:"descending" } }`。
稳定错误仅 `SESSION_INVALID`。递归 freeze。

## 5. Contract

### CTR-ITEM-04-075

**Surface：** Domain `compileSessionDirectorySortPrimaryV1`。无 public export。

**输入 / 输出：** 两 sort → 对应 primary + `descending`。其它 → `SESSION_INVALID`。

**稳定错误：** 仅 `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-085`。后继 cursor。不得当 list 已通。

**版本：** `1`。改 primary 名 / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。

## 7. 验收

fixture `FX-ITEM-04-085`。至少：`updated-desc`；`created-desc`；`unknown-sort`；`extra-key`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-sort-primary.test.ts packages/sdk/test/item-04/session-directory-p0-filter.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-sort-primary.ts packages/sdk/test/item-04/session-directory-sort-primary.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 两 sort 主字段逐字；未知 / extra-key = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。补 `schema-version` 后 focused 6/6；012-G 回归 8/8；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 cursor HMAC、list、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
