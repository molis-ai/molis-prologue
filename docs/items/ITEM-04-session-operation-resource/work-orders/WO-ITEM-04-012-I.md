# WO-ITEM-04-012-I Session directory cursor logical V1 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-I** 唯一开工入口。实现者只读本页、CTR-ITEM-04-076、已验收 [`012-H`](./WO-ITEM-04-012-H.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3 cursor logical 字面。这是 directory cursor 的 **logical 字段闭集**半边：校验并冻结九键 body，**不** HMAC、**不** base64url token、**不** list、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`085`。字母是 **`I`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-I` / `CTR-ITEM-04-076` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryCursorLogicalV1`。**不覆盖** token/HMAC/list/012-A 整页 |
| 已完成前置 | 012-A §4.3 九键字面；012-H sort 主字段 |
| 直接后继 | token/HMAC（native）。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §4.3 logical 九键 + 012-H sort | **closed** |
| `02` HMAC / native token / list window | **out of scope** |
| `03` Host / 12-005 / execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-06` 的 **logical 字段闭集**半边。token authentication 仍开。不把 012-A 标 ready。

## 1. 功能与目标

012-A §4.3 已写死 logical V1 恰好：

`schemaVersion, ownerNamespaceDigest, queryDigest, sort, snapshotGeneration, snapshotUpperBoundAtMs, lastPrimaryAtMs, lastSessionId, lastRevision`

`compileSessionDirectoryCursorLogicalV1` 吃同一九键（`schemaVersion` 在根上）：

| 键 | 规则 |
|---|---|
| `schemaVersion` | 恰好 `1` |
| `ownerNamespaceDigest` / `queryDigest` | `sha256:` + 64 小写 hex |
| `sort` | 必须先通过 `compileSessionDirectorySortPrimaryV1({schemaVersion:1,sort})` |
| `snapshotGeneration` | 整数 `1..2147483647`，拒绝 `-0` |
| `snapshotUpperBoundAtMs` / `lastPrimaryAtMs` | 整数 `0..9007199254740991`，拒绝 `-0` |
| `lastSessionId` | UTF-8 1..256，`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` |
| `lastRevision` | 整数 `1..2147483647`，拒绝 `-0` |

合法 → 冻结九键原样拷贝（`sort` 为已校验字面）。
extra-key / 缺字段 / 非法 / 非 data descriptor / `title` / `cursor` / `token` / `mac` / `Date` → `SESSION_INVALID`。

禁止 `Date.now`、HMAC、base64。必须调用 012-H，不得复制 sort 表。

### 1.1 非目标

token、HMAC、list、window 保留、Host、12-005、标 012-A ready。

## 2. 必要背景

ITEM-04 独占 `session/**`。JS 不得实现 HMAC。

## 3. 架构位置

```text
future native token
→ compileSessionDirectoryCursorLogicalV1
→ 012-H sort
→ frozen logical body
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-cursor-logical.ts
packages/sdk/test/item-04/session-directory-cursor-logical.test.ts
packages/sdk/test/fixtures/item-04/session-directory-cursor-logical.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-I.md
```

禁止改 012-C～H 产品、roadmap。禁止占用 `FX-009` / `080`～`085`。

### 4.2 API

```ts
export function compileSessionDirectoryCursorLogicalV1(input: unknown): Result;
```

成功 `{ status:"ok", value:{ schemaVersion:1, ownerNamespaceDigest, queryDigest, sort, snapshotGeneration, snapshotUpperBoundAtMs, lastPrimaryAtMs, lastSessionId, lastRevision } }`。
稳定错误仅 `SESSION_INVALID`。

## 5. Contract

### CTR-ITEM-04-076

**Surface：** Domain `compileSessionDirectoryCursorLogicalV1`。无 public export。

**输入 / 输出：** 九键闭集 → 冻结同形。其它 → `SESSION_INVALID`。

**稳定错误：** 仅 `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-086`。后继 native token。不得当 HMAC/list 已通。

**版本：** `1`。改九键 / 在 JS 做 HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。

## 7. 验收

fixture `FX-ITEM-04-086`。至少：`updated-legal`；`created-legal`；`bad-sort`；`extra-key`。

测试驱动 shipped 函数。合法行必须先断言 `compileSessionDirectorySortPrimaryV1` 对该 `sort` 为 ok。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-cursor-logical.test.ts packages/sdk/test/item-04/session-directory-sort-primary.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-cursor-logical.ts packages/sdk/test/item-04/session-directory-cursor-logical.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 九键闭集可编译；非法 sort / extra-key = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 5/5；012-H 回归 6/6；allowlist tsc 0；`ARCHITECTURE_VALID`。P2：fixture 未覆盖 digest/id/范围突变，后继 native token 不得当完整 grammar。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、list、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
