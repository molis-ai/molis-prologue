# WO-ITEM-04-012-X Session directory source→entry 投影半边

> 本页是 ACT-ITEM-04-012-A 的 **012-X** 唯一开工入口。实现者只读本页、CTR-ITEM-04-090、已验收 [`012-W`](./WO-ITEM-04-012-W.md)、[`012-O`](./WO-ITEM-04-012-O.md)、[`012-L`](./WO-ITEM-04-012-L.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.4 / §5.1。这是 directory 的 **Port observation → P0 entry**半边：请求 ref 必须等于 source session.ref；`purged` / miss 同形 `SESSION_NOT_FOUND`。**不** list、**不** HMAC、**不**发明 queryDigest、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`099`。字母是 **`X`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-X` / `CTR-ITEM-04-090` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `compileSessionDirectorySourceEntryV1`（消费 012-W Port 观察）。**不覆盖** list / HMAC / Application factory / 012-A 整页 |
| 已完成前置 | 012-W Port observation；012-O get-entry 绑定；012-L P0 字段 |
| 直接后继 | getDirectoryEntry Application。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.4 / §5.1；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-W observation + 012-O ref 绑定 | **closed** |
| `02` list / HMAC / queryDigest / Port factory | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-08` 的 **source→entry 投影**半边。Application factory / list 仍开。不把 012-A 标 ready。

## 1. 功能与目标

`compileSessionDirectorySourceEntryV1(input)`：

1. 闭集键恰好 `schemaVersion, ref, observation`。`schemaVersion` 恰好 `1`。
2. `observation` 必须过 `compileSessionDirectorySourceObservationV1`。失败 → `SESSION_INVALID`。
3. `ref` 规则同 012-O / 012-L。
4. `observation.session.state === "purged"` 或 `ref` 与 `observation.session.ref` 逐项不等 → `SESSION_NOT_FOUND`，无 value/observation。
5. 合法输出冻结 P0 entry（012-L 同形）：`ref, state, persistence, tags=[], favorite=false, createdAtMs, updatedAtMs, lastActivityAtMs, operationCounts`。**无** `safeTitle`。`lastActivityAtMs` / `operationCounts` 用 012-W 已校验值，不重算 012-F / 012-E。
6. extra-key / `title` / `cursor` / `Date` → `SESSION_INVALID`。

必须调用 012-W observation 编译。禁止 HMAC / `Date.now` / 发明 queryDigest。

### 1.1 非目标

list、HMAC、queryDigest、Application factory、Host、12-005、标 012-A ready。

## 2. 必要背景

012-A §4.4：missing / foreign / purged = `SESSION_NOT_FOUND`。Port 已给出 lastActivity/counts，不得为了走 012-L 而捏造 `lastActivity`/`states` 对象。

## 3. 架构位置

```text
future getDirectoryEntry
→ Port get
→ compileSessionDirectorySourceEntryV1
→ P0 entry or NOT_FOUND
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/session-directory-source-entry.ts
packages/sdk/test/item-04/session-directory-source-entry.test.ts
packages/sdk/test/fixtures/item-04/session-directory-source-entry.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-X.md
```

禁止改 012-C～W 产品、roadmap。禁止占用 `FX-009` / `080`～`099`。禁止新建 `012-K`。

### 4.2 API

```ts
export function compileSessionDirectorySourceEntryV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `SESSION_NOT_FOUND`。

## 5. Contract

### CTR-ITEM-04-090

**Surface：** Application `compileSessionDirectorySourceEntryV1`。无 public export。放在 application 层是因为必须调用 Port 观察编译，Domain 不得依赖 Port。

**输入 / 输出：** request ref + 012-W observation → 012-L 同形 entry。purged / mismatch = `SESSION_NOT_FOUND`。

**稳定错误：** `SESSION_INVALID` | `SESSION_NOT_FOUND`。

**Mock / 消费方：** `FX-ITEM-04-100`。后继 Application get。不得当 list/HMAC 已通。

**版本：** `1`。把 NOT_FOUND 写成 INVALID / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。NOT_FOUND 不得带回 observation。

## 7. 验收

fixture `FX-ITEM-04-100`。至少：`ref-match`；`ref-mismatch`；`purged-state`；`bad-observation`；`extra-key`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-source-entry.test.ts packages/sdk/test/item-04/session-directory-source.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/application/session-directory-source-entry.ts packages/sdk/test/item-04/session-directory-source-entry.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] ref 对齐返回 P0 entry；purged / mismatch = `SESSION_NOT_FOUND`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 6/6；012-W 回归 8/8；allowlist tsc 0；`ARCHITECTURE_VALID`。实现在 application 层（Domain 不得依赖 Port）。调用 012-W observation 编译。purged / mismatch = `SESSION_NOT_FOUND`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、HMAC、queryDigest、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
