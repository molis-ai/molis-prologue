# WO-ITEM-01-034 Runtime Core public prepared Effect

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **构造一次** `createM3PreparedEffectSourceV1`，发布 additive public `runtime.effect.prepare` / `inspect` leftover-pin **`CTR-ITEM-10-071`**。不写 `agent/adapters/**` 产品。不 import `agent/core/application`。不 authorize/dispatch。不得占用 `CTR-ITEM-01-027` / `040`～`048` / `FX-ITEM-01-027`～`039`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-034` / `CTR-ITEM-01-049` / `BEH-ITEM-01-031` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | r1 `REJECT 0/2`；fresh scoped A 级 r2 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public prepared effect` |
| 前置 | `WO-ITEM-01-033`、`WO-ITEM-10-009` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

10-009 已交付 `createM3PreparedEffectSourceV1`，后继写了 `01-027`，但 01-027 明确不 fat 编排 10-009。GOAL §7.2 禁止再堆无人消费的半边。01-033 后剩余 orphans 恰 `{10-009,10-010,13-012,20-011}`。本页 unique-consume **10-009**：它是 prepared→`10-010` authorize→`13-012` root 的 DAG root；public `runtime.tool.prepare` 已 leftover-pin 14-013 但调用方拿不到 `m3-prepared-effect` handle；10-010 不能在没有该 handle 时 unique-first。**20-011** 是 skill-domain invoke-skill target，不在该 prepared→authorize→root 链上，本页不 unique-consume 它，并禁止构造其 factory。checkpoint 已由 01-033 unique-consume。本页唯一把 prepared Effect 接到 `createRuntime`。不是 authorize。不是 10-003 leftover KEEP_BLOCKED。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.effect` own-keys 恰 `inspect,prepare`（code-unit 排序）
- `prepare({schemaVersion,prepare,effectRef,idempotencyKey})` leftover-pin **`CTR-ITEM-10-071`**
- `inspect({schemaVersion,originalPreparedEffectRef})` leftover-pin **`CTR-ITEM-10-070`**；public inspect 表面 leftover-pin **`CTR-ITEM-10-071`**
- `runtime.agent` own-keys 仍 `activate,continue,control,prepare,settle,start`
- `runtime.checkpoint` own-keys 仍 `inspect,prepare`

用户结果：public facade 上签发 `m3-prepared-effect` prepared handle，并可 inspect current lineage。

非目标：不 authorize-by-policy / begin-dispatch / settle。不 `AgentRuntimeFacade`。不 12 `issue(`。不改 AssembledModuleIdV1 / 15-row registry。不新增 `@prologue/sdk/effect` specifier（sourceBinding 仍 8）。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。**禁止构造** `createM3AuthorizedEffectSourceV1` / `createM3AuthorizedRootSourceV1` / `createM3InvokeSkillTargetV1`（01-027/029/030/031/032/033 禁令保留本页只 unique-consume 10-009；checkpoint 已由 01-033 unique-consume）。

## 2. 必要背景与系统边界

01-033 已捕获 `store/clock/runtime`。10-009 factory 恰 `{schemaVersion,store,runtimeOwner}`（**不是** `runtime`/`clock`）。composition 注入 `store=已捕获 persistStore`，`runtimeOwner=runtime.owner` 两键 copy。`snapshots.get` leftover-pin CTR-ITEM-01-045；本页不改。

禁止：改 10-009 factory 键；deep import `persistPreparedEffectV1` / `createEffectCurrentLineagePortV1` 到 composition；authorize/dispatch；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
→ 本页同步构造一次 createM3PreparedEffectSourceV1
     store = 已捕获 get/commit
     runtimeOwner = runtime.owner
→ wrapRuntime additive runtime.effect

runtime.effect.prepare → 10-009 prepare
runtime.effect.inspect → 10-009 inspect
```

composition 从 `packages/sdk/src/agent/adapters/m3-prepared-effect-source.ts` 具名 import `createM3PreparedEffectSourceV1`（10-009：factory 不上 barrel）。禁止 import `persistPreparedEffectV1`。`m2-runtime.ts` 仅 additive：scope 赋值、ready getter、`M3RuntimeFacadesV1["effect"]`。`projectModule` **不**把 `effect` 标 ready（AssembledModuleIdV1 无该 module）。

## 4. 技术逻辑

### 4.1 构造

在 `createM3RuntimeAttachmentV1` 既有 try 内同步构造。非法仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。attachment 工厂键闭集 **不变**。

### 4.2 public `prepare` / `inspect`

prepare required 恰 `schemaVersion,prepare,effectRef,idempotencyKey` leftover-pin **CTR-ITEM-10-071**。extra-key → leftover-pin 10-009 `EFFECT_INVALID` persist=0。`prepare` / `effectRef` **原样**交给 10-009；composition **不**重读 ExactRef、不 fat 信封、不发明 `inputHash`。inner `prepare` leftover-pin **CTR-ITEM-10-028** 九键 `{schemaVersion,sessionRef,operationRef,capability,implementationRef,effectClass,canonicalInput,permissionSnapshotRef,idempotencyKey}`；该 CTR 另允许 optional `expiresAt`（十键）；composition 原样透传，不重读。`effectRef` leftover-pin ExactRef `"effect"` `{kind,id,revision}`。10-009 在 adapter 内校验。persist 仍在 10-009 / CTR-ITEM-10-071 背后，本页不把 **CTR-ITEM-10-035** 当 inner 信封 owner。成功七键 leftover-pin 10-009：`schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest`；`kind="m3-prepared-effect"`；`state="prepared"`。永不 throw。

inspect required 恰 `schemaVersion,originalPreparedEffectRef` leftover-pin **CTR-ITEM-10-070**。`originalPreparedEffectRef` leftover-pin ExactRef `"effect"`。委托 10-009 原样 `EffectCurrentLineageInspectionResultV1`。public inspect 表面 leftover-pin **CTR-ITEM-10-071**。commit=0。永不 throw。

### 4.3 类型 / package / Host

`M3RuntimeFacadesV1` additive `effect:{inspect,prepare}`。`Runtime` / `M2RuntimeV1` additive `effect?: unknown`。不新增 specifier。examples/minimal-agent 不强制 import effect。`EXPECTED_PACKAGE_INFO` 与 plan digest pin 随 `package-info.ts` bytes 更新。不改 `agent-p0.ts`。

Host command 增量=0。禁止改 `packages/sdk/src/agent/adapters/m3-prepared-effect-source.ts` 产品。禁止改 10-009 公式。

## 5. Contract

### CTR-ITEM-01-049

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.effect` own-keys 恰 `inspect,prepare`。prepare leftover-pin **CTR-ITEM-10-071**。inspect 输入 leftover-pin **CTR-ITEM-10-070**；public inspect 表面 leftover-pin **CTR-ITEM-10-071**。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。`runtime.checkpoint` own-keys 仍 leftover-pin CTR-ITEM-01-048。不占用 CTR-ITEM-01-027/040～048。composition 源码不得含 `persistPreparedEffectV1` / `createEffectCurrentLineagePortV1` / `authorize(` / `issue(`。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；本条不改。
- **输入 / 输出：** attachment 工厂闭集不变。effect factory leftover-pin 10-009 三键 `{schemaVersion,store,runtimeOwner}`。prepare 四键；inner `prepare` leftover-pin **CTR-ITEM-10-028** 九键原样透传（optional `expiresAt` 由该 CTR 允许）。success 七键 prepared handle leftover-pin 10-009。inspect 原样 `EffectCurrentLineageInspectionResultV1`。digest tag 由 CTR-ITEM-10-071 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-071 persist 四码 + inspect `EFFECT_INVALID|EFFECT_NOT_FOUND`。prepare extra-key `EFFECT_INVALID` persist=0。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare/inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-040`。01-033 checkpoint / 01-032 agent 回归（own-keys 不变）。10-009 leftover-pin 回归。01-027 源码扫描保留「无 10-010/13-012/20-011 factory」。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.effect`、升 authorize/dispatch、改 10-009 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0、fat 编排 10-010/13-012/20-011 为 breaking。本条 **不** supersede agent own-keys 或 checkpoint own-keys。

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
packages/sdk/test/item-01/p0/m3-attached-checkpoint.test.ts
packages/sdk/test/item-01/p0/m3-start-prepare.test.ts
packages/sdk/test/item-01/p0/m3-attached-effect.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-effect.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-034.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 10-009 公式与 adapter 产品、`architecture.md`、`crates/**`、Host ACL、AssembledModuleIdV1。禁止占用 `FX-ITEM-01-001`～`039`。禁止 `new Date`、`persistPreparedEffectV1`、`createEffectCurrentLineagePortV1`、`authorize(`、`issue(`。禁止 wrapping 08-006 leftover。禁止构造 10-010/13-012/20-011 factories。数字字面不得下划线。禁止 import `agent/core/application`。禁止 **新增** `policy/**` import。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-040",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 `runtime.effect` own-keys sort 恰 `["inspect","prepare"]`；agent own-keys 仍 `activate,continue,control,prepare,settle,start`；checkpoint own-keys 仍 `inspect,prepare`
2. legal-min prepare：outer 恰 CTR-ITEM-10-071 四键且 inner `prepare` leftover-pin CTR-ITEM-10-028 九键；ok 七键 `{effectRef,handleDigest,inputHash,kind,schemaVersion,state,storeRevision}`；`kind="m3-prepared-effect"`；digest 独立 oracle leftover-pin 10-009 tag `prologue-m3-prepared-effect-v1\0`
3. same prepare key replay digest 不变 extra commit=0
4. prepare extra-key → `EFFECT_INVALID` persist=0
5. inspect prepared ok leftover-pin 011 `state=prepared`；absent `EFFECT_NOT_FOUND` commit=0
6. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID`
7. 源码无 `persistPreparedEffectV1` / `createEffectCurrentLineagePortV1` / `authorize(` / `issue(`；含 `createM3PreparedEffectSourceV1` 与既有 `createM3CheckpointSourceV1`；无 `createM3AuthorizedEffectSourceV1` / `createM3AuthorizedRootSourceV1` / `createM3InvokeSkillTargetV1`
8. `m2-runtime.ts` 含 `effect` getter、无 `createM3PreparedEffectSourceV1`；`projectModule` 不把 effect 标 ready；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-effect.test.ts packages/sdk/test/item-01/p0/m3-attached-checkpoint.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-01/p0/m3-attached-control.test.ts packages/sdk/test/item-10/p0/m3-prepared-effect-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

prepare 前无行。same-key persist replay。inspect 不 commit。崩溃后 caller 再 prepare/inspect。

## 9. 开工顺序

01-033 + 10-009 accepted → 冻结 CTR-ITEM-01-049 revision 1 → Contract r1 `REJECT 0/2` → 修订 2 关闭 P1（inner prepare 钉 CTR-ITEM-10-028；unique-next 相对 20-011 写成 prepared→authorize→root DAG root，20-011 为 skill-domain）与 P2（inspect 钉 CTR-ITEM-10-070）→ Contract r2 → 实现 attachment 构造 + public effect + fixture → 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
