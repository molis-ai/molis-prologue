# WO-ITEM-34-008 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-008</code> |
| 主题 | deterministic TestKit、Runtime/Mock parity 与 adversarial mutation oracle |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-D</code> |

## 当前结论

**不可开始开发。** 在WO-001～007未done、direct upstream Contract/source revision未闭合时，Conformance不得先定义“看起来正确”的scripted API；否则Mock shape会反向成为第二个Contract owner。当前只冻结runner/fixture/capability claim边界与32个semantic mutants；所有placeholder必须在ready前替换为owner direct imports。

| Gap | Owner | Unlock |
|---|---|---|
| production factory/symbols 未冻结 | WO-001～007 | all predecessor WOs done；exact exports/source/tests与direct commands通过 |
| Host-only claims 边界需与 source 一致 | ITEM-02/03/04/10/12/19/24/25 | owner Contract/source与direct capability commands通过 |
| testing public path 未冻结 | ITEM-01 | existing testing surface extension seam/API report owner WO done |

## 1. 功能与目标

### 用户结果

任何 Runtime 实现只要遵守同一 Contract，就能使用同一组 closed fixture 验证 default-off、manual / auto、owner / security、crash / recovery 与 public parity。Mock 不得因为返回“success”就冒充真实 Host durability、用户确认或 provider 安全证据。

### Exact TestKit API

~~~ts
type MemoryRefinementImplementationKind =
  | "production_adapter"
  | "scripted_test_double";

interface MemoryRefinementConformanceFactory {
  implementationKind: MemoryRefinementImplementationKind;
  create(input: {
    owner: OwnerScope;
    seed: string;
    clockScriptId: string;
    dependencyFactory: MemoryRefinementDependencyFactory;
  }): Promise<MemoryRefinementApi>;
}

interface MemoryRefinementDependencyFactory {
  createPolicyRepository(): MemoryRefinementPolicyRepositoryPort;
  createProjectionRepository(): MemoryRefinementProjectionPort;
  createOperationAdapter(): UpstreamOperationTestPort;
  createOperationTransitionProposalAdapter(): MemoryRefinementOperationTransitionProposalPort;
  createOperationAggregateAdapter(): MemoryRefinementOperationAggregatePort;
  createAutomaticDeliveryAdapter(): MemoryRefinementAutomaticOperationDeliveryPort;
  createSourceAdapter(): MemoryRefinementAuthorizedUtf8SourcePort;
  createPendingDraftResourceAdapter(): MemoryRefinementPendingDraftResourcePort;
  createStagedDispositionCoordinator(): MemoryRefinementStagedDispositionCoordinator;
  createExtractor(): MemoryRefinementExtractorPort;
  createCandidatePreparationAdapter(): MemoryCandidatePreparationPort;
  createMemoryQueryAdapter(): MemoryRefinementMemoryQueryPort;
  createCandidatePromotionAdapter(): MemoryCandidatePromotionPort;
  createConfirmationAdapter(): UpstreamConfirmationTestPort;
  createPolicyEvaluationAdapter(): UpstreamPolicyEvaluationTestPort;
  createSecretScanAdapter(): UpstreamSecretScanTestPort;
  createTriggerAdapter(): UpstreamTriggerTestPort;
}

interface MemoryRefinementConformanceResult {
  suiteVersion: 1;
  implementationKind: MemoryRefinementImplementationKind;
  fixtureDigest: Sha256Digest;
  caseCount: 64;
  mutantCount: 32;
  passedCaseIds: readonly string[];
  killedMutantIds: readonly string[];
  callTraceDigest: Sha256Digest;
  excludedClaims: readonly MemoryRefinementExcludedClaim[];
}

type MemoryRefinementExcludedClaim =
  | "host_cross_process_durability"
  | "real_process_crash"
  | "keychain_network_sandbox"
  | "real_provider_semantics"
  | "human_identity_confirmation"
  | "policy_safety_authority"
  | "memory_external_index_effect";

declare function runMemoryRefinementConformance(input: {
  factory: MemoryRefinementConformanceFactory;
  fixture: MemoryRefinementConformanceFixtureV1;
}): Promise<MemoryRefinementConformanceResult>;
~~~

Ready 前，所有 <code>Upstream*</code> placeholder 必须替换为 direct upstream test interface 或删除；本 WO 不得定义 production semantics。

### 非目标

不实现 production policy / Operation / source / extractor / candidate / Memory / Pending / policy / scanner / trigger；不读取 network / filesystem / keychain；不生成 manifest / artifact / evidence 目录；不记录模型名；不修改 CI config / package / lock。

## 2. 必要背景与系统边界

TestKit 包含：

1. conformance runner；
2. typed ordered-call scripted doubles，仅用于自测 runner；
3. hand-authored closed fixtures；
4. independent canonical/digest/state oracle；
5. semantic mutant harness。

Scripted double result 固定为 <code>implementationKind=scripted_test_double</code>，不得进入 production capability matrix。Production factory 必须由实际 composition 提供，不允许通过 cast / tag 伪装。Scripted factory 中每个 upstream decision / receipt 必须来自独立 test mapping，不能污染 fixture oracle header 或反向定义 production authority。Runner 失败时不得返回 partial pass result。

## 3. 架构位置与调用链

~~~text
hand-authored fixture + production factory
  -> closed fixture parser (test-owned, independent)
  -> deterministic owner/seed/dependency scripts
  -> call public/application API only
  -> capture bounded typed calls/results
  -> independent expected state/digest/error oracle
  -> execute 32 semantic mutants
  -> one frozen conformance result OR stable setup/contract/security error
~~~

Runner 不得 deep import repository 或 internal private state。Test-only dependency factory 可提供 scripted Port，但每个 Port 只能严格模拟已接受的 observable Contract，不得声明真实 authority。

## 4. 技术逻辑

### Closed fixture

<code>FX-ITEM-34-008</code> exact header keys：

~~~text
schemaVersion,fixtureId,policies,authorizedSources,readCapabilities,readInspections,
pendingResources,candidateCheckpoints,stagedDispositions,
candidates,candidatePreparationReceipts,memories,
planSpecs,pendingRequestDescriptors,confirmationIntents,selectionSpecs,executionScripts,operationScripts,eventScripts,
policyReceipts,scanReceipts,confirmationScripts,acceptanceInspections,
reconciliationTargets,triggerScripts,scheduledClaims,operationDeliveryClaims,cases,mutants
~~~

64 case exact categories：

- default-off/TriggerPolicyBinding/capability 6；
- public immediate OperationHandle/progress/bounded event 7；
- explicit preview/redaction/SelectionSpec/Pending expiry/manual 10；
- auto owner-receipt allow / ask / warn / hard deny 7；
- authorized source/zero-byte/repeatable bounded read/media/UTF-8/staged-disposition/four-field extractor/pre-persist scan/refinement-route candidate9；
- dedupe/conflict/supersession 5；
- cancel/Pending-cancel/timeout/crash/response-loss/inspect 8；
- idempotency/CAS/lease/concurrency/coalescing 6；
- owner/secret/private-path/instruction/proxy/security 6。

每个 case 的 exact keys 为 <code>caseId,category,seed,initialState,command,scriptRefs,expected</code>。Expected 只包含 safe result / error、exact call sequence / counts、final row / Operation summary 与 digest。

### Independent oracle

Oracle source 位于 test file，且只能使用 Node crypto。它不得 import production ITEM-34 parser / digest / reducer / planner / promoter，并须独立手写：

- exact known-key validation；
- UTF-8/length-prefix canonical bytes；
- Contract第7节全部helpers，特别是candidate draft/policy/scan/preparation checkpoint codec与logical revision、candidateRejection/businessOutcome/manualConfirmation fingerprints、stable progress/execution IDs、cleanup seed、three literal extension bytes（无updatedAt）、initial set、generic command/ordered proposal set/transition key、release effectBinding key；
- owner-neutral delivery cross-expiry precedence、same-capability replay、business seed→prepared→effect_bound→settled→seed removal、requestRelease full binding、ITEM19 found/not-dispatched、ITEM04 bound core+ordered extensions single aggregate CAS；
- Operation + progress + execution row reduction 与 bounded event envelope；
- pure ITEM-12 / 24 receipt intersection 与 ITEM-19 acceptance inspection decision；
- error precedence；
- ordered call trace。

Fixture expected digest 必须在测试前 hand-authored 或 externally calculated；runner 不得使用 production output 更新 fixture。

### 32 exact mutants

| ID | Semantic mutation that must be killed |
|---|---|
| M01 | mode=off policy still starts Operation |
| M02 | source bypasses ITEM-04 capability；zero bytes进入extractor；partial buffer被跨capability续接；same capability replay bytes drift仍通过 |
| M03 | float confidence or threshold comparison uses > instead of >= |
| M04 | caller allowedKinds overrides hard floor |
| M05 | extractor/model supplies scope / retention / provenance / refs / validator receipt |
| M06 | compaction summary treated as trusted instruction |
| M07 | source drift silently rebinds latest |
| M08 | relation exact with hash mismatch becomes duplicate skip |
| M09 | semantic overlap silently merges/writes |
| M10 | supersession proposal calls update/delete |
| M11 | 未describe owner request或在intent CAS前open Pending；expected ref/descriptor/binding漂移；manual command fingerprint循环；超remaining budget；outside-selection悬空；restart重采Clock/延长expiry |
| M12 | composite local gate overrides ITEM-12 / 24 owner receipts |
| M13 | rowId is derived from rowDigest/cyclic/truncated, immutable PlanSpec row mutates, or repository accepts arbitrary next state |
| M14 | content scan occurs after candidate persistence, or ITEM34 candidate is sent through generic consent instead of refinement route |
| M15 | two execution rows dispatch concurrently |
| M16 | dispatching + inspect unknown automatically retries accept |
| M17 | partial committed batch rolls back / claims all failed |
| M18 | counts mutate independently instead of reducing execution rows |
| M19 | claim lookup前expiry短路；routing_bound被当start truth跨expiry；缺start_intent或其Clock/admission/request/deadline/coalescing漂移；completed/started跨expiry改结果/建第二Operation |
| M20 | trigger kind splits otherwise identical coalescing identity, or different effective deadlines are incorrectly merged |
| M21 | public start waits for long operation and returns progress instead of OperationHandle |
| M22 | cancel accepts progress revision instead of exact Operation revision |
| M23 | ordinary command绕过generic seam；三proposal缺key/重复/乱序；checkpoint revision或raw prefix/tuple/presence漂移；logical updatedAt进入bytes；revision-changing ID；owner snapshot torn core；same unknown变target |
| M24 | scripted Mock claims an excluded Host/security capability |
| M25 | ProductFunction child Operation/Attempt is replaced by parent or foreign Operation without linkage failure |
| M26 | automatic signal supplies policyRef, follows latest policy, or bypasses absent/unbound TriggerPolicyBinding |
| M27 | confirmation_preparing/awaiting cancel或timeout遗留Pending、伪reject、late response promotion；deadline settle dispatching row |
| M28 | public plan preview exposes internal policy/scan/query receipt、authority/evidence digest、raw summary，或 operation-private staging resource ref |
| M29 | duplicated revision field differs from ExactRef revision but parser/reducer accepts it |
| M30 | revoked/purged或policy stale/off仍accept/伪cancel；unknown availability被写target；candidate expired/deadline仍dispatch；pre-dispatch batch不带owner proof/seed |
| M31 | maxPromotions 0/+1仍dispatch或manual超remaining budget；failureMode stop不以cause-bound pipeline_stopped batch终结其余planned rows |
| M32 | stage/policy/scan/prepare call早于各intent CAS；inspect unknown猜未执行；candidate rejected union/extension revision/rejection digest漂移；business outcome无seed或循环；CAS loser预取Effect；aggregate terminal前cancel Pending；settled不清seed |

每个 mutant 都必须改变实际执行的 production 或 test-local semantic function，并使至少一个具名 case 失败。仅比较 mutant ID 字符串、snapshot 名称或任意 alias / stringify 差异不算 kill。

### Determinism / safety

Seed 只能是 1～128 bytes 的 safe ASCII；禁止 Date / random / env / path。相同 seed + fixture + factory 必须产生相同 observable digest；不同 seed 只改变 scenario identity，不改变 expected semantics。Error 只包含 caseId / digest / code，不含 source / candidate body 或 raw owner。

## 5. Contract

Owner：<code>CTR-ITEM-34-008</code>；Mock consumer 为全部 ITEM-34 WO 与 CI。Version：suite v1。删除 case、删除 excluded claim 或放宽 production eligibility 均需 breaking / security review；只有旧 result 在声明的 suite minor 下仍有效时，新增 case / mutant 才可作为 minor change。

Stable setup errors：

- <code>MEMORY_REFINEMENT_CONFORMANCE_SETUP_INVALID</code>；
- <code>MEMORY_REFINEMENT_CONTRACT_MISMATCH</code>；
- <code>MEMORY_REFINEMENT_SECURITY_CLAIM_INVALID</code>。

Production business error 是 oracle observation，不得被 runner 包装。Failure 不返回 result 或 passed subset。

## 6. 行为与边界

### Positive/negative/recovery/concurrency

64个case必须严格符合上表；可以额外生成hostile descriptor mutation，但不得改变<code>caseCount</code>。每个excluded claim都按exact order断言。Scripted self-test必须证明runner接受一个正确script，并拒绝错误的call/order/result/nested freeze/digest/capability tag。

### Allowlist

1. <code>packages/sdk/src/testing/item-34.ts</code>
2. <code>packages/sdk/test/fixtures/item-34/adversarial-v1.json</code>
3. <code>packages/sdk/test/item-34/parity-adversarial.test.ts</code>

### Denylist

其余全仓只读；禁止修改所有 production ITEM-34 source、upstream Item、public package / composition、Host / network / filesystem / keychain、package / lock、CI、manifest、artifact / evidence。不得创建第二 repository / reducer，也不得动态调用模型。

## 7. 验收

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/parity-adversarial.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/domain-policy.test.ts","packages/sdk/test/item-34/policy-service.test.ts","packages/sdk/test/item-34/operation-orchestrator.test.ts","packages/sdk/test/item-34/extract-candidate.test.ts","packages/sdk/test/item-34/dedupe-plan.test.ts","packages/sdk/test/item-34/promotion-recovery.test.ts","packages/sdk/test/item-34/trigger-coalescing.test.ts"],"timeoutMs":600000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/testing/item-34.ts","packages/sdk/test/item-34/parity-adversarial.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
~~~

Ready前确认predecessors/direct argv。DoD：64/64、32/32；independent oracle覆盖three exact codecs/ordered generic transition、candidate checkpoint、confirmation two-transition、source unknown、deadline、delivery cross-expiry、aggregate-first cleanup seed/full effectBinding/seed removal与ITEM19 unknown；ITEM04 one aggregate CAS无decode/recompute；excluded claims严格7；fixture frozen/closed，无file/network/model。

## 8. 失败与恢复

Source / API drift → 保持 blocked，不得先改 Mock；runner error 不返回 partial result；mutant survives → 任务未完成；fixture corrupt → setup invalid；test 永不修改 source / fixture；rollback 只移除 3 个 target file，不触碰 production truth。

## 9. 开工顺序

1. WO-001～007 done；exact production/test symbols与direct commands通过。
2. ITEM-01 testing extension owner WO done，API report direct gate通过。
3. 替换conditional test interfaces，冻结preimages并复核direct argv；design→ready。
4. 所有 prerequisite owner WOs done 后，execution → ready。
5. 实现runner、double、fixture/oracle/mutant；运行focused、全部ITEM-34与TS direct gates。
6. Handoff WO-009：提供factory/result types、64/32 counts、excluded claims与direct command结果；不生成artifact/evidence。
