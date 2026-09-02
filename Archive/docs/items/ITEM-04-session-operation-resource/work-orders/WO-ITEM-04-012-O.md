# WO-ITEM-04-012-O Session directory get-entry 绑定半边

> 本页是 ACT-ITEM-04-012-A 的 **012-O** 唯一开工入口。实现者只读本页、CTR-ITEM-04-081、已验收 [`012-L`](./WO-ITEM-04-012-L.md)、[`012-A`](./WO-ITEM-04-012-A.md) §5.1 `getDirectoryEntry`。这是 directory 的 **get 输入绑定**半边：请求 `ref` 必须等于已投影 entry 的 `ref`。**不** list、**不** Port、**不** HMAC、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`090`。字母是 **`O`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-O` / `CTR-ITEM-04-081` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryGetEntryV1`。**不覆盖** list / Port / 012-A 整页 |
| 已完成前置 | 012-L P0 entry；012-A §5.1 get 字面 |
| 直接后继 | getDirectoryEntry Application。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §5.1；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-L + §5.1 get ref | **closed** |
| `02` list / HMAC / queryDigest / source Port | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **get-entry 绑定**半边。`getDirectoryEntry` Application / `listDirectory` 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryGetEntryV1(input)`：

1. 闭集键恰好 `schemaVersion, ref, observation`。`schemaVersion` 恰好 `1`。
2. `observation` 必须过 `compileSessionDirectoryEntryV1`。失败 → `SESSION_INVALID`。
3. `ref` 闭集 `{kind,id,revision}`：规则与 012-L 相同（`kind="session"`，id 文法，revision `1..2147483647`）。
4. `ref.kind/id/revision` 必须逐项等于 `observation.ref`。否则 `SESSION_NOT_FOUND`（同形，不回 observation）。
5. extra-key / `title` / `cursor` / `Date` / 非 data descriptor → `SESSION_INVALID`。

合法输出即 012-L 冻结 entry。必须调用 012-L，不得复制投影。

### 1.1 非目标

list、Port、HMAC、queryDigest、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.9：foreign/missing/purged = `SESSION_NOT_FOUND`，无 impact detail。本刀只处理「请求 ref 与已投影 observation 对不上」。

## 3. 架构位置

```text
future getDirectoryEntry
→ compileSessionDirectoryGetEntryV1
→ 012-L observation
→ frozen entry or NOT_FOUND
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-get-entry.ts
packages/sdk/test/item-04/session-directory-get-entry.test.ts
packages/sdk/test/fixtures/item-04/session-directory-get-entry.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-O.md
```

禁止改 012-C～N 产品、roadmap。禁止占用 `FX-009` / `080`～`090`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryGetEntryV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `SESSION_NOT_FOUND`。

## 5. Contract

### CTR-ITEM-04-081

**Surface：** Domain `compileSessionDirectoryGetEntryV1`。无 public export。

**输入 / 输出：** ref + observation → 012-L entry。ref 不对 = `SESSION_NOT_FOUND`。

**稳定错误：** `SESSION_INVALID` | `SESSION_NOT_FOUND`。

**Mock / 消费方：** `FX-ITEM-04-091`。后继 Application get。不得当 list/Port 已通。

**版本：** `1`。把 NOT_FOUND 写成 INVALID / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。NOT_FOUND 不得带回 observation。

## 7. 验收

fixture `FX-ITEM-04-091`。至少：`ref-match`；`ref-mismatch`；`bad-observation`；`extra-key`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-get-entry.test.ts packages/sdk/test/item-04/session-directory-entry.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-get-entry.ts packages/sdk/test/item-04/session-directory-get-entry.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] ref 对齐返回 012-L entry；不对齐 = `SESSION_NOT_FOUND` 且无 observation
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 5/5；012-L 回归 5/5；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、Port、HMAC、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
