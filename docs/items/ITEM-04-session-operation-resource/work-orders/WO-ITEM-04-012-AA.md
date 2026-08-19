# WO-ITEM-04-012-AA Session directory get+archive factory 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-AA** 唯一开工入口。实现者只读本页、CTR-ITEM-04-093、已验收 [`012-Y`](./WO-ITEM-04-012-Y.md)、[`012-Z`](./WO-ITEM-04-012-Z.md)、[`012-A`](./WO-ITEM-04-012-A.md) §5.1。这是 directory 的 **get+archive 组合 factory**半边：一次绑定 `source.get` 与 `sessions.setArchiveState`，输出 `{ getDirectoryEntry, setArchiveState }`。**不** list、**不** HMAC、**不**发明 queryDigest、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`102`。字母是 **`AA`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-AA` / `CTR-ITEM-04-093` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindSessionDirectoryApplicationV1`。**不覆盖** list / HMAC / 012-A 整页 |
| 已完成前置 | 012-Y get；012-Z archive 委托 |
| 直接后继 | public facade。list 仍 blocked。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §5.1 去掉 list；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-Y + 012-Z | **closed** |
| `02` list / HMAC / queryDigest | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` / `A-09` 的 **get+archive factory**半边。list 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`bindSessionDirectoryApplicationV1(input)`：

1. 闭集键恰好 `schemaVersion, source, sessions`。`schemaVersion` 恰好 `1`。
2. 必须调用 `bindSessionDirectoryGetV1({schemaVersion:1, source})` 与 `bindSessionDirectoryArchiveV1({schemaVersion:1, sessions})`。任一失败 → 原码（`RUNTIME_OPTIONS_INVALID`）。
3. extra-key / `list` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ getDirectoryEntry, setArchiveState }`，分别来自 012-Y / 012-Z，不重写行为。

禁止 HMAC / `Date.now` / 发明 queryDigest / 实现 list / 复制 archive reducer。

### 1.1 非目标

list、HMAC、queryDigest、Host execute、标 012-A ready。

## 2. 必要背景

012-A §5.1 factory 还有 `runtimeIdentity` 与 list。本刀只组合已验收的 get 与 archive。owner 仍由 Port factory 绑定。

## 3. 架构位置

```text
future public facade
→ bindSessionDirectoryApplicationV1
→ 012-Y get + 012-Z archive
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/session-directory-application.ts
packages/sdk/test/item-04/session-directory-application.test.ts
packages/sdk/test/fixtures/item-04/session-directory-application.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-AA.md
```

禁止改 012-C～Z 产品、roadmap。禁止占用 `FX-009` / `080`～`102`。禁止新建 `012-K`。

### 4.2 API

```ts
export function bindSessionDirectoryApplicationV1(input: unknown): Result;
```

稳定错误：`RUNTIME_OPTIONS_INVALID`。方法错误码仍归 012-Y / 012-Z。

## 5. Contract

### CTR-ITEM-04-093

**Surface：** Application `bindSessionDirectoryApplicationV1`。无 public export。无 list。

**输入 / 输出：** `{schemaVersion, source, sessions}` → `{ getDirectoryEntry, setArchiveState }`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-103`。后继 facade。不得当 list/HMAC 已通。

**版本：** `1`。加 list / HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不重写 get/archive 语义。

## 7. 验收

fixture `FX-ITEM-04-103`。至少：

- `bind-ok`：get-hit 与 archive forward 都可用
- `bad-source`：source 带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bad-sessions`：sessions 带 `get` → `RUNTIME_OPTIONS_INVALID`
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `get-miss`：组合后 get 仍是 `SESSION_NOT_FOUND`
- `archive-invalid-target`：组合后 `purging` 仍是 `SESSION_INVALID`

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-application.test.ts packages/sdk/test/item-04/session-directory-get.test.ts packages/sdk/test/item-04/session-directory-archive.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/application/session-directory-application.ts packages/sdk/test/item-04/session-directory-application.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 一次 bind 得到 get+archive；list extra-key 失败；不重写 012-Y/Z
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 7/7；012-Y 回归 7/7；012-Z 回归 7/7；allowlist tsc 0；`ARCHITECTURE_VALID`。调用 `bindSessionDirectoryGetV1` 与 `bindSessionDirectoryArchiveV1`。list extra-key = `RUNTIME_OPTIONS_INVALID`。不重写 get/archive。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、HMAC、queryDigest、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Application + fixture + 测试。
3. 跑 §7。不得改 roadmap。
