# WO-ITEM-34-006 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-006</code> |
| 主题 | bounded preview、immutable SelectionSpec、owner-receipt authorization、FIFO promotion 与 crash reconciliation |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-B</code> |

## 当前结论

**不可开始开发。** 当前ITEM-10尚不能把Pending response绑定immutable SelectionSpec；ITEM-19也没有<code>memory_refinement_v1</code> closed accept/inspect route、manual/auto authorization union、content handoff receipt或exact Attempt/Effect/dispatch检查结果，existing generic consent accept不得承接此路径。ITEM-34不得从boolean response生成candidate refs，也不得自建composite gate、consent ledger或第二mutation truth。

| Gap | 唯一 owner | Minimal amendment | Unlock |
|---|---|---|---|
| manual selection / confirmation / cancel binding | ITEM-10 | pure deterministic describeRequest（不open Pending）+ expectedPendingRef/descriptor；request/inspectRequest返回full owner binding/receipt；复用open→cancelled transition，not_created不盲重调，late response effect=0 | owner WO done；current Contract/source/test revision + direct commands pass |
| pre-persist owner receipts | ITEM-12 + ITEM-24 | owner-frozen memory-draft targets；ITEM-12 PolicyReceipt + ITEM-24 <code>SecretScanDecisionReceipt</code> exact binding；hard floor不可被caller减弱 | two owner WOs done；current source/tests与direct commands通过 |
| candidate preview / expiry / refinement acceptance / content handoff / inspection | ITEM-19 | owner-redacted preview；final fence以candidate preparedAt/expiresAt+Clock返回eligible/expired；<code>acceptRefinementCandidate/inspectRefinementAcceptance</code>绑定route/manual-auto authorization；acceptance证明content copy或durable transfer；generic consent拒绝该route | owner WO done；current application source/tests与direct commands通过 |
| Operation / Attempt / Effect / aggregate transition recovery | ITEM-04 | owner-safe core snapshot；ITEM-34产canonical-key ordered三extension proposals；ITEM-04 owner proposal绑定set digest/next-core；repository一个aggregate revision all-or-none + inspect，不decode/recompute | owner WO done；ordinary/reconcile/response-loss/foreign/stale/wrong-order/next+2 fixtures通过 |
| delayed source availability / draft resource lifecycle | ITEM-04 + WO-004 | promotion fence revalidates exact anchors/access；业务结果先在aggregate CAS写cleanup seed，CAS winner/restart才调用WO-004唯一coordinator创建/replay staged disposition并消费ITEM-04 release/inspect；本WO只消费coordinator | ITEM-04 owner seam及WO-004 done；current Port/record/revoke/cleanup fixtures与direct commands通过 |
| PlanSpec / SelectionSpec / execution | WO-001/003/005 | immutable specs+revisioned execution+closed transition；每row持完整staging binding，rowId/digest无循环 | predecessor WOs done；exact preimages与direct commands通过 |

## 1. 功能与目标

### 用户结果

App 先读取有界 preview，再提交 exact rowId + rowDigest 子集形成 immutable SelectionSpec；ITEM-10 只确认该 selectionDigest。Auto 只消费候选持久化前已由 ITEM-12/24 owners 签发并纯求交为 allow 的 receipts。批次允许 partial committed truth：先成功的 Memory 保留，未 dispatch 的可继续，effect unknown 的行停在 reconciliation；永不重复 accept 或谎称 batch rollback。

### Exact application API

~~~ts
interface MemoryPromotionService {
  createExecution(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    attemptRef: ExactRef<"attempt">;
    planRef: ExactRef<"memory-promotion-plan">;
    expectedPlanRevision: 1;
    expectedPlanDigest: Sha256Digest;
  }): Promise<MemoryRefinementProgress>;

  getPlanPreview(input: {
    operationRef: ExactRef<"operation">;
    planRef: ExactRef<"memory-promotion-plan">;
    expectedPlanRevision: 1;
    expectedPlanDigest: Sha256Digest;
  }): Promise<MemoryPromotionPlanPreview>;

  requestManualConfirmation(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    planRef: ExactRef<"memory-promotion-plan">;
    expectedPlanRevision: 1;
    expectedPlanDigest: Sha256Digest;
    selectedRows: readonly Readonly<{
      rowId: string;
      rowDigest: Sha256Digest;
    }>[];
    idempotencyKey: string;
  }): Promise<Readonly<{
    selection: MemoryPromotionSelectionSpec;
    pendingRef: ExactRef<"pending">;
    progress: MemoryRefinementProgress;
  }>>;

  applyManualDecision(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    planRef: ExactRef<"memory-promotion-plan">;
    expectedPlanRevision: 1;
    expectedPlanDigest: Sha256Digest;
    selectionRef: ExactRef<"memory-promotion-selection">;
    expectedSelectionRevision: 1;
    expectedSelectionDigest: Sha256Digest;
    confirmationReceiptRef: ExactRef<"pending-response-receipt">;
    idempotencyKey: string;
    abortSignal?: AbortSignal;
  }): Promise<MemoryRefinementProgress>;

  promoteAuto(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    attemptRef: ExactRef<"attempt">;
    planRef: ExactRef<"memory-promotion-plan">;
    expectedPlanRevision: 1;
    expectedPlanDigest: Sha256Digest;
    executionRef: ExactRef<"memory-promotion-execution">;
    expectedExecutionRevision: number;
    abortSignal?: AbortSignal;
  }): Promise<MemoryRefinementProgress>;

  reconcile(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    target: MemoryRefinementReconciliationTarget;
    idempotencyKey: string;
  }): Promise<MemoryRefinementProgress>;
}
~~~

<code>createExecution</code>只从frozen Plan建立logical execution并single-CAS。Non-promotion与limit surplus直接terminal+seed。<code>requestManualConfirmation</code>先算manual fingerprint→ITEM-10 fp/key，再pure describe，随后aggregate CAS reserve intent；winner才create SelectionSpec/request Pending，第二transition验证owner binding并终结selection外rows。Descriptor不得进入manual fingerprint。

### 非目标

不包含 UI、用户身份认证、policy / safety classifier、Memory / candidate repository、batch transaction / rollback、auto update / delete / supersede、scheduler 或 public composition。不再次扫描已持久化 candidate，不创建 composite gate decision。模型、Tool、Skill 与 Hook 不得调用 internal promotion Port 绕过 facade / authorization。

## 2. 必要背景与系统边界

Unique owner：

- ITEM-10：manual decision；
- ITEM-12/24：candidate persistence 前的 policy / content-scan receipts；
- ITEM-19：candidate transition 与 Memory create；
- ITEM-04：Operation / Attempt / Effect / reconciliation truth、owner-signed next-core proposal与单一physical Operation aggregate/repository；
- ITEM-34：PlanSpec/confirmation intent/SelectionSpec、candidate/execution/progress schemas、codec/reducer/ordered proposals；WO-004唯一release coordinator，本WO不得direct resource release；
- 只有ITEM-04 repository对一个Operation aggregate revision single CAS，将next core与三extension outcomes all-or-none；无ITEM02 multi-record CAS、第二ledger或external dereference。

Manual authorization exact：

~~~ts
{
  kind: "manual",
  pendingResponseReceiptRef,
  selectionRef,
  selectionDigest,
  sourceAvailabilityReceiptRef,
  sourceAvailabilityProofDigest,
  planDigest
}
~~~

Auto authorization exact：

~~~ts
{
  kind: "auto",
  policyReceiptRef,
  secretScanDecisionRef,
  authorityBindingDigest,
  sourceAvailabilityReceiptRef,
  sourceAvailabilityProofDigest,
  planDigest
}
~~~

两者构成 ITEM-19-owned closed union；不得 cast 成同一种 consent ref。两者都必须携带 promotion fence 刚取得的 ITEM-04 usable-source proof；旧 source digest 不能代替当前 permission / availability。Auto authorization 只复制 candidate 上已验证的 pre-persist owner receipt refs / binding，不产生 ITEM-34 receipt。最终 type owner 位于 ITEM-19 acceptance amendment，本 WO 只做 direct import。

## 3. 架构位置与调用链

~~~text
immutable PlanSpec
  -> bounded getPlanPreview
  -> mode manual / advisory:
       App exact rowId+rowDigest subset -> immutable SelectionSpec
       -> ITEM-10 request(owner, operation, planDigest, selectionDigest)
       -> Pending response receipt approved/rejected/expired
     mode auto:
       pure revalidate pre-persist ITEM-12/24 receipt intersection
  -> read ITEM-04 aggregate; ITEM-34 decode/project opaque progress/execution
  -> create/reduce logical execution and encode exact next extensions
  -> re-read exact policy/candidate/source/receipt preimages
  -> ITEM-04 active Attempt -> Effect
  -> closed begin_dispatch command + one Operation aggregate CAS
  -> ITEM-19 acceptRefinementCandidate(route, authorization, deterministic key)
  -> validate MemoryCandidateAcceptanceReceipt
  -> closed commit_acceptance command + one Operation aggregate CAS
  -> reduce counts/progress
  -> WO-004 staged-disposition coordinator CASes prepared(no Effect)
     -> winner reserves/replays ITEM-04 Effect -> CAS effect_bound -> release/inspect
  -> acceptance unknown: ITEM-19 inspect proof
     -> ITEM-34 ordered candidate/execution/progress proposals + ITEM-04 bound next-core
     -> ITEM-04 repository single-CASes one aggregate revision all-or-none
~~~

任何 plan row 都不得绕过 candidate prepared state。Skip / conflict / supersession 的 terminal row 永不 dispatch。

## 4. 技术逻辑

### Preview、SelectionSpec 与 Pending

1. 校验 Operation / PlanSpec exact ref、<code>planRevision=1</code>、digest 与 owner；
2. <code>getPlanPreview</code> 只投影最多 64 行的 rowId、rowDigest、bounded owner-redacted safeSummary、bounded reason、confidence、optional caller-authorized preview resource ref 与 selectable；resource owner 在 dereference 时复验 access，且 ref 绝不能是 operation-private pending-draft staging resource；不得 inline body；
3. 复制selectedRows并拒绝duplicate/unknown/non-selectable/wrong digest/非plan order；按aggregate promoted count计算remaining budget，selectedCount超额在ITEM-10 call前拒绝；
4. 采owner Clock一次，冻结SelectionSpec.createdAt、promotion budget、pending expiry与Clock observedAt/receipt/digest；只用这些describe前稳定字段计算manualConfirmationCommandFingerprint，再单向派生ITEM-10 request fingerprint与<code>mrconfirm_</code> key；
5. 携derived fp/key调用ITEM-10 pure describeRequest取得expectedPendingRef/full descriptor digest（不创建Pending）；随后reserve_confirmation_intent CAS冻结subset/budget、selection identity/time、Clock/expiry、manual fingerprint、derived ITEM-10 pair与owner descriptor；winner才create/replay SelectionSpec并request/inspectRequest；
6. found binding逐项匹配descriptor/expected ref后，bind_confirmation_pending CAS进入awaiting并同批settle selection外planned manual rows+seeds；not_created不盲重调；
7. reserve→SelectionSpec→Pending→bind任一点response loss从intent恢复；每Operation/Plan最多一个intent/Selection/Pending。Expiry exact/+1与different key/subset concurrency均闭合。

### Apply manual decision

1. 校验 input / operation revision / idempotency / PlanSpec / SelectionSpec preimages；
2. 通过 ITEM-10 resolve receipt；
3. 校验 owner / operation / planDigest / selectionRef / selectionDigest / expiry；
4. decision 为 rejected / expired 时，不调用 ITEM-19，并依 owner truth settle；
5. approved 时 exact candidate 集只从 immutable SelectionSpec 的 rowId + rowDigest 反查 PlanSpec；receipt / caller 均不能生产 refs；
6. selection外rows已在Pending bind transition终结；rejected/expired只把selected rows经<code>settle_confirmation_rejected</code>+cleanup seeds终结。若历史版本尚未完成outside settle，final decision同一aggregate transition必须先补齐，确保无planned悬空；
7. 按 PlanSpec canonical order FIFO dispatch selected <code>promote_manual</code> rows。

Cancel/deadline可发生在confirmation_preparing/awaiting：先generic aggregate CAS写cancelled/deadline_exhausted planned rows+对应cleanup seeds与owner core truth；随后inspectRequest，found open Pending才cancelOpen，not_created Pending=0。两步间crash从aggregate truth恢复；late response promotion=0。Timeout不伪装user cancel。

### 全 disposition staging cleanup

PlanSpec中的每行都带完整stagingResourceBinding；每行最多一个closed cleanup reason。除上述manual/cancel外：<code>skipped_duplicate→skipped_duplicate</code>、<code>candidate_expired→candidate_expired</code>、<code>conflict_manual→conflict_not_promoted</code>、<code>supersession_proposed→supersession_not_promoted</code>；pipeline fatal prepared proposal使用<code>draft_failed</code>；promoted使用<code>accepted</code>且必须携content handoff。<strong><code>rejected_policy</code>不是新cleanup command</strong>：对应draft已由WO-004用proposal subject + <code>draft_denied</code>创建record，本WO只按bindingDigest加载；settled replay，reconciliation_required委托同record reconcile，missing为contract mismatch，changed subject/reason/command fingerprint为idempotency conflict，严禁创建plan-row disposition。

本 WO 不调用 ITEM-04 pending-resource Port。每个 business disposition 的 generic aggregate transition 先同批写完整 cleanup seed；CAS loser 的 coordinator/Effect 调用数为 0。Winner/restart 才调用 WO-004 coordinator；known settled 后再用 generic transition 清 seed，unknown 时 record/seed/progress/core 共享同一 target。Promoted 不回退，但 seed 未 settled 前 Operation/result 不得 completed。

### Auto owner-receipt revalidation

对每个 planned <code>promote_auto</code> row：

1. exact policy 仍为 <code>mode="auto_promote"</code>，且 revision / fingerprint 不变；policy 不存在额外 enabled truth；
2. candidate 仍处于 exact prepared 状态，kind / scope / retention / count / confidence 均在 policy 范围内；
3. 读取 candidate 持久化前已绑定的 ITEM-12 PolicyReceipt 与 ITEM-24 <code>SecretScanDecisionReceipt</code>；不得在 candidate 持久化后才首次扫描；
4. 校验 receipt target / owner / content / policy / ruleset / source / expiry / authorityBindingDigest，并以 Contract pure function 重算 intersection；
5. <code>allow_auto</code> 且与 row DecisionBasis byte-consistent → auto authorization；
6. policy deny / hard deny / scanner block / unavailable / receipt drift → authority denied、Memory call=0、永不转 manual；这类 draft 本应在 WO-004 pre-persist 阶段被拒，若存在 candidate 则 contract mismatch；
7. owner ask / scanner warn 只能对应 <code>promote_manual</code> row，并须走 App SelectionSpec + ITEM-10 Pending；auto worker 不自行选择、不自动创建 approval；
8. 任意 owner receipt error / contract mismatch → 立即停止；不得 dispatch 后续 row。

Hard deny 绝不存入 caller policy。<code>continue_safe_rows</code> 只允许已在 immutable PlanSpec 中存在的 known terminal row；不允许在 drift / error / unknown 后继续。

### Per-row dispatch/CAS

1. read one ITEM-04 Operation aggregate snapshot；validate active aggregate/core revision、active Attempt、PlanSpec、progress/execution extension keys/revisions/digests、selection or auto authorization 与 single lease；ITEM-34 closed-decode logical projections，禁止external ref；
2. 紧邻 eligibility inspection 前执行 <code>assertCurrentForEffect(candidate_eligibility)</code>；取得 current Clock receipt，并让 ITEM-19 以 exact candidate revision/preparedAt/expiresAt inspect eligibility；expired → closed <code>settle_candidate_expired</code> + durable expiry binding，Memory call=0，Pending approval不能复活；Clock unsafe fail closed；
3. source revalidation：usable继续；revoked/purged携ITEM-04 proof，用batch <code>settle_pre_dispatch_gate_failed</code>一次CAS终结所有受影响planned rows+seeds；unknown返回retryable SOURCE_AVAILABILITY_UNKNOWN且state/target/Effect=0；
4. current policy head stale/off携ITEM-34 head receipt，同样batch pre_dispatch_gate_failed并返回稳定POLICY_STALE/disabled；不得伪cancel/rejected_policy。Dispatching只inspect/reconcile；
5. 在任何dispatch前应用Plan canonical limit：surplus batch promotion_limit_reached；max=0全部surplus。若已有known failure且failureMode=stop，batch pipeline_stopped绑定cause row/error safe digest并终结其余planned rows；continue才继续；
6. 复验owner receipts；紧邻Memory Effect前执行assertCurrentForEffect(memory_accept)；
7. 以 current policy/authorization preimage 作为 ITEM-04 Effect prepare fence，ensure no other dispatching row；
8. derive dispatchFingerprint与Contract <code>mraccept_</code> key；preimage绑定PlanSpec row/candidate exact revision，authorization/availability仍由ITEM-19 receipt closed字段验证；禁止caller/free-form key；
9. apply begin_dispatch后ITEM-34产ordered三extension proposals（candidate explicit retain），ITEM-04只绑定set digest/next core，single aggregate CAS完成planned→dispatching；
10. call ITEM-19 <code>acceptRefinementCandidate(route="memory_refinement_v1")</code>，显式传Operation/Attempt/Effect/plan/row/candidate/authorization/key；generic consent accept调用次数必须0；
11. validate closed <code>MemoryCandidateAcceptanceReceipt</code> 的route、candidate revision、sourceAnchorSetDigest/availability proof、memory ref/revision、Operation/Attempt/Effect、plan/row、dispatch/authorization/idempotency，以及same contentHash/bytes的copied-to-Memory或durable ownership-transfer handoff；
12. independently recompute receiptDigest/contentHandoffDigest；handoff unknown/forged 时保持 dispatching 并 inspect ITEM-19，不能 commit 或 purge；
13. <code>commit_acceptance</code> generic transition 在一个 aggregate CAS 写 promoted + commitBinding 与 accepted cleanup seed（full handoff/receipt）；CAS loser 的 cleanup 调用数为 0；
14. winner/restart从seed调WO-004；settled后清seed，unknown写same target；promoted不回退但lifecycle未settled；
15. derive counts from all execution rows；no increment counter；emit bounded ITEM-04 event。

若 candidate acceptance 对同一 key 返回 already accepted，则校验后 replay；若由不同 command 接受，则传播 ITEM-19 CAS / idempotency conflict。没有匹配 receipt 时，绝不得宣称该 row 已 promoted。

### Error precedence

closed input → owner/capability → idempotency → policy → Operation/Attempt/PlanSpec/SelectionSpec/execution → confirmation or owner-receipt binding → candidate revision → lease/Effect → dispatch → acceptance receipt/inspection. Lower Port call count=0 on earlier failure.

### Crash / response loss / restart

| State/window | Exact recovery |
|---|---|
| confirmation intent committed、SelectionSpec/Pending未完成 | 从intent冻结ref/digest/expiry/Clock/key继续；不重采Clock；different subset calls=0 |
| Pending bind response lost | inspect generic transition；committed同时证明outside-selection rows+seeds已写，not_committed same-key retry |
| aggregate cancel/timeout terminal+seeds committed、ITEM-10 cancelOpen前response loss | restart先inspectRequest；found才cancelOpen、not_created calls=0；late response promotion=0；Plan/Selection/Pending保留 |
| confirmation 已批准，首个 row 前 crash | ITEM-10 receipt + SelectionSpec 是唯一 truth；boolean response 不产生 refs |
| confirmation approved但candidate已expired | current Clock + ITEM-19 expiry inspect后settle candidate_expired；不accept、不建第二Pending |
| duplicate/not-selected/expired/conflict/supersession row cleanup response lost | 保留业务row；reload bindingDigest唯一record。Prepared(no Effect)由WO-004 winner-only reserve/replay Effect；effect_bound/reconciliation按原binding继续；unknown target留在record/progress/Operation，不能direct inspect、漏清或换reason |
| rejected_policy row进入本WO | 按bindingDigest加载WO-004既有proposal-subject record：settled只replay，reconciliation_required只reconcile同target，missing/changed-subject稳定失败；绝不创建plan-row disposition或新Effect |
| planned | revalidate then dispatch |
| reconciliation_required + ITEM-19 inspect found | generic ordered proposals+bound core single-CAS promoted/remove target；never reaccept |
| reconciliation_required + ITEM-19 inspect not_dispatched | generic ordered proposals single-CAS safe-retry；then same-key accept with proof |
| dispatching + ITEM-19 inspect unknown | 首次closed mark command持久化含ITEM-19 unknown proof的<code>acceptance_dispatch</code> targetDigest，并与progress/ITEM-04 Operation truth一致；其后same inspect key必须byte-exact replay原unknown，target不变且extension/core proposal与aggregate-CAS calls=0；generic ITEM-04 Effect proof或caller boolean不得解析；stop all |
| promoted + response loss | return row commitBinding/reduced counts |
| acceptance found 但 content handoff unknown/forged | 不 purge staging、不 commit row；ITEM-19 inspect copy/transfer truth，unknown → reconciliation |
| promoted 后 staging release response lost | promoted row/commitBinding保留；从durable staged-disposition record调用WO-004 coordinator inspect；purged/scheduled/transferred写settled，unknown保留target；绝不direct ITEM-04或补偿删除Memory |
| aggregate CAS response loss | operationRef+transitionKey+proposalSetDigest inspect；committed exact core/three outcomes，not_committed same-key retry；no partial/recompute |
| source availability unknown | no aggregate mutation/target；stable retry；deadline/cancel may later terminal+cleanup |
| deadline before dispatch | batch deadline_exhausted + operation_timed_out seeds single aggregate CAS；dispatching only reconcile |
| cancel 发生在 dispatch 前 | aggregate closed settle_cancelled+seeds先commit；随后found open Pending才ITEM-10 cancelOpen；不再dispatch后续 row |
| cancel 发生在 dispatch 后 | 先 reconcile 当前 row |

不提供 all-or-zero 语义。已提交的 Memory 不可 rollback；<code>maxPromotions</code> 按 promoted rows 计数，不按 attempt 次数计数。

### Concurrency

每个Operation/Plan最多一个confirmation intent+SelectionSpec+Pending。副作用前intent CAS线性化：same key/subset loser resume；same key changed subset idempotency conflict；different key/subset selection conflict，document/Pending calls=0。Winner后第二transition bind Pending+outside rows；crash全程same intent恢复。

每Operation一个lease、最多一dispatching row。所有transition均三key ordered proposal set；loser按transitionKey inspect。每staging binding先有aggregate seed、再唯一WO-004 record/Effect；CAS loser不得reserve。同binding换subject/reason conflict。Manual receipt只接受current intent/Pending/Plan/Selection。不同Operation candidate竞争由ITEM-19裁决。

## 5. Contract

Owner <code>CTR-ITEM-34-006</code>；Behaviors <code>BEH-ITEM-34-004..007,023..029,034..045,047..054</code>。Consumes exact upstream typed Ports；Mock scripts SelectionSpec / confirmation、policy / scan owner receipts、candidate acceptance / inspection 与 Operation / Attempt / Effect。

错误遵循 Item Contract；保留 global revision / idempotency / lease / storage / ITEM-19 errors。只有 owner lookup 为 unknown 或 binding 不完整时，才返回 <code>MEMORY_REFINEMENT_RECONCILIATION_REQUIRED</code>。错误不得包含 raw cause / body / receipt fields。

Version：promotion v1。Authorization union、SelectionSpec binding、owner-receipt binding、execution command/state、dispatch ordering、acceptance receipt digest、unknown semantics 与 hard floor 的变化均属于 breaking / security change。

## 6. 行为与边界

### Fixture

<code>FX-ITEM-34-006</code> exact header <code>schemaVersion,fixtureId,planSpecs,confirmationRequestDescriptors,confirmationIntents,selectionSpecs,policyReceipts,scanReceipts,confirmationBindings,confirmationReceipts,candidateEligibility,sourceAvailability,resourceCleanup,reconciliationTargets,acceptanceInspections,cases</code>：

- 8 PlanSpec 与 8 SelectionSpec vectors；
- 12 policy/scan receipt pairs、10 confirmation/cancel receipts、8 candidate eligibility、8 source availability、8 prepared/effect_bound/settled/reconciliation cleanup/handoff records（含rejected-draft existing record四分支）、closed acceptance/cleanup target vectors与12 ITEM-19 acceptance/inspection proofs；
- 52 cases：preview/descriptor/intent/selection7、manual/Pending/outside rows/cancel/timeout8、auto/limit/failureMode7、hard deny/pre-dispatch gate5、candidate expiry/source known+unknown5、aggregate-seed cleanup6、CAS5、crash/handoff/four-target reconcile6、security3。覆盖maxPromotions 0/exact/+1、remaining budget、policy stale/source purge、pipeline stop与aggregate-terminal→Pending-cancel crash。

Case keys增加<code>confirmationIntentId,initialAggregate</code>。Oracle手写describe前manual semantic fingerprint→ITEM-10 fp/key→owner descriptor→intent digest的单向链、expiry/budget、outside-row settle、ordered proposals/core binding、cleanup seed→record→seed removal、deadline/source-unknown。Kill descriptor/ITEM-10 pair反向影响manual fingerprint、describe-before-fingerprint cycle、CAS-before-intent side effects、partial core/extensions与wrong proof/fingerprint。

### Allowlist

1. <code>packages/sdk/src/memory/refinement/application/promote-plan.ts</code>
2. <code>packages/sdk/src/memory/refinement/application/reconcile-promotion.ts</code>
3. <code>packages/sdk/test/fixtures/item-34/promotion-recovery-v1.json</code>
4. <code>packages/sdk/test/item-34/promotion-recovery.test.ts</code>

### Denylist

其余全仓只读；禁止 ITEM-04/10/12/19/24 source、candidate/Memory/Pending/policy/safety repository、WO-001～005、UI/trigger/public、background timer、model/tool、package/lock、artifact/evidence。No second consent/authorization entity or mutation ledger。

## 7. 验收

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/promotion-recovery.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-04/operation-service.test.ts","packages/sdk/test/item-10/pending.test.ts","packages/sdk/test/item-12/policy.test.ts","packages/sdk/test/item-19/extraction.test.ts","packages/sdk/test/item-24/safety.test.ts"],"timeoutMs":420000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/application/promote-plan.ts","packages/sdk/src/memory/refinement/application/reconcile-promotion.ts","packages/sdk/test/item-34/promotion-recovery.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
~~~

所有upstream conditional。DoD：52 cases；ITEM-10 descriptor→intent→request/inspect→bind two-transition、outside rows、aggregate-first cancel/timeout闭合；remaining promotion budget、limit surplus、pre-dispatch gate与failureMode stop均是closed batch transition；source unknown stays planned/effect0；four reconciliation targets不互cast；all mutations use ordered three proposals+bound core single CAS/inspect；business seed precedes WO-004 coordinator，settled seed removal一致；rejected_policy only prior proposal record；direct pending-resource calls=0；foreign/stale/wrong-order/next+2/recompute/partial fail；FIFO/receipts/handoff/no duplicate accept/no second entity保持。

## 8. 失败与恢复

Authorization / SelectionSpec / acceptance inspection owner gap 未闭合时保持 blocked；policy/scanner unavailable 是 pre-persist hard failure，不得在 promotion 时降级；unknown effect 必须 reconcile；保留 partial committed truth；测试失败时仅修改 allowlist 内文件；rollback 永不删除 Memory / Pending / Operation truth。

## 9. 开工顺序

1. ITEM-10/12/24/19/04 owner WOs 完成 exact authorization/reconcile amendments，并通过 direct commands。
2. WO-001/003/005 done，exact imports/source/tests与direct commands通过。
3. 替换conditional symbols/tests，冻结preimages并复核direct argv；design→ready。
4. 所有 prerequisite owner WOs done 后，execution → ready。
5. 实现promoter/reconciler、fixture与test；运行focused/upstream/TS direct gates。
6. Handoff WO-007/009：提供exact service symbols、SelectionSpec/Pending-cancel/expiry/authorization/content-handoff，以及 acceptance_dispatch、draft_cleanup、draft_stage、candidate_preparation 四类 reconciliation target inspection mapping、52 cases与direct command结果；不生成artifact/evidence。
