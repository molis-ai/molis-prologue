# WO-ITEM-01-035 Runtime Core public authorize-by-policy

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **构造一次** `createM3AuthorizedEffectSourceV1`，发布 additive public `runtime.effect.authorize` leftover-pin **`CTR-ITEM-10-072`**。不写 `agent/adapters/**` 产品。不 import `agent/core/application`。不 begin-dispatch。不得占用 `CTR-ITEM-01-027` / `040`～`049` / `FX-ITEM-01-027`～`040`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-035` / `CTR-ITEM-01-050` / `BEH-ITEM-01-032` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public authorize` |
| 前置 | `WO-ITEM-01-034`、`WO-ITEM-10-010` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

10-010 已交付 `createM3AuthorizedEffectSourceV1`，后继写了 `01-027`，但 01-027 明确不 fat 编排 10-010。GOAL §7.2 禁止再堆无人消费的半边。01-034 后剩余 orphans 恰 `{10-010,13-012,20-011}`。本页 unique-consume **10-010**：它是 prepared→authorize→`13-012` root 的下一刀；13-012 leftover-pin 本页 authorized handle，不能 unique-first。**20-011** 是 skill-domain invoke-skill target，不在该链上，本页不 unique-consume 它，并禁止构造其 factory。checkpoint / prepared effect 已由 01-033 / 01-034 unique-consume。本页唯一把 authorize-by-policy 接到 `createRuntime`。不是 dispatch。不是 10-004 leftover KEEP_BLOCKED。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.effect` own-keys 恰 `authorize,inspect,prepare`（code-unit 排序）
- `authorize({schemaVersion,policyHandle,policyReceiptRef,idempotencyKey})` leftover-pin **`CTR-ITEM-10-072`**
- `prepare` / `inspect` 仍 leftover-pin CTR-ITEM-01-049 / CTR-ITEM-10-071 / CTR-ITEM-10-070
- `runtime.agent` own-keys 仍 `activate,continue,control,prepare,settle,start`
- `runtime.checkpoint` own-keys 仍 `inspect,prepare`

用户结果：public facade 上对 leftover-pin 12-013 allow handle 签发 `m3-authorized-effect` authorized handle。

非目标：不 mint PolicyReceipt / Grant / Fence。不 begin-dispatch / settle。不 `AgentRuntimeFacade`。不 12 `issue(`。不改 AssembledModuleIdV1 / 15-row registry。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。**禁止构造** `createM3AuthorizedRootSourceV1` / `createM3InvokeSkillTargetV1`。

## 2. 必要背景与系统边界

01-034 已捕获 `store/clock/runtime` 并构造 `createM3PreparedEffectSourceV1`。10-010 factory 恰 `{schemaVersion,store,runtimeOwner}`（**不是** `runtime`/`clock`）。composition 注入 `store=已捕获 persistStore`，`runtimeOwner=runtime.owner` 两键 copy。`snapshots.get` leftover-pin CTR-ITEM-01-045；本页不改。

禁止：改 10-010 factory 键；deep import `persistPreparedEffectAuthorizeByPolicyV1` 到 composition；begin-dispatch；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
→ 本页同步构造一次 createM3AuthorizedEffectSourceV1
     store = 已捕获 get/commit
     runtimeOwner = runtime.owner
→ wrapRuntime additive runtime.effect.authorize

runtime.effect.prepare / inspect → 01-034 / 10-009（本页不改公式）
runtime.effect.authorize → 10-010 authorize
```

composition 从 `packages/sdk/src/agent/adapters/m3-authorized-effect-source.ts` 具名 import `createM3AuthorizedEffectSourceV1`（10-010：factory 不上 barrel）。禁止 import `persistPreparedEffectAuthorizeByPolicyV1`。`m2-runtime.ts` 仅随 `M3RuntimeFacadesV1["effect"]` 扩 `authorize`；**不**新增 getter、**不**改 `projectModule` m3 set。

## 4. 技术逻辑

### 4.1 构造

在 `createM3RuntimeAttachmentV1` 既有 try 内同步构造。非法仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。attachment 工厂键闭集 **不变**。与 01-034 `createM3PreparedEffectSourceV1` 并存；本页不改 10-009 factory 调用。

### 4.2 public `authorize`

authorize required 恰 `schemaVersion,policyHandle,policyReceiptRef,idempotencyKey` leftover-pin **CTR-ITEM-10-072**。extra-key → leftover-pin 10-010 `EFFECT_INVALID` persist=0。`policyHandle` / `policyReceiptRef` **原样**交给 10-010；composition **不**重读 ExactRef、不 fat 信封、不发明 receipt。

`policyHandle` leftover-pin **CTR-ITEM-12-035** 九键 `{schemaVersion,kind,effectRef,inputHash,decision,reasonCode,hard,targetFingerprint,handleDigest}`；`kind="m3-policy-decision"`；`decision` 必须 `"allow"`（`ask`/`deny` → `EFFECT_INVALID` persist=0）。`policyReceiptRef` leftover-pin ExactRef `"policy-receipt"` `{kind,id,revision}`，由 CTR-ITEM-10-072 拥有。10-010 在 adapter 内校验。成功七键 leftover-pin 10-010：`schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest`；`kind="m3-authorized-effect"`；`state="authorized"`。`policyReceiptRef` 只进 digest，不是 handle own-key。永不 throw。

### 4.3 own-keys / 类型 / Host

`M3RuntimeFacadesV1["effect"]` additive `authorize`；own-keys 恰 `authorize,inspect,prepare`。本条 **唯一** supersede CTR-ITEM-01-049 own-keys `{inspect,prepare}`。prepare/inspect 输入输出仍 leftover-pin CTR-049。不新增 specifier。不改 `agent-p0.ts`。`Runtime` / `M2RuntimeV1` `effect?: unknown` 已由 01-034 添加，本页 **不**改 package-info 字段名。Host command 增量=0。禁止改 10-010 产品。

## 5. Contract

### CTR-ITEM-01-050

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.effect` own-keys 恰 `authorize,inspect,prepare`。authorize leftover-pin **CTR-ITEM-10-072**。prepare/inspect leftover-pin CTR-ITEM-01-049。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。`runtime.checkpoint` own-keys 仍 leftover-pin CTR-ITEM-01-048。不占用 CTR-ITEM-01-027/040～049。composition 源码不得含 `persistPreparedEffectAuthorizeByPolicyV1` / `persistEffectBeginDispatch` / `issue(`。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；本条不改。
- **输入 / 输出：** attachment 工厂闭集不变。authorize factory leftover-pin 10-010 三键 `{schemaVersion,store,runtimeOwner}`。authorize 四键；`policyHandle` leftover-pin **CTR-ITEM-12-035** 九键原样透传。success 七键 authorized handle leftover-pin 10-010。digest tag 由 CTR-ITEM-10-072 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-072 persist 六码。authorize extra-key / non-allow `EFFECT_INVALID` persist=0。absent prepared `EFFECT_NOT_FOUND`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。authorize 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-041`。01-034 prepare 回归（own-keys 改为 `{authorize,inspect,prepare}`）。10-010 leftover-pin 回归。源码扫描保留「无 13-012/20-011 factory」。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.effect.authorize`、升 dispatch/receipt mint、改 10-010 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0、fat 编排 13-012/20-011 为 breaking。本条 **唯一** supersede CTR-ITEM-01-049 own-keys `{inspect,prepare}`。prepare/inspect 输入输出仍 leftover-pin CTR-049。本条 **不** supersede agent/checkpoint own-keys。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/composition/m3-runtime.ts
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts
packages/sdk/test/item-01/p0/m3-attached-effect.test.ts
packages/sdk/test/item-01/p0/m3-attached-checkpoint.test.ts
packages/sdk/test/item-01/p0/m3-attached-authorize.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-authorize.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-035.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 10-010 公式与 adapter 产品、`architecture.md`、`crates/**`、Host ACL、AssembledModuleIdV1、`package-info.ts`、entrypoint/API pins（本页不改 public type 字段名）。禁止占用 `FX-ITEM-01-001`～`040`。禁止 `new Date`、`persistPreparedEffectAuthorizeByPolicyV1`、`persistEffectBeginDispatch`、`issue(`。禁止 wrapping 08-006 leftover。禁止构造 13-012/20-011 factories。数字字面不得下划线。禁止 import `agent/core/application`。禁止 **新增** `policy/**` import。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-041",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 `runtime.effect` own-keys sort 恰 `["authorize","inspect","prepare"]`；agent own-keys 仍 `activate,continue,control,prepare,settle,start`；checkpoint own-keys 仍 `inspect,prepare`
2. legal-min：先 leftover-pin 01-034 prepare 再 authorize 四键；`policyHandle` leftover-pin CTR-ITEM-12-035 九键且 `decision=allow`；ok 七键 `{effectRef,handleDigest,inputHash,kind,schemaVersion,state,storeRevision}`；`kind="m3-authorized-effect"`；`state="authorized"`；digest 独立 oracle leftover-pin 10-010 tag `prologue-m3-authorized-effect-v1\0`
3. same authorize key replay digest 不变 extra commit=0
4. authorize extra-key 或 `decision=ask|deny` → `EFFECT_INVALID` persist=0
5. 无 prepared 行 → `EFFECT_NOT_FOUND` persist=0
6. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID`
7. 源码无 `persistPreparedEffectAuthorizeByPolicyV1` / `persistEffectBeginDispatch` / `issue(`；含 `createM3AuthorizedEffectSourceV1` 与既有 `createM3PreparedEffectSourceV1`；无 `createM3AuthorizedRootSourceV1` / `createM3InvokeSkillTargetV1`
8. `m2-runtime.ts` 无 `createM3AuthorizedEffectSourceV1`；`projectModule` 不把 effect 标 ready；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-authorize.test.ts packages/sdk/test/item-01/p0/m3-attached-effect.test.ts packages/sdk/test/item-01/p0/m3-attached-checkpoint.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-10/p0/m3-authorized-effect-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

authorize 前必须已有 prepared 行。same-key same receipt persist replay。崩溃后 caller 再 evaluate 再 authorize。本 handle 不能替代 Host receipt。

## 9. 开工顺序

01-034 + 10-010 accepted → 冻结 CTR-ITEM-01-050 revision 1 → Contract r1 → 实现 attachment 构造 + public authorize + fixture → 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
