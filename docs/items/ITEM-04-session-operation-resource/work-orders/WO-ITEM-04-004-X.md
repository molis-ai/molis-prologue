# WO-ITEM-04-004-X ProductFunction checkDeadline 读 stored total

> 本页是 ACT-ITEM-04-004 的 **004-X** 唯一开工入口。实现者只读本页、CTR-ITEM-04-051、已验收 004-T / 004-W / 007-V。不得改 `transitions.ts`，不得改三键闭集，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-X` / `CTR-ITEM-04-051` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 同一 `checkProductFunctionPreparationDeadline`：仍闭集三键；`prepare-operation` payload 缺失或 `operationTotalMs` 与调用方不等 → `RECONCILIATION_REQUIRED`。**不覆盖** 改成两键、007-D digest、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-T` / `004-W` / `WO-ITEM-05-007-V` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-Y`](./WO-ITEM-04-004-Y.md) 读 durable Clock 三元组。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-T 三键 + 004-W payload；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-W stored `{ operationTotalMs }` | **closed** |
| `02` 对账规则 | **closed**（保持三键；stored 缺失或 caller≠stored → `RECONCILIATION_REQUIRED`） |
| `03` 改成两键 / 007-D / callContext | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused deadline-check 18/18（含 004-G/T 回归）；004-W begin-cas 12/12；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不改三键闭集。不 persist 新字段。不调 007-D。

## 1. 功能与目标

004-W 已把 total 写入 `prepare-operation` fact。007 §6.1 写死 deadline 与 command fact durable。调用方仍交同一个整数（不 breaking 004-T / 007-V）。durable fact 是权威：

- 闭集仍是 `{ operationRef, attemptRef, operationTotalMs }`
- 004-T 前缀闸不变
- `facts[0].payload` 必须是 004-W 的 `{ operationTotalMs }`
- payload 缺失 / 不是该闭集 / 越界 → `RECONCILIATION_REQUIRED`，Clock/commit=0
- `payload.operationTotalMs !==` 调用方 total（含 `-0`）→ `RECONCILIATION_REQUIRED`，Clock/commit=0
- 相等后 `expires = started + total`（两数相同，用 stored 或 caller 均可）
- 004-T 两 fact / 后继 stage / finalize / fail 回归仍必须绿

### 1.1 非目标

改成两键；改 fingerprint；007-D；callContext；007 整页 Port。

## 2. 必要背景与系统边界

007 §3.3：deadline / clock mismatch 不能当成 success，进入 reconciliation。caller 与 durable total 不一致属于该闸。ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
checkProductFunctionPreparationDeadline({ operationRef, attemptRef, operationTotalMs })
→ 004-T 闭集 + 前缀
→ begin fact payload 必须是 { operationTotalMs }
→ 与调用方整数全等
→ started = begin Clock；expires = started + total
→ sampleClock；004-E
```

不 import `adapters` / `function/**`。

### 3.1 只读 accepted source

004-T；004-W；004-E。禁止占用 `FX-ITEM-04-001`～`060`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-T.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-W.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-X.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-deadline-total.v1.json
packages/sdk/test/item-04/preparation-deadline-check.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。禁止改 004-T 三键。禁止改 004-W 写入。

比较用严格不等（`!==`）。数字字面不得使用下划线。对账失败不得采样 Clock。

## 5. Contract

### CTR-ITEM-04-051

**Surface：** 同一 `checkProductFunctionPreparationDeadline`。无 public facade export。

**输入 / 输出：** closed 三键不变 → `{ outcome:"active"|"expired" }`；stored 缺失或 ≠ caller → `RECONCILIATION_REQUIRED`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-061`。后继 05-007 checkDeadline。

**版本：** `1`。改成两键 / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get；对账失败 Clock=0；成功一次 Clock，零 CAS。N/A：Host secret。

## 7. 验收

`preparation-deadline-total.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-061",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-W begin 后同 total 仍 active；caller 不同 total 为 `RECONCILIATION_REQUIRED` 且 Clock=0；004-T 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-deadline-check.test.ts packages/sdk/test/item-04/preparation-begin-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-deadline-total.v1.json packages/sdk/test/item-04/preparation-deadline-check.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改成两键、调 007-D、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 对账闸 + focused。
3. 跑 §7。
