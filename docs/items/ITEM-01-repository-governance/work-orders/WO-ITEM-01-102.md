# WO-ITEM-01-102 Runtime Core testing type-only source-binding

> ITEM-01 唯一 package source-binding writer。阶段 3 Runtime Core：把 `@prologue/sdk/testing` leftover-pin 进 type-only `testing-p0.ts`。implemented 闭集 8→9。不制造 11-cut。不解锁 01-012。不 wrapping value barrel。Host command 增量=0。不得占用 `CTR-ITEM-01-027` / `040`～`116` / `FX-ITEM-01-027`～`107`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-102` / `CTR-ITEM-01-117` / `BEH-ITEM-01-099` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 wrapping-too-thin：type-only testing-p0 vs CTR-ITEM-01-005 factories） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `testing type-only source-binding` |
| 前置 | `WO-ITEM-01-101`、`WO-ITEM-01-040`、`WO-ITEM-01-027` accepted |
| 后继 | artifact / host/tauri source-binding；不把 01-012 / 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-002 leftover remaining unique 已 type-only 绑定 model/function/session。01-027 绑定 agent/tool/permissions。01-101 leftover-pin CASE-09 对 8 键 vs 11-cut。本页唯一把 CTR-ITEM-01-005 testing 入口 leftover-pin 成第九 implemented specifier。inspect `{module:"testing"}` 仍 `CAPABILITY_MODULE_UNKNOWN`（testing 不在 AssembledModuleIdV1）。不 wrapping `createMemoryHost` value barrel。不激活 artifact / host/tauri。CASE-09 仍 mismatch。

## 1. 功能与目标

```text
testing-p0.ts type-only
→ generate-entrypoints 9th sourceBinding
→ /testing implemented、payload export * from "./testing-p0.js"
→ CASE-09 仍 STARTER_ACTIVATION_CUT_MISMATCH（缺 artifact/host/tauri）
```

非目标：不 execute。不制造 11-cut。不解锁 01-012。不改 AssembledModuleIdV1 15 键。不 wrapping MemoryHost 实现。Host command 增量=`0`。

## 2. 必要背景与系统边界

CTR-ITEM-01-005 已冻 testing 只导出生产 Contract 显式 test factories 的 type 表面。current 8 implemented 不含 testing。本页 unique-consume type-only source-binding。禁止 wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
packages/sdk/src/testing-p0.ts
→ CLI sourceBindings length=9
→ isImplementedSpecifier hasTesting
→ public specifier @prologue/sdk/testing implemented
```

## 4. 技术逻辑

新增 `testing-p0.ts` 零 import、value=[]。`isImplementedSpecifier` additive TESTING_SPECIFIER。binding length 允许 9。CLI 读 testing-p0。不得手写第二份 9 键表。数字字面不得下划线。01-101 CASE-09 测试 leftover-pin 9 键仍缺 artifact/host/tauri。

## 5. Contract

### CTR-ITEM-01-117

- **Surface：** `packages/sdk/src/testing-p0.ts` + `scripts/generate-entrypoints.mjs` 第九 sourceBinding。public 仍只 01-026 `createRuntime`。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** `/testing` `state=implemented`、payload 恰好 `export * from "./testing-p0.js";\n`。type export exact `CreateMemoryHostP0ApiV1` / `TestingP0PartialV1`。value=[]。
- **稳定错误：** `ENTRYPOINT_SOURCE_BINDING_INVALID`。inspect `{module:"testing"}`=`CAPABILITY_MODULE_UNKNOWN`。
- **Mock / 消费方：** focused `FX-ITEM-01-108`。Memory 不证明 Host。
- **版本：** `1`。升 value barrel、制造 11-cut、解锁 01-012、新增 AssembledModuleIdV1 键、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-005 / 116。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/testing-p0.ts
packages/sdk/test/governance/testing-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/testing-p0-surface-v1.json
packages/sdk/test/governance/starter-matrix.test.ts
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/test-clean-consumer.mjs
scripts/build-sdk-rc.mjs
api-report/@prologue-sdk.api.md
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-102.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts`、01-039/01-040 测试、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`107`。禁止 wrapping MemoryHost value barrel。禁止制造 artifact/host/tauri implemented。数字字面不得下划线。禁止把 01-012 标 ready。

### BEH-ITEM-01-099

Given type-only `testing-p0.ts`，When generate-entrypoints 第九 binding，Then `/testing` implemented，CASE-09 仍 mismatch（缺 artifact/host/tauri）。inspect `{module:"testing"}`=`CAPABILITY_MODULE_UNKNOWN`。Host command 增量=0。

N/A：Host/Provider/Tauri。secret：error 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-108",contractVersion:1,cases:[...]}`。至少：

1. testing-p0 type export exact 两键、value=[]、零 import
2. plan implemented 含 testing、长度 9、不含 artifact/host/tauri
3. CASE-09 仍 `STARTER_ACTIVATION_CUT_MISMATCH`；specifier 集 9；AssembledModuleIdV1 仍 15

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/testing-p0-surface.test.ts packages/sdk/test/governance/starter-matrix.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/generate-entrypoints.mjs --verify-only
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。binding 非法 `ENTRYPOINT_SOURCE_BINDING_INVALID`。不领取 invoke。不制造 11-cut。不解锁 01-012。

## 9. 开工顺序

01-101 + 01-040 + 01-027 accepted → 冻结 CTR-ITEM-01-117 revision 1 → Contract r1 → 实现 testing-p0 + 第九 binding（不制造 11-cut、不 wrapping value barrel）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
