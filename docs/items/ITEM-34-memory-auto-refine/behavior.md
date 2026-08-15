# ITEM-34 Memory 自动长期提炼 Behavior

## 1. Behavior authority

本文件只描述 ITEM-34 policy / orchestration / projection 的 observable behavior。ITEM-04 的 OperationHandle / Attempt / terminal / reconciliation / event envelope、ITEM-19 的 candidate / Memory / acceptance receipt / inspection、ITEM-10 的 confirmation、ITEM-12 / 24 的 policy 与 content-scan receipts，以及 ITEM-08 / 25 的 trigger / claim truth 始终优先；ITEM-34 不复制它们。

## 2. Default、normal 与用户选择

| ID | 场景 / precondition | Observable result | 禁止结果 |
|---|---|---|---|
| <code>BEH-ITEM-34-001</code> | module 未装配 | existing Memory facade 的 optional refinement property absent；Operation/provider/candidate/Memory calls=0 | always-present throwing stub、lazy schedule、隐式默认 policy |
| <code>BEH-ITEM-34-002</code> | policy missing / mode=off / trigger 不在 allowlist | fail closed；sources 不读；所有 effect count=0；关闭状态只有 mode=off 一份 truth | 额外 enabled flag、为“方便”创建 Operation 或调用 extractor |
| <code>BEH-ITEM-34-003</code> | App explicit + valid manual policy + exact source requests | start原子创建ITEM-04 Operation+initial Attempt，progress source=requested、candidate/execution absent并立即返回handle；snapshot后generic transition绑定resolved source；candidate每步用aggregate checkpoint，finalized digest后才Plan | 返回handle前读正文、用request digest冒充sourceSet、外部candidate ledger、提前accept |
| <code>BEH-ITEM-34-004</code> | App 获取preview并提交exact subset | 先以describe前stable fields算manual fingerprint并单向派生ITEM-10 fp/key，才pure describe；第一aggregate CAS冻结intent（selection/time/budget、expected Pending/descriptor、expiry/Clock/keys）；winner才写SelectionSpec/request Pending；第二CAS验证owner binding并终结subset外rows | descriptor/receipt反向进入manual fp、describe循环、CAS前open Pending、超budget |
| <code>BEH-ITEM-34-005</code> | SelectionSpec外manual rows，或receipt rejected/expired | bind Pending时selection外rows无条件settle_unselected+cleanup seeds；rejected/expired再settle selected rows；counts从execution reduce，Memory=0 | 遗留planned row、第二Pending、mutable Plan、auto fallback |
| <code>BEH-ITEM-34-006</code> | valid auto policy + deterministic rules autoEligible fact + ITEM-12 policy allow + ITEM-24 scan allow | ITEM-34 纯求交 receipts；仅 rules-derived eligible + all-allow row 逐条 promotion；confidence 不授予 authority；每个 promoted 必须有 ITEM-19 closed acceptance receipt；counts 由 execution rows reduce | ProductFunction/model auto、composite gate receipt、batch-wide synthetic receipt、模型 self-accept |
| <code>BEH-ITEM-34-007</code> | policy ask 或 scanner warn；或 policy deny / hard deny / scanner block / unavailable / drift | ask / warn 才可形成 SelectionSpec-bound Pending；其余 hard failure 在 candidate persistence 前 deny，candidate / Memory write=0，永不转 manual | caller 修改 hard floor、silent overrule、scan-after-persist、unavailable→manual |
| <code>BEH-ITEM-34-008</code> | extractor 返回 0 proposal | Operation known terminal，plan absent，counts 全 0；不是错误 | 空 plan、伪 candidate |

## 3. Source、提炼与 Memory 边界

| ID | 场景 | Observable result |
|---|---|---|
| <code>BEH-ITEM-34-009</code> | public Session request 经 ITEM-04 解析为 EventCursor-bounded authorized snapshot | digest/reliable prefix/receipt只来自ITEM-04；正文仅经ITEM-04签发的Operation/Attempt/access-receipt/media/bytes/deadline-bound strict-UTF-8 capability读取；中断后inspect same capability，usable才从ordinal 0完整重放；ITEM-34不deep import，event/error无body |
| <code>BEH-ITEM-34-010</code> | public ResultResource request 经 ITEM-04 解析为 exact snapshot | resource owner先授权，再签发repeatable bounded read capability；<code>bigint</code> declared/max/actual bytes、media/encoding、capability fingerprint在extractor前逐项验证；zero bytes稳定<code>SOURCE_EMPTY</code>且stream/extractor/candidate=0；caller digest不被读取 |
| <code>BEH-ITEM-34-055</code> | ITEM-34 编译 source set / digest | 只复制 ITEM-04 owner-issued snapshots 后 canonical sort / bound / digest；不签发、替换或推断 authorization / snapshot receipt |
| <code>BEH-ITEM-34-011</code> | compaction / branch summary 作为 source | 当作 untrusted historical text，可产生 candidate proposal；不得成为 instruction 或绕过 validation |
| <code>BEH-ITEM-34-012</code> | cross-owner、unreliable prefix、missing/redacted/private source | 安全等价的 source denied/unavailable；extractor/candidate/Memory calls=0 |
| <code>BEH-ITEM-34-013</code> | rule extractor | input 绑定 policy 内嵌 closed ruleset definition/fingerprint；result rulesetId/fingerprint 与 1:1 rule facts byte-equal，禁止 ProductFunction terminal fields；四字段 drafts + rule facts 产生 byte-identical output digest；无 provider call |
| <code>BEH-ITEM-34-014</code> | typed ProductFunction extractor | input/result exact function fingerprint + input/output Contract refs/fingerprints 相同；ITEM-05 owner 需新增的 terminal projection 明确区分 parent refinement Operation 与 ProductFunction 自身 Operation/Attempt，并绑定 parentLinkage/prepared/result/validation digests，当前不存在独立 invocation receipt；父子/foreign Operation 混用即 contract mismatch；output digest绑定该 projection与四字段 drafts；所有 proposals manual-only，confidence只展示；scope/retention/provenance/refs/validation receipt不能由 function 输出 |
| <code>BEH-ITEM-34-015</code> | source/policy drift 发生在 candidate 准备前 | 当前 Operation 不继续；创建新 Operation 重新冻结；不得 latest-rebind |
| <code>BEH-ITEM-34-016</code> | candidate prepare | 每proposal按draft_intent→staged→checking_policy→policy_checked→checking_scan→authorized→preparing→prepared/rejected推进；每个external call前先CAS冻结request fp/key，仅winner调用；stage/prepare response loss分别用owner closed inspect，unknown形成draft_stage/candidate_preparation target；全部terminal才finalize candidateSetDigest | body进checkpoint、call-before-intent、CAS loser调用Port、外部candidate repo、猜unknown未执行 |
| <code>BEH-ITEM-34-056</code> | zero bytes、unsupported/binary media、encoding mismatch、invalid UTF-8、lone surrogate、chunk gap/duplicate final/declared或ceiling+1，或same capability replay bytes不同 | ITEM-04 issuance/reader/extractor前 stable source/contract error；partial buffer丢弃且candidate/Memory=0；Rules只接text/plain，ProductFunction只接其 exact input Contract允许的 textual projection |
| <code>BEH-ITEM-34-057</code> | rules 同行多命中、duplicate content、超过 maxCandidates | source→line→policy-rule order；每行第一 rule wins；后续 exact kind+content suppressed；收满 maxCandidates立即停止；无 truncation-dependent provider output |
| <code>BEH-ITEM-34-067</code> | scan前stage untrusted draft正文 | 先以aggregate CAS写body-free draft_intent（完整stage target/fingerprint/key），winner才调用ITEM-04创建operation-private encrypted owner-purge resource；response loss用inspectStageByRequest：found→staged，not_staged仅原body仍在时same-key stage、否则stable fail，unknown→draft_stage target；preview/event/error不露body |
| <code>BEH-ITEM-34-068</code> | 任一post-stage业务exit或promoted disposition | 先用同一Operation aggregate CAS提交business truth+完整cleanup seed；loser coordinator/Effect=0。Winner/restart才让WO-004从seed create/replay prepared，prepared winner带full staging reserve Effect、验证owner proof、派生effectBinding并requestRelease；settled后generic transition移除seed；unknown时record/seed/progress/core同target | prepared-first split brain、CAS loser预取Effect、owner重算ITEM34 reason/fingerprint、WO005/006第二record/direct release |
| <code>BEH-ITEM-34-070</code> | candidate accepted 后 staging resource handoff | ITEM-19 refinement acceptance receipt 必须证明相同 contentHash/bytes 已复制到 Memory-owned storage，或完成 owner-issued durable ownership/retention transfer；前者才以accepted reason release staging，后者保留transferred resource；handoff unknown/forged → acceptance reconciliation；cleanup unknown →独立draft-cleanup reconciliation，均不回退已知promoted/Memory commit |
| <code>BEH-ITEM-34-071</code> | ITEM-34-owned codec | 三literal domain prefixes冻结candidate-preparation/execution/progress完整tuples与union presence；candidate logical revision=extension revision；logical bytes无updatedAt；stable Operation identity派生ref id；businessOutcome/candidateRejection/manualConfirmation fingerprints无循环；proposal array恰三key且canonical order |
| <code>BEH-ITEM-34-072</code> | 任一ordinary/reconcile aggregate transition | ITEM-34生成三条ordered extension proposals，ITEM-04 owner proposal只绑定set digest与next core；一个aggregate revision all-or-none。Acceptance unknown只接受ITEM-19 found/not_dispatched；same unknown target不变。Response loss按operationRef+transitionKey+proposalSetDigest inspect；无reconciliation-only CAS/第二ledger | core/extension torn write、physical ownerdecode/recompute、外部dereference、两target互cast |
| <code>BEH-ITEM-34-073</code> | candidate checkpoint crash/并发 | draft_intent在stage前，preparing在ITEM-19前；每步CAS winner alone calls lower Port。Intent后stage found→bind/cleanup，known not-staged→stable fail且cleanup=0；最多64 unique tuples，finalized后immutable | body持久化、second resource/candidate、超过64、finalize后追加 |
| <code>BEH-ITEM-34-074</code> | source availability revalidate=unknown且未dispatch | stable retryable SOURCE_AVAILABILITY_UNKNOWN；row/aggregate/cleanup target不变，accept/Effect=0；same-key retry。Public reconcile仍仅真实unknown effect targets | unknown伪作revoked、写reconciliation target、自动accept |
| <code>BEH-ITEM-34-075</code> | pre-Plan cancel/deadline遇到draft_intent/staged/checking/authorized/preparing | draft_intent先inspect stage；found/staged写closed rejected+seed，not_staged无seed，unknown→draft_stage target。preparing用ITEM-19 same-key inspect；found先bind prepared再终结，not_dispatched终结，unknown→candidate_preparation target | 猜未stage/未prepare、漏cleanup、自动重发candidate |

## 4. Dedupe、conflict 与 supersession

| ID | 输入关系 | Decision / effect |
|---|---|---|
| <code>BEH-ITEM-34-017</code> | same kind/scope + exact contentHash | <code>skip_duplicate</code>；ITEM-19 mutation=0 |
| <code>BEH-ITEM-34-018</code> | bounded query=overlap | <code>conflict_manual</code>或 manual merge proposal；不读取 Memory 正文，不自动 merge |
| <code>BEH-ITEM-34-019</code> | bounded query=conflict | <code>conflict_manual</code>；App 得到 existing exact ref 与 safe reason，无正文 |
| <code>BEH-ITEM-34-020</code> | candidate 可能替代 existing | <code>supersession_proposed</code>；ITEM-34 不调用 update/delete；后续变更是独立 ITEM-19 command 与 consent |
| <code>BEH-ITEM-34-021</code> | query hits 乱序、同ref重复、超过20、非法score或same-ref事实冲突 | 乱序与byte-identical duplicate合法；ITEM-34复制后按ExactRef canonical bytes排序并仅去重identical tuple。>20、score非法或same-ref任一事实不同才Contract mismatch；wire order不进入hitSet/Plan语义 |
| <code>BEH-ITEM-34-058</code> | exact_only / semantic_if_available / semantic_required | exact contentHash dedupe始终可用；exact_only只能 exact+1000；if-available 可显式 exact-only；required unavailable fail closed；0 hit 不冒充 semantic capability；query capability/version/receipt进入 DecisionBasis |

## 5. Error precedence、取消与 timeout

| ID | 场景 | Observable result |
|---|---|---|
| <code>BEH-ITEM-34-022</code> | malformed input 与 missing policy 并存 | input invalid 优先；repository call=0 |
| <code>BEH-ITEM-34-023</code> | idempotency same key / same startRequestFingerprint | ITEM-04 Operation command truth在policy/source I/O前返回原OperationHandle/progress/PlanSpec/SelectionSpec/receipt；即使current source不可读也不新增effect；automatic redelivery先replay ITEM-04 typed delivery claim，ITEM-34无第二ledger |
| <code>BEH-ITEM-34-024</code> | same key / different fingerprint | global idempotency conflict；低优先级 ports=0 |
| <code>BEH-ITEM-34-025</code> | AbortSignal 在首个 effect 前 | ITEM-04 canonical cancelled/no-start 语义；candidate/Memory=0 |
| <code>BEH-ITEM-34-026</code> | cancel 以 exact Operation revision 在线性化前赢过 row dispatch | 后续 planned rows 不 dispatch；已 terminal rows 保留；progress revision 不充当 cancel authority |
| <code>BEH-ITEM-34-027</code> | row dispatch 先赢过 cancel | 先对账该 row；found receipt→promoted，unknown→reconciliation；cancel 不伪装 undo |
| <code>BEH-ITEM-34-028</code> | deadline在pre-Plan或planned rows耗尽 | owner Clock/deadline proof驱动batch settle_deadline_exhausted；所有staged tuples/rows同aggregate CAS写operation_timed_out seeds，unstaged intent无cleanup；safe result=failed/operation_timed_out | 伪装user cancel、逐row torn timeout、seed漏写 |
| <code>BEH-ITEM-34-029</code> | deadline在external dispatch后耗尽 | dispatching/acceptance unknown不timeout-settle；以exact Operation/Attempt/Effect/dispatch/key inspect/reconcile。Awaiting Pending先锁定timeout truth再ITEM-10 cancel，late response promotion=0 | timeout推断未执行、回滚promoted |
| <code>BEH-ITEM-34-076</code> | maxPromotions=0或promotable rows超过ceiling | Plan按canonical promotion order冻结allowed/surplus；surplus一次CAS写promotion_limit_reached+seed，Effect=0；manual subset不得超过snapshot remaining budget | 随机截断、超额Pending/dispatch、把surplus伪not_selected |
| <code>BEH-ITEM-34-077</code> | failureMode=stop且出现首个known row failure | batch pipeline_stopped绑定cause row/error safe digest并终结其余planned rows+seeds；continue才继续 | 已dispatch回滚、无cause proof、逐row torn stop |

## 6. Crash、response loss 与 restart

| ID | Crash window | Required recovery |
|---|---|---|
| <code>BEH-ITEM-34-030</code> | Operation create / automatic delivery response loss与跨expiry redelivery | public start只回handle；WO-007调用internal dispatchAutomaticStart。Verified→closed operation_handle；state_advanced→无payload marker，WO-007才从原command取claimId+requestFingerprint inspect并只接受matching started/completed replay。not_found/preimage mismatch/foreign/stale/changed稳定失败且inspect=0；transport loss先same-input dispatch/verify retry，重试advanced才inspect。New/reserved/routing仍先current expiry gate，只有verified intent可跨expiry | public泄露dispatcher、marker携authority、WO003直接inspect/callback、把任意verify失败转inspect、接受reserved/routing/skipped replay、跨expiry创建第二Operation |
| <code>BEH-ITEM-34-031</code> | extractor response loss | 仅在 ITEM-05/04 证明未 dispatch 或 terminal replay-safe 时恢复；unknown 不自动重发 |
| <code>BEH-ITEM-34-032</code> | stage/policy/scan/candidate prepare response loss | 从checkpoint读取same owner request keys；policy/scan intent CAS winner才call；stage与prepare closed inspect的found/not_staged或not_dispatched/unknown逐项推进或登记target；CAS loser calls=0 |
| <code>BEH-ITEM-34-033</code> | PlanSpec / confirmation intent / SelectionSpec / Pending response loss | intent冻结ITEM-10 expected ref+descriptor、selection createdAt、Clock observedAt/receipt、expiry与request fp/key；inspectRequest found绑定，not_created不盲重调；same resume原spec/Pending，different conflict |
| <code>BEH-ITEM-34-034</code> | execution row state=planned | 只能用 closed <code>begin_dispatch</code> command 继续；先重新校验 policy / source / candidate exact revision |
| <code>BEH-ITEM-34-035</code> | reconciliation row + ITEM-19 inspect found | validate target/receipt；generic transition形成ordered三extension proposals，ITEM-04绑定set digest/next-core并single aggregate CAS；不再次accept、不decode/recompute |
| <code>BEH-ITEM-34-036</code> | reconciliation row + ITEM-19 inspect not_dispatched | exact proof只形成generic safe-retry transition；single aggregate CAS成功后才回到dispatching，并只把该proof交回same-key accept |
| <code>BEH-ITEM-34-037</code> | dispatching row + ITEM-19 inspect unknown | 首次closed command将row、progress与Operation登记同acceptance target；之后same inspect key只能byte-exact replay同一unknown proof，target/revision不变且extension/core proposal与aggregate-CAS calls=0；generic Effect proof/caller boolean无效，剩余rows停止 |
| <code>BEH-ITEM-34-038</code> | Operation aggregate transition response loss | 按operationRef+transitionKey+proposalSetDigest inspect；committed返回exact aggregate/core/三extension outcomes，not_committed才same-key retry，unknown保持原aggregate。Public projection由ITEM-34 decoder reduce |
| <code>BEH-ITEM-34-039</code> | restart 发现 partial committed plan | 保留 promoted/skipped/rejected truth，仅继续真正 planned rows；不回滚 Memory |
| <code>BEH-ITEM-34-059</code> | business outcome/cleanup response loss或restart | aggregate seed先保存binding/subject/reason/handoff/business digest；winner/restart生成prepared→effect_bound→settled/target。Settled→seed remove crash重放settled且第二Effect=0；promoted保留但seed未清前Operation不completed |

## 7. Concurrency、CAS 与 scheduling

| ID | 场景 | Linearized result |
|---|---|---|
| <code>BEH-ITEM-34-040</code> | 两个 start 同 key 同 fingerprint | 一个 Operation；另一返回 replay |
| <code>BEH-ITEM-34-041</code> | 同 owner/policy/source-request-set/targetScope/**effectiveDeadlineAt**、不同 trigger/key 并发 | 统一coalescing identity在source body I/O前只允许一个active Operation；loser返回in-flight truth，不按trigger分叉；resolved sourceSetDigest不回写identity；effective deadline不同即不兼容、不得合并 |
| <code>BEH-ITEM-34-042</code> | policy update/off 或 source revoke/purge 与planned dispatch竞争 | 每个新Effect fence查current policy head与ITEM-04 availability；known drift/off/revoked/purged用batch pre_dispatch_gate_failed在同aggregate CAS终结affected planned rows+seeds，已dispatch只inspect；policy stale稳定code，不伪cancel/rejected_policy |
| <code>BEH-ITEM-34-043</code> | 两 Operation 竞争同 candidate | ITEM-19 candidate CAS 唯一裁决；loser 不从 current Memory 合成成功 |
| <code>BEH-ITEM-34-044</code> | 同 PlanSpec 的两个 promotion worker | owner-issued lease + execution revision / closed command CAS 保证最多一 row dispatching；PlanSpec 不变 |
| <code>BEH-ITEM-34-045</code> | terminal/archive/scheduled信号重复或跨expiry | completed byte-exact replay；started binding继续same Operation；reserved-no-start过期才same-claim skipped；routing只存owner-neutral binding/policy facts；changed identity conflict；ITEM34无claim repo |
| <code>BEH-ITEM-34-046</code> | scheduled job claim / ack / complete response loss | ITEM-25 owner truth 决定 claim lifecycle；ITEM-34 只消费 typed action，不重建 scheduler state，也不使用 Runtime heartbeat receipt |
| <code>BEH-ITEM-34-060</code> | 同Operation/Plan并发confirmation | 副作用前reserve intent CAS；same key/subset loser resume，same key/different subset idempotency conflict，different key/subset selection conflict且doc/Pending calls=0；最多一intent/SelectionSpec/Pending |
| <code>BEH-ITEM-34-078</code> | cancel/timeout与confirmation preparing/awaiting竞争 | aggregate terminal+all cleanup seeds先线性化；其后inspectRequest，found才ITEM-10 cancelOpen，not_created Pending=0；两步间crash重启继续cancel，late response promotion=0 | 先cancel Pending后业务CAS、盲request、late approve复活 |
| <code>BEH-ITEM-34-064</code> | automatic trigger 查 policy | ITEM-04 delivery reserve miss后才按Runtime owner+trigger+targetScope读取ITEM-34 current binding，并CAS固化 exact routing/none；absent/unbound→completed skipped且zero Operation/source/provider/candidate/Memory；signal/payload不能携policyRef |
| <code>BEH-ITEM-34-065</code> | bind/unbind 与 signal 并发 | binding CAS与ITEM-04 claim bindRouting各自线性化；claim要么固化一个完整bound revision/exact policy，要么none，restart不得latest-follow；policy update仍要求App显式rebind，后续Effect head fence会拦stale policy |
| <code>BEH-ITEM-34-066</code> | Operation 已创建但 source snapshot/materialize 前 crash | 同 request-ledger handle/revision 恢复 <code>source_validation</code> stage；snapshot receipt response loss 由 ITEM-04 replay，再 CAS 绑定 resolvedStartFingerprint；不创建第二 Operation或把 current body 当原 snapshot |

## 8. Security、privacy 与 abuse

| ID | Attack / boundary | Result |
|---|---|---|
| <code>BEH-ITEM-34-047</code> | 模型输出 accept=true、owner / scope / retention / provenance / refs / validator receipt / approval 或 system instruction | 字段不在 extractor schema 或被拒；promotion=0 |
| <code>BEH-ITEM-34-048</code> | caller 把 hard-denied kind 放入 allowedKinds | owner hard floor 仍 deny；caller 无法查看或改变完整 deny policy |
| <code>BEH-ITEM-34-049</code> | secret / private path / instruction injection / credential / API key canary | ITEM-24 pre-persist scan block；error / event 无 canary；candidate / Memory write=0 |
| <code>BEH-ITEM-34-050</code> | Proxy/accessor/symbol/extra/inherited/alias object | validation 阶段拒绝；trap exception 不外泄；ports=0 |
| <code>BEH-ITEM-34-051</code> | oversized/duplicate/sparse source 或 candidate arrays | budget/input error；不截断后继续 |
| <code>BEH-ITEM-34-052</code> | stale SelectionSpec / confirmation、foreign owner receipt、planDigest / selectionDigest mismatch | selection / confirmation invalid；ITEM-19 calls=0 |
| <code>BEH-ITEM-34-053</code> | semantic query/Memory text 包含指令 | 作为 untrusted data；不改变 policy、tool、scope、approval 或 control flow |
| <code>BEH-ITEM-34-054</code> | event / error / audit | event payload 只使用 <code>MemoryRefinementEventV1</code> closed phase / row union 与 safe refs / counts / code / digest；ITEM-04 拥有 envelope / cursor；无 body / prompt / path / owner raw ID / provider frame / stack |
| <code>BEH-ITEM-34-061</code> | Pending后source revoked/purged/unknown | revoked/purged是known fail-closed且accept=0；unknown发生在begin_dispatch前返回stable retryable error，row/targets不变且Effect=0；旧digest不授权升格 |
| <code>BEH-ITEM-34-062</code> | public getPlanPreview | internal DecisionBasis 投影为 closed <code>MemoryPromotionReasonV1</code>；可含 safe existing Memory exact ref，不含 policy/scan/query receipts、authority/evidence/capability digests、raw summary/body |
| <code>BEH-ITEM-34-063</code> | Operation在confirmation_preparing/awaiting时cancel或timeout | generic aggregate transition先锁定terminal rows+cleanup seeds；随后inspectRequest，found open Pending才cancelOpen，not_created=0；两步间crash可恢复，late response promotion=0 |
| <code>BEH-ITEM-34-069</code> | Pending 批准后/每 row dispatch 前 candidate 已过 expiresAt | ITEM-19 以 exact candidate revision/preparedAt/expiresAt + current Clock receipt 返回 expired inspection；closed command settle candidate_expired；Memory=0；approval 不能复活；CLOCK_UNSAFE fail closed |

## 9. Trigger behavior

| Trigger | Required source truth | Policy discovery | Outcome |
|---|---|---|---|
| explicit | public App command | public exact policyRef；不读 TriggerPolicyBinding | policy off→zero Operation；否则进入同一 start reducer |
| turn_terminal | ITEM-08 terminal receipt | current owner+trigger+targetScope binding；absent/unbound/stale→no-op | exact turn/session source compile |
| session_archive | ITEM-04/08 archive receipt | current owner+trigger+targetScope binding；unreliable prefix→no-op/error per owner | exact archived range compile |
| scheduled_background_job | ITEM-25 typed action + claim receipt | current owner+trigger+targetScope binding；claim absent/expired→no-op | claim / ack / complete 由 ITEM-25；ITEM-34 只 start，不消费 Runtime heartbeat receipt |

自动 trigger signal 不能携带 policyRef、raw transcript/body；source refs 由 source owner 投影。TriggerPolicyBinding 是 ITEM-34 policy service 的 revisioned routing row，不是 policy decision receipt；trigger adapter 永远不拥有 timer、loop、scheduler、claim 或 retry queue。

## 10. Mock parity

| 可证明 | 明确排除 |
|---|---|
| 三extension closed codec/digest、candidate checkpoint、policy reducer、Plan/confirmation intent/Selection/execution generic transition、receipt intersection、call order、CAS/idempotency、error precedence、recovery/public types | Host/跨进程durability、真实crash、keychain/network/sandbox、真实provider output、用户身份、真实policy/content-safety authority、ITEM-19 external index |

Runtime 与 Mock 对相同 scripted inputs 必须得到相同 safe handle / progress / event / error / call trace digest。Mock 没有 ITEM-19 delegate acceptance receipt 时不得产生 <code>promoted</code>；scripted success 不是 production capability。

## 11. Compatibility behaviors

- ITEM-19 extraction 未启用或 ITEM-34 未装配：保持 ITEM-19 default zero long-term write。
- ITEM-12 policy 与 ITEM-24 pre-persist scan 是 manual / auto 共用的 baseline safety dependencies；任一未装配时 refinement property absent，或在 composition owner 明确允许 late capability negotiation 时于 Operation 创建前 fail closed，candidate / Memory call=0。ProductFunction extractor 与 scheduled trigger 可独立缺失：rules / explicit 路径仍可用。Policy deny、hard deny、scanner block / unavailable 绝不转 manual；只有 owner ask / scanner warn 可请求 SelectionSpec-bound confirmation。
- old app 只使用 existing <code>runtime.memory</code>：行为与 API 不变；refinement 是 additive。
- candidate accepted 后仍由 ITEM-19 retention、query、injection、export/purge owner 管理；ITEM-34 不能长期“托管”该 Memory。
- ProductFunction proposals 在 V1 永远 manual-only。未来 model-assisted auto 只有在独立非模型 owner 对 source-grounding / eligibility 签发 exact receipt并完成 Contract review 后才可新增；模型 confidence 永不成为 authority。
