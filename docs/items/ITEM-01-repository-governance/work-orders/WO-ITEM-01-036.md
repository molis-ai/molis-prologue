# WO-ITEM-01-036 Runtime Core public authorized-root command

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **构造一次** `createM3AuthorizedRootSourceV1`，发布 additive public `runtime.root.prepare` leftover-pin **`CTR-ITEM-13-066`**。不写 `agent/adapters/**` 产品。不 import `agent/core/application`。不 spawn。不得占用 `CTR-ITEM-01-027` / `040`～`050` / `FX-ITEM-01-027`～`041`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-036` / `CTR-ITEM-01-051` / `BEH-ITEM-01-033` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public authorized-root` |
| 前置 | `WO-ITEM-01-035`、`WO-ITEM-13-012` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

13-012 已交付 `createM3AuthorizedRootSourceV1`，后继写了 `01-027`，但 01-027 明确不 fat 编排 13-012。GOAL §7.2 禁止再堆无人消费的半边。01-035 后剩余 orphans 恰 `{13-012,20-011}`。本页 unique-consume **13-012**：它是 prepared→authorize→root 的下一刀；public `runtime.tool.prepare` leftover-pin 14-013 需要本页 command handle。**20-011** 是 skill-domain invoke-skill target，不在该链上，本页不 unique-consume 它，并禁止构造其 factory。checkpoint / prepared / authorize 已由 01-033 / 01-034 / 01-035 unique-consume。本页唯一把 authorized-root command prepare 接到 `createRuntime`。不是 spawn。不是 13-006 leftover KEEP_BLOCKED。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.root` own-keys 恰 `prepare`
- `prepare({schemaVersion,authorizedHandle,checkpointHandle,commandIntent,idempotencyKey})` leftover-pin **`CTR-ITEM-13-066`**
- `runtime.effect` own-keys 仍 `authorize,inspect,prepare`
- `runtime.checkpoint` own-keys 仍 `inspect,prepare`
- `runtime.agent` own-keys 仍 `activate,continue,control,prepare,settle,start`

用户结果：public facade 上 leftover-pin 10-010 authorized handle 与 16-013 capturing checkpoint，签发 `m3-authorized-root-command` prepared handle。

非目标：不 spawn / file write / Host command。不 mint Grant/Fence。不 `AgentRuntimeFacade`。不 12 `issue(`。不改 AssembledModuleIdV1 / 15-row registry。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。**禁止构造** `createM3InvokeSkillTargetV1`。

## 2. 必要背景与系统边界

01-035 已捕获 `store/clock/runtime`。13-012 factory 恰 `{schemaVersion}`（**不是** `store`/`runtime`/`clock`）。composition 注入 `{schemaVersion:1}`。`snapshots.get` leftover-pin CTR-ITEM-01-045；本页不改。

禁止：改 13-012 factory 键；deep import `compileExecuteProgramIntentV1` 到 composition；spawn；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
→ 本页同步构造一次 createM3AuthorizedRootSourceV1
     {schemaVersion:1}
→ wrapRuntime additive runtime.root

runtime.root.prepare → 13-012 prepare
```

composition 从 `packages/sdk/src/agent/adapters/m3-authorized-root-source.ts` 具名 import `createM3AuthorizedRootSourceV1`（13-012：factory 不上 barrel）。禁止 import `compileExecuteProgramIntentV1`。`m2-runtime.ts` additive：scope 赋值、ready getter、`M3RuntimeFacadesV1["root"]`。`projectModule` **不**把 `root` 标 ready。

## 4. 技术逻辑

### 4.1 构造

在 `createM3RuntimeAttachmentV1` 既有 try 内同步构造。非法仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。attachment 工厂键闭集 **不变**。

### 4.2 public `prepare`

prepare required 恰 `schemaVersion,authorizedHandle,checkpointHandle,commandIntent,idempotencyKey` leftover-pin **CTR-ITEM-13-066**。extra-key → leftover-pin 13-012 `ROOT_INPUT_INVALID`。三枚 handle/intent **原样**交给 13-012；composition **不**重读 ExactRef、不 fat 信封、不发明 path/argv。

`authorizedHandle` leftover-pin **CTR-ITEM-10-072** / **CTR-ITEM-01-050** 七键 `{schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest}`；`kind="m3-authorized-effect"`；`state="authorized"`。`checkpointHandle` leftover-pin **CTR-ITEM-16-045** / **CTR-ITEM-01-048** 七键 `{schemaVersion,kind,checkpointRef,state,reason,storeRevision,handleDigest}`；`kind="m3-before-mutation-checkpoint"`；`state="capturing"`；`reason="before_mutation"`。`commandIntent` leftover-pin **CTR-ITEM-13-055** 闭集 `{kind,spec}`，`kind="execute-program"`，`spec` 六键 `{executable,argv,cwdRef,env,timeoutMs,outputLimitBytes}`；`shell` extra → leftover-pin `COMMAND_INTENT_INVALID`。13-012 在 adapter 内校验。成功八键 leftover-pin 13-012：`schemaVersion,kind,effectRef,checkpointRef,rootRef,state,commandKind,handleDigest`；`kind="m3-authorized-root-command"`；`state="prepared"`；`commandKind="execute-program"`。handle 无 path/argv/env own-key。无 persist。永不 throw。

### 4.3 类型 / package / Host

`M3RuntimeFacadesV1` additive `root:{prepare}`。`Runtime` / `M2RuntimeV1` additive `root?: unknown`。`EXPECTED_PACKAGE_INFO` 与 plan digest pin 随 `package-info.ts` bytes 更新。不新增 specifier。不改 `agent-p0.ts`。Host command 增量=0。禁止改 13-012 产品。

## 5. Contract

### CTR-ITEM-01-051

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.root` own-keys 恰 `prepare`。prepare leftover-pin **CTR-ITEM-13-066**。`runtime.effect` own-keys 仍 leftover-pin CTR-ITEM-01-050。`runtime.checkpoint` own-keys 仍 leftover-pin CTR-ITEM-01-048。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～050。composition 源码不得含 `compileExecuteProgramIntentV1` / `spawn` / `child_process` / `issue(`。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；本条不改。
- **输入 / 输出：** attachment 工厂闭集不变。root factory leftover-pin 13-012 一键 `{schemaVersion}`。prepare 五键；`authorizedHandle` leftover-pin CTR-ITEM-10-072 七键原样透传；`checkpointHandle` leftover-pin CTR-ITEM-16-045 七键原样透传；`commandIntent` leftover-pin CTR-ITEM-13-055 原样透传。success 八键 prepared handle leftover-pin 13-012。digest tag 由 CTR-ITEM-13-066 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-13-066 `ROOT_INPUT_INVALID` / `COMMAND_INTENT_INVALID`。prepare extra-key `ROOT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-042`。01-035/01-033 回归（own-keys 不变）。13-012 leftover-pin 回归。源码扫描保留「无 20-011 factory」。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.root`、升 spawn/file write、改 13-012 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0、fat 编排 20-011 为 breaking。本条 **不** supersede agent/effect/checkpoint own-keys。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/composition/m3-runtime.ts
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/src/composition/runtime-contract.ts
packages/sdk/src/package-info.ts
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
api-report/@prologue-sdk.api.md
packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts
packages/sdk/test/item-01/p0/m3-attached-authorize.test.ts
packages/sdk/test/item-01/p0/m3-attached-effect.test.ts
packages/sdk/test/item-01/p0/m3-attached-checkpoint.test.ts
packages/sdk/test/item-01/p0/m3-attached-root.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-root.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-036.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 13-012 公式与 adapter 产品、`architecture.md`、`crates/**`、Host ACL、AssembledModuleIdV1。禁止占用 `FX-ITEM-01-001`～`041`。禁止 `new Date`、`compileExecuteProgramIntentV1`、`spawn`、`child_process`、`issue(`。禁止 wrapping 08-006 leftover。禁止构造 20-011 factory。数字字面不得下划线。禁止 import `agent/core/application`。禁止 **新增** `policy/**` import。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-042",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 `runtime.root` own-keys sort 恰 `["prepare"]`；effect own-keys 仍 `authorize,inspect,prepare`；checkpoint own-keys 仍 `inspect,prepare`；agent own-keys 仍 `activate,continue,control,prepare,settle,start`
2. legal-min：public prepare effect → authorize → checkpoint → root.prepare 五键；ok 八键 `{checkpointRef,commandKind,effectRef,handleDigest,kind,rootRef,schemaVersion,state}`；`kind="m3-authorized-root-command"`；`state="prepared"`；`commandKind="execute-program"`；digest 独立 oracle leftover-pin 13-012 tag `prologue-m3-authorized-root-command-v1\0`；handle 无 path/argv/env own-key
3. same prepare input replay digest 不变
4. prepare extra-key 或 authorized `state` mismatch 或 checkpoint `reason` mismatch → `ROOT_INPUT_INVALID`；`commandIntent.shell` extra → `COMMAND_INTENT_INVALID`
5. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID`
6. 源码无 `compileExecuteProgramIntentV1` / `spawn` / `child_process` / `issue(`；含 `createM3AuthorizedRootSourceV1` 与既有 `createM3AuthorizedEffectSourceV1`；无 `createM3InvokeSkillTargetV1`
7. `m2-runtime.ts` 含 `root` getter、无 `createM3AuthorizedRootSourceV1`；`projectModule` 不把 root 标 ready；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-root.test.ts packages/sdk/test/item-01/p0/m3-attached-authorize.test.ts packages/sdk/test/item-01/p0/m3-attached-checkpoint.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-13/p0/m3-authorized-root-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。prepare 失败不写 handle。same closed input 两次 digest 相等。本 handle 不能替代 Host spawn；崩溃后 caller 再 evaluate/authorize/prepare。

## 9. 开工顺序

01-035 + 13-012 accepted → 冻结 CTR-ITEM-01-051 revision 1 → Contract r1 → 实现 attachment 构造 + public root + fixture → 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
