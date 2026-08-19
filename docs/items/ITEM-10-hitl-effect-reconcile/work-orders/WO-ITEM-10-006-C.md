# WO-ITEM-10-006-C MockHitlKit 组合半边

> 本页是 ACT-ITEM-10-006 的 **006-C** 唯一开工入口。实现者只读本页、CTR-ITEM-10-057、已验收 [`006-A`](./WO-ITEM-10-006-A.md)、[`006-B`](./WO-ITEM-10-006-B.md)。这是 HITL mock 的 **MockEffectLedger + MockHitlController 组合 factory**半边：一次绑定 `store`，输出 `{ persistPrepared, getPrepared, persistOpen, getOpen, respondOrdinary, getRecord }`。必须调用 006-A 与 006-B，不重写 persist/respond。**不** pair、**不** later、**不** list、**不** Grant、**不** cancel/expire。**不得把 10-006 / 10-004 / 10-005 / 10-003 / 10-002 / 12-005 整页标 ready。** 不得占用 `FX-ITEM-10-001`～`033`，尤其 `002` / `003`。字母是 **`C`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-006` 切片 `10-006-C` / `CTR-ITEM-10-057` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | testing `bindMockHitlKitV1`。**不覆盖** pair / list / 10-006 整页 |
| 已完成前置 | 006-A ledger mock；006-B controller mock |
| 直接后继 | [`006-D`](./WO-ITEM-10-006-D.md) terminal mock 已交付。10-006 / 004 / 005 整页仍 blocked |
| 迁移分类 | `适配复用` 006-A + 006-B 组合；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 006-A + 006-B | **closed** |
| `02` pair / later / list / Grant | **out of scope**（10-006 leftover 否决） |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 ACT-006 的 **kit factory**半边。不把 10-006 标 ready。

**实现验收事实。** focused `8/8`；006-A 回归 `9/9`；006-B 回归 `9/9`；合计 `26/26`；isolated tsc 0；`ARCHITECTURE_VALID`。一次 bind 得到冻结 `{ persistPrepared, getPrepared, persistOpen, getOpen, respondOrdinary, getRecord }`；方法引用 006-A / 006-B，源含 `bindMockEffectLedgerV1` 与 `bindMockHitlControllerV1`，不含 `persistPreparedEffectV1` / `persistOpenPendingV1` / `persistOrdinaryPendingRespondV1` / `proposePendingTransitionV1`，也不二次 `Function.prototype.bind`。bind-ok 与单独 006-A persistPrepared+getPrepared、单独 006-B persistOpen+getOpen 相等；respond-ok after 与单独 006-B 相等；根 `list` / 无 `commit`=`RUNTIME_OPTIONS_INVALID`；bind 后改原 `store.commit` 仍走已捕获实现。无 pair / list / Grant / `Date.now`。10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 `incomplete/blocked`。独立复核未跑。

## 1. 功能与目标

`bindMockHitlKitV1(input)`：

1. 闭集键恰好 `schemaVersion, store`。`schemaVersion` 恰好 `1`。
2. 必须调用 `bindMockEffectLedgerV1({schemaVersion:1, store})` 与 `bindMockHitlControllerV1({schemaVersion:1, store})`。任一失败 → `RUNTIME_OPTIONS_INVALID`。
3. extra-key / `list` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ persistPrepared, getPrepared, persistOpen, getOpen, respondOrdinary, getRecord }`，方法引用来自 006-A / 006-B，不重写。
5. 两个 factory 各自捕获同一 `store`；kit 自己不再第二次 `Function.prototype.bind`。

禁止 HMAC / `Date.now` / pair / list / Grant / 改 006-A / 006-B / 004-C/D 产品。

### 1.1 非目标

pair persist、later、list、cancel/expire、Grant、identity、12-005、Host execute、public TestKit export、标 10-006 ready。

## 2. 必要背景

006-A 只绑 prepared Effect persist/get。006-B 只绑普通 Pending open/get/respond。未来 contract suite 要两者同时存在且共用同一测试 store。本刀只组合，不发明第三套 CAS，也不把 leftover pair/list 塞进 kit。姿势对齐已验收 [`12-007-D`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-D.md)。

## 3. 架构位置

```text
future 10-006 contract suite
→ bindMockHitlKitV1
→ 006-A persistPrepared/getPrepared
→ 006-B persistOpen/getOpen/respondOrdinary/getRecord
```

必须放在 `packages/sdk/src/testing/mock-hitl-kit.ts`。禁止 public export。禁止改 006-A / 006-B 产品。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/testing/mock-hitl-kit.ts
packages/sdk/test/item-10/p0/mock-hitl-kit.test.ts
packages/sdk/test/fixtures/item-10/mock-hitl-kit.v1.json
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006-B.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006-C.md
```

禁止改 006-A / 004 / 005 / 002 / 003 产品、roadmap、`FX-001`～`033`。禁止 leftover junk。

### 4.2 API

```ts
export function bindMockHitlKitV1(input: unknown): Result;
```

稳定错误：factory 仅 `RUNTIME_OPTIONS_INVALID`。方法错误码仍归 006-A / 006-B（即 004-A/C/D）。

## 5. Contract

### CTR-ITEM-10-057

**Surface：** testing `bindMockHitlKitV1`。无 public export。

**输入 / 输出：** `{schemaVersion, store}` → `{ persistPrepared, getPrepared, persistOpen, getOpen, respondOrdinary, getRecord }`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-10-034`。不得当 pair / 10-006 整页已通。

**版本：** `1`。重写 persist/respond / 加 pair/list / 标 10-006 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不重写 006-A / 006-B 语义。不重写 CAS。

## 7. 验收

fixture `FX-ITEM-10-034`。至少：

- `bind-ok`：kit persistPrepared+getPrepared 与单独 006-A 相等；kit persistOpen+getOpen 与单独 006-B 相等
- `respond-ok`：kit open 后再 respondOrdinary，after 与单独 006-B 相等
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bad-store`：store 无 `commit` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `store.commit`，kit persist/get 仍走已捕获实现

测试 store 用 `createAtomicStoreKernel`。产品源必须含 `bindMockEffectLedgerV1` 与 `bindMockHitlControllerV1`，不得含 `persistPreparedEffectV1` / `persistOpenPendingV1` / `persistOrdinaryPendingRespondV1` / `proposePendingTransitionV1`（证明只组合、不重写）。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-10/p0/mock-hitl-kit.test.ts packages/sdk/test/item-10/p0/mock-effect-ledger.test.ts packages/sdk/test/item-10/p0/mock-hitl-controller.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/testing/mock-hitl-kit.ts packages/sdk/test/item-10/p0/mock-hitl-kit.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 一次 bind 得到 ledger 两方法 + controller 四方法；不重写 006-A/B
- [x] 10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 8/8；006-A 回归 9/9；006-B 回归 9/9；合计 26/26；allowlist tsc 0；`ARCHITECTURE_VALID`。只组合 006-A/B，不重写 persist/respond。10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 pair、list、Grant、改 006-A/B、标 10-006 / 12-005 ready 时停止。

## 9. 开工顺序

1. 页首已 `ready / done`。10-006 仍 blocked。
2. testing factory + `FX-ITEM-10-034` + focused 已交付。
3. §7 已跑绿。不得改 roadmap。不得 commit。
