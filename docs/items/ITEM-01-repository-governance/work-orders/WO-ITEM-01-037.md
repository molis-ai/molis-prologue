# WO-ITEM-01-037 Runtime Core public invoke-skill

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **构造一次** `createM3InvokeSkillTargetV1`，发布 additive public `runtime.skill.invoke` leftover-pin **`CTR-ITEM-20-062`**。不写 `skill/**` 产品。不执行 runner。不得占用 `CTR-ITEM-01-027` / `040`～`051` / `FX-ITEM-01-027`～`042`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-037` / `CTR-ITEM-01-052` / `BEH-ITEM-01-034` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public invoke-skill` |
| 前置 | `WO-ITEM-01-036`、`WO-ITEM-20-011` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

20-011 已交付 `createM3InvokeSkillTargetV1`，后继写了 `01-027`，但 01-027 明确不 fat 编排 20-011。GOAL §7.2 禁止再堆无人消费的半边。01-036 后剩余 01-027 orphan 恰 `{20-011}`。本页 unique-consume **20-011**。checkpoint / prepared / authorize / root 已由 01-033 / 01-034 / 01-035 / 01-036 unique-consume。14-013 `runtime.tool.prepare` 已 public。本页唯一把 invoke-skill 接到 `createRuntime`。不是 runner。不是 20-003 leftover KEEP_BLOCKED。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.skill` own-keys 恰 `invoke`
- `invoke({schemaVersion,sessionRef,runRef,turnRef,operationRef,target,args,idempotencyKey})` leftover-pin **`CTR-ITEM-20-062`**
- `runtime.agent` / `checkpoint` / `effect` / `root` own-keys 不变

用户结果：public facade 上签发 `m3-invoke-skill` prepared finite handle。

非目标：不执行 INLINE/FORK/finite runner。不 spawn child。不调 Tool/Effect/Policy。不改 AssembledModuleIdV1 / 15-row registry。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。

## 2. 必要背景与系统边界

01-036 已捕获 `store/clock/runtime`。20-011 factory 恰 `{schemaVersion,executionMode}`（**不是** `store`/`runtime`/`clock`）。`local_agent` 注入 `executionMode="full"`。`snapshots.get` leftover-pin CTR-ITEM-01-045；本页不改。

禁止：改 20-011 factory 键；deep import `validateSkillInvocationHandleCoreV1` 到 composition；execute/spawn；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
→ 本页同步构造一次 createM3InvokeSkillTargetV1
     {schemaVersion:1, executionMode:"full"}
→ wrapRuntime additive runtime.skill

runtime.skill.invoke → 20-011 invoke
```

composition 从 `packages/sdk/src/skill/core/index.ts` 具名 import `createM3InvokeSkillTargetV1`。禁止 import `validateSkillInvocationHandleCoreV1`。`m2-runtime.ts` additive：scope 赋值、ready getter、`M3RuntimeFacadesV1["skill"]`。`projectModule` **不**把 `skill` 标 ready。

## 4. 技术逻辑

### 4.1 构造

在 `createM3RuntimeAttachmentV1` 既有 try 内同步构造。非法仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。attachment 工厂键闭集 **不变**。

### 4.2 public `invoke`

invoke required 恰 `schemaVersion,sessionRef,runRef,turnRef,operationRef,target,args,idempotencyKey` leftover-pin **CTR-ITEM-20-062**。extra-key → leftover-pin 20-011 `SKILL_INVALID_MANIFEST`。`target` / ExactRef **原样**交给 20-011；composition **不**重读 ExactRef、不 fat 信封。

`sessionRef` / `runRef` / `turnRef` / `operationRef` leftover-pin CTR-ITEM-20-062 ExactRef `{kind,id,revision}`，kind 分别为 `"session"` / `"agent-run"` / `"turn"` / `"operation"`。`target.kind` 恰 `"skill-ref"|"skill-intent"`：skill-ref own-keys `{kind,skillRef}` 且 `skillRef.kind="skill"`；skill-intent own-keys `{kind,intent}` leftover-pin `validateSkillIntentTurnV1`。`args` ordinary object。成功八键 leftover-pin 20-011：`schemaVersion,kind,invocationRef,operationRef,state,mode,replayed,handleDigest`；`kind="m3-invoke-skill"`；`state="prepared"`；`mode="finite"`。same key replay `replayed=true` 且 digest 不变。无 persist。永不 throw。

### 4.3 类型 / package / Host

`M3RuntimeFacadesV1` additive `skill:{invoke}`。`Runtime` / `M2RuntimeV1` additive `skill?: unknown`。`EXPECTED_PACKAGE_INFO` 与 plan digest pin 随 `package-info.ts` bytes 更新。不新增 specifier。不改 `agent-p0.ts`。Host command 增量=0。禁止改 20-011 产品。

## 5. Contract

### CTR-ITEM-01-052

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.skill` own-keys 恰 `invoke`。invoke leftover-pin **CTR-ITEM-20-062**。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。`runtime.checkpoint` own-keys 仍 leftover-pin CTR-ITEM-01-048。`runtime.effect` own-keys 仍 leftover-pin CTR-ITEM-01-050。`runtime.root` own-keys 仍 leftover-pin CTR-ITEM-01-051。不占用 CTR-ITEM-01-027/040～051。composition 源码不得含 `validateSkillInvocationHandleCoreV1` / `execute(` / `spawn` / `issue(`。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；本条不改。
- **输入 / 输出：** attachment 工厂闭集不变。skill factory leftover-pin 20-011 两键 `{schemaVersion,executionMode}`，`executionMode="full"`。invoke 八键原样透传。success 八键 prepared handle leftover-pin 20-011。digest tag 由 CTR-ITEM-20-062 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-20-062 `SKILL_INVALID_MANIFEST` / `SKILL_MODE_UNAVAILABLE`。invoke extra-key `SKILL_INVALID_MANIFEST`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。invoke 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-043`。01-036/01-035 回归（own-keys 不变）。20-011 leftover-pin 回归。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.skill`、升 runner/execute、改 20-011 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede agent/effect/checkpoint/root own-keys。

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
packages/sdk/test/item-01/p0/m3-attached-root.test.ts
packages/sdk/test/item-01/p0/m3-attached-authorize.test.ts
packages/sdk/test/item-01/p0/m3-attached-effect.test.ts
packages/sdk/test/item-01/p0/m3-attached-checkpoint.test.ts
packages/sdk/test/item-01/p0/m3-start-prepare.test.ts
packages/sdk/test/item-01/p0/m3-attached-skill.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-skill.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-037.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 20-011 公式与 skill 产品、`architecture.md`、`crates/**`、Host ACL、AssembledModuleIdV1。禁止占用 `FX-ITEM-01-001`～`042`。禁止 `new Date`、`execute(`、`spawn`、`issue(`。禁止 wrapping 08-006 leftover。数字字面不得下划线。禁止 import `agent/core/application`。禁止 **新增** `policy/**` import。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-043",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 `runtime.skill` own-keys sort 恰 `["invoke"]`；agent/effect/checkpoint/root own-keys 不变
2. legal-min skill-ref invoke 八键；ok 八键 `{handleDigest,invocationRef,kind,mode,operationRef,replayed,schemaVersion,state}`；`kind="m3-invoke-skill"`；`state="prepared"`；`mode="finite"`；`replayed=false`；digest 独立 oracle leftover-pin 20-011 tag `prologue-m3-invoke-skill-v1\0`
3. same invoke key replay digest 不变且 `replayed=true`
4. extra-key 或 empty skill id → `SKILL_INVALID_MANIFEST`
5. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID`
6. 源码无 `validateSkillInvocationHandleCoreV1` / `execute(` / `spawn` / `issue(`；含 `createM3InvokeSkillTargetV1`；`executionMode:"full"`
7. `m2-runtime.ts` 含 `skill` getter、无 `createM3InvokeSkillTargetV1`；`projectModule` 不把 skill 标 ready；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-skill.test.ts packages/sdk/test/item-01/p0/m3-attached-root.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-20/p0/m3-invoke-skill-target.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。same factory same invoke 第二次 `replayed=true`、digest 不变。重启丢失 replay Map 则第一次再为 false，digest 仍相等。

## 9. 开工顺序

01-036 + 20-011 accepted → 冻结 CTR-ITEM-01-052 revision 1 → Contract r1 → 实现 attachment 构造 + public skill + fixture → 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
