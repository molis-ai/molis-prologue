# WO-ITEM-05-007-G2 freezeFunction 从 007-Z context（无改 007-G 五键）

> 本页是 ACT-ITEM-05-007 的 **007-G2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-051、已验收 007-Z / 007-G / 007-S3。不得改 007-G 五键，不得改 `freeze-service.ts`，不得从 1+2 persist 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-G2` / `CTR-ITEM-05-051` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `freezeFunctionFromContext`：007-Z 五键 + `functionRef` + `expectedFingerprint` + `idempotencyKey` → 一次 007-G 同款 `freeze()`。**不覆盖** 改 007-G、1+2 persist、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-Z` / `WO-ITEM-05-007-G` / `WO-ITEM-05-007-S3` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-H2`](./WO-ITEM-05-007-H2.md) 从 context 调 freezeContracts。05-007 / 04-011 / 06-008 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-Z 五键 + 007-G；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-Z context 五键 | **closed** |
| `02` 007-G / `freeze()` 五键 | **closed**（本页只调一次，不复制 persist） |
| `03` 007 §3.5 / §6.1 freeze 吃同一 context | **closed**（本页只抽 refs，不发明第二 freeze 语义） |
| `04` 05-007 / 06-008 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-G 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-G 五键。不走 1+2 persist。不改 `freeze-service.ts`。

007 整页 `fail()` / `inspect()` / `begin()` 不吃 context，不得再切 fail-from-context 或 inspect-from-context。

## 1. 功能与目标

007 §3.5 `freezeFunction` 与 §6.1 已写死：begin 后每个 freeze await 吃同一 context。007-G 仍只吃五键。本刀抽 refs 转发：

- 闭集八键：`sessionRef`、`operationRef`、`attemptRef`、`deadline`、`signal`、`functionRef`、`expectedFingerprint`、`idempotencyKey`
- `deadline` 形状同 007-V2；`signal` 只要求 own enumerable
- `sessionRef` / `operationRef` 来自 context，再走 007-G 同款 `freeze()`
- 一次 `freeze({ sessionRef, operationRef, resources:[{ ref: functionRef, expectedFingerprint }], capabilityContextDigest, idempotencyKey })`
- `capabilityContextDigest` 只来自 factory
- extra-key / 非法 ref / 非法 digest / 非法 key：`FUNCTION_PREPARE_INPUT_INVALID`，`freeze`=0
- `freeze()` 业务错误原样抛出

### 1.1 非目标

改 007-G 五键；1+2 persist；freezeContracts from context；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `FrozenResourceReceipt`。不改 `prepare-function-freeze.ts`。不 value-import `createAdminFreezeService`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareFunctionFreezeFromContext({ functionFreeze, capabilityContextDigest })
freezeFunctionFromContext(八键)
→ 校验 007-Z 五键
→ freeze(007-G 同款 payload)
```

### 3.1 只读 accepted source

007-Z；007-G；007-V2 deadline 形状。禁止占用 `FX-ITEM-05-001`～`053`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-G.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-S3.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-G2.md
packages/sdk/src/function/application/prepare-function-freeze-context.ts
packages/sdk/test/fixtures/item-05/prepare-function-freeze-context.v1.json
packages/sdk/test/item-05/prepare-function-freeze-context.test.ts
```

禁止改 007 整页页首；禁止改 `freeze-service.ts`；禁止改 007-G 源码。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

factory 闭集：`functionFreeze`、`capabilityContextDigest`。必须自有 `freeze`。digest 必须 `sha256:` + 64 lowercase hex。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`expectedFingerprint`：`sha256:` + 64 lowercase hex。`idempotencyKey`：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`。`functionRef` 走 `canonicalExactRefBytes(..., "product-function")`。

## 5. Contract

### CTR-ITEM-05-051

**Surface：** `packages/sdk/src/function/application/prepare-function-freeze-context.ts#createProductFunctionPrepareFunctionFreezeFromContext` / `freezeFunctionFromContext`。无 public export。

**输入 / 输出：** 007-Z 五键 + 007-G 后三键 → 已有 Function `FrozenResourceReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `freeze()`。

**Mock / 消费方：** focused `FX-ITEM-05-054`。后继 freezeContracts from context / 007 整页 orchestrator。

**版本：** `1`。改 007-G 五键 / 1+2 persist / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。`freeze` 最多一次。capability digest 只来自 factory。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-function-freeze-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-054",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 `freeze`，`resources.length=1`，session/operation refs 来自 context；extra-key 时 `freeze`=0。007-G 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-function-freeze-context.test.ts packages/sdk/test/item-05/prepare-function-freeze.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-function-freeze-context.ts packages/sdk/test/fixtures/item-05/prepare-function-freeze-context.v1.json packages/sdk/test/item-05/prepare-function-freeze-context.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-G 五键、1+2 persist、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + focused。
3. 跑 §7。
