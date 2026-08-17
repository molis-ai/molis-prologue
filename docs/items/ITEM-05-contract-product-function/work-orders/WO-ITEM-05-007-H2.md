# WO-ITEM-05-007-H2 freezeContracts 从 007-Z context（无改 007-H 七键）

> 本页是 ACT-ITEM-05-007 的 **007-H2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-052、已验收 007-Z / 007-H / 007-G2。不得改 007-H 七键，不得改 `freeze-service.ts`，不得从 1+2 persist 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-H2` / `CTR-ITEM-05-052` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `freezeContractsFromContext`：007-Z 五键 + 007-H 后五键 → 一次 007-H 同款 `freeze()`。**不覆盖** 改 007-H、1+2 persist、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-Z` / `WO-ITEM-05-007-H` / `WO-ITEM-05-007-G2` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-T2`](./WO-ITEM-05-007-T2.md) 从 context 调 write。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-Z 五键 + 007-H；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-Z context 五键 | **closed** |
| `02` 007-H / `freeze()` 七键与 005-A 排序 | **closed**（本页只调一次，不复制 persist） |
| `03` 007 §3.5 / §6.1 freeze 吃同一 context | **closed**（本页只抽 refs，不发明第二排序） |
| `04` 05-007 / 06-008 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-H 回归 8/8；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-H 七键。不走 1+2 persist。不改 `freeze-service.ts`。

007 整页 `fail()` / `inspect()` / `begin()` 不吃 context，不得再切 fail-from-context 或 inspect-from-context。

## 1. 功能与目标

007 §3.5 `freezeContracts` 与 §6.1 已写死：begin 后每个 freeze await 吃同一 context。007-H 仍只吃七键。本刀抽 refs 转发：

- 闭集十键：`sessionRef`、`operationRef`、`attemptRef`、`deadline`、`signal`、`inputContractRef`、`inputContractFingerprint`、`outputContractRef`、`outputContractFingerprint`、`idempotencyKey`
- `deadline` 形状同 007-V2；`signal` 只要求 own enumerable
- `sessionRef` / `operationRef` 来自 context
- 同 ref（`kind`/`id`/`revision` exact）拒绝；排序仍走 007-H 已写死规则：先 `id` UTF-16 code-unit，再 `revision`
- 一次 `freeze({ sessionRef, operationRef, resources:[sorted,sorted], capabilityContextDigest, idempotencyKey })`
- `capabilityContextDigest` 只来自 factory
- extra-key / 同 ref / 非法 ref / 非法 digest / 非法 key：`FUNCTION_PREPARE_INPUT_INVALID`，`freeze`=0
- `freeze()` 业务错误原样抛出

### 1.1 非目标

改 007-H 七键；1+2 persist；改 005-A 排序；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `FrozenResourceReceipt`。不改 `prepare-contract-freeze.ts`。不 value-import `createAdminFreezeService`。不改 ITEM-06 Domain。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareContractFreezeFromContext({ contractFreeze, capabilityContextDigest })
freezeContractsFromContext(十键)
→ 校验 007-Z 五键
→ 同 007-H 拒同 ref、排序两 entry
→ freeze(007-H 同款 payload)
```

### 3.1 只读 accepted source

007-Z；007-H；007-V2 deadline 形状；005-A 排序/distinct。禁止占用 `FX-ITEM-05-001`～`054`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-H.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-G2.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-H2.md
packages/sdk/src/function/application/prepare-contract-freeze-context.ts
packages/sdk/test/fixtures/item-05/prepare-contract-freeze-context.v1.json
packages/sdk/test/item-05/prepare-contract-freeze-context.test.ts
```

禁止改 007 整页页首；禁止改 `freeze-service.ts` / `prepare-freeze-plan.ts`；禁止改 007-H 源码。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

factory 闭集：`contractFreeze`、`capabilityContextDigest`。必须自有 `freeze`。digest 必须 `sha256:` + 64 lowercase hex。非法 factory → `RUNTIME_OPTIONS_INVALID`。

两 fingerprint：`sha256:` + 64 lowercase hex。`idempotencyKey`：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`。Contract ref 走 `canonicalExactRefBytes(..., "contract")`。

## 5. Contract

### CTR-ITEM-05-052

**Surface：** `packages/sdk/src/function/application/prepare-contract-freeze-context.ts#createProductFunctionPrepareContractFreezeFromContext` / `freezeContractsFromContext`。无 public export。

**输入 / 输出：** 007-Z 五键 + 007-H 后五键 → 已有 Contract `FrozenResourceReceipt`；bundle 恰好 2 distinct sorted entries。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `freeze()`。

**Mock / 消费方：** focused `FX-ITEM-05-055`。后继 write from context / 007 整页 orchestrator。

**版本：** `1`。改 007-H 七键 / 1+2 persist / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。`freeze` 最多一次。capability digest 只来自 factory。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-contract-freeze-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-055",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 `freeze`，`resources.length=2`，session/operation refs 来自 context，顺序等于 007-H 规则；extra-key 时 `freeze`=0。007-H 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-contract-freeze-context.test.ts packages/sdk/test/item-05/prepare-contract-freeze.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-contract-freeze-context.ts packages/sdk/test/fixtures/item-05/prepare-contract-freeze-context.v1.json packages/sdk/test/item-05/prepare-contract-freeze-context.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-H 七键、1+2 persist、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + focused。
3. 跑 §7。
