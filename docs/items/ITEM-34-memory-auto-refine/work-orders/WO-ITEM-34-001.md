# WO-ITEM-34-001 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-001</code> |
| 主题 | three-extension closed codecs、canonical digests 与 generic aggregate transition reducers |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-A</code> |

## 当前结论

**不可开始开发。** 纯 domain scope 已闭合，但它引用的 ITEM-04 Operation/Attempt/source/read/cleanup types 与 ITEM-19 MemoryScope/RetentionPolicy/refinement candidate/acceptance types 的 owner WOs 尚未完成。执行者不能复制这些类型或按当前 draft 字段实现。

最小解锁：

| Gap | 唯一 owner | 最小修订 | Exact unlock |
|---|---|---|---|
| Operation / Attempt / Effect / EventCursor / OperationHandle / bounded read / cleanup semantics 未冻结 | ITEM-04 / ITEM-10 | 完成对应 domain/source lifecycle Contract owner WO | owner WO done；exact import symbols、versions与direct commands通过 |
| MemoryScope / RetentionPolicy / refinement candidate preparation / acceptance / inspect 未冻结 | ITEM-19 | 完成 shared DTO 与 <code>memory_refinement_v1</code> candidate lifecycle/recovery owner WO；generic consent route拒绝该discriminator | owner WO done；current Contract/source/tests与ITEM-34 byte-consistent，direct commands通过 |
| ITEM-34 target files absent | 本 WO | 仅在上述 owner Contracts 完成后创建allowlist四文件 | 所有preflight通过，状态再改ready/ready |

## 1. 功能与目标

### 背景

自动提炼会接触 caller input、模型/规则输出与跨 Item receipts。若第一层 codec 允许 extra/accessor/Proxy/float/无界数组，后续 policy、digest 与 promotion gate 都无法证明相同 preimage。Adeptify Nexus 的 exact source/version 与 Pi 的 durable boundary 都说明：先冻结 closed data，再进入任何 I/O。

### 用户结果

- 相同 policy / ITEM-04 owner-issued authorized snapshots / candidate / PlanSpec / SelectionSpec / execution command 在所有 Runtime 得到 byte-identical digest 与 decision；source-set codec 只做 deterministic projection，不拥有 authorization truth。
- 恶意或漂移输入在任何 repository/provider/Memory call 前被拒绝。
- execution row 恢复只依赖 immutable PlanSpec、closed command 与 owner receipts，不依赖模型名称、clock、path 或 object identity。

### 目标

实现 ITEM-34 Contract 第 2～4、7 节的纯函数：

~~~ts
declare function parseMemoryRefinementPolicy(input: unknown): MemoryRefinementPolicy;
declare function parseMemoryRefinementTriggerPolicyBinding(input: unknown): MemoryRefinementTriggerPolicyBinding;
declare function parseMemoryRefinementSourceSet(input: unknown): MemoryRefinementSourceSet;
declare function parseMemoryRefinementAuthorizedUtf8ReadCapability(input: unknown): MemoryRefinementAuthorizedUtf8ReadCapability;
declare function parseMemoryRefinementAuthorizedUtf8ReadInspection(input: unknown): MemoryRefinementAuthorizedUtf8ReadInspection;
declare function parseMemoryRefinementPendingDraftResourceBinding(input: unknown): MemoryRefinementPendingDraftResourceBinding;
declare function parseMemoryRefinementPendingDraftCleanupOutcome(input: unknown): MemoryRefinementPendingDraftCleanupOutcome;
declare function parseMemoryRefinementPendingDraftStageInspection(input: unknown): MemoryRefinementPendingDraftStageInspection;
declare function parseMemoryRefinementCandidatePreparationInspection(input: unknown): MemoryRefinementCandidatePreparationInspection;
declare function parseMemoryRefinementPendingRequestDescriptor(input: unknown): MemoryRefinementPendingRequestDescriptor;
declare function parseMemoryRefinementPendingConfirmationBinding(input: unknown): MemoryRefinementPendingConfirmationBinding;
declare function parseMemoryRefinementStagedDispositionRecord(input: unknown): MemoryRefinementStagedDispositionRecord;
declare function parseMemoryRefinementCandidatePreparationReceipt(input: unknown): MemoryRefinementCandidatePreparationReceiptV1;
declare function parseMemoryRefinementExtractResult(input: unknown): MemoryRefinementExtractResult;
declare function parseMemoryPromotionPlanSpec(input: unknown): MemoryPromotionPlanSpec;
declare function parseMemoryPromotionSelectionSpec(input: unknown): MemoryPromotionSelectionSpec;
declare function parseMemoryPromotionExecutionProjection(input: unknown): MemoryPromotionExecutionProjection;
declare function parseMemoryPromotionExecutionCommand(input: unknown): MemoryPromotionExecutionCommand;
declare function parseMemoryRefinementCandidatePreparationExtensionState(input: unknown): MemoryRefinementCandidatePreparationExtensionState;
declare function parseMemoryRefinementProgressExtensionState(input: unknown): MemoryRefinementProgressExtensionState;
declare function parseMemoryRefinementOpaqueOperationExtensionPayload(input: unknown): MemoryRefinementOpaqueOperationExtensionPayload;
declare function parseMemoryRefinementOperationAggregateSnapshot(input: unknown): MemoryRefinementOperationAggregateSnapshot;
declare function parseMemoryRefinementInitialOperationExtensionSet(input: unknown): MemoryRefinementInitialOperationExtensionSet;
declare function parseMemoryRefinementAggregateTransitionCommand(input: unknown): MemoryRefinementAggregateTransitionCommand;
declare function parseMemoryRefinementOperationExtensionTransitionProposal(input: unknown): MemoryRefinementOperationExtensionTransitionProposal;
declare function parseMemoryRefinementReconciliationTarget(input: unknown): MemoryRefinementReconciliationTarget;
declare function encodeMemoryRefinementCandidatePreparationExtension(input: MemoryRefinementCandidatePreparationExtensionState): MemoryRefinementOpaqueOperationExtensionPayload;
declare function decodeMemoryRefinementCandidatePreparationExtension(input: MemoryRefinementOpaqueOperationExtensionPayload): MemoryRefinementCandidatePreparationExtensionState;
declare function encodeMemoryPromotionExecutionExtension(input: MemoryPromotionExecutionProjection): MemoryRefinementOpaqueOperationExtensionPayload;
declare function decodeMemoryPromotionExecutionExtension(input: MemoryRefinementOpaqueOperationExtensionPayload): MemoryPromotionExecutionProjection;
declare function encodeMemoryRefinementProgressExtension(input: MemoryRefinementProgressExtensionState): MemoryRefinementOpaqueOperationExtensionPayload;
declare function decodeMemoryRefinementProgressExtension(input: MemoryRefinementOpaqueOperationExtensionPayload): MemoryRefinementProgressExtensionState;
declare function computeMemoryRefinementPolicyFingerprint(input: PolicyFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementRulesetFingerprint(input: RulesetFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementTriggerPolicyBindingFingerprint(input: TriggerPolicyBindingFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementPolicyMutationCommandFingerprint(input: PolicyMutationCommandFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementTriggerBindingCommandFingerprint(input: TriggerBindingCommandFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementSourceRequestSetDigest(input: SourceRequestSetDigestInput): Sha256Digest;
declare function computeMemoryRefinementSourceSetDigest(input: SourceSetDigestInput): Sha256Digest;
declare function computeMemoryRefinementSourceAnchorSetDigest(input: SourceAnchorSetDigestInput): Sha256Digest;
declare function computeMemoryRefinementSourceFingerprint(input: SourceFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementAuthorizedUtf8ReadCapabilityFingerprint(input: AuthorizedUtf8ReadFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementRuleFactDigest(input: RuleFactDigestInput): Sha256Digest;
declare function computeMemoryRefinementProductFunctionTerminalBindingDigest(input: ProductFunctionTerminalBindingDigestInput): Sha256Digest;
declare function computeMemoryRefinementPendingDraftResourceBindingDigest(input: PendingDraftResourceBindingDigestInput): Sha256Digest;
declare function computeMemoryRefinementPendingDraftStageRequestFingerprint(input: PendingDraftStageRequestFingerprintInput): Sha256Digest;
declare function deriveMemoryRefinementPendingDraftStageIdempotencyKey(input: Sha256Digest): string;
declare function computeMemoryRefinementPendingDraftCleanupCommandFingerprint(input: PendingDraftCleanupCommandFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementPendingDraftReleaseRequestFingerprint(input: PendingDraftReleaseRequestFingerprintInput): Sha256Digest;
declare function deriveMemoryRefinementPendingDraftCleanupIdempotencyKey(input: Sha256Digest): string;
declare function deriveMemoryRefinementPendingDraftReleaseIdempotencyKey(input: Sha256Digest): string;
declare function computeMemoryRefinementStagedDispositionIdentityDigest(input: StagedDispositionIdentityInput): Sha256Digest;
declare function deriveMemoryRefinementStagedDispositionId(input: Sha256Digest): string;
declare function computeMemoryRefinementCandidateDraftIntentDigest(input: CandidateDraftIntentDigestInput): Sha256Digest;
declare function computeMemoryRefinementCandidateAuthorizedFactsDigest(input: CandidateAuthorizedFactsDigestInput): Sha256Digest;
declare function computeMemoryRefinementCleanupRequiredSeedDigest(input: CleanupRequiredSeedDigestInput): Sha256Digest;
declare function computeMemoryRefinementBusinessOutcomeDigest(input: BusinessOutcomeDigestInput): Sha256Digest;
declare function computeMemoryRefinementCandidateRejectionSemanticBasisDigest(input: CandidateRejectionSemanticBasisDigestInput): Sha256Digest;
declare function computeMemoryRefinementCandidateRejectionDigest(input: CandidateRejectionDigestInput): Sha256Digest;
declare function computeMemoryRefinementManualConfirmationCommandFingerprint(input: ManualConfirmationCommandFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementItem10RequestFingerprint(input: Sha256Digest): Sha256Digest;
declare function deriveMemoryRefinementItem10IdempotencyKey(input: Sha256Digest): string;
declare function computeMemoryRefinementConfirmationIntentDigest(input: ConfirmationIntentDigestInput): Sha256Digest;
declare function computeMemoryRefinementExtractorOutputDigest(input: ExtractorOutputDigestInput): Sha256Digest;
declare function computeMemoryRefinementProposalDigest(input: ProposalDigestInput): Sha256Digest;
declare function deriveMemoryRefinementProposalId(input: Sha256Digest): string;
declare function computeMemoryRefinementAuthorityBindingDigest(input: AuthorityBindingDigestInput): Sha256Digest;
declare function computeMemoryRefinementCandidatePreparationFingerprint(input: CandidatePreparationFingerprintInput): Sha256Digest;
declare function deriveMemoryRefinementCandidatePreparationIdempotencyKey(input: Sha256Digest): string;
declare function computeMemoryRefinementCandidateSetDigest(input: CandidateSetDigestInput): Sha256Digest;
declare function computeMemoryPromotionPlanDigest(input: PromotionPlanDigestInput): Sha256Digest;
declare function computeMemoryPromotionRowIdentityDigest(input: PromotionRowIdentityInput): Sha256Digest;
declare function deriveMemoryPromotionRowId(input: Sha256Digest): string;
declare function computeMemoryPromotionRowDigest(input: PromotionRowDigestInput): Sha256Digest;
declare function computeMemoryPromotionLimitDispositionDigest(input: PromotionLimitDispositionDigestInput): Sha256Digest;
declare function computeMemoryPromotionSelectionBudgetDigest(input: PromotionSelectionBudgetDigestInput): Sha256Digest;
declare function computeMemoryPromotionSelectionDigest(input: SelectionDigestInput): Sha256Digest;
declare function computeMemoryPromotionExecutionCommandFingerprint(input: ExecutionCommandFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementOperationExtensionPayloadDigest(input: OperationExtensionPayloadDigestInput): Sha256Digest;
declare function computeMemoryRefinementInitialOperationExtensionSetDigest(input: InitialOperationExtensionSetDigestInput): Sha256Digest;
declare function computeMemoryRefinementAggregateTransitionCommandDigest(input: AggregateTransitionCommandDigestInput): Sha256Digest;
declare function computeMemoryRefinementOperationExtensionTransitionProposalDigest(input: OperationExtensionTransitionProposalDigestInput): Sha256Digest;
declare function computeMemoryRefinementOrderedExtensionProposalSetDigest(input: OrderedExtensionProposalSetDigestInput): Sha256Digest;
declare function computeMemoryRefinementAggregateTransitionProposalSetDigest(input: AggregateTransitionProposalSetDigestInput): Sha256Digest;
declare function deriveMemoryRefinementAggregateTransitionKey(input: Sha256Digest): string;
declare function computeMemoryPromotionDispatchFingerprint(input: PromotionDispatchInput): Sha256Digest;
declare function deriveMemoryRefinementCandidateAcceptanceIdempotencyKey(input: CandidateAcceptanceIdentityInput): string;
declare function computeMemoryRefinementAutomaticStartResolvedInputDigest(input: AutomaticStartResolvedInputDigestInput): Sha256Digest;
declare function computeMemoryRefinementAutomaticStartIntentDigest(input: AutomaticStartIntentDigestInput): Sha256Digest;
declare function computeMemoryRefinementStartRequestFingerprint(input: StartRequestFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementResolvedStartFingerprint(input: ResolvedStartFingerprintInput): Sha256Digest;
declare function computeMemoryRefinementCoalescingIdentity(input: CoalescingIdentityInput): Sha256Digest;
declare function deriveMemoryPromotionPlanId(input: Sha256Digest): string;
declare function deriveMemoryPromotionSelectionId(input: Sha256Digest): string;
declare function deriveMemoryPromotionExecutionId(input: StableExecutionIdentityInput): string;
declare function deriveMemoryRefinementProgressId(input: StableOperationIdentityInput): string;
declare function computeMemoryRefinementReconciliationTargetDigest(input: ReconciliationTargetDigestInput): Sha256Digest;
declare function computeMemoryRefinementEventDigest(input: EventDigestInput): Sha256Digest;
declare function computeMemoryRefinementResultDigest(input: ResultDigestInput): Sha256Digest;
declare function reduceMemoryPromotionExecution(input: PromotionExecutionTransitionInput): MemoryPromotionExecutionProjection;
declare function reduceMemoryRefinementCandidatePreparation(input: CandidatePreparationTransitionInput): MemoryRefinementCandidatePreparationExtensionState;
declare function reduceMemoryRefinementProgress(input: ProgressTransitionInput): MemoryRefinementProgressExtensionState;
declare function proposeMemoryRefinementOperationExtensions(input: OperationExtensionProposalInput): readonly [MemoryRefinementOperationExtensionTransitionProposal, MemoryRefinementOperationExtensionTransitionProposal, MemoryRefinementOperationExtensionTransitionProposal];
declare function reduceMemoryRefinementCounts(rows: readonly MemoryPromotionExecutionRow[]): MemoryRefinementCounts;
~~~

### 非目标

无 repository、Clock、Operation service、source read、ProductFunction、ITEM-19 call、Pending、policy / scan Port、trigger、public facade。无 I/O、async、timer、random 或 global mutable state。

## 2. 必要背景与系统边界

生产者：ITEM-34 policy service / orchestrator / planner / promoter。消费者：WO-002～009。shared types 只 import 唯一 owner 冻结的 symbol；本 WO 不得复制 <code>MemoryScope</code>、<code>RetentionPolicy</code>、<code>MemoryCandidate</code> 或 Operation reducer。

Closed shape 要求：

- plain data object exact keys；真实 Array 无 holes；
- extra/symbol/accessor/inherited/Proxy trap exception 全部为 input invalid；
- required 字段 present 且非 undefined；
- integer safe、非-0；confidence 0..1000；source byte length 的 <code>bigint</code> 必须非负且在 policy ceiling 内；
- sources 1..16、rows 1..64、allowedKinds 1..32；
- string 按 UTF-8 bytes，不 trim、不 Unicode normalize；
- 所有string拒绝lone surrogate；不能依赖TextEncoder replacement；
- digest exact lowercase sha256；
- input 完整验证后才 copy；output detached/deep-frozen/no alias。

## 3. 架构位置与调用链

~~~text
unknown public/Port/fixture data
  -> closed parser
  -> canonical known-field bytes
  -> ITEM-02 sha256Digest
  -> frozen domain value / digest
  -> pure transition reducer
  -> caller persists through later WO owner
~~~

唯一 owner：

- 本 WO 拥有 ITEM-34 codec/digest/reducer；
- ITEM-02 拥有 SHA primitive；
- ITEM-04 拥有 Operation/Attempt；
- ITEM-19 拥有 Memory/candidate DTO。

## 4. 技术逻辑

### 控制顺序

1. outer prototype/keys/descriptors；
2. scalar type/UTF-8/bounds；
3. nested exact refs/shared DTO；
4. array density/unique/canonical order；
5. semantic invariants；
6. digest recomputation 与 caller digest exact equality；
7. detached copy + bottom-up freeze。

失败不得部分返回，不调用 SHA 直到所有 non-digest 字段 validated。

### Canonical preimage

严格复用 Item Contract 第 7 节：

- domain prefix exact；
- <code>FRAME=U32BE(length)||bytes</code>；
- integer 十进制无前导零；
- union 先 kind；optional 带 presence byte；
- arrays 先 count，再按已冻结顺序；
- authorized source snapshot 按 canonical bytes 升序；<code>EventCursor</code> 与 <code>bigint</code> 使用 owner canonical bytes / 无前导零十进制；
- proposalId只从proposalDigest派生；rowIdentityDigest只由row kind + candidate exact ref/fingerprint或proposalDigest产生，rowId只从identity派生；rowDigest再绑定identity、staging binding、decision与完整DecisionBasis，绝不参与rowId；Plan rows按rowIdentityDigest raw bytes升序，SelectionSpec按Plan顺序；
- Contract第7节全部helpers逐一export：policy/source/read/stage/cleanup/release、candidate intent/authority/preparation/set、confirmation intent/Plan/Selection、three extension codecs、initial set、generic command/ordered proposals/set/key、dispatch/reconcile/event/result。Candidate/execution/progress reducers与proposal builder只能由本WO生产；下游不得内联formula、external dereference或arbitrary next projection。
- candidate-preparation/execution/progress encoder使用三个literal domain prefix与完整fixed tuple/presence order；candidate/execution bound 262,144 raw bytes，progress 65,536。Decoder先验证key/hex/bounds/digest，再closed-parse。每次transition产恰三条unique-key proposals，顺序candidate→execution→progress；ITEM-04不得decode/re-encode。

禁止使用任意对象属性枚举、localeCompare、JSON stringify 作为 preimage owner。fixture oracle 必须独立实现，不 import production helper。

### Plan 与 execution transition

允许边：

~~~text
immutable PlanSpec(planRevision=1, DecisionBasis, rowDigest)
  + optional immutable SelectionSpec(selectionRevision=1, exact rowId+rowDigest subset)
  + revisioned ExecutionProjection
      planned --begin_dispatch--> dispatching
      planned --settle_unselected--> not_selected
      planned --settle_confirmation_rejected--> not_selected
      planned --settle_cancelled--> cancelled
      planned --settle_deadline_exhausted--> deadline_exhausted
      planned --settle_candidate_expired--> candidate_expired
      dispatching --commit_acceptance--> promoted
      dispatching --mark_reconciliation_required--> reconciliation_required
      reconciliation_required --resolve_reconciliation_promoted--> promoted
      reconciliation_required --resolve_reconciliation_safe_retry--> dispatching
~~~

PlanSpec与SelectionSpec无transition。Candidate reducer只允许draft_intent→staged→checking_policy→policy_checked→checking_scan→authorized→preparing→prepared/rejected_staged|rejected_not_staged，finalized后immutable；stage/prepare unknown只写各自target，body禁止入codec。Execution reducer只接受closed command，含pre-dispatch/limit/pipeline/deadline batch。Progress reducer拥有requested→resolved source、confirmation intent/binding、cleanup seeds与四类target。Generic proposal builder校验same snapshot/revisions、三key order与transition matrix；counts只从rows reduce。

### 并发、幂等与 crash

纯函数不拥有并发/lease/CAS/crash；这些为 N/A。它必须保证相同 input 相同 output 且无 mutable cache，因此可被上层 CAS/recovery 安全重算。传入相同 object 或 deep clone 必须一致；输入随后 mutation 不影响 output。

## 5. Contract

Owner Contract：<code>CTR-ITEM-34-001</code>；Behavior：<code>BEH-ITEM-34-050</code> 与所有依赖 canonical reducer 的 behaviors。

Error：

- public/parser malformed → <code>MEMORY_REFINEMENT_INPUT_INVALID</code>；
- production 内部已 typed value 自相矛盾、digest mismatch 或 illegal transition → <code>MEMORY_REFINEMENT_CONTRACT_MISMATCH</code>；
- shared owner parser/error 原样保留；不得 catch 重写为相近 code。

错误 message exact 等于 code，stack/cause/body/path/owner 不可见。error object immutable，recovery 分别 <code>none</code>。

## 6. 行为与边界

### Positive / boundary / negative matrix

| 类别 | Cases | Required assertions |
|---|---:|---|
| valid policies/bindings | 12 | off/manual/auto、embedded rules/function、TriggerPolicyBinding bound/unbound/revision/CAS preimages |
| valid sources/resources | 10 | EventCursor、authorized UTF-8/zero-byte、private pending resource、staged-disposition prepared(no Effect)→effect_bound→settled/reconciliation、accepted handoff recovery |
| valid extractor results | 10 | rules descriptor+facts；ProductFunction parent/child Operation linkage projection；four-field output digest |
| valid specs/transitions | 26 | Plan/confirmation intent/Selection、three extension roundtrips、candidate checkpoints、source requested/resolved、closed execution/deadline commands、generic ordered proposal set、targets/counts |
| malformed scalar/bounds | 20 | -0/NaN/float/unsafe、UTF-8 exact/+1、lone surrogate、digest casing、empty arrays、revision mismatch |
| hostile descriptors | 14 | extra/symbol/accessor/inherited/Proxy each nesting layer，public reason receipt/digest leak |
| semantic contradictions | 22 | selection outside plan、confirmation key/expiry drift、checkpoint skip/backtrack/>64/body、resolved→requested、deadline on dispatching、cleanup seed缺handoff、derived key mismatch、row cycle、arbitrary next、prepared携Effect、three-key duplicate/order/presence、foreign/stale/next+2/external ref |
| determinism | 8 | clone/order/cross-process、explicit authority presence=0、automatic presence=1、input mutation |

Fixture <code>FX-ITEM-34-001</code> header不变；<code>candidateCheckpoints</code>覆盖draft_intent/staged/checking_policy/policy_checked/checking_scan/authorized/preparing/prepared/rejected_staged/rejected_not_staged/finalized、64 exact/+1、stage/preparation unknown targets与logical revision mismatch。<code>digestKeyVectors</code>覆盖全部 Contract helper，尤其businessOutcome、candidateRejection、manualConfirmationCommand、stable progress/execution IDs及three raw codecs；证明这些preimage无self/seed/proposal-set循环。<code>executionTransitions</code>固定36 rows，覆盖initial progress-only、source bind、candidate create/replace、confirmation two-transition、pre-dispatch/limit/pipeline/deadline、ordinary/reconcile/cleanup seed remove。Three-proposal set与ITEM-04 core binding有field mutants。

<code>digestKeyVectors.candidateRejectionSemanticBasis</code>至少有两个hand-authored positive vectors：一个<code>staged</code>（full staging binding、authorized facts present、reason-specific owner proof），一个<code>not_staged</code>（full authoritative inspection、authorized facts absent、owner proof）。每个vector exact keys为<code>vectorId,input,expectedCanonicalHex,expectedDigest</code>。Mutation oracle必须逐字段杀死proposalId、proposalDigest、terminal reason、stage outcome、staging-binding每个字段、not-staged-inspection每个字段、authorized-facts presence及每个字段、owner-proof kind/digest，以及三个OPTIONAL presence bit和字段顺序的改变；staged/not_staged错误组合、digest-alias替代full tuple、extra/inherited/symbol/accessor/Proxy同样拒绝。另有exclusion vectors证明改变rejectionDigest、cleanupSeedDigest、candidateSet/extension/aggregate/proposal-set/transition key不会改变semantic basis。随后以同一full input分别重算<code>candidateRejectionSemanticBasisDigest</code>、以其作为business outcome after-state、再重算candidateRejectionDigest；任一三方不等、caller supplied basis alias或间接循环都必须在proposal/CAS前失败且lower calls=0。

<code>digestKeyVectors.manualConfirmationCommand</code>至少有一个hand-authored positive vector，并逐字段mutate stable Operation identity、Plan ref/digest、每个selected row id/digest与顺序、selection ref/digest/createdAt、promotion budget的每个字段、public key、pending expiry、Clock observedAt/ref/digest。Exclusion mutants改变expectedPendingRef、descriptor/owner receipt、ITEM-10 fp/key、intent/aggregate/extension/proposal-set bytes时manual fingerprint必须保持不变；反向依赖或循环必须失败。Oracle再从expected manual fingerprint单向计算ITEM-10 request fingerprint/key，构造owner describe input，最后证明intentDigest才因expectedPendingRef/descriptor/ITEM-10 pair变化而改变。

<code>digestKeyVectors.automaticStartIntent</code>至少有一个hand-authored positive vector，独立oracle按Contract两个literal prefix先计算<code>automaticStartResolvedInputDigest</code>，再以claimId/boundClaimRevision/claimRequestFingerprint/claimKey计算<code>automaticStartIntentDigest</code>。Every-field mutants覆盖schemaVersion、四个claim facts、owner、trigger authority identity/expiry、policy ref/fingerprint、routing fingerprint、source每个字段与canonical顺序、sourceRequestSetDigest、target、deadline、Clock ref/digest/observedAt、admission proof ref/digest、effectiveDeadlineAt、startRequestFingerprint与coalescingIdentity；alias、extra/inherited/symbol/accessor/Proxy、source乱序及任一caller digest漂移都必须在Operation call前失败。Command oracle必须script ITEM-04 narrow verification Port，从durable<code>start_intent_bound</code>逐字段返回owner value，再比对command、verified value与full frozen intent；foreign/stale/changed claim或verify response loss不可信时Operation/policy/Clock/routing calls=0。Oracle还证明<code>reserve.idempotencyKey===bindStartIntent.idempotencyKey===claim/intent/command claimKey===Operation request-ledger idempotencyKey</code>；任一key替换/后缀/派生mutant失败。

### Exact write allowlist

1. <code>packages/sdk/src/memory/refinement/domain.ts</code>
2. <code>packages/sdk/src/memory/refinement/digest.ts</code>
3. <code>packages/sdk/test/fixtures/item-34/domain-policy-v1.json</code>
4. <code>packages/sdk/test/item-34/domain-policy.test.ts</code>

### Denylist

除上述四文件外全仓只读。特别禁止 package/lock、ITEM-02/04/19 source、public entrypoint、repository/adapter、artifact/evidence 目录、generated manifest、node_modules。

## 7. 验收

所有命令 <code>cwd="."</code>、expected exit=0；不用 package-manager wrapper 或网络。

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/domain-policy.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/domain.ts","packages/sdk/src/memory/refinement/digest.ts","packages/sdk/test/item-34/domain-policy.test.ts"],"timeoutMs":120000,"expectedExitCode":0}
{"cwd":".","argv":["node","scripts/check-architecture.mjs"],"timeoutMs":120000,"expectedExitCode":0}
~~~

Fixture/test不得写source；focused Vitest、strict TS与architecture direct argv就是本WO的验收门，不增加checksum、snapshot或独立manifest流程。

Definition of Done：

- 122-case matrix全部通过；每个hostile层至少一case；
- Contract第7节每个ITEM-34 digest/ID/key公式都有同名export、hand-authored positive vector与field mutation；WO-002～009静态扫描不得内联相同domain prefix；
- <code>computeMemoryRefinementCandidateRejectionSemanticBasisDigest</code>与Contract literal/tuple byte-exact；staged/not_staged positive vectors、every-field/presence/order/owner-proof mutants全部通过，并证明candidateRejection与businessOutcome都从full inputs独立重算相同basis而非信任alias；
- automatic start resolved-input/intent两个helpers与Contract literal/tuple byte-exact；positive vector、every-field/source-order/claim-identity/digest/key mutants通过；ITEM-04 verify是Operation前唯一允许owner read，foreign/stale/unknown时Operation/policy/Clock/routing calls=0；
- manual confirmation vector证明semantic command fingerprint只消费describe前稳定字段；ITEM-10 fingerprint/key严格单向派生，expected Pending/descriptor/owner receipt只进入intent digest，所有反向依赖/cycle mutants被杀死；
- staged disposition parser拒绝prepared携Effect；cleanup seed/record/effectBinding关系闭合。Vectors证明ITEM34 three codecs/reducers/ordered proposals与ITEM04 next-core/single aggregate CAS职责分离；initial absent→candidate/execution rev1、retain/replace、foreign/stale/wrong-order/next+2/external dereference均在write前失败；
- candidate-preparation logical revision必须等于opaque extension revision；progress/execution IDs只由stable Operation identity（execution另绑定immutable Plan identity/digest）派生，Operation revision变化不改ID；logical bytes无updatedAt，same semantic command在restart可重算同transition/proposal/key；
- fixture header/row count exact，oracle 不 import production codec/digest/reducer；
- output 全 deep-frozen/no-alias；
- forbidden import/API/Date/random/JSON stringify/locale sort 静态扫描=0；
- owner WO完成、exact imports与target preimages已冻结，diff只含allowlist。

## 8. 失败与恢复

- current owner Contract/source语义漂移：preflight停止，零写，回到Contract review；
- test 发现 shared DTO 与本文不一致：保持 incomplete，不加兼容字段；
- production source 不存在：这是预期 preimage；解锁前不得创建；
- 测试失败：修 allowlist 内 codec/test；不得改 upstream；
- 回滚：本 WO 尚无 durable schema 用户；删除新增四文件即可，但不得借回滚改 shared Contract。

## 9. 开工顺序

1. ITEM-04/19 唯一 owner 完成对应source/Contract与direct tests，冻结exact import symbols。
2. 设计 owner 把 conditional aliases 替换为 exact imports，复核direct argv。
3. 重新审阅 schema/preimage/error 是否 byte-consistent；将 design 改 ready。
4. 确认前置 owner WOs done、direct commands 通过且四 target preimage 无冲突后，才将 execution 改为 ready。
5. 实现四文件，依次跑fixture parse、focused Vitest、strict TS与architecture。
6. Handoff 给 WO-002/003：exact exported symbols、fixture schema/case counts与direct command结果；不交付额外artifact/evidence。
