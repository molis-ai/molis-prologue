# WO-ITEM-10-009 M3 prepared Effect source

> ITEM-10 唯一 composition-facing prepared Effect source。把已验收 `persistPreparedEffectV1` 与 `createEffectCurrentLineagePortV1.inspectCurrent` 收成 `prepare` / `inspect`。只到 prepared 事实。不签发 Grant/Fence/PolicyReceipt，不写 `src/composition/**`，不 authorize/dispatch。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-10` / `ACT-ITEM-10-009` / `CTR-ITEM-10-071` / `BEH-ITEM-10-011` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/2` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | `WO-ITEM-24-015` accepted；`WO-ITEM-10-003-C` / `004-A` / `011` accepted |
| 后继 | `WO-ITEM-12-013`、`WO-ITEM-10-010`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` 004-A persist + 011 inspect；vendor copy=`0` |

## 1. 功能与目标

内部调用方（后继 01-027 / 12-013）构造 `createM3PreparedEffectSourceV1`，注入已捕获 AtomicStore 与 OwnerScope。`prepare` 一次把 003-B/C 合法 `prepare` 信封经 `persistPreparedEffectV1` 落盘为 revision-1 prepared 行，并签发闭集 handle。`inspect` 只凭 original prepared ref 调已验收 `inspectCurrent`。same `idempotencyKey` replay 走 persist 既有同 key 同 record 路径。

非目标：不 authorize-by-policy、不 mint Grant/Fence、不 pair/Pending、不 dispatch/settle/reconcile、不写 composition/public/API、不把 10-003-A / 10-010 / 12-013 整页标 ready。

## 2. 必要背景与系统边界

M2 `createRuntime` 已 persist prepared Effect，但本 WO 不得 import `composition/**`。004-A 是唯一 prepared 行 writer；011 是唯一 original-ref current-lineage reader。本页只做 adapter 组装，不复制 codec/CAS/identity 公式。禁止 `policy/**`、`host/`、`startAgentRunV1`。

## 3. 架构位置与调用链

```text
createM3PreparedEffectSourceV1({schemaVersion,store,runtimeOwner})
→ 捕获 store.get/commit 与 owner；factory 时刻构造一次 011 port（get-only facade）
prepare({schemaVersion,prepare,effectRef,idempotencyKey})
→ persistPreparedEffectV1({store:{get:capturedGet,commit:capturedCommit},runtimeOwner,prepare,effectRef,idempotencyKey})
→ 闭集 handle {schemaVersion,kind:"m3-prepared-effect",effectRef,state:"prepared",inputHash,storeRevision,handleDigest}
inspect({schemaVersion,originalPreparedEffectRef})
→ capturedPort.inspectCurrent 原样返回 011 result
```

## 4. 技术逻辑

Factory closed-read own keys 恰 `schemaVersion,store,runtimeOwner`：ordinary object、enumerable string data keys、无 symbol/inherited/accessor/explicit `undefined`。`schemaVersion` 必须 `Object.is(value,1)`。factory 时刻捕获 `store.get` 与 `store.commit` function identity，以及 frozen owner `{appId,ownerSubjectId}`。随即构造 **一次** `createEffectCurrentLineagePortV1({store:{get:capturedGet},runtimeOwner})`；011 factory throw 映射为本 factory `RUNTIME_OPTIONS_INVALID`。非法 factory 同步 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（`instanceof Error===false`），persist=0、011=0。捕获后替换 raw `store.get`/`commit` 不得改变 prepare/inspect。

`prepare` required 恰 `schemaVersion,prepare,effectRef,idempotencyKey`。extra → `EFFECT_INVALID` 且 extra keys 永不进入 persist 对象。missing/accessor/non-1 schemaVersion → `EFFECT_INVALID`，persist=0。调用 `persistPreparedEffectV1({store:{get:capturedGet,commit:capturedCommit},runtimeOwner:capturedOwner,prepare,effectRef,idempotencyKey})`（无 schemaVersion）。persist 四码原样。ok 时必须 `value.record.state==="prepared"`，否则 `EFFECT_INVALID`。adapter 源码不得直接调用 `AtomicStorePort.commit`。

handle 七 own-keys 恰 `schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest`，recursively frozen，不 alias persist `record`。`schemaVersion=1`；`kind="m3-prepared-effect"`；`state="prepared"`。`effectRef` / `inputHash` / `storeRevision` 只取 persist ok `value.effectRef` / `value.record.inputHash` / `value.storeRevision`（三键 copy `{kind,id,revision}`）。`idempotencyKey` 取 prepare closed-read 键。

`handleDigest` 唯一算法：

```text
limits = RESOLUTION_RECEIPT_FINGERPRINT_LIMITS
value = {
  schemaVersion: 1,
  kind: "m3-prepared-effect",
  effectRef: { kind, id, revision },
  inputHash,
  storeRevision,
  idempotencyKey
}
encoded = encodeCanonicalJsonValueV1({ schemaVersion: 1, value, limits })
encoded.status !== "valid" → {status:"error", code:"EFFECT_INVALID"}
handleDigest = sha256Digest( UTF8("prologue-m3-prepared-effect-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

测试独立 oracle 必须用 kernel `encodeCanonicalJsonValueV1` + `sha256Digest` 或 `node:crypto`，不得只用生产 `computeM3PreparedEffectHandleDigestV1`。

`inspect` required 恰 `schemaVersion,originalPreparedEffectRef`。只调用 factory 已捕获的 011 port `inspectCurrent`，**原样**返回 `EffectCurrentLineageInspectionResultV1`（`{status:"ok",value}` 或 `{status:"error",code}`）。永不 throw、不 reshape keys、不改 `state`。inspect commit count=0。

revision 2 关闭 digest 唯一算法、inspect envelope、factory-time capture。

## 5. Contract

### CTR-ITEM-10-071

- **Surface：** `packages/sdk/src/agent/adapters/m3-prepared-effect-source.ts#createM3PreparedEffectSourceV1`。types / `computeM3PreparedEffectHandleDigestV1` 可从 `agent/core/index.ts` 具名导出；factory 不得上 barrel。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion,store,runtimeOwner}`。`prepare` `{schemaVersion,prepare,effectRef,idempotencyKey}` → `{status:"ok",handle}` 或 `{status:"error",code}`。handle 七 own-keys 见 §4；`handleDigest` 唯一算法见 §4。`inspect` 原样返回 011 `EffectCurrentLineageInspectionResultV1`。
- **稳定错误：** persist 四码 + inspect `EFFECT_INVALID|EFFECT_NOT_FOUND`。不发明 `PREPARED_EFFECT_SOURCE_*`。factory 非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-10-045` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-045",contractVersion:1,cases:[...]}` 驱动 shipped factory + Memory AtomicStore + 真实 persist/011。digest 复算不得只用生产 helper。后继 12-013 / 10-010 / 01-027。
- **版本：** `1`。改 handle 键、digest tag / preimage / branding / NUL、升 public/composition、或把 authorize/dispatch 拉进本页为 breaking。design revision `2` 关闭 digest/inspect/capture。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-prepared-effect-source.ts
packages/sdk/src/agent/core/domain/m3-prepared-effect.ts
packages/sdk/src/agent/core/ports/m3-prepared-effect.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-10/p0/m3-prepared-effect-source.test.ts
packages/sdk/test/fixtures/item-10/m3-prepared-effect-source.v1.json
docs/items/ITEM-10-hitl-effect-reconcile/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-009.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

`agent/core/index.ts` 只允许具名导出 types 与 `computeM3PreparedEffectHandleDigestV1`。禁止改 persist/011 公式、composition、Policy/Grant/Fence、`architecture.md`。禁止占用 `FX-ITEM-10-001`～`044`。禁止 `new Date`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-10-045",contractVersion:1,cases:[...]}`。至少：合法 prepare ok 且 handleDigest 独立重算；same key replay storeRevision 与 handleDigest 不变；extra prepare key `EFFECT_INVALID` persist=0；inspect original ref 返回 011 `{status:"ok",value}` 且 state prepared；absent `{status:"error",code:"EFFECT_NOT_FOUND"}`；factory extra throw `RUNTIME_OPTIONS_INVALID` persist=0；捕获后替换 store.get/commit 不改变结果；源码无 `authorize(` / `composition/` / `policy/` / `startAgentRunV1`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/m3-prepared-effect-source.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts packages/sdk/test/item-10/p0/get-effect-current-lineage.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

prepare 前无行。persist 失败写 0。response-loss：same key 走 persist replay 返同一 handleDigest。inspect 不 commit。

## 9. 开工顺序

24-015 accepted → 复核 003-C / 004-A / 011 → 本页冻结 CTR-071 → revision 1 Contract `REJECT 1/3/3` → revision 2 关闭 digest/inspect/capture → Contract re-review → 实现 adapter → focused + persist/011 回归 → review → `done`。当前 `ready/done/accepted`。
