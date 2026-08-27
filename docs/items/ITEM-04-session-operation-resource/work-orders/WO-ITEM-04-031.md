# WO-ITEM-04-031 M2 Session / Operation runtime source

> M2 Session 模块唯一实现入口。Design revision 5修正新M2路径未被既有strict入口触达的假绿门，并重申错误只归既有canonical owner；CTR-127/BEH-046、最终错误码、DTO、行为与owner不变。revision 5 fresh scoped Contract correction review已通过。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-031` / `CTR-ITEM-04-127` |
| 设计修订 | `5` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `内部完整、module source` |
| 已满足前置 | `WO-ITEM-01-025` Stage0 R-F aggregate Gate 已在 commit `c6c677ed` `done/accepted`；该 Gate 覆盖的 ITEM-04 production baseline 包括 `WO-ITEM-04-019/023～030` 当前代码 |
| Contract review | revision 5 direct strict/error-owner correction fresh scoped A级`ACCEPT`，Blocker/P1/P2=`0/0/0`；不代表实现已验收 |
| Implementation review | fresh A级最终`ACCEPT`，Blocker/P1/P2=`0/0/0`；两轮发现的terminal Event binding、Resource abort fence、真实非空recovery路径、strict假绿与canonical error-owner违约均已闭合 |
| Foreign exit | production Host capability truth producer与composition wiring仍由`WO-ITEM-01-026`负责；阻塞M2 integration / consumer-proven，不由031虚构关闭，也不要求本WO修改ITEM-01 |
| 后继 | `WO-ITEM-05-021`、`WO-ITEM-01-026`；只有本WO实现accepted后才可消费本 source |
| 迁移分类 | `部分直接迁移 + 适配复用`；不新增 vendor copy |

**Revision 3 correction（2026-08-28）：** 实现已按revision 2要求新增四个Recovery owner builders、Event retained-intent reader、Host capability truth Port及其`session/core/index.ts` named exports。既有`session-core-boundary.test.ts`逐字冻结这些owner source/index exports、index target和ExactRef owner call count，却未被revision 2 allowlist纳入，因此full ITEM-04出现4个必然的stale-oracle failure。revision 3只允许把该owner test的expected truth更新到CTR-127已经冻结的additive surface，并要求builder输入type `RecoveryCapabilityTruthSeedV1`与其他Recovery Domain新增surface一样从core index做type-only named export，保持既有source/index equality；禁止放宽AST扫描、改成contains-only、删除既有owner断言或改变任何外部生产Contract。fresh scoped correction review最终`ACCEPT`，Blocker/P1/P2=`0/0/0`。

**Revision 4 correction（2026-08-28）：** fresh implementation review要求`m2-session-recovery.test.ts`覆盖非空Operation的完整production recovery路径，其Atomic producer必须使用已验收`createOperationRepository`，不允许以手写read fake代替。该直接import必然使`session-core-boundary.test.ts`的Operation ITEM-04 test consumer从38变39、Operation direct consumer总数从138变139，唯一新成员必须是`m2-session-recovery.test.ts`。revision 4只允许同步这一exact member与两个count；scanner、source universe、其他expected member/call count、production source与外部Contract均不得改变。fresh scoped review已`ACCEPT`，Blocker/P1/P2=`0/0/0`。

**Revision 5 correction（2026-08-28）：** fresh implementation review确认既有`tsconfig.typecheck.json`只从两个旧`*.typecheck.ts`入口触达，未覆盖本WO的8个production roots和4个direct tests；对本12-path allowlist执行下述direct strict argv稳定暴露23个真实diagnostics。revision 5以该direct argv取代假绿根project门，必须0 diagnostics；只允许在原12-path allowlist内以exact typing、显式optional copy、已验收generic Port test double、typed fixture builder和非空断言修正，禁止`any`、ignore directive、unknown double-cast、删除行为断言或改生产Contract。同一review确认实现新增`M2RecoveryError`、`M2SessionSourceInputError`、`EventRecoveryInspectionError`及其局部mapping，违反CTR-127“不新增错误class或第二映射owner”。修正必须删除这三个局部class/mapping，复用既有canonical owner validation/error path或最窄typed Port signal，保持已验证runtime error code、precedence、safe context与fault fence不变。fresh scoped review已`ACCEPT`，Blocker/P1/P2=`0/0/0`，不需要额外allowlist/Contract/oracle变化。

## 1. 功能与目标

提供一个可由 M2 composition 注入的 Session module source。调用方可以创建或 exact-ref 恢复 Session、创建 Operation/Attempt、读取有界 canonical events、获得绑定 exact ResultResource ref 的 snapshot/read handle，并只读检查 recovery status。该 source 复用 canonical owners，不把 public facade 变成 repository、Host 或状态机实现。

非目标：不执行 Model/Function，不修改 package export、global composition、Agent lifecycle、Host/Rust/ACL 或 AppData；不新增第二 Event journal、Operation repository、ResultResource Store、startup auto-recovery 或 background worker；不解冻 `WO-ITEM-04-032`。

## 2. 必要背景与系统边界

本WO复用Stage0 aggregate Gate已验收的Session、Operation、Event、ResultResource与RecoveryStatus owners，只增加M2所需的窄module source与只读恢复投影。production Host capability truth仍是`WO-ITEM-01-026`的foreign integration owner；031只消费冻结Port，不能读取raw handshake、注册Host命令或把测试producer冒充production truth。

## 3. 架构位置与调用链

```text
ITEM-03 / ITEM-05 / WO-ITEM-01-026 composition
→ session/public/m2-session-runtime.ts（module-local facade）
→ session/adapters/m2-session-source.ts（八方法 source）
→ accepted Session / Operation / Event / ResultResource / RecoveryStatus use cases
→ owner adapters and durable Kernel stores
```

production recovery 的 module-owned 装配固定在 `session/adapters/m2-session-recovery.ts`，只把 owner repositories 的读方法投影成既有 `RecoveryStatusSourcePort`，并把 `M2SessionHostCapabilityTruthPortV1` 的安全 capability snapshot 投影成既有 `RecoveryCapabilityTruthPort`。adapter不拥有canonical digest：Recovery owner在既有`core/domain/recovery.ts`和`core/application/recovery-status.ts`导出observation/truth/window/Resource evidence builders；Event owner在既有`core/application/event-journal.ts`导出全retained-intent只读inspection/drain reader。Session core 不 import Host；Host handshake/capability 的验证与production truth producer仍由`WO-ITEM-01-026`负责。

## 4. 技术逻辑

### 4.1 模块职责与 closed dependencies

`createM2SessionSourceV1` 只接受 exact own data dependency object，并在 factory 时一次性 capture/bind 以下方法，拒绝 missing/extra/symbol/inherited/accessor/explicit-undefined：

- `sessions: Pick<SessionApplicationService, "create" | "get">`
- `operations: Pick<OperationApplicationService, "prepare" | "prepareAttempt" | "get">`
- `events: CanonicalEventPageReader`
- `resultResources: Pick<ResultResourceApi, "get" | "read">`
- `recovery: RecoveryStatusApi`

`createM2SessionRecoveryStatusApiV1` 同样 closed capture：verified `runtimeIdentity`；`sessionRead: Pick<SessionRepository,"getSession">`；`operationRead: Pick<OperationRepository,"list">`；`eventRead: CanonicalEventRecoveryInspectionReaderV1`；`resourceRead: Pick<ResultResourceStorePort,"getPublished"|"getControl">`；`hostCapabilityTruth: M2SessionHostCapabilityTruthPortV1`；`clock: RecoveryStatusClockPort`。不得 capture 或经 generic object 触达任何 commit、get-latest、openMutation、append、publish、stage、delete、lease、execute 或 raw Host 方法。

`M2SessionHostCapabilityTruthPortV1.inspect({signal?})`返回fresh frozen schema-1 safe truth：`{schemaVersion:1,manifestDigest,negotiatedDigest,capabilities:[{id,major:1,minor}]}`。两个digest必须匹配`^sha256:[0-9a-f]{64}$`；id必须匹配accepted Host capability ASCII grammar、UTF-8为`1..128`bytes并按UTF-16 code-unit升序且唯一；minor是`0..65535`safe integer。不得含`commandIds`、Host instance/platform、attestation、secret、raw handshake或mutable Host object。adapter closed decode后按既有recovery request原顺序生成verdict：id缺失=`missing`，`major!==1`或minor不足=`incompatible`，满足=`available`；truth DTO只能交给Recovery owner builder生成。

Event owner exact helper为`createCanonicalEventRecoveryInspectionReaderV1({store:Pick<EventJournalStorePort,"inspect">})→CanonicalEventRecoveryInspectionReaderV1`。`inspectRetainedIntents({intents,signal?})`接收Operation commandFacts原append顺序的全部`0..258` fresh frozen `{retainedIndex,intent:CanonicalEventIntentV1}`rows；index是原数组`0..257` strictly increasing unique safe integer。reader在Store=0时先完成全input closed validation/dedupe plan、要求非空rows同一exact stream，再按`(streamRef,eventId)`exact identity去重；同identity不同fingerprint先corrupt，每个unique intent inspect一次并fold为`not-required|complete|pending|gap|unavailable`。reader唯一生成intent fingerprint、四项`0..258` counts、pending-set、committed-prefix与inspection digests。recovery adapter不得只查current fact、复制Event算法或保存projected marker。

Recovery owner exact builders：

- `buildRecoveryOperationObservationV1(seedWithoutObservationDigest)→RecoveryOperationObservationV1`，唯一执行observation closed validation/copy/freeze与既有digest；
- `buildRecoveryResourceProjectionV1({sessionRef,expectedRefs,reads})→{resource,coverage}`，唯一验证resource read facts、执行total fold并生成binding/stage/unknown evidence digests；
- `buildRecoveryCapabilityTruthV1(seedWithoutTruthDigest)→RecoveryCapabilityTruthV1`，唯一执行request/verdict validation与既有truth digest；
- `buildRecoveryStatusWindowV1(seedWithoutWindowDigest)→RecoveryStatusWindowV1`，唯一执行scope/count/order/union validation与既有window digest。

builders由`session/core/index.ts` named export。revision 2只扩Recovery internal bounds、纠正running+retryable-failed classification并新增owner evidence domains；Operation状态机、既有DTO fields与public/package surface不变。adapter若出现任何Recovery/Event/Resource evidence domain、frame/hash实现、digest input或zero-digest占位，验收失败。

### 4.2 控制顺序、状态与恢复

八个 source 方法逐个委托 accepted owner；不重新 decode owner 已验证的 durable record，也不改 Session/Operation/Attempt/Event/Resource 状态机。mutation 必须沿用 owner 的 idempotency 与 exact-ref/CAS 语义；`SessionApplicationService.create` 没有 expected revision，不能被 facade 伪造成 mutation receipt。

production recovery 只执行 `RecoveryStatusApi.inspect` 的既有顺序：`source.readWindow → capability.inspectRequired → clock.now once → classify`。session scope先以ref ID调用owner-bound `getSession`，再要求returned current ref与requested kind/id/revision exact相等；absent/foreign为`SESSION_NOT_FOUND`，same ID revision drift为source evidence drift=`RECOVERY_EVIDENCE_CORRUPT`，进入既有`mapPortError`后保持同码且capability/Clock/classify=0。它不是`resumeSession` direct exact-get的stale `REVISION_CONFLICT`。Operation scan固定`limit=200`，`queryFingerprint=sha256(UTF8("prologue-m2-session-recovery-operation-scan-v1\0"+runtimeIdentity.namespaceDigest))`，扫完所有cursor并要求每页同一`snapshotDigest`，再按`updatedAtMs DESC,ref.id ASC,ref.revision DESC`排序、按exact session lineage过滤，禁止latest substitution。0-row也必须使用repository返回的snapshot digest。Event仅用retained event intent + Event owner inspection；Resource仅用retained exact resource refs + `getPublished/getControl`。observation/window/capability truth digest只能调用上述owner builders。现有store无法证明staged、external liveness、known-not-dispatched或current-runtime-active时，必须投影既有`unavailable/degraded/outcome-unknown/reconciliation_required`，不得扫描、补写或推断成功。

abort/fault precedence沿用 `CTR-ITEM-04-007/123`。inspect 全程 mutation/effect/lease/Provider/Tool/auto-retry/new-Attempt=0；response loss 只让调用方以原 key 或 exact ref 重新读取。

### 4.3 Exact durable projection table

共同字段固定如下：`operation.aggregateDigest=envelope.valueDigest`；每个Attempt的`aggregateDigest`也取同一validated envelope value digest。Recovery accepted Attempts=`0..64`、ordinal=`1..64`，adapter投影全部，不截断。controlling exact取唯一nonterminal（`prepared|dispatched|receiving|unknown`），无nonterminal时取最高ordinal terminal，无Attempt才省略；除最后Attempt外只允许Operation owner合法的`failed+retryEligible=true`历史。多个nonterminal、nonterminal不是最高ordinal、terminal Operation含nonterminal、ref/session/revision/owner relation不一致均在capability/Clock/classify前`RECOVERY_EVIDENCE_CORRUPT`。

| Operation / Attempt state | controlling | external outcome | external coverage |
|---|---|---|---|
| `prepared` + no Attempt | absent | `not-applicable` | `not-required` |
| `running` + highest `prepared` without dispatch fingerprint | highest Attempt | `not-applicable` | `not-required` |
| `running` + highest `dispatched|receiving` with dispatch fingerprint | highest Attempt | owner builder从该fingerprint生成`outcome-unknown` | `unavailable` |
| `running` + highest `failed/retryEligible=true` | highest failed Attempt | 有dispatch=`terminal-receipt(failed,matching fingerprint)`；无dispatch=`not-applicable` | `complete|not-required`；evidence完整时classifier=`resumable` |
| `reconciliation_required` + highest `unknown` with dispatch fingerprint/evidence digest | highest Attempt | `outcome-unknown(dispatchFenceDigest=dispatchFingerprint,unknownFactDigest=evidenceDigest)` | `complete` |
| terminal Operation + highest matching terminal Attempt with dispatch fingerprint | highest terminal Attempt | `terminal-receipt`；`committed→completed`，receipt/terminal binding均取Attempt terminal fingerprint | `complete` |
| terminal Operation + matching terminal Attempt without dispatch，或合法terminal Operation无Attempt | highest terminal Attempt或absent | `not-applicable` | `not-required` |
| 其他组合，包括`running+failed+retryEligible=false` | N/A | 不生成observation | `RECOVERY_EVIDENCE_CORRUPT` |

classifier special-case在generic terminal receipt分支前：`operation.running + controlling.failed + terminalBindingDigest`且external为matching failed receipt或无dispatch/not-applicable时，其他evidence完整=`resumable`；coverage unavailable仍=`reconciliation_required/degraded`。不重开旧Attempt、不自动创建新Attempt；有receipt只复用既有`terminal_receipt_available`reason，无dispatch不新增reason。

Event fold input是全部append-only commandFacts中含intent的`{retainedIndex,intent}`rows，不是current fact；空数组也调用reader。reader要求同一exact stream，按原index、`(streamRef,eventId)`去重；相同fingerprint只inspect一次，不同fingerprint在Store前corrupt。每个unique row inspect一次且只有exact committed relation算已投影；`retained=input rows`、`inspected=unique identities`、`committed=exact committed unique`、`pending=inspected-committed`。fold precedence=`corrupt > accepted STORAGE_UNAVAILABLE > reconciliation_required > absent > all committed > no intent`；unknown/malformed Store failure=`RECOVERY_EVIDENCE_CORRUPT`且不能伪装unavailable，abort停止后续calls。pending的`durableThroughSequence`取首个非committed前的连续committed prefix末sequence，空prefix=`0n`。输出映射：no intent=`not-required`；all committed=`complete(last highest sequence/event digest)`；absent=`projection-pending(pendingSetDigest,prefix sequence)`；reconciliation=`gap(committedPrefixDigest,inspectionDigest)/complete`；unavailable=同形gap/unavailable。存在pending/gap/unavailable时不声称terminal event binding。

Event owner evidence算法exact为`sha256(UTF8(domain+"\0"+JSON.stringify(body)))`：inspection domain=`prologue.event-recovery-inspection.v1`，items固定字段`retainedIndex,eventId,streamRef,intentFingerprint,verdict,sequence,eventDigest,encodedEventDigest`，verdict tag exact为`committed|absent|reconciliation_required|unavailable`、nested stream ref字段固定`kind,id,revision`且非committed后三项显式`null`；prefix domain=`prologue.event-recovery-committed-prefix.v1`只含连续committed rows；pending domain=`prologue.event-recovery-pending-set.v1`只含absent rows。三数组均保持dedup retained order，不lexical sort；adapter不接收或计算digest input。

Resource闭集是64 Attempts×每个64 refs加terminal ref后exact去重并按`id ASC,revision ASC`排序；terminal ref按Operation invariant已在最后committed Attempt中，最大unique=`4096`。`buildRecoveryResourceProjectionV1` exact接收`{sessionRef,expectedRefs,reads}`，其中reads是1:1同序`{ref,published,control}`rows，两个closed verdict各只允许typed value=`found`、owner `null=absent`、accepted `STORAGE_UNAVAILABLE=unavailable`；unknown/malformed error=`RECOVERY_EVIDENCE_CORRUPT`且不降格。builder重验所有ref/session/manifest/control relation。fold precedence total为：corrupt；任一published/control unavailable/absent或purged+cleanup complete→outcome-unknown/unavailable；否则任一purging或purged+cleanup pending→cleanup-pending/complete；否则非空全部available→complete/staging none；空集→not-required。purging与purged-complete共存必须outcome-unknown。`publishedCount<=4096`，4097 corrupt；永不投影publish-pending或writing/releasable。

Resource digests只由builder用Recovery framed helper生成：每个domain与后续token各自一个`frameUtf8`；control domain=`prologue-recovery-resource-control-evidence-v1`并按CTR-127 fixed order frame全部control字段，数字base-10、boolean=`true`、optional统一`"-"`；binding domain=`prologue-recovery-resource-binding-set-v1`按sorted rows frame exact `found|absent|unavailable` tags、manifest/control digest或`"-"`；stage domain=`prologue-recovery-resource-stage-binding-v1`frame session ref+binding digest；unknown domain=`prologue-recovery-resource-unknown-fact-v1`按ref顺序、reason固定`published-unavailable,control-unavailable,published-absent,control-absent,purged-complete`。adapter只传validated refs/facts/verdicts，不传digest。

每个observation的`requiredCapabilities=[]`且省略`dispatchManifestDigest`；truth Port/builder仍各调用一次。counts：relevant=过滤总数；running=所有Operation running（包括retryable failed）；terminalLocalPending=terminal且event pending或resource cleanup；reconciliation并集不因合法retryable failed自身增加；degraded=任一coverage unavailable；cleanup/resourceReconciliation按resource summary。sourceHealth precedence=`event > resource > external > complete`。status precedence=`degraded > attention_required > running > idle`，沿既有RecoveryStatus owner规则。itemLimit只截断observations，不改全量counts/union。

## 5. Contract

公共行为由 `BEH-ITEM-04-046` 冻结；本切片组装已验收 owner services，不重定义其状态机或稳定错误。

### CTR-ITEM-04-127

**Surface：** source-internal `packages/sdk/src/session/adapters/m2-session-source.ts#createM2SessionSourceV1` / `M2SessionSourceV1` 与 `packages/sdk/src/session/public/m2-session-runtime.ts` 同形 module-local facade；01-026 前不新增 package export 或 global Runtime property。方法闭集及 exact owner 委托为：`createSession(SessionCreateInput) → SessionSnapshot`=`SessionApplicationService.create`；`resumeSession(ExactRef<"session">) → SessionSnapshot`=`SessionApplicationService.get`；`createOperation(PrepareOperationInput) → OperationMutationReceipt`=`OperationApplicationService.prepare`；`prepareAttempt(PrepareAttemptInput) → OperationMutationReceipt`=`OperationApplicationService.prepareAttempt`；`inspectOperation(ExactRef<"operation">) → OperationSnapshot`=`OperationApplicationService.get`；`readEvents(ReadCanonicalEventsInput) → CanonicalEventPage`=`CanonicalEventPageReader.read`；`inspectResultResource(ExactRef<"result-resource">) → M2ResultResourceHandleV1`；`inspectRecovery(Parameters<RecoveryStatusApi["inspect"]>[0]) → RecoveryStatusSnapshot`=`RecoveryStatusApi.inspect`。

**输入 / 输出：** 每个object input按accepted owner shape做closed copy/freeze（source schema version为`1`，不凭空增加`schemaVersion`字段）；direct ref输入先做Kernel exact kind/grammar copy，再由owner service校验ownership/current revision。`createSession`保持accepted `SessionSnapshot`，不增加`disposition`；只有`createOperation/prepareAttempt`返回accepted `OperationMutationReceipt`，其`disposition`固定为`applied|replayed|no_change`且current refs只来自owner receipt。read输出保持bounded page/snapshot。`M2ResultResourceHandleV1`是fresh frozen `{snapshot,read}`：snapshot是owner `get(exactRef)`的fresh frozen projection；`read({range?,signal?})`的object closed validation后只调用捕获的`ResultResourceApi.read({ref:同一snapshot.ref,range?,signal?})`，caller无法替换ref；live`AbortSignal`与`ResultResourceReadStream`是唯一非DTO capability，正文/binary不进入snapshot/event/error。`inspectRecovery`只返回既有fresh frozen`RecoveryStatusSnapshot`，不返回action/command handle。

**稳定错误：** 不新增source-specific code、错误class或第二映射owner；factory dependency malformed=`RUNTIME_OPTIONS_INVALID`，各method input malformed保持其accepted `SESSION_INVALID|OPERATION_INVALID|EVENT_INVALID|RESOURCE_INVALID|RECOVERY_STATUS_INVALID`。`resumeSession` direct exact-get的foreign/absent=`SESSION_NOT_FOUND`、same ID stale=`REVISION_CONFLICT(currentRevision)`。`inspectRecovery`独立服从RecoveryStatus closed error map：request/pre-abort=`RECOVERY_STATUS_INVALID|RECOVERY_STATUS_CANCELLED`；`readWindow|inspectRequired` rejection只让`SESSION_NOT_FOUND|RECOVERY_CAPABILITY_MISSING|RECOVERY_STATUS_CANCELLED|RECOVERY_EVIDENCE_CORRUPT`四个既有码通过，任何其他code、malformed output、unrecognized/raw throw（包括source层`REVISION_CONFLICT|HOST_RESPONSE_INVALID`）统一=`RECOVERY_EVIDENCE_CORRUPT`。Event/Resource accepted `STORAGE_UNAVAILABLE`由source折进coverage/sourceHealth后返回degraded snapshot，abort仍是`RECOVERY_STATUS_CANCELLED`；不扩Recovery error union，也不把repository/source/capability failure冒充RecoveryStatusApi既有Clock专属error branch。其他六个非Recovery方法各自保持owner错误。context只含bounded exact refs/revision/cursor/digest，不含正文、binary、secret、raw cause或绝对路径。

**Mock / 消费方：** deterministic Mock 与 production source 共用八方法 create/exact-resume/mutation disposition/replay/cursor/bound-resource-read/recovery fault+restart+concurrency conformance；Mock 不证明 Host durability、Keychain、capability negotiation 或 OS isolation。直接消费者为 `WO-ITEM-03-029`、`WO-ITEM-05-021` 与唯一 integration writer `WO-ITEM-01-026`；`WO-ITEM-04-032` 不消费本 Contract。production recovery test 必须装配真实 ITEM-04 Atomic/Journal/ResultResource adapters与 deterministic Kernel stores，不得以 Memory/testing coordinator 冒充 production source。

**版本：** design revision`2`，source/Port/DTO schema仍`1`。Recovery bounds additive扩为64 Attempts / 4096 resources，旧范围digest byte-exact；合法running+retryable-failed的classification纠正为resumable，因此仅该此前错误组合的classification digest改变。新增Event/Resource evidence domain只用于owner read projection，不改journal/resource wire；error correction仅对齐既有RecoveryStatus `mapPortError`，不扩error union。改变八方法闭集、owner委托、Session create无disposition、exact resume、event cursor、bound resource handle、其他classification、capability safe truth或canonical error owner为breaking；package/public activation另归`WO-ITEM-01-026`。

## 6. 行为与边界

本切片的行为边界同时由以下exact allowlist与禁止范围约束；allowlist外owner若成为必要前置，必须停止并回到Contract correction。

允许修改的 exact path：

```text
packages/sdk/src/session/core/domain/recovery.ts
packages/sdk/src/session/core/application/recovery-status.ts
packages/sdk/src/session/core/application/event-journal.ts
packages/sdk/src/session/core/ports/m2-session-host-capability-truth.ts
packages/sdk/src/session/core/index.ts
packages/sdk/src/session/adapters/m2-session-recovery.ts
packages/sdk/src/session/adapters/m2-session-source.ts
packages/sdk/src/session/public/m2-session-runtime.ts
packages/sdk/test/item-04/recovery-classifier.test.ts
packages/sdk/test/item-04/recovery-status.test.ts
packages/sdk/test/item-04/event-journal.test.ts
packages/sdk/test/item-04/m2-session-source.test.ts
packages/sdk/test/item-04/m2-session-recovery.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/plan.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-031.md
```

三个existing owner source只允许revision 2冻结的窄变化：Recovery bounds 64/4096、running+retryable-failed classifier分支、四个builders与四个Resource evidence domains；Event只新增retained-intent inspection reader与三个evidence domains。`session-core-boundary.test.ts`只允许同步以下additive expected truth：Recovery Domain新增`RecoveryOperationObservationSeedV1`、`RecoveryCapabilityTruthSeedV1`、`RecoveryResourceReadVerdictV1`、`RecoveryResourceProjectionInputV1`四个types与3个builders，七者全部从`session/core/index.ts` named export；Recovery Application新增window seed与builder；Event Journal新增4个inspection types与1个reader；core index新增`m2-session-host-capability-truth.ts`唯一target及其3个type exports；Recovery Application的Kernel `decodeExactRefV1`静态调用数由1变2（request Session scope与window builder Session scope各一次）。revision 4另只允许把`m2-session-recovery.test.ts`加入`EXPECTED_OPERATION_ITEM04_TESTS`，并把该数组exact length由38变39、`EXPECTED_OPERATION_DIRECT_TESTS` exact length由138变139；新增成员必须直接import已验收`createOperationRepository`以组装非空production recovery测试。不得修改scanner、source universe、其他existing expected成员或其他call count。其余类型字段、Operation状态机、既有case decision/reason/error/digest、writer行为必须不变。禁止修改 global composition、package/API Report baseline、Model/Function/Agent、Host/Rust/ACL、Kernel owners、Session/Operation/ResultResource owner、recovery Port 与 testing Memory composition。若现有owner无法在此范围闭合，停止并回Contract review，不得临时扩大allowlist。

## 7. 验收

行为覆盖：create Session snapshot own keys exact无`disposition`；exact resume success/stale/foreign/absent；Operation/Attempt `applied→replayed→new-key no_change`；bounded event cursor；resource snapshot + ref-bound range/read/cancel。Recovery tests必须逐项证明：

- owner builders用已有literal observation/window/truth vectors保持旧范围byte-exact；bounds exact测试Attempts`32/33/64/65`与resources`1024/1025/4096/4097`，adapter零truncate；adapter静态检查不含任何evidence domain/frame/hash/zero digest；
- classifier exact覆盖`running+failed+retryEligible=true`有dispatch receipt与无dispatch两种resumable、coverage degraded仍reconciliation，以及retryEligible false corrupt；其他既有classifier literals不变；
- Event reader覆盖0 intent（仍reader call=1）、历史absent+current committed、committed prefix后多pending、all committed、duplicate same fingerprint dedupe、different stream/index drift/duplicate fingerprint drift且preflight Store=0、conflict/reconciliation/accepted unavailable混合precedence、unknown/malformed Store failure=`RECOVERY_EVIDENCE_CORRUPT`且不降格、四项counts、258上限/259 invalid、abort call fence；三个digest各至少一个literal hex并对index/order/verdict/nullable字段逐项mutation，append/write=0；
- Resource builder覆盖found/absent/unavailable与available/purging/purged-pending/purged-complete全分支，特别是purging+purged-complete→outcome-unknown；四个digest各至少一个literal hex与ref/order/verdict/control optional字段mutation；published/control calls exact等于resource闭集，stage/list/write=0；
- 全量counts覆盖retryable-failed计running不计reconciliation、Resource fold counts、sourceHealth与status全部precedence、itemLimit truncation、0-row snapshot digest、same-window page drift、session exact scope、runtime零Session get；
- 错误隔离覆盖`resumeSession` same-ID stale=`REVISION_CONFLICT(currentRevision)`，但`inspectRecovery` session same-ID revision drift=`RECOVERY_EVIDENCE_CORRUPT`；逐项注入`readWindow|inspectRequired`四个recognized Recovery code、`REVISION_CONFLICT|HOST_RESPONSE_INVALID|STORAGE_CORRUPT|unknown code|raw throw|malformed output`并证明后六类均fold为`RECOVERY_EVIDENCE_CORRUPT`，accepted Event/Resource unavailable返回degraded snapshot、abort返回`RECOVERY_STATUS_CANCELLED`，所有对应后继calls遵守fence；
- Host safe truth closed shape/order/version verdict、pre/during abort、malformed truth；truth Port与owner builder各一次，即使request union为空；
- response-loss/restart输出同digest，并发inspect不共享mutable snapshot；corrupt在capability/Clock/classify前退出；所有recovery write/effect/lease/auto-mutation spies exact`0`。

API Report/package export/global Runtime必须无变化；deterministic test truth producer只证明consumer Contract，不能写成production producer evidence。

以下命令均从 repo root 运行并要求 exit `0`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/recovery-classifier.test.ts packages/sdk/test/item-04/recovery-status.test.ts packages/sdk/test/item-04/event-journal.test.ts packages/sdk/test/item-04/m2-session-source.test.ts packages/sdk/test/item-04/m2-session-recovery.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc \
  --noEmit --pretty false --strict --noUncheckedIndexedAccess \
  --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --noEmitOnError \
  --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/session/core/domain/recovery.ts \
  packages/sdk/src/session/core/application/recovery-status.ts \
  packages/sdk/src/session/core/application/event-journal.ts \
  packages/sdk/src/session/core/ports/m2-session-host-capability-truth.ts \
  packages/sdk/src/session/core/index.ts \
  packages/sdk/src/session/adapters/m2-session-recovery.ts \
  packages/sdk/src/session/adapters/m2-session-source.ts \
  packages/sdk/src/session/public/m2-session-runtime.ts \
  packages/sdk/test/item-04/event-journal.test.ts \
  packages/sdk/test/item-04/m2-session-source.test.ts \
  packages/sdk/test/item-04/m2-session-recovery.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/session/core/domain/recovery.ts packages/sdk/src/session/core/application/recovery-status.ts packages/sdk/src/session/core/application/event-journal.ts packages/sdk/src/session/core/ports/m2-session-host-capability-truth.ts packages/sdk/src/session/core/index.ts packages/sdk/src/session/adapters/m2-session-recovery.ts packages/sdk/src/session/adapters/m2-session-source.ts packages/sdk/src/session/public/m2-session-runtime.ts packages/sdk/test/item-04/recovery-classifier.test.ts packages/sdk/test/item-04/recovery-status.test.ts packages/sdk/test/item-04/event-journal.test.ts packages/sdk/test/item-04/m2-session-source.test.ts packages/sdk/test/item-04/m2-session-recovery.test.ts packages/sdk/test/item-04/session-core-boundary.test.ts docs/items/ITEM-04-session-operation-resource/README.md docs/items/ITEM-04-session-operation-resource/plan.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-031.md
```

clean installed-package unavailable truth：

```bash
PROLOGUE_WO031_RC_ROOT="$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/prologue-item04-031.XXXXXX")")"
PROLOGUE_WO031_RC_OUTPUT="$(node scripts/build-sdk-rc.mjs --scratch "$PROLOGUE_WO031_RC_ROOT" --build-id item-04-m2-session-source)"
PROLOGUE_WO031_RC_LOCATOR="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).rcCandidateLocatorRef)' "$PROLOGUE_WO031_RC_OUTPUT")"
node scripts/test-clean-consumer.mjs --candidate-root "$PROLOGUE_WO031_RC_ROOT" --candidate-build-id item-04-m2-session-source --candidate-locator-ref "$PROLOGUE_WO031_RC_LOCATOR"
node -e 'const fs=require("node:fs");const p=process.argv[1];fs.rmSync(p,{recursive:true});try{fs.lstatSync(p);process.exit(1)}catch(e){if(e?.code!=="ENOENT")throw e}' "$PROLOGUE_WO031_RC_ROOT"
unset PROLOGUE_WO031_RC_ROOT PROLOGUE_WO031_RC_OUTPUT PROLOGUE_WO031_RC_LOCATOR
```

Contract阶段的fresh A级最终复核已经给出Blocker/P1/P2=`0/0/0`。实现完成后仍须由fresh A级reviewer只读本WO、CTR-127/BEH-046、scoped diff与上述结果，集中复核implementation Blocker/P1=`0/0`。

## 8. 失败与恢复

- 若四个Recovery builders无法在仅扩64/4096、纠正running+retryable-failed且保持旧literal byte-exact的条件下导出，停止；不得在adapter复制算法。
- 若Event inspection必须append、扫描latest、改journal schema/state、创建marker/ledger，或无法从全retained intents唯一形成inspect fold，停止并提交Event owner Contract blocker。
- 若4096 exact resource闭集无法由现有read methods完整投影，或total fold不能按revision 2 precedence唯一决定，停止；不得截断、挑current Attempt或让adapterhash。
- 若validated Operation envelope不能唯一落入4.1表、出现当前表未覆盖的合法state组合，停止并先修CTR-127；不得以fallback digest/`as`/unknown success补洞。
- 若实现要求给RecoveryStatus error union新增`REVISION_CONFLICT`、让session evidence drift复用`resumeSession` stale mapping，或绕过既有`mapPortError`把source/capability raw rejection映成`HOST_RESPONSE_INVALID`，停止并回Contract review。
- 若需要真实Host object/raw handshake才能实现consumer Port，或需要031自行实现production truth producer，停止并把`WO-ITEM-01-026` foreign exit报告给协调者；不得修改ITEM-01/Host/composition。
- 若需要package/public/global Runtime/API Report、Model/Function/Agent/AppData或allowlist外owner变更，停止并回到integration/Contract review。
- 同一focused failure经过两次有目的修正仍无法解释，或补丁开始互相补偿，停止执行并提交精确实现 blocker。

## 9. 开工顺序

### Definition of Done 与 handoff

- allowlist 内 source/recovery/Port实现完成，四个Recovery owner builders与Event retained-intent reader满足revision 3，八方法和 recovery closed dependency均有黑盒测试；core-boundary owner oracle只同步上述additive exact truth，无外部文件修改。
- production recovery 只读 canonical facts，无法证明时诚实 degraded/reconciliation；没有 startup/background mutation。
- focused/full ITEM-04、typecheck、architecture/write-owner/API/docs/diff、RC/clean全部通过。
- fresh A 级 implementation review Blocker/P1=`0/0`，再由协调者串行同步状态并 checkpoint；当前 Contract acceptance只解锁本WO实现。
- 031 acceptance只交付可注入的module source；01-026 production truth producer、composition wiring、shutdown fence和clean consumer仍作为foreign exit明确未完成，直到该WO真实accepted。

顺序固定：Stage0 R-F aggregate Gate accepted → revision 2 Contract fresh review `ACCEPT 0/0/0` → 实现发现owner-oracle allowlist blocker → revision 3 fresh correction review `ACCEPT 0/0/0` → implementation review要求真实Atomic组合测试并发现exact consumer oracle blocker → revision 4 fresh correction review `ACCEPT 0/0/0` → implementation review发现strict假绿与局部错误owner违约 → revision 5 fresh correction review `ACCEPT 0/0/0` → 恢复实现与验证 → fresh implementation review/accepted → Function/M2 integration。
