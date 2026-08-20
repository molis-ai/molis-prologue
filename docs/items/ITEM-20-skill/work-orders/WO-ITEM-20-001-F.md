# WO-ITEM-20-001-F Skill discovery budget domain（maxEntries/maxBytes，无 source / fingerprint）

> 本页是 ACT-ITEM-20-001 的 **001-F** 唯一开工入口。实现者只读本页、CTR-ITEM-20-019、以及合同 discovery `maxEntries 1..10000` / `maxBytes 1..67108864`。不得从 001 整页 source I/O、ignore 树、fingerprint 或 Clock 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-F` / `CTR-ITEM-20-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `validateSkillDiscoveryBudgetV1`：闭集 `{ maxEntries, maxBytes }`。**不覆盖** sourceRef、ignore、deadlineAt、fingerprint |
| 已完成前置 | `WO-ITEM-20-001-A`～`001-E` `done/accepted`。本刀不调用它们 |
| 直接后继 | leftover Skill discovery 信封已由 [`WO-ITEM-20-001-DISCOVER`](./WO-ITEM-20-001-DISCOVER.md) 关闭。001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` discovery budget；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 discovery `maxEntries 1..10000` / `maxBytes 1..67108864` | **closed** |
| `02` 001 整页 source / ignore / fingerprint | **out of scope** |
| `03` deadlineAt / AbortSignal / Clock | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-E 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 source I/O / fingerprint / Clock。不得把 001 / 10-002 / 08-004 整页标 ready。`-0` 为 `SKILL_INVALID_MANIFEST`；越界为 `SKILL_LIMIT_EXCEEDED`。

## 1. 功能与目标

给 Skill discovery 一条同步 Domain 校验：closed `{ maxEntries, maxBytes }` → 冻结二元组或稳定错误。不读 source，不算 digest，不读 Date。

合同已写死：

- `maxEntries` 整数 `1..10000`
- `maxBytes` 整数 `1..67108864`

整数规则沿用 001-A：`Number.isInteger`、finite、禁止 `-0`。

decode 失败（extra-key / 缺字段 / 非 number / 非整数 / `-0` / 禁止键 `sourceRef` / `ignoreSnapshotRef` / `deadlineAt` / `abortSignal` / `fingerprint` / `callback` / `execute` / `grant`）→ `SKILL_INVALID_MANIFEST`。

decode 成功但任一维越界 → `SKILL_LIMIT_EXCEEDED`。

成功 `{ status:"ok", value:{ maxEntries, maxBytes } }`，递归 freeze。

### 1.1 非目标

source I/O；ignore 树；deadlineAt / Clock；fingerprint；001-A limits；改 001-A～E 产品文件；public facade。

## 2. 必要背景与系统边界

`SkillDiscoveryInput` / `SkillSourceQuery` 都有 `maxEntries` / `maxBytes`。公共段已写死两界。本刀不区分 discovery vs source query：同一双键、同一界。不 import `finite-limits.ts` / `step-deadline.ts`。

## 3. 架构位置与调用链

```text
validateSkillDiscoveryBudgetV1({ maxEntries, maxBytes })
→ decode 闭集
→ 两界
→ frozen 二元组 或 SKILL_INVALID_MANIFEST / SKILL_LIMIT_EXCEEDED
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

合同公共段 discovery 界；CTR-ITEM-20-003。禁止占用 `FX-ITEM-20-001`～`016`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-F.md
packages/sdk/src/skill/domain/discovery-budget.ts
packages/sdk/test/fixtures/item-20/discovery-budget.v1.json
packages/sdk/test/item-20/p0/discovery-budget.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～E 产品文件。

root 闭集：`maxEntries`、`maxBytes`。

## 5. Contract

### CTR-ITEM-20-019

**Surface：** `packages/sdk/src/skill/domain/discovery-budget.ts#validateSkillDiscoveryBudgetV1`。无 public export。

**输入 / 输出：** closed `{ maxEntries, maxBytes }` → frozen 同二元组 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`（decode）、`SKILL_LIMIT_EXCEEDED`（越界）。本切片不发 `SKILL_SOURCE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-20-017`。后继 001 discovery。Memory ≠ Host。

**版本：** `1`。把 source / fingerprint / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、source。无 `Date`。

## 7. 验收

`discovery-budget.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-017",contractVersion:1,cases:[...]}`。至少：双下界合法、`maxEntries=10000` 合法、`maxEntries=10001` 越界、extra-key。`-0` 放 focused test（JSON 无法表达）。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/discovery-budget.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/step-deadline.test.ts
git diff --check -- packages/sdk/src/skill/domain/discovery-budget.ts packages/sdk/test/fixtures/item-20/discovery-budget.v1.json packages/sdk/test/item-20/p0/discovery-budget.test.ts
```

DoD：仅本切片；source/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 source I/O / fingerprint / Clock，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
