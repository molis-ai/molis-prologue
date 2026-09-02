# WO-ITEM-05-007-U2 recoverPreparedInput 从 007-Z context（无改 007-U 五键）

> 本页是 ACT-ITEM-05-007 的 **007-U2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-057、已验收 007-Z / 007-U / 007-J2。不得改 007-U 五键，不得改 ITEM-04 source，不得从 read / 007-E 装配或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-U2` / `CTR-ITEM-05-057` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recoverPreparedInputFromContext`：007-Z 五键 + `resourceRef` + `expectedContentDigest` → 一次 007-U 五键。**不覆盖** 改 007-U、read、007-E 装配、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-Z` / `WO-ITEM-05-007-U` / `WO-ITEM-05-007-J2` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AA`](./WO-ITEM-05-007-AA.md) 对账 BindingV1 `inputResource`。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-Z 五键 + 007-U；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-Z context 五键 | **closed** |
| `02` 007-U / 04-007-I 五键 | **closed**（本页只调一次，不复制 Store） |
| `03` 007 §3.4 / §6.2 recover 吃同一 context | **closed**（本页只抽 refs，不发明 read 正文） |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-U 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-U 五键。不读正文。不装配 007-E。不改 ITEM-04 source。

007 整页 `fail()` / `inspect()` / `begin()` 不吃 context，不得再切 fail-from-context 或 inspect-from-context。read Port 仍归 WO-008，ACT-007 call count 恒 0。

## 1. 功能与目标

007 §3.4 `recoverReceipt` 与 §6.2 已写死：input resource response loss 只 recover exact committed receipt，并吃同一 context。007-U 仍只吃五键。本刀抽 refs 转发：

- 闭集七键：`sessionRef`、`operationRef`、`attemptRef`、`deadline`、`signal`、`resourceRef`、`expectedContentDigest`
- `deadline` 形状同 007-V2；`signal` 只要求 own enumerable
- 一次 `recoverPreparedInput({ sessionRef, operationRef, attemptRef, resourceRef, expectedContentDigest })`
- extra-key / 非法 ref / 非法 digest：`FUNCTION_PREPARE_INPUT_INVALID`，recover=0
- 04-007-I 业务错误原样抛出
- 不装配 007-E `receiptDigest`，不读正文

### 1.1 非目标

改 007-U 五键；read 正文；007-E 装配；rewrite；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `PreparedInputRecoverReceipt`。不改 `prepare-input-recover.ts`。不改 `resource-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareInputRecoverFromContext({ inputResourceRecover })
recoverPreparedInputFromContext(七键)
→ 校验 007-Z 五键
→ recoverPreparedInput(007-U 五键)
```

### 3.1 只读 accepted source

007-Z；007-U；007-V2 deadline 形状。禁止占用 `FX-ITEM-05-001`～`059`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-U.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-J2.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-U2.md
packages/sdk/src/function/application/prepare-input-recover-context.ts
packages/sdk/test/fixtures/item-05/prepare-input-recover-context.v1.json
packages/sdk/test/item-05/prepare-input-recover-context.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source；禁止改 007-U 源码；禁止 read / 007-E 装配。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

factory 闭集：`inputResourceRecover`。必须自有 `recoverPreparedInput`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`expectedContentDigest`：`sha256:` + 64 lowercase hex。不要改成 007-E 的 `expectedReceiptDigest`。`resourceRef` 走 `canonicalExactRefBytes(..., "result-resource")`。

## 5. Contract

### CTR-ITEM-05-057

**Surface：** `packages/sdk/src/function/application/prepare-input-recover-context.ts#createProductFunctionPrepareInputRecoverFromContext` / `recoverPreparedInputFromContext`。无 public export。

**输入 / 输出：** 007-Z 五键 + 007-U 后两键 → 已有 `PreparedInputRecoverReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 04-007-I。

**Mock / 消费方：** focused `FX-ITEM-05-060`。后继 007 整页 orchestrator。

**版本：** `1`。改 007-U 五键 / read / 007-E 装配 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。`recoverPreparedInput` 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-input-recover-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-060",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 recover，五键 refs 来自 context；extra-key 时 recover=0。007-U 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-input-recover-context.test.ts packages/sdk/test/item-05/prepare-input-recover.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-input-recover-context.ts packages/sdk/test/fixtures/item-05/prepare-input-recover-context.v1.json packages/sdk/test/item-05/prepare-input-recover-context.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-U 五键、read、007-E 装配、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + focused。
3. 跑 §7。
