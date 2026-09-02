# WO-ITEM-04-012-U Session directory page ref 去重半边

> 本页是 ACT-ITEM-04-012-A 的 **012-U** 唯一开工入口。实现者只读本页、CTR-ITEM-04-087、已验收 [`012-L`](./WO-ITEM-04-012-L.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.2。这是 directory 的 **page items 无重复 ref**半边。**不**重排、**不** HMAC、**不**发明 queryDigest、**不** list Port、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`096`。字母是 **`U`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-U` / `CTR-ITEM-04-087` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryPageUniqV1`。**不覆盖** HMAC、queryDigest、list Port、012-A 整页 |
| 已完成前置 | 012-L P0 entry；012-A §4.2 items 无重复 |
| 直接后继 | list page 收口。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.2；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-L + §4.2 无重复 | **closed** |
| `02` HMAC / queryDigest / nextCursor / Port | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **page ref 去重**半边。Application / HMAC 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryPageUniqV1(input)`：

1. 闭集键恰好 `schemaVersion, entries`。`schemaVersion` 恰好 `1`。
2. `entries` 必须是 `Array.prototype` 数组。
3. 每项必须过 `compileSessionDirectoryEntryV1`。任一项失败 → `SESSION_INVALID`。
4. `ref.kind` + `ref.id` + `ref.revision` 三元组在页内必须唯一。第二次出现 → `SESSION_INVALID`。
5. 保持输入顺序，不排序、不截断。
6. extra-key / `title` / `cursor` / `token` / `Date` / 非 data descriptor / 非 `Object.prototype` → `SESSION_INVALID`。

合法输出冻结：`{ schemaVersion:1, items }`。`items` 是冻结数组，元素为 012-L 冻结 entry。

必须调用 012-L。禁止 HMAC / `Date.now` / 发明 queryDigest。

### 1.1 非目标

HMAC、queryDigest、nextCursor、list Port、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.2：page items 无重复。本刀只查 exact-ref 三元组，不比较 title/tags。

## 3. 架构位置

```text
future list page
→ compileSessionDirectoryPageUniqV1
→ 012-L entries
→ frozen items or SESSION_INVALID
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-page-uniq.ts
packages/sdk/test/item-04/session-directory-page-uniq.test.ts
packages/sdk/test/fixtures/item-04/session-directory-page-uniq.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-U.md
```

禁止改 012-C～T 产品、roadmap。禁止占用 `FX-009` / `080`～`096`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryPageUniqV1(input: unknown): Result;
```

稳定错误仅 `SESSION_INVALID`。

## 5. Contract

### CTR-ITEM-04-087

**Surface：** Domain `compileSessionDirectoryPageUniqV1`。无 public export。

**输入 / 输出：** entries → `{schemaVersion:1, items}`。重复 ref → `SESSION_INVALID`。

**稳定错误：** 仅 `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-097`。后继 list。不得当 HMAC 已通。

**版本：** `1`。放宽重复 / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。空 `items` 合法。不同 revision 的同一 id 不算重复。

## 7. 验收

fixture `FX-ITEM-04-097`。至少：

- `uniq-keep`：两条不同 id → 保持顺序
- `same-ref`：两条 identical ref → `SESSION_INVALID`
- `same-id-diff-revision`：同 id、不同 revision → ok
- `empty`：`entries=[]` → `items=[]`
- `bad-entry`：某条 012-L 失败 → `SESSION_INVALID`
- `extra-key`：root `token` → `SESSION_INVALID`

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-page-uniq.test.ts packages/sdk/test/item-04/session-directory-entry.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-page-uniq.ts packages/sdk/test/item-04/session-directory-page-uniq.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 不同 ref 保持顺序；相同 ref = `SESSION_INVALID`；空页合法
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；012-L 回归 5/5；allowlist tsc 0；`ARCHITECTURE_VALID`。P2：`uniq-keep` 未单列逆序合法页。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、queryDigest、list Port、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
