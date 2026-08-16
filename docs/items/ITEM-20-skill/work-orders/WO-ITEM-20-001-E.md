# WO-ITEM-20-001-E Finite step deadline domain（1..300000，无 DAG / Clock）

> 本页是 ACT-ITEM-20-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-20-018、以及合同单步 deadline `1..300000 ms`。不得从 001 整页 DAG、001-A limits、001-D onError 或 Clock 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-E` / `CTR-ITEM-20-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `validateFiniteStepDeadlineV1`：闭集 `{ deadlineMs }`。**不覆盖** DAG、onError、discovery、Clock |
| 已完成前置 | `WO-ITEM-20-001-A` / `001-B` / `001-C` / `001-D` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` deadline 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同单步 deadline `1..300000 ms` | **closed** |
| `02` 001 整页 DAG / compensate target | **out of scope** |
| `03` 001-A `limits` 三键 / discovery | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-D 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 DAG / Clock / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。`-0` 为 `SKILL_INVALID_MANIFEST`；越界为 `SKILL_LIMIT_EXCEEDED`。

## 1. 功能与目标

给 finite step 一条同步 Domain 校验：closed `{ deadlineMs }` → 冻结毫秒或稳定错误。不读 Date，不跑 DAG。

合同已写死：单步 deadline `1..300000 ms`。`FiniteSkillStep.deadlineMs` 是 number。

- `deadlineMs` 必须是整数、finite、非 `-0`
- 合法区间 `1..300000`
- extra-key / 缺字段 / 非 number / 非整数 / `-0` / 禁止键 `onError` / `dependsOn` / `compensationStepId` / `fingerprint` / `callback` / `execute` / `grant` / `steps` → `SKILL_INVALID_MANIFEST`
- decode 成功但越界（`0` / `300001`）→ `SKILL_LIMIT_EXCEEDED`

成功 `{ status:"ok", value:{ deadlineMs } }`，递归 freeze。

### 1.1 非目标

001-A limits；001-D onError；DAG；discovery maxEntries/maxBytes；Clock / Date；改 001-A/B/C/D 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-20-010 要求每步声明单步 deadline。公共段已写死 `1..300000 ms`。整数规则沿用 001-A：`Number.isInteger`、finite、禁止 `-0`。本刀不 import `finite-limits.ts`。

## 3. 架构位置与调用链

```text
validateFiniteStepDeadlineV1({ deadlineMs })
→ decode 闭集
→ 1..300000
→ frozen { deadlineMs } 或 SKILL_INVALID_MANIFEST / SKILL_LIMIT_EXCEEDED
```

无 I/O、无 Promise、无 `Date`。不 import finite-limits / on-error。

### 3.1 只读 accepted source

合同公共段 deadline 界；CTR-ITEM-20-003。禁止占用 `FX-ITEM-20-001`～`015`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-E.md
packages/sdk/src/skill/domain/step-deadline.ts
packages/sdk/test/fixtures/item-20/step-deadline.v1.json
packages/sdk/test/item-20/p0/step-deadline.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A/B/C/D 产品文件。

root 闭集：`deadlineMs`。

## 5. Contract

### CTR-ITEM-20-018

**Surface：** `packages/sdk/src/skill/domain/step-deadline.ts#validateFiniteStepDeadlineV1`。无 public export。

**输入 / 输出：** closed `{ deadlineMs }` → frozen `{ deadlineMs }` 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`（decode）、`SKILL_LIMIT_EXCEEDED`（越界）。本切片不发 `SKILL_DAG_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-20-016`。后继 001 DAG。Memory ≠ Host。

**版本：** `1`。把 DAG / Clock / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、DAG。无 `Date`。

## 7. 验收

`step-deadline.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-016",contractVersion:1,cases:[...]}`。至少：`deadlineMs=1` 合法、`deadlineMs=300000` 合法、`deadlineMs=300001` 越界、extra-key。`-0` 放 focused test（JSON 无法表达）。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/step-deadline.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/on-error.test.ts
git diff --check -- packages/sdk/src/skill/domain/step-deadline.ts packages/sdk/test/fixtures/item-20/step-deadline.v1.json packages/sdk/test/item-20/p0/step-deadline.test.ts
```

DoD：仅本切片；DAG/Clock=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 DAG / Clock / fingerprint，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
