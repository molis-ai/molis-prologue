# WO-ITEM-10-006-B MockHitlController 普通 Pending 半边

> 本页是 ACT-ITEM-10-006 的 **006-B** 唯一开工入口。实现者只读本页、CTR-ITEM-10-056、已验收 [`004-C`](./WO-ITEM-10-004-C.md)、[`004-D`](./WO-ITEM-10-004-D.md)、[`006-A`](./WO-ITEM-10-006-A.md)。这是 HITL mock 的 **普通 Pending persist / get / respond**半边：捕获 `store`，方法必须调用 004-C/D，不重写 CAS。**不** `effect_approval` pair、**不** cancel/expire/Clock、**不** list、**不** Grant。**不得把 10-006 / 10-004 / 10-005 / 10-003 / 10-002 / 12-005 整页标 ready。** 不得占用 `FX-ITEM-10-001`～`032`，尤其 `002` / `003`。字母是 **`B`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-006` 切片 `10-006-B` / `CTR-ITEM-10-056` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | testing `bindMockHitlControllerV1`。**不覆盖** pair / list / 10-006 整页 |
| 已完成前置 | 004-C open persist/get；004-D ordinary respond；006-A store 捕获姿势 |
| 直接后继 | [`006-C`](./WO-ITEM-10-006-C.md) kit。10-006 / 004 / 005 整页仍 blocked |
| 迁移分类 | `适配复用` 004-C/D + 006-A；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-C + 004-D + 006-A | **closed** |
| `02` pair / effect_approval respond / list / Grant | **out of scope** |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 ACT-006 的 **MockHitlController 普通 Pending**半边。不把 10-006 标 ready。

**实现验收事实。** focused `9/9`；004-C 回归 `5/5`；004-D 回归 `6/6`；合计 `20/20`；isolated tsc 0；`ARCHITECTURE_VALID`。一次 bind 得到冻结 `{ persistOpen, getOpen, respondOrdinary, getRecord }`；方法调用 004-C/D，源含字面静态 import `persistOpenPendingV1` / `getOpenPendingV1` / `persistOrdinaryPendingRespondV1` / `getPendingRecordV1`，不含 `proposePendingTransitionV1`。bind-ok 与单独 004-C persist+get 相等；respond-ok after 与单独 004-D 相等；未知 ref=`PENDING_NOT_FOUND`；根 `list`=`RUNTIME_OPTIONS_INVALID`；bind 后改原 `store.commit` 仍走捕获实现。URL 加载已否决：architecture 要求 `import()` 参数是字面 specifier。004-D 仅类型收窄，好让 isolated tsc 跟随静态 import；不改 CAS / 错误码 / envelope / fingerprint / reducer。无 pair / list / Grant / `Date.now`。10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 `incomplete/blocked`。

## 1. 功能与目标

`bindMockHitlControllerV1(input)`：

1. 闭集键恰好 `schemaVersion, store`。`schemaVersion` 恰好 `1`。
2. `store` 必须有可枚举 data-descriptor 函数 `get` 与 `commit`。用 `Function.prototype.bind` 捕获一次。
3. extra-key / `list` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 必须调用 `persistOpenPendingV1`、`getOpenPendingV1`、`persistOrdinaryPendingRespondV1`、`getPendingRecordV1`。
5. 合法输出冻结 `{ persistOpen, getOpen, respondOrdinary, getRecord }`。

`persistOpen(raw)` → `persistOpenPendingV1({store: captured, ...raw})`  
`getOpen(raw)` → `getOpenPendingV1({store: captured, ...raw})`  
`respondOrdinary(raw)` → `persistOrdinaryPendingRespondV1({store: captured, ...raw})`  
`getRecord(raw)` → `getPendingRecordV1({store: captured, ...raw})`

方法错误码仍归 004-C/D。bind 后改原 `store.commit` 不得影响已捕获实现。

禁止 HMAC / `Date.now` / pair / `effect_approval` 专用路径 / cancel / expire / Clock / 改 004-C / 006-A 产品。004-D 仅允许 type-narrow，不得改运行时。

### 1.1 非目标

approval pair、later、list、Grant、identity、12-005、Host execute、标 10-006 ready。

## 2. 必要背景

Plan ACT-006 写 `mock-hitl-controller.ts`。004 leftover 否决 pair。本刀只组普通三种 kind 的 open + respond。`effect_approval` 若经 persistOpen 进来，由 004-C 原码处理（须已有 prepared Effect）；本刀不新增 pair。

## 3. 架构位置

```text
future 10-006 contract suite
→ bindMockHitlControllerV1
→ persistOpenPendingV1 / getOpenPendingV1
→ persistOrdinaryPendingRespondV1 / getPendingRecordV1
```

必须放在 `packages/sdk/src/testing/mock-hitl-controller.ts`。禁止 public export。禁止改 004-C 产品。004-D 仅允许 type-narrow。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/testing/mock-hitl-controller.ts
packages/sdk/test/item-10/p0/mock-hitl-controller.test.ts
packages/sdk/test/fixtures/item-10/mock-hitl-controller.v1.json
packages/sdk/src/agent/application/persist-pending-respond.ts
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006-A.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006-B.md
```

`persist-pending-respond.ts` 仅 **type-narrow only**。URL 加载已否决：architecture 要求字面 specifier。004-D 类型收窄是为了 isolated tsc 跟随静态 import；不改 CAS、错误码、envelope、fingerprint、reducer 调用。不得把 004-D / 10-004 / 10-006 整页标 ready。不得新建 006-C / 011-A / 004-D 字母页。

禁止改 004-C / 006-A 产品、004-D 运行时、005 / 002 / 003 产品、roadmap、`FX-001`～`032`。禁止 leftover junk。

### 4.2 API

```ts
export function bindMockHitlControllerV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。方法错误码仍归 004-C/D。

## 5. Contract

### CTR-ITEM-10-056

**Surface：** testing `bindMockHitlControllerV1`。无 public export。

**输入 / 输出：** `{schemaVersion, store}` → `{ persistOpen, getOpen, respondOrdinary, getRecord }`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-10-033`。不得当 pair / 10-006 整页已通。

**版本：** `1`。加 pair/list / 标 10-006 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不重写 CAS。不发明 `respondedAt`。

## 7. 验收

fixture `FX-ITEM-10-033`。至少：

- `bind-ok`：普通 kind open persist + get 与单独 004-C 相等
- `respond-ok`：open 后再 ordinary respond，after 与单独 004-D 相等
- `get-miss`：未知 ref → `PENDING_NOT_FOUND`
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `store.commit`，仍走捕获实现

测试 store 用 `createAtomicStoreKernel`。源码必须含四个 004-C/D 函数名，不得含 `proposePendingTransitionV1`（不重写 reducer）。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-10/p0/mock-hitl-controller.test.ts packages/sdk/test/item-10/p0/persist-pending.test.ts packages/sdk/test/item-10/p0/persist-pending-respond.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/testing/mock-hitl-controller.ts packages/sdk/test/item-10/p0/mock-hitl-controller.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 调用 004-C/D；open + respond 与单独调用相等
- [x] 10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 9/9；004-C 回归 5/5；004-D 回归 6/6；allowlist tsc 0；`ARCHITECTURE_VALID`。字面静态 import 004-C/D；004-D 仅类型收窄。10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 pair、list、Grant、改 004-C/D 运行时、标 10-006 / 12-005 ready 时停止。

## 9. 开工顺序

1. 页首已 `ready / done`。10-006 仍 blocked。
2. testing factory + `FX-ITEM-10-033` + focused 已交付。
3. §7 已跑绿。不得改 roadmap。不得 commit。
