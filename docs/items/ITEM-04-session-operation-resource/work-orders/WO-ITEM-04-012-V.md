# WO-ITEM-04-012-V Session directory page 顺序校验半边

> 本页是 ACT-ITEM-04-012-A 的 **012-V** 唯一开工入口。实现者只读本页、CTR-ITEM-04-088、已验收 [`012-U`](./WO-ITEM-04-012-U.md)、[`012-H`](./WO-ITEM-04-012-H.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3。这是 directory 的 **page 已按 tuple 排好**半边：不重排，只拒绝逆序。**不** HMAC、**不**发明 queryDigest、**不** list Port、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`097`。字母是 **`V`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-V` / `CTR-ITEM-04-088` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryPageOrderV1`。**不覆盖** HMAC、queryDigest、list Port、012-A 整页 |
| 已完成前置 | 012-U 去重；012-H sort 主字段；012-A §4.3 顺序 |
| 直接后继 | list page 收口。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-U + 012-H + §4.3 顺序 | **closed** |
| `02` HMAC / queryDigest / nextCursor / Port | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **page 顺序校验**半边。Application / HMAC 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryPageOrderV1(input)`：

1. 闭集键恰好 `schemaVersion, sort, entries`。`schemaVersion` 恰好 `1`。
2. `entries` 先过 `compileSessionDirectoryPageUniqV1({schemaVersion:1, entries})`。失败原码（仅 `SESSION_INVALID`）。
3. `sort` 过 `compileSessionDirectorySortPrimaryV1({schemaVersion:1, sort})`。失败 → `SESSION_INVALID`。
4. 对相邻 `items[i-1]` / `items[i]`：
   - `primary` 降序：前者 primary **不得小于** 后者
   - primary 相等则 `ref.id` UTF-16 升序：前者 id **不得大于** 后者
   - id 再相等则 `ref.revision` 降序：前者 revision **不得小于** 后者
   - 任一违例 → `SESSION_INVALID`
5. extra-key / `title` / `cursor` / `token` / `Date` / 非 data descriptor → `SESSION_INVALID`。
6. 不重排、不截断。合法输出即 012-U 冻结 `{schemaVersion:1, items}`。

必须调用 012-U 与 012-H。禁止 HMAC / `Date.now` / 发明 queryDigest。

### 1.1 非目标

HMAC、queryDigest、nextCursor、list Port、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.3 / 012-M：primary 降序，id UTF-16 升序，revision 降序。本刀只校验，不排序。012-L `active-legal` primary=`lastActivityAtMs=500`。

## 3. 架构位置

```text
future list page
→ compileSessionDirectoryPageOrderV1
→ 012-U + 012-H
→ frozen items or SESSION_INVALID
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-page-order.ts
packages/sdk/test/item-04/session-directory-page-order.test.ts
packages/sdk/test/fixtures/item-04/session-directory-page-order.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-V.md
```

禁止改 012-C～U 产品、roadmap。禁止占用 `FX-009` / `080`～`097`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryPageOrderV1(input: unknown): Result;
```

稳定错误仅 `SESSION_INVALID`。

## 5. Contract

### CTR-ITEM-04-088

**Surface：** Domain `compileSessionDirectoryPageOrderV1`。无 public export。

**输入 / 输出：** sort + entries → 012-U items。逆序 = `SESSION_INVALID`。

**稳定错误：** 仅 `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-098`。后继 list。不得当 HMAC 已通。

**版本：** `1`。放宽逆序 / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。空页 / 单条合法。

## 7. 验收

fixture `FX-ITEM-04-098`。至少：

- `ordered-keep`：`updated_desc`，primary 500 再 400 → ok
- `primary-invert`：400 再 500 → `SESSION_INVALID`
- `id-invert`：primary 相等，sess1 再 sess0 → `SESSION_INVALID`
- `same-ref`：012-U 重复 → `SESSION_INVALID`
- `empty`：`entries=[]` → `items=[]`
- `extra-key`：root `token` → `SESSION_INVALID`

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-page-order.test.ts packages/sdk/test/item-04/session-directory-page-uniq.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-page-order.ts packages/sdk/test/item-04/session-directory-page-order.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 合法顺序保持；逆序 / 重复 = `SESSION_INVALID`；空页合法
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；012-U 回归 8/8；allowlist tsc 0；`ARCHITECTURE_VALID`。P2：fixture 未单列 revision 逆序。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、queryDigest、list Port、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
