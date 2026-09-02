# WO-ITEM-01-105 Runtime Core leftover-pin remaining unavailable specifier into governance oracles

> ITEM-01 唯一 architecture/API governance oracle writer。阶段 3 Runtime Core：把仍 unavailable 的 `@prologue/sdk/artifact` leftover-pin 进 CASE-007 unavailable-member 与 ADD-04 activate-entrypoint。不制造 11-cut。不解锁 01-012 / 01-008。Host command 增量=0。不得占用 `CTR-ITEM-01-027` / `040`～`119` / `FX-ITEM-01-027`～`111`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-105` / `CTR-ITEM-01-120` / `BEH-ITEM-01-102` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 版本/breaking 初稿漏 改产品 generator，已补） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `unavailable specifier leftover-pin` |
| 前置 | `WO-ITEM-01-104` accepted |
| 后继 | 不把 01-012 / 01-008 / 01-014 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-104 leftover-pin 10-binding oracles 后，CASE-007 仍 mutate 已 implemented `@prologue/sdk/agent`，ADD-04 只 add member 到已 implemented agent，丢失 unavailable→implemented `entrypoint_changed`。current 11-cut 仍缺 `artifact`。本页 unique-consume 把 artifact leftover-pin 进这两条 oracle。不改产品 generator。不实现 artifact facade。

## 1. 功能与目标

```text
CASE-007 unavailable-member specifier agent→artifact
ADD-04 activate-entrypoint specifier agent→artifact
```

非目标：不 execute。不制造 11-cut。不解锁 01-012 / 01-008。不改 AssembledModuleIdV1。Host command 增量=`0`。

## 2. 必要背景与系统边界

01-104 后 agent 已 implemented。artifact 仍 unavailable（ITEM-23 001-A/B KEEP_BLOCKED）。本页只钉测试 oracle。禁止改 `m3-runtime.ts`。

## 3. 架构位置与调用链

```text
baseline artifact unavailable → CASE-007 memberCount mismatch / unavailable+member
ADD-04 activate artifact + add Artifact → entrypoint_changed + added
```

## 4. 技术逻辑

数字字面不得下划线。不得手写第二份 specifier 表。不得把 artifact 标 implemented。

## 5. Contract

### CTR-ITEM-01-120

- **Surface：** CASE-007 / ADD-04 governance oracle。public 仍只 01-026 `createRuntime`。
- **输入 / 输出：** artifact 仍 unavailable；CASE-007 对 artifact 加 member 仍 `API_REPORT_INVALID`；ADD-04 对 artifact activate+add 仍 `entrypoint_changed` + `added`。
- **稳定错误：** 无新产品码。CASE-09 仍 `STARTER_ACTIVATION_CUT_MISMATCH`。
- **Mock / 消费方：** focused `api-report.test.ts` 与 `FX-ITEM-01-003` ADD-04。
- **版本：** `1`。制造 11-cut、解锁 01-012、改产品 generator、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-119。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/fixtures/item-01/api-additive-v2.bundle.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-105.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts`、01-039/01-040 测试、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`111` 除本页消费的 `FX-ITEM-01-003`。禁止制造 artifact implemented。禁止把 01-012 / 01-008 标 ready。

### BEH-ITEM-01-102

Given artifact 仍 unavailable，When CASE-007 加 member 且 ADD-04 activate+add，Then `API_REPORT_INVALID` 与 `entrypoint_changed`+`added`。Host command 增量=0。CASE-09 仍 mismatch。

## 7. 验收

1. CASE-007 leftover-pin `@prologue/sdk/artifact`
2. ADD-04 leftover-pin activate `@prologue/sdk/artifact`
3. CASE-09 仍 `STARTER_ACTIVATION_CUT_MISMATCH`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/api-report.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
```

## 8. 失败与恢复

无 durable 行。不领取 invoke。不制造 11-cut。不解锁 01-012 / 01-008。

## 9. 开工顺序

01-104 accepted → 冻结 CTR-ITEM-01-120 → 实现 oracle leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
