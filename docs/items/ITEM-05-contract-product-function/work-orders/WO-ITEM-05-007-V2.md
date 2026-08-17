# WO-ITEM-05-007-V2 checkDeadline 从 007-Z context（无改 007-V 三键）

> 本页是 ACT-ITEM-05-007 的 **007-V2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-048、已验收 007-Z / 007-V / 004-T。不得改 007-V 三键，不得改 ITEM-04 source，不得从 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-V2` / `CTR-ITEM-05-048` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `checkDeadlineFromContext`：007-Z 五键 → 由 deadline `expires-started` 得 `operationTotalMs` → 一次 007-V/004-T。**不覆盖** 改 007-V 三键、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-Z` / `WO-ITEM-05-007-V` / `WO-ITEM-04-004-T` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-R2`](./WO-ITEM-05-007-R2.md) 从 context 调 recordStage。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-Z 五键 + 004-Y `expires=started+total` + 007-V；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-Z context 五键 | **closed** |
| `02` 007-V / 004-T 三键 | **closed**（本页只调一次） |
| `03` 004-Y `expires=started+operationTotalMs` | **closed** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-V 回归 5/5；007-Z 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-V 三键。不改 ITEM-04 source。

## 1. 功能与目标

007 §6.1：await 之后用同一 context 调 `checkDeadline`。007-V 仍只吃三键。004-Y 已写死 `expires=started+operationTotalMs`。

本刀：

- 闭集五键 = 007-Z 输出：`sessionRef`、`operationRef`、`attemptRef`、`deadline`、`signal`
- `deadline` 闭集五键：`schemaVersion`、`startedAtMonotonicMs`、`expiresAtMonotonicMs`、`clockFingerprint`、`deadlineDigest`
- `operationTotalMs = expiresAtMonotonicMs - startedAtMonotonicMs`，再走 007-V 已有 `1..900000` / 拒 `-0`
- 一次 `checkProductFunctionPreparationDeadline({ operationRef, attemptRef, operationTotalMs })`
- extra-key / 非法 deadline / 非法 total：`FUNCTION_PREPARE_INPUT_INVALID`，004-T=0
- 004-T 业务错误原样抛出
- `signal` / `sessionRef` 只校验存在与 session ref 形状，不 abort、不采样 Clock

### 1.1 非目标

改 007-V 三键；recordStage from context；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import 004-T receipt。不改 `prepare-deadline-check.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareDeadlineCheckFromContext({ operationDeadline })
checkDeadlineFromContext(007-Z 五键)
→ total = expires - started
→ checkProductFunctionPreparationDeadline(三键)
```

### 3.1 只读 accepted source

007-Z；007-V；004-Y expires 公式。禁止占用 `FX-ITEM-05-001`～`050`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-V.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-Z.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-V2.md
packages/sdk/src/function/application/prepare-deadline-check-context.ts
packages/sdk/test/fixtures/item-05/prepare-deadline-check-context.v1.json
packages/sdk/test/item-05/prepare-deadline-check-context.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source；禁止改 007-V 源码。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

factory 闭集：`operationDeadline`。必须自有 `checkProductFunctionPreparationDeadline`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`schemaVersion` 只认 `1`。`deadlineDigest` 必须是 `sha256:` + 64 lowercase hex。`clockFingerprint` 走已有 Clock fingerprint 形状。`signal` 必须是 own enumerable 键（本页不 `instanceof`）。

## 5. Contract

### CTR-ITEM-05-048

**Surface：** `packages/sdk/src/function/application/prepare-deadline-check-context.ts#createProductFunctionPrepareDeadlineCheckFromContext` / `checkDeadlineFromContext`。无 public export。

**输入 / 输出：** 007-Z 五键 → 已有 `{ outcome:"active"|"expired" }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-T。

**Mock / 消费方：** focused `FX-ITEM-05-051`。后继 recordStage from context。

**版本：** `1`。改 007-V 三键 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。004-T 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-deadline-check-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-051",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 004-T，三键 total = expires-started；extra-key 时 004-T=0。007-V 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-deadline-check-context.test.ts packages/sdk/test/item-05/prepare-deadline-check.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-deadline-check-context.ts packages/sdk/test/fixtures/item-05/prepare-deadline-check-context.v1.json packages/sdk/test/item-05/prepare-deadline-check-context.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-V 三键、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + focused。
3. 跑 §7。
