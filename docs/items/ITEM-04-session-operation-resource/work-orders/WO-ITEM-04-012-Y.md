# WO-ITEM-04-012-Y Session directory getDirectoryEntry Application 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-Y** 唯一开工入口。实现者只读本页、CTR-ITEM-04-091、已验收 [`012-W`](./WO-ITEM-04-012-W.md)、[`012-X`](./WO-ITEM-04-012-X.md)、[`012-A`](./WO-ITEM-04-012-A.md) §5.1 get。这是 directory 的 **getDirectoryEntry Application**半边：捕获 012-W Port `get`，再走 012-X 投影。**不** list、**不** setArchiveState、**不** HMAC、**不**发明 queryDigest、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`100`。字母是 **`Y`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-Y` / `CTR-ITEM-04-091` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindSessionDirectoryGetV1`。**不覆盖** list / archive / HMAC / 012-A 整页 |
| 已完成前置 | 012-W Port get-one；012-X source→entry |
| 直接后继 | list Application。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §5.1 get；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-W + 012-X | **closed** |
| `02` list / HMAC / queryDigest / setArchiveState | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **getDirectoryEntry Application**半边。list / factory 整页仍开。不把 012-A 标 ready。

## 1. 功能与目标

`bindSessionDirectoryGetV1(input)`：

1. 闭集键恰好 `schemaVersion, source`。`schemaVersion` 恰好 `1`。
2. `source` 闭集恰好 `{ get }`。`get` 必须是可枚举 data-descriptor 函数。用 `Function.prototype.bind` 捕获一次。
3. extra-key / `list` / `sessions` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ getDirectoryEntry }`。

`getDirectoryEntry(raw)`：

1. `raw` 闭集恰好 `{ ref }`（§5.1）。extra-key → `SESSION_INVALID`。
2. `await capturedGet({ sessionRef: ref })`。
3. Port 返回 `RUNTIME_OPTIONS_INVALID` / `SESSION_INVALID` / `STORAGE_CORRUPT` → 原码。
4. `value === null` → `SESSION_NOT_FOUND`。
5. 否则 `compileSessionDirectorySourceEntryV1({ schemaVersion:1, ref, observation: value })`，原码返回。

必须调用 012-W 捕获的 `get` 与 012-X。禁止 HMAC / `Date.now` / 发明 queryDigest / 实现 list。

### 1.1 非目标

list、setArchiveState、HMAC、queryDigest、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §5.1 `getDirectoryEntry({ref})`。本刀不要求 `runtimeIdentity` / `sessions`（archive 与 owner 已在 Port factory 绑定）。Memory planted 不声称 durability。

## 3. 架构位置

```text
future public getDirectoryEntry
→ bindSessionDirectoryGetV1
→ Port get
→ 012-X
→ P0 entry or NOT_FOUND
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/session-directory-get.ts
packages/sdk/test/item-04/session-directory-get.test.ts
packages/sdk/test/fixtures/item-04/session-directory-get.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-Y.md
```

禁止改 012-C～X 产品、roadmap。禁止占用 `FX-009` / `080`～`100`。禁止新建 `012-K`。

### 4.2 API

```ts
export function bindSessionDirectoryGetV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `SESSION_NOT_FOUND` | `RUNTIME_OPTIONS_INVALID` | `STORAGE_CORRUPT`。

## 5. Contract

### CTR-ITEM-04-091

**Surface：** Application `bindSessionDirectoryGetV1`。无 public export。无 list。

**输入 / 输出：** `{schemaVersion, source:{get}}` → `{ getDirectoryEntry }`。get → P0 entry | NOT_FOUND。

**稳定错误：** `SESSION_INVALID` | `SESSION_NOT_FOUND` | `RUNTIME_OPTIONS_INVALID` | `STORAGE_CORRUPT`。

**Mock / 消费方：** `FX-ITEM-04-101`。后继 public facade。不得当 list/HMAC 已通。

**版本：** `1`。加 list / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。null Port 行 = NOT_FOUND。不 throw Host error。

## 7. 验收

fixture `FX-ITEM-04-101`。至少：

- `get-hit`：planted 观察 + 对齐 ref → P0 entry
- `get-miss`：Port null → `SESSION_NOT_FOUND`
- `purged`：观察 purged → `SESSION_NOT_FOUND`
- `corrupt`：坏观察 → `STORAGE_CORRUPT`
- `bad-factory`：source 带 `list` → `RUNTIME_OPTIONS_INVALID`
- `extra-key`：getDirectoryEntry 输入带 `title` → `SESSION_INVALID`

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-get.test.ts packages/sdk/test/item-04/session-directory-source-entry.test.ts packages/sdk/test/item-04/session-directory-source.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/application/session-directory-get.ts packages/sdk/test/item-04/session-directory-get.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] hit 返回 P0 entry；miss / purged = `SESSION_NOT_FOUND`；无 list
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 7/7；012-X 回归 6/6；012-W 回归 8/8；allowlist tsc 0；`ARCHITECTURE_VALID`。真实路径 012-W `get` → 012-X。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、HMAC、queryDigest、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Application + fixture + 测试。
3. 跑 §7。不得改 roadmap。
