# WO-ITEM-04-012-AD Session directory list first-page Application 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-AD** 唯一开工入口。实现者只读本页、CTR-ITEM-04-096、已验收 [`012-M`](./WO-ITEM-04-012-M.md)、[`012-U`](./WO-ITEM-04-012-U.md)、[`012-V`](./WO-ITEM-04-012-V.md)、[`012-AC`](./WO-ITEM-04-012-AC.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.2。这是 directory 的 **list 首页 Application**半边：捕获观察数组，`listFirstPage` 必须调用 012-M，再对投影 items 做 ref 去重。不得把 012-M 投影喂回 012-V。**不** nextCursor、**不** HMAC、**不**发明 queryDigest、**不** Source Port `list`、**不** `AtomicStorePort.list`。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`105`。字母是 **`AD`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-AD` / `CTR-ITEM-04-096` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindSessionDirectoryListFirstPageV1`。**不覆盖** nextCursor / HMAC / Port.list / 012-A 整页 |
| 已完成前置 | 012-M 首页；012-U 去重；012-V 顺序；012-AC factory 姿势 |
| 直接后继 | [`012-AE`](./WO-ITEM-04-012-AE.md) list continuation 已 `done`。HMAC / Port.list 仍 blocked。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.2 首页；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-M + 012-U + 012-V | **closed** |
| `02` HMAC / queryDigest FRAME / Port.list / native window | **out of scope**（012 leftover 否决发明） |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **list 首页 Application**半边。不拆 hasMore / snapshotDigest / queryDigest 微页。不把 012-A 标 ready。

012 leftover：不得再拆 hasMore / snapshotDigest / queryDigest；不得发明 HMAC / queryDigest FRAME。本刀输出 **无** `nextCursor` / `hasMore` / digest。观察集由测试注入冻结数组，不是 `AtomicStorePort.list`。

## 1. 功能与目标

`bindSessionDirectoryListFirstPageV1(input)`：

1. 闭集键恰好 `schemaVersion, entries`。`schemaVersion` 恰好 `1`。
2. `entries` 必须是 `Array.prototype` 数组。bind 时 `slice` 再 `Object.freeze` 捕获一次。
3. extra-key / `list` / `cursor` / `title` / `Date` / `token` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ listFirstPage }`。

`listFirstPage(raw)`：

1. 必须调用 `compileSessionDirectoryFirstPageV1({schemaVersion:1, query: raw, entries: captured})`。失败原码返回。
2. 012-V / 012-U 再走 012-L，而 012-M `items` 已是投影（含 `tags` / `favorite` / `lastActivityAtMs`）。**禁止**把投影喂回 012-V。
3. 对 `first.items` 按 `kind\\0id\\0revision` 去重；重复 → `SESSION_INVALID`。顺序已由 012-M 排好。
4. 成功输出冻结 `{ schemaVersion:1, items }`，`items` 为 012-M 的 items。无 `nextCursor` / `hasMore` / `queryDigest`。

bind 后改原 `entries` 数组不得影响已捕获页。

禁止 HMAC / `Date.now` / 发明 queryDigest FRAME / 调 Port.list / 调 `AtomicStorePort.list`。

### 1.1 非目标

continuation / nextCursor / HMAC token / Source Port list / hasMore 独立页 / 标 012-A ready / public facade。

## 2. 必要背景

012-M 只投影首页。012-U/V 校验去重与顺序。012-AC 已有 Application factory 姿势。012-R 后继是 list Application；HMAC / queryDigest 仍开，本刀只做无 cursor 的首页收口。

## 3. 架构位置

```text
future listDirectory
→ bindSessionDirectoryListFirstPageV1
→ compileSessionDirectoryFirstPageV1
→ compileSessionDirectoryPageOrderV1
```

必须放在 `packages/sdk/src/session/application/session-directory-list-first-page.ts`。禁止 public export。禁止 Domain import Port。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/session-directory-list-first-page.ts
packages/sdk/test/item-04/session-directory-list-first-page.test.ts
packages/sdk/test/fixtures/item-04/session-directory-list-first-page.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-AC.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-AD.md
```

禁止改 012-M/U/V 产品、roadmap、`FX-009` / `020` / `080`～`105`。禁止 leftover junk。

### 4.2 API

```ts
export function bindSessionDirectoryListFirstPageV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。方法错误码归 012-M/V（`SESSION_INVALID` / `SESSION_FILTER_UNSUPPORTED`）。

## 5. Contract

### CTR-ITEM-04-096

**Surface：** application `bindSessionDirectoryListFirstPageV1`。无 public export。

**输入 / 输出：** `{schemaVersion, entries}` → `{ listFirstPage }`。`listFirstPage(query)` → `{schemaVersion, items}`。

**稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-106`。不得当 listDirectory / HMAC / 012-A 整页已通。

**版本：** `1`。加 HMAC / queryDigest / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不发明 digest。不读 Port.list。

## 7. 验收

fixture `FX-ITEM-04-106`。至少：

- `bind-ok`：listFirstPage 与单独 012-M 的 items 相等；无 nextCursor
- `filter-unsupported`：P1 `favorite` → `SESSION_FILTER_UNSUPPORTED`（归 012-M/J）
- `dup-ref`：012-M 成功但 012-V 去重失败 → `SESSION_INVALID`
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `entries`，仍走捕获数组

源码必须含 `compileSessionDirectoryFirstPageV1`。不得含 `compileSessionDirectoryPageOrderV1` / `HMAC` / `queryDigest` / `listDirectory` / `AtomicStore`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-list-first-page.test.ts packages/sdk/test/item-04/session-directory-first-page.test.ts packages/sdk/test/item-04/session-directory-page-order.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/application/session-directory-list-first-page.ts packages/sdk/test/item-04/session-directory-list-first-page.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] listFirstPage 调用 012-M 并对投影去重；与单独 012-M items 相等
- [x] 012-A / 012-B / 011 整页仍 blocked；无 HMAC / queryDigest

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 7/7；012-M 回归 6/6；012-V 回归 8/8；合计 21/21；allowlist tsc 0；`ARCHITECTURE_VALID`。不把投影喂回 012-V。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 HMAC、Port.list、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready / ready`。012-A 仍 blocked。
2. 写 Application + `FX-ITEM-04-106` + focused。
3. 跑 §7。不得改 roadmap。不得 commit。
