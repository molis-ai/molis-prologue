# WO-ITEM-04-012-T Session directory cursor last-tuple 锚点半边

> 本页是 ACT-ITEM-04-012-A 的 **012-T** 唯一开工入口。实现者只读本页、CTR-ITEM-04-086、已验收 [`012-P`](./WO-ITEM-04-012-P.md)、[`012-Q`](./WO-ITEM-04-012-Q.md)、[`012-L`](./WO-ITEM-04-012-L.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3。这是 directory 的 **cursor last-tuple 必须存在**半边：continuation 的锚点必须在观察集里恰好出现一次。**不** HMAC、**不**发明 queryDigest、**不** list Port、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`095`。字母是 **`T`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-T` / `CTR-ITEM-04-086` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryCursorAnchorV1`。**不覆盖** HMAC、queryDigest、list page、012-A 整页 |
| 已完成前置 | 012-P 窗口；012-Q after/equal；012-L entry；012-A §4.3 tuple 不存在 |
| 直接后继 | list continuation 校验。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-P + 012-Q + §4.3 tuple 不存在 | **closed** |
| `02` HMAC / native token / queryDigest | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-06` 的 **last-tuple 锚点**半边。HMAC / native token 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryCursorAnchorV1(input)`：

1. 闭集键恰好 `schemaVersion, cursor, entries`。`schemaVersion` 恰好 `1`。
2. `cursor` 必须过 `compileSessionDirectoryCursorWindowV1`。失败 → `CURSOR_INVALID`。
3. `entries` 必须是 `Array.prototype` 数组。
4. 对每个 raw entry 调 `classifySessionDirectoryAfterCursorV1({schemaVersion:1, cursor, observation: raw})`：
   - error 原码失败整页
   - 统计 `equal` 次数，并在第一次 `equal` 时对 raw 调 `compileSessionDirectoryEntryV1`；失败 → `SESSION_INVALID`
5. `equal` 次数 = 0 → `CURSOR_INVALID`（tuple 不存在）。
6. `equal` 次数 > 1 → `SESSION_INVALID`（重复 tuple）。
7. `equal` 次数 = 1 → ok，输出那条 012-L 冻结 entry。
8. extra-key / `title` / `token` / `Date` / 非 data descriptor / 非 `Object.prototype` → `SESSION_INVALID`。

必须调用 012-P / 012-Q / 012-L。不得复制 012-Q 比较。禁止 HMAC / `Date.now` / 发明 queryDigest。

### 1.1 非目标

HMAC token、queryDigest 公式、list page / nextCursor、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.3：tuple 不存在同形 `CURSOR_INVALID`。012-R 只丢 `before`/`equal`，不要求锚点存在。本刀补这一关。012-L `active-legal` 对应 cursor `(500, sess1, 2)` 为 `equal`。

## 3. 架构位置

```text
future list continuation
→ compileSessionDirectoryCursorAnchorV1
→ 012-P + 012-Q equal
→ frozen 012-L entry or CURSOR_INVALID
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-cursor-anchor.ts
packages/sdk/test/item-04/session-directory-cursor-anchor.test.ts
packages/sdk/test/fixtures/item-04/session-directory-cursor-anchor.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-T.md
```

禁止改 012-C～S 产品、roadmap。禁止占用 `FX-009` / `080`～`095`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryCursorAnchorV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `CURSOR_INVALID`。

## 5. Contract

### CTR-ITEM-04-086

**Surface：** Domain `compileSessionDirectoryCursorAnchorV1`。无 public export。

**输入 / 输出：** cursor + entries → 恰好一条 012-L `equal` entry。

**稳定错误：** `SESSION_INVALID` | `CURSOR_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-096`。后继 list。不得当 HMAC 已通。

**版本：** `1`。放宽缺锚点 / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。`before` / `after` 条目可共存，不改变锚点判定。

## 7. 验收

fixture `FX-ITEM-04-096`。至少：

- `anchor-present`：entries 含 active-legal（equal）+ 一条 after → ok，value 为 sess1/2
- `anchor-missing`：只有 after、没有 equal → `CURSOR_INVALID`
- `anchor-duplicate`：两条相同 equal observation → `SESSION_INVALID`
- `over-bound`：cursor 越界 → `CURSOR_INVALID`
- `bad-observation`：某条 012-L 失败 → `SESSION_INVALID`
- `extra-key`：root `token` → `SESSION_INVALID`

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-cursor-anchor.test.ts packages/sdk/test/item-04/session-directory-after-cursor.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-cursor-anchor.ts packages/sdk/test/item-04/session-directory-cursor-anchor.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 恰好一条 `equal` 才 ok；0 = `CURSOR_INVALID`；>1 = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 9/9；012-Q 回归 8/8；allowlist tsc 0；`ARCHITECTURE_VALID`。调用 012-P / 012-Q / 012-L。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、queryDigest、list Port、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
