# WO-ITEM-04-004-E ProductFunction deadline-gate domain（§3.3 checkDeadline，无 Clock）

> 本页是 ACT-ITEM-04-004 的 **004-E** 唯一开工入口。实现者只读本页、CTR-ITEM-04-027、以及 05-007 `checkDeadline` 已写死的 active/expiry 比较。不得从 Clock Port、JS timer、CAS 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-E` / `CTR-ITEM-04-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyProductFunctionPreparationDeadlineV1`：闭集 `{ startedAtMonotonicMs, expiresAtMonotonicMs, nowMonotonicMs }`。**不覆盖** Clock sample、timer、CAS、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-D` / `02-017` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 标 ready |
| 迁移分类 | `全新实现` 已写死三数比较；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 05-007 `checkDeadline` 比较 | **closed**（本页按已写死三数收口） |
| `02` Clock Port / JS timer | **out of scope** |
| `03` 05-007 / 04-011 / 12-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；004-D 回归 6/6；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得实现 Clock / timer。不得把 007 / 011 整页标 ready。非法只发 `OPERATION_INVALID`。

## 1. 功能与目标

给 `checkDeadline` 一条同步 Domain 闸：closed 三键 → `{ outcome:"active" }` 或 `{ outcome:"expired" }` 或稳定错误。

05-007 已写死：

- 三数只走 `canonicalSafeIntegerDecimalBytes`；`undefined` → `OPERATION_INVALID`
- `expiresAtMonotonicMs >= startedAtMonotonicMs`
- `nowMonotonicMs < expiresAtMonotonicMs` → `active`
- `nowMonotonicMs >= expiresAtMonotonicMs` → `expired`
- 不把 `operationTotalMs` 放进闭集（Application/Clock 不变量）
- 不读 `Date` / timer

extra-key / 缺字段 / 非法整数 / `expires < started` / 禁止键 `Date` / `clock` / `callback` / `execute` / `timer` / `operationTotalMs` → `OPERATION_INVALID`。

成功递归 freeze。

### 1.1 非目标

Clock Port；CAS；007 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
classifyProductFunctionPreparationDeadlineV1({ startedAtMonotonicMs, expiresAtMonotonicMs, nowMonotonicMs })
→ 整数闸
→ active | expired | OPERATION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import Host / application。

### 3.1 只读 accepted source

05-007 `checkDeadline`；`canonicalSafeIntegerDecimalBytes`；`OPERATION_INVALID`。禁止占用 `FX-ITEM-04-001`～`036`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-E.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/preparation-deadline-gate.ts
packages/sdk/test/fixtures/item-04/preparation-deadline-gate.v1.json
packages/sdk/test/item-04/preparation-deadline-gate.test.ts
```

禁止改 007 / 011 / 12-009 整页页首。

## 5. Contract

### CTR-ITEM-04-027

**Surface：** `packages/sdk/src/session/domain/preparation-deadline-gate.ts#classifyProductFunctionPreparationDeadlineV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen `{ outcome }` 或 `{ status:"error", code }`。

**稳定错误：** `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-037`。后继 checkDeadline Port。

**版本：** `1`。Clock / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host。无 `Date`。

## 7. 验收

`preparation-deadline-gate.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-037",contractVersion:1,cases:[...]}`。至少：active、expired、`expires < started` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-deadline-gate.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-proposal.test.ts
git diff --check -- packages/sdk/src/session/domain/preparation-deadline-gate.ts packages/sdk/test/fixtures/item-04/preparation-deadline-gate.v1.json packages/sdk/test/item-04/preparation-deadline-gate.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Clock / timer，或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
