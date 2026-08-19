# WO-ITEM-04-012-AB Session directory owner / runtimeIdentity 绑定半边

> 本页是 ACT-ITEM-04-012-A 的 **012-AB** 唯一开工入口。实现者只读本页、CTR-ITEM-04-094、已验收 [`012-W`](./WO-ITEM-04-012-W.md)、[`012-X`](./WO-ITEM-04-012-X.md)、[`012-Y`](./WO-ITEM-04-012-Y.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.4 / §5.1。这是 directory 的 **owner / runtimeIdentity 绑定**半边：factory 捕获已验收 RuntimeIdentity，在 012-W 观察上比较 `session.ownerNamespaceDigest`，foreign 与 missing 同形 `SESSION_NOT_FOUND`。**不**只包 012-X（P0 entry 不含 owner digest）。**不**改 012-Y / 012-AA 产品。**不** list、**不** HMAC、**不**发明 queryDigest、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`103`。字母是 **`AB`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-AB` / `CTR-ITEM-04-094` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindSessionDirectoryOwnerBoundGetV1`。**不覆盖** list / HMAC / 012-A 整页 |
| 已完成前置 | 012-W Port get-one；012-X source→entry；012-Y getDirectoryEntry |
| 直接后继 | owner-bound facade / 012-AA 组合。list 仍 blocked。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.4 foreign=NOT_FOUND；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-W + 012-X + 012-Y | **closed** |
| `02` list / HMAC / queryDigest | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **owner / runtimeIdentity 绑定**半边。list 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`bindSessionDirectoryOwnerBoundGetV1(input)`：

1. 闭集键恰好 `schemaVersion, runtimeIdentity, source`。`schemaVersion` 恰好 `1`。
2. `source` 闭集恰好 `{ get }`。`get` 必须是可枚举 data-descriptor 函数。用 `Function.prototype.bind` 捕获一次。该 `get` 必须是已绑定的 012-W Port `get`（返回 observation Result），不是 planted 裸函数。
3. `runtimeIdentity` 闭集恰好 `app, ownerSubjectId, runtimeInstanceId, namespaceDigest`。`app` 闭集恰好 `appId, appVersion, dataCompatibilityVersion`。必须调用 kernel `deriveOwnerNamespaceDigest({appId, ownerSubjectId})` 重算；与 `namespaceDigest` 不等、形错、extra-key、accessor、非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。**不**调用 `finalizeRuntimeIdentity`（输入形不同）。**不**复制 `prologue-owner-namespace-v1` preimage。
4. extra-key / `list` / `sessions` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
5. 必须调用 `bindSessionDirectoryGetV1({schemaVersion:1, source:{get: wrappedGet}})`。012-Y 失败 → 原码（`RUNTIME_OPTIONS_INVALID`）。
6. 合法输出冻结 `{ getDirectoryEntry }`，方法引用来自 012-Y，不重写 012-X 投影。

`wrappedGet(raw)`（先于 012-Y / 012-X）：

1. `await capturedGet(raw)`。Port 错误 / 非 Result → 原样交给 012-Y（012-Y 已转发 `SESSION_INVALID` / `RUNTIME_OPTIONS_INVALID` / `STORAGE_CORRUPT`，坏形 → `STORAGE_CORRUPT`）。
2. `value === null` → 原样返回。012-Y 会变成 `SESSION_NOT_FOUND`。
3. 否则读 **Port 已编译观察** 的 `session.ownerNamespaceDigest`（012-W 已验 `sha256:`+64 小写 hex）。与 bind 时捕获的 `runtimeIdentity.namespaceDigest` **不透明字符串相等**。
4. 不等 / 缺 digest → 返回冻结 `{ status:"ok", value:null }`。012-Y 因此得到与 miss **同形** 的 `SESSION_NOT_FOUND`。不得回 `SESSION_INVALID`、不得带 owner / digest / observation。
5. 相等 → 原样把观察交给 012-Y → 012-X。

禁止只包 012-X：P0 entry 没有 `ownerNamespaceDigest`，两条只差 owner digest 的观察会投出相同 entry。foreign 必须在观察上拒绝。

禁止 HMAC / `Date.now` / `createHash` / 发明 queryDigest / 实现 list / 改 012-Y / 012-AA。

### 1.1 非目标

list、HMAC、queryDigest、把 `runtimeIdentity` 补进 012-AA / 012-W、Host execute、标 012-A ready。

## 2. 必要背景

012-A §4.4：`getDirectoryEntry({ref})` 的 missing、foreign owner、purged 同形 `SESSION_NOT_FOUND`。012-W 观察含 `session.ownerNamespaceDigest`，但不绑定 RuntimeIdentity。012-Y 已走 Port get → 012-X。本刀在 012-Y 之前包一层 owner 过滤。Memory planted 不声称 durability。

## 3. 架构位置

```text
future public getDirectoryEntry
→ bindSessionDirectoryOwnerBoundGetV1
→ wrapped 012-W get（owner digest 比较）
→ bindSessionDirectoryGetV1
→ 012-X
→ P0 entry 或 SESSION_NOT_FOUND
```

必须放在 **application**：要调 012-Y 与已编译的 Port 观察。禁止放进 domain（会 `ARCHITECTURE_LAYER_VIOLATION`）。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/session-directory-owner-bound-get.ts
packages/sdk/test/item-04/session-directory-owner-bound-get.test.ts
packages/sdk/test/fixtures/item-04/session-directory-owner-bound-get.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-AB.md
```

禁止改 012-C～AA 产品、roadmap。禁止占用 `FX-009` / `080`～`103`。禁止新建 `012-K`。禁止改 leftover junk（`scripts/check-docs.mjs`、`docs/wyj-verify/`、`implementation-quality-hardening-plan.md`）。

### 4.2 API

```ts
export function bindSessionDirectoryOwnerBoundGetV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。方法错误码仍归 012-Y（`SESSION_INVALID` | `SESSION_NOT_FOUND` | `RUNTIME_OPTIONS_INVALID` | `STORAGE_CORRUPT`）。

## 5. Contract

### CTR-ITEM-04-094

**Surface：** Application `bindSessionDirectoryOwnerBoundGetV1`。无 public export。无 list。

**输入 / 输出：** `{schemaVersion, runtimeIdentity, source:{get}}` → `{ getDirectoryEntry }`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。方法：foreign / miss / purged = `SESSION_NOT_FOUND`。

**Mock / 消费方：** `FX-ITEM-04-104`。后继 owner-bound facade。不得当 list/HMAC 已通。

**版本：** `1`。加 list / HMAC / 标 012-A ready / 只在 P0 entry 上比 owner 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。foreign 与 miss 同形，错误/回执不含 owner / digest / observation。bind 后改原 `runtimeIdentity` 或 `source.get` 不得影响已捕获值。

## 7. 验收

fixture `FX-ITEM-04-104`。至少：

- `owner-hit`：观察 digest = 捕获 identity digest → 与单独 012-Y 相同的 P0 entry
- `foreign-owner`：两条观察只差 `session.ownerNamespaceDigest`（P0 entry 会相同）→ `SESSION_NOT_FOUND`，且无 value/observation
- `get-miss`：Port null → `SESSION_NOT_FOUND`
- `bad-identity`：`namespaceDigest` 与 `deriveOwnerNamespaceDigest` 不一致 → `RUNTIME_OPTIONS_INVALID`
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `runtimeIdentity.namespaceDigest`，仍按捕获 digest 判定

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-owner-bound-get.test.ts packages/sdk/test/item-04/session-directory-get.test.ts packages/sdk/test/item-04/session-directory-source-entry.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/application/session-directory-owner-bound-get.ts packages/sdk/test/item-04/session-directory-owner-bound-get.test.ts
node scripts/check-architecture.mjs --verify-only
```

测试必须先 `bindSessionDirectorySourcePortV1` 再交给本 factory，证明走的是 Port 编译后的观察。identity 用 `appId:"prologue.test"` + 两个不同 `ownerSubjectId`，digest 由 `deriveOwnerNamespaceDigest` 生成；观察上的 digest 只做不透明相等，不验 preimage。

### Definition of Done

- [x] foreign = `SESSION_NOT_FOUND` 且与 miss 同形；比较发生在 012-W 观察而非 012-X entry
- [x] 必须调用 012-Y；不改 012-Y / 012-AA
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；012-Y 回归 7/7；012-X 回归 6/6；allowlist tsc 0；`ARCHITECTURE_VALID`。调用 `bindSessionDirectoryGetV1`。两条只差 `session.ownerNamespaceDigest` 的观察 P0 entry 相同，foreign = 与 miss 同形的 `SESSION_NOT_FOUND`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、HMAC、queryDigest、改 012-Y/AA、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Application + fixture + 测试。
3. 跑 §7。不得改 roadmap。不得 commit。
