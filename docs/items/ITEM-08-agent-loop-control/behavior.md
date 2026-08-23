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

`CTR-ITEM-08-033` 已分配给 `WO-ITEM-08-012`（`ready / ready`），实现 owner-bound exact Run-root read 与 `FX-ITEM-08-031`。它只读 `AgentRunStoreEnvelopeV1.run` 必要投影；不是 08-004 activate-turn，也不授权 ITEM-09 deep import codec。在 012 accepted 前仍不宣称 source 已交付。ITEM-04 已冻结 additive `agent-run-transition-fact` target，但代码与 ITEM-08 exact fact source 均未 accepted，故 `BLOCK-ITEM-08-LIFECYCLE-01` 仍开；下述 lifecycle recovery 行为只是退出 oracle，不是当前产品实操已通过。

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
| BEH-ITEM-08-026 | lifecycle Run transition、Operation fact、canonical append 任一 fence crash或响应丢失 | 从同 CAS retained transition fact 沿唯一 Run→Operation fact→ITEM-04 intent/append 路径补齐；same binding 原 fact/receipt/event，changed binding 冲突；Run reducer/effect/event sequence 不重做。当前由 `BLOCK-ITEM-08-LIFECYCLE-01` 阻塞，不计 accepted 行为 |

## 3. Control semantics

- `stop(prepared|waiting-input|paused)` 直接 CAS 到 cancelled，并取消未消费 ITEM-10 request；`stop(running)` 发 control signal，到下一 safe boundary提交。无法证明外部结果则 reconcile。
- `pause(running)` 不打断已 dispatch effect；在模型/Tool/commit 边界暂停。`pause(waiting-input)` 记录 paused，但 request 保持未消费；resume 后仍需该 response。
- `resume(paused)` 必须重新验证 ITEM-07 frozen ceiling、当前 attachment 与 ITEM-12 Host facts；更窄只有经ITEM-12发布新candidate并由ITEM-08 owner CAS replace后才可应用，更宽绝不自动获得。不得以live重算或receipt字段静默换current；replace 走 CTR-ITEM-08-009。
- `retry(failed)` 只在 error `retryable=true`、所有 Effect known-terminal、预算可 reserve 时创建新 Attempt/Turn；保留原失败 facts/resolution。
- `reconciliation-required` 只能由 ITEM-10 reconcile 事实解除，普通 retry/resume/continue 全拒绝。

## 4. Failure and recovery

Provider/Tool cancel 若 executor 明确返回 `not-dispatched` 可 failed/cancelled；`dispatched` 后无 receipt 一律 reconcile。Budget unknown 消耗 full reservation，属于不可回滚 accounting fact。Event projection失败不回滚已提交业务 state；依据 ITEM-04 outbox/cursor补发。任何实现需要伪造 user message、独立 event sequence、自动 replay unknown、退款 unknown usage 或在 terminal Run 创建 Turn 时必须 `contract_review`。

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

### BEH-ITEM-08-026 lifecycle source recovery（blocked oracle）

Given lifecycle transition Run CAS 未发生，When crash/retry，Then 无 Operation fact/event。Given Run CAS 已提交 retained transition fact 但 Operation fact 未写，When restart/retry，Then 只补交同一 ITEM-04 command；Run reducer/CAS/effect=0。

Given Operation fact 已提交但 canonical append 未完成，When recovery，Then ITEM-04 从 retained Run fact + exact Operation fact 重建同一 intent 后只补 append；Given append 已提交但响应丢失，Then same identity 返回原 receipt/event、append count不增加，Run write=0。任一 binding 改变必须 stable conflict。当前 002/005 无 retained transition fact、004 被排除、008 仅 scripted，故本 oracle 不得被引用为工程验证通过。
