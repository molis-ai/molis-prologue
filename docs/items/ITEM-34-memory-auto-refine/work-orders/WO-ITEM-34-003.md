# WO-ITEM-34-003 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-003</code> |
| 主题 | ITEM-04 OperationHandle-backed orchestration、progress / event projection 与 exact reconcile |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-A</code> |

## 当前结论

**不可开始开发。** ITEM-04 目前只有 operation-ref owner WO done；Operation/Attempt reducer、application Port、terminal/reconciliation 与 lease owner WOs 仍未全部完成。此 WO 不得用 <code>memory-refine-job</code> repository 替代。

| Blocker | 唯一 owner | 最小修订 | Unlock |
|---|---|---|---|
| <code>memory_refinement</code> Operation kind/admission metadata 未冻结 | ITEM-04 | additive domain extension，descriptor绑定request/source-request/policy/timing/coalescing，不改变通用terminal词表 | owner WO done；exact Contract/source/tests与direct commands通过 |
| start→OperationHandle / getProgress / cancel / target-union reconcile seam 未冻结 | ITEM-04 | public start只接受explicit并回handle；ITEM-34 application另有internal automatic dispatcher返回operation_handle或无payload advanced marker，后者不inspect；所有ordinary/reconcile transition仍由ITEM-04 reducer返回绑定ordered ITEM-34 proposal set的exact next-core proposal | owner WO done；symbols+dispatch/proposal fixtures与direct commands通过 |
| automatic command owner proof 未冻结 | ITEM-04 | read-only <code>verifyStartIntentBound</code>从durable delivery claim逐字段校验claim id/revision/request fingerprint/claimKey/digest/full intent；不把caller command当authority | owner WO done；foreign/stale/advanced/response-loss fixtures与direct commands通过 |
| authorized source snapshot / event payload consumer 未冻结 | ITEM-04 | request→EventCursor/bigint snapshot；增加<code>MemoryRefinementEventV1</code> payload与reconciliation target projection，ITEM-04仍拥有envelope/cursor | owner WO done；source/event symbols+tests与direct commands通过 |
| awaiting-confirmation cancel seam 未闭合 | ITEM-10 | 直接复用 open Pending→cancelled owner transition；late response effect=0，不生成 reject receipt | owner WO done；current Contract/source/test revision + direct commands pass |
| Operation aggregate generic transition seam 未冻结 | ITEM-04 | initial aggregate显式progress(requested source)+candidate/execution absent；owner-safe core snapshot；每次ITEM-34产canonical-key ordered三proposal，ITEM-04 core proposal只绑定set digest，single aggregate CAS/inspect all-or-none | owner WO done；foreign/stale/wrong-order/next+2/partial/recompute/direct commands通过 |
| WO-001/002 未完成 | ITEM-34 predecessors | codecs + policy service | two WOs done，direct commands pass |

## 1. 功能与目标

### 背景与用户结果

用户立即获得可追踪、可取消、可恢复的handle。重启后相同Operation仍有同一candidate checkpoint/progress/Plan/execution truth。ITEM-34拥有三个opaque extension的codec/reducer/safe projection；ITEM-04 owner snapshot同时提供core state/Attempt/Effect/deadline/lease/targets，不能torn-read或复制第二ledger。

### Exact application API

~~~ts
interface MemoryRefinementOrchestrator {
  start(input: MemoryRefinementExplicitStartCommand):
    Promise<OperationHandle<MemoryRefinementResult>>;
  dispatchAutomaticStart(input: MemoryRefinementAutomaticStartCommand):
    Promise<MemoryRefinementAutomaticStartDispatchResult>;
  getProgress(operationRef: ExactRef<"operation">):
    Promise<MemoryRefinementProgress>;
  cancel(input: MemoryRefinementCancelCommand):
    Promise<OperationHandle<MemoryRefinementResult>>;
  reconcile(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    target: MemoryRefinementReconciliationTarget;
    idempotencyKey: string;
  }): Promise<MemoryRefinementProgress>;
}

interface MemoryRefinementExplicitStartCommand {
  trigger: "explicit";
  policyRef: ExactRef<"memory-extraction-policy">;
  sources: readonly MemoryRefinementSourceRequest[];
  targetScope: MemoryScope;
  idempotencyKey: string;
  deadlineMs: number;
  abortSignal?: AbortSignal;
}

interface MemoryRefinementPipelinePort {
  run(input: {
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    progressRef: ExactRef<"memory-refinement-progress">;
    policy: MemoryRefinementPolicy;
    sourceSet: MemoryRefinementSourceSet;
    targetScope: MemoryScope;
    abortSignal?: AbortSignal;
  }): Promise<MemoryRefinementProgress>;

  reconcile(input: {
    operationRef: ExactRef<"operation">;
    progress: MemoryRefinementProgress;
    target: MemoryRefinementReconciliationTarget;
    idempotencyKey: string;
  }): Promise<MemoryRefinementProgress>;
}
~~~

Public <code>start</code>只允许explicit且不存在authority字段，返回类型始终为handle。Internal automatic adapter不得调用public start；它只能把ITEM-04 owner返回的<code>start_intent_bound</code> claim逐字段投影为Contract唯一command，再调用<code>dispatchAutomaticStart</code>。Dispatcher结果闭集只有<code>operation_handle</code>或无payload <code>claim_state_advanced</code>；后者不携claim identity/authority/callback，本WO也不调用delivery inspect。

### 非目标

不实现 extract/dedupe/promotion/trigger/public；不写 ITEM-04 journal；不定义 Attempt transitions；不把 pipeline 执行放 background untracked promise；不创建独立 Job facade。

## 2. 必要背景与系统边界

Producer：WO-009 public 与 WO-007 triggers。Consumer：WO-004～006 pipeline。Primary truth：ITEM-04 Operation/Attempt/Event。Logical projection：

- ref deterministic 绑定 operationRef；
- phase 只允许 Contract 七值；
- <code>activeAttemptRef</code> optional，历史 Attempt 不保存在当前槽位；
- counts 由 revisioned execution rows reduce；
- Operation terminal 优先；
- progress从initial aggregate起required且source binding=requested；candidate-preparation在首个draft_intent时create；execution在PlanSpec后create，后二者不可移除；
- ITEM-34按fixed key/bounds/digest closed-decode，decoded ref/revision必须等于Operation与extensionRevision；
- extension corrupt可由owner receipts形成next repair proposal，Operation missing不可从extension合成；
- projection无 source body、candidate body、raw owner，public只返回ITEM-34 safe projector结果。

Operation descriptor 初始必须绑定：kind=<code>memory_refinement</code>、owner、startRequestFingerprint、sourceRequestSetDigest、policy exact ref/fingerprint、targetScope、closed <code>MemoryRefinementStartTimingBinding</code>、coalescingIdentity，以及triggerKind+authority identity/expiry presence。Explicit两个presence=0；automatic两个presence=1，且全部字段必须byte-equal validated frozen intent。具体Operation字段由ITEM-04 owner冻结；本WO只消费。Request command truth必须把request fingerprint/timing/coalescing与Operation ref原子绑定；authorized snapshot完成后再以CAS附加resolvedStartFingerprint/sourceSetDigest，不能让大正文读取阻塞handle。Automatic command不得以current Clock/routing/authority expiry覆写descriptor。

## 3. 架构位置与调用链

~~~text
explicit command
  -> closed validate / derive owner
  -> WO-001 compute sourceRequestSetDigest + startRequestFingerprint
  -> ITEM-04 request lookup: hit -> original OperationHandle
  -> miss: WO-002 exact policy + one ITEM-04 Clock read
  -> compute timing + coalescingIdentity

automatic_start_intent command
  -> closed shape validate
  -> ITEM-04 verifyStartIntentBound against durable owner claim
     [the only allowed pre-Operation owner read]
  -> claim_state_advanced -> return payload-free advanced marker to WO-007 (stop)
  -> compare command === owner verified claim tuple
  -> WO-001 independently recompute source-request/resolved-input/start-request/intent/coalescing digests
  -> ITEM-04 Operation request lookup with the exact claimKey: hit -> original OperationHandle
  -> miss: load only the intent's exact policy revision/fingerprint
  -> consume frozen Clock/timing/effective deadline/coalescing (Clock/routing/current-expiry reads = 0)

both branches
  -> ITEM-34 supplies initial progress(requested source); candidate/execution absent
  -> atomically bind request/timing/coalescing and replay-or-start Operation/initial Attempt
     with progress rev1 plus explicit candidate/execution absence
  -> explicit start returns OperationHandle
  -> automatic dispatcher returns { outcome: operation_handle, handle }
  -> acquire owner-issued operation lease
  -> inside Operation: ITEM-04 resolve public requests to authorized snapshots
  -> WO-001 compile sourceSet + resolvedStartFingerprint
  -> generic bind_resolved_source transition commits core+three extension outcomes
  -> pipeline.run (WO-004..006)
  -> ITEM-04 append bounded MemoryRefinementEventV1 payload
  -> ITEM-04 commit terminal or reconciliation
  -> explicit start returns handle; automatic operation_handle wraps the same handle
  -> getProgress returns projection reduced against Operation truth
~~~

getProgress/cancel/reconcile先读取一个owner-safe aggregate snapshot，core与三extension envelopes由同一receipt绑定。每个ordinary/reconcile命令都走generic transition：ITEM-34产恰三条ordered proposals（包括explicit retain），ITEM-04产绑定set digest的next-core，repository在一个aggregate revision all-or-none。Source availability unknown不建target；public reconcile闭集为acceptance_dispatch、draft_cleanup、draft_stage、candidate_preparation，分别只消费对应ITEM-19/04 owner inspect proof。Physical owner不得decode/recompute或external dereference。

## 4. 技术逻辑

### Start control order

1. method boundary：public facade只可调用<code>start(explicit)</code>并获得handle；WO-007只可调用<code>dispatchAutomaticStart(automatic_start_intent)</code>并获得closed dispatch result。两者任何字段或调用面混用均在lower calls前拒绝；
2. Runtime owner/capability。Explicit校验canonical public source request shape/bounds。Automatic只做command closed shape后，立即以claim id/revision/request fingerprint/claimKey/startIntentDigest/full intent调用ITEM-04 narrow <code>verifyStartIntentBound</code>；该read-only owner call是此时唯一允许的Port call；
3. Automatic仅接受owner直接返回的<code>verified_start_intent_bound</code>，逐字段比较command/verified value/intent并重算全部digests。not_found/preimage mismatch稳定失败且inspect=0；<code>claim_state_advanced</code>只返回exact无payload marker，本WO到此停止且不inspect、不callback。Verify transport/response loss先same exact input retry；重试advanced同样只返回marker。WO-007收到marker后才从其原command取claimId+requestFingerprint inspect；
4. Explicit以public idempotency key，automatic以<code>claimKey</code>做ITEM-04 Operation request lookup；automatic必须证明该key byte-equal reserve、bindStartIntent、durable claim、intent和command中的key。Same key/fingerprint replay original handle，same key/different fingerprint conflict；hit时policy/source/Clock/routing=0；
5. Miss时explicit才resolve exact policy/default-off/deadline ceiling并只采一次ITEM-04 owner Clock，closed计算effective deadline/coalescingIdentity。Automatic只加载intent指定的exact policy revision并验证fingerprint/ceiling，直接消费frozen timing/effective deadline/coalescing；不得读取current Clock、routing/binding或authority expiry，也不得以redelivery时已过expiry拒绝；
6. ITEM-34生成initial set：progress rev1/source=requested、confirmation/seeds/targets空，candidate/execution absent；ITEM-04 request/timing/coalescing+Operation/Attempt+initial set原子提交并产生handle。Explicit start直接返回handle；automatic dispatcher返回exact operation_handle wrapper；automatic Operation descriptor必须与intent byte-equal；
7. 后续读取都从ITEM-04 aggregate snapshot验证并decode progress；不得get/create外部progress record；
8. lease；
9. Operation内执行authorized snapshot；generic bind_resolved_source CAS一次写resolved sourceSetDigest/fingerprint，之后immutable；
10. pipeline；
11. bounded event payload + terminal/reconcile；ITEM-34从aggregate extensions safe project public progress。

Source snapshot/read与Pipeline都不可在Operation/Attempt truth前运行。Public start的awaited path到step6为止；step7～11由ITEM-04 owner-tracked runner/recovery继续，禁止untracked background promise。

### Physical aggregate 与 document repository

三个logical projections没有独立record。ITEM-34 codec使用Contract literal prefixes；progress≤65,536 raw bytes，candidate/execution≤262,144。Snapshot extensions unique canonical order；generic transition恰三proposals。Create rev1、replace current+1、retain byte-exact；initial progress-only。<code>getProgress</code>只读owner aggregate并投影。

本WO的<code>projection-repository</code>名称仅保存Contract exact immutable PlanSpec、SelectionSpec与<code>createStagedDisposition/compareAndSetStagedDisposition/getStagedDispositionByBindingDigest</code> documents，不保存progress/execution。Disposition identity只由staging bindingDigest派生；same binding只允许一条revision chain。Repository只保存document，不调用ITEM-04 release；唯一release coordinator在WO-004。

### Cancel

- pre-start abort 遵循 ITEM-04 no-start/cancel 语义；
- running cancel 先验证 exact Operation revision，再调用 ITEM-04 cancel owner，随后 pipeline 收到 abort；
- phase=<code>confirmation_preparing/awaiting_confirmation</code>时先以generic aggregate transition锁定cancel或deadline truth及planned-row cleanup seeds；随后inspect ITEM-10 deterministic request，found open Pending才cancelOpen、not_created不调用；两步间crash从aggregate truth恢复，late response promotion=0；
- PlanSpec/SelectionSpec/Pending history保留；planned rows由 WO-006 的closed <code>settle_cancelled</code> command + cancellationBinding停止；
- dispatching row 不能由 cancel 标 cancel，必须 receipt reconcile；
- terminal Operation cancel 返回 owner 的 terminal/replay truth，不 reopen。

### Crash / response loss

| Window | Recovery |
|---|---|
| explicit policy/timing resolve 前 | zero Operation/effects；Clock只在首次explicit command miss采样一次 |
| automatic verify response loss | dispatcher以same exact command重调read-only verify；重试verified才继续，重试advanced只返回无payload marker；本WO永不inspect。not_found/preimage mismatch稳定失败 |
| automatic intent validation / Operation response loss | verified owner value逐字段相等后才重算；Operation ledger使用同一claimKey+startRequestFingerprint replay，并把原handle包装成operation_handle result；即使current authority已expiry也不重采Clock/routing |
| Operation response loss | same request fingerprint replay；即使 current policy/source unavailable 也返回 original truth |
| Operation committed、progress extension absent/corrupt | owner aggregate Contract mismatch；不创建外部record、不猜repair；保留core truth并交ITEM-04 owner storage recovery，恢复到byte-exact aggregate snapshot后才继续 |
| Operation committed、snapshot 未开始 | lease 后从 source_validation stage恢复，不创建第二 Operation |
| snapshot receipt response loss | 调 ITEM-04 owner lookup/replay；校验后 CAS绑定 resolved fingerprint |
| bind_resolved_source response loss | inspectTransition；committed replayresolved binding，not_committed same-key retry；不得回到requested或用哨兵 |
| initial progress extension存在、pipeline 未开始 | resolved fingerprint存在时 lease 后 run；不存在先恢复 snapshot stage |
| candidate checkpoint response loss | exact transition inspect；draft_intent/staged/checking_policy/policy_checked/checking_scan/authorized/preparing only intent-CAS winner calls lower Port；stage/prepare unknown登记各自target；prepared/rejected/finalized不重跑 |
| acceptance pipeline unknown | 保存ITEM-19 target；same unknown byte-exact。Found/not_dispatched用generic ordered three proposals+bound core single-CAS；禁止partial或physical recompute |
| draft cleanup unknown | 从durable staged-disposition record调用WO-004 coordinator；不由orchestrator直接inspect ITEM-04 resource Port |
| terminal committed、opaque extension stale | fail closed并保留已知terminal；只接受ITEM-04 owner恢复出的byte-exact aggregate snapshot，不从current facts猜写extension |
| aggregate CAS response loss | 按operationRef+transitionKey+proposalSetDigest inspect；committed replay exact core/three extension outcomes，not_committed才same-key retry |

### Concurrency

active coalescing identity统一为owner+policy exact ref/fingerprint+canonical sourceRequestSetDigest+targetScope+effectiveDeadlineAt，不包含trigger名称、signal identity或尚未读取的sourceSetDigest；只有deadline exact相同才可命中同一active Operation。Automatic使用WO-007已冻结的identity，不在WO-003再算一个current-time版本。same idempotency same fingerprint一个Operation；different fingerprint conflict。单Operation一个lease holder。lease lost后停止新effect；已dispatch先按target exact inspect reconcile。无last-write-wins。

## 5. Contract

Owner：<code>CTR-ITEM-34-003</code>；consumes <code>CTR-ITEM-34-001/002</code>与 ITEM-04 owner-frozen operation aggregate Contract。Mock 使用 scripted ITEM-04 aggregate Port 与ITEM-34 immutable-document repository；不得用 Mock 声明 Host crash durability。

Error precedence 遵循 Item Contract。global Operation / lease / storage errors 原样；ITEM-34 source / policy errors 只在对应阶段产生。pipeline 返回 contract 外 progress / event → <code>MEMORY_REFINEMENT_CONTRACT_MISMATCH</code>，且不伪造 terminal。

Automatic dispatcher的closed precedence：not_found/preimage mismatch稳定失败且inspect=0；state_advanced返回exact<code>{outcome:"claim_state_advanced"}</code>，无其他key，且本WO inspect/callback=0；verified才可进入Operation request lookup并返回exact<code>{outcome:"operation_handle",handle}</code>。Verify transport/response loss只same-command retry，重试advanced仍只返回marker。Public explicit start不暴露该union，internal marker不携authority或错误细节。

Version：orchestration / progress / event schema1。改变public explicit handle、internal automatic dispatcher result union/owner、Operation primary owner、start/coalescing fingerprint、phase/terminal、cancel/reconcile或event payload为breaking/security review。

## 6. 行为与边界

### Fixture / matrix

<code>FX-ITEM-34-003</code> header exact <code>schemaVersion,fixtureId,cases</code>，固定36 rows，不因实现拆分增减：

- positive/request-ledger replay 7；
- default-off/authority negative 5；
- cancel/timeout 4；
- crash/response-loss/restart 13（含 immediate handle、requested→resolved、candidate checkpoint、confirmation intent、single-aggregate three-extension inspect、cleanup seed/record、byte-exact unknown、current source unreadable replay）；
- CAS/lease/concurrency 5；
- corrupt/contract mismatch 2。

每row exact keys：<code>caseId,category,initialAggregate,initialDocuments,command,script,expected</code>。Oracle独立encode/decode/reduce three extensions并手写ordered proposals/ITEM-04 core/inspect；36 rows不增减。Start rows明确区分public start与internal dispatcher：explicit exact handle；verified automatic exact<code>operation_handle,handle</code>两key；advanced exact单key<code>claim_state_advanced</code>且不携command/claim/authority/error，WO-003 inspect/callback=0；not_found/preimage mismatch稳定失败。Transport loss先same-command dispatch/verify retry。Oracle证明WO-003只产marker，不执行WO-007 inspect；matching started/completed与所有非法inspect result属于WO-007 fixture。Verify成功后才独立重算resolved-input/intent并逐字段比对Operation descriptor；所有failure分支Operation/policy/Clock/routing=0，valid automatic Clock/routing=0。其余36-row source/checkpoint/confirmation/aggregate coverage不变。

### Allowlist

1. <code>packages/sdk/src/memory/refinement/application/orchestrator.ts</code>
2. <code>packages/sdk/src/memory/refinement/ports/refinement-pipeline.ts</code>
3. <code>packages/sdk/src/memory/refinement/ports/projection-repository.ts</code>
4. <code>packages/sdk/src/memory/refinement/adapters/storage-projection-repository.ts</code>
5. <code>packages/sdk/test/fixtures/item-34/operation-recovery-v1.json</code>
6. <code>packages/sdk/test/item-34/operation-orchestrator.test.ts</code>

<code>dispatchAutomaticStart</code>的唯一implementation owner是allowlist第1项；WO-007只消费该internal boundary，不得在trigger adapter复制verify、Operation lookup或dispatcher状态机。

### Denylist

其余全仓只读；禁止 ITEM-04 source、WO-001/002、pipeline 实现、Memory/Pending/policy/safety/trigger/public、package/lock、artifact/evidence。不得创建 job/attempt/event/ledger 第二 owner。

## 7. 验收

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/operation-orchestrator.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-04/operation-state.test.ts","packages/sdk/test/item-04/operation-service.test.ts","packages/sdk/test/item-02/journal-lease.contract.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/application/orchestrator.ts","packages/sdk/src/memory/refinement/ports/refinement-pipeline.ts","packages/sdk/src/memory/refinement/ports/projection-repository.ts","packages/sdk/src/memory/refinement/adapters/storage-projection-repository.ts","packages/sdk/test/item-34/operation-orchestrator.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
~~~

Ready前将conditional symbols替换为owner完成后的exact imports并逐条通过上述direct argv；禁止wrapper，也不增加checksum/snapshot门。

DoD：

- 36 rows及call-order通过；
- default-off Operation/source/pipeline=0；
- public explicit start只回handle且不接受automatic command；internal dispatcher verified时只回operation_handle wrapper，advanced时只回无payload marker并保持inspect/callback=0。WO-007独占marker后的original-command inspect；transport loss先same-command retry。跨expiry复用原timing/request/coalescing且Clock/routing read=0；
- no duplicate Operation/Attempt/aggregate extension；
- cancel/timeout/lease/response-loss/unknown 矩阵闭合；
- 所有ordinary/reconcile commands用generic seam；ITEM34生成/验证ordered three proposals，ITEM04绑定set digest/next core并single-CAS all-or-none；found/not_dispatched与same unknown闭合，foreign/stale/wrong-order/next+2/external-deref/recompute拒绝；
- staged-disposition repository以bindingDigest唯一，WO-003不直接release；
- extension decoder/projector output frozen/no body；
- static owner scan 无 job/Operation/Event repository；
- diff exact allowlist。

## 8. 失败与恢复

Upstream Operation source drift → 停止不写；pipeline 未装配 → capability unavailable 且不假 terminal；opaque extension corrupt → storage corrupt/contract mismatch，保留 Operation core truth且不建外部repair ledger；unknown pipeline effect → reconciliation；测试失败只改 allowlist。回滚不删除 ITEM-04 Operation truth。

## 9. 开工顺序

1. ITEM-04 accepts exact Operation/Attempt/application/reconcile/lease source。
2. WO-001/002 done，owner Contracts/source/tests与direct commands通过。
3. 替换conditional trigger/operation symbols并复核direct argv；design→ready。
4. 前置 owner WOs done 且 6 target 无冲突，execution→ready。
5. 实现Port/repository/orchestrator/fixture/test，跑focused+upstream+TS direct gates。
6. Handoff WO-004/006/007：exact PipelinePort、request/timing/resolved fingerprint binding、projection schema、36 rows与direct command结果；无artifact/evidence。
