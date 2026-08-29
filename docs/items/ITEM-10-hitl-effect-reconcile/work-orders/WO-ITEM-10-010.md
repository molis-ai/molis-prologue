# WO-ITEM-10-010 M3 authorized Effect source

> ITEM-10 唯一 composition-facing authorize-by-policy source。把已验收 `persistPreparedEffectAuthorizeByPolicyV1` 收成 `authorize`。只到 authorized handle。不 mint Grant/Fence/PolicyReceipt，不 begin-dispatch/settle/reconcile，不写 `src/composition/**`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-10` / `ACT-ITEM-10-010` / `CTR-ITEM-10-072` / `BEH-ITEM-10-012` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | `WO-ITEM-10-009`、`WO-ITEM-12-013`、`WO-ITEM-16-013` accepted |
| 后继 | `WO-ITEM-13-012`、`WO-ITEM-14-013`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` 004-J persist authorize；vendor copy=`0` |

## 1. 功能与目标

内部调用方构造 `createM3AuthorizedEffectSourceV1`，注入 AtomicStore 与 OwnerScope。`authorize` leftover-pin 12-013 九键 allow handle，引用 caller `policyReceiptRef`，再 `persistPreparedEffectAuthorizeByPolicyV1` 落盘 authorized 行并签发 handle。same key + same receipt replay 走 persist 既有路径。

非目标：不 mint PolicyReceipt/Grant/Fence，不 begin-dispatch/settle/reconcile，不 leftover-pin 16-013 checkpoint，不 `evaluatePolicy`，不写 composition/public。16-013 是 DAG 邻接，不是本页输入。

## 2. 必要背景与系统边界

12-013 handle 不是 Host authority。本页 leftover-pin 只作 admission gate（`decision==="allow"`），不把 `handleDigest` 当 receipt。`policyReceiptRef` 是 caller 引用，由 01-027 日后 mint 真 Host receipt。重启后 caller 必须再跑 12-013，再进本页。不 import `policy/**`。

## 3. 架构位置与调用链

```text
createM3AuthorizedEffectSourceV1({schemaVersion,store,runtimeOwner})
→ 捕获 store.get/commit 与 owner
authorize({schemaVersion,policyHandle,policyReceiptRef,idempotencyKey})
→ leftover-pin 12-013 九键；decision 必须 allow
→ persistPreparedEffectAuthorizeByPolicyV1({store,runtimeOwner,command:{kind:"authorize-by-policy",effectRef,policyReceiptRef},idempotencyKey})
→ handle
```

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion,store,runtimeOwner`。`schemaVersion` `Object.is(...,1)`。捕获 `get`/`commit` `Reflect.apply` 原 receiver；frozen owner `{appId,ownerSubjectId}`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error），persist=0。捕获后替换 raw store 方法不得改变结果。adapter 源码不得直接调用 `AtomicStorePort.commit`。

`authorize` required 恰 `schemaVersion,policyHandle,policyReceiptRef,idempotencyKey`。extra/missing/accessor/non-1 schema → `EFFECT_INVALID` persist=0。永不 throw。

`policyHandle` leftover-pin（不 import `policy/**`，不重算 12-013 digest）：own keys 恰 `schemaVersion,kind,effectRef,inputHash,decision,reasonCode,hard,targetFingerprint,handleDigest`；`schemaVersion` `Object.is(...,1)`；`kind==="m3-policy-decision"`；`decision==="allow"`；`hard` boolean；`inputHash`/`targetFingerprint`/`handleDigest` 匹配 `^sha256:[0-9a-f]{64}$`；`effectRef` own keys 恰 `kind,id,revision`，`kind==="effect"`，`id` 匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`，`revision` `Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`。失败或非 allow → `EFFECT_INVALID` persist=0。

`policyReceiptRef` leftover-pin：own keys 恰 `kind,id,revision`；`kind==="policy-receipt"`；id/revision 同上界。`idempotencyKey` identity string：禁止 NUL，UTF-8 `1..256`。

persist 六码原样。ok 时必须 `record.state==="authorized"` 且 `authorizationSource==="policy"`，否则 `EFFECT_INVALID`。

handle 七 own-keys 恰 `schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest`；`kind="m3-authorized-effect"`；`state="authorized"`。`effectRef`/`inputHash`/`storeRevision` 只取 persist ok value。`policyReceiptRef` 只进 digest，不是 handle own-key。

`handleDigest` 唯一算法：

```text
limits = RESOLUTION_RECEIPT_FINGERPRINT_LIMITS
value = {
  schemaVersion: 1,
  kind: "m3-authorized-effect",
  effectRef: {kind,id,revision},
  inputHash,
  storeRevision,
  authorizationSource: "policy",
  policyReceiptRef: {kind,id,revision},
  idempotencyKey
}
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits })
encoded.status !== "valid" → {status:"error", code:"EFFECT_INVALID"}
handleDigest = sha256Digest( UTF8("prologue-m3-authorized-effect-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

独立 oracle 不得只用生产 helper。limits 用已有 `RESOLUTION_RECEIPT_FINGERPRINT_LIMITS`（本模块 domain，非 `policy → agent`）。

## 5. Contract

### CTR-ITEM-10-072

- **Surface：** `packages/sdk/src/agent/adapters/m3-authorized-effect-source.ts#createM3AuthorizedEffectSourceV1`。types / digest 从 `agent/core/index.ts` 具名导出；factory 不得上 barrel。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion,store,runtimeOwner}`。`authorize` `{schemaVersion,policyHandle,policyReceiptRef,idempotencyKey}` → `{status:"ok",handle}` 或 persist 错误码。handle 七 own-keys 见 §4。无 inspect。
- **稳定错误：** persist 六码。leftover-pin/extra → `EFFECT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。不发明 `AUTHORIZED_EFFECT_SOURCE_*` / `POLICY_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-10-046` + Memory AtomicStore + 真实 persist authorize。后继 13-012 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、dispatch/receipt mint 进入本页为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-authorized-effect-source.ts
packages/sdk/src/agent/core/domain/m3-authorized-effect.ts
packages/sdk/src/agent/core/ports/m3-authorized-effect.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-10/p0/m3-authorized-effect-source.test.ts
packages/sdk/test/fixtures/item-10/m3-authorized-effect-source.v1.json
docs/items/ITEM-10-hitl-effect-reconcile/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-010.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 004-J persist 公式、12-013、16-013、Host Rust、composition、`architecture.md`。禁止占用 `FX-ITEM-10-001`～`045`。禁止 `new Date`。禁止 `policy/` / `composition/` / `host/` / `startAgentRunV1` / `createPolicyReceiptService` / `persistEffectBeginDispatch` / `issue(`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-10-046",contractVersion:1,cases:[...]}`。至少：allow leftover-pin + citation receipt ok 且 digest 独立重算；same key + same receipt replay storeRevision/handleDigest 不变且 extra commit=0；extra-key persist=0；`decision:"ask"|"deny"` persist=0；`policyHandle.kind` mismatch persist=0；absent `EFFECT_NOT_FOUND`；factory extra throw；post-factory store replacement no-op；源码无 `policy/` / `composition/` / `startAgentRunV1` / `createPolicyReceiptService` / `persistEffectBeginDispatch`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/m3-authorized-effect-source.test.ts packages/sdk/test/item-10/p0/persist-effect-authorize.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

authorize 前必须已有 prepared 行。persist 失败写 0。response-loss：same key same receipt persist replay 同一 handleDigest。本 handle 不能替代 Host receipt；崩溃后 caller 再 evaluate 再 authorize。

## 9. 开工顺序

10-009 + 12-013 + 16-013 accepted → 冻结 CTR-072 → Contract review → 实现 → focused + 004-J 回归 → review → `done`。当前 `ready/done/accepted`。
