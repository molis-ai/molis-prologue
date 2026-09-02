# WO-ITEM-12-013 M3 Policy evaluate-only source

> ITEM-12 唯一 composition-facing Policy decision source。把已验收 `evaluatePolicy` 与 `getCurrentHardDenyCorpus` 收成 `evaluate`。只签发决策 handle。不 mint PolicyReceipt、不 apply/assert Host lease、不写 `src/composition/**`、不 import `agent/**`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-12` / `ACT-ITEM-12-013` / `CTR-ITEM-12-035` / `BEH-ITEM-12-095` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | `WO-ITEM-24-015` 与 `WO-ITEM-10-009` accepted |
| 后继 | `WO-ITEM-10-010`、`WO-ITEM-13-012`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` evaluatePolicy + hard-deny catalog digest；vendor copy=`0` |

## 1. 功能与目标

内部调用方构造 `createM3PolicySourceV1`。`evaluate` leftover-pin 10-009 七键 prepared handle，再把 `approvalPolicy/capability/target/rules` 交给 `evaluatePolicy`，签发闭集决策 handle。`deny|ask|allow`（含 `HARD_DENY_MATCHED`）都是 ok handle。same closed input 纯函数 replay 同一 `handleDigest`。无 store、无 inspect、无 idempotency Map。

非目标：不签发 PolicyReceipt、不 `compileApplySandboxIntentV1`、不 Host sandbox lease、不 profile resolver、不 authorize/dispatch、不写 composition/public。12-005 整页保持 blocked。

## 2. 必要背景与系统边界

10-009 handle 只证明 prepared Effect 身份。本页 handle 不是 Host-private authority；10-010 重启后必须再 evaluate。hard-deny `contentDigest` 只进 digest preimage，不冒充 ACT-006-B Host classification。禁止 `policy → agent/**`（现有 `agent → policy` 边，反向即 SCC）。

## 3. 架构位置与调用链

```text
createM3PolicySourceV1({schemaVersion})
evaluate({schemaVersion,preparedHandle,approvalPolicy,capability,target,rules})
→ leftover-pin 10-009 七键 handle
→ evaluatePolicy({schemaVersion:1,approvalPolicy,capability,target,rules})
→ getCurrentHardDenyCorpus()  // digest preimage only
→ {status:"ok",handle} | {status:"error",code:"POLICY_INPUT_INVALID"}
```

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion`。`schemaVersion` `Object.is(...,1)`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error）。无 store / receiptPort / HostSandboxPort。

`evaluate` 返回 `Promise`。required 恰 `schemaVersion,preparedHandle,approvalPolicy,capability,target,rules`。extra/missing/accessor/symbol/non-1 schema → `POLICY_INPUT_INVALID`。永不 throw。ok 信封 own-keys 恰 `status,handle`；error 信封 own-keys 恰 `status,code`。`evaluatePolicy` 抛 `PolicyDomainError` 或非该错误 → `POLICY_INPUT_INVALID`。canonical encode 失败同码。deny/ask/allow 含 `HARD_DENY_MATCHED` 仍 ok。

`preparedHandle` leftover-pin（不 import `agent/**`，不重算 10-009 digest）：own keys 恰七键 `schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest`；`schemaVersion` `Object.is(...,1)`；`kind==="m3-prepared-effect"`；`state==="prepared"`；`inputHash` 与 `handleDigest` 匹配 `^sha256:[0-9a-f]{64}$`；`storeRevision` number、`Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`；`effectRef` own keys 恰 `kind,id,revision`，`kind==="effect"`，`id` 匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`，`revision` number、`Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`。失败 → `POLICY_INPUT_INVALID`。

`approvalPolicy/capability/target/rules` 原样交给 `evaluatePolicy`（002 闭集校验，本页不复制 matcher/fingerprint 公式）。

handle 九 own-keys 恰 `schemaVersion,kind,effectRef,inputHash,decision,reasonCode,hard,targetFingerprint,handleDigest`，recursively frozen，不 alias evaluator `winner`/rules/target。`schemaVersion=1`；`kind="m3-policy-decision"`。`effectRef` 三键 copy；`inputHash` 取 prepared handle；`decision/reasonCode/hard/targetFingerprint` 取 evaluatePolicy ok result。无 `state`、无 `storeRevision` own-key、无 `winner`。

`handleDigest` 唯一算法：

```text
limits = {maxDepth:8,maxNodes:4096,maxObjectProperties:32,maxArrayItems:64,maxStringUtf8Bytes:65536,maxCanonicalBytes:262144}
value = {
  schemaVersion: 1,
  kind: "m3-policy-decision",
  effectRef: {kind,id,revision},
  inputHash,
  preparedHandleDigest,          // 10-009 handle.handleDigest, not recomputed
  storeRevision,                 // 10-009 handle.storeRevision, digest-only
  decision, reasonCode, hard, targetFingerprint,
  evaluatorVersion: "policy-v1",
  hardDenyContentDigest
}
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits })
encoded.status !== "valid" → {status:"error", code:"POLICY_INPUT_INVALID"}
handleDigest = sha256Digest( UTF8("prologue-m3-policy-decision-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

limits 本地 freeze，禁止 `policy → agent/core`。独立 oracle 不得只用生产 helper，limits 在测试内字面复制。`hardDenyContentDigest` 取 `getCurrentHardDenyCorpus().contentDigest`。

## 5. Contract

### CTR-ITEM-12-035

- **Surface：** `packages/sdk/src/policy/core/application/m3-policy-source.ts#createM3PolicySourceV1`。types / digest 从 `policy/core/index.ts` 具名导出。不新增 `core/ports` 文件。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion}`。`evaluate` 六键 → `{status:"ok",handle}` 或 `{status:"error",code:"POLICY_INPUT_INVALID"}`。handle 九 own-keys 见 §4。preparedHandle leftover-pin 见 §4。无 inspect。
- **稳定错误：** `POLICY_INPUT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。不发明 `POLICY_SOURCE_*` / `POLICY_DENIED` / `SANDBOX_*` 作 evaluate 码。
- **Mock / 消费方：** focused `FX-ITEM-12-028` + 真实 `evaluatePolicy`。后继 10-010 / 13-012 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、receipt/lease/dispatch 进入本页为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/policy/core/application/m3-policy-source.ts
packages/sdk/src/policy/core/domain/m3-policy.ts
packages/sdk/src/policy/core/index.ts
packages/sdk/test/item-12/p0/m3-policy-source.test.ts
packages/sdk/test/fixtures/item-12/m3-policy-source.v1.json
docs/items/ITEM-12-policy-sandbox/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-013.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 evaluator/hard-deny 公式、Host Rust、12-005、008 receipt、009 snapshot、composition、`architecture.md`。禁止占用 `FX-ITEM-12-001`～`027`，尤其 `FX-ITEM-12-003`。禁止 `new Date`。禁止 `agent/` specifier。禁止 `issue(` / `apply(` / `authorize(`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-12-028",contractVersion:1,cases:[...]}`。至少：legal allow 且 digest 独立重算；same input replay digest 相等；`ask` + `never` → deny/`POLICY_APPROVAL_DISABLED` 仍 ok；hard-rule → deny/`HARD_DENY_MATCHED`/`hard=true` 仍 ok；extra evaluate key → `POLICY_INPUT_INVALID`；prepared `kind`/`state` mismatch → `POLICY_INPUT_INVALID`；factory extra throw；源码无 `composition/` / `authorize(` / `startAgentRunV1` / `agent/` / `issue(` / `apply(` / `host/` / `createPolicyReceiptService` / `compileApplySandboxIntentV1`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/m3-policy-source.test.ts packages/sdk/test/item-12/p0/policy-evaluator.test.ts packages/sdk/test/item-12/p0/hard-deny.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

无 durable 行。evaluate 失败不写 handle。same closed input 两次 digest 相等。本 handle 不能替代 Host receipt/lease；崩溃后 10-010 必须再 evaluate。

## 9. 开工顺序

24-015 + 10-009 accepted → 冻结 CTR-035 → Contract review → 实现 → focused + evaluator/hard-deny 回归 → review → `done`。当前 `ready/done/accepted`。
