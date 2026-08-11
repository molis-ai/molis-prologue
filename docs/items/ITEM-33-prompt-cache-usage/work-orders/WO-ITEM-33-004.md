# WO-ITEM-33-004 Pure stable-semantic invalidation classifier

> 本文件是 `ACT-ITEM-33-004` 的唯一技术任务书。Invalidation 是 previous/current owner facts 的 pure classification，不是第二持久化 lifecycle。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-33` / `ACT-ITEM-33-004` |
| 主题 | stable semantic fingerprints → current/stale + ranked causes；Attempt proof remains non-reusable |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1` |
| Requirement | `M-11` compaction/model/prefix drift invalidation |
| ITEM-33 predecessor | `WO-ITEM-33-001`、`WO-ITEM-33-002` done |

## 当前结论

Current ITEM-11/03/12 没有可比较的 cache facts/prefix/policy receipts，WO-001/002 也无 source。旧设计若建立 lineage generation、CAS/Clock/explicit clear，会复制 ITEM-04/02 owner 且对 Provider remote cache 作无根据承诺。本 revision 明确删除全部第二 lifecycle。

| Blocker | Owner | Exact unlock |
|---|---|---|
| Invocation/Attempt-proof / semantic-fingerprint source 缺失 | WO-001 | current source/tests + direct gates green |
| Control source 缺失 | WO-002 | current source/tests + direct gates green |
| Context/compaction/system-tooling stable components 缺失 | ITEM-11 | owner WO done；Operation-scoped semantic facts与current-Attempt selector proof分离，source/tests green |
| Model/messages/tools/serialized-prefix/adapter stable components 缺失 | ITEM-03 | owner WOs done；model/descriptor/implementation/prefix/breakpoint semantic fingerprints与proof分离，source/tests green |
| Capability/application-mode/retention descriptor facts 缺失 | ITEM-03 | owner WO done；application mode、retention duration/refresh、descriptor digest/version source/tests green |
| Effective application/retention Policy receipt 缺失 | ITEM-12 | owner WO done；explicit-only与selected profile semantics/duration/refresh逐字段授权，source/tests green |
| Explicit-prior-binding predecessor seam 缺失 | ITEM-03 | owner WO done；signed exact predecessor export/ref；foreign/nonlinked/session-wide lookup rejected，no-link skip tests green |
| Retry/failover predecessor linkage 缺失 | ITEM-04 | owner WO done；exact previous/current Attempt binding relation与foreign/nonlinked tests green |

解锁前，**current implementation write allowlist = `∅`**。

## 1. 功能与目标

交付 pure `classifyPromptCacheInvalidation(exactPredecessor,previous,current)`：

- 只接受 ITEM-03/04 owner 已验证的 exact predecessor relation；不自行选择 previous；
- 验证两个 `PromptCacheSemanticFingerprintV1` 的 closed stable facts；
- per-Attempt invocation/proof/ref/digest/runtime attachment identity从输入type排除；
- component exact 相同 → `status=current`；
- component drift → `status=stale` + fixed-rank unique causes；
- same input deterministic decision bytes/digest，no state/I/O；
- same semantic / different Attempt fixture 必须current；old control无论semantic current/stale都不能复制给new Attempt，new Attempt仍由WO-002用current proof重建。

用户结果：compaction、context、tooling、messages/tools、model/adapter、capability、Policy 或 serialized prefix 变化有可解释 stale 原因，但 SDK 不声称删除了远端 cache。

Mode relation：disabled与`best_effort_not_applied`都没有applied binding，不进入remote prefix-control invalidation；best-effort/required applied共用本classifier。每个新Attempt无论semantic current/stale都重建proof/control，上一Attempt的not-applied reason也不能作为authorization复用。

非目标：lineage record/generation、explicit clear、Clock、CAS/lease/idempotency、repository/event、remote eviction、Attempt/Usage mutation。

## 2. 必要背景与系统边界

Provider 以 exact serialized prefix 决定复用；Runtime 只需确保 new Attempt 不复用 old control并解释owner-linked semantic drift。Previous selection只能来自ITEM-03 explicit prior binding或ITEM-04 retry/failover linkage；latest/session-wide/相似prefix lookup会把foreign call误连成lineage，必须禁止。持久化“cache lineage”没有必要，也会产生第二 current truth。

Cause owner mapping：

| Cause | Compared owner facts |
|---|---|
| `context_compacted` | ITEM-11 stable compaction semantic digest changed |
| `context_changed` | Context content semantic fingerprint changed without/alongside compaction |
| `system_tooling_changed` | stable system-tooling fingerprint changed |
| `canonical_messages_changed` | ITEM-03 canonicalMessagesDigest changed |
| `canonical_tools_changed` | ITEM-03 canonicalToolsDigest changed |
| `model_changed` | exact model fingerprint changed |
| `adapter_changed` | adapter descriptor/implementation semantic fingerprint changed |
| `capability_changed` | descriptor capabilityDigest or effective application mode changed |
| `retention_policy_changed` | effective retention semantics/duration/refresh / Policy decision fingerprint changed |
| `serialized_prefix_changed` | serializedPrefix content digest / breakpoint semantic digest changed |

Multiple causes are preserved in fixed table order, not lexical/input order。Raw text/bytes never compared。

## 3. 架构位置与调用链

```text
ITEM-03/04 owner exact predecessor link (optional diagnostic gate)
  → linked previous stable semantic fingerprint
current ITEM-11/03/12 stable facts → WO-002 current semantic fingerprint
  → ITEM-33 classifyPromptCacheInvalidation [THIS WO; pure]
       current | stale(causes)

Before dispatch fence:
  coordinator re-reads current receipt digests
  mismatch → BINDING_STALE; rebuild same undispatched Attempt

After fence:
  old Attempt immutable; future Attempt always builds fresh current proof/control
```

Classifier output 不是 receipt、authorization 或 storage mutation，也不送 Provider。

“optional diagnostic gate”表示整个 classifier invocation 可省略，不表示 `previous` property 可缺失。Initial Attempt或跨 Operation 根本没有 owner-signed exact predecessor ref 时，coordinator跳过classifier并直接用current receipts/prefix调WO-002；已提供却foreign/nonlinked/corrupt的relation必须fail closed，不能伪装成absence。不得伪造empty fingerprint、source digest、generation或synthetic `current` decision。Future cross-call continuous diagnostics必须由ITEM-03 explicit-prior-binding或ITEM-04 retry/failover owner先签exact predecessor ref；ITEM-11只供semantic facts，本WO不建lineage seam。

## 4. 技术逻辑

### 4.1 Target input

```ts
type ClassifyPromptCacheInvalidationInputV1 = Readonly<{
  exactPredecessor: Item03Or04OwnedExactPredecessorLinkV1;
  previous: PromptCacheSemanticFingerprintV1;
  current: PromptCacheSemanticFingerprintV1;
}>;
```

`Item03Or04OwnedExactPredecessorLinkV1` 是等待 external owner 冻结 exact export 名称/shape 的设计标签，不是 ITEM-33 可本地声明或伪造的 type；source 未闭合前本 WO 保持blocked。Relation可含owner refs但只gate pair selection，不进入semantic comparison/decision digest。两个fingerprint本身没有Attempt/session/ref/runtime invocation/attachment fields。Integration fixture另行提供owner-linked two bindings，证明different Attempt/invocation proofs + equal semantic fingerprints→current，同时old control在new fence因Attempt proof mismatch被拒绝。

### 4.2 Algorithm / precedence

1. 先验证 exact predecessor relation来自accepted ITEM-03/04 owner seam并精确链接previous/current；foreign/nonlinked/caller-constructed relation在读semantic fields前拒绝。
2. CTR-001 validate/copy both semantic fingerprints；check schema/protocol comparability。
3. Build booleans in fixed cause rank。One component 可触发多个真实 causes（例如 new compaction 也改变 context/prefix），不得只保留 first。
4. Cause dedupe，保持 fixed rank，max count=10。
5. No causes → current；otherwise stale。Decision digest绑定canonical semantic comparison，不包含predecessor relation/Attempt/proof/receipt/attachment或public data。
6. Attempt identity不存在于semantic fingerprints；integration仍必须拒绝跨Attempt control reuse。
7. Classifier不做latest/session-wide/predecessor lookup，也不采Clock/random、不持有Map state、不调用CAS/repository/network；current receipt re-read仍由dispatch-fence owner负责。

### 4.3 Race semantics

Pure classifier 不解决 race；WO-006/ITEM-03/04 dispatch fence owner 在 commit 前 exact 重查 current receipt digests。Pre-fence mismatch 可 refresh；post-fence 不回写。Dispatch unknown 仍 reconcile，不因 stale 自动 retry/failover。

## 5. Contract

### CTR-ITEM-33-004

**Surface：** `classifyPromptCacheInvalidation(input): PromptCacheInvalidationDecisionV1`，pure sync、no callback/signal/I/O。

**输入 / 输出：** Accepted owner exact predecessor relation + two closed stable semantic fingerprints → fresh frozen current/stale decision，stale causes fixed-rank unique，canonical decision digest internal-only；no-link skips at coordinator。

**稳定错误：** internal malformed/non-comparable=`PROMPT_CACHE_INPUT_INVALID`；pre-fence application use of stale current proof可用internal `PROMPT_CACHE_BINDING_STALE`，但classifier本身返回decision而非throw，且不扩public error union。

**Mock / 消费方：** Production/reducer TestKit same function；WO-006 uses it for pre-fence diagnosis，App 最多消费 safe cause enum via owner projection。

**版本：** decision/cause rank `1`。Component ownership、cause mapping/order 或 old-control reuse semantics 变化 breaking。

## 6. 行为与边界

闭合 `BEH-ITEM-33-011`～`014`、`025`～`031`、`038`～`041`。

### Conditional implementation allowlist

- `packages/sdk/src/prompt-cache/domain/invalidation.ts`
- `packages/sdk/test/item-33/invalidation.test.ts`
- `packages/sdk/test/item-33/fixtures/invalidation-v1.ts`

### Denylist

- ITEM-02/03/04/11/12 source/tests/docs、storage/repository/Clock/CAS/lease/journal/event；
- Provider native/raw/network/delete/warm、Attempt/Usage write、public API/package；
- package/lock/config/API Report/repository scripts/other Item/`node_modules/**`；
- generation/explicit clear/idempotency/latest lookup/Map/lock、raw text/bytes compare；
- temporary/generated 或旧治理产物。

## 7. 验收

`FX-ITEM-33-004` 转 ready 时确认 literal owner-linked semantic-fingerprint pairs、same-semantic/different-Attempt binding integration pairs、foreign/nonlinked/no-link routing、expected cause lists/digests、closed case IDs 与 mutants。Expected cause computation 是 independent explicit comparison，不调用 production classifier。

| 类别 | Required cases |
|---|---|
| 正向 | equal semantic fingerprints→current；integration pair same semantics/different Attempt→current + old control rejected；each individual cause；all causes combined exact fixed order/dedupe |
| 负向 | foreign/nonlinked/caller-constructed predecessor rejected before compare；session-wide/latest selection forbidden；schema/protocol invalid；semantic fields加入Attempt/session/ref/receipt/invocation/use-lease/runtime attachment/caller raw/time；no I/O |
| 边界 | cause count0/1/10；all digest/ref/version bounds；same component repeated still onecause |
| 恢复 | invalid/foreign pair 后 fresh owner-linked valid deterministic；cross-Operation no-link skip + current prefix/fresh control；fresh process same decision；no state poisoning |
| 并发 | pre-fence two receipt snapshots; fence-first vs drift-first orchestration projections；classifier itself order-independent |
| 安全 | decision/public diagnostic无raw/provider internal refs/version/digests；semantic input schema excludesAttempt proof/receipt/attachment identity；old Attempt/Usage unchanged |

Mutants 至少：latest/session-wide previous picker、accept foreign/nonlinked predecessor、no-link伪current、Attempt/receipt/invocation/use-lease difference→stale、equal semantics允许old control reuse、cause lexical sort、first-cause-only、ignore compaction/model/Policy/capability/application mode/retention duration-refresh/breakpoint semantic、raw text compare、persist generation、explicit clear、remote delete、auto retry。

### Direct argv（repo root）

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/invalidation.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/control.ts packages/sdk/src/prompt-cache/domain/invalidation.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/fixtures/invalidation-v1.ts
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

## 8. 失败与恢复

- Pure invalid input/decision 不改变任何 durable/remote state；next call independent。
- Receipt drift before fence 由 WO-006 重读 current sources；classifier 不做 retry loop。
- Fence 后/unknown dispatch 不重算后自动 network；ITEM-03/04 reconcile owns recovery。
- No repository means no commit response-loss problem；historical usage/Attempts remain immutable。
- Foreign/nonlinked previous never reaches semantic compare且provided-invalid relation fail closed；跨Operation无exact predecessor才直接skip，用current prefix/facts产生fresh Provider request/proof/control，且不远端delete。
- Owner component fields 变化时停止并修订 Contract/fixture，不以 generic digest 吞掉 cause semantics。

## 9. 开工顺序

1. WO-001/002、external fact receipt WOs与ITEM-03/04 exact predecessor producer/selection owner WOs done；复读current source/tests并跑owner gates。
2. 核对three-file allowlist、component mapping/cause rank、fixture cases/mutants/argv；review后design→ready。
3. Write authority/predecessors 闭合后 execution→ready；实现 pure classifier，跑 focused/strict/architecture/regressions。
4. DoD：all components/causes/order/race projections exact，no state/I/O/clear/remote claim/unrelated diff。
5. Handoff 给 WO-006/007 exact exports/relations、fixture cases与实际commands；不修改upstream/application/public/package。
