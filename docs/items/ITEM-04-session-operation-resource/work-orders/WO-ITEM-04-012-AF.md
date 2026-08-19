# WO-ITEM-04-012-AF Session directory list pages kit 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-AF** 唯一开工入口。实现者只读本页、CTR-ITEM-04-098、已验收 [`012-AD`](./WO-ITEM-04-012-AD.md)、[`012-AE`](./WO-ITEM-04-012-AE.md)。这是 directory 的 **list 首页 + continuation 组合 factory**半边：一次绑定 `entries`，必须调用 012-AD 与 012-AE，输出 `{ listFirstPage, listContinuation }`。**不**重写 012-M/R、**不**编 nextCursor、**不** HMAC、**不**发明 queryDigest FRAME、**不** Source Port `list`、**不** `AtomicStorePort.list`。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`107`。字母是 **`AF`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-AF` / `CTR-ITEM-04-098` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindSessionDirectoryListPagesV1`。**不覆盖** nextCursor / HMAC / Port.list / 012-A 整页 |
| 已完成前置 | 012-AD 首页 Application；012-AE continuation Application |
| 直接后继 | nextCursor / HMAC。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-AD + 012-AE 组合；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-AD + 012-AE | **closed** |
| `02` HMAC / queryDigest FRAME / Port.list | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **list pages kit**半边。不拆 hasMore / snapshotDigest 微页。不把 012-A 标 ready。

## 1. 功能与目标

`bindSessionDirectoryListPagesV1(input)`：

1. 闭集键恰好 `schemaVersion, entries`。`schemaVersion` 恰好 `1`。
2. 必须调用 `bindSessionDirectoryListFirstPageV1({schemaVersion:1, entries})` 与 `bindSessionDirectoryListContinuationV1({schemaVersion:1, entries})`。任一失败 → `RUNTIME_OPTIONS_INVALID`。
3. extra-key / `list` / `title` / `Date` / `token` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ listFirstPage, listContinuation }`，方法引用 012-AD / 012-AE，不重写。
5. kit 自己不再二次 `slice` 捕获；两个 factory 各自捕获同一 `entries`。

禁止 HMAC / `Date.now` / 发明 queryDigest FRAME / Port.list / 改 012-AD / 012-AE 产品。

### 1.1 非目标

nextCursor HMAC、queryDigest 公式、Source Port list、标 012-A ready、public facade。

## 2. 必要背景

012-AD 只绑首页。012-AE 只绑 continuation。未来 listDirectory 要两者同时存在且共用同一观察窗。本刀只组合，不发明 HMAC token。姿势对齐已验收 012-AC / 10-006-C。

## 3. 架构位置

```text
future listDirectory
→ bindSessionDirectoryListPagesV1
→ 012-AD listFirstPage + 012-AE listContinuation
```

必须放在 `packages/sdk/src/session/application/session-directory-list-pages.ts`。禁止 public export。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/session-directory-list-pages.ts
packages/sdk/test/item-04/session-directory-list-pages.test.ts
packages/sdk/test/fixtures/item-04/session-directory-list-pages.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-AE.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-AF.md
```

禁止改 012-AD / 012-AE 产品、roadmap、`FX-009` / `020` / `080`～`107`。禁止 leftover junk。禁止新建 `012-K`。

### 4.2 API

```ts
export function bindSessionDirectoryListPagesV1(input: unknown): Result;
```

稳定错误：factory 仅 `RUNTIME_OPTIONS_INVALID`。方法错误码仍归 012-AD / 012-AE。

## 5. Contract

### CTR-ITEM-04-098

**Surface：** application `bindSessionDirectoryListPagesV1`。无 public export。

**输入 / 输出：** `{schemaVersion, entries}` → `{ listFirstPage, listContinuation }`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-108`。不得当 listDirectory / HMAC / 012-A 整页已通。

**版本：** `1`。重写 012-M/R / 加 HMAC / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不重写 012-AD / 012-AE。不算 digest。

## 7. 验收

fixture `FX-ITEM-04-108`。至少：

- `bind-ok`：kit listFirstPage 与单独 012-AD 相等；kit listContinuation 与单独 012-AE 相等
- `filter-unsupported`：P1 `favorite` 仍 `SESSION_FILTER_UNSUPPORTED`
- `cursor-invalid`：缺 cursor 仍 `SESSION_INVALID`（归 012-AE）
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `entries`，kit 两方法仍走已捕获窗

源码必须含 `bindSessionDirectoryListFirstPageV1` 与 `bindSessionDirectoryListContinuationV1`。不得含 `compileSessionDirectoryFirstPageV1` / `compileSessionDirectoryContinuationPageV1` / `HMAC` / `listDirectory` / `AtomicStore`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-list-pages.test.ts packages/sdk/test/item-04/session-directory-list-first-page.test.ts packages/sdk/test/item-04/session-directory-list-continuation.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/application/session-directory-list-pages.ts packages/sdk/test/item-04/session-directory-list-pages.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 一次 bind 得到 listFirstPage + listContinuation；不重写 012-AD/AE
- [x] 012-A / 012-B / 011 整页仍 blocked；无 HMAC / Port.list

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 7/7；012-AD 回归 7/7；012-AE 回归 8/8；合计 22/22；allowlist tsc 0；`ARCHITECTURE_VALID`。只组合 012-AD/AE。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、Port.list、改 012-AD/AE、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready / ready`。012-A 仍 blocked。
2. 写 Application + `FX-ITEM-04-108` + focused。
3. 跑 §7。不得改 roadmap。不得 commit。
