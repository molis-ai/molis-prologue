# ITEM-34 Memory 自动长期提炼实施计划

## 1. Outcome、用户价值与优先级

ITEM-34 交付 <code>MEM-04</code> / <code>MEM-04b</code> 的 **opt-in 长期 Memory 提炼**：App 在明确启用 policy 后，可从同 owner 的 exact Session / ResultResource source 中提炼少量候选，解释为什么保留、与既有 Memory 是否重复或冲突，再经 SelectionSpec-bound manual confirmation 或 ITEM-12 / 24 owner receipts 的不可削弱求交，逐条委托 ITEM-19 写入长期 Memory。

真实用户结果：

1. 用户不必在每个新 Session 重复稳定偏好、项目约束与已经确认的决策。
2. 用户可以看到“系统建议留下什么、来自哪里、为何跳过或冲突”，并只批准选中的 candidate。
3. App 可为 deterministic rules 的受控场景开启自动 promotion；ProductFunction/model proposals 永远 manual-only，confidence 只展示/排序，不能扩大 scope、降低安全阈值或自我授权。
4. crash / response loss 后，系统保留已经得到 ITEM-19 receipt 的事实，既不重复写，也不谎称批次全成或全败。
5. SDK 无 UI；App 可把 Pending / progress projection 渲染成任何界面，也可完全不渲染。

<code>MEM-04b</code> 是 **P1 feature**。默认关闭、未装配零副作用、hard deny 不可削弱、无跨 owner 写、unknown effect 不自动重放，是所有 P1 slice 的强制安全门，不是另一项 P0 feature。

## 2. 机制参考与 Prologue 取舍

| 参考 | 可吸收机制 | 明确不迁入 |
|---|---|---|
| Adeptify Nexus Harvest（本地 source） | exact source selection 与 checksum；candidate 与 promotion 分离；source revalidation；preview / confirm / receipt；idempotency、CAS 与 response-loss recovery | Nexus UI、artifact-specific target、泛型 <code>Record&lt;string, unknown&gt;</code>、独立 product shell、第二 Memory owner |
| Pi Agent Harness（本地 source） | append-only Session tree；compaction-aware projection；Operation durable boundary；未知 provider/tool effect 默认不自动重放 | 把 compaction summary 当长期 Memory；把 in-memory harness 当 Host durability 证明 |
| [OpenCode compaction](https://opencode.ai/v2/docs/compaction) | active context 可由有损 summary 替代，但早期 durable messages 仍存在；summary 是历史上下文 | summary 自动成为可信 instruction 或长期 Memory |
| [Claude Code memory](https://docs.anthropic.com/en/docs/claude-code/memory) / Codex 项目指引 | 显式文件型 project instruction 可跨 Session 装载 | 把 instruction file、AGENTS.md 或 policy text 混同为用户语义 Memory |

Prologue 的结论：**Session history / compaction、项目 instruction 与长期 semantic Memory 是三套不同 truth**。ITEM-34 只产生 untrusted candidate；它既不修改 Session tree，也不把 candidate 注入 system instruction。

## 3. 唯一 owner 与非目标

ITEM-34 唯一拥有：

- revisioned <code>MemoryRefinementPolicy</code>、policy fingerprint 与 default-off resolution；
- revisioned <code>TriggerPolicyBinding</code>（Runtime owner + automatic trigger + targetScope 单 current CAS row）；signal 不能自选 policy，binding absent/unbound 默认不启动；
- public source-selection/request，以及对 ITEM-04 owner-issued authorized snapshots 的 deterministic bounded set projection / digest；authorization / snapshot receipt truth 始终属于 ITEM-04；
- Operation 的 refinement phase / progress / bounded event projection；
- immutable <code>MemoryPromotionPlanSpec</code>、immutable <code>MemoryPromotionSelectionSpec</code>、revisioned <code>MemoryPromotionExecutionProjection</code> 与 deterministic decision；
- extract、dedupe、conflict、manual selection 与 owner-receipt intersection 的 application 编排；
- explicit public start编排、internal <code>dispatchAutomaticStart</code> closed result boundary、terminal / archive / scheduled-background-job signal 的 stateless thin adapter，以及包含 effective deadline 的统一 in-flight coalescing identity；automatic redelivery claim / replay truth仍由 ITEM-04 Operation-command owner 持久化；
- ITEM-34 TestKit、fixture schema 与 independent oracle。

| 他方唯一 owner | ITEM-34 的消费方式 | 禁止越界 |
|---|---|---|
| ITEM-19 Memory/candidate/query/mutation/retention | refinement-route typed prepare/query/accept/inspect Port + exact refs/receipts | generic consent accept、repository、index、entry codec、candidate body store、第二 ledger |
| ITEM-04 Operation / Attempt / Event / Session / ResultResource / reconcile | explicit public start的<code>OperationHandle&lt;MemoryRefinementResult&gt;</code>、automatic typed delivery claim与bound-intent owner verify、cancel by Operation revision、generic Operation aggregate next-core proposal + single-revision CAS/inspect、authorized snapshot + repeatable bounded UTF-8 view、draft Effect reserve/replay与event envelope | ITEM-34 delivery ledger、第二 Job / Attempt 状态机、resolution-only CAS、journal writer、deep import/raw transcript store、direct resource delete、重算ITEM-34 projection语义 |
| ITEM-05 / 03 ProductFunction / Model | bounded typed extractor invocation；output 仅含 untrusted draft fields | raw provider request、credential、global strategy slot、模型 self-accept / self-validation |
| ITEM-10 Pending / confirmation | SelectionSpec-digest-bound boolean decision receipt | 从 boolean receipt 推导 candidate 集合、consent token entity、UI、用户身份伪造 |
| ITEM-12 / 24 policy / approval / safety / audit | exact policy receipt 与 exact content-scan receipt 的纯求交 | composite AutoGate、caller-supplied hard deny、第二 classifier / receipt owner、raw audit body |
| ITEM-08 / 25 Agent / Job | owner-issued terminal / archive signal；typed scheduled job action 与 claim / ack / complete | loop、timer、cron、job repository、Runtime heartbeat 冒充 durable Job |
| ITEM-11 context/compaction | 可选只读 provenance ref | compaction、context selection、summary trust |
| ITEM-18 Character | exact character scope authority | character repository 或 scope 猜测 |
| ITEM-01 package/API governance | existing Memory surface extension | 新 package subpath 或 package metadata 越权 |

非目标：

- 默认开启的日记式全量记录、跨 owner/跨人提炼、无 provenance 的“模型记忆”；
- 不包含 product UI、settings screen、artifact/evidence manifest 或运行时模型名称绑定；
- 新增第十个 Composable Core strategy slot、强制向量数据库、background cron owner；
- 自动 update/delete/supersede 已存在 Memory；冲突只形成 proposal；
- 为追求“batch atomic”回滚已经提交的 Memory receipt。

## 4. 唯一端到端调用链

~~~text
explicit App command
  -> existing public runtime.memory.refinement.start(explicit)
  -> resolve exact policyRef + canonical source-request-set digest
  -> request-ledger lookup; owner Clock computes effective deadline/coalescing on miss
  -> ITEM-04 atomically starts Operation(kind="memory_refinement") + initial Attempt
  -> public start immediately returns OperationHandle

automatic owner-issued signal
  -> WO-007 thin trigger adapter
  -> ITEM-04 reserve/replay typed Operation-delivery claim
     -> completed: byte-exact replay; started: continue the same Operation
     -> new/reserved: current owner Clock/lease/expiry admission first; expired completes
        skipped on the same claim with binding/policy calls=0; only valid claims resolve
        current ITEM-34 TriggerPolicyBinding + exact policy (absent/unbound/off => zero
        Operation), then ITEM-04 bindRouting freezes those bytes
     -> routing_bound/replay: never reread binding/policy; use only its frozen routing bytes
        plus current owner Clock/lease/expiry admission, then valid routing binds owner-issued
        start_intent with exact request/deadline/coalescing facts
     -> start_intent_bound/replay: reuse its frozen admission/start facts across expiry
  -> only from start_intent_bound, WO-007 builds the exact automatic command
  -> WO-003 internal dispatchAutomaticStart
     -> operation_handle: WO-007 bindStarted/completes the same claim and consumes the handle
     -> payload-free claim_state_advanced: WO-007 takes claimId + requestFingerprint only
        from its original command, inspects ITEM-04 delivery truth, and accepts only a
        field-matching started/completed replay

both branches converge on the same ITEM-04 Operation
  -> inside Operation: ITEM-04 resolve public request to authorized source snapshot
     and persist resolvedStartFingerprint
  -> read strict textual bytes only through ITEM-04 bounded UTF-8 capability;
     zero bytes fail, interrupted reads inspect then replay same capability from ordinal 0
  -> rule extractor OR ITEM-05 typed ProductFunction
  -> per proposal aggregate checkpoint: draft_intent before stage
     -> staged after ITEM-04 private resource -> authorized after ITEM-12/24
     -> preparing CAS winner alone calls ITEM-19 -> prepared/rejected
  -> finalize candidateSetDigest in the same Operation aggregate
  -> ITEM-19 bounded query; ITEM-34 plans dedupe/conflict proposals
  -> freeze immutable PlanSpec + digest; ITEM-34 encodes revisioned execution
     as an opaque extension inside the existing ITEM-04 Operation aggregate
  -> manual: aggregate reserves confirmation intent before any document/Pending write
     -> winner creates immutable SelectionSpec + ITEM-10 Pending
     -> second aggregate transition binds Pending and settles outside-selection rows
     auto: pure intersection of already-bound ITEM-12/24 receipts
  -> FIFO row dispatch to ITEM-19 acceptance owner
  -> persist ITEM-19 MemoryCandidateAcceptanceReceipt + content handoff before marking row promoted
  -> every post-stage business outcome first commits complete cleanup seed in aggregate;
     only that CAS winner/restart creates prepared disposition, reserves one cleanup Effect,
     CASes effect_bound, then release/inspect; settled record is followed by seed removal
  -> acceptance found/not_dispatched uses ITEM-19 proof; ITEM-34 reducers produce exact
     candidate-preparation/execution/progress proposals in canonical key order and ITEM-04
     reducer binds their set digest; one Operation aggregate revision CAS writes all or none
  -> ITEM-04 terminal / reconciliation truth + bounded progress event
~~~

对 outward response loss：caller 用同一 idempotency key 重放，ITEM-04 / ITEM-19 ledger 返回原 truth；ITEM-34 不从当前 Memory 状态猜 winner。对 inward crash：恢复器先读 Operation、plan 与逐行 receipt，只有 <code>planned</code> 且没有 dispatch fence / receipt 的行可继续；<code>dispatching</code> 无 receipt 必须 reconciliation，不能自动重发。

## 5. Source Contract 审计与精确缺口

| Gap | 证据 / 影响 | 唯一 owner | 最小修订 | 解锁条件 |
|---|---|---|---|---|
| candidate payload preparation / acceptance route 缺口 | 当前 ITEM-19 <code>prepareExtraction</code> 仅收 source/policy/target，generic consent accept也不能证明 ITEM-34 safety/preimage | ITEM-19 | additive <code>route="memory_refinement_v1"</code> closed prepare/accept/inspect：policyRef、preparedAt/expiresAt+Clock、staging binding、source anchors、authority receipts与handoff；generic consent入口拒绝该route | 对应 ITEM-19 owner WO done；current Contract/source/tests 与 direct commands 通过 |
| lifecycle / automatic delivery owner 未可用 | ITEM-04 Operation / Attempt owner WOs 尚未完成；没有跨expiry replay的typed delivery claim、full-binding cleanup Effect proof或generic aggregate transition seam；ITEM-34不能自建Job/delivery/partial ledger | ITEM-04 | 冻结start→handle、initial progress+candidate/execution absent；owner-safe core snapshot；completed/started delivery replay precedence；cleanup proof/requestRelease effectBinding；ordered三key extension proposals+owner core由单aggregate revision CAS all-or-none | owner WOs done；current Contract/source/tests与direct commands通过，foreign/external-deref/partial/recompute mutation均失败 |
| source authority / bounded content / draft lifecycle / delayed revalidation 缺口 | public request不能自报digest；authorized snapshot还缺Operation/Attempt-bound repeatable bounded UTF-8 capability、zero-byte/replay/inspect、media/encoding/expiry、exact anchors与Pending后revoke/purge revalidation；scan前的blocked/secret draft不能滞留public ResultResource | ITEM-04 | request→owner-issued snapshot；issue/read/inspect strict UTF-8 capability（same capability replay from ordinal 0）；operation-private encrypted pending resource + closed subject/reason cleanup/reconcile；promotion fence返回usable/revoked/purged/unknown proof | owner WO done；current Contract/source/tests 与 direct commands 通过 |
| extractor 缺口 | current ITEM-05 result 无 ITEM-34 所需 function fingerprint 与 parent-child Operation linkage projection；raw model seam 禁止 | ITEM-05（调用）/ ITEM-03（provider） | ProductFunction terminal projection明确绑定 parent refinement Operation、ProductFunction 自身 Operation/Attempt、function/input-output Contract/prepared/result/validation facts与 parentLinkageDigest；四字段 proposals 永远 manual-only；ruleset 是 policy 内嵌 closed value，不需第二 owner | ITEM-05 owner WO done；current Contract/source/test revision + direct commands通过；rules codec完成 |
| semantic query capability 缺口 | 0 hit 不能区分 exact-only 与 semantic unavailable；relation/version 未签署 | ITEM-19 | exact dedupe always；<code>exact_only/semantic_supported/unavailable</code> + version/fingerprint/query receipt；semantic_required fail closed | query owner WO done，current Contract/source/fixture revision与preimage已冻结且 direct commands 通过 |
| manual confirmation / cancel 缺口 | boolean Pending receipt 不能凭空产生 candidate refs；awaiting_confirmation cancel 不能遗留 open Pending | ITEM-10 | ITEM-34 先冻结 exact SelectionSpec；Pending descriptor 绑定 owner / operationRef / planDigest / selectionDigest / expiry；resolve 只返回 approved / rejected / expired；复用 owner 的 open→cancelled transition，late response effect=0 | owner WO done；current Contract/source/test revisions 与 direct commands 通过 |
| pre-persist policy / safety 缺口 | candidate 不能先持久化再做 scan；ownerless composite gate 会成为第二 authority | ITEM-12 / ITEM-24 | ITEM-12 增加 memory-candidate-draft PolicyTarget；ITEM-24 SecretScanner 增加相同 exact target，并由 ITEM-24 唯一拥有 secret / private-path / instruction-injection finding classes | 两 owner WOs done，current source/receipt/fixture revision与preimage已冻结且 direct commands 通过 |
| candidate provenance / preview / expiry / content handoff / acceptance inspection 缺口 | current coarse sourceRefs 丢 EventCursor window；public preview 不能暴露 private staging resource；candidateTtl 未在 final fence 由 owner+Clock 验证；accept 后若无 copy/ownership-transfer proof 就不能释放 staging；generic inspect 不足以闭合 recovery | ITEM-19 | refinement-route preparation receipt保存 bounded source anchors+digest、policy/Clock/staging truth；提供owner-redacted preview；promotion前inspect exact expiry；acceptance证明同contentHash/bytes copy或durable transfer；closed inspect绑定Operation/Attempt/effect/dispatch/idempotency/authorization/availability | owner WO done；current Contract/source/recovery tests 与 direct commands 通过 |
| trigger 缺口 | Agent terminal / session archive / typed scheduled job owner WOs 尚未完成；Runtime heartbeat 不是 durable background claim | ITEM-08 / ITEM-25 | typed signal 与 <code>scheduled_background_job</code> action / claim / ack / complete Port；payload 无正文 | 对应 owner WOs done，current source/consumer-test revision已冻结且 direct commands 通过 |
| public surface 缺口 | architecture 只声明 <code>@prologue/sdk/memory</code> / <code>runtime.memory</code> | ITEM-19 / ITEM-01 | additive <code>runtime.memory.refinement</code> extension seam 与 API governance allowlist | package entrypoint/API-report owner WOs done，current revision已冻结且 direct commands 通过 |

任何 gap 未闭合时，相关 WO 维持 <code>incomplete / blocked</code>；执行者不得在 ITEM-34 内发明相近 Port。

## 6. 状态、并发与恢复设计

### 6.1 Shared Operation truth

ITEM-04 拥有 Operation / Attempt 的 prepared、running、terminal、cancel 与 reconciliation truth；public <code>start</code> 返回 ITEM-04 handle。ITEM-34 progress 只保存可选 <code>activeAttemptRef</code>，不得把历史 Attempt 固定成当前 truth：

~~~text
phase =
  source_validation
  | extracting
  | candidates_prepared
  | planning
  | confirmation_preparing
  | awaiting_confirmation
  | promoting
  | settled
~~~

phase 是 projection，不可出现与 Operation terminal truth 冲突的独立 terminal state。Operation terminal 后，projection 只能补齐 <code>settled</code> 或安全摘要，不能重新打开 Operation。

### 6.2 PlanSpec、SelectionSpec 与 logical execution projection

每个 immutable PlanSpec 包含 1～64 个按 <code>rowIdentityDigest</code> raw bytes 升序的 row，并固定 <code>planRevision=1</code>、DecisionBasis 与 rowDigest。<code>rowId</code>只从rowIdentityDigest派生，rowDigest再绑定identity+staging+decision，二者无循环。Candidate partial checkpoint、execution与progress是同一ITEM-04 Operation aggregate内三个ITEM-34-owned opaque logical projections；数组key唯一且按candidate-preparation、execution、progress排序，ITEM-04只验证envelope并single-CAS，不decode：

~~~text
planned
  -> dispatching
  -> promoted | skipped_duplicate | rejected_policy | conflict_manual
               | supersession_proposed | not_selected | cancelled | deadline_exhausted
               | candidate_expired | pre_dispatch_gate_failed
               | promotion_limit_reached | pipeline_stopped
               | reconciliation_required
~~~

- PlanSpec freeze 后不可增删、改序、替换 candidate 或改变 DecisionBasis。Execution transition 只接受 closed command，不接受 caller supplied <code>nextRow</code>。
- manual 体验通过 <code>getPlanPreview</code> 与 immutable SelectionSpec 保留：App提交subset后先从stable Operation/Plan/subset/selection/time/budget/Clock计算manual semantic fingerprint，单向派生ITEM-10 fp/key，再取得deterministic no-side-effect descriptor；第一aggregate transition冻结intent与expected Pending/descriptor，winner才创建SelectionSpec/request Pending，第二transition验证owner binding并settle selection外rows。Descriptor/receipt不得反向进入manual fingerprint。
- promotion 逐行 FIFO，单 Operation 同时最多一个 ITEM-19 mutation in flight。
- exact duplicate 可直接 skip；conflict / supersession 只提 proposal，不自动 update/delete。
- Plan按canonical promotion order冻结maxPromotions limit disposition；0合法，surplus是promotion_limit_reached且Effect=0，manual subset不得超过remaining budget。一行known failure不回滚先前receipt；failureMode=stop以cause-bound batch pipeline_stopped终结其余planned rows，continue_safe_rows才继续；unknown effect永远stop+reconcile。
- acceptance row进入reconciliation后，只有ITEM-19 found proof可经closed promoted-resolution提交，或not_dispatched proof可经safe-retry回到dispatching。ITEM-34从同一aggregate读取三个extensions并生成ordered proposal set；ITEM-04 reducer只绑定set digest并生成next-core；repository对一个current aggregate revision single-CAS core+三extension outcomes。相同inspect key再次unknown必须byte-exact replay且target不变。
- cancel/deadline 在dispatch fence前分别把planned rows settle为cancelled/deadline_exhausted，并同CAS写operation_cancelled/operation_timed_out cleanup seeds；dispatching先reconcile。confirmation_preparing/awaiting状态先锁定aggregate终止truth，再复用ITEM-10 open Pending→cancelled；late response executor=0。
- source availability unknown发生在dispatch前时返回稳定retryable error，row与aggregate/cleanup target不变，accept/Effect=0；它不是public reconciliation target。
- 每个 Memory dispatch 前，ITEM-19 以 candidate exact revision/preparedAt/expiresAt + current Clock receipt 复验；expired 写 closed candidate_expired projection，Memory=0，旧 Pending approval 不能复活。

### 6.3 Idempotency / CAS

- public explicit start只返回handle；automatic以唯一claimKey reserve/replay并只调用internal dispatchAutomaticStart。Verified result携operation handle；state-advanced result仅为无payload marker，由WO-007从原command identity做delivery inspect；其他verify失败inspect=0。Valid routing以同一key CAS冻结start_intent，WO-003先经ITEM-04 narrow verify再以同一claimKey查/create Operation；verify前Operation/policy/Clock/routing=0。首次start miss创建initial progress(source requested、candidate/execution absent)并立即返回handle；authorized snapshot后generic bind resolved source。不同effective deadline不得coalesce。
- policy put 与 TriggerPolicyBinding bind/unbind 都使用 exact expected revision / CAS；revision 不可由 caller 跳号。Automatic binding 以 owner+trigger+targetScope 唯一，absent/unbound=none，policy update 不自动跟随，App 必须 rebind exact ref/fingerprint。
- source、policy、candidate、existing Memory 与 confirmation 均按 exact revision 冻结；任一 drift 在下一外部 effect 前 fail closed。
- plan/row receipt 由 immutable preimage digest 绑定；不使用时间、random、path、object enumeration 或模型名称。
- owner lane 使用 owner Contract 已冻结的 lease / mutation queue；禁止 last-write-wins。

## 7. 安全、隐私与自动 promotion hard floor

policy 是 allowlist，不是 authority。ITEM-34 不拥有 composite AutoGate；它只对 owner receipts 执行纯求交。任何 proposal 在 ITEM-19 candidate persistence 前必须：

1. 从 frozen policy / authorized source snapshot 派生 scope、retention、provenance、refs 与 validation target；extractor 不得自报这些权威字段；
2. ITEM-12 exact policy result 绑定 memory-candidate-draft target、content / source / operation fingerprint；
3. ITEM-24 exact <code>SecretScanDecisionReceipt</code> 绑定相同 pending ResultResource、target、ruleset 与 fingerprint；
4. ITEM-24 owner 的 secret / private-path / instruction-injection classes 均已执行；
5. hard deny、policy deny、scan block / unavailable、receipt drift 均在 candidate writer 前终止，且永不转 manual；
6. 只有 owner <code>ask</code> 或 scanner <code>warn</code> 可形成 manual candidate；全部 allow 也只有 App-owned deterministic ruleset 的 exact <code>autoEligible</code> fact 可成为 auto row。ProductFunction/model proposal 始终 manual-only，confidence 仅用于排序/展示；
7. ITEM-19 在最终 Memory commit 前重新验证同一 policy / scan / selection receipts。

Scan 前的 untrusted draft正文只能进入ITEM-04 operation-private encrypted pending ResultResource。每个proposal在stage前由aggregate CAS写body-free intent，随后staged→checking_policy→policy_checked→checking_scan→authorized→preparing→prepared/rejected checkpoint确保每个external call只有intent winner执行；stage/preparation unknown分别形成draft_stage/candidate_preparation target，cancel/deadline也必须先inspect。全部terminal后按prepared/rejected_staged/rejected_not_staged closed tuple冻结candidateSetDigest。每种post-stage业务disposition先在aggregate CAS写完整cleanup seed（binding、subject、reason、handoff、businessOutcomeDigest）；CAS winner/restart才由WO-004创建prepared record、reserve Effect、effect_bound并requestRelease完整effectBinding。Known settled后generic transition移除seed；unknown让record/seed/progress/core共享draft_cleanup target。Pre-persist rejected始终proposal subject；WO-005/006不得另建record或direct release。Promoted commit不因cleanup unknown回退。

任一 hard fail：candidate write=0、Memory write=0，并只记录 bounded rejection projection。Caller 不能设置、删除或缩窄 hard-deny floor；模型输出只能是 untrusted extractor draft，不能提供 approval、confirmation、owner、scope、retention、provenance 或 validator receipt。

事件、错误、日志只含 safe refs、counts、phase、stable code 与 digest；不含 source body、candidate body、prompt、absolute path、owner raw ID、credential、provider frame 或 stack。

## 8. 原子 Actions 与依赖

| Action | Scope / owner output | Direct prerequisites | 交接与禁止 |
|---|---|---|---|
| <code>ACT-ITEM-34-001</code> | closed policy/source/Plan/Selection/cleanup/confirmation/candidate-checkpoint/execution/progress codecs + generic transition reducer；冻结全部ID/digest与三literal extension preimage | owner-defined ExactRef/OwnerScope/RuntimeError；ITEM-04/19 type semantics | 不签发owner receipts；不做I/O/repository/Operation reducer；无JSON第二codec或arbitrary next row |
| <code>ACT-ITEM-34-002</code> | revisioned policy + TriggerPolicyBinding application/repository + default-off resolver | ACT-001；ITEM-12 hard-floor seam | binding absent/unbound、policy absent/mode=off 零 schedule；signal 不选 policy；不注册第二 Admin kind |
| <code>ACT-ITEM-34-003</code> | explicit public start→OperationHandle + internal <code>dispatchAutomaticStart</code>→<code>operation_handle &#124; claim_state_advanced</code>、owner-safe aggregate snapshot、initial requested source binding、generic ordered extension transitions、progress/event | ACT-001/002；ITEM-04 Operation/Attempt/Lease/Event/core proposal与bound-intent verify | automatic marker无payload且不inspect/callback；无job/delivery ledger、外部dereference或multi-record事务；physical owner不decode/recompute |
| <code>ACT-ITEM-34-004</code> | authorized UTF-8 source、typed extraction、per-proposal aggregate checkpoint、pre-persist safety、ITEM-19 prepare；唯一cleanup coordinator | ACT-003；ITEM-04 snapshot/read/staging-cleanup；ITEM-05/12/24/19 | stage/prepare只由checkpoint CAS winner调用；业务seed先commit；WO004才release |
| <code>ACT-ITEM-34-005</code> | deterministic dedupe/conflict/supersession **proposal** planner | ACT-004；ITEM-19 bounded query | 不 update/delete Memory |
| <code>ACT-ITEM-34-006</code> | preview / SelectionSpec / owner-receipt intersection + FIFO refinement-route promoter + acceptance/draft-cleanup exact reconcile | ACT-005；ITEM-10 / 12 / 24；ITEM-19 receipt/inspect/handoff；ITEM-04 reconcile/cleanup；ACT-004 disposition coordinator | 无 direct resource release、composite gate、generic consent accept、假batch atomicity或unknown重发；cleanup unknown不回滚promoted |
| <code>ACT-ITEM-34-007</code> | explicit facade forwarding + terminal / archive / scheduled-job thin adapters；automatic claim/start-intent编排、internal dispatcher result消费与effective-deadline coalescing | ACT-002 / 003；ITEM-04 typed Operation-delivery claim；ITEM-08 / 25 signals / claim | advanced marker只用原command identity inspect；不拥有 dispatcher implementation、scheduler/loop/timer/claim/delivery ledger；不把 heartbeat 当 background job |
| <code>ACT-ITEM-34-008</code> | TestKit、Memory doubles、closed fixtures、mutation oracle | ACT-001～007 done；owner Contract、current source与direct commands一致 | Mock 不声明 Host durability/security/provider 能力 |
| <code>ACT-ITEM-34-009</code> | existing Memory facade extension、composition、API report/clean consumer | ACT-008；ITEM-19/01 extension seam | 不新增 <code>@prologue/sdk/memory-refine</code> |

## 9. Closed fixtures 与 independent oracle

所有 JSON object 都是 plain closed data object；拒绝 extra/symbol/accessor/inherited/Proxy/undefined/non-finite/unsafe integer；所有字符串按 UTF-8 bytes 计上限；输出 detached + deep frozen。

| Fixture ID / path | Header exact keys | Rows / coverage |
|---|---|---|
| <code>FX-ITEM-34-001</code> <code>packages/sdk/test/fixtures/item-34/domain-policy-v1.json</code> | <code>schemaVersion, fixtureId, policies, triggerBindings, sourceSets, pendingResources, stagedDispositions, candidatePreparations, extractorResults, planSpecs, selectionSpecs, reconciliationTargets, digestKeyVectors, executionTransitions</code> | 16 policy + 12 binding + 12 source + 8 resource + disposition states + all helper vectors including three exact codecs/ordered proposals + 10 extractor + 12 Plan + 8 Selection + 36 transitions |
| <code>FX-ITEM-34-002</code> <code>.../policy-resolution-v1.json</code> | <code>schemaVersion, fixtureId, cases</code> | 32 policy/binding resolution/CAS/default-off/current-head |
| <code>FX-ITEM-34-003</code> <code>.../operation-recovery-v1.json</code> | <code>schemaVersion, fixtureId, cases</code> | 36 explicit public handle/internal dispatcher closed-union/idempotency/cancel/Pending/crash/response-loss/concurrency |
| <code>FX-ITEM-34-004</code> <code>.../extract-candidate-v1.json</code> | <code>schemaVersion, fixtureId, sources, readCapabilities, readInspections, pendingResources, stagedDispositions, candidateCheckpoints, extractorResults, policyReceipts, scanReceipts, candidatePreparationReceipts, cleanupOutcomes, cases</code> | 46 capability/UTF-8/function/checkpoint CAS/crash/pre-persist scan/prepare/resource-cleanup cases |
| <code>FX-ITEM-34-005</code> <code>.../dedupe-plan-v1.json</code> | <code>schemaVersion, fixtureId, candidatePreparationExtensions, queryCapabilities, memories, stagedDispositions, cases</code> | 36 finalized-extension/exact/semantic-capability/rejection/conflict/supersession/replay，含open/digest drift与rejected-draft settled/unknown/missing/changed-subject |
| <code>FX-ITEM-34-006</code> <code>.../promotion-recovery-v1.json</code> | <code>schemaVersion, fixtureId, planSpecs, confirmationRequestDescriptors, confirmationIntents, selectionSpecs, policyReceipts, scanReceipts, confirmationBindings, confirmationReceipts, candidateEligibility, sourceAvailability, resourceCleanup, reconciliationTargets, acceptanceInspections, cases</code> | 52 preview/two-transition manual/auto/expiry/source-unknown/deadline/all-disposition cleanup/FIFO/CAS/crash/inspect |
| <code>FX-ITEM-34-007</code> <code>.../trigger-coalescing-v1.json</code> | <code>schemaVersion, fixtureId, triggerBindings, signals, scheduledActions, claims, operationDeliveryClaims, cases</code> | 38 binding/off/allow/ITEM-04 completed/start-intent/started cross-expiry replay、routing/reserved expiry skip、internal operation_handle与payload-free advanced/original-command inspect、effective-deadline coalesce/immediate-handle/claim/ack/complete/restart |
| <code>FX-ITEM-34-008</code> <code>.../adversarial-v1.json</code> | Contract exact closed header | 64 security/parity cases + 32 named mutants |

Oracle 不调用 production parser/reducer/digest helper 生成 expected。它独立：

- 手写 RFC 8259-compatible canonical scalar/object encoder（exact sorted known keys，不枚举任意 input）；
- 手写 length-prefix SHA-256 preimage builder；
- 用 fixture expected rows 校验状态与 call trace；
- 断言 candidate/Memory/Operation/confirmation/safety Port 的 exact call count 与顺序；
- 32 mutants必须分别被实际production mutation或test-local semantic mutant杀死，不能只比较名称、alias或stringify差异。

## 10. Direct validation gates

所有命令 <code>cwd="."</code>，不用 package-manager wrapper、安装或网络；expected exit=0。

~~~json
{"id":"VAL-ITEM-34-001","cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/domain-policy.test.ts","packages/sdk/test/item-34/policy-service.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
{"id":"VAL-ITEM-34-002","cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/operation-orchestrator.test.ts","packages/sdk/test/item-34/extract-candidate.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
{"id":"VAL-ITEM-34-003","cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/dedupe-plan.test.ts","packages/sdk/test/item-34/promotion-recovery.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
{"id":"VAL-ITEM-34-004","cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-34/trigger-coalescing.test.ts","packages/sdk/test/item-34/parity-adversarial.test.ts","packages/sdk/test/public/memory-refinement-package.test.ts"],"timeoutMs":360000,"expectedExitCode":0}
{"id":"VAL-ITEM-34-005","cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/memory/refinement/public.ts","packages/sdk/src/testing/item-34.ts","packages/sdk/test/public/memory-refinement-package.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
~~~

每份 WO 还冻结 scoped argv 与自身 exact allowlist；不存在的 future files 不可在 blocker 未解锁时执行。

## 11. Milestones 与退出门

| Slice | Priority | Actions | Exit |
|---|---|---|---|
| <code>REFINE-P1-A</code> | P1 | 001～005 | explicit source → candidate → immutable manual plan；Memory write=0 |
| <code>REFINE-P1-B</code> | P1 | 006 | plan preview + SelectionSpec confirmation + per-row recovery；ITEM-12 / 24 owner receipts 与 ITEM-19 acceptance inspection 已闭合 |
| <code>REFINE-P1-C</code> | P1 | 007 | terminal / archive / scheduled-job thin triggers；off policy 零 Operation |
| <code>REFINE-P1-D</code> | P1 | 008～009 | parity/adversarial + existing Memory public extension / clean consumer |

Item 退出门：

- 9 份 WO done，全部 current source revision/hash、public owner mapping 与 direct gates 稳定；
- 默认/未装配的 Operation、provider、candidate、Memory write 计数均为 0；
- manual 与 auto 全矩阵证明无模型 self-accept、无跨 owner、无 silent supersede；
- crash/response loss 证明每个 committed Memory receipt 最多一次，unknown effect 进入 reconcile；
- Runtime/Mock 同 Contract；Mock 明确排除 Host durability/network/keychain/sandbox/真实 provider 能力；
- API 只扩展既有 Memory surface；无 deep import、UI、artifact/evidence manifest 或模型绑定。
