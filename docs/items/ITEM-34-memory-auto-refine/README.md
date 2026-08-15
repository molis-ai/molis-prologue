# ITEM-34-memory-auto-refine

这里是自动长期 Memory 提炼能力的开工页。产品需求来自 `MEM-04`、`MEM-04b`；本 Item 只拥有 **opt-in policy、提炼编排、候选规划与 promotion 进度投影**，不拥有 Memory、Operation、Pending、scheduler 或模型 transport。

## Item 设计

- [Plan：用户结果、唯一调用链、依赖与实施顺序](./plan.md)
- [Contract：closed API、Port、状态、错误、版本与 Mock](./contract.md)
- [Behavior：正常、失败、恢复、并发、安全与隐私](./behavior.md)

## 用户结果与默认安全姿态

- App 可在用户明确启用后，把一次 Session 或 ResultResource 的有用事实整理为 **可审查候选**，避免用户反复说明偏好、项目约束与已确认决策。
- 自动模式只允许 App-owned deterministic rule 的 exact <code>autoEligible</code> fact，并仍需 owner、kind、scope、retention、source safety 与数量门闩全部通过；ProductFunction/model proposal 永远 manual-only，confidence 不能 self-accept。
- module 未装配时 <code>runtime.memory.refinement</code> property absent；explicit policy 不存在/<code>mode="off"</code>，或 automatic TriggerPolicyBinding absent/unbound/stale 时，Operation=0、provider call=0、candidate write=0、Memory write=0。Policy 不存在第二 enabled truth，signal 也不能自选 policy。
- compaction / branch summary 仍是 Session 历史投影，不会因为“看起来像总结”而成为长期 Memory 或可信 instruction。
- source正文只能经 ITEM-04 owner-issued、Operation/Attempt/access-receipt/deadline-bound 的有界 strict-UTF-8 capability读取，禁止deep import；zero bytes稳定拒绝，中断后先inspect并只允许same capability从ordinal 0完整重放。每个draft在stage前先写Operation aggregate内body-free candidate checkpoint；stage、policy、scan、candidate prepare每个外部call都必须先由same aggregate CAS冻结request intent，只有winner调用，response loss消费owner closed inspect。Candidate prepare必须走ITEM-19 <code>memory_refinement_v1</code> route。所有post-stage结果先在aggregate CAS写business truth+cleanup seed，winner/restart才由WO-004取得唯一cleanup Effect。Dispatch前source revoked/purged或policy stale/off批量fail closed；maxPromotions（0合法）与failureMode=stop均有closed terminal disposition；unknown stage/prepare分别进入不可互cast的reconciliation target。

## 唯一 owner 与调用链

| 真相 / 写入 | 唯一 owner | ITEM-34 只做什么 |
|---|---|---|
| Memory entry、candidate、query、accept/update/delete、retention | **ITEM-19** | 通过 refinement-route typed Port 准备候选、只读查重、逐条提交/inspect promotion；generic consent accept必须拒绝此route；不持有 repository |
| Operation / Attempt / automatic delivery claim / terminal / reconciliation | **ITEM-04** | explicit public start 返回其 <code>OperationHandle</code>；automatic redelivery由 WO-007 先 replay typed claim，再调用 WO-003 internal dispatcher；WO-003通过 ITEM-04 narrow owner verify确认durable start_intent并以同一claimKey访问Operation ledger，completed/started truth跨expiry保持不变；ITEM-34唯一拥有candidate-preparation/execution/progress三个领域schema、codec、reducer与safe projection，ITEM-04只在一个aggregate revision写owner core+三条ordered opaque extension outcomes，不建立第二Job/Attempt/delivery/projection ledger |
| Session replay / ResultResource 正文读取与draft cleanup | **ITEM-04** | public request解析为authorized snapshot，再签发repeatable bounded UTF-8 view；WO-004只消费aggregate cleanup seed，create/replay prepared后winner携完整recovered staging binding reserve Effect；requestRelease携完整ITEM-34-validated effectBinding，owner验自己proof后执行/回显fingerprint；不deep import/raw read/direct delete |
| ProductFunction / Model Call / credential | **ITEM-05 / ITEM-03** | 只返回 untrusted content / kind / confidence / source ordinal；scope、retention、provenance 与 validation 由 owner 派生 |
| manual confirmation / Pending receipt | **ITEM-10** | 先由stable subset/selection/time/budget/Clock计算manual fingerprint并单向派生ITEM-10 fp/key，才消费pure descriptor；aggregate CAS冻结intent与expected Pending/descriptor，winner才创建SelectionSpec/request Pending；descriptor/receipt不反向进manual fp，cancel/timeout aggregate terminal优先 |
| policy / approval hard floor 与内容安全分类 | **ITEM-12 / ITEM-24** | ITEM-34 只纯求交 exact receipts；secret / private-path / instruction scan 必须早于 candidate persistence |
| turn / archive / scheduled background trigger | **ITEM-08 / ITEM-25** | 薄 adapter + 统一 coalescing identity；scheduled job 使用 typed action 与 claim / ack / complete，不混同 heartbeat |
| refinement policy、TriggerPolicyBinding、internal automatic dispatch boundary、owner-snapshot set projection/digest、PlanSpec / SelectionSpec / logical projections | **ITEM-34** | TriggerPolicyBinding 以 owner+automatic trigger+targetScope 单 current CAS row解析 exact policy；public facade只接explicit command并返回handle，automatic adapter只消费closed <code>operation_handle &#124; claim_state_advanced</code>结果；只拥有 deterministic source-set compilation、candidate checkpoint、execution/progress语义与canonical bytes，authorized snapshot/receipt及physical aggregate truth仍唯一属于 ITEM-04 |

```text
explicit App command
  -> public runtime.memory.refinement.start(explicit)
  -> exact policyRef + request fingerprint + owner Clock effective deadline/coalescing
  -> ITEM-04 Operation/initial Attempt
  -> immediately return OperationHandle

automatic owner-issued signal
  -> WO-007 thin trigger adapter
  -> ITEM-04 reserve/replay typed automatic delivery claim
     -> completed: exact replay; started: continue the same Operation
     -> new/reserved: current Clock/lease/expiry admission first; expired skips on the
        same claim with binding/policy calls=0; only valid claims resolve current
        ITEM-34 TriggerPolicyBinding + exact policy, then ITEM-04 bindRouting freezes them
     -> routing_bound/replay: never reread binding/policy; only current Clock/lease/expiry
        admission, then valid routing calls ITEM-04 bindStartIntent
     -> start_intent_bound/replay: reuse its frozen admission/start facts across expiry
  -> only from start_intent_bound, WO-007 builds the exact automatic command
  -> WO-003 internal dispatchAutomaticStart
     -> operation_handle: WO-007 bindStarted/completes the same claim and consumes that handle
     -> payload-free claim_state_advanced: WO-007 uses only the original command
        claimId + requestFingerprint to inspect ITEM-04 delivery truth and accepts only
        a matching started/completed replay

both paths converge on the same ITEM-04 Operation
  -> inside Operation: authorized source snapshot + bounded UTF-8 capability
     + resolved fingerprint
  -> rule extractor or ITEM-05 typed ProductFunction
  -> per proposal: aggregate draft_intent -> ITEM-04 private staging resource
     -> aggregate staged -> ITEM-12/24 receipts -> aggregate authorized
     -> aggregate preparing winner -> ITEM-19 refinement-route prepare
     -> prepared/rejected; finalized candidateSetDigest
  -> ITEM-19 bounded query
  -> ITEM-34 immutable PlanSpec + optional immutable SelectionSpec
  -> manual: aggregate confirmation intent -> SelectionSpec/Pending -> aggregate bind
     auto: exact owner-receipt intersection
  -> ITEM-19 per-candidate acceptance + content handoff + closed receipt/inspection
  -> aggregate business outcome + complete cleanup seed first;
     CAS winner/restart -> staged-disposition prepared(no Effect)
     -> ITEM-04 reserve/replay Effect -> effect_bound -> release/inspect;
     unknown acceptance/cleanup use separate closed reconciliation targets;
     acceptance found/not_dispatched consumes ITEM-19 proof; ITEM-34 reducers produce
     three canonical-key ordered extension proposals, ITEM-04 reducer binds their set digest,
     and one ITEM-04 Operation aggregate CAS writes core+all extension outcomes or none
  -> ITEM-34 row outcome / bounded progress event
```

## 当前 source 审计与状态裁决

2026-08-11 审计时，ITEM-34 产品目标文件均不存在；以下 owner Contract / source revision 也尚未同时闭合：ITEM-04 <code>OperationHandle</code>、automatic typed delivery claim及其read-only bound-intent verification、Attempt reconcile、authorized snapshot/bounded UTF-8 read与draft cleanup，ITEM-19 refinement-route candidate preparation/acceptance/handoff/closed inspection，ITEM-05 typed extractor terminal linkage，ITEM-10 SelectionSpec-bound confirmation/cancel，ITEM-12 / 24 memory-draft policy/content receipts，以及 ITEM-25 typed scheduled-job action。因而九份 WO 均为 `incomplete / blocked`。这不是待执行者自行补齐的细节；每份 WO 已写明唯一 gap owner、最小修订和 exact unlock。

特别地：当前 `CTR-ITEM-19-009 prepareExtraction` 只接受 source/policy/target，不能接收 ITEM-34 产出的 closed candidate payload；existing generic consent accept也不是 refinement authority。ITEM-19必须新增且唯一拥有 <code>route="memory_refinement_v1"</code> prepare/accept/inspect seam。当前架构也只声明 `@prologue/sdk/memory` / `runtime.memory`，没有第二个 `@prologue/sdk/memory-refine` 产品面；本 Item 只做既有facade additive extension。

## Work Orders

按顺序设计与交付。`MEM-04b` 是 P1；“默认关闭、无静默写、硬拒绝不可削弱”是所有 slice 的强制安全门，不把 feature 人为升格为 P0。

| 顺序 | Work Order | 主题 | 设计 | 执行 | 首要解锁 |
|---:|---|---|---|---|---|
| 1 | [WO-ITEM-34-001](./work-orders/WO-ITEM-34-001.md) | closed codecs / PlanSpec + execution reducer | `incomplete` | `blocked` | ITEM-04 / 19 owner WOs done；exact refs、receipt 与 inspect source revisions frozen |
| 2 | [WO-ITEM-34-002](./work-orders/WO-ITEM-34-002.md) | revisioned policy / TriggerPolicyBinding / default off | `incomplete` | `blocked` | policy persistence owner 与 hard-floor Port owner WOs done |
| 3 | [WO-ITEM-34-003](./work-orders/WO-ITEM-34-003.md) | Operation-backed orchestration / progress / events | `incomplete` | `blocked` | ITEM-04 OperationHandle / Attempt / event application owner WO done |
| 4 | [WO-ITEM-34-004](./work-orders/WO-ITEM-34-004.md) | authorized source / typed extraction / pre-persist safety / candidate prepare | `incomplete` | `blocked` | ITEM-04/05/12/24/19 owner Contracts frozen、direct commands pass |
| 5 | [WO-ITEM-34-005](./work-orders/WO-ITEM-34-005.md) | dedupe / conflict / supersession proposal | `incomplete` | `blocked` | ITEM-19 bounded query + exact revision mutation owner WO done |
| 6 | [WO-ITEM-34-006](./work-orders/WO-ITEM-34-006.md) | preview / SelectionSpec / receipt intersection / per-row recovery | `incomplete` | `blocked` | ITEM-10 selection/cancel、ITEM-12/24 receipts、ITEM-19 acceptance/inspect owner WOs done |
| 7 | [WO-ITEM-34-007](./work-orders/WO-ITEM-34-007.md) | explicit + terminal / archive / scheduled-job thin triggers | `incomplete` | `blocked` | ITEM-08 event 与 ITEM-25 typed action/claim owner WOs done |
| 8 | [WO-ITEM-34-008](./work-orders/WO-ITEM-34-008.md) | TestKit / parity / adversarial oracle | `incomplete` | `blocked` | WO-001～007 done；owner Contract、current source与direct commands一致 |
| 9 | [WO-ITEM-34-009](./work-orders/WO-ITEM-34-009.md) | existing Memory facade extension / clean consumer | `incomplete` | `blocked` | ITEM-19/01 public extension owner WOs done |

执行者只能领取同时为 `ready / ready` 且真实前置 WO 已 done 的单份 WO；不得用实现代码替代 owner Contract amendment。
