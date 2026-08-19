# WO-ITEM-04-012-Q Session directory cursor 严格 after 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-Q** 唯一开工入口。实现者只读本页、CTR-ITEM-04-083、已验收 [`012-P`](./WO-ITEM-04-012-P.md)、[`012-L`](./WO-ITEM-04-012-L.md)、[`012-H`](./WO-ITEM-04-012-H.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3 tie-break。这是 directory 的 **logical cursor 与 observation 的严格 after**半边：continuation 只接收排在 last tuple 之后的行。**不** HMAC、**不**发明 queryDigest、**不** list、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`092`。字母是 **`Q`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-Q` / `CTR-ITEM-04-083` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `classifySessionDirectoryAfterCursorV1`。**不覆盖** HMAC token、queryDigest、list page、012-A 整页 |
| 已完成前置 | 012-P 窗口上界；012-L P0 entry；012-H sort 主字段；012-A §4.3 |
| 直接后继 | list continuation page。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-P + 012-L + §4.3 三键顺序 | **closed** |
| `02` HMAC / native token / queryDigest | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-06` 的 **tie-break / 严格 after**半边。HMAC / native token 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`classifySessionDirectoryAfterCursorV1(input)`：

1. 闭集键恰好 `schemaVersion, cursor, observation`。`schemaVersion` 恰好 `1`。
2. `cursor` 必须过 `compileSessionDirectoryCursorWindowV1`。失败 → `CURSOR_INVALID`。
3. `observation` 必须过 `compileSessionDirectoryEntryV1`。失败 → `SESSION_INVALID`。
4. `sort` 取自 012-P 冻结 cursor，再过 `compileSessionDirectorySortPrimaryV1({schemaVersion:1,sort})` 得到 `primary`。012-H 失败 → `SESSION_INVALID`。
5. 把 cursor 看成已返回末项 `(lastPrimaryAtMs, lastSessionId, lastRevision)`，observation 看成候选。顺序与 012-A §4.3 / 012-M 相同：
   - `primary` 字段（`lastActivityAtMs` 或 `createdAtMs`）**降序**
   - 并列：`ref.id` 按 UTF-16 code unit **升序**
   - 再并列：`ref.revision` **降序**
6. 输出冻结 `{ schemaVersion:1, relation }`，`relation` 恰好 `before|equal|after`：
   - `after`：候选严格排在 cursor 之后（continuation 应收）
   - `equal`：三键全等（不得再返回）
   - `before`：候选排在 cursor 之前（应已出现在前页）
7. extra-key / `title` / `token` / `Date` / 非 data descriptor / 非 `Object.prototype` → `SESSION_INVALID`。

必须调用 012-P、012-L、012-H。不得复制 012-L 投影，不得再扫 cursor 九键闭集（那是 012-P/I 的职责）。禁止 HMAC / `Date.now` / 发明 queryDigest。

### 1.1 非目标

HMAC token、queryDigest 公式、list page / nextCursor、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.3：continuation 只返回严格排在 last tuple 之后的 rows。JS `<` 即 UTF-16 code unit 序。012-L `active-legal` 投影后 `lastActivityAtMs=500`、`createdAtMs=100`、`ref.id=sess1`、`ref.revision=2`。

## 3. 架构位置

```text
future list continuation
→ classifySessionDirectoryAfterCursorV1
→ 012-P cursor + 012-L observation
→ before | equal | after
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-after-cursor.ts
packages/sdk/test/item-04/session-directory-after-cursor.test.ts
packages/sdk/test/fixtures/item-04/session-directory-after-cursor.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-Q.md
```

禁止改 012-C～P 产品、roadmap。禁止占用 `FX-009` / `080`～`092`。禁止新建 `012-K`。

### 4.2 API

```ts
export function classifySessionDirectoryAfterCursorV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `CURSOR_INVALID`。

比较（cursor 为已返回末项，observation 为候选）：

```text
if observation[primary] !== lastPrimaryAtMs
  → observation[primary] < lastPrimaryAtMs ? after : before
else if observation.ref.id !== lastSessionId
  → observation.ref.id > lastSessionId ? after : before
else if observation.ref.revision !== lastRevision
  → observation.ref.revision < lastRevision ? after : before
else equal
```

## 5. Contract

### CTR-ITEM-04-083

**Surface：** Domain `classifySessionDirectoryAfterCursorV1`。无 public export。

**输入 / 输出：** 012-P cursor + 012-L observation → `{schemaVersion:1, relation}`。

**稳定错误：** `SESSION_INVALID` | `CURSOR_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-093`。后继 list continuation。不得当 HMAC 已通。

**版本：** `1`。发明 HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。`equal` / `before` 不是错误。

## 7. 验收

fixture `FX-ITEM-04-093`。至少：

- `after-primary`：`updated_desc`，`lastPrimaryAtMs` 大于 observation `lastActivityAtMs` → `after`
- `equal-tuple`：三键全等 → `equal`
- `before-primary`：`lastPrimaryAtMs` 小于 observation primary → `before`
- `after-id`：primary 相等，observation.id UTF-16 更大 → `after`
- `bad-cursor`：012-P 失败（例如 extra-key `token` 或越界）→ `CURSOR_INVALID`
- `bad-observation`：012-L 失败 → `SESSION_INVALID`

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-after-cursor.test.ts packages/sdk/test/item-04/session-directory-cursor-window.test.ts packages/sdk/test/item-04/session-directory-entry.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-after-cursor.ts packages/sdk/test/item-04/session-directory-after-cursor.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] `after|equal|before` 按 §4.2；坏 cursor = `CURSOR_INVALID`；坏 observation = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；012-P 回归 5/5；012-L 回归 5/5；allowlist tsc 0；`ARCHITECTURE_VALID`。调用 012-P / 012-L / 012-H。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、queryDigest、list page、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
