# WO-ITEM-04-012-Z Session directory setArchiveState 委托半边

> 本页是 ACT-ITEM-04-012-A 的 **012-Z** 唯一开工入口。实现者只读本页、CTR-ITEM-04-092、已验收 [`012-Y`](./WO-ITEM-04-012-Y.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.4 / §5.1 / `BLOCK-04-012-A-09`。这是 directory 的 **setArchiveState 委托**半边：闭集捕获 accepted `SessionApplicationService.setArchiveState`，输入快照后原样转发。**不**复制 archive reducer/repository/ledger、**不** list、**不** HMAC、**不**发明 queryDigest、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`101`。字母是 **`Z`**。`K` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-Z` / `CTR-ITEM-04-092` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindSessionDirectoryArchiveV1`。**不覆盖** list / HMAC / 012-A 整页 / 第二 archive owner |
| 已完成前置 | accepted `SessionApplicationService.setArchiveState`；012-A §4.4 委托字面 |
| 直接后继 | public facade 组合 get+archive。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.4 / §5.1；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` accepted setArchiveState + §4.4 委托 | **closed** |
| `02` 第二 archive repository / list / HMAC | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-09` 的 **captured delegation**半边。不复制状态机。不把 012-A 标 ready。

## 1. 功能与目标

`bindSessionDirectoryArchiveV1(input)`：

1. 闭集键恰好 `schemaVersion, sessions`。`schemaVersion` 恰好 `1`。
2. `sessions` 闭集恰好 `{ setArchiveState }`。必须是可枚举 data-descriptor 函数。`Function.prototype.bind` 捕获一次。
3. extra-key / `get` / `list` / `source` / `title` / `Date` / accessor → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ setArchiveState }`。

`setArchiveState(raw)`：

1. 闭集键恰好 `ref, expectedRevision, targetState, idempotencyKey`。
2. `ref` 规则同 012-L（`kind="session"`，id 文法，revision `1..2147483647`）。
3. `expectedRevision` 整数 `1..2147483647`，拒绝 `-0`。
4. `targetState` 恰好 `active` 或 `archived`。
5. `idempotencyKey` 必须是 string；文法由 captured service 裁决，本刀不另建 identifier 表。
6. extra-key / `title` / `cursor` / `Date` → `SESSION_INVALID`。
7. 将冻结副本交给 captured `setArchiveState`。本刀 **不**实现 active↔archived 转移、**不**算 fingerprint、**不**写 ledger。
8. 捕获函数抛错或返回非对象 → 不 throw Host error；映射为 `SESSION_INVALID`，除非返回值已是 `{status:"error", code}` 且 code 属于 `SESSION_INVALID | INVALID_TRANSITION | REVISION_CONFLICT | IDEMPOTENCY_CONFLICT`，则原码转发。
9. 合法 planted / service 回执闭集视为 value，输出 `{ status:"ok", value }`。回执字段由 service owner 定义；本刀只要求 value 是冻结副本，不校验 fingerprint 公式。

### 1.1 非目标

list、HMAC、queryDigest、archive reducer、Host execute、标 012-A ready。

## 2. 必要背景

012-A §4.4：directory 不产生本地 proposal。A-09：不得声明第二 mutation repository。转移表仍归 accepted Session service。

## 3. 架构位置

```text
future public setArchiveState
→ bindSessionDirectoryArchiveV1
→ captured SessionApplicationService.setArchiveState
→ SessionMutationReceipt
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/session-directory-archive.ts
packages/sdk/test/item-04/session-directory-archive.test.ts
packages/sdk/test/fixtures/item-04/session-directory-archive.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-Z.md
```

禁止改 012-C～Y 产品、roadmap、`session-service.ts`。禁止占用 `FX-009` / `080`～`101`。禁止新建 `012-K`。

### 4.2 API

```ts
export function bindSessionDirectoryArchiveV1(input: unknown): Result;
```

稳定错误：`SESSION_INVALID` | `RUNTIME_OPTIONS_INVALID` | `INVALID_TRANSITION` | `REVISION_CONFLICT` | `IDEMPOTENCY_CONFLICT`。

## 5. Contract

### CTR-ITEM-04-092

**Surface：** Application `bindSessionDirectoryArchiveV1`。无 public export。

**输入 / 输出：** `{schemaVersion, sessions:{setArchiveState}}` → `{ setArchiveState }`。输入快照后原样转发。

**稳定错误：** `SESSION_INVALID` | `RUNTIME_OPTIONS_INVALID` | `INVALID_TRANSITION` | `REVISION_CONFLICT` | `IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** `FX-ITEM-04-102`。后继 facade。不得当第二 archive owner / HMAC 已通。

**版本：** `1`。复制 reducer / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不 throw Host error。

## 7. 验收

fixture `FX-ITEM-04-102`。至少：

- `forward-hit`：合法输入到达 captured 函数，且参数是冻结副本
- `bad-factory`：sessions 带 `list` → `RUNTIME_OPTIONS_INVALID`
- `extra-key`：输入带 `title` → `SESSION_INVALID`
- `bad-target`：`targetState="purging"` → `SESSION_INVALID`
- `service-invalid-transition`：captured 返回该码 → 原码
- `bind-capture`：bind 后改原函数，仍走捕获实现

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-archive.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/application/session-directory-archive.ts packages/sdk/test/item-04/session-directory-archive.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 只委托、不复制转移表；factory extra-key = `RUNTIME_OPTIONS_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 7/7；allowlist tsc 0；`ARCHITECTURE_VALID`。只委托、不复制转移表。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要复制 archive reducer、list、HMAC、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Application + fixture + 测试。
3. 跑 §7。不得改 roadmap。
