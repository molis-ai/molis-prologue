# WO-ITEM-04-012-P Session directory cursor 窗口上界半边

> 本页是 ACT-ITEM-04-012-A 的 **012-P** 唯一开工入口。实现者只读本页、CTR-ITEM-04-082、已验收 [`012-I`](./WO-ITEM-04-012-I.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3 window。这是 directory 的 **logical cursor 窗口上界**半边：`lastPrimaryAtMs` 不得大于 `snapshotUpperBoundAtMs`。**不** HMAC、**不**发明 queryDigest、**不** list、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`091`。字母是 **`P`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-P` / `CTR-ITEM-04-082` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryCursorWindowV1`。**不覆盖** HMAC token、queryDigest、list、012-A 整页 |
| 已完成前置 | 012-I logical 九键；012-A §4.3 / §4.9 window |
| 直接后继 | list continuation。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-I 九键 + 窗口上界字面 | **closed** |
| `02` HMAC / native window token / queryDigest | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-06` 的 **logical 窗口上界**半边。HMAC / native token 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryCursorWindowV1(input)`：

1. `input` 必须先过 `compileSessionDirectoryCursorLogicalV1`。012-I 失败 → `CURSOR_INVALID`。
2. 合法九键后：`lastPrimaryAtMs <= snapshotUpperBoundAtMs`。否则 `CURSOR_INVALID`。
3. 本刀 **不**再做闭集扫描；闭集 / extra-key / 非法 sort 已由 012-I 关。本函数吃 012-I 同一九键对象。
4. 合法输出即 012-I 冻结九键。必须调用 012-I。

禁止 HMAC / `Date.now` / 发明 queryDigest。

### 1.1 非目标

HMAC token、queryDigest 公式、list、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A：expired / 越界 window = `CURSOR_INVALID`。`lastPrimaryAtMs` 是页内末项主字段，不得超过 snapshot 上界。

## 3. 架构位置

```text
future list continuation
→ compileSessionDirectoryCursorWindowV1
→ 012-I logical
→ frozen cursor or CURSOR_INVALID
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-cursor-window.ts
packages/sdk/test/item-04/session-directory-cursor-window.test.ts
packages/sdk/test/fixtures/item-04/session-directory-cursor-window.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-P.md
```

禁止改 012-C～O 产品、roadmap。禁止占用 `FX-009` / `080`～`091`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryCursorWindowV1(input: unknown): Result;
```

稳定错误仅 `CURSOR_INVALID`。012-I 形错也映射为 `CURSOR_INVALID`。

## 5. Contract

### CTR-ITEM-04-082

**Surface：** Domain `compileSessionDirectoryCursorWindowV1`。无 public export。

**输入 / 输出：** 012-I 九键 → 冻结同形。`lastPrimaryAtMs > snapshotUpperBoundAtMs` → `CURSOR_INVALID`。

**稳定错误：** 仅 `CURSOR_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-092`。后继 list。不得当 HMAC 已通。

**版本：** `1`。放宽越界 / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。

## 7. 验收

fixture `FX-ITEM-04-092`。至少：`in-window`；`equal-bound`；`over-bound`；`bad-cursor`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-cursor-window.test.ts packages/sdk/test/item-04/session-directory-cursor-logical.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-cursor-window.ts packages/sdk/test/item-04/session-directory-cursor-window.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] `<=` 合法；`>` = `CURSOR_INVALID`；012-I 失败也是 `CURSOR_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 5/5；012-I 回归 5/5；allowlist tsc 0；`ARCHITECTURE_VALID`。012-I 失败映射为 `CURSOR_INVALID`，不是 `SESSION_INVALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、queryDigest、list、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
