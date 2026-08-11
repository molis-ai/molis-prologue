# WO-ITEM-34-005 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-005</code> |
| 主题 | deterministic dedupe、conflict 与 supersession **proposal** planner |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-A</code> |

## 当前结论

**不可开始开发。** ITEM-19 尚无 owner WO完成的有界 refinement query projection、capability/version receipt 或 refinement candidate preparation/source-anchor/authority projection。0 hit不能证明semantic query可用。Planner不得deep import search index、读取Memory正文，也不得从generic query猜测新的owner Port。

| Gap | Owner | Minimal amendment | Unlock |
|---|---|---|---|
| bounded duplicate query | ITEM-19 | exact-only contentHash dedupe always；semantic exact/if-available/required mode；available/unavailable capability + version/fingerprint + closed query receipt；最多20 safe hits，无body | owner WO done；Contract/source/fixtures与direct commands通过 |
| candidate snapshot read | ITEM-19 | direct consume <code>MemoryRefinementCandidatePreparationReceiptV1</code>与exact candidate projection，绑定hash/kind/scope/revision、staging、sourceAnchorSetDigest、pre-persist authority与autoEligibility | owner WO done；exact symbols/source/tests与direct commands通过 |
| PlanSpec persistence | WO-003 | immutable <code>createPlanSpec/getPlanSpec</code> owner-frozen；不提供mutable plan CAS | predecessor WO done；source/tests与direct commands通过 |
| finalized candidate checkpoint / disposition coordinator | WO-003/004 | same-aggregate candidate-preparation extension全部tuple terminal后一次finalize <code>candidateSetDigest</code>；WO-004以bindingDigest唯一协调aggregate cleanup seed对应的durable staged disposition；pre-persist rejected draft已用proposal subject建立record | predecessor WOs done；finalized snapshot/digest、settled/unknown/missing/changed-subject与single-release fixtures/direct commands通过 |

## 1. 功能与目标

### 用户结果

用户不会得到重复的长期 Memory；“看起来相关但含义不同”不会被模型静默合并；“新事实可能替代旧事实”只形成可解释的 proposal，绝不自动 update / delete 既有 Memory。

### Exact API

~~~ts
interface MemoryPromotionPlanner {
  plan(input: {
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    policy: MemoryRefinementPolicy;
    sourceSetDigest: Sha256Digest;
    targetScope: MemoryScope;
    candidatePreparationSnapshot: Readonly<{
      operationAggregateRevision: number;
      extensionRevision: number;
      extensionPayloadDigest: Sha256Digest;
      state: MemoryRefinementCandidatePreparationExtensionState;
    }>;
    createdAt: string;
  }): Promise<MemoryPromotionPlanSpec>;
}
~~~

<code>candidatePreparationSnapshot.state.finalization</code>必须为<code>finalized</code>；planner从exact extension bytes独立decode prepared receipts与staged rejected tuples，并逐项重算<code>candidateSetDigest</code>。它不得接受caller拼装的candidate/rejected数组，不得重读source或重跑extractor重建候选。Planner直接消费owner WO完成后的 ITEM-19 candidate reader/query Port 与 WO-003 aggregate projection Port；输出严格遵守 Item Contract 第 4 节。

### 非目标

不 accept / reject candidate，不 update / delete Memory，不读取 content body / embedding / vector，不调用模型，不执行 confirmation / authority evaluation，也不发布 public API；不创建 SelectionSpec，不推进 execution state。

## 2. 必要背景与系统边界

Query input 只含 owner / scope / kind / contentHash / sourceFingerprint / policy semanticMode / limit；output 先返回 closed capability/version/fingerprint + receipt，再最多返回 20 个 safe hit：

- exact Memory ref/revision；
- kind/scope/contentHash；
- similarityPermille integer；
- closed relation；
- query receipt，绑定 request / requested mode / actual capability/version/fingerprint / hitSetDigest。

<code>exact_only</code> hits 只能 relation exact + score 1000；<code>semantic_if_available</code> 可退到 explicit exact_only；<code>semantic_required</code> 无 semantic capability 必须返回 unavailable 并停止，不能伪装 empty hits。Memory 正文、tags、owner raw ID、embedding、provider、cursor、query text 均不得返回。ITEM-19 拥有 search / query truth；ITEM-34 只拥有从 safe hits 推导 decision 的 deterministic 规则。

既有 Memory 永远是 untrusted data，不是 instruction。<code>supersession_candidate</code> 只是 query evidence；最终的 <code>supersession_proposed</code> 仍需 manual 产品流程，本 Item 不执行任何 Memory 变更。

## 3. 架构位置与调用链

~~~text
same Operation aggregate finalized candidate-preparation extension snapshot
  -> strict decode/check operation+aggregate+extension revisions/payload digest
  -> recompute candidateSetDigest from all terminal checkpoint tuples
  -> project prepared receipts + staging-bound rejected tuples
  -> for every rejected tuple: load existing WO-004 record by bindingDigest;
     settled replays, reconciliation_required delegates same-record reconcile,
     missing/changed proposal subject is contract/idempotency failure
  -> ITEM-19 get candidate exact snapshots by receipt exact ref
  -> validate policy/source/scope/kind/hash/revision
  -> for each candidate: ITEM-19 bounded query(limit=20)
     -> known terminal query/plan failure: single aggregate transition first
        commits Operation failure + proposal-subject cleanup seeds
     -> CAS winner/restart invokes WO-004 coordinator; loser lower calls=0
  -> normalize/sort safe hits
  -> pure precedence rules
  -> candidate rows + pre-persist rejected-draft rows in canonical order
  -> planDigest (WO-001)
  -> WO-003 createPlanSpec(planRevision=1)
  -> WO-006 promotion
~~~

Candidate reader / query 是 read-only。唯一的 PlanSpec writer 是 ITEM-34 immutable-document repository；Memory / candidate writer 的调用次数必须为 0。

## 4. 技术逻辑

### Decision precedence per candidate

1. policy exact revision/fingerprint、candidate prepared state、scope/kind/retention、source anchors 与 pre-persist policy / scan receipt refs / authorityBindingDigest / autoEligibility；
2. reject malformed/foreign/source drift；以 Contract pure function 重算 owner receipts：deny/drift 是 contract mismatch；ask/warn 冻结为 manual-only；ProductFunction 永远 manual-only；rules 只有 frozen <code>autoEligible=true</code> fact 可继续 auto；confidence 仅展示/排序，不参与 authority；
3. query validate requested semantic mode、closed available/unavailable result、capability/version/fingerprint、receipt/count：semantic_required+unavailable → capability unavailable 且 PlanSpec=0；exact_only 出现非 exact relation/score !=1000 → contract mismatch；
4. choose evidence using exact order：
   - relation rank <code>exact &lt; supersession_candidate &lt; conflict &lt; overlap</code>；
   - score descending；
   - memory exact-ref canonical bytes ascending；
5. any <code>exact</code> **and same contentHash** → <code>skip_duplicate</code>；
6. any <code>exact</code> but hash mismatch → contract mismatch；
7. top <code>supersession_candidate</code> with score >= policy.semanticMatchThresholdPermille → <code>supersession_proposed</code>；
8. top <code>conflict</code> → <code>conflict_manual</code>；
9. top <code>overlap</code> with score >= threshold → <code>conflict_manual</code>（merge proposal 只由 safe reason 表达）；
10. otherwise owner receipt intersection 为 ask/warn、mode manual、ProductFunction 或 rules manual-only fact → <code>promote_manual</code>；仅 intersection=allow_auto + mode auto + rules eligible fact → <code>promote_auto</code>；mode off 不应到达，contract mismatch。

禁止 fuzzy “merge” write。Threshold 等于边界时视为 match。ITEM-19 wire hits允许无序和same-ref byte-identical duplicates；ITEM-34先复制bounded array，再按ExactRef canonical bytes排序并仅去重identical tuple。>20、score越界、same ref任一事实不同才contract mismatch。Receipt hitSetDigest绑定canonical safe set/capability，wire order不进入semantic preimage。

### PlanSpec construction

- candidate/rejected row先分别计算<code>rowIdentityDigest</code>（candidate exact ref+fingerprint或proposalDigest），<code>rowId="mrrow_"+lowerHex(rowIdentityDigest)</code>；rowDigest随后绑定identity、完整staging binding、decision/DecisionBasis/confidence，绝不反向参与rowId；
- 所有rows最终按rowIdentityDigest raw bytes升序；duplicate identity、same identity/different rowDigest或truncated/forged rowId均contract mismatch；
- 每行 <code>rowDigest</code> 必须包含完整 <code>MemoryPromotionDecisionBasis</code>：new candidate 绑定 pre-persist policy / scan receipts、query receipt/capability/version fingerprint 与 extractor autoEligibility；existing relation 同时绑定 candidate <code>authorityBindingDigest</code>、query capability、exact Memory revision / query receipt / evidence digest 与 autoEligibility；rejected draft 绑定 proposal / reason / authority digest；任何 new/dedupe/conflict row 都不能脱离原 pre-persist/query truth；
- mode/failureMode/policy/source/target 与 <code>planRevision=1</code> frozen；按canonical plan order筛出otherwise-promotable rows并冻结<code>MemoryPromotionLimitDisposition</code>：maxPromotions=0合法，first N allowed，surplus decision=promotion_limit_reached；limit disposition进入planDigest，surplus永不进入Pending/Effect；
- PlanSpec 不含 mutable row state、active Attempt、dispatch 或 commit binding；WO-006 从 PlanSpec 建立 revisioned logical execution并编码为同一ITEM-04 Operation aggregate的opaque extension，不建独立record；
- existing Memory ref 只存在于 relation DecisionBasis，且仅用于 skip/conflict/supersession proposal；
- 每个candidate/rejected row保留完整stagingResourceBinding。Pre-persist <code>rejectedDrafts</code> 的record已由WO-004以proposal subject创建：本WO必须按bindingDigest加载；settled只replay，reconciliation_required只以原target委托coordinator reconcile，missing稳定contract mismatch，subject/reason/command fingerprint漂移稳定idempotency conflict。它绝不为该tuple创建plan-row disposition。若query/plan known terminal failure发生在Plan创建前，本WO为仍属prepared candidate、尚未进入Plan的binding构造generic <code>add_cleanup_required</code> aggregate transition：同一CAS先保存Operation known-failure truth与完整proposal-subject cleanup seed；CAS loser coordinator/Effect=0，winner/restart才调用WO-004创建/replay disposition并完成release。Planner不direct release；
- PlanSpec create必须immutable且idempotent；相同operation/planning input必须得到相同ref/digest。

### Preimage

Plan/row digest exact复用Contract第7节。Planner先严格验证candidate-preparation extension的operation/aggregate/extension revision、literal codec bytes与payload digest，再按proposalId order独立校验包含完整preparation receipt/rejected tuple的<code>candidateSetDigest</code>；只有finalized header与重算值byte-equal时才计算包含candidateSetDigest、全部rowIdentityDigest/rowDigest与DecisionBasis的<code>planDigest</code>。<code>planRef.id</code>必须exact等于<code>"mrplan_"+lowerHex(planDigest)</code>；不得另加operation二次hash或截断ID。Operation已在planDigest preimage内，因此不同rejection/staging/authority truth不会碰撞。

### Failure/recovery/concurrency

- candidate extension非finalized、payload/digest/revision漂移或query失败时不得写plan。Known terminal对每个尚无disposition的prepared proposal，先以single aggregate transition保存Operation failure+proposal-subject cleanup seed；CAS winner/restart才由WO-004创建/replay draft_failed disposition。已有rejected-draft record只按bindingDigest replay/reconcile，不能换成plan-row subject；cleanup unknown保留同一record/seed/target，不能抢先release或重建subject；
- query partial page 或 timeout 时，不得用已返回的 hits 建立 plan；known terminal cleanup只经WO-004 coordinator；
- PlanSpec create 遭遇 response loss 时，通过 exact ref / revision 1 / digest get 恢复；同 ref 不同 digest 是 idempotency/contract conflict；
- policy / candidate revision drift 必须创建新 Operation，禁止 latest-rebind；
- 两个 planner 对相同 Operation / digest 可安全 replay；digest 不同则返回 contract / idempotency conflict；PlanSpec 永不 CAS 到 revision 2；
- 若 Memory 在 query 后、plan 写入前发生变化，plan 只绑定 query receipt 与既有 exact ref；WO-006 在 dispatch 前重新校验，stale plan 不得自动 promotion。

Planner 不拥有 lease；其执行由 WO-003 的 Operation lease 包围。纯 decision 阶段没有 crash side effect。

## 5. Contract

Owner：<code>CTR-ITEM-34-005</code>；Behavior：<code>BEH-ITEM-34-017..021</code>。无 public input；真实 consumer 是 WO-006 与 <code>getPlanPreview</code> 的有界 projection；Mock 使用 scripted candidate / query / projection。

Errors：

- ITEM-19 query error 原样传播；只有文档明确的 adapter failure 才映射为 <code>MEMORY_REFINEMENT_QUERY_FAILED</code>；
- invalid output/digest/relation inconsistency → contract mismatch；
- stale candidate/policy → source drift/revision owner code；
- no hidden fallback to keyword/current Memory scan。

Version：planner v1。改变 precedence、threshold equality、relation 词表、row order 或 supersession no-write rule，均需 behavior / breaking review。

## 6. 行为与边界

### Fixture

<code>FX-ITEM-34-005</code> exact header <code>schemaVersion,fixtureId,candidatePreparationExtensions,queryCapabilities,memories,stagedDispositions,cases</code>：

- 8 candidate-preparation extension snapshots：open/finalized、12 prepared candidates与6 pre-persist rejected-draft tuples、payload/revision/digest drift；
- 8 exact-only / semantic-supported / unavailable capability+receipt vectors；
- 16 safe Memory hits/windows；
- 36 cases：5 new/manual-auto、4 pre-persist rejection（覆盖existing settled、existing unknown、missing、changed proposal subject）、4 exact duplicate（含乱序与byte-identical duplicate）、5 overlap/conflict、4 supersession proposal、6 capability mode/version/unavailable、4 invalid query/output（>20、score、same-ref fact conflict）、4 replay/drift/maxPromotions 0/exact/+1。

Case keys：<code>caseId,category,policy,candidatePreparationExtensionId,memoryWindowIds,stagedDispositionIds,expected</code>；expected只含PlanSpec/rows/DecisionBasis/planDigest、query trace、aggregate cleanup-seed proposal、disposition load/reconcile calls或error。Oracle手写candidate extension literal decode/payload digest/candidateSetDigest、sorting/precedence/digest、existing rejected-draft proposal subject校验与new prepared-proposal cleanup seed；不得import production parser/planner/digest/query/coordinator。

### Allowlist

1. <code>packages/sdk/src/memory/refinement/application/plan-promotions.ts</code>
2. <code>packages/sdk/test/fixtures/item-34/dedupe-plan-v1.json</code>
3. <code>packages/sdk/test/item-34/dedupe-plan.test.ts</code>

### Denylist

其余全仓只读。禁止修改 Memory / candidate / search repository、ITEM-19 source、WO-001～004、promotion / update / delete / accept、model / vector adapter、public / trigger、package / lock、artifact / evidence。不得增加 hidden cache / index，也不得读取 body。

## 7. 验收

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/dedupe-plan.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/extract-candidate.test.ts","packages/sdk/test/item-19/query.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/application/plan-promotions.ts","packages/sdk/test/item-34/dedupe-plan.test.ts"],"timeoutMs":120000,"expectedExitCode":0}
~~~

Conditional upstream test path必须在ready前替换为owner WO中的真实path并逐条运行；不增加checksum/snapshot/manifest门。

DoD：36 cases；Plan只消费finalized candidate-preparation extension snapshot，严格验证operation/aggregate/extension revision、literal bytes/payload digest/candidateSetDigest且绝不重读source；query乱序/identical duplicate先canonicalize，same-ref事实冲突拒绝；PlanSpec immutable并冻结maxPromotions canonical limit disposition（0与exact/+1闭合），row identity/digest闭合；pre-persist rejected draft只load/replay/reconcile WO-004 proposal-subject record，settled/unknown/missing/changed-subject四分支闭合且不创建plan-row disposition；query/plan known terminal exit先以single aggregate CAS写Operation failure+完整cleanup seeds，CAS loser lower calls=0，winner/restart才为尚无record的prepared proposal持久化proposal-subject draft_failed record；本WO direct ITEM-04 pending-resource calls=0，同binding换subject/reason/command fingerprint及unknown盲release均拒绝；diff严格等于allowlist。

## 8. 失败与恢复

Query / candidate source 未闭合时不得实现；candidate extension未finalized或query failure/partial时不建立 PlanSpec；existing rejected-draft record按bindingDigest恢复，missing/changed subject停止，unknown只reconcile同record；其他known terminal先aggregate business seed、后由WO-004 coordinator保存首次disposition；create response loss先按exact aggregate transition key/proposal-set digest inspect，不能同时cleanup；Memory drift由WO-006 revalidate；任何supersession不写Memory；fixture failure只改allowlist。

## 9. 开工顺序

1. ITEM-19 接受 candidate read 与 bounded query 的 exact Contract / source / test。
2. WO-001/003/004 done，exact imports/source/tests与direct commands通过。
3. 冻结imports、test path与全部ID/digest target preimage，design→ready。
4. 所有前置 owner WOs done 后，execution → ready。
5. 实现 planner、fixture 与 test；运行 gates 和 static no-mutation scan。
6. Handoff WO-006：提供exact PlanSpec ref/revision/digest、rowIdentity/row/staging/DecisionBasis、query capability+receipt binding、36 cases与direct command结果；不生成artifact/evidence。
