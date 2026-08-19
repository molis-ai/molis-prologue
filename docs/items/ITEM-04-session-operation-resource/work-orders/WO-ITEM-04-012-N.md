# WO-ITEM-04-012-N Session directory cursor↔query sort 绑定半边

> 本页是 ACT-ITEM-04-012-A 的 **012-N** 唯一开工入口。实现者只读本页、CTR-ITEM-04-080、已验收 [`012-J`](./WO-ITEM-04-012-J.md)/[`012-I`](./WO-ITEM-04-012-I.md)/[`012-M`](./WO-ITEM-04-012-M.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3 / §4.9。这是 directory 的 **logical cursor 与 query 的 sort 绑定**半边。**不** HMAC、**不**发明 `queryDigest` preimage、**不** list、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`089`。字母是 **`N`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-N` / `CTR-ITEM-04-080` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryCursorBindV1`。**不覆盖** HMAC token、queryDigest 公式、list、012-A 整页 |
| 已完成前置 | 012-J query；012-I logical 九键；012-A §4.9 cursor 绑定错误 |
| 直接后继 | list continuation。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3/§4.9；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-J / 012-I / §4.9 绑定码 | **closed** |
| `02` queryDigest 字节公式 / HMAC / native window | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-05` 的 **cursor↔query sort 绑定**半边。HMAC / token 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryCursorBindV1(input)`：

1. 闭集键恰好 `schemaVersion, query, cursor`。`schemaVersion` 恰好 `1`。
2. `query` 必须先过 `compileSessionDirectoryQueryV1`。其 `SESSION_FILTER_UNSUPPORTED` / `SESSION_INVALID` 原码返回。
3. `cursor` 必须过 `compileSessionDirectoryCursorLogicalV1`。012-I 失败 → `CURSOR_INVALID`（不当 `SESSION_INVALID` 透传，避免与 query 形错混码）。
4. `query.sort` 必须等于 `cursor.sort`。否则 `CURSOR_INVALID`。
5. **不得**复算或核对 `queryDigest`。`cursor.queryDigest` 只作为 012-I 已校验的不透明字段原样带回。
6. extra-key / `token` / `mac` / `title` / `Date` / 非 data descriptor → `SESSION_INVALID`。

合法输出冻结：

`{ schemaVersion:1, query, cursor }`

`query` / `cursor` 分别为 012-J / 012-I 冻结值。

必须调用 012-J 与 012-I。禁止 HMAC / `Date.now` / 发明 queryDigest tag/FRAME。

### 1.1 非目标

HMAC token、queryDigest 公式、list window、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.9：cursor binding/window invalid = `CURSOR_INVALID`。JS 不得实现 HMAC。012-A 未写死 queryDigest preimage。

## 3. 架构位置

```text
future list continuation
→ compileSessionDirectoryCursorBindV1
→ 012-J query + 012-I logical
→ frozen bind
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-cursor-bind.ts
packages/sdk/test/item-04/session-directory-cursor-bind.test.ts
packages/sdk/test/fixtures/item-04/session-directory-cursor-bind.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-N.md
```

禁止改 012-C～M 产品、roadmap。禁止占用 `FX-009` / `080`～`089`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryCursorBindV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED` | `CURSOR_INVALID`。

## 5. Contract

### CTR-ITEM-04-080

**Surface：** Domain `compileSessionDirectoryCursorBindV1`。无 public export。

**输入 / 输出：** query + logical cursor → 冻结绑定。sort 不一致 → `CURSOR_INVALID`。

**稳定错误：** `SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED` | `CURSOR_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-090`。后继 list。不得当 HMAC/queryDigest 已通。

**版本：** `1`。发明 queryDigest / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。

## 7. 验收

fixture `FX-ITEM-04-090`。至少：`sort-match`；`sort-mismatch`；`favorite-false`；`bad-cursor`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-cursor-bind.test.ts packages/sdk/test/item-04/session-directory-query.test.ts packages/sdk/test/item-04/session-directory-cursor-logical.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-cursor-bind.ts packages/sdk/test/item-04/session-directory-cursor-bind.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] sort 一致可绑定；不一致 = `CURSOR_INVALID`；不发明 queryDigest
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 6/6；012-J 回归 8/8；012-I 回归 5/5；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、发明 queryDigest、list、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
