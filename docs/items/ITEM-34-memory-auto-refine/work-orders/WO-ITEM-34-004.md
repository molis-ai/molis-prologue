# WO-ITEM-34-004 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-004</code> |
| 主题 | authorized source materialization、typed extraction、pre-persist policy / content scan 与 ITEM-19 candidate preparation |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-A</code> |

## 当前结论

**不可开始开发。** 当前没有一条已由各 owner 完成并冻结的链路能把 ITEM-34 的 owner-derived candidate input 交给 ITEM-19 candidate writer：现有 <code>prepareExtraction</code>只接受 source / policy / target。ITEM-04 authorized snapshot/pending ResultResource、ITEM-05 ProductFunction、ITEM-12 memory-draft policy target 与 ITEM-24 memory-draft content scan 的目标 owner WOs 也未完成；不能先写 candidate 再补 scan。

| Gap | 唯一 owner | 最小修订 | Unlock |
|---|---|---|---|
| source snapshot / bounded reader / pending material Port | ITEM-04 | public request→authorized snapshot；签发Operation/Attempt/access/media/bytes/deadline-bound repeatable strict-UTF-8 capability，zero-byte拒绝、same capability inspect+ordinal-0 replay；draft→private encrypted ResultResource；按bindingDigest exact-get；prepared CAS winner必须把disposition identity、command fingerprint与完整recovered staging binding交给reserve/replay。ITEM-04只返回不含ITEM-34 release fingerprint的pure owner reservation proof，再release/inspect | owner WO done；current Contract/source/tests与direct commands通过，partial/foreign binding、owner proof extra release fingerprint、loser-before-Effect与crash replay通过 |
| typed extractor invocation | ITEM-05（调用）/ITEM-03（provider） | current ProductFunctionResult additive projection：parent refinement Operation、ProductFunction 自身 Operation/Attempt、parentLinkageDigest、function/input-output Contracts/prepared/result/validation facts；finite proposals仅四字段且 manual-only | owner WO done；current Contract/source/test revision + direct commands pass |
| pre-persist policy target | ITEM-12 | memory-candidate-draft PolicyTarget + exact allow / ask / deny receipt；hard deny / unavailable fail closed | owner WO done；current Contract/source/fixtures与direct commands通过 |
| pre-persist content scan | ITEM-24 | SecretScanner target additive memory-draft binding；ITEM-24 唯一拥有 secret / private-path / instruction-injection finding classes | owner WO done；receipt/ruleset/fixtures与direct commands通过 |
| refinement-only candidate preparation application seam | ITEM-19 | additive <code>prepareRefinementCandidate(route="memory_refinement_v1")</code>与closed receipt；input/receipt绑定policyRef、preparedAt/expiresAt+Clock、staging、Operation/Attempt/Effect、anchors与authority；generic consent入口必须拒绝此route | owner WO done；payload/receipt/idempotency/error/negative tests与direct commands通过 |
| predecessors | WO-001～003 | codecs/policy/orchestration | predecessor WOs done；exact imports/preimages与direct commands通过 |

## 1. 功能与目标

### 用户结果

一个 explicit / manual 或 auto refinement Operation 只读取 ITEM-04 authorized source snapshot；extractor 只返回 untrusted draft。ITEM-34 从 frozen policy / source 派生 provenance、scope、retention、refs 与 target，并在任何 ITEM-19 candidate persistence 前完成 ITEM-12 policy evaluation 与 ITEM-24 content scan。提炼失败、越界、hard deny、scan block / unavailable 或 source drift 时 candidate / Memory write=0。

### Exact application API

~~~ts
interface MemoryRefinementCandidatePipeline {
  extractAndPrepare(input: {
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    policy: MemoryRefinementPolicy;
    sourceSet: MemoryRefinementSourceSet;
    targetScope: MemoryScope;
    preparedAt: string;
    clockReceiptRef: ExactRef<"clock-receipt">;
    deadlineAt: string;
    abortSignal?: AbortSignal;
  }): Promise<Readonly<{
    candidatePreparationSnapshot: Readonly<{
      operationAggregateRevision: number;
      extensionRevision: number;
      extensionPayloadDigest: Sha256Digest;
      state: MemoryRefinementCandidatePreparationExtensionState;
    }>;
    extractorOutputDigest: Sha256Digest;
    stagedDispositions: readonly MemoryRefinementStagedDispositionRecord[];
    reconciliationTargets:
      readonly Extract<MemoryRefinementReconciliationTarget, { kind: "draft_cleanup" }>[];
  }>>;
}
~~~

Consumes source/resource/extractor/policy/scan/ITEM-19 Ports exactly。本WO同时生产candidate-checkpoint stage与唯一<code>MemoryRefinementStagedDispositionCoordinator</code>。每个external call前由WO-003 generic aggregate CAS保存checkpoint；只有winner stage/scan/prepare。Coordinator只接受committed aggregate cleanup seed；winner/restart create/replay prepared，prepared winner带full staging binding reserve Effect。ITEM-04返回pure proof；ITEM-34验证后派生effectBinding，requestRelease/inspect携完整binding+subject/reason/handoff。WO-005/006只注入coordinator，无deep import/第二repo/composite gate。

### 非目标

不做 dedupe、promotion、confirmation、trigger、public；不读 raw transcript database；不创建 provider request / credential；不持 candidate repository 或 content body；不把 compaction summary 当 instruction；不生成第二 policy / safety decision receipt。

## 2. 必要背景与系统边界

Source input 只能是 ITEM-04 owner-issued 已授权 snapshot；ITEM-34 的 sourceSet 只是 canonical bounded projection / digest，不签发或替代 authorization / snapshot receipt：

- session_range exact sessionRef + EventCursor range + reliablePrefixDigest + <code>bigint</code> byteLength + session-event JSON / UTF-8 + snapshot receipt；
- result_resource exact ref + contentDigest + <code>bigint</code> byteLength + closed textual media / UTF-8 + access receipt。

每个canonical snapshot必须先由ITEM-04 <code>issueReadCapability</code>签发repeatable <code>MemoryRefinementAuthorizedUtf8ReadCapability</code>，再经<code>readUtf8</code>读取chunks。Declared bytes必须为1..ceiling；zero bytes在issuance稳定<code>MEMORY_REFINEMENT_SOURCE_EMPTY</code>且read/extractor/stage/candidate=0。Capability绑定当前Operation/Attempt、snapshot/access receipt、material ref、closed media/encoding、declared/max bytes、deadline/expiry与fingerprint；chunks必须0-based连续、每块1..65,536 bytes、总数1..1024、final仅末块一次。相同usable capability每次必须从ordinal 0返回byte-identical sequence；partial stream永不持久化/拼接，abort/response loss/crash后丢弃buffer，先<code>inspectUtf8Read</code>，usable才完整重放，expired/revoked fail closed。拼接bytes/digest必须同时匹配snapshot与capability。ITEM-34不得deep import source store。

Stage前先以generic transition写body-free<code>draft_intent</code>，含ordinal/proposal/content hash+bytes、Operation/Attempt/stage Effect、expiry、request fingerprint/key；CAS winner才stage。Response loss只消费ITEM-04 <code>inspectStageByRequest</code>：found→staged；authoritative not_staged仅原body仍可用时same-key stage，否则rejected_not_staged且cleanup=0；unknown→draft_stage target。Staged后依次CAS checking_policy（ITEM-12 fp/key）→winner call/replay→policy_checked→checking_scan（ITEM-24 fp/key）→winner call/replay→authorized/rejected。Preparing CAS winner才ITEM-19 prepare；closed inspect found先bind prepared，not_dispatched才可terminal，unknown→candidate_preparation target。最多64 tuples，logical revision=extension revision，全部terminal后按prepared/rejected_staged/rejected_not_staged tuple finalize candidateSetDigest。任何staged exit先aggregate business outcome+cleanup seed；CAS loser coordinator/Effect=0。Winner/restart从seed create/replay prepared；prepared winner验证full binding后reserve pure proof，ITEM-34派生effectBinding并调用requestRelease。Known settled后generic transition移除seed；unknown让record/seed/progress/core同target。WO-004是唯一coordinator。

Extractor modes：

1. rules：policy 内嵌 bounded closed ruleset definition/fingerprint；source 必须 text/plain UTF-8；按 source→line→rule 顺序 byte-exact；无 provider / second ruleset owner；
2. product_function：exact functionRef/fingerprint + input/output Contract refs/fingerprints，通过 ITEM-05 调用；provider/credential/usage 属于 ITEM-03/05；target amendment 必须把 parent refinement Operation 与 ProductFunction 自身 Operation/Attempt 分开，并提供 owner-issued parentLinkageDigest。当前 ITEM-05 result 尚无该 projection，因此不是现有 receipt。

两者输出相同 <code>ExtractedMemoryProposalDraft</code> Contract，且只含 content、kind、confidence、source ordinals。model / function output 不包含 proposalId、candidate / Memory ref、scope、retention、provenance、validation / approval / consent、owner authority 或 policy / scan receipt。

## 3. 架构位置与调用链

~~~text
WO-003 Operation/Attempt + exact policy/sourceSet
  -> ITEM-04 issue bounded UTF-8 capability for each source (FIFO)
  -> reject zero bytes; ITEM-04 readUtf8 chunks from ordinal 0
     (on interruption: discard buffer -> inspect -> same-capability full replay)
  -> rules OR ITEM-05 ProductFunction extractor
  -> closed parse every draft; validate outputDigest/count/bounds
  -> per proposal generic CAS draft_intent (body-free); winner stages ITEM-04 resource
  -> generic CAS staged -> checking_policy winner ITEM-12 -> policy_checked
  -> checking_scan winner ITEM-24 -> generic CAS authorized/rejected
  -> pure intersect receipts: allow | ask/warn | hard deny
  -> generic CAS preparing; winner calls ITEM-19 prepareRefinementCandidate
  -> generic CAS prepared/rejected; all terminal -> finalized candidateSetDigest
  -> every staged business exit commits cleanup seed in same aggregate transition
     -> winner/restart creates prepared disposition(no Effect)
     -> prepared winner restores full staging binding and calls ITEM-04 reserve/replay
     -> ITEM-04 returns pure owner proof only
     -> ITEM-34 validates proof, derives release fingerprint/wrapper -> CAS effect_bound
     -> this WO's single coordinator -> ITEM-04 release/inspect
  -> known cleanup settled -> generic seed removal; unknown -> same target across record/core/progress
  -> WO-005 planner
~~~

Producer：WO-003 orchestrator。Consumers：WO-005/006。Unique writers：ITEM-04 resource、ITEM-19 candidate；ITEM-34只编排并生成progress/execution领域extension proposals，physical aggregate writer仍是ITEM-04。

## 4. 技术逻辑

### Control order

1. validate operation/policy/sourceSet/target/preparedAt/deadline；
2. ensure exact policy revision/fingerprint、source count/total requested bytes；
3. for each canonical source：<code>assertCurrentForEffect(source_utf8_read)</code>，再调用ITEM-04 issueReadCapability；校验Operation/Attempt/snapshot/access receipt/media/encoding/deadline/expiry/fingerprint；declared/max必须strict-positive，zero bytes稳定SOURCE_EMPTY且lower calls=0；
4. FIFO消费readUtf8 chunks，校验ordinal/final/chunk digest/UTF-8 bytes，拼接total/content digest与snapshot/capability exact；material total bytes <= maxSourceBytes且不截断。中断时discard全部partial buffer，调用inspect；usable才用same capability从ordinal 0重放并要求全sequence一致，expired/revoked终止；
5. binary/unsupported media、encoding drift、invalid UTF-8/lone surrogate、chunk gap/duplicate final、same-capability replay drift、declared/actual/ceiling exact+1 → stable source/contract error；invoke exactly one extractor with policy exact descriptor；
6. parse the discriminated result before any pending content / policy / scan / candidate call：rules rulesetId/fingerprint + 1:1 rule facts exact；ProductFunction function/Contract/terminal binding须验证 parentRefinementOperationRef、productFunctionOperationRef、productFunctionAttemptRef、parentLinkageDigest 与 current ITEM-05 terminal facts；父子互换或 foreign child一律 mismatch；独立重算 outputDigest；
7. verify draft count <= maxCandidates、content bytes <= maxCandidateBytes、source ordinals unique / in range；reject extra authority fields / unpaired surrogate。Rules exact algorithm：每行仅 policy order 第一条命中 rule 产 proposal；相同 proposedKind+content 的后续 match suppression；收满 maxCandidates 立即停止后续 line/rule；ProductFunction duplicate proposedKind+content 直接 contract mismatch，candidate calls=0；
8. 按Contract唯一preimage派生proposalDigest/proposalId、targetScope/retention/source anchors/fingerprints、body-free stage target/request fingerprint/key；先执行<code>assertCurrentForEffect(pending_resource_stage)</code>，再以generic aggregate transition CAS写<code>draft_intent</code>。只有CAS winner才以intent内exact Operation/Attempt/Effect与derived stage key通过ITEM-04 stage pending draft ResultResource；response loss按same key inspect/replay，known binding经下一generic transition写<code>staged</code>并验证private/encrypted/expiry/owner receipt/bindingDigest；CAS loser stage call=0；
9. 先generic CAS写checking_policy与ITEM-12 full request fingerprint/key；只有winner call/replay。校验receipt后CAS policy_checked，再CAS checking_scan与ITEM-24 fp/key，只有winner call/replay；
10. validate receipts bind owner / operation / attempt / content / target / source / ruleset / expiry；pure intersect并CAS authorized/rejected；任何response loss只按checkpoint owner key inspect/replay；
11. policy deny/hard deny/scan block/unavailable/drift → candidate checkpoint rejected + proposal-subject draft_denied cleanup seed在同aggregate CAS；winner/restart才走coordinator；candidate=0，never manual。Ask/warn→manual-only；allow后ProductFunction仍manual-only；
12. 从owner Clock <code>preparedAt/clockReceiptRef</code>、policy TTL、staging/source expiry取exact最小值；计算closed <code>MemoryRefinementCandidatePreparationInputV1</code>、preparationFingerprint与<code>mrprepare_</code> key；
13. 先CAS preparing；只有winner FIFO call ITEM-19 <code>prepareRefinementCandidate(route="memory_refinement_v1")</code>；response loss用closed inspect found/not_dispatched/unknown，unknown登记candidate_preparation target；
14. response closed-parse并验证route、candidate ref/revision/fingerprint、policy/Clock/staging、Operation/Attempt/Effect、proposal/source/authority/preparation/receipt digest exact；generic consent accept不在调用链；
15. 对每个post-stage terminal/exit，先用generic aggregate transition提交candidate checkpoint或Operation业务结果与完整cleanup seed；CAS loser coordinator/Effect=0。CAS winner/restart才按seed create-or-replay唯一prepared disposition；prepared winner以完整recovered staging binding reserve/replay owner Effect，closed-validate pure proof并拒绝owner返回ITEM-34 release fingerprint，再本地派生wrapper/release fingerprint并CAS effect_bound。<code>requestRelease</code>与inspect必须携完整validated effectBinding+staging/subject/reason/handoff；known settled后用generic transition移除seed，unknown则record/seed/progress/core共享同target。所有proposal checkpoint terminal后按proposalId canonical order计算并以generic transition一次finalize candidateSetDigest，return frozen exact candidate-preparation extension snapshot/dispositions/targets。

如果 step 1～10 失败，candidate prepare calls=0。每个 draft 的 safety scan 必须在线性化的 candidate write 前完成；不能通过 partial batch 把未扫描 draft 持久化。已通过 scan 的候选 prepare 可能 partial committed；response-loss 用 per-proposal idempotency replay，不回滚已准备 candidate。Memory writes 始终 0。

### Mapping / preimages

Candidate preparation、proposal ID、stage/release keys与candidateSetDigest只复用Item Contract第7节；本WO不得另写第二hash recipe。<code>candidatePreparationIdempotencyKey="mrprepare_"+lowerHex(candidatePreparationFingerprint)</code>。candidateSetDigest按proposalId顺序frame完整preparation receipt tuple与rejected tuple，不只framecandidate ref。Candidate expiry = <code>min(preparedAt+policy.candidateTtlMs, staging.expiresAt, sourceAuthorityExpiry)</code>；必须RFC3339 UTC并绑定owner Clock receipt。Clock不可由模型或<code>Date.now()</code>直接取得；最终promotion仍由ITEM-19 + current Clock receipt复验。

ITEM-19 preparation input exact 映射：

- policyRef = same policy exact ref；
- kind / confidence 来自 untrusted draft 经验证后的 copy；
- targetScope / retention / bounded sourceAnchors / sourceAnchorSetDigest / sourceFingerprint / provenance 由 frozen policy 与 ITEM-04 snapshots 派生；EventCursor window 不降为 coarse session ref；
- autoEligibility：rules 来自 exact ruleId/autoEligible/factDigest；ProductFunction 固定 manual_only terminal binding；confidence 只展示/排序；
- route固定<code>memory_refinement_v1</code>；stagingResourceBinding完整来自ITEM-04 pending ResultResource；policyReceiptRef/secretScanDecisionRef/authorityBindingDigest来自owner receipts；
- owner fingerprint 由 Runtime/ITEM-19 adapter 派生，不接受 proposal 字段；
- expiresAt 按上述计算；
- preparationFingerprint与idempotencyKey按Contract固定preimage；receipt必须回显。

### Security

- source body只经ITEM-04 owner-issued bounded UTF-8 capability/stream给extractor；禁止deep import/raw store/capability绕过；event/error/test trace不含body；
- secret / private-path / instruction-injection classification 由 ITEM-24 唯一 owner 在 candidate persistence 前完成；本 WO 不自建 classifier；
- output 视为 untrusted data；任何 instruction-like text 只可成为 candidate content；
- ProductFunction 不能返回 dynamic function/tool/model refs；
- abort/timeout 在 provider dispatch 后不推断无 effect，消费 ITEM-05 receipt/Operation truth。

### Crash / restart / concurrency

- read-capability issue/stream response loss：exact Operation/Attempt/access receipt/capability fingerprint向ITEM-04 inspect；usable时丢弃partial并从ordinal 0完整重放，expired/revoked终止；不得用current body合成或跨capability续接；
- pending resource stage response loss：以exact Operation/Attempt/Effect/proposal/key向ITEM-04 replay/inspect；prepared CAS后crash以bindingDigest exact-get恢复full resource binding/accepted handoff，closed-validate Operation/Attempt/resource/owner receipt/binding digest后才reserve Effect；Effect reserve响应丢失以同identity+cleanupCommandFingerprint+完整binding replay byte-exact pure owner proof，proof不得含release fingerprint；ITEM-34验证后重新确定性派生同一wrapper/release fingerprint再CAS effect_bound；release response loss从effect_bound/reconciliation record用原subject/reason/Effect/fingerprint inspect，绝不创建第二resource/release或direct delete；
- extractor unknown：无 terminal receipt 不自动重发，Operation reconcile；
- proposal parse 失败：candidate calls=0；
- candidate prepare 第N条response loss：同route/preparationFingerprint/key重放N；先前candidate保留；后续未attempted可继续；generic consent route不得作为fallback；
- concurrent pipeline sameOperation 由 WO-003 lease；different Operations duplicate candidate 由 ITEM-19 idempotency/CAS 裁决；
- cancel/deadline在Plan前用generic transition终结checkpoint：draft_intent先inspect stage（found→staged+seed、not_staged→无seed、unknown→draft_stage target）；checking/authorized已有binding直接terminal+seed；preparing先ITEM-19 same-key inspect（found先bind prepared、not_dispatched终结、unknown→candidate_preparation target）。CAS loser owner/coordinator calls=0，禁止猜未执行。

## 5. Contract

Owner：<code>CTR-ITEM-34-004</code>；consumes ITEM-04 source / pending resource、ITEM-05 ProductFunction、ITEM-12 policy、ITEM-24 content scan、ITEM-19 candidate preparation；Behavior <code>BEH-ITEM-34-009..016,031..032,047..051</code>。

Errors：

- source denied/unavailable/drift、budget/extract/candidate/contract mismatch 按 Item Contract；
- upstream capability/revision/idempotency/storage/provider errors 保留 owner code/receipt；
- ProductFunction 业务 reject 映射 extract failed only after 保存 safe causeRef，不回显 output/body；
- partial candidate truth 不包装为 all-failed。

Version pipeline1。改变 source request / snapshot、extractor four-field output、pre-persist receipt ordering、candidate mapping、idempotency / preimage、unknown-effect recovery 为 breaking / security review。

Mock：scripted materials/rules/function/candidate port；real consumers WO-005 planner/WO-003 orchestrator。Mock 不证明真实 source permission、provider、credential、resource durability。

## 6. 行为与边界

### Fixture

<code>FX-ITEM-34-004</code> header exact：<code>schemaVersion,fixtureId,sources,readCapabilities,readInspections,pendingResources,candidateCheckpoints,stagedDispositions,extractorResults,policyReceipts,scanReceipts,candidatePreparationReceipts,cleanupOutcomes,cases</code>。

- 12 source vectors：三种textual media、Operation/Attempt/access receipt capability、zero bytes、same-capability ordinal-0 replay、inspect usable/expired/revoked、chunk ordinal/final/digest、binary/invalid UTF-8/lone surrogate、EventCursor/bigint exact/+1；
- 18 extractor result vectors：rules order/first-match/duplicate suppression/max-stop/fact drift；ProductFunction valid / missing / foreign Contract/terminal fact / forged auto、parent/child Operation互换、foreign child、missing linkage；outputDigest mutation；
- 8 ITEM-12 policy receipt vectors 与 10 ITEM-24 scan receipt vectors；
- 46 cases：6 positive、8 source capability/replay、8 extractor bounds、8 draft/staged/policy/scan/authorized/preparing winner-CAS、6 business-seed/record/effect_bound/settled/unknown cleanup、4 route mapping、4 stage/prepare/release response-loss、2 concurrency/cancel/deadline。覆盖64 tuple exact/+1、found/not_staged/unknown stage、found/not_dispatched/unknown prepare、policy/scan/preparing loser lower=0。

Case keys增加<code>candidateCheckpoints,initialAggregate,expectedAggregate</code>。Oracle独立验证three-extension checkpoint bytes、stage/preparation keys、business seed、disposition/effect proof、requestRelease完整effectBinding与release key。Wrong/missing/foreign proof/fingerprint在release前0 effect；CAS loser lower calls=0。

### Allowlist

1. <code>packages/sdk/src/memory/refinement/application/extract-candidates.ts</code>
2. <code>packages/sdk/src/memory/refinement/application/staged-disposition.ts</code>
3. <code>packages/sdk/src/memory/refinement/ports/source-material.ts</code>
4. <code>packages/sdk/src/memory/refinement/ports/extractor.ts</code>
5. <code>packages/sdk/src/memory/refinement/adapters/rule-extractor.ts</code>
6. <code>packages/sdk/src/memory/refinement/adapters/product-function-extractor.ts</code>
7. <code>packages/sdk/test/fixtures/item-34/extract-candidate-v1.json</code>
8. <code>packages/sdk/test/item-34/extract-candidate.test.ts</code>

<code>source-material.ts</code>与<code>extractor.ts</code>只可定义 ITEM-34 consumer Ports；candidate preparation 必须直接 import ITEM-19 owner-frozen symbol，不复制。

### Denylist

其他全仓只读；特别禁止 ITEM-03/04/05/19 source、WO-001～003、Memory/candidate repository、raw provider/credential、public/trigger/promotion、filesystem/network adapter、package/lock、artifact/evidence。

## 7. 验收

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/extract-candidate.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-04/session-readonly-replay.test.ts","packages/sdk/test/item-04/result-resource.test.ts","packages/sdk/test/item-05/invocation.test.ts","packages/sdk/test/item-12/policy.test.ts","packages/sdk/test/item-19/extraction.test.ts","packages/sdk/test/item-24/safety.test.ts"],"timeoutMs":420000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/application/extract-candidates.ts","packages/sdk/src/memory/refinement/application/staged-disposition.ts","packages/sdk/src/memory/refinement/ports/source-material.ts","packages/sdk/src/memory/refinement/ports/extractor.ts","packages/sdk/src/memory/refinement/adapters/rule-extractor.ts","packages/sdk/src/memory/refinement/adapters/product-function-extractor.ts","packages/sdk/test/item-34/extract-candidate.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
~~~

Upstream test paths above remain conditional until owner WOs are done；ready前必须替换为真实文件并逐条运行，不能保留不存在argv，也不增加checksum/snapshot/manifest门。

DoD：46 cases；body-free intent在stage前、preparing在ITEM19前，winner-only与response-loss闭合；all terminal才finalize。每个staged business outcome先aggregate seed，loserEffect=0；WO-004唯一coordinator，requestRelease/inspect完整effectBinding/subject/reason/handoff且owner proof/fingerprint negatives为0 effect；settled seed removal和unknown target一致。其余UTF-8/rules/ProductFunction/scan/route/no-leak/no-deep-import gates保持。

## 8. 失败与恢复

Source drift创建新Operation；extractor unknown按owner truth；checkpoint partial只从same key resume。Deadline时staged tuple写operation_timed_out seed，unstaged intent不清理。测试失败只改allowlist；不删owner materials/candidates。

## 9. 开工顺序

1. ITEM-04/05/12/24/19 amendment owner WOs done；current Contract/source/tests与direct commands通过。
2. WO-001～003 done。
3. Replace conditional types/imports/test paths；复核direct argv，design→ready。
4. Verify 7 target preimages/absent、execution→ready。
5. Implement source/extractor adapters then pipeline/fixture/test；run gates。
6. Handoff WO-005：closed candidate preparation receipts、bounded rejection/staging cleanup truth、candidateSetDigest、46 cases与direct command结果；no artifact/evidence。
