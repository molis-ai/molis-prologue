# WO-ITEM-01-101 Runtime Core CASE-09 STARTER_ACTIVATION_CUT_MISMATCH

> ITEM-01 唯一 starter activation-cut writer。阶段 3 Runtime Core：把 01-012 CASE-09 leftover-pin 进 current `generate-entrypoints --verify-only --json` implemented 闭集。当前 8 键 ≠ CTR-ITEM-01-007 11-cut，物化前 `STARTER_ACTIVATION_CUT_MISMATCH`。不制造 11-cut。不解锁 01-012。不 execute。不得占用 `CTR-ITEM-01-027` / `040`～`115` / `FX-ITEM-01-027`～`106`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-101` / `CTR-ITEM-01-116` / `BEH-ITEM-01-098` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 wrapping-too-thin：unique consumer leftover-pin，产品 generate-entrypoints 不变） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `starter activation-cut CASE-09 leftover-pin` |
| 前置 | `WO-ITEM-01-100`、`WO-ITEM-01-040`、`WO-ITEM-01-027` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-012 / 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-012 整页仍 `incomplete/blocked`：exact 11-specifier implemented cut 尚不存在。本页唯一可执行判断是 CASE-09。01-039 leftover-pin RC compile expected-set。01-040 leftover-pin clean-consumer passed 8 键。本页 unique-consume current entrypoint plan implemented 闭集 vs CTR-ITEM-01-007 11-cut。当前 8 键缺 `artifact` / `host/tauri` / `testing`。不得创建 scratch、安装 tarball 或签发成功 receipt。不得把 unavailable specifier 标 implemented。

## 1. 功能与目标

```text
generate-entrypoints --verify-only --json
→ implemented 闭集 leftover-pin current 8 键
→ 与 CTR-ITEM-01-007 11-cut 不等
→ STARTER_ACTIVATION_CUT_MISMATCH（rejected，无 scratch）
```

- 11-cut leftover-pin CTR-ITEM-01-007 exact set
- current implemented leftover-pin 01-040 八键 plan
- 不二次构造 factory。不改 01-039/01-040 测试
- 不解锁 01-012。不冻结 FX-ITEM-01-010 七模板 schema

非目标：不 execute。不制造 11-cut。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-012 / 01-014 / 01-015 / 08-006 leftover 标 ready。不领取 invoke。不领取 3-key loop activate。

## 2. 必要背景与系统边界

01-012 解除前只允许 CASE-09。current RC 不是 M1 root-only，也不是 11-cut：01-027/01-040 已 8 implemented。本页 unique-consume 该 8 vs 11。禁止 import `createEntrypointPlan`。禁止 wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
scripts/test-starter-matrix.mjs --fixture FX-ITEM-01-107
→ spawn generate-entrypoints --verify-only --json
→ implemented ≠ activationCut
→ rejected STARTER_ACTIVATION_CUT_MISMATCH
```

## 4. 技术逻辑

只新增 CASE-09 verifier。implemented 闭集 leftover-pin plan `state==="implemented"` specifier，不得手写第二份 8 键表。11-cut leftover-pin fixture `activationCut`。不等则 stdout 五键 receipt `status="rejected"` `code="STARTER_ACTIVATION_CUT_MISMATCH"`，exit 0。相等则 `STARTER_ACTIVATION_CUT_UNEXPECTED_MATCH` exit 1。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-01-116

- **Surface：** `scripts/test-starter-matrix.mjs` CASE-09 activation-cut verifier。public 仍只 01-026 `createRuntime`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** `--fixture FX-ITEM-01-107` → current plan implemented 闭集 vs 11-cut。不等则 rejected receipt `{schemaVersion,status,code,required,implemented}`。
- **稳定错误：** `STARTER_ACTIVATION_CUT_MISMATCH`、`STARTER_MATRIX_INPUT_INVALID`、`STARTER_MATRIX_PLAN_UNAVAILABLE`、`STARTER_ACTIVATION_CUT_UNEXPECTED_MATCH`。
- **Mock / 消费方：** focused `FX-ITEM-01-107`。Memory 不证明 Host。
- **版本：** `1`。制造 11-cut、签发成功 receipt、创建 scratch、升 execute、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-007 / 054 / 055。本条 **不** 解锁 01-012。

## 6. 行为与边界

允许修改：

```text
scripts/test-starter-matrix.mjs
packages/sdk/test/governance/starter-matrix.test.ts
packages/sdk/test/fixtures/item-01/starter-activation-cut-mismatch.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-101.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `generate-entrypoints.mjs` / `test-clean-consumer.mjs` / `m3-runtime.ts` / `m2-runtime.ts`、01-039/01-040 测试与 fixture、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`106` 与 `FX-ITEM-01-010`。禁止 `mkdtemp`、`mkdir`、`createEntrypointPlan`、`execute(`、tarball install。禁止 wrapping 08-006 leftover。禁止二次构造。数字字面不得下划线。禁止把 01-012 标 ready。

### BEH-ITEM-01-098

Given current entrypoint plan implemented 闭集仍 8 键，When `test-starter-matrix --fixture FX-ITEM-01-107`，Then 物化前 rejected `STARTER_ACTIVATION_CUT_MISMATCH`，required leftover-pin CTR-ITEM-01-007 11-cut，implemented 不含 `artifact` / `host/tauri` / `testing`。Host command 增量=0。不把 01-012 标 ready。

N/A：Host/Provider/Tauri。secret：error/receipt 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-107",contractVersion:1,activationCut:[...11],cases:[...]}`。至少：

1. legal-min spawn `--fixture FX-ITEM-01-107` exit 0，`code="STARTER_ACTIVATION_CUT_MISMATCH"`，implemented 长度 8，不含 artifact/host/tauri/testing
2. 源码 spawn `generate-entrypoints.mjs --verify-only --json`；无 `mkdtemp` / `mkdir` / `createEntrypointPlan`
3. specifier 集仍 8；composition 不改；01-012 仍 incomplete/blocked

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/starter-matrix.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/test-starter-matrix.mjs --fixture FX-ITEM-01-107
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。plan CLI 失败 `STARTER_MATRIX_PLAN_UNAVAILABLE`。11-cut 被制造则 `STARTER_ACTIVATION_CUT_UNEXPECTED_MATCH`。不领取 invoke。不领取 3-key loop activate。不 retry。不解锁 01-012。

## 9. 开工顺序

01-100 + 01-040 + 01-027 accepted → 冻结 CTR-ITEM-01-116 revision 1 → Contract r1 → 实现 CASE-09 verifier + fixture（不制造 11-cut、不改 01-039/01-040、不解锁 01-012）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
