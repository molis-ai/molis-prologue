# WO-ITEM-01-039 RC compile expected-set M3 p0 emits

> ITEM-01 唯一 RC builder writer。阶段 3 Runtime Core / M2 OBS 硬前置：把 `scripts/build-sdk-rc.mjs#compileCandidate` 的 expected 闭集 leftover-pin 01-027 已加入的 `agent-p0` / `tool-p0` / `permissions-p0` 编译输出。不新增 specifier。不改 AssembledModuleIdV1。不二次构造 M3 factory。不得占用 `CTR-ITEM-01-027` / `040`～`053` / `FX-ITEM-01-027`～`044`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-039` / `CTR-ITEM-01-054` / `BEH-ITEM-01-036` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/2` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `RC compile expected-set` |
| 前置 | `WO-ITEM-01-038`、`WO-ITEM-01-027`、`WO-ITEM-24-015` accepted |
| 后继 | 重跑 OBS-M2 `rc-tarball`；不把 01-009 / 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-027 已把 `agent-p0.ts` / `tool-p0.ts` / `permissions-p0.ts` 加进 `compileCandidate` 的 `virtualFiles` 与 `rootNames`。expected 闭集仍只含 `package-info` / `function-p0` / `model-p0` / `session-p0` / `app-data-p0`。TypeScript emit 多出六文件后 `outputs.size !== expected.size` → `PROVENANCE_INCOMPLETE`。OBS-M2 在 Node `24.14.0` 下 `rc-tarball` `fail`。本页唯一把 expected 闭集 leftover-pin 那六文件。不是 execute。不是 01-009 整页。不是 14-008 leftover KEEP_BLOCKED。

## 1. 功能与目标

`compileCandidate` expected 闭集在既有 21-entry stems + 五对 p0 之外，再恰含：

- `agent-p0.js` / `agent-p0.d.ts`
- `tool-p0.js` / `tool-p0.d.ts`
- `permissions-p0.js` / `permissions-p0.d.ts`

`prepareCurrentCandidate` / `buildSdkRc` 不得因这六文件为 extra 而 `PROVENANCE_INCOMPLETE`。

非目标：不改 sourceBinding 集（仍 8）。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-009 / 01-014 / 01-015 / 08-006 leftover 标 ready。不声称 OBS-M2 overall `pass`（clean-consumer / Host / Provider 仍独立）。

## 2. 必要背景与系统边界

01-027 已实现 `/agent` `/tool` `/permissions` type-only source-binding，并把三份 p0 送进 RC compile。expected 未同步。GOAL §7.2 禁止再堆无人消费的半边；本页 unique-consume 那三份已编译输入的 emit 输出。禁止改 01-027 产品 factory。禁止改 composition 接线。

## 3. 架构位置与调用链

```text
createCurrentCandidateUnchecked
→ compileCandidate virtualFiles/rootNames 已含 agent-p0/tool-p0/permissions-p0
→ emit 产生六 extra 输出
→ expected 闭集 leftover-pin 那六文件
→ OBS-M2 rc-tarball 不再因此 PROVENANCE_INCOMPLETE
```

## 4. 技术逻辑

只改 `scripts/build-sdk-rc.mjs#compileCandidate` expected `Set`：在 `app-data-p0.d.ts` 之后追加六 `expected.add`。不改 `virtualFiles` / `rootNames` / planner / API report / integrity / Host。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-01-054

- **Surface：** `scripts/build-sdk-rc.mjs#compileCandidate` expected 闭集。public 仍只 01-026 `createRuntime`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** compile 输入闭集不变（21 generated + package-info + function/model/session/app-data/agent/tool/permissions p0）。expected 输出闭集 = 21-entry `importPath` stems 的 `.js/.d.ts` + `package-info` / `function-p0` / `model-p0` / `session-p0` / `app-data-p0` / `agent-p0` / `tool-p0` / `permissions-p0` 各 `.js/.d.ts`。
- **稳定错误：** expected/outputs 仍不等 → `PROVENANCE_INCOMPLETE`。本页不得把该码改成 pass-through 或吞掉。
- **Mock / 消费方：** focused `FX-ITEM-01-045`。Memory 不证明 Host。OBS-M2 重跑不是本页 DoD 唯一门（本页只关闭 extra-p0 这一因）。
- **版本：** `1`。去掉三对 p0 expected、升 execute、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-053 tool own-keys。

## 6. 行为与边界

允许修改：

```text
scripts/build-sdk-rc.mjs
packages/sdk/test/item-01/p0/m3-rc-compile-expected.test.ts
packages/sdk/test/fixtures/item-01/m3-rc-compile-expected.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-039.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 composition / 14-013 产品 / AssembledModuleIdV1 / specifier / Host ACL / `architecture.md` / `crates/**`。禁止占用 `FX-ITEM-01-001`～`044`。禁止 wrapping 08-006 leftover。禁止二次构造 `createM3ToolBrokerSourceV1`。数字字面不得下划线。

N/A：Host/Provider/Tauri execute。secret：error 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-045",contractVersion:1,cases:[...]}`。至少：

1. `scripts/build-sdk-rc.mjs` 源码 expected 含 `agent-p0.js` / `agent-p0.d.ts` / `tool-p0.js` / `tool-p0.d.ts` / `permissions-p0.js` / `permissions-p0.d.ts`
2. expected.add leftover-pin 恰那六文件；不得删 `app-data-p0` 既有五项
3. sourceBinding specifier 集仍 8；composition 不改

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-rc-compile-expected.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。expected 闭集漂移仍 `PROVENANCE_INCOMPLETE`。崩溃后重跑 `buildSdkRc`。

## 9. 开工顺序

01-038 + 01-027 + 24-015 accepted → 冻结 CTR-ITEM-01-054 revision 1 → Contract r1 → 实现 expected 六 add + fixture → 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
