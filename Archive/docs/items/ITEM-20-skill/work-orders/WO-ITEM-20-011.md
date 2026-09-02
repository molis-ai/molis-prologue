# WO-ITEM-20-011 M3 invoke-skill target

> ITEM-20 唯一 composition-facing invoke-skill thin target。编译闭集 prepared invocation handle。不执行 INLINE/FORK/finite runner、不建 child/Effect、不写 ITEM-14 adapter、不写 `src/composition/**`。`WO-ITEM-20-014` core 收口已 done。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-20` / `ACT-ITEM-20-011` / `CTR-ITEM-20-062` / `BEH-ITEM-20-018` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/4` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | `WO-ITEM-24-015` 与 `WO-ITEM-20-014` done |
| 后继 | `WO-ITEM-14-013`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` 001-INVOKE / 001-TURN Domain；vendor copy=`0` |

## 1. 功能与目标

`createM3InvokeSkillTargetV1` 捕获 `executionMode`。`invoke` 闭集校验 exact Skill ref 或 Run/Turn-bound SkillIntent，签发 `validateSkillInvocationHandleCoreV1` 形 prepared handle（`mode="finite"`）。`model_only` 一律 `SKILL_MODE_UNAVAILABLE`，handle=0。same input 纯函数 replay 同一 handleDigest。不 persist。

非目标：不跑 Skill 正文、不 spawn child、不调 Tool/Effect/Policy、不写 ITEM-14。

## 2. 必要背景与系统边界

Skill 无 invocation ledger（20-003 仍 blocked）。本页不发明第二状态机或 AtomicStore 行。权限岛求值归 12-013；本页只拒绝 extra ceiling keys。ITEM-14 后继才写 Tool adapter。

## 3. 架构位置与调用链

```text
createM3InvokeSkillTargetV1({schemaVersion,executionMode})
invoke({schemaVersion,sessionRef,runRef,turnRef,operationRef,target,args,idempotencyKey})
→ executionMode==="model_only" → SKILL_MODE_UNAVAILABLE
→ 闭集 target skill-ref | skill-intent（intent 必须 validateSkillIntentTurnV1 且 run/turn 三键等于 invoke 输入）
→ classifySkillExecutionKindV1({kind:"finite"})
→ validateSkillInvocationHandleCoreV1({invocationRef,operationRef,state:"prepared",mode:"finite",replayed})
→ handle + handleDigest
```

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion,executionMode`。`executionMode` 恰 `"full"|"model_only"`。`schemaVersion` `Object.is(...,1)`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error）。

`invoke` required 恰 `schemaVersion,sessionRef,runRef,turnRef,operationRef,target,args,idempotencyKey`。extra/missing/accessor/non-1 schema → `SKILL_INVALID_MANIFEST`。`args` 必须 ordinary object（允许空），禁止 symbol/accessor。`idempotencyKey` 为 identity string：禁止 NUL，UTF-8 `1..256`。`target.kind` 恰 `"skill-ref"|"skill-intent"`：

- `skill-ref`：own keys 恰 `kind,skillRef`；`skillRef` 走 leftover-pin，`kind="skill"`。
- `skill-intent`：own keys 恰 `kind,intent`；`intent` 交给 `validateSkillIntentTurnV1`；`intent.runRef`/`turnRef` 必须与 invoke 输入三键全等。

`sessionRef` / `runRef` / `turnRef` / `operationRef` / `skillRef` 均走本页 in-domain leftover-pin，不调用 kernel `validateExactRef`：own keys 恰 `kind,id,revision`；`kind` 字面量 session=`"session"`、run=`"agent-run"`、turn=`"turn"`、operation=`"operation"`、skill=`"skill"`；`id` 必须 string，匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，UTF-8 `1..256`；`revision` 必须 number、`Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、闭区间 `1..2147483647`。失败 → `SKILL_INVALID_MANIFEST`。

`invocationRef.id = "skinv." + lowercase-hex(sha256(UTF8("prologue-m3-invoke-skill-id-v1\0")||UTF8(idempotencyKey)))`，`revision=1`。`replayed`：factory-local Map keyed by `idempotencyKey` 绑定首次 **ok** `operationRef` 三键。Map 只在 ok 之后写入；失败 invoke 不占用 key。同 key 同 operationRef 第二次及以后 `replayed=true`。同 key 不同 operationRef → `SKILL_INVALID_MANIFEST` 且不覆盖 Map。无 store。重启丢失 Map 则下一次 `replayed=false`，digest 仍相等。handleDigest 不含 skill/args/session/run/turn；后继 14-013 不得把 digest 当 skill 证明。

handle 核心必须通过 `validateSkillInvocationHandleCoreV1`。再投影八键 `{schemaVersion,kind:"m3-invoke-skill",invocationRef,operationRef,state:"prepared",mode:"finite",replayed,handleDigest}`。

`handleDigest` 唯一算法：

```text
limits = {maxDepth:8,maxNodes:4096,maxObjectProperties:32,maxArrayItems:64,maxStringUtf8Bytes:65536,maxCanonicalBytes:262144}
value = { schemaVersion:1, kind:"m3-invoke-skill",
          invocationRef:{kind,id,revision}, operationRef:{kind,id,revision},
          mode:"finite", idempotencyKey }
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits })
encoded.status !== "valid" → {status:"error", code:"SKILL_INVALID_MANIFEST"}
handleDigest = sha256Digest( UTF8("prologue-m3-invoke-skill-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

limits 本地 freeze，禁止 `skill → agent/core`。独立 oracle 不得只用生产 helper。`replayed` 不进 digest，故 same key 两次 digest 相等。

## 5. Contract

### CTR-ITEM-20-062

- **Surface：** `packages/sdk/src/skill/core/domain/m3-invoke-skill.ts#createM3InvokeSkillTargetV1`。types / digest 从 `skill/core/index.ts` 具名导出。无 `core/application` / `core/ports`（014 topology）。无 public/package/composition。不占用历史 `CTR-ITEM-20-011` 实现义务。
- **输入 / 输出：** factory `{schemaVersion,executionMode}`。`invoke` 八键 → `{status:"ok",handle}` 或 `{status:"error",code}`。handle 八 own-keys 见 §4。session/run/turn/operation/skill ExactRef leftover-pin 见 §4。same key 绑定首次 ok `operationRef`；mismatch → `SKILL_INVALID_MANIFEST`。handleDigest 不是 skill/args 证明。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_MODE_UNAVAILABLE`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-20-059`。后继 14-013 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、执行 runner 进入本页为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/skill/core/domain/m3-invoke-skill.ts
packages/sdk/src/skill/core/index.ts
packages/sdk/test/item-20/p0/m3-invoke-skill-target.test.ts
packages/sdk/test/fixtures/item-20/m3-invoke-skill-target.v1.json
docs/items/ITEM-20-skill/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-011.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 001 Domain 公式、composition、ITEM-14、Policy、Effect、`architecture.md`。禁止占用 `FX-ITEM-20-001`～`058`。禁止 `new Date`。禁止 `execute(` / `spawn`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-20-059",contractVersion:1,cases:[...]}`。至少：skill-ref invoke ok 且 digest 独立重算；same key replayed true 且 digest 不变；same key 不同 operationRef `SKILL_INVALID_MANIFEST` 且不覆盖 Map；skill-intent run mismatch `SKILL_INVALID_MANIFEST`；empty skill id / revision `"latest"` / non-integer revision `SKILL_INVALID_MANIFEST`；extra-key；model_only `SKILL_MODE_UNAVAILABLE`；factory extra throw；symbol args；源码无 `composition/` / `execute(` / `policy/` / `startAgentRunV1` / `validateExactRef`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/m3-invoke-skill-target.test.ts packages/sdk/test/item-20/p0/invocation-handle.test.ts packages/sdk/test/item-20/p0/intent-turn.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

无 durable 行。response-loss：same factory same invoke 第二次 `replayed=true`、digest 不变。重启丢失 replay Map 则第一次再为 false，digest 仍相等。

## 9. 开工顺序

24-015 + 20-014 done → 冻结 CTR-062 → Contract review → 实现 → focused + INVOKE/TURN 回归 → review → `done`。当前 `ready/done/accepted`。
