# WO-ITEM-04-012-G Session directory P0 filter 拒绝半边

> 本页是 ACT-ITEM-04-012-A 的 **012-G** 唯一开工入口。实现者只读本页、CTR-ITEM-04-074、已验收 [`012-F`](./WO-ITEM-04-012-F.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.2 `tagsAny`/`favorite`。这是 directory 查询的 **P0 拒绝 P1 filter 半边**：own property 出现即 `SESSION_FILTER_UNSUPPORTED`，不得因值为空/false 而忽略。**不** list、**不** cursor 编解码、**不** purge、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`083`。字母是 **`G`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-G` / `CTR-ITEM-04-074` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `classifySessionDirectoryP0FilterV1`。**不覆盖** list/cursor/012-B metadata、012-A 整页 |
| 已完成前置 | 012-A §4.2 字面；012-F lastActivity 公式 |
| 直接后继 | 012-A query 产品。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.2；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §4.2 tagsAny/favorite 不得忽略 | **closed** |
| `02` list / cursor / 012-B metadata | **out of scope** |
| `03` Host / 12-005 / execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-07` 的 **P0 显式拒绝**半边。central error factory 整页仍开。不把 012-A 标 ready。

## 1. 功能与目标

012-A §4.2：`tagsAny` 或 `favorite` **own property 存在**即 P0 unsupported，不得因值为空/false 而忽略。

`classifySessionDirectoryP0FilterV1(input)`：

- 输入必须是 `Object.prototype` 的 plain object
- 若 own enumerable data key 含 `tagsAny` 或 `favorite` → `SESSION_FILTER_UNSUPPORTED`
- 否则 → `{ schemaVersion:1, unsupported:false }`
- 非对象 / array / 非 data descriptor / accessor → `SESSION_INVALID`

不校验其它 query 字段（sort/limit 归后继）。不读 012-B。

### 1.1 非目标

list、cursor、012-B title/tags mutation、Host、12-005、标 012-A ready。

## 2. 必要背景

ITEM-04 独占 `session/**`。本刀只判 P1 字段是否出现。

## 3. 架构位置

```text
future listDirectory input
→ classifySessionDirectoryP0FilterV1
→ unsupported → SESSION_FILTER_UNSUPPORTED（在 Port 前）
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-p0-filter.ts
packages/sdk/test/item-04/session-directory-p0-filter.test.ts
packages/sdk/test/fixtures/item-04/session-directory-p0-filter.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-G.md
```

禁止改 012-C～F 产品、012-B、roadmap。禁止占用 `FX-009` / `080`～`083`。

### 4.2 API

```ts
export function classifySessionDirectoryP0FilterV1(input: unknown): Result;
```

成功 `{ status:"ok", value:{ schemaVersion:1, unsupported:false } }`。
稳定错误：`SESSION_FILTER_UNSUPPORTED` | `SESSION_INVALID`。

## 5. Contract

### CTR-ITEM-04-074

**Surface：** Domain `classifySessionDirectoryP0FilterV1`。无 public export。

**输入 / 输出：** 无 `tagsAny`/`favorite` own key → `{unsupported:false}`。任一 own key 存在 → `SESSION_FILTER_UNSUPPORTED`。

**稳定错误：** `SESSION_FILTER_UNSUPPORTED` | `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-084`。后继 012-A query。不得当 012-B 已通。

**版本：** `1`。把空数组/false 当忽略 / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。

## 7. 验收

fixture `FX-ITEM-04-084`。至少：`absent`；`favorite-false`；`tags-empty`；`both`；`not-object`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-p0-filter.test.ts packages/sdk/test/item-04/session-directory-last-activity.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-p0-filter.ts packages/sdk/test/item-04/session-directory-p0-filter.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] own `tagsAny`/`favorite` 一律 `SESSION_FILTER_UNSUPPORTED`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。补 `not-array` 后 focused 8/8；012-F 回归 8/8；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要实现 012-B filter、list、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
