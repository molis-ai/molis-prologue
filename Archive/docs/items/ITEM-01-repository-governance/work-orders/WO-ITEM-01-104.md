# WO-ITEM-01-104 Runtime Core governance oracle leftover-pin after 10-binding

> ITEM-01 唯一 architecture/API governance oracle writer。阶段 3 Runtime Core：把 01-103 后 current 4-binding / 10-binding identity leftover-pin 进 `architecture.test.ts` 与 `api-report.test.ts`。不制造 11-cut。不解锁 01-012 / 01-008。Host command 增量=0。不得占用 `CTR-ITEM-01-027` / `040`～`118` / `FX-ITEM-01-027`～`110`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-104` / `CTR-ITEM-01-119` / `BEH-ITEM-01-101` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/2`（P2 probed `--print-json` 超 65536 maxBuffer；P2 CASE-007 仍 mutate 已 implemented agent） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `governance oracle leftover-pin` |
| 前置 | `WO-ITEM-01-103`、`WO-ITEM-01-004` accepted |
| 后继 | 不把 01-012 / 01-008 / 01-014 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-102/01-103 leftover-pin testing/host-tauri type-only 后，`check-architecture` 仍 4-binding，`generate-api-report` 为 10-binding。governance 测试仍钉旧 4-binding pin，导致 `architecture.test.ts` / `api-report.test.ts` 对 current tree 红。本页 unique-consume 把 current identity leftover-pin 进这两份 oracle。不改产品 generator。不调用 `build-sdk-rc`。不 wrapping 01-039/01-040 测试。

## 1. 功能与目标

```text
4-binding identity leftover-pin architecture.test.ts PINS
10-binding identity leftover-pin api-report.test.ts PLAN/IDENTITY/SOURCE/GRAPH/REPORT
CASE-002 sourceBindings 4→10
declarations 25→31；implemented 4→10
```

非目标：不 execute。不制造 11-cut。不解锁 01-012 / 01-008。不改 AssembledModuleIdV1。Host command 增量=`0`。

## 2. 必要背景与系统边界

01-003 architecture scanner 仍用 4-binding `acceptedPlan`。01-004 API producer CLI 现 10-binding。本页只钉测试 oracle 到 current 两套 identity。禁止改 `m3-runtime.ts`。

## 3. 架构位置与调用链

```text
createEntrypointPlan 4-binding → architecture.test.ts PINS
generate-api-report 10-binding → api-report.test.ts REPORT/PLAN/GRAPH
```

## 4. 技术逻辑

数字字面不得下划线。不得手写第二份 specifier 表。CASE-002 本地 plan 必须 10-binding 与 `currentReport()` 同 cut。additive/breaking fixture 按 current surface 重钉。

## 5. Contract

### CTR-ITEM-01-119

- **Surface：** `architecture.test.ts` PINS 与 `api-report.test.ts` PLAN/IDENTITY/SOURCE/GRAPH/REPORT digest。public 仍只 01-026 `createRuntime`。
- **输入 / 输出：** 4-binding `planDigest=sha256:8c6bf05a76065c6096432afe11094605c4a748f77663507d31010b22418214e1`；10-binding `planDigest=sha256:60186c73b3627193fc4d77bc7b084021a6b956692c9f0a771ccf7c0a10c7d3ee`、`digest=sha256:056a659da11776a59ed835d1fe718169a938c84243c65471454cf446a6c6150b`。
- **稳定错误：** 无新产品码。
- **Mock / 消费方：** focused `architecture.test.ts` / `api-report.test.ts`。
- **版本：** `1`。制造 11-cut、解锁 01-012、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-002 / 013 / 118。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/fixtures/item-01/api-additive-v2.bundle.json
packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-104.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts`、01-039/01-040 测试、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`110` 除本页消费的 `FX-ITEM-01-003` / `004`。禁止制造 artifact implemented。禁止把 01-012 / 01-008 标 ready。

### BEH-ITEM-01-101

Given current 4-binding 与 10-binding identity，When architecture/api-report governance 测试，Then pin leftover-pin current digest，CASE-09 仍 mismatch。Host command 增量=0。

## 7. 验收

1. architecture.test.ts 4-binding PINS current
2. api-report.test.ts 10-binding PLAN/REPORT/GRAPH current；implemented=10
3. CASE-09 仍 `STARTER_ACTIVATION_CUT_MISMATCH`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/architecture.test.ts packages/sdk/test/governance/api-report.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
```

## 8. 失败与恢复

无 durable 行。不领取 invoke。不制造 11-cut。不解锁 01-012 / 01-008。

## 9. 开工顺序

01-103 + 01-004 accepted → 冻结 CTR-ITEM-01-119 → 实现 oracle leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
