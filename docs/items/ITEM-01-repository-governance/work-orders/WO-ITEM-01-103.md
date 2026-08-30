# WO-ITEM-01-103 Runtime Core host/tauri type-only source-binding

> ITEM-01 唯一 package source-binding writer。阶段 3 Runtime Core：把 `@prologue/sdk/host/tauri` leftover-pin 进 type-only `host-tauri-p0.ts`。implemented 闭集 9→10。不制造 11-cut。不解锁 01-012 / 01-008。不 wrapping `createTauriHost` value barrel。不复制 native bundle。Host command 增量=0。不得占用 `CTR-ITEM-01-027` / `040`～`117` / `FX-ITEM-01-027`～`108`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-103` / `CTR-ITEM-01-118` / `BEH-ITEM-01-100` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 wrapping-too-thin：type-only host-tauri-p0 vs 产品 createTauriHost） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `host/tauri type-only source-binding` |
| 前置 | `WO-ITEM-01-102`、`WO-ITEM-01-040`、`WO-ITEM-02-008` accepted |
| 后继 | artifact source-binding；不把 01-012 / 01-008 / 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-102 leftover-pin testing type-only 成第九 implemented specifier。current 9 键仍缺 `artifact` / `host/tauri`。02-008 已验收产品 `packages/sdk/src/host/tauri.ts` value `createTauriHost`；本页不改、不 wrapping 该文件。本页 unique-consume ITEM-01 type-only 第十 sourceBinding。generated overlay 路径仍是 `packages/sdk/src/host/tauri.ts`，payload `export * from "../host-tauri-p0.js";`。inspect `{module:"host"}` 仍 `CAPABILITY_MODULE_UNKNOWN`（host 不在 AssembledModuleIdV1）。不激活 artifact。不签发 Tauri-capable RC。CASE-09 仍 mismatch。

## 1. 功能与目标

```text
host-tauri-p0.ts type-only
→ generate-entrypoints 10th sourceBinding
→ /host/tauri implemented、payload export * from "../host-tauri-p0.js"
→ CASE-09 仍 STARTER_ACTIVATION_CUT_MISMATCH（缺 artifact）
```

非目标：不 execute。不制造 11-cut。不解锁 01-012 / 01-008。不改 AssembledModuleIdV1 15 键。不 wrapping `createTauriHost` value。不复制 native crate / NativeBundleManifest。Host command 增量=`0`。

## 2. 必要背景与系统边界

CTR-ITEM-01-012 仍要求 value-import `createTauriHost` + native bundle 才是 Tauri-capable cut。本页不是那条。current 9 implemented 不含 host/tauri。本页 unique-consume type-only source-binding。禁止 wrapping 08-006 leftover。禁止改 `packages/sdk/src/host/tauri.ts` 产品。

## 3. 架构位置与调用链

```text
packages/sdk/src/host-tauri-p0.ts
→ CLI sourceBindings length=10
→ isImplementedSpecifier hasHostTauri
→ public specifier @prologue/sdk/host/tauri implemented
```

## 4. 技术逻辑

新增 `host-tauri-p0.ts` 零 import、value=[]。`isImplementedSpecifier` additive HOST_TAURI_SPECIFIER。binding length 允许 10。CLI 读 host-tauri-p0。不得手写第二份 10 键表。数字字面不得下划线。01-101 CASE-09 测试 leftover-pin 10 键仍缺 artifact。environments 仍 `["tauri"]`。

## 5. Contract

### CTR-ITEM-01-118

- **Surface：** `packages/sdk/src/host-tauri-p0.ts` + `scripts/generate-entrypoints.mjs` 第十 sourceBinding。public 仍只 01-026 `createRuntime`。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** `/host/tauri` `state=implemented`、payload 恰好 `export * from "../host-tauri-p0.js";\n`。type export exact `CreateTauriHostP0ApiV1` / `HostTauriP0PartialV1`。value=[]。
- **稳定错误：** `ENTRYPOINT_SOURCE_BINDING_INVALID`。inspect `{module:"host"}`=`CAPABILITY_MODULE_UNKNOWN`。
- **Mock / 消费方：** focused `FX-ITEM-01-109`。Memory 不证明 Host。
- **版本：** `1`。升 value barrel、制造 11-cut、解锁 01-012 / 01-008、新增 AssembledModuleIdV1 键、Host command 增量非 0、改产品 `host/tauri.ts` 为 breaking。本条 **不** supersede CTR-ITEM-01-012 / 117。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/host-tauri-p0.ts
packages/sdk/test/governance/host-tauri-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/host-tauri-p0-surface-v1.json
packages/sdk/test/governance/starter-matrix.test.ts
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/test-clean-consumer.mjs
scripts/build-sdk-rc.mjs
api-report/@prologue-sdk.api.md
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-103.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts`、`packages/sdk/src/host/tauri.ts`、01-039/01-040 测试、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`108`。禁止 wrapping `createTauriHost` value barrel。禁止制造 artifact implemented。禁止 native bundle。数字字面不得下划线。禁止把 01-012 / 01-008 标 ready。

### BEH-ITEM-01-100

Given type-only `host-tauri-p0.ts`，When generate-entrypoints 第十 binding，Then `/host/tauri` implemented，CASE-09 仍 mismatch（缺 artifact）。inspect `{module:"host"}`=`CAPABILITY_MODULE_UNKNOWN`。Host command 增量=0。

N/A：Host/Provider/Tauri runtime。secret：error 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-109",contractVersion:1,cases:[...]}`。至少：

1. host-tauri-p0 type export exact 两键、value=[]、零 import
2. plan implemented 含 host/tauri、长度 10、不含 artifact
3. CASE-09 仍 `STARTER_ACTIVATION_CUT_MISMATCH`；specifier 集 10；AssembledModuleIdV1 仍 15

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/host-tauri-p0-surface.test.ts packages/sdk/test/governance/starter-matrix.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/generate-entrypoints.mjs --verify-only
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。binding 非法 `ENTRYPOINT_SOURCE_BINDING_INVALID`。不领取 invoke。不制造 11-cut。不解锁 01-012 / 01-008。

## 9. 开工顺序

01-102 + 01-040 + 02-008 accepted → 冻结 CTR-ITEM-01-118 revision 1 → Contract r1 → 实现 host-tauri-p0 + 第十 binding（不制造 11-cut、不 wrapping value barrel、不改产品 host/tauri.ts）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
