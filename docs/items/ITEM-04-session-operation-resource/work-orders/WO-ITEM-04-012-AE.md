# WO-ITEM-04-012-AE Session directory list continuation Application 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-AE** 唯一开工入口。实现者只读本页、CTR-ITEM-04-097、已验收 [`012-R`](./WO-ITEM-04-012-R.md)、[`012-AD`](./WO-ITEM-04-012-AD.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.3。这是 directory 的 **list continuation Application**半边：捕获观察数组，`listContinuation` 必须调用 012-R，再对投影 items 做 ref 去重。不得把 012-R 投影喂回 012-V。**不**编 nextCursor、**不** HMAC、**不**发明 queryDigest FRAME、**不** Source Port `list`、**不** `AtomicStorePort.list`。cursor 的 `queryDigest` 只做已验收 `sha256:` 原样绑定，本刀不算 digest。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`106`。字母是 **`AE`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-AE` / `CTR-ITEM-04-097` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindSessionDirectoryListContinuationV1`。**不覆盖** nextCursor / HMAC / Port.list / 012-A 整页 |
| 已完成前置 | 012-R continuation Domain；012-AD 首页 Application 姿势 |
| 直接后继 | [`012-AF`](./WO-ITEM-04-012-AF.md) list pages kit 已 `done`。HMAC / Port.list 仍 blocked。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.3 + 012-AD 捕获姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-R + 012-AD 姿势 | **closed** |
| `02` HMAC / queryDigest FRAME / Port.list / native window | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **list continuation Application**半边。不拆 hasMore / snapshotDigest / queryDigest 微页。不把 012-A 标 ready。

012 leftover：不得发明 HMAC / queryDigest FRAME。012-R cursor 已有 caller `queryDigest` `sha256:` 字段；本刀只原样交给 012-R，不算 preimage。

## 1. 功能与目标

`bindSessionDirectoryListContinuationV1(input)`：

1. 闭集键恰好 `schemaVersion, entries`。`schemaVersion` 恰好 `1`。
2. `entries` 必须是 `Array.prototype` 数组。bind 时 `slice` 再 `Object.freeze` 捕获一次。
3. extra-key / `list` / `title` / `Date` / `token` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ listContinuation }`。

`listContinuation(raw)`：

1. 闭集键恰好 `schemaVersion, query, cursor`。`schemaVersion` 恰好 `1`。否则 `SESSION_INVALID`。
2. 必须调用 `compileSessionDirectoryContinuationPageV1({schemaVersion:1, query, cursor, entries: captured})`。失败原码返回（`SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED` | `CURSOR_INVALID`）。
3. 012-R `items` 已是 012-L 投影。**禁止**喂回 012-V / 012-U。
4. 对 `items` 按 `kind\\0id\\0revision` 去重；重复 → `SESSION_INVALID`。
5. 成功冻结 `{ schemaVersion:1, items }`。无 `nextCursor` / `hasMore` / 新算 digest。

bind 后改原 `entries` 不得影响已捕获页。禁止 HMAC / `Date.now` / 发明 queryDigest FRAME / Port.list / `AtomicStorePort.list`。

### 1.1 非目标

nextCursor HMAC token、queryDigest 公式、Source Port list、hasMore 独立页、标 012-A ready、public facade。

## 2. 必要背景

012-AD 只做无 cursor 首页。012-R 已验收严格 after 投影。本刀把 012-R 收成 Application，姿势对齐 012-AD。cursor 是 012-I 逻辑九键对象，不是 HMAC 字符串。

## 3. 架构位置

```text
future listDirectory continuation
→ bindSessionDirectoryListContinuationV1
→ compileSessionDirectoryContinuationPageV1
→ projected items + ref uniq
```

必须放在 `packages/sdk/src/session/application/session-directory-list-continuation.ts`。禁止 public export。禁止 Domain import Port。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/session-directory-list-continuation.ts
packages/sdk/test/item-04/session-directory-list-continuation.test.ts
packages/sdk/test/fixtures/item-04/session-directory-list-continuation.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-AD.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-AE.md
```

禁止改 012-R / 012-AD 产品、roadmap、`FX-009` / `020` / `080`～`106`。禁止 leftover junk。禁止新建 `012-K`。

### 4.2 API

```ts
export function bindSessionDirectoryListContinuationV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。方法错误码归 012-R。

## 5. Contract

### CTR-ITEM-04-097

**Surface：** application `bindSessionDirectoryListContinuationV1`。无 public export。

**输入 / 输出：** `{schemaVersion, entries}` → `{ listContinuation }`。`listContinuation({schemaVersion, query, cursor})` → `{schemaVersion, items}`。

**稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-107`。不得当 listDirectory / HMAC / 012-A 整页已通。

**版本：** `1`。加 HMAC / 自算 queryDigest / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不算 digest。不读 Port.list。cursor.`queryDigest` 只原样绑定。

## 7. 验收

fixture `FX-ITEM-04-107`。至少：

- `bind-ok`：listContinuation 与单独 012-R 的 items 相等（可用 012-R `after-keep` 同形：cursor last=`sess1`@2 → items=`sess2`）
- `equal-drop`：锚点自身不出现
- `cursor-invalid`：缺 cursor / 越界窗口 → `CURSOR_INVALID`
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `entries`，仍走捕获数组

源码必须含 `compileSessionDirectoryContinuationPageV1`。不得含 `HMAC` / `createHmac` / `listDirectory` / `AtomicStore`。不得含自算 digest 的 tag/FRAME。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-list-continuation.test.ts packages/sdk/test/item-04/session-directory-continuation-page.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/application/session-directory-list-continuation.ts packages/sdk/test/item-04/session-directory-list-continuation.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] listContinuation 调用 012-R 并对投影去重；与单独 012-R items 相等
- [x] 012-A / 012-B / 011 整页仍 blocked；无 HMAC / 自算 queryDigest

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；012-R 回归 8/8；合计 16/16；allowlist tsc 0；`ARCHITECTURE_VALID`。不把投影喂回 012-V。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、Port.list、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready / ready`。012-A 仍 blocked。
2. 写 Application + `FX-ITEM-04-107` + focused。
3. 跑 §7。不得改 roadmap。不得 commit。
