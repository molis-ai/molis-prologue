# WO-ITEM-20-001-D Finite step onError domain（stop|continue_with_error|compensate，无 DAG）

> 本页是 ACT-ITEM-20-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-20-017、以及 `FiniteStepOnError` 三字面。不得从 001 整页 DAG、`dependsOn`、补偿步或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-D` / `CTR-ITEM-20-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyFiniteStepOnErrorV1`：闭集 `{ onError }`。**不覆盖** DAG、dependsOn、compensationStepId、deadline |
| 已完成前置 | `WO-ITEM-20-001-A` / `001-B` / `001-C` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` onError 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `FiniteStepOnError = stop \| continue_with_error \| compensate` | **closed**（本页收窄到 `SKILL_INVALID_MANIFEST`） |
| `02` 001 整页 DAG / dependsOn / compensate target | **out of scope** |
| `03` deadline / discovery / 001-A/B/C | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-C 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 DAG / compensate 目标 / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_ON_ERROR_INVALID`。

## 1. 功能与目标

给 finite step 一条同步 Domain 分类：closed `{ onError }` → 冻结字面量或稳定错误。不读 DAG，不解析补偿步，不算 digest，不读 Date。

合同已写死：

- `onError ∈ stop | continue_with_error | compensate`
- 本切片把未知字面钉到已有码 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_ON_ERROR_INVALID`

`compensate` 在本刀只是合法字面，不要求 `compensationStepId`，也不验证目标存在。

extra-key / 缺字段 / 未知字面 / 禁止键 `dependsOn` / `compensationStepId` / `deadlineMs` / `fingerprint` / `callback` / `execute` / `grant` / `steps` → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ onError } }`，递归 freeze。

### 1.1 非目标

DAG cycle；dependsOn 边；compensate 目标解析；deadline；001-A/B/C；fingerprint；改 001-A/B/C 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-20-010 已写 `onError=stop | continue_with_error | compensate`。`compensate` 是「显式调用另一个已声明 step」，目标解析归 001 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifyFiniteStepOnErrorV1({ onError })
→ decode 闭集
→ stop | continue_with_error | compensate
→ frozen { onError } 或 SKILL_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import finite-limits / execution-kind / idempotency。

### 3.1 只读 accepted source

`FiniteStepOnError`；CTR-ITEM-20-010。禁止发明 `SKILL_ON_ERROR_INVALID`。禁止占用 `FX-ITEM-20-001`～`014`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-D.md
packages/sdk/src/skill/domain/on-error.ts
packages/sdk/test/fixtures/item-20/on-error.v1.json
packages/sdk/test/item-20/p0/on-error.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A/B/C 产品文件。

root 闭集：`onError`。

## 5. Contract

### CTR-ITEM-20-017

**Surface：** `packages/sdk/src/skill/domain/on-error.ts#classifyFiniteStepOnErrorV1`。无 public export。

**输入 / 输出：** closed `{ onError }` → frozen `{ onError }` 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_DAG_CYCLE` / `SKILL_LIMIT_EXCEEDED`。

**Mock / 消费方：** focused `FX-ITEM-20-015`。后继 001 DAG。Memory ≠ Host。

**版本：** `1`。把 DAG / compensate target / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、DAG。无 `Date`。

## 7. 验收

`on-error.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-015",contractVersion:1,cases:[...]}`。至少：`stop` 合法、`continue_with_error` 合法、`compensate` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/on-error.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/idempotency.test.ts
git diff --check -- packages/sdk/src/skill/domain/on-error.ts packages/sdk/test/fixtures/item-20/on-error.v1.json packages/sdk/test/item-20/p0/on-error.test.ts
```

DoD：仅本切片；DAG/compensate target=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 DAG / compensate 目标 / fingerprint，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
