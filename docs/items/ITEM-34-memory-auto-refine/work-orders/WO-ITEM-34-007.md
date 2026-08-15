# WO-ITEM-34-007 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | <code>ITEM-34</code> / <code>ACT-ITEM-34-007</code> |
| 主题 | explicit、turn-terminal、session-archive、scheduled-background-job thin trigger adapters |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | <code>P1</code> / <code>REFINE-P1-C</code> |

## 当前结论

**不可开始开发。** ITEM-08/25的terminal/archive/<code>scheduled_background_job</code> typed signal/claim/ack/complete owner WOs尚未完成；ITEM-04也没有typed automatic Operation-command/idempotency delivery claim或effective-deadline active Operation lookup。不得根据Event名称、adjacent code或文件名猜trigger authority，不得在ITEM-34建delivery ledger，更不得把Runtime-lifetime heartbeat冒充durable scheduled job。

| Gap | Owner | Minimal amendment | Unlock |
|---|---|---|---|
| turn terminal signal | ITEM-08 | closed no-body signal + stable identity digest/expiry + owner-stable delivery key + exact source refs/reliable status | owner WO done；Contract/source/tests与direct commands通过 |
| session archive truth | ITEM-04/08 | archive receipt + exact range/prefix digest + identity expiry + owner-stable delivery key | owner WOs done；exact symbols与direct commands通过 |
| scheduled background job | ITEM-25 | exact <code>scheduled_background_job</code> action payload + stable delivery key + claim/lease/ack/complete/redelivery receipt ownership | owner WO done；exact symbols与direct commands通过 |
| automatic delivery / active coalescing | ITEM-04 | typed claim <code>reserve/bindRouting/bindStartIntent/bindStarted/complete/inspect</code>及WO-003 read-only <code>verifyStartIntentBound</code>；routing无start truth，start_intent冻结claim identity/唯一claimKey/Clock/admission/request/deadline/coalescing；只有verified intent/started/completed跨expiry继续 | owner WO done；current application source/tests与direct commands通过 |
| orchestration/policy binding | WO-002/003 | ITEM-34 current TriggerPolicyBinding resolve；public explicit handle + internal closed automatic dispatcher/advanced marker | predecessor WOs done；source/tests与direct commands通过 |

## 1. 功能与目标

### 用户结果

explicit 启动在其前置闭合的 slice 中始终可用；auto trigger 只在 App policy 显式允许，且 source owner 发出可信 signal 时创建 refinement Operation。重复 terminal / claim、重启 redelivery 或并发 signal 不得产生重复的 provider / candidate / Memory work。

### Conditional exact API

Ready 前，下列三种 signal 类型必须替换为上游实际 exported symbol，不得在本 WO 中定义 production type：

~~~ts
interface MemoryRefinementTriggerAdapter {
  explicit(input: {
    policyRef: ExactRef<"memory-extraction-policy">;
    sources: readonly MemoryRefinementSourceRequest[];
    targetScope: MemoryScope;
    idempotencyKey: string;
    deadlineMs: number;
    abortSignal?: AbortSignal;
  }): Promise<OperationHandle<MemoryRefinementResult>>;

  onTurnTerminal(signal: UpstreamTurnTerminalSignal):
    Promise<MemoryRefinementTriggerResult>;

  onSessionArchive(signal: UpstreamSessionArchiveSignal):
    Promise<MemoryRefinementTriggerResult>;

  onScheduledBackgroundJobClaim(signal: UpstreamScheduledBackgroundJobClaim):
    Promise<MemoryRefinementTriggerResult>;
}

type MemoryRefinementTriggerResult =
  | { outcome: "started"; operationRef: ExactRef<"operation"> }
  | { outcome: "coalesced"; operationRef: ExactRef<"operation"> }
  | {
      outcome: "skipped";
      reason: "binding_absent" | "binding_unbound"
        | "policy_missing" | "policy_off" | "authority_expired"
        | "deadline_invalid" | "admission_denied";
    };

interface MemoryRefinementTriggerAdapterDependencies {
  readonly automaticStartDispatcher: MemoryRefinementAutomaticStartDispatcher;
}
~~~

Result 是 bounded safe projection；不 ack event / job，也不包含 owner raw ID、source body 或 error stack。<code>MemoryRefinementAutomaticStartDispatcher</code>是WO-003 internal application boundary，不从public package导出；adapter只消费，不实现或包装第二dispatcher。

### 非目标

不实现 timer / cron / loop、Event journal、claim repository、retry queue、source body、extractor、promotion 或 public package。不提供 default global policy、auto-install 或“每次 turn 都记忆”。

## 2. 必要背景与系统边界

Trigger adapter 只执行：

1. 校验 owner-issued signal；
2. 投影exact source descriptors与sourceRequestSetDigest；
3. 以 immutable owner/signal shape/identity与唯一claimKey调ITEM-04 <code>reserve</code>；该key也是后续bindStartIntent与WO-003 Operation request-ledger key。Completed在current Clock前byte-exact replay；start_intent_bound/started继续原start；
4. new/reserved/routing_bound都属于no-start truth，读取current owner Clock并校验lease/expiry；过期就在同claim完成skipped(authority_expired)，所有lower calls=0；
5. 有效reserved才查询WO-002 current binding/policy并<code>bindRouting</code>；routing只存owner-neutral binding revision/fingerprint+policy exact ref/fingerprint或none；
6. 有效routing_bound以同一claimKey调用<code>bindStartIntent</code>，冻结claim id、expected+1 bound revision、request fingerprint、Clock observedAt/receipt、authority admission proof、startRequestFingerprint、resolved inputs、effectiveDeadlineAt与coalescingIdentity；只有winner/same-intent replay可start/coalesce。Intent/started/completed可跨expiry继续，routing_bound不可；
7. 从ITEM-04返回的<code>start_intent_bound</code> claim构造Contract唯一command并调用WO-003 <code>dispatchAutomaticStart</code>。<code>operation_handle</code>分支消费handle并继续bindStarted/complete；<code>claim_state_advanced</code>分支不从result取任何identity，只以本地原command的claimId+requestFingerprint调用delivery inspect并按closed started/completed规则回放。其他verify failure由dispatcher稳定失败且adapter inspect=0；无callback或第二handoff channel。

Policy ref 不得由 model、signal、source payload或“latest policy”查询选择，只能来自 ITEM-34 policy service的current revisioned TriggerPolicyBinding。App通过typed bind/unbind API以CAS配置exact policy ref/fingerprint；signal消费时不能覆盖。Binding absent/unbound/foreign/stale时返回skip且Operation/source/provider/candidate/Memory计数均为0。Explicit path仍直接使用App传入的exact policyRef，不读binding。Source descriptor由source owner投影，adapter不读取transcript/resource body。

Claim / ack lifecycle 始终归 ITEM-25；turn / archive event lifecycle 始终归 ITEM-04 / 08。ITEM-34 result 只能作为 consumer return，不得修改 claim 状态。

## 3. 架构位置与调用链

~~~text
explicit App -> adapter.explicit -> orchestrator.start(explicit) -> OperationHandle

ITEM-08 terminal signal ----\
ITEM-04 archive signal ------> validate authority + source projection
ITEM-25 scheduled job claim -/ -> ITEM-04 delivery reserve/replay
                                  -> bind owner-neutral binding revision/fingerprint
                                     + policy exact ref/fingerprint or none
                                  -> current Clock/admission + bindStartIntent
                                  -> dispatchAutomaticStart(automatic command)
                                     -> operation_handle -> bindStarted/complete
                                     -> claim_state_advanced marker
                                        -> adapter inspect(original claim identity)
                                  -> ITEM-04 delivery complete(started/coalesced/skipped)
                                  -> source owner handles ack/redelivery
~~~

只有 orchestrator 可以创建 Operation。Trigger adapter 绝不直接调用 extractor、candidate 或 Memory。

## 4. 技术逻辑

### Authority/source minimum

每个 owner-issued signal 都必须通过其 owner type 暴露：

- exact signal / action / claim receipt identity and owner lane；
- owner-frozen stable delivery idempotency key，redelivery byte-equal且不依赖Clock/random/latest state；
- terminal/archive/claim status and revision；
- session/range/resource exact refs and reliable prefix/digests；
- event/claim expiry or stale semantics；
- no raw content。

只要 upstream 无法提供任一字段，就保持 blocked；不得根据 Clock、current Session 或 latest state 合成该字段。

### ITEM-04 delivery claim 与统一 coalescing identity

Adapter不定义delivery digest/record/repository。它只向ITEM-04 target Port传入closed owner/trigger/authority identity digest+expiry/sourceRequestSetDigest/targetScope/requestedDeadline/claimKey；ITEM-04返回claim truth。该claimKey全链byte-equal。只有ITEM-04返回的<code>start_intent_bound</code>可投影为command并调用WO-003 internal dispatcher；command本身不是authority。Dispatcher的operation_handle分支提供唯一handle；advanced分支只给无payload marker，adapter必须保留原command用于随后inspect，不能让marker携带或选择identity。Routing绝不含Operation，也不得跨expiry继续。

Start/coalescing preimage只复用Item Contract第7节：owner+exact policy ref/fingerprint+sourceRequestSetDigest+targetScope+<code>effectiveDeadlineAt</code>。Automatic owner Clock只在本WO的no-start claim admission中采一次，effective deadline取trigger authority expiry最小值并随intent冻结；WO-003 automatic path不得再采Clock或生成新identity。Public explicit仍由WO-003首次request miss采一次Clock。Trigger kind/signal identity不进入coalescing identity，resolved sourceSetDigest也不回写；但effective deadline不同不兼容、不得合并。禁止仅按owner广泛合并，也禁止为每个trigger建第二identity。

### Control order

closed owner/signal shape/identity/claimKey → source-request projection → same-key delivery reserve/replay → completed exact replay → started继续原Operation；new/reserved/routing current expiry gate → valid routing bindStartIntent → construct original command → dispatchAutomaticStart。operation_handle→bindStarted/complete；claim_state_advanced→inspect(original claimId+requestFingerprint)→只接受matching started/completed replay。其他failure inspect=0；transport loss先same-command dispatch retry。Authorized snapshot/read在Operation内；routing没有Operation/start truth。

### Crash/response-loss/restart

- 相同identity redelivery → same claimKey reserve；completed exact replay，started继续原Operation，start_intent_bound重建byte-exact automatic-start command并先走owner verify；new/reserved/routing_bound都重走current Clock/lease/expiry，routing_bound绝不假定Operation；
- reserve response loss → same input/key replay owner claim；不创建ITEM-34 claim；
- bindRouting response loss → inspect claim；不得重新读latest binding；若返回routing_bound，先按current expiry fence再bindStartIntent；
- reserved跨过authority expiry且尚未start → same claim complete skipped(authority_expired)，不创建Operation；
- routing_bound crash → redelivery先current expiry fence；过期same-claim skipped，仍有效才以原claimKey bindStartIntent；response loss只inspect/replay same key+intent；start_intent_bound crash才可跨expiry，以同claim id/revision/request fingerprint/claimKey、startIntentDigest与full intent继续；
- dispatcher/verify response loss → adapter以same exact original command重调dispatcher；operation_handle继续，advanced marker才以原command identity inspect，其他failure inspect=0；
- Operation response loss → dispatcher内部以same claimKey+startRequestFingerprint重放Operation request并返回operation_handle；adapter不绕过dispatcher直查Operation；known truth后bindStarted/complete；
- bindStarted或complete response loss → inspect并回放原Operation/result，绝不创建第二Operation；
- delivery complete response loss → inspect/replay completed result；
- 已启动但 consumer ack 丢失 → source owner redelivery，不创建第二个 Operation；
- new/reserved scheduled-job claim为unknown时inspect；expired且尚无start truth时same-claim skipped；ITEM-34绝不renew/reclaim；
- start 后 lease lost → 由 orchestrator / recovery owner 处理。

### Concurrency

两个adapter处理同一signal时，ITEM-04 delivery claim与start command各自产生一个winner；ITEM-34无ledger。Canonical source-request-set/target/policy/effective deadline相同的terminal/archive/scheduled claim与explicit start共用coalescing identity；different deadline或request set永不静默丢弃。Binding update/unbind与claim bindRouting并发时，CAS使claim固化一个完整revision或none；routing-bound后不latest-follow。Policy update仍由WO-003/006 effect fence拦截stale work。Auto trigger绝不绕过最大并发数或Operation lease。

### Security/privacy

Signal fields 在通过 owner validator 前均不可信。禁止 raw text / path / owner ID / log。Model/tool 不得伪造 owner-issued signal，也不得经 public facade 调用 internal adapter。Scheduled-job claim 不授予 Memory write authority；policy 与 ITEM-12/24 owner receipts 仍为必需前置。

## 5. Contract

Owner <code>CTR-ITEM-34-007</code>；Behavior <code>BEH-ITEM-34-001..003,040..046</code> and trigger table。Consumes ITEM-08/25/04 owner-frozen signal/application Contracts and WO-002/003。

Error policy：

- absent/off/unsupported are bounded skipped results for event consumers, no exception storm；
- malformed / foreign signal 使用 upstream invalid / denied 或 Item input error；
- dispatcher只返回operation_handle或无payload advanced marker；not_found/preimage mismatch稳定失败且inspect=0。Advanced marker才以原command identity inspect并只接受matching started/completed replay；transport loss先same-command dispatcher retry；
- public explicit returns normal stable errors；
- storage/lease/start errors preserve owner code so scheduler decides redelivery；
- adapter does not claim retryability beyond owner。

Version：trigger v1。只有owner WOs done且current source/fixtures/direct commands通过后，新增trigger才可作为additive minor；改变ITEM-04 delivery claim、internal dispatcher union/owner、advanced marker routing、effective-deadline coalescing、claim/ack/complete或authority属于breaking/security review。

## 6. 行为与边界

### Fixture

<code>FX-ITEM-34-007</code> header exact <code>schemaVersion,fixtureId,triggerBindings,signals,scheduledActions,claims,operationDeliveryClaims,cases</code>：

- 10 signals（explicit / turn / archive valid + stale / foreign）、6 scheduled actions / claim vectors；
- 38 cases：4 explicitOperationHandle、8 binding absent/unbound/stale/CAS race/signal-policy-forgery、5 valid auto、10 delivery reserved/routing/start_intent/completed-after-expiry（必须分别含routing_bound valid→bindStartIntent、routing_bound expired→same-claim skipped、routing_bound crash→fence+resume、bindStartIntent response loss、start_intent跨expiry→same automatic command）、7 claim/ack/complete/redelivery/response-loss、4 hostile/leak/authority-presence。

Case keys严格为<code>caseId,category,signalId,triggerBindingId,operationDeliveryClaimId,script,expected</code>。Oracle手写dispatcher结果closed parser：operation_handle exact两key且handle来自dispatcher；advanced exact单key，extra claim/authority/error/callback均拒绝。Advanced唯一下一读使用原command claimId+requestFingerprint；matching started/completed可回放，其余inspect result拒绝。Not_found/preimage mismatch/foreign/stale/changed inspect=0；transport loss先same-command dispatcher retry。Mutants覆盖public start接受automatic、adapter绕过dispatcher、WO003直接inspect、marker选择foreign identity、全链key漂移及既有routing/expiry/digest cases；38 cases不增减。

### Allowlist

1. <code>packages/sdk/src/memory/refinement/adapters/refinement-triggers.ts</code>
2. <code>packages/sdk/src/memory/refinement/application/trigger-coalescing.ts</code>
3. <code>packages/sdk/test/fixtures/item-34/trigger-coalescing-v1.json</code>
4. <code>packages/sdk/test/item-34/trigger-coalescing.test.ts</code>

Allowlist只实现dispatcher consumer与advanced-marker routing；<code>dispatchAutomaticStart</code> implementation仍唯一归WO-003 orchestrator allowlist。Static owner scan必须证明本WO没有verify Port、Operation request lookup或第二dispatcher实现。

### Denylist

其他全仓只读；禁止ITEM-04/08/25 source、Event/Job/claim/delivery repository、scheduler/timer/loop、WO-001～006、extractor/candidate/Memory/public、UI、package/lock、artifact/evidence。No dynamic event-name listener, raw payload, ITEM-34 delivery ledger or second retry queue。

## 7. 验收

~~~json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/trigger-coalescing.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-08/terminal-events.test.ts","packages/sdk/test/item-25/job-claims.test.ts","packages/sdk/test/item-34/operation-orchestrator.test.ts"],"timeoutMs":360000,"expectedExitCode":0}
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/adapters/refinement-triggers.ts","packages/sdk/src/memory/refinement/application/trigger-coalescing.ts","packages/sdk/test/item-34/trigger-coalescing.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
~~~

Conditional upstream paths/symbols必须在ready前替换为owner完成后的exact imports并逐条运行direct argv；不增加checksum/snapshot/manifest门。

DoD：38 cases；public explicit start只回handle；automatic只调用WO003 dispatcher。Operation_handle消费dispatcher handle；advanced marker无payload且adapter只用原command identity inspect；其他failure inspect=0；transport loss先same-command retry。WO003不inspect/回调，WO007不实现Operation lookup/verify；matching started/completed replay与非法inspect result闭合；九WO状态不变，diff严格等于allowlist。

## 8. 失败与恢复

Signal semantics 缺失时保持 blocked；source unavailable 时仅按 owner Contract 返回 skip / error；start response loss 通过 replay 恢复；claim unknown 由 owner 处理；不得清理 upstream event / job；测试失败时仅修改 allowlist 内文件。

## 9. 开工顺序

1. ITEM-04/08/25完成signals、typed delivery claim与effective-deadline coalescing owner Contracts/source/tests。
2. WO-002/003 done，exact imports与direct commands通过。
3. 替换3个conditional type与upstream test path；冻结target preimages并复核direct argv；design→ready。
4. 所有 prerequisite owner WOs done 后，execution → ready。
5. 实现 adapter / coalescer / fixture / test；运行全部 gates。
6. Handoff WO-008/009：提供exact adapter symbols、ITEM-04 delivery consumer mapping、start/coalescing preimages、38 cases与direct command结果；不生成artifact/evidence。
