# WO-ITEM-01-033 Runtime Core public before-mutation checkpoint

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **构造一次** `createM3CheckpointSourceV1`，发布 additive public `runtime.checkpoint.prepare` / `inspect` leftover-pin **`CTR-ITEM-16-045`**。不写 `checkpoint/**` 产品。不 import `agent/core/application`。不 rewind。不得占用 `CTR-ITEM-01-027` / `040`～`047` / `FX-ITEM-01-027`～`038`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-033` / `CTR-ITEM-01-048` / `BEH-ITEM-01-030` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | r1 `REJECT 0/2`；fresh scoped A 级 r2 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public checkpoint` |
| 前置 | `WO-ITEM-01-032`、`WO-ITEM-16-013` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

16-013 已交付 `createM3CheckpointSourceV1`，后继写了 `01-027`，但 01-027 明确不 fat 编排 16-013。GOAL §7.2 禁止再堆无人消费的半边。GOAL M3 要求 Checkpoint 经 composition 组装。本页唯一把 before-mutation checkpoint 接到 `createRuntime`。不是 rewind。不是 16-001 leftover KEEP_BLOCKED。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.checkpoint` own-keys 恰 `inspect,prepare`（code-unit 排序）
- `prepare({schemaVersion,create,checkpointId})` leftover-pin **`CTR-ITEM-16-045`**
- `inspect({schemaVersion,checkpointRef})` leftover-pin **`CTR-ITEM-16-045`**
- `runtime.agent` own-keys 仍 `activate,continue,control,prepare,settle,start`

用户结果：public facade 上 `reason=before_mutation` 签发 capturing `m3-before-mutation-checkpoint` handle，并可 inspect。

非目标：不 rewind / finish-capture / capture_from_path。不 `AgentRuntimeFacade`。不 12 `issue(`。不改 AssembledModuleIdV1 / 15-row registry。不新增 `@prologue/sdk/checkpoint` specifier（sourceBinding 仍 8）。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。**禁止构造** `createM3PreparedEffectSourceV1` / `createM3AuthorizedEffectSourceV1` / `createM3AuthorizedRootSourceV1` / `createM3InvokeSkillTargetV1`（01-027/029/030/031/032 禁令保留；本页只 unique-consume 16-013）。

## 2. 必要背景与系统边界

01-032 已捕获 `store/clock/runtime`。16-013 factory 恰 `{schemaVersion,store,runtimeOwner}`（**不是** `runtime`/`clock`）。composition 注入 `store=已捕获 persistStore`，`runtimeOwner=runtime.owner` 两键 copy。`snapshots.get` leftover-pin CTR-ITEM-01-045；本页不改。

禁止：改 16-013 factory 键；deep import `persistCheckpointV1` / `getCheckpointV1` 到 composition；`finish-capture`；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
→ 本页同步构造一次 createM3CheckpointSourceV1
     store = 已捕获 get/commit
     runtimeOwner = runtime.owner
→ wrapRuntime additive runtime.checkpoint

runtime.checkpoint.prepare → 16-013 prepare
runtime.checkpoint.inspect → 16-013 inspect
```

composition 从 `checkpoint/core/index.ts` 具名 import `createM3CheckpointSourceV1`。禁止 import `persistCheckpointV1`。`m2-runtime.ts` 仅 additive：scope 赋值、ready getter、`M3RuntimeFacadesV1["checkpoint"]`。`projectModule` **不**把 `checkpoint` 标 ready（AssembledModuleIdV1 无该 module）。

## 4. 技术逻辑

### 4.1 构造

在 `createM3RuntimeAttachmentV1` 既有 try 内同步构造。非法仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。attachment 工厂键闭集 **不变**。

### 4.2 public `prepare` / `inspect`

prepare required 恰 `schemaVersion,create,checkpointId`。extra-key → leftover-pin 16-013 `CHECKPOINT_INPUT_INVALID` persist=0。`create` **原样**交给 16-013；composition **不**重读 ExactRef、不 fat 信封、不发明 `targetRefs`。`create` leftover-pin **CTR-ITEM-16-023** 六键 `{sessionRef,operationRef,rootRef,reason,expectedSessionRevision,idempotencyKey}`；三枚 ExactRef leftover-pin `{kind,id,revision}` 且 kind 分别为 `session` / `operation` / `authorized-root`。16-013 在 adapter 内校验；`reason!=="before_mutation"` → `CHECKPOINT_INPUT_INVALID` persist=0。成功七键 leftover-pin 16-013：`schemaVersion,kind,checkpointRef,state,reason,storeRevision,handleDigest`；`kind="m3-before-mutation-checkpoint"`；`state="capturing"`；`reason="before_mutation"`。永不 throw。

inspect required 恰 `schemaVersion,checkpointRef`。`checkpointRef` leftover-pin ExactRef `"checkpoint"`。委托 16-013 原样 `M3CheckpointInspectResultV1` / `GetCheckpointResultV1`。commit=0。永不 throw。

### 4.3 类型 / package / Host

`M3RuntimeFacadesV1` additive `checkpoint:{inspect,prepare}`。`Runtime` / `M2RuntimeV1` additive `checkpoint?: unknown`。不新增 specifier。examples/minimal-agent 不强制 import checkpoint。`EXPECTED_PACKAGE_INFO` 与 plan digest pin 随 `package-info.ts` bytes 更新。不改 `agent-p0.ts`。

Host command 增量=0。禁止改 `packages/sdk/src/checkpoint/**` 产品。禁止改 `agent/adapters/**`。

## 5. Contract

### CTR-ITEM-01-048

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.checkpoint` own-keys 恰 `inspect,prepare`。prepare/inspect leftover-pin **CTR-ITEM-16-045**。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～047。composition 源码不得含 `persistCheckpointV1` / `getCheckpointV1` / `finish-capture` / `capture_from_path`。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；本条不改。
- **输入 / 输出：** attachment 工厂闭集不变。checkpoint factory leftover-pin 16-013 三键 `{schemaVersion,store,runtimeOwner}`。prepare 三键；`create` leftover-pin CTR-ITEM-16-023 六键原样透传。success 七键 capturing handle leftover-pin 16-013。inspect 原样 `M3CheckpointInspectResultV1`。digest tag 由 CTR-ITEM-16-045 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-16-045 五码。prepare extra-key `CHECKPOINT_INPUT_INVALID` persist=0。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare/inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-039`。01-032 agent 回归（own-keys 不变）。16-013 leftover-pin 回归。01-027 源码扫描保留「无 10-009/10-010/13-012/20-011 factory」。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.checkpoint`、升 rewind/finish-capture、改 16-013 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0、fat 编排 10-009/10-010/13-012/20-011 为 breaking。本条 **不** supersede agent own-keys。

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
packages/sdk/test/fixtures/item-01/m3-attached-checkpoint.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-033.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 16-013 公式与 adapter 产品、`architecture.md`、`crates/**`、Host ACL、AssembledModuleIdV1。禁止占用 `FX-ITEM-01-001`～`038`。禁止 `new Date`、`persistCheckpointV1`、`getCheckpointV1`、`finish-capture`、`capture_from_path`、`issue(`。禁止 wrapping 08-006 leftover。禁止构造 10-009/10-010/13-012/20-011 factories。数字字面不得下划线。禁止 import `agent/core/application`。禁止 **新增** `policy/**` import。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-039",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 `runtime.checkpoint` own-keys sort 恰 `["inspect","prepare"]`；agent own-keys 仍 `activate,continue,control,prepare,settle,start`
2. legal-min prepare：`create` 恰 CTR-ITEM-16-023 六键且 `reason=before_mutation`；ok 七键 `{checkpointRef,handleDigest,kind,reason,schemaVersion,state,storeRevision}`；`kind="m3-before-mutation-checkpoint"`；digest 独立 oracle leftover-pin 16-013
3. same prepare key replay digest 不变 extra commit=0
4. `reason=manual` 或 prepare extra-key → `CHECKPOINT_INPUT_INVALID` persist=0
5. inspect capturing ok leftover-pin 16-013；absent `CHECKPOINT_NOT_FOUND` commit=0
6. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID`
7. 源码无 `persistCheckpointV1` / `getCheckpointV1` / `finish-capture` / `capture_from_path` / `issue(`；含 `createM3CheckpointSourceV1` 与既有 `createM3PolicySourceV1`；无 `createM3PreparedEffectSourceV1` / `createM3AuthorizedEffectSourceV1` / `createM3AuthorizedRootSourceV1` / `createM3InvokeSkillTargetV1`
8. `m2-runtime.ts` 含 `checkpoint` getter、无 `createM3CheckpointSourceV1`；`projectModule` 不把 checkpoint 标 ready；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-checkpoint.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-01/p0/m3-attached-control.test.ts packages/sdk/test/item-16/p0/m3-checkpoint-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

prepare 前无行。same-key persist replay。inspect 不 commit。崩溃后 caller 再 prepare/inspect。

## 9. 开工顺序

01-032 + 16-013 accepted → 冻结 CTR-ITEM-01-048 revision 1 → Contract r1 `REJECT 0/2` → 修订 2 关闭 P1（create 六键透传；保留禁止构造 10-009/10-010/13-012/20-011）→ Contract r2 → 实现 attachment 构造 + public checkpoint + fixture → 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
