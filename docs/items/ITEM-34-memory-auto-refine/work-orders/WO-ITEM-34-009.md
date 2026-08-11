# WO-ITEM-34-009 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-009</code> |
| 主题 | existing <code>@prologue/sdk/memory</code> / <code>runtime.memory.refinement</code> public extension |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-D</code> |

## 当前结论

**不可开始开发。** ITEM-19未来的public owner target是<code>packages/sdk/src/public/memory.ts</code>与<code>packages/sdk/src/composition/memory.ts</code>；当前对应extension seam的owner WO尚未完成。ITEM-34不得直接修改这两个owner file或package exports，也不得创建第二个subpath。

| Gap | Unique owner | Minimal amendment | Unlock |
|---|---|---|---|
| Memory facade extension seam | ITEM-19 | additive optional <code>refinement?: MemoryRefinementApi</code> + typed composition contribution；no second facade | owner WO done；current public/composition source/tests与direct commands通过 |
| root / package / API report | ITEM-01 | 从既有root/memory subpath re-export，并负责exports/API report/packed-tarball clean-consumer governance | owner WO done；current source/tests/API baseline与packed-consumer direct gates通过 |
| TestKit/public types | WO-001～008 | all exact surfaces frozen | predecessor WOs done；exact symbols与direct commands通过 |

## 1. 功能与目标

### 用户结果

App继续只import<code>@prologue/sdk</code>或既有<code>@prologue/sdk/memory</code>。当refinement module已装配时，<code>runtime.memory.refinement</code>提供policy、automatic TriggerPolicyBinding bind/unbind/get、OperationHandle-backed start/cancel、progress、bounded plan preview、SelectionSpec-bound confirmation、manual decision与exact reconcile；未装配时optional property absent，旧consumer行为保持不变。

### Public surface

Exact types 以 Item Contract 第 5 节为准：

~~~ts
interface MemoryFacade {
  // ITEM-19 existing methods
  readonly refinement?: MemoryRefinementApi;
}

interface MemoryRefinementApi {
  readonly policies: MemoryRefinementPolicyApi;
  start(input: {
    policyRef: ExactRef<"memory-extraction-policy">;
    trigger: "explicit";
    sources: readonly MemoryRefinementSourceRequest[];
    targetScope: MemoryScope;
    idempotencyKey: string;
    deadlineMs: number;
    abortSignal?: AbortSignal;
  }): Promise<OperationHandle<MemoryRefinementResult>>;
  getProgress(operationRef: ExactRef<"operation">):
    Promise<MemoryRefinementProgress>;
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
  cancel(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    idempotencyKey: string;
  }): Promise<OperationHandle<MemoryRefinementResult>>;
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
  reconcile(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    target: MemoryRefinementReconciliationTarget;
    idempotencyKey: string;
  }): Promise<MemoryRefinementProgress>;
}
~~~

Public method 与 Item Contract 第 5 节 byte-consistent；禁止 DTO lookalike、<code>Record&lt;string, unknown&gt;</code> 或 generic command bag。<code>start</code> 在 durable Operation 创建后立即返回 handle，不等待 extractor / candidate / promotion；长流程状态只能经 <code>getProgress</code> 与 ITEM-04 bounded event/resource surface 观察。

### Internal composition target

~~~ts
interface MemoryRefinementContribution {
  readonly api: MemoryRefinementApi;
  close(): Promise<void>;
}

declare function createMemoryRefinementContribution(
  dependencies: MemoryRefinementCompositionDependencies
): MemoryRefinementContribution;
~~~

该 factory 只用于 internal composition，不是新的 public subpath。Dependencies 必须是 typed、owner-frozen application/Port object 与 Runtime identity/Clock；禁止 provider raw callback/credential。

### 非目标

本 WO 不修改 package.json、lock 或 exports；不创建 <code>@prologue/sdk/memory-refine</code> 或 <code>runtime.memoryRefine</code>；不包含 UI / settings、generic Admin、deep import、model binding 或 artifact / evidence manifest。Internal Port / repository 不得公开。

## 2. 必要背景与系统边界

Public owner split：

- ITEM-19 拥有 <code>MemoryFacade</code> 与 memory subpath；
- ITEM-01 拥有 root / package exports / API report；
- ITEM-34 拥有 refinement public type fragment 与 contribution implementation；
- 本 WO 只写 ITEM-34 fragment / test；upstream owner 必须先接受 seam，之后才可执行。

Composition capability：

- manual baseline（Operation/source、ITEM-12 / 24 pre-persist owner receipts、ITEM-19 candidate/query/acceptance inspection、ITEM-10 confirmation、policy/projection）dependencies 全部存在 → property present；
- 任一必要的 baseline dependency 缺失 → Runtime 创建时 property absent，不存在 lazy half-module；
- ProductFunction extractor 或 scheduled trigger 可独立缺失：rules extractor/manual baseline 仍可用；请求缺失 extractor 的 policy 或对应 internal trigger 时在创建 Operation 前返回 capability unavailable；
- <code>close</code> 停止接收新调用，并把 shutdown 委托给 Operation owner；不删除 Memory / policy / plan truth。

## 3. 架构位置与调用链

~~~text
App import @prologue/sdk
  -> ITEM-01 root createRuntime
  -> ITEM-19 compose MemoryFacade
  -> optional owner-frozen MemoryRefinementContribution
       -> ITEM-34 policy/orchestrator/pipeline/planner/promoter
       -> upstream Ports
  -> runtime.memory.refinement?
  -> bounded receipt/event results
~~~

Public facade 不包含 storage / network / state-machine 逻辑；它只校验并转换 public DTO，然后调用 application service。Consumer 不得 deep import。

## 4. 技术逻辑

### Composition order

1. Runtime 校验 identity / Clock / storage / Memory / Operation 可用；
2. 为 owner lane 分别建立且仅建立一个 policy repository 与一个 immutable-document repository（PlanSpec / SelectionSpec / staged disposition）；progress/execution不存在外部repository；
3. 装配owner Contracts完成后的ITEM-04 owner-neutral automatic delivery/Operation、authorized snapshot+repeatable bounded UTF-8 read/inspect、pending-draft binding exact-get + full-binding cleanup Effect reserve/replay（pure owner proof only）/release、generic Operation aggregate transition core proposal与single aggregate Port，ITEM-12 policy、ITEM-24 scan、ITEM-19 refinement-route preparation/query/acceptance/inspection与ITEM-10 confirmation adapters；
4. 仅在 direct dependency 可用时装配 ProductFunction extractor 与 internal trigger adapters；不装配 composite gate；
5. 构建 policy → OperationHandle orchestration → source/pipeline → draft/stage/policy/scan/prepare winner-CAS checkpoints → planner/PlanSpec limit disposition → ITEM-10 describeRequest/confirmation intent/SelectionSpec/Pending binding → pre-dispatch/limit/failureMode batch transitions → promoter/four-target reconcile → WO-004 coordinator。ITEM-34从同一aggregate snapshot生成candidate-preparation/execution/progress三条canonical proposals；ITEM-04只绑定set digest并single-CAS core+extensions。禁止multi-record CAS、resolution-only CAS、external projection dereference、physical semantic recompute与WO-006 direct resource adapter；
6. 冻结 API object 与 contribution；
7. 将 contribution 传给 ITEM-19 owner-frozen seam；
8. 所有 required module ready 后才发布 Runtime。

Factory failure 时，按逆序关闭已创建的 owner resource，且不得发布 half-initialized facade。禁止 module-global singleton / map。

### Public validation / owner

Owner 始终由 Runtime 派生。Public start 的 trigger 严格为 <code>explicit</code>，source request 只携带 exact identity/range，必须由 ITEM-04 解析为 authorized snapshot；不接受 caller digest、auto signal authority field。App selection 只经 <code>requestManualConfirmation</code> 的 exact rowId + rowDigest subset 形成 SelectionSpec；<code>applyManualDecision</code> 只接受 receipt 与 plan / selection preimages，不接受 caller candidate list。所有 input 在 application call 前完成复制与校验；output 是 deeply frozen safe projection。

Automatic trigger配置只经<code>policies.bindAutomaticTrigger/unbindAutomaticTrigger/getAutomaticTriggerBinding</code>写读ITEM-34唯一revisioned row，且只能绑定same-owner exact policy ref/fingerprint。Public start仍不能伪造automatic signal；owner-issued signal也不能携policyRef。<code>getPlanPreview</code>只返回closed<code>MemoryPromotionReasonV1</code>与safe refs/summary，不投影internal DecisionBasis、policy/scan/query receipts、authority/evidence/capability digests或body。

### Capability and errors

- property absent 只表示 module 未安装；
- property present，但 selected extractor / internal trigger dependency 缺失 → 在创建 Operation 前返回 global capability unavailable；
- public error 保留 Item / global code；
- composition config invalid → 返回 Runtime options / capability owner error，而非 memory refinement business error；
- error 不包含 raw dependency name / path / model。

### Concurrency / close / restart

API method委托既有CAS/lease/idempotency owner。Cancel只接受exact Operation revision；reconcile重算closed targetDigest。Acceptance只消费ITEM-19 found/not_dispatched proof；same-key unknown必须byte-exact replay且target不变。ITEM-34从一个owner-safe aggregate snapshot验证/decode并按唯一closed transition union生成ordered三extension proposals；ITEM-04产绑定transition kind/command digest/proposal-set digest的完整next-core proposal，repository以一个aggregate revision byte-for-byte all-or-none commit/inspect。Initial create显式为progress rev1 requested-source binding、candidate-preparation/execution absent；source resolved后以<code>bind_resolved_source</code>一次绑定且不可漂移。Candidate stage/authorize/prepare全经same-aggregate checkpoint；manual path先CAS confirmation intent，再create/replay SelectionSpec/Pending，第二CAS绑定Pending并终结outside-selection rows。Public execution/progress由ITEM-34 decoder/projector读取extensions。

每个post-stage业务结果先由aggregate transition写完整cleanup seed；CAS loser不得创建disposition或Effect。Winner/restart才调用WO-004唯一coordinator，依次create/replay prepared、reserve pure owner proof、验证并本地派生完整effectBinding/release fingerprint、effect_bound、以完整effectBinding request/inspect release、settled后用generic transition移除seed。Promoted业务结果不回退，但seed未settled前Operation/result不得声称lifecycle complete；cleanup unknown时record/seed/progress/core共享同一target。Rejected draft始终复用proposal-subject record。Generic attempt/Effect proof、target cast、WO-006 direct resource Port、foreign/stale/wrong-key/next+2、external dereference、semantic recompute与partial commit均禁止。Restart从Operation aggregate、PlanSpec、SelectionSpec、staged dispositions、targets与owner receipts重开truth；callback/Mock state不持久化。

### Compatibility/version

- optional additive property 只有在 API governance 通过后，才可作为既有 Memory public major 的 minor change；
- optional → always-present、移动 path、重命名 / 重构 method、暴露 Port 均属于 breaking change；
- 只有 closed parser / version negotiation 接受时，新增 DTO optional field 才是 minor change；
- 旧 consumer 不使用该 property 时，编译与运行行为保持不变。

## 5. Contract

Owner：<code>CTR-ITEM-34-009</code>；消费全部 ITEM-34 Contract，以及 ITEM-01/19 public governance。真实 consumer 是嵌入 SDK 的 App 与后续 example；Mock consumer 是经 ITEM-01 owner-frozen testing surface 暴露的 WO-008 factory。

Public/Port/Mock/consumer/version six elements：

| Element | Exact target |
|---|---|
| public | existing Memory optional refinement property |
| application | policies/orchestrator/promotion services |
| Ports | internal typed dependencies, none public |
| Mock | 通过 production-compatible factory 暴露同一 facade，并排除 Host-only claims |
| consumers | root runtime/memory subpath/clean TS consumer |
| version | follows <code>@prologue/sdk/memory</code> public major; refinement contract1 |

## 6. 行为与边界

### Composition/public matrix

32 exact cases：

- property absent/old consumer 3；
- OperationHandle / getProgress / bounded event/result 4；
- preview / SelectionSpec / manual full composition 6；
- TriggerPolicyBinding bind/unbind/default-none/signal-policy-forgery 3；
- preview internal receipt/digest redaction 1；
- auto owner-receipt / extractor / trigger capability gaps 4；
- invalid config/factory unwind 3；
- authorized source/zero-byte/replay/owner/copy/deep-freeze/error redaction 3；
- concurrent close/restart/single-aggregate core+ordered three-extension ordinary/reconcile transitions + aggregate-first staged-cleanup recovery 2；
- root/memory subpath/API report/packed clean consumer 3。

本 WO 不新建 fixture，而是复用 FX-001/002/003/006/008。Public package test 必须消费 ITEM-01 owner 产出的 exact packed tarball candidate，在临时 OS directory 中以 Node 直接 extract，并用 owner-frozen strict TS clean-consumer runner 编译/执行 root 与 memory subpath；禁止 workspace source fallback、deep import、network、install 或 package-manager wrapper。测试后删除临时目录；repo write count 必须为 0。

### Allowlist

1. <code>packages/sdk/src/memory/refinement/public.ts</code>
2. <code>packages/sdk/src/memory/refinement/composition.ts</code>
3. <code>packages/sdk/test/item-34/composition.test.ts</code>
4. <code>packages/sdk/test/public/memory-refinement-package.test.ts</code>

### Denylist

其余全仓只读，特别禁止修改 <code>packages/sdk/src/public/memory.ts</code>、<code>packages/sdk/src/composition/memory.ts</code>、root/index/package/lock/API report output、WO-001～008、upstream Item、UI、example、artifact/evidence。Upstream owner amendment 必须先由 owner WO 完成并通过 direct commands，不得偷渡进本 WO allowlist。

## 7. 验收

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/composition.test.ts","packages/sdk/test/public/memory-refinement-package.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/parity-adversarial.test.ts","packages/sdk/test/governance/api-report.test.ts","packages/sdk/test/governance/package-integrity.test.ts","packages/sdk/test/governance/architecture.test.ts"],"timeoutMs":480000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/public.ts","packages/sdk/src/memory/refinement/composition.ts","packages/sdk/test/item-34/composition.test.ts","packages/sdk/test/public/memory-refinement-package.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
{"cwd":".","argv":["node","scripts/check-architecture.mjs"],"timeoutMs":120000,"expectedExitCode":0}
{"cwd":".","argv":["node","scripts/test-packed-consumer.mjs","--package","packages/sdk","--fixture","packages/sdk/test/fixtures/item-34/clean-consumer","--entrypoints","@prologue/sdk,@prologue/sdk/memory","--no-install","--no-network"],"timeoutMs":300000,"expectedExitCode":0}
~~~

最后一条argv是ITEM-01 owner的required conditional gate；当前script/fixture尚未由owner WO完成，因此不得据此宣称ready。Ready前必须以owner的真实direct Node argv替换，并核对public/API current source、generated API baseline与target preimage。Clean consumer必须直接运行Node/strict TS，不使用package-manager wrapper，也不执行network/install；不增加tarball checksum、全树snapshot或独立manifest门。

DoD：

- 32 composition cases；
- old consumer unchanged, optional absence exact；
- start/cancel返回OperationHandle；policies、progress/preview/SelectionSpec、acceptance-vs-cleanup surface byte-consistent；ITEM19-only found/safe-retry与byte-stable unknown闭合，ITEM34 ordered candidate-preparation/execution/progress proposals + ITEM04 bound next-core proposal只由一个Operation aggregate revision原样all-or-none提交；
- composition只有一个WO-004 staged-disposition coordinator；business outcome+cleanup seed先aggregate commit，CAS loser lower calls=0，winner/restart才prepared→Effect reserve→effect_bound→request/inspect release→settled→seed removal；requestRelease携完整validated effectBinding，rejected proposal subject闭合；zero-byte及same-capability replay/inspect依赖完整；
- confirmation intent在SelectionSpec/Pending前唯一reserve，冻结owner descriptor/expected ref、selection createdAt、remaining budget、expiry/Clock/request facts；cancel/timeout aggregate terminal+seeds先于ITEM-10 cancelOpen；delivery completed优先历史replay，start_intent_bound/started跨expiry复用原start，routing_bound仍走current expiry gate；
- maxPromotions 0/exact/+1、promotion_limit_reached、pre_dispatch_gate_failed、pipeline_stopped与policy stale stable code均有safe public projection；logical progress/execution无内部updatedAt；
- automatic signal不能选择policy；preview不泄漏internal receipts/digests/body；
- manual / pre-persist owner-receipt 路径可用；optional extractor / trigger 在创建 Operation 前失败；
- 所有 API object frozen，且不存在 owner override / deep import；
- API report/package/architecture/packed-tarball clean consumer pass，且无 workspace source fallback；
- diff只落allowlist；测试不写repo source；
- 不新增 subpath，不修改 package，不生成 artifact / evidence，也不绑定模型。

## 8. 失败与恢复

Upstream seam absent / drift 时保持 blocked；factory partial failure 只 unwind process resource；Runtime close / restart 委托 owner truth；API report 出现 breaking diff 时必须进行 Contract review，不扩大 allowlist；test temporary cleanup 不得在 repo 留下 artifact。

## 9. 开工顺序

1. ITEM-19完成optional extension/contribution seam；ITEM-01完成root/export/API governance。
2. WO-001～008 done，exact imports与direct commands通过。
3. 替换DTO placeholder/direct import；冻结target/API baseline并复核direct argv，design→ready。
4. 所有真实 prerequisite owner WOs done 且无 owner overlap 后，execution → ready。
5. 实现public fragment/composition/test；运行focused/parity/governance/TS/architecture/clean-consumer direct gates。
6. Handoff Item completion：提供changed files、API report diff、32 case results、direct command结果与unresolved optional capabilities；不生成artifact/evidence directory。
