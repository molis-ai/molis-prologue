# WO-ITEM-01-040 clean-consumer execution-set leftover-pin

> ITEM-01 唯一 clean-consumer writer。阶段 3 / M2 OBS 硬前置：把 `scripts/test-clean-consumer.mjs` 的 `expectedExecution==="passed"` 闭集 leftover-pin `isImplementedSpecifier` 的 8 个 implemented Node specifier。不是 01-009 CI 整页。不新增 specifier。不得占用 `CTR-ITEM-01-027` / `040`～`054` / `FX-ITEM-01-027`～`045`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-040` / `CTR-ITEM-01-055` / `BEH-ITEM-01-037` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/2` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `clean-consumer execution-set` |
| 前置 | `WO-ITEM-01-039`、`WO-ITEM-01-027`、`WO-ITEM-24-015` accepted |
| 后继 | 重跑 OBS-M2 `clean-consumer`；不把 01-009 / 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-027 已把 `/agent` `/tool` `/permissions` 标 implemented，`isImplementedSpecifier` 已含 8 键。`createCleanConsumerExecutionPlan` 仍把 `expectedExecution==="passed"` 闭集冻成 root/function/model/session 四键。OBS-M2 在 Node `24.14.0` 下 `rc-tarball` 已 pass、`clean-consumer` `CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`。本页唯一把该闭集 leftover-pin `isImplementedSpecifier`。不是 01-009 workflow。不是 execute Tool。

## 1. 功能与目标

`deriveCleanConsumerExecutionPlanUnchecked` 的 `rows.filter(expectedExecution==="passed").map(specifier).join("\0")` leftover-pin `EXPECTED_SPECIFIERS.filter(isImplementedSpecifier).join("\0")`。当前 8 键顺序由 `EXPECTED_SPECIFIERS` 决定。

非目标：不改 21-specifier 表。不改 AssembledModuleIdV1。Host command 增量=`0`。不把 01-009 / 01-014 / 01-015 标 ready。不声称 OBS overall `pass`（Host/Provider 仍 `not_run`）。

## 2. 必要背景与系统边界

01-039 关闭 RC extra-p0。本页 unique-consume clean-consumer 四键冻结 vs 八键 implemented。禁止改 composition 产品。禁止 wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
isImplementedSpecifier 已 8 键
→ createCleanConsumerExecutionPlan passed 闭集 leftover-pin 该 8 键
→ OBS-M2 clean-consumer 不再 EXECUTION_SET_MISMATCH
```

## 4. 技术逻辑

只改 `scripts/test-clean-consumer.mjs` 那一处四键 join，改为 `EXPECTED_SPECIFIERS.filter(isImplementedSpecifier).join("\0")`。不得手写第二份 8 键表。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-01-055

- **Surface：** `scripts/test-clean-consumer.mjs#deriveCleanConsumerExecutionPlanUnchecked` passed-execution 闭集。public 仍只 01-026 `createRuntime`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** passed 闭集 leftover-pin `EXPECTED_SPECIFIERS.filter(isImplementedSpecifier)`。当前 8 键。
- **稳定错误：** 不等仍 `CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-01-046`。Memory 不证明 Host。
- **版本：** `1`。缩回四键、升 execute、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-054。

## 6. 行为与边界

允许修改：

```text
scripts/test-clean-consumer.mjs
packages/sdk/test/item-01/p0/m3-clean-consumer-execution.test.ts
packages/sdk/test/fixtures/item-01/m3-clean-consumer-execution.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-040.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 composition / RC compile expected / AssembledModuleIdV1 / specifier / Host / `architecture.md` / `crates/**`。禁止占用 `FX-ITEM-01-001`～`045`。禁止 wrapping 08-006 leftover。禁止把 01-009 标 ready。数字字面不得下划线。

### BEH-ITEM-01-037

Given `isImplementedSpecifier` 已 8 键，When 构造 clean-consumer execution plan，Then passed-execution 闭集 leftover-pin `EXPECTED_SPECIFIERS.filter(isImplementedSpecifier)`，不再冻四键 root/function/model/session。Given 闭集不等，Then `CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`。Host command 增量=0。不把 01-009 标 ready、不声称 OBS overall pass。

N/A：Host/Provider/Tauri。secret：error 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-046",contractVersion:1,cases:[...]}`。至少：

1. 源码不再含 `` `${PACKAGE_NAME}\0${FUNCTION_SPECIFIER}\0${MODEL_SPECIFIER}\0${SESSION_SPECIFIER}` ``
2. 源码含 `EXPECTED_SPECIFIERS.filter(isImplementedSpecifier).join("\0")`
3. specifier 集仍 8；composition 不改

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-clean-consumer-execution.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。闭集不等仍 `CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`。崩溃后重跑 consumer。

## 9. 开工顺序

01-039 + 01-027 + 24-015 accepted → 冻结 CTR-ITEM-01-055 revision 1 → Contract r1 → 实现 join leftover-pin + fixture → 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
