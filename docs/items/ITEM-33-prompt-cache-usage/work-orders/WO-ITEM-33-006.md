# WO-ITEM-33-006 Application、dispatch fence与usage recovery conformance

| Field | Value |
|---|---|
| Action | `ACT-ITEM-33-006` |
| Requirement | `M-11` / P1 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| depends_on | WO-001～005；OWN-M11-01..08；ITEM03 WO-013；current ITEM04 settle |

## 1. 功能与目标

增加test-only cross-owner conformance，证明真实application顺序、proof/fence、live lease时机、durable restart recovery、UsageReceipt append→terminal bind完整闭环。不得新增ITEM33 application service或第二transaction owner。

## 2. 必要背景与系统边界

ITEM06 WO006已`done`，current actual surface是`AttachmentReceipt`、`AttachmentUseLease`、`resolveUseLease`；本WO不再等待ITEM06设计或source。Attachment seam剩余唯一阻塞是ITEM03尚未交付消费current ITEM06 verifier的Attempt projection；ITEM04的durable dispatch/observation与settle是后续独立owner seam。

本WO仍同时等待唯一Model Effect、same-Effect Policy、capability/Context/prefix、WO013/additive/settle等owner integration seams；因此整体继续blocked。

Non-goals：production source、owner store/adapter/public修改、network/Host security claim、cache-specific recovery ledger、automatic retry/failover。

## 3. 架构位置与调用链

```text
preference/module
→ exact resolution + one Model Effect
→ same-Effect base egress/risk Policy/Approval
→ capability/retention
→ same-Effect cache-control Policy/Approval
→ Context + serialized prefix
→ ITEM33 applied/non-applied proof
→ ITEM06 resolveUseLease (only now)
→ ITEM03/04 fence verifies Attempt/effect/proof/AttachmentReceipt/AttachmentUseLease
→ durable dispatch binding
→ dispatch/final observation
→ durable observation binding
→ owner verifier → ITEM33 usage
→ ITEM03 base proposal + M-11 safe additive
→ WO013 appendOnce
→ ITEM04 terminal bind
```

Disabled复用base fence；cache-specific calls为0。Stage unavailable/awaiting/denied/invalid后later calls=0。Applied与best-effort-not-applied都必须过fence；reason proof按capability/serializer/Policy owner唯一。

## 4. 技术逻辑

### Unique Effect / lease / durable rules

- 整条链只有一个ITEM10 Model Effect、一个effectRef/revision；Approval与Pending复用同Effect。禁止ITEM33 Effect/Pending或cache child-effect。
- ITEM06 live lease在final decision后、fence紧前取得；不进入semantic/UsageReceipt/durable binding，restart不恢复。
- Fence核对current Attempt revision、Effect revision、decision proof、`AttachmentReceipt`与`AttachmentUseLease` current relation；detach/replace loser dispatch=0。
- Post-dispatch normalization只用ITEM03/04 durable verified binding，lease verifier calls=0。

### Crash / recovery schedule

| Cut | Required result |
|---|---|
| before lease | no dispatch；fresh resolution/lease on restart |
| lease issued, before fence | old lease discarded；no dispatch；fresh lease |
| fence committed, before executor | `reconciliation_required`；no auto replay/fallback/warm |
| dispatch unknown, no observation binding | reconcile；usage append/settle=0 |
| observation binding committed, before normalize | restart owner-verifies binding then pure normalize；lease calls=0 |
| normalized, before proposal/append | deterministic recompute from durable bindings |
| append committed, before terminal bind | WO013 durable orphan invisible；same-key continue bind |
| bind response lost | inspect ITEM04 winner；no second append/late attach |

Retry/failover必须new Attempt + fresh Model Effect proof/policy/context/prefix/lease/control。只有owner exact predecessor projection才调用WO004；no-link skip，foreign/nonlinked fail closed。

## 5. Contract

本WO实现`CTR-ITEM-33-006` test-only surface；输入/输出、owner exact failures/reconciliation、owner TestKit consumer与protocol version遵循Item contract第2/5/8节。

## 6. 行为与边界

Ready后唯一可写：

- `packages/sdk/test/item-33/application.test.ts`
- `packages/sdk/test/item-33/fixtures/application-v1.ts`

Deny：`packages/sdk/src/**`、owner tests/docs/fixtures、application monkey patch、second Store/ref/receipt、public/package、extra artifacts。

Blocked gate：2路径必须absent。Ready gate：2路径全存在；所有owner actual sources/tests done；diff无allowlist外产品路径。

## 7. 验收

### Closed fixtures

只用`family:"application"`，operation=`resolve_dispatch | recover_usage | append_bind`，closed literal schedule/call counters/expected snapshots。

- Exact cases：`PC33-006-C001..C048`（48）。
- Exact mutants：`PC33-006-M001..M028`（28）。
- Required BEH map：exact subset 001..044；本WO整体必须覆盖44个行为。
- Cases至少覆盖全stage branches、applied/non-applied fences、same/wrong effect revision、current/stale ITEM06 lease、八crash cuts、same/different idempotency key、append/bind competitors、retry/predecessor paths。
- Mutants至少：second Model Effect/Pending、capability before base、later calls after unavailable/pending、non-applied no proof、lease before final decision、old lease after restart、fence skipsreason proof、dispatch before fence、unknown auto replay、observation without dispatch binding、restart requires lease、terminal before append、orphan public、late attach、second receipt、winner overwrite、foreign predecessor、old control reuse、base cache error coupling、raw receipt verifier bypass。

Expected call order/count、state、owner winner与digest为literal；不能调用candidate pipeline生成expected。

### 验收矩阵

| Kind | Required evidence |
|---|---|
| 正向 | one Effect；base-first；full applied/non-applied fence；append→bind |
| 负向 | all unavailable/awaiting/denied later calls=0；stale/corrupt/wrong relation fail closed |
| 边界 | disabled、four reasons、automatic observation、reported0/unknown、same semantic/new Attempt |
| 恢复 | 八个crash cuts、response loss、orphan invisibility、durable normalize without lease |
| 并发 | detach/fence winner、appendOnce competitor、terminal competitor、parallel Attempts isolation |
| 安全 | no raw prompt/secret/path/live lease/internal digest in durable/public/error |

## 8. 失败与恢复

八个cut严格按上表；任何owner winner/transaction drift使WO回blocked，不monkey patch或引入second receipt/store。Cache-only invalid不反转valid base terminal。

### Direct argv（ready时回签所有owner commands）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/fixtures/application-v1.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/application.test.ts
node scripts/check-architecture.mjs
```

转ready前追加OWN-M11-01..08、WO013、ITEM04 settle及current ITEM06 focused tests的literal argv；不得使用wrapper/placeholder。当前blocked不声称这些commands通过。

## 9. 开工顺序

WO001～005 + OWN-M11-01..08 + WO013/settle done → 回签all owner actual argv → conditional gate → 2-file integration验证。

### Definition of Done

2-file test-only diff；48 cases/28 mutants/BEH001..044 coverage全绿；ITEM06 exact names和pre-dispatch-only语义通过；restart只读durable binding；owner focused/strict TS/Vitest/architecture全绿。Handoff call matrix/crash results给WO007/008。
