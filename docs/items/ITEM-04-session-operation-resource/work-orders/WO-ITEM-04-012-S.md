# WO-ITEM-04-012-S Session directory cursor 窗口身份半边

> 本页是 ACT-ITEM-04-012-A 的 **012-S** 唯一开工入口。实现者只读本页、CTR-ITEM-04-085、已验收 [`012-P`](./WO-ITEM-04-012-P.md)、[`012-I`](./WO-ITEM-04-012-I.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3。这是 directory 的 **cursor 窗口身份绑定**半边：请求的 owner / generation / queryDigest 必须与 012-P 冻结 cursor 不透明相等。**不**计算 queryDigest、**不** HMAC、**不** list、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`094`。字母是 **`S`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-S` / `CTR-ITEM-04-085` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryCursorIdentityV1`。**不覆盖** HMAC、queryDigest 公式、list、012-A 整页 |
| 已完成前置 | 012-P 窗口上界；012-I 九键；012-A §4.3 wrong owner/query/generation |
| 直接后继 | list Application。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-P + §4.3 owner/query/generation 字面 | **closed** |
| `02` HMAC / native token / queryDigest preimage | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-31` 的 **owner / generation / queryDigest 不透明相等**半边。HMAC / native window 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryCursorIdentityV1(input)`：

1. 闭集键恰好 `schemaVersion, cursor, ownerNamespaceDigest, snapshotGeneration, queryDigest`。`schemaVersion` 恰好 `1`。
2. `cursor` 必须过 `compileSessionDirectoryCursorWindowV1`。失败 → `CURSOR_INVALID`。
3. `ownerNamespaceDigest` / `queryDigest` 必须是 `sha256:` + 64 小写 hex（与 012-I 同形）。否则 `CURSOR_INVALID`。
4. `snapshotGeneration` 必须是整数 `1..2147483647`，拒绝 `-0`。否则 `CURSOR_INVALID`。
5. 三字段必须逐项等于 012-P 冻结 cursor 的同名字段。任一不等 → `CURSOR_INVALID`。
6. extra-key / `title` / `token` / `Date` / 非 data descriptor / 非 `Object.prototype` → `SESSION_INVALID`。
7. 合法输出即 012-P 冻结 cursor。必须调用 012-P。不得扫描 cursor 九键闭集，不得计算 / 拼接 queryDigest。

禁止 HMAC / `Date.now` / `createHash` / 发明 FRAME/tag。

### 1.1 非目标

HMAC token、queryDigest 字节公式、list、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.3：wrong owner / query / generation 同形 `CURSOR_INVALID`。JS 不得实现 HMAC。012-A 未写死 queryDigest preimage，本刀只做不透明相等。

## 3. 架构位置

```text
future list continuation
→ compileSessionDirectoryCursorIdentityV1
→ 012-P cursor
→ frozen cursor or CURSOR_INVALID
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-cursor-identity.ts
packages/sdk/test/item-04/session-directory-cursor-identity.test.ts
packages/sdk/test/fixtures/item-04/session-directory-cursor-identity.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-S.md
```

禁止改 012-C～R 产品、roadmap。禁止占用 `FX-009` / `080`～`094`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryCursorIdentityV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `CURSOR_INVALID`。

## 5. Contract

### CTR-ITEM-04-085

**Surface：** Domain `compileSessionDirectoryCursorIdentityV1`。无 public export。

**输入 / 输出：** 012-P cursor + 三身份字段 → 冻结 cursor。

**稳定错误：** `SESSION_INVALID` | `CURSOR_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-095`。后继 list。不得当 HMAC / queryDigest 公式已通。

**版本：** `1`。发明 queryDigest / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不比较 sort / last tuple（已由 012-N / 012-Q 关）。

## 7. 验收

fixture `FX-ITEM-04-095`。至少：

- `identity-match`：三字段与 cursor 相等 → ok，值等于 012-P
- `owner-mismatch` → `CURSOR_INVALID`
- `generation-mismatch` → `CURSOR_INVALID`
- `query-mismatch` → `CURSOR_INVALID`
- `over-bound`：cursor `lastPrimaryAtMs > snapshotUpperBoundAtMs` → `CURSOR_INVALID`
- `extra-key`：root 带 `token` → `SESSION_INVALID`

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-cursor-identity.test.ts packages/sdk/test/item-04/session-directory-cursor-window.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-cursor-identity.ts packages/sdk/test/item-04/session-directory-cursor-identity.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 三字段全等才 ok；任一不等或 012-P 失败 = `CURSOR_INVALID`；root extra-key = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 7/7；012-P 回归 5/5；allowlist tsc 0；`ARCHITECTURE_VALID`。P2：fixture 未单列 digest 形错 / generation `-0`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、发明 queryDigest、list、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
