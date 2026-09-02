# ITEM-08 Agent Loop Control Behavior

## 1. State invariants

```text
Run: prepared → running → completed | failed | cancelled
                    ├→ waiting-input → running
                    ├→ paused → running
                    └→ reconciliation-required

Turn: prepared → model-dispatched → receiving
          → awaiting-tools → committing → completed
          └──────────────────────────→ failed | cancelled | reconciliation-required
```

Run 同时最多一个 active Turn lease；Run terminal/reconcile 时没有新的 Turn。`waiting-input` 只能由 ITEM-10 open request/gate fact产生；其 resolved fact 经 `continue` 后回 running。

**WO-001 Domain 切片。** BEH-003/004/006/008/010 在本切片只证明：current aggregate + closed command + scripted facts → next state/error 唯一，且外部 dispatch=0。CAS/lease/persist/restart/Host 再验证分别归 WO-002/003/005。脚本事实不得伪装成 ITEM-07 persist 或 ITEM-10/14 production。BEH-017～022 由 WO-011 整页交付（envelope sibling `currentBinding` + inspect）。CAS/restart 在 011 用同一 `agent-run` codec 证明；activate-turn / loop 仍归 004。

**WO-002 start 切片。** BEH-001/006/007 在本切片只证明 start-creation：committed receipt → 恰好一个 prepared Run + turn-1；同 key 同 input replay 原 handle；异 input `IDEMPOTENCY_CONFLICT`；start-commit / response-loss 后显式 retry 可恢复且不自动第二 commit。不证明 model final text、Provider dispatch=1、continue/control 幂等或 loop/tool/terminal crash fence（归 003/004/008）。activate-turn、lease 调用次数必须为 0。002 `startAgentRunV1` 仍不写 current；011 attach 是另一入口、同一 CAS。

`WO-ITEM-08-005-A` 已验收 stop/pause/resume persist。

`WO-ITEM-08-005` leftover 额外证明：`kind:"retry"` 在 failed + 三枚 001 safety facts 全 true 时 persist 新 prepared Turn；缺 fact / `retryEligible===false` → `RETRY_NOT_SAFE` 且 commit=0；`reconciliation-required` → `RETRY_RECONCILIATION_REQUIRED`。public retry / loop 仍 out of scope。

`WO-ITEM-08-006-A` 已验收 Domain reserve/commit/release。persist / loop / 03-017 仍归 006/004/017。

`WO-ITEM-08-009` leftover 额外证明：consume 资格 facts 来自 durable Run/Turn，不是 caller 手填；prepared persist=0。public steer 仍 out of scope。

`WO-ITEM-08-006-B` 已交付 Application budget ledger persist。loop / 03-017 仍归 006/004/017。不得把 006 / 004 整页标 ready。

`WO-ITEM-08-006-C` 已验收：budget exact-ref get。不 list。不 loop。不得把 006 / 004 整页标 ready。

`WO-ITEM-08-007-A` 已验收 closed Agent event 投影。pending / subscribe / sequence 仍归 007/10/04。

`WO-ITEM-08-007-B` 已验收 Domain subscribe window：`limit` / `bufferSize` `1..1000`。decode / 越界一律 `EVENT_INPUT_INVALID`。subscribe / cursor 仍归 007 leftover。

`WO-ITEM-08-007` leftover 已交付：投影订阅必须抽出 007-B window、读 Run leftover 钉 `event-stream` 身份，再 duck-type subscribe；CanonicalEvent 经 shipped 007-A，未知 kind → `source-event-unknown`。cursor mint / public facade 仍 out of scope。

`WO-ITEM-08-009-A` 已验收 Domain steer enqueue/consume。persist / loop / public 仍归 009/004。

`WO-ITEM-08-009-B` 已验收 Application persist。loop / public 仍归 009/004。不得把 009 / 004 整页标 ready。

`WO-ITEM-08-009-C` 已验收：steer exact-ref get。不 list。不 loop。不得把 009 / 004 整页标 ready。

`WO-ITEM-08-010-A` 已验收 Domain verification on/off。Host verifier / loop / detached Run 仍归 010/004。

`WO-ITEM-08-010-B` 已验收：verification record persist。不 Host verifier。不得把 010 / 004 整页标 ready。

`WO-ITEM-08-010-C` 已验收：verification exact-ref get。不 list。不 Host verifier。不得把 010 / 004 整页标 ready。

`WO-ITEM-08-010` leftover 额外证明：active Turn 来自 durable Run；scripted `verify` 后再 persist；prepared persist=0；`off` 精确 `skipped`。Host verifier / evidence 仍 out of scope。

**WO-003 continue 切片。** BEH-003/006/009 在本切片只证明 continue-CAS：prepared → `RUN_NOT_CONTINUABLE`（不 activate）；continuable running + 已 merge 的 user-input → 同 Run 新 prepared Turn、无 `activeTurnRef`；waiting-input 上普通 continue → `CONTINUE_INPUT_INVALID`；`continue-pending` + 脚本 observation/open-request fact → 回 running、同一 lease、零伪 user message（001 已规定 pending **不**新建 Turn，BEH-009 的「新 Turn」由 `continue` 证明）；同 key replay；双 worker 一个 CAS winner。不证明 loop/model/tool dispatch、budget、control、production Pending commit 或 turn-receipt persist。

`WO-ITEM-08-004-A` 已交付：observation→next-turn 信封 Domain 编译。BEH-002/003 在本切片只证明 logicalIndex 提交序与 call/observation mismatch。`reconciliation-required` 先于 bijection。model→broker、Host/broker execute、wait-input/terminal 仍归 004 整页。不得把 004 / 03-012 / 14-004 / 10-002 / 12-005 整页标 ready。

`WO-ITEM-08-011-CUR` 冻结 Domain 两键 root context locator：`schemaVersion=1` + `contextRef` kind=`agent-run`。不是 inspect。fixture `FX-ITEM-08-021`。

`WO-ITEM-08-011` 冻结 root attach/replace/inspect：同一 `agent-run` CAS 写入 sibling `currentBinding`；inspect 四键 `{schemaVersion,contextRef,currentRef,relationRevision}`；`relationRevision` 起始 `1`、上限 `2147483647`。BEH-017～022 为本页 oracle。不得把 08-004 / 12-009 / 10-002 整页标 ready。fixture `FX-ITEM-08-022`。

`CTR-ITEM-08-033` / `WO-ITEM-08-012` 已 `done/accepted`，实现 owner-bound exact Run-root read 与 `FX-ITEM-08-031`。它只读 `AgentRunStoreEnvelopeV1.run` 必要投影；不是 08-004 activate-turn，也不授权 ITEM-09 deep import codec。`CTR-ITEM-08-034` 已冻结 lifecycle retained fact/four writers/read-drain 和 `BEH-ITEM-08-026/027`；accepted ITEM-04 generic `agent-run-transition-fact` 分支仍不证明 exact Operation fact binding。现有 Operation aggregate 不允许 sibling relation；`BLOCK-ITEM-08-LIFECYCLE-01` 现等 ITEM-04 先完成六类 edge 的 exact fact citation/opaque binding receipt adapter、opaque event adapter与 typed public-internal composition design/WO，再经 ITEM-08 local structural Port 注入；所以 `WO-ITEM-08-013` 仍不存在，下述 oracle 不是工程验证通过。

## 2. Behavior matrix

| Behavior ID | 场景 | 验收测试 |
|---|---|---|
| BEH-ITEM-08-001 | 单轮模型返回 final text | Run/Turn/Operation completed；正文按阈值 inline/resource；Provider dispatch=1 |
| BEH-ITEM-08-002 | 一轮多个 Tool 后继续 | broker calls 有 logical index；observations 按 call index commit；下一 Turn只读 refs |
| BEH-ITEM-08-003 | 未 committed resolution、active Turn 重入、observation/call mismatch、未知 legacy TaskCommand kind | 外部 dispatch=0；`RUN_NOT_CONTINUABLE/TURN_ALREADY_ACTIVE/CONTINUE_INPUT_INVALID`；Run revision 不变；产品 DTO 不进入 reducer |
| BEH-ITEM-08-004 | stop/pause 与 model terminal、Tool dispatch、late event 竞态 | CAS 唯一结果；已知无 effect 可 cancel/pause，未知只 reconcile；late terminal 不二次提交 |
| BEH-ITEM-08-005 | 下一 reservation 超 budget | Provider/Tool dispatch=0；Run failed with budget-exhausted receipt；已提交 local result 可 terminalize |
| BEH-ITEM-08-006 | 重复 start/continue/control；同 key 异输入 | 同输入原 receipt；异输入 `IDEMPOTENCY_CONFLICT`；Turn/Attempt/create count不增加 |
| BEH-ITEM-08-007 | model dispatch、Tool dispatch、observation commit、terminal commit 任一 fence crash | 根据 durable fence 恢复；unknown effect dispatch replay=0；terminal event 可补发但 executor=0 |
| BEH-ITEM-08-008 | 两 worker claim 或两个 continue | 仅一个 active lease/Turn；失败者 revision conflict/lost lease；无 last-write-wins |
| BEH-ITEM-08-009 | 已有 committed Tool result/retry observation 后 `continuePending` | 不新增 user message；canonical transcript 只加入原 observation ref；创建一个新 Turn |
| BEH-ITEM-08-010 | safe boundary pause→restart→resume | paused snapshot 可恢复；resume 重新验证 attachment/policy/Host；one-shot grant recovery count=0 |
| BEH-ITEM-08-011 | reasoning/Tool output/error/prompt 敏感或超大 | public event/Board/log 不含 raw；只含 safe metadata/ref/size/causeRef |
| BEH-ITEM-08-012 | production reducers 与 Mock 运行同 scripted trace | states/events/budget/errors/dispatch counters 一致；Host/Provider truth 由注入 capability 明示 |
| BEH-ITEM-08-013 | running Turn 在 receiving/awaiting-tools 阶段收到一个或多个 steer | 按 committed ordinal 在下一 safe model boundary 消费；Run/Turn ref、model receipt、cwd、output schema、permission snapshot 全不变 |
| BEH-ITEM-08-014 | steer 与 stop/pause/Pending/terminal/duplicate/overflow 竞态 | journal CAS 产生唯一可解释结果；未被接受的消息不进 transcript；不自动改为 continue/delivery |
| BEH-ITEM-08-015 | refinement=`on` 且 candidate 生成 | terminal success 前运行冻结 verifier；pass 提交 evidence receipt；fail 且预算足时在同 Run 生成有界 repair continuation |
| BEH-ITEM-08-016 | refinement=`off`、验证预算耗尽、verifier crash/cancel | off 精确跳过可替换 verification；其他情况不伪造 success，保留 candidate/evidence refs 并稳定 failed/reconcile；不创建 detached Run |
| BEH-ITEM-08-017 | root Run initial attach | ITEM-12 published candidate只有在ITEM-08同一Run create/state-lineage CAS中attach后才成为current；可dispatch Run恰有一个current ref，publish后attach前crash只留unattached historical content |
| BEH-ITEM-08-018 | 两个replace或replace与Run/control mutation竞态 | 比较Run revision与独立relation revision；只有一个winner原子推进current/ref relation，loser零写且不silent rebase；无关Run mutation不推进relation revision |
| BEH-ITEM-08-019 | attach/replace commit后response loss或Runtime restart | same key/input inspect/replay原winner，changed input冲突；restart只从exact `agent-run` owner state恢复current ref/relation revision，latest/content/receipt/Operation/event/live resolver读取次数为零 |
| BEH-ITEM-08-020 | ITEM-12对同一root Run做before/after current-binding read | Port只读且两次返回同一context/current ref/relation revision才可继续；中间replace/missing/change fail closed，ITEM-12 attach/repair/write次数为零 |
| BEH-ITEM-08-021 | root binding replace成功 | old permission content row与historical ref保留，不改写/删除；current read只返回new ref，content relation edge、old command fact或hash都不能冒充current |
| BEH-ITEM-08-022 | receipt/Operation/child/Skill试图成为root current owner | ITEM-07 receipt只供single candidate/composition、ITEM-04只供Operation与CAS/replay参考；ITEM-12/10/17/20写root relation次数均为零。child/Skill必须等待各自owner Contract，不从root规则猜locator |
| BEH-ITEM-08-025 | ITEM-09 以 Runtime-bound source 读取 exact Run root，期间无/有并发 Run mutation | exact current 返回 frozen 五键 view；absent/foreign/stale 同 `RUN_NOT_FOUND`；并发只观察完整 pre/post，绝不返 latest；Clock/Lease/CAS/Operation/Journal/list=0 |
| BEH-ITEM-08-026 | 四类 lifecycle Run transition、pre-CAS Operation binding、Run CAS/hidden inspection、canonical append任一 fence crash或响应丢失 | validation→六类 exact Operation fact binding→Clock→≤1 MiB whole-envelope CAS→必要 inspection→opaque event append；same binding byte-equivalent 原 committed/binding/event receipt，changed binding 冲突；known committed 后才 `success|recovery_required`，unknown outcome只 `outcome_unknown`且不带 committed，后继 mutation replay不重做 binding/reducer/Clock/effect。当前由 blocker 阻塞 |
| BEH-ITEM-08-027 | lifecycle source 面对 gap/overflow/oversize/poison fact/foreign owner/concurrent drain/terminal restart | owner-bound reader 只接受 current 或 retained anchor；facts 严格按 committed Run revision drain；capacity在 binding/Clock前拒绝，整信封大小在 binding+Clock后、Run CAS前拒绝，gap/poison fail-closed，foreign namespace不可见，terminal restart从 retained identity重放且无 marker/retire/第二 Run CAS。当前不计 accepted 行为 |
| BEH-ITEM-08-031 | M3 production loop start leftover-pin / extra-key / same-key replay | leftover-pin 失败与 extra-key → `AGENT_INPUT_INVALID` persist=0；same key replay digest/runRef 不变 extra commit=0；内层 throw 折成 `AGENT_INPUT_INVALID`；不 scripted/activate/Model/Tool execute |
| BEH-ITEM-08-032 | M3 Agent run-key namespace / prepare-then-start | 07-011 legal-min prepare 后同 raw key production bootstrap `start`；run-key 独立 oracle；handleDigest 仍用原 bootstrap key | prepare→start ok prepared handle；run-key 与 tag `prologue-m3-agent-run-idempotency-v1` 独立 oracle 一致；handleDigest 独立 oracle 仍用原 key；08-016 leftover-pin 回归 |
| BEH-ITEM-08-033 | M3 attached start + activate-turn | 07-011 prepare → attached start → activate；unattached activate；unpublished candidate | attached start 八键 prepared；activate running `m3-agent-turn` 且 digest 独立 oracle；unattached activate `PERMISSION_CURRENT_NOT_FOUND`；unpublished `PERMISSION_CURRENT_UNPUBLISHED` |
| BEH-ITEM-08-034 | M3 attached settle-turn | 08-018 activate 后 settle completed/failed；prepared handle settle；replay | completed 九键 settled 且 lease 释放；failed Run=`failed`；prepared loop handle `AGENT_INPUT_INVALID` persist=0；same key replay digest 不变 |
| BEH-ITEM-08-035 | M3 attached continue | 08-019 completed 后 continue；running handle continue；failed settled continue | continue 八键 prepared `turn-2` 无 lease；running handle `AGENT_INPUT_INVALID` persist=0；failed settled `CONTINUE_INPUT_INVALID` persist=0 |
| BEH-ITEM-08-036 | M3 attached control | 018 running stop；019 completed settle 后 stop/pause/resume；020 prepared turn control；retry | running stop `cancelled` 且 lease 释放；completed settle 后 stop `cancelled`；pause→resume `running`；prepared turn / retry `AGENT_INPUT_INVALID` persist=0；failed settled stop persist=0 clock=1 |

## 3. Control semantics

- `stop(prepared|waiting-input|paused)` 直接 CAS 到 cancelled，并取消未消费 ITEM-10 request；`stop(running)` 发 control signal，到下一 safe boundary提交。无法证明外部结果则 reconcile。
- `pause(running)` 不打断已 dispatch effect；在模型/Tool/commit 边界暂停。`pause(waiting-input)` 记录 paused，但 request 保持未消费；resume 后仍需该 response。
- `resume(paused)` 必须重新验证 ITEM-07 frozen ceiling、当前 attachment 与 ITEM-12 Host facts；更窄只有经ITEM-12发布新candidate并由ITEM-08 owner CAS replace后才可应用，更宽绝不自动获得。不得以live重算或receipt字段静默换current；replace 走 CTR-ITEM-08-009。
- `retry(failed)` 只在 error `retryable=true`、所有 Effect known-terminal、预算可 reserve 时创建新 Attempt/Turn；保留原失败 facts/resolution。
- `reconciliation-required` 只能由 ITEM-10 reconcile 事实解除，普通 retry/resume/continue 全拒绝。

## 4. Failure and recovery

Provider/Tool cancel 若 executor 明确返回 `not-dispatched` 可 failed/cancelled；`dispatched` 后无 receipt 一律 reconcile。Budget unknown 消耗 full reservation，属于不可回滚 accounting fact。Event projection失败不回滚已提交业务 state；依据 retained immutable event identity经注入 adapter replay原 opaque append receipt，ITEM-08 不读取或复验 journal内部 sequence/digest/cursor。任何实现需要伪造 user message、独立 event sequence、自动 replay unknown、退款 unknown usage 或在 terminal Run 创建 Turn 时必须 `contract_review`。

Root permission binding恢复与source复验必须分开：restart先从ITEM-08 exact owner state恢复current identity，再由ITEM-12按stored exact bindings复验当前source/Host；后者失败只能拒绝下一次use或触发显式narrowing流程，不能改写current、挑content latest或把historical row重新激活。BEH-017～022 由 WO-011 `FX-ITEM-08-022` 证明 attach/replace/inspect。08-004 leftover `activateAgentTurnV1` 只证明：缺 `currentBinding` → 零 CAS；有 sibling 才 001 `activate-turn` 持 lease。ITEM-12 `revalidate` 仍不由本切片调用。08-008 leftover `driveScriptedAgentTurnV1` 必须调用已验收 activate-turn，再按 duck-type `complete.kind` 走 001 mark/settle/waiting/unknown；不得 Host execute。leftover remaining unique：`kind=tools` 必须 duck-type `tools.dispatch` 恰好一次，仍 `enter-waiting-input`。

### BEH-ITEM-08-023 leftover tools.dispatch

Given `kind=tools` 且 `tools.dispatch` 返回 `dispatched`，When `driveScriptedAgentTurnV1`，Then dispatchCount=1 且 status=`wait-input`。

Given `kind=text`，When drive，Then dispatchCount=0 且 terminal。

Given dispatch 返回 `rejected` 或 throw，When drive，Then `LOOP_PROTOCOL_VIOLATION` 且不得 enter-waiting-input。

Given 测试注入 shipped `dispatchToolWaveV1` 且 calls 为一读，When drive，Then 该 read invokeCount=1。production 源码不得含 `dispatchToolWaveV1`。

### BEH-ITEM-08-024 leftover observation persist

Given `kind=tools` 且 dispatch=`dispatched`，When `driveScriptedAgentTurnV1`，Then `journal.append` 恰好一次且 status=`wait-input`。stream leftover-pin `event-stream` id=`sessionRef.id` revision=`1`。

Given `kind=text`，When drive，Then appendCount=0 且 terminal。

Given append throw，When drive，Then `LOOP_PROTOCOL_VIOLATION` 且不得 enter-waiting-input。

Given 缺 `journal`，When drive，Then `AGENT_INPUT_INVALID` 且 dispatch=0。production 源码不得 import `session/application`。

### BEH-ITEM-08-025 exact Run-root read（WO-ITEM-08-012）

Given Runtime owner 下存在 decoded Run 与输入 `runRef` kind/id/revision 全等且 relation 合法的 `agent-run-v1` row，When source get，Then 只返回 deep-frozen `{schemaVersion,runRef,sessionRef,operationRef,state}`，store get=1，其余 durable/external call=0。若 row 含 accepted 011 optional `currentBinding` sibling，合法 sibling-only mutation可只推进 physical row revision；只要 physical revision不小于 Run domain revision且 decoded Run exact match，读取仍成功，不把它误判 stale；本 source仍不消费 permission current 的 attach/replace/inspect 行为。

Given row absent、属于 foreign owner 或同 ID 已推进到另一 revision，When get，Then 都只返回 `RUN_NOT_FOUND`；不得泄露 current revision、扫描 latest/history 或尝试修复。Given codec/ref relation corrupt，Then `STORAGE_CORRUPT` 且 mutation=0。

### BEH-ITEM-08-026 lifecycle source recovery（frozen, implementation blocked）

Given `startProductionAgentRunV1`、`finalizeProductionAgentRunV1` 或 `controlProductionAgentRunV1` 在输入/owner/source-proof/capacity校验失败，Then Operation binding/Clock/Run CAS/event均为 `0`。Given pre-CAS Operation binding已返回，而 Clock/整信封大小校验失败或 Run CAS前 crash，Then最多留下 ITEM-04 owner可按同一 binding identity重放的 orphan citation/opaque receipt；Run CAS/event=`0`。SessionStart的 orphan base Operation prepare或 binding都不得冒充 lifecycle committed fact。

Given任一 writer编译 source command，Then `source-command` hash按 start/finalize/stop/commit-control各自 exact preimage绑定全部 caller business字段、consumed facts fingerprints与 stable effect lineage；binding hash再绑定该 edge完整 expectation。Stop requested只接受 production effect fact给出的 exact running citation，base Operation ref不能替代。Given commit-control restart，Then必须由 retained Stop(requested) 的 transitionId/source-command fingerprint重算并验证同一 effect lineage；缺失或 drift=`RECONCILIATION_REQUIRED`且 binding/Clock/CAS/event=`0`。

Given Run CAS 返回 exact accepted receipt，或 commit throw/malformed/unknown receipt 后 hidden `inspectAtomicCommit` 返回同 command/fingerprint exact committed，Then binding citation/opaque receipt、strict `replaySummary` 与 transition fact已在同一 Run envelope内 retained；writer才可把该 postimage视为 known committed。When same command retry 或 Runtime restart，Then先用 owner-bound retained anchor与 strict replay summary byte-equivalent重建原 committed result；即使后继 Run-domain或 currentBinding mutation已推进，Operation binding/reducer/CAS/Clock/Effect/verification调用仍均为 `0`。

Given commit throw/malformed/unknown receipt 后 inspection返回 exact absent，Then该 command可安全重试相同 CAS或返回可证 pre-CAS `error`；不得 append。Given inspection返回 conflict，或 inspection unavailable/throw/malformed/unknown，Then只返回 `status=outcome_unknown + AGENT_LIFECYCLE_COMMIT_OUTCOME_UNKNOWN|RECONCILIATION_REQUIRED`，携带 proposed Run ref/transitionId/inspection hint但不携带 committed，不重试 CAS、不 append、不宣称 Run 已提交。

Given known committed而 canonical append尚未完成，When recovery，Then从 retained fact编译同一 immutable intent，只经 `AgentLifecycleEventPortV1.append`补交。Given append已提交但响应丢失，Then adapter以同一 identity返 visible closed opaque receipt，append count不增加，Run write=0；ITEM-08只核对 exact `streamRef/eventId`与有界 `receiptToken`，不读取或复验 raw sequence/digest/cursor。任一 source command、Run/session/operation ref、projection、occurred clock、binding citation/receipt或 fingerprint改变必须 `IDEMPOTENCY_CONFLICT | RECONCILIATION_REQUIRED`。

Given known committed但 source read返回 unavailable/gap/poison，或 event append返回 `EVENT_INVALID | EVENT_GAP | EVENT_SEQUENCE_CONFLICT | IDEMPOTENCY_CONFLICT | RECONCILIATION_REQUIRED`，Then按 CTR-034 exact mapping返回 `status=recovery_required`，始终保留 byte-equivalent committed handle/receipt、exact committed Run ref、transitionId与 retained binding；event malformed/throw/unknown统一 `RECONCILIATION_REQUIRED`。这些路径不得伪报 `status=error`或 rollback Run。当前 ITEM-04 adapters/composition 尚未 accepted，故本 oracle不得被引用为工程验证通过。

Given binding与 append均成功，When writer返回，Then `status=success`且同时含逐 edge strict committed handle/receipt、transitionId、exact committed Run ref、retained Operation binding与 visible opaque event receipt；SessionEnd completed/failed cause↔status↔receipt state全等，Stop只可能返回 cancellation-requested或cancelled committed summary，StopFailure只可能返回 reconciliation-required summary。Given任一可证 pre-CAS validation/domain/overflow/oversize/finalize/Clock/Store错误，Then `status=error`且无 transition；changed-identity CAS loser只可 `RUN_REVISION_CONFLICT`，不得读取 latest后 silent rebase；只有完整 identity/projection/replaySummary/binding全等的 winner才可 replay。

### BEH-ITEM-08-027 lifecycle source corruption/order（frozen, implementation blocked）

Given Run envelope 含 `SessionStart`、`Stop(cancellation_requested)`、`StopFailure(reconciliation_required)`，When read/drain，Then facts按 committed Run revision严格递增，每条 retained binding已随其 Run CAS存在，drain只在前一 immutable event identity取得 opaque append receipt后处理下一条；两个并发 drain仍只产生每 event identity一份 append，不比较或暴露 adapter内部 journal sequence。

Given 合法最大 trace `SessionStart → Stop(cancellation_requested) → StopFailure` 已占满 3 条，When第4条 fact企图进入 envelope，Then `AGENT_LIFECYCLE_FACT_OVERFLOW`，Operation binding/Clock/reducer/Run CAS/event=`0`。Given完整候选 `agent-run-v1` canonical bytes为 `1_048_576`，Then允许继续；为 `1_048_577`，Then在 binding+Clock之后稳定返回 `AGENT_LIFECYCLE_ENVELOPE_TOO_LARGE`且 Run CAS/event=`0`，orphan binding按同一 identity可重放。Given stored fact extra/missing/accessor/hash/ref/projection/binding错误或 store返 foreign ownerDigest row，Then `AGENT_LIFECYCLE_SOURCE_POISONED`且 event=`0`。

Given legacy row的 `lifecycleFacts`字段 absent，Then codec decode→encode/copy保持字段 absent及原 canonical bytes，旧 writer若会丢已存在的 sibling必须 fail closed；但 lifecycle source `read` 与 `drain` 都稳定 `AGENT_LIFECYCLE_SOURCE_GAP`，绝不成功返回空 facts/receipts。Given第一条非 SessionStart、kind/revision顺序非法或 retained event identity不连续，When read/drain，Then同样 `AGENT_LIFECYCLE_SOURCE_GAP`且不跳过缺口；不得从 journal raw cursor/sequence反推或伪造缺口。Given同 ID只存在 foreign namespace，Then `RUN_NOT_FOUND`，不泄漏 owner/current revision。

Given Run 已 `completed|failed|cancelled|reconciliation-required` 并保留合法 facts，When 新 Runtime 以 current 或 retained exact anchor 恢复，Then 从第一条重放至全部 receipt，终态 Run/Effect 不改，无 latest/list/background scan、retire、publication marker或第二 Run CAS。

### BEH-ITEM-08-029 Execution strategy isolation

Given standard或custom `agent-loop-driver` 已冻结，When strategy产出model/tool/wait/terminal intent，Then strategy本身的Provider/Tool/Effect/Store/TaskBoard/Goal write与dispatch均为0；Application完成closed validation、current revision、budget、Policy/Host/permission检查后才可执行。malformed intent或越权目标稳定拒绝且Run事实不变。

### BEH-ITEM-08-030 Execution strategy restart/fallback

Given Run跨Turn、retry或Runtime restart，When恢复execution strategy，Then使用原exact strategy receipt和durable facts产生下一intent，不追latest。process-private state丢失时不猜测、不自动重做model/tool/effect；返回state-lost并fail/reconcile。只有receipt显式声明的same-slot fallback可调用一次，fallback仍不能改变canonical状态机或安全边界。

### BEH-ITEM-08-031 — M3 production Agent loop start source

`start` leftover-pin 07-011 bootstrap 与 14-013 prepared tool-call 后委托 `startAgentRunV1`。extra-key / leftover-pin 失败 → `AGENT_INPUT_INVALID` persist=0。same key replay digest 不变。内层 `started`+`prepared` 才外层 `{status:"ok",handle}`；内层 throw → `AGENT_INPUT_INVALID`，永不 throw。无 inspect。不跑 scripted driver、不 activate-turn、不 Model/Tool execute。handleDigest 不是执行证明。raw StartInput key 的 run commit 由 BEH-ITEM-08-032 唯一 supersede。

### BEH-ITEM-08-032 — M3 Agent run-key namespace

Given 同 Memory store 上 07-011 legal-min `prepare` 已签发 production bootstrap，When `createM3AgentLoopSourceV1.start` 提交该 bootstrap 与 leftover-pin tool-call，Then `{status:"ok",handle}` 且 `kind="m3-agent-loop"` `state="prepared"`。Given 独立 oracle，When 复算 run-key，Then 与 tag `prologue-m3-agent-run-idempotency-v1` + canonical `{schemaVersion,kind:"m3-agent-run-idempotency",idempotencyKey,bootstrapDigest}` 一致。handleDigest 独立 oracle 仍用 bootstrap **原** key。08-016 leftover-pin extra-key / replay 不回退。

### BEH-ITEM-08-033 — M3 attached start and activate-turn

Given 07-011 legal-min bootstrap、08-011 形 `snapshots.get` 与 `candidateRef`，When `createM3AttachedAgentLoopSourceV1.start`，Then leftover-pin 08-016 八键 prepared handle 且 row 含 currentBinding。When `activate` 该 handle，Then `{status:"ok",handle}` `kind="m3-agent-turn"` `state="running"` 且 turn digest 独立 oracle。Given 08-016 unattached handle `activate`，Then `PERMISSION_CURRENT_NOT_FOUND` persist=0。Given snapshots.get throw，Then `PERMISSION_CURRENT_UNPUBLISHED` Run=0。不跑 scripted driver / Model / Tool execute。

### BEH-ITEM-08-034 — M3 attached settle-turn

Given 08-018 attached start + activate 已签发 running handle，When `createM3AttachedAgentSettleSourceV1.settle` `outcome=completed`，Then `{status:"ok",handle}` 九键 `kind="m3-agent-turn"` `state="settled"` `outcome="completed"`，digest 独立 oracle；decode 同行 `activeTurnId` 缺且该 turn 终态；Run 仍 `running`。Given same key replay，Then digest / settledTurnRef / outcome 不变 extra commit=0。Given `outcome=failed`，Then outer `outcome="failed"` 且 Run `failed`。Given 08-016 或 08-018 prepared `m3-agent-loop` handle `settle`，Then `AGENT_INPUT_INVALID` persist=0。不调 `model.complete` / `tools.dispatch` / `driveScriptedAgentTurnV1` / `continueAgentRunV1`。

### BEH-ITEM-08-035 — M3 attached continue

Given 08-019 `outcome=completed` settled handle 与 003 形 `ceiling`/`remainingBudget`/`continuation.kind=user-input`，When `createM3AttachedAgentContinueSourceV1.continue`，Then `{status:"ok",handle}` 八键 `kind="m3-agent-turn"` `state="prepared"`，`turnRef.id="turn-2"`，无 `activeTurnRef`，digest 独立 oracle。Given 08-018 running handle `continue`，Then `AGENT_INPUT_INVALID` persist=0。Given 08-019 `outcome=failed` settled handle `continue`，Then `CONTINUE_INPUT_INVALID` persist=0。不 pending、不 scripted、不 public。

### BEH-ITEM-08-036 — M3 attached control

Given 08-018 running handle，When `createM3AttachedAgentControlSourceV1.control` `kind=stop`，Then `{status:"ok",receipt}` `previousState="running"` `state="cancelled"`，decode 同行 `state=cancelled` 且 `activeTurnId` 缺。Given 08-019 `outcome=completed` settled handle `stop`，Then receipt `state="cancelled"`（Run 原为 `running`）。Given 该 settled handle `pause` 再 `resume`，Then `paused` 后 `running`。Given 08-020 prepared turn handle 或 `kind=retry`，Then `AGENT_INPUT_INVALID` persist=0。Given 08-019 `outcome=failed` settled handle `stop`，Then `{status:"ok",receipt}` `previousState="failed"` `state="failed"` persist=0 clock=1。Given same stop key replay，Then `state`/`runRevision` 与首次 identical，`previousState` 等于 current，extra commit=0 clock=0。不 retry persist、不 public、不 wrapping 08-006 leftover。
