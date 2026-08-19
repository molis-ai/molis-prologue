# WO-ITEM-10-006-D MockHitlTerminal 普通 cancel/expire 半边

> 本页是 ACT-ITEM-10-006 的 **006-D** 唯一开工入口。实现者只读本页、CTR-ITEM-10-058、已验收 [`004-C`](./WO-ITEM-10-004-C.md)、[`004-E`](./WO-ITEM-10-004-E.md)、[`006-B`](./WO-ITEM-10-006-B.md)。这是 HITL mock 的 **普通 Pending cancel / expire**半边：捕获 `store`，方法必须调用 004-C/E，不重写 CAS。**不** pair、**不** later、**不** list、**不** Grant、**不** Clock。**不得把 10-006 / 10-004 / 10-005 / 10-003 / 10-002 / 12-005 整页标 ready。** 不得占用 `FX-ITEM-10-001`～`034`，尤其 `002` / `003`。字母是 **`D`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-006` 切片 `10-006-D` / `CTR-ITEM-10-058` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | testing `bindMockHitlTerminalV1`。**不覆盖** pair / list / 10-006 整页 |
| 已完成前置 | 004-C open persist/get；004-E cancel/expire persist；006-B store 捕获姿势 |
| 直接后继 | contract suite。10-006 / 004 / 005 整页仍 blocked |
| 迁移分类 | `适配复用` 004-C/E + 006-B；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-C + 004-E + 006-B | **closed** |
| `02` pair / later / list / Grant | **out of scope**（10-006 leftover 否决） |
| `03` 12-005 / Host execute | **out of scope** |

本页关闭 ACT-006 的 **MockHitlTerminal 普通 cancel/expire**半边。不把 10-006 标 ready。10-006 leftover 否决的是 pair / later / list，不是普通 cancel/expire。

**实现验收事实。** focused `9/9`；004-C 回归 `5/5`；004-E 回归 `5/5`；合计 `19/19`；isolated tsc 0；`ARCHITECTURE_VALID`。一次 bind 得到冻结 `{ persistOpen, persistTerminal, getRecord }`；方法调用 004-C/E，源含字面静态 import `persistOpenPendingV1` / `persistOrdinaryPendingTerminalV1` / `getPendingRecordV1`，不含 `proposePendingTransitionV1`。bind-ok 与单独 004-C persist+get 相等；cancel-ok / expire-ok after 与单独 004-E 相等；根 `list`=`RUNTIME_OPTIONS_INVALID`；bind 后改原 `store.commit` 仍走捕获实现。URL 加载已否决。004-E 仅类型收窄（`proposal.status === "ok"` 后先 `'proposalKind' in proposal.value`），好让 isolated tsc 跟随静态 import；不改 CAS / 错误码 / envelope / fingerprint / reducer。无 pair / later / list / Grant / `Date.now`。10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 `incomplete/blocked`。独立复核未跑。

004-E `persist-pending-terminal.ts` isolated tsc 有与 004-D 同形的 `proposalKind` 预存错误。本刀允许、且仅允许对该文件做 **type-narrow only**（`'proposalKind' in`），好让字面静态 import 同时过 architecture 与 isolated tsc。不改 CAS / 错误码 / envelope / fingerprint / reducer。

## 1. 功能与目标

`bindMockHitlTerminalV1(input)`：

1. 闭集键恰好 `schemaVersion, store`。`schemaVersion` 恰好 `1`。
2. `store` 必须有可枚举 data-descriptor 函数 `get` 与 `commit`。用 `Function.prototype.bind` 捕获一次。
3. extra-key / `list` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 必须调用 `persistOpenPendingV1`、`persistOrdinaryPendingTerminalV1`、`getPendingRecordV1`。
5. 合法输出冻结 `{ persistOpen, persistTerminal, getRecord }`。

`persistOpen(raw)` → `persistOpenPendingV1({store: captured, ...raw})`  
`persistTerminal(raw)` → `persistOrdinaryPendingTerminalV1({store: captured, ...raw})`  
`getRecord(raw)` → `getPendingRecordV1({store: captured, ...raw})`

方法错误码仍归 004-C/E。bind 后改原 `store.commit` 不得影响已捕获实现。

禁止 HMAC / `Date.now` / pair / later / list / Clock / 改 004-C 产品 / 改 004-E 运行时。

### 1.1 非目标

approval pair、later、list、Grant、identity、12-005、Host execute、标 10-006 ready、改 006-A/B/C 产品。

## 2. 必要背景

006-B 只组普通 open + respond。004-E 已验收普通 cancel/expire persist。本刀只把 004-E 收成 testing factory，open 仍走 004-C。测试 store 用 `createAtomicStoreKernel`。不读 Clock；`expire` 命令的时刻由 caller 信封提供，本刀不发明 `expiredAt`。

## 3. 架构位置

```text
future 10-006 contract suite
→ bindMockHitlTerminalV1
→ persistOpenPendingV1 / persistOrdinaryPendingTerminalV1 / getPendingRecordV1
```

必须放在 `packages/sdk/src/testing/mock-hitl-terminal.ts`。禁止 public export。禁止改 004-C 产品。004-E 文件只许 type-narrow。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/testing/mock-hitl-terminal.ts
packages/sdk/test/item-10/p0/mock-hitl-terminal.test.ts
packages/sdk/test/fixtures/item-10/mock-hitl-terminal.v1.json
packages/sdk/src/agent/application/persist-pending-terminal.ts
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006-C.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-006-D.md
```

`persist-pending-terminal.ts` 仅 **type-narrow only**。URL 加载已否决。不得把 004-E / 10-004 / 10-006 整页标 ready。禁止改 004-C / 006-A/B/C 产品、roadmap、`FX-001`～`034`。禁止 leftover junk。

### 4.2 API

```ts
export function bindMockHitlTerminalV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。方法错误码仍归 004-C/E。

## 5. Contract

### CTR-ITEM-10-058

**Surface：** testing `bindMockHitlTerminalV1`。无 public export。

**输入 / 输出：** `{schemaVersion, store}` → `{ persistOpen, persistTerminal, getRecord }`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-10-035`。不得当 pair / 10-006 整页已通。

**版本：** `1`。加 pair/list / 标 10-006 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不重写 CAS。不发明 `expiredAt`。不读 Clock。

## 7. 验收

fixture `FX-ITEM-10-035`。至少：

- `bind-ok`：普通 kind open persist + get 与单独 004-C 相等
- `cancel-ok`：open 后再 cancel，after 与单独 004-E 相等
- `expire-ok`：open 后再 expire，after 与单独 004-E 相等
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`
- `bind-capture`：bind 后改原 `store.commit`，仍走捕获实现

测试 store 用 `createAtomicStoreKernel`。源码必须含 `persistOpenPendingV1` / `persistOrdinaryPendingTerminalV1` / `getPendingRecordV1`，不得含 `proposePendingTransitionV1`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-10/p0/mock-hitl-terminal.test.ts packages/sdk/test/item-10/p0/persist-pending.test.ts packages/sdk/test/item-10/p0/persist-pending-terminal.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/testing/mock-hitl-terminal.ts packages/sdk/test/item-10/p0/mock-hitl-terminal.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 调用 004-C/E；cancel/expire 与单独调用相等
- [x] 10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 9/9；004-C 回归 5/5；004-E 回归 5/5；合计 19/19；allowlist tsc 0；`ARCHITECTURE_VALID`。004-E 仅类型收窄。10-006 / 004 / 005 / 003 / 002 / 12-005 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 pair、list、Grant、改 004-E 运行时、标 10-006 / 12-005 ready 时停止。

## 9. 开工顺序

1. 页首已 `ready / done`。10-006 仍 blocked。
2. testing factory + `FX-ITEM-10-035` + focused 已交付。
3. §7 已跑绿。不得改 roadmap。不得 commit。
