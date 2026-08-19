# WO-ITEM-10-006-A MockEffectLedger persist/get 半边

> 本页是 ACT-ITEM-10-006 的 **006-A** 唯一开工入口。实现者只读本页、CTR-ITEM-10-055、已验收 [`004-A`](./WO-ITEM-10-004-A.md) `persistPreparedEffectV1` / `getPreparedEffectV1`。这是 Effect mock ledger 的 **prepared persist/get factory**半边：捕获 `store`，方法必须调用已验收 persist/get，不重写 CAS。**不** pair、**不** list、**不** Grant、**不** HITL controller、**不** 12-005、**不** Host execute。**不得把 10-006 / 10-004 / 10-005 / 10-003 / 10-002 / 12-005 整页标 ready。** 不得占用 `FX-ITEM-10-001`～`031`，尤其 `002` / `003`。字母是 **`A`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-006` 切片 `10-006-A` / `CTR-ITEM-10-055` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | testing `bindMockEffectLedgerV1`。**不覆盖** HITL controller / pair / list / 10-006 整页 |
| 已完成前置 | 004-A persist/get prepared |
| 直接后继 | [`006-B`](./WO-ITEM-10-006-B.md)。10-006 / 004 / 005 整页仍 blocked |
| 迁移分类 | `适配复用` 004-A + 12-007 组合姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-A persist/get | **closed** |
| `02` pair / list / Grant / identity | **out of scope**（004 leftover 否决） |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 ACT-006 的 **MockEffectLedger persist/get**半边。不把 10-006 标 ready。

**实现验收事实。** focused `9/9`；004-A 回归 `4/4`；合计 `13/13`；allowlist tsc 0；`ARCHITECTURE_VALID`。一次 bind 得到冻结 `{ persistPrepared, getPrepared }`；方法调用 004-A，源含 `persistPreparedEffectV1` 与 `getPreparedEffectV1`，不含 `computeAtomicCommitFingerprint`。bind-ok 与单独 persist+get 相等；未知 ref=`EFFECT_NOT_FOUND`；无 `commit` / 根 `list`=`RUNTIME_OPTIONS_INVALID`；bind 后改原 `store.commit` 仍走捕获实现。无 pair / list / Grant / `Date.now`。10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 `incomplete/blocked`。独立复核未跑。

## 1. 功能与目标

`bindMockEffectLedgerV1(input)`：

1. 闭集键恰好 `schemaVersion, store`。`schemaVersion` 恰好 `1`。
2. `store` 必须是可枚举 data-descriptor 对象，且 `get` / `commit` 为函数。用 `Function.prototype.bind` 捕获一次。
3. extra-key / `list` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 必须能调用 `persistPreparedEffectV1` 与 `getPreparedEffectV1`（源码含这两个标识符）。
5. 合法输出冻结 `{ persistPrepared, getPrepared }`。

`persistPrepared(raw)`：

- `raw` 闭集恰好 `runtimeOwner, prepare, effectRef, idempotencyKey`。extra-key → 原码 `EFFECT_INVALID`（由 004-A 返回）。
- 必须调用 `persistPreparedEffectV1({store: captured, ...raw})`，原样返回。

`getPrepared(raw)`：

- `raw` 闭集恰好 `runtimeOwner, effectRef`。
- 必须调用 `getPreparedEffectV1({store: captured, ...raw})`，原样返回。

bind 后改原 `store.get` / `store.commit` 不得影响已捕获实现。

禁止 HMAC / `Date.now` / pair / list / Grant / 改 004-A 产品。

### 1.1 非目标

`mock-hitl-controller`、pair persist、list、identity/request、12-005、Host execute、标 10-006 ready。

## 2. 必要背景

Plan ACT-006 写 `packages/sdk/src/testing/mock-effect-ledger.ts`。004 leftover 否决 pair / list。本刀只把已验收 prepared persist/get 收成 testing factory，store 由测试注入 `createAtomicStoreKernel`。

## 3. 架构位置

```text
future 10-006 contract suite
→ bindMockEffectLedgerV1
→ persistPreparedEffectV1 / getPreparedEffectV1
→ AtomicStorePort
```

必须放在 `packages/sdk/src/testing/mock-effect-ledger.ts`。禁止 public export。禁止改 `agent/application/persist-effect.ts`。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/testing/mock-effect-ledger.ts
packages/sdk/test/item-10/p0/mock-effect-ledger.test.ts
packages/sdk/test/fixtures/item-10/mock-effect-ledger.v1.json
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006-A.md
```

禁止改 004 / 005 / 002 / 003 产品、roadmap、`FX-001`～`031`。禁止 leftover junk。

### 4.2 API

```ts
export function bindMockEffectLedgerV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。方法错误码仍归 004-A。

## 5. Contract

### CTR-ITEM-10-055

**Surface：** testing `bindMockEffectLedgerV1`。无 public export。

**输入 / 输出：** `{schemaVersion, store}` → `{ persistPrepared, getPrepared }`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-10-032`。不得当 pair / 10-006 整页已通。

**版本：** `1`。加 pair/list / 标 10-006 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不重写 persist/get CAS。

## 7. 验收

fixture `FX-ITEM-10-032`。至少：

- `bind-ok`：persist 后再 get，与单独 004-A persist+get 结果相等
- `get-miss`：未知 ref → `EFFECT_NOT_FOUND`
- `bad-store`：store 无 `commit` → `RUNTIME_OPTIONS_INVALID`
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `store.commit`，仍走捕获实现

测试 store 用 `createAtomicStoreKernel({cursorEpoch})`。源码必须含 `persistPreparedEffectV1` 与 `getPreparedEffectV1`，不得含 `computeAtomicCommitFingerprint`（证明不重写 CAS）。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-10/p0/mock-effect-ledger.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/testing/mock-effect-ledger.ts packages/sdk/test/item-10/p0/mock-effect-ledger.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] persist/get 调用 004-A；bind-ok 与单独 persist+get 相等
- [x] 10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 9/9；004-A 回归 4/4；allowlist tsc 0；`ARCHITECTURE_VALID`。调用 004-A persist/get，不重写 CAS。10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 pair、list、Grant、改 004-A、标 10-006 / 12-005 ready 时停止。

## 9. 开工顺序

1. 页首已 `ready / done`。10-006 仍 blocked。
2. testing factory + `FX-ITEM-10-032` + focused 已交付。
3. §7 已跑绿。不得改 roadmap。不得 commit。
