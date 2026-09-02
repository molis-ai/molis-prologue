# WO-ITEM-04-012-L Session directory P0 entry 投影半边

> 本页是 ACT-ITEM-04-012-A 的 **012-L** 唯一开工入口。实现者只读本页、CTR-ITEM-04-078、已验收 [`012-E`](./WO-ITEM-04-012-E.md)/[`012-F`](./WO-ITEM-04-012-F.md)/[`012-J`](./WO-ITEM-04-012-J.md)、[`012-A`](./WO-ITEM-04-012-A.md) §1.1 / §5.1 `SessionDirectoryEntry` 字面。这是 directory 的 **P0 entry 投影**半边：把已过滤 window 事实编成一条安全条目。**不** list、**不** queryDigest、**不** HMAC、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`087`。字母是 **`L`**（`K` 已由 A-10/A-13 leftover 否决，保持空闲）。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-L` / `CTR-ITEM-04-078` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryEntryV1`。**不覆盖** list / Port / cursor / 012-A 整页 |
| 已完成前置 | 012-A §5.1 entry 字面；012-E 计数；012-F lastActivity；001-D state；001-C persistence |
| 直接后继 | getDirectoryEntry Application。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §1.1/§5.1；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §5.1 entry + 012-E/F | **closed** |
| `02` list / HMAC / queryDigest / producer | **out of scope** |
| `03` 12-005 per-touch / Host execute | **out of scope**（leftover 已否决 005-E 与 execute→resolver） |

本页关闭 `BLOCK-04-012-A-08` 的 **P0 entry 投影**半边。`getDirectoryEntry` / `listDirectory` Application 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectoryEntryV1(input)`：

1. 闭集键：`schemaVersion, ref, state, persistence, createdAtMs, updatedAtMs, lastActivity, operations`。`schemaVersion` 恰好 `1`。全部必填。
2. `ref` 闭集 `{kind,id,revision}`：`kind` 恰好 `"session"`；`id` UTF-8 1..256，`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647`，拒 `-0`。
3. `state` 必须先过 `classifySessionStateV1({state})`；结果必须是 `active|archived|purging`。`purged` → `SESSION_INVALID`。
4. `persistence` 必须过 `classifySessionPersistenceV1({persistence})`。
5. `createdAtMs` / `updatedAtMs` 整数 `0..9007199254740991`，拒 `-0`。
6. `lastActivity` 必须原样交给 `compileSessionDirectoryLastActivityV1`（不得复制 max 公式）。
7. `operations` 必须原样交给 `compileSessionDirectoryOperationCountsV1`（不得复制分桶）。
8. extra-key / `safeTitle` / `tags` / `favorite` / `title` / `cursor` / `token` / `Date` / 非 data descriptor → `SESSION_INVALID`。

合法输出冻结，**无** `safeTitle` own key：

`{ ref, state, persistence, tags: [], favorite: false, createdAtMs, updatedAtMs, lastActivityAtMs, operationCounts:{active,terminal,reconciliationRequired} }`

`tags` 是 fresh frozen 空数组。`ref` 为校验后冻结拷贝。

### 1.1 非目标

list、Port、HMAC、queryDigest、producer、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §1.1：P0 entry 始终省略 `safeTitle`，`tags=[]`，`favorite=false`。012-E/F 只关公式；本刀只组装已校验事实。ITEM-04 独占 `session/**`。

## 3. 架构位置

```text
future getDirectoryEntry
→ compileSessionDirectoryEntryV1
→ 012-F lastActivity + 012-E counts + 001-C/D
→ frozen P0 entry
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-entry.ts
packages/sdk/test/item-04/session-directory-entry.test.ts
packages/sdk/test/fixtures/item-04/session-directory-entry.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-L.md
```

禁止改 012-C～J 产品、roadmap。禁止占用 `FX-009` / `080`～`087`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectoryEntryV1(input: unknown): Result;
```

稳定错误仅 `SESSION_INVALID`。

## 5. Contract

### CTR-ITEM-04-078

**Surface：** Domain `compileSessionDirectoryEntryV1`。无 public export。

**输入 / 输出：** 上表 → 冻结 P0 entry。其它 → `SESSION_INVALID`。

**稳定错误：** 仅 `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-088`。后继 getDirectoryEntry。不得当 list 已通。

**版本：** `1`。出现 `safeTitle` / 非空 tags / `favorite:true` / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。

## 7. 验收

fixture `FX-ITEM-04-088`。至少：`active-legal`；`purged-state`；`extra-key`（`safeTitle`）；`bad-ref`。

测试驱动 shipped 函数。合法行必须先断言 012-F 与 012-E 对该子对象为 ok。source 含两函数名，无 `Date.now` / HMAC / `queryDigest`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-entry.test.ts packages/sdk/test/item-04/session-directory-last-activity.test.ts packages/sdk/test/item-04/session-directory-operation-counts.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-entry.ts packages/sdk/test/item-04/session-directory-entry.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] P0 entry 无 `safeTitle`；`purged` / extra-key = `SESSION_INVALID`；调用 012-E/F
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 5/5；012-F 回归 8/8；012-E 回归 11/11；allowlist tsc 0；`ARCHITECTURE_VALID`。P2：A-13 leftover 编号已改为 078/088 归本页。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、HMAC、12-005、execute、标 012-A ready、占用 `K` 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
