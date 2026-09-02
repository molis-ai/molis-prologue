# ITEM-15 Hooks 行为

## BEH-ITEM-15-001 Happy path：PreToolUse 注解

Given 两个匹配 callback Hook，When Tool 调用进入 PreToolUse，Then按冻结顺序执行，合并安全 annotations，再进入最终 schema/policy；Tool receipt 记录 Hook snapshot 与 receipts。

## BEH-ITEM-15-002 Validation 与 deny

Given Hook 输出 schema 非法、对 post event 返回 rewrite 或 capability island 越权，Then fail-closed。Given Hook 返回 block，Then Tool 不执行并产生 HOOK_BLOCKED；后续 Hook 是否运行按 event failure policy 固定且不吞审计。

`WO-ITEM-15-001-A` 已验收 Domain outcome × P0 event：PreToolUse 可 rewrite、post 不可 rewrite、P1 event unsupported。bus / receipt / `HOOK_BLOCKED` 政策结果仍归 001 整页。

`WO-ITEM-15-001-B` 已验收 Domain 全序：priority → registrationSequence → id。registry / bus 仍归 001 整页。

`WO-ITEM-15-001-E` 已验收 Domain `retrySafety`：`pure|idempotent_by_delivery_key|non_idempotent`。未知字面为 `HOOK_OUTPUT_INVALID`。bus / deliveryKey 仍归 001 整页。

`WO-ITEM-15-001-F` 已验收 Domain registration `state`：`active|disabled|tombstoned`。未知字面为 `HOOK_OUTPUT_INVALID`。bus / persist 仍归 001 整页。

`WO-ITEM-15-001-G` 只证明 HookDefinition `events` unique P0 数组。空 / extra / 重复发 `HOOK_OUTPUT_INVALID`。P1 发 `HOOK_EVENT_UNSUPPORTED`。不调 001-A。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-15-017`。

`WO-ITEM-15-001-HANDLER` 只证明 HookDefinition P0 `handler`。callback/command 合法。`http`/`prompt` 发 `HOOK_HANDLER_UNAVAILABLE`。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-15-018`。

`WO-ITEM-15-001-FILTER` 只证明 HookDefinition `filter` 三可选数组。空对象合法。extra / 空串 / 重复发 `HOOK_OUTPUT_INVALID`。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-15-019`。

`WO-ITEM-15-001-ID` 只证明 HookDefinition identity 三键：`id`/`version` UTF-8 `1..256`，`priority` 安全整数禁 `-0`。不调 001-B。不解 timeout。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-15-020`。

`WO-ITEM-15-001-DEF` 只证明 P0 HookDefinition 信封：必须调用 ID / G / HANDLER / E / FILTER。根含 `timeoutMs` 非法。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-15-021`。

`WO-ITEM-15-001-SNAP` 已验收 HookSnapshot 核心信封：闭集 `{ schemaVersion, ref, state, revision, definition, registrationSequence }`。必须抽出 `{ state }` 调用 001-F。必须抽出 nested `definition` 调用 DEF。`schemaVersion` leftover 钉数字 `1`。`ref` leftover 钉 ExactRef `"hook"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`registrationSequence` leftover 钉安全整数禁 `-0`（`0` 合法）。`definitionFingerprint` extra。001-F 合法 `{ state }` 对本刀非法。本刀合法六键对 DEF 非法。缺 `definition` 不得退回 DEF。不解 persist / timeout / digest / 001-B。不发明 `HOOK_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-15-022`。

`WO-ITEM-15-001-RCPT` 已验收 HookReceipt 核心信封：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。`state` leftover 钉六字面。`replayed` leftover 钉 boolean。`deliveryKey` extra。`effectRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 验收。extra-effect 仍为本刀 extra。SNAP 合法六键对本刀非法。本刀合法六键对 SNAP 非法。001-F 合法 `{ state }` 对本刀非法。不解 persist / timeout / digest。不发明 `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。不得 leftover 钉 deliveryKey identity。不得把 001 整页标 ready。fixture `FX-ITEM-15-023`。

`WO-ITEM-15-001-ATTEMPT` 已验收 HookReceipt handlerAttemptRef 信封：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef }`。必须抽出 RCPT 六键。`handlerAttemptRef` leftover 钉 ExactRef `"attempt"`。`deliveryKey` extra。RCPT 合法六键对本刀非法。本刀合法七键对 RCPT 非法。缺 `handlerAttemptRef` 不得退回 RCPT。SNAP 合法六键对本刀非法。不解 persist / timeout / digest。不发明 `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。不得 leftover 钉 deliveryKey identity / outcome / effectRef。不得把 001 整页标 ready。fixture `FX-ITEM-15-024`。

`WO-ITEM-15-001-EFFECT` 已验收 HookReceipt effectRef 信封：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef, effectRef }`。必须抽出 ATTEMPT 七键。`effectRef` leftover 钉 ExactRef `"effect"`。`deliveryKey` extra。ATTEMPT 合法七键对本刀非法。本刀合法八键对 ATTEMPT 非法。缺 `effectRef` 不得退回 ATTEMPT。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。不解 persist / timeout / digest。不发明 `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。不得 leftover 钉 deliveryKey identity / outcome / timeoutMs。不得 ATTEMPT 上双 NEW optional。不得把 001 整页标 ready。fixture `FX-ITEM-15-025`。

`WO-ITEM-15-001-EVENT` 已验收 HookEventEnvelope 核心信封：闭集 `{ schemaVersion, eventRef, type, subjectRef, deadlineAt }`。`schemaVersion` leftover 钉数字 `1`。`eventRef` leftover 钉 ExactRef `"event"`。`type` leftover 钉 P0 七字面；P1 发 `HOOK_EVENT_UNSUPPORTED`。`subjectRef` leftover 钉十字面 ExactRef。`deadlineAt` leftover 钉 identity。`deliveryKey` extra。EFFECT 合法八键对本刀非法。本刀合法五键对 EFFECT 非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。不解 persist / timeout / digest / Date。不发明 `HOOK_EVENT_INVALID`。不得 leftover 钉 deliveryKey identity / sessionRef / resourceRefs 数组 / timeoutMs。不得 wrapping EFFECT leftover-pin。不得 wrapping 001-G leftover-pin 单 type。不得把 001 整页标 ready。fixture `FX-ITEM-15-026`。

`WO-ITEM-15-001-SESS` 已验收 HookEventEnvelope sessionRef 信封：闭集 EVENT 五键 + `sessionRef`。必须抽出 EVENT 五键。不得把 `sessionRef` 喂给 EVENT。EVENT 合法五键缺 `sessionRef` 为 `HOOK_OUTPUT_INVALID`。本刀合法六键对 EVENT 非法。`sessionRef` leftover 钉 ExactRef `"session"`。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。缺 `sessionRef` 不得退回 EVENT。P1 type `UserPromptSubmit` 经抽出 EVENT 发 `HOOK_EVENT_UNSUPPORTED`。不解 persist / timeout / digest / Date。不发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID`。不得 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界 / runRef。不得 wrapping EFFECT leftover-pin。不得 wrapping 001-G leftover-pin 单 type。不得独立 `{ sessionRef }` wrap。不得 dual-required。不得把 001 整页标 ready。fixture `FX-ITEM-15-027`。

`WO-ITEM-15-001-ARUN` 已验收 HookEventEnvelope runRef 信封：闭集 SESS 六键 + `runRef`。必须抽出 SESS 六键调用 `validateHookEventEnvelopeSessionV1`。不得把 `runRef` 喂给 SESS。SESS 合法六键缺 `runRef` 为 `HOOK_OUTPUT_INVALID`。本刀合法七键对 SESS 非法。EVENT 合法五键对本刀非法。`runRef` leftover 钉 ExactRef `"agent-run"`。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。缺 `runRef` 不得退回 SESS。P1 type `UserPromptSubmit` 经抽出 SESS 发 `HOOK_EVENT_UNSUPPORTED`。不解 persist / timeout / digest / Date。不发明 `HOOK_ARUN_INVALID` / `HOOK_RUN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID`。不得 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界 / turnRef。不得 wrapping EFFECT leftover-pin。不得调用 EVENT 产品。不得独立 `{ runRef }` wrap。不得 dual-required。不得把 001 整页标 ready。fixture `FX-ITEM-15-028`。extra-turn 仍为 ARUN extra。

`WO-ITEM-15-001-ATRN` 已验收 HookEventEnvelope turnRef 信封：闭集 ARUN 七键 + `turnRef`。必须抽出 ARUN 七键调用 `validateHookEventEnvelopeRunV1`。不得把 `turnRef` 喂给 ARUN。ARUN 合法七键缺 `turnRef` 为 `HOOK_OUTPUT_INVALID`。本刀合法八键对 ARUN 非法。SESS 合法六键对本刀非法。EVENT 合法五键对本刀非法。`turnRef` leftover 钉 ExactRef `"turn"`。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。缺 `turnRef` 不得退回 ARUN。P1 type `UserPromptSubmit`（带 `sessionRef`+`runRef`+`turnRef`）经抽出 ARUN 发 `HOOK_EVENT_UNSUPPORTED`。不解 persist / timeout / digest / Date。不发明 `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_ARUN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。不得 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界 / iterationRef。不得 wrapping EFFECT leftover-pin。不得调用 EVENT / SESS 产品。不得独立 `{ turnRef }` wrap。不得 dual-required。不得把 001 整页标 ready。fixture `FX-ITEM-15-029`。extra-iter 仍为 ATRN extra。

`WO-ITEM-15-001-ITER` 已验收 HookEventEnvelope iterationRef 信封：闭集 ATRN 八键 + `iterationRef`。必须抽出 ATRN 八键调用 `validateHookEventEnvelopeTurnV1`。不得把 `iterationRef` 喂给 ATRN。ATRN 合法八键缺 `iterationRef` 为 `HOOK_OUTPUT_INVALID`。本刀合法九键对 ATRN 非法。ARUN 合法七键对本刀非法。SESS 合法六键对本刀非法。EVENT 合法五键对本刀非法。`iterationRef` leftover 钉 ExactRef `"agent-iteration"`。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。缺 `iterationRef` 不得退回 ATRN。P1 type `UserPromptSubmit`（带 `sessionRef`+`runRef`+`turnRef`+`iterationRef`）经抽出 ATRN 发 `HOOK_EVENT_UNSUPPORTED`。不解 persist / timeout / digest / Date。不发明 `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。不得 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界 / modelCallRef / operationRef。不得 wrapping EFFECT leftover-pin。不得调用 ARUN / EVENT / SESS 产品。不得独立 `{ iterationRef }` wrap。不得 dual-required。不得把 001 整页标 ready。fixture `FX-ITEM-15-030`。leftover `modelCallRef` 已由 CALL 领取。extra-model 仍为 ITER extra。

`WO-ITEM-15-001-CALL` 已验收 HookEventEnvelope modelCallRef 信封：闭集 ITER 九键 + `modelCallRef`。必须抽出 ITER 九键调用 `validateHookEventEnvelopeIterationV1`。不得把 `modelCallRef` 喂给 ITER。ITER 合法九键缺 `modelCallRef` 为 `HOOK_OUTPUT_INVALID`。本刀合法十键对 ITER 非法。ATRN 合法八键对本刀非法。ARUN 合法七键对本刀非法。SESS 合法六键对本刀非法。EVENT 合法五键对本刀非法。`modelCallRef` leftover 钉 ExactRef `"model-call"`。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。缺 `modelCallRef` 不得退回 ITER。P1 type `UserPromptSubmit`（带 `sessionRef`+`runRef`+`turnRef`+`iterationRef`+`modelCallRef`）经抽出 ITER 发 `HOOK_EVENT_UNSUPPORTED`。不解 persist / timeout / digest / Date。不发明 `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。不得 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界 / operationRef。不得 wrapping EFFECT leftover-pin。不得调用 ATRN / ARUN / EVENT / SESS 产品。不得独立 `{ modelCallRef }` wrap。不得 dual-required。不得把 001 整页标 ready。fixture `FX-ITEM-15-031`。leftover `operationRef` 已由 001-OPER 领取。extra-op 仍为 CALL extra。

`WO-ITEM-15-001-OPER` 冻结 HookEventEnvelope operationRef 信封：闭集 CALL 十键 + `operationRef`。必须抽出 CALL 十键调用 `validateHookEventEnvelopeCallV1`。不得把 `operationRef` 喂给 CALL。CALL 合法十键缺 `operationRef` 为 `HOOK_OUTPUT_INVALID`。本刀合法十一键对 CALL 非法。ITER 合法九键对本刀非法。ATRN 合法八键对本刀非法。ARUN 合法七键对本刀非法。SESS 合法六键对本刀非法。EVENT 合法五键对本刀非法。`operationRef` leftover 钉 ExactRef `"operation"`。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。缺 `operationRef` 不得退回 CALL。P1 type `UserPromptSubmit`（带 `sessionRef`+`runRef`+`turnRef`+`iterationRef`+`modelCallRef`+`operationRef`）经抽出 CALL 发 `HOOK_EVENT_UNSUPPORTED`。不解 persist / timeout / digest / Date。不发明 `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。不得 leftover 钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界。不得 wrapping EFFECT leftover-pin。不得调用 ITER / ATRN / ARUN / EVENT / SESS 产品。不得独立 `{ operationRef }` wrap。不得 dual-required。不得把 001 整页标 ready。fixture `FX-ITEM-15-032`。

`WO-ITEM-15-001-JOIN` 已验收 HookReceipt RCPT+effectRef 信封：闭集 RCPT 六键 + `effectRef`。必须抽出 RCPT 六键调用 `validateHookReceiptCoreV1`。不得把 `effectRef` 喂给 RCPT。RCPT 合法六键缺 `effectRef` 为 `HOOK_OUTPUT_INVALID`。本刀合法七键对 RCPT 非法。ATTEMPT 合法七键对本刀非法。EFFECT 合法八键对本刀非法。`effectRef` leftover 钉 ExactRef `"effect"`。ATTEMPT 已 leftover 钉 RCPT+handlerAttemptRef 兄弟信封；JOIN 是 RCPT 六键 + effectRef。EFFECT wrapping ATTEMPT leftover-pin effectRef 是另一闭集，不得重冻。缺 `effectRef` 不得退回 RCPT。不解 persist / timeout / digest / Date。不调用 ATTEMPT / EFFECT / SNAP / DEF / EVENT / 001-G / kernel `validateExactRef`。不发明 `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID`。禁止 wrapping RCPT leftover-pin handlerAttemptRef。禁止 wrapping ATTEMPT leftover-pin effectRef。禁止 wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs。禁止 wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary。禁止 dual-required。不得 leftover 钉 deliveryKey identity / timeoutMs / outcome / handlerAttemptRef。不得把 001 整页标 ready。fixture `FX-ITEM-15-033`。

`WO-ITEM-15-001` leftover 已交付：HookDefinition timeout 信封必须抽出 DEF 键调用 shipped DEF；`timeoutMs` leftover 钉 `1..120000` 非 `-0`。registry / bus 仍 out of scope。

## BEH-ITEM-15-003 Cancel 与 timeout

Given pre Hook timeout 或 Operation cancel，Then中止剩余 pre chain并且目标 Tool 不执行。Given post Hook timeout，Then原 Tool terminal receipt 保持，另记 Hook failure。

## BEH-ITEM-15-004 Idempotency

Given同一 event delivery 因恢复重复，When Hook receipt 已存在，Then幂等 callback 返回原 outcome或跳过执行；非幂等 command Hook 通过 Effect identity 对账，不直接重放。

## BEH-ITEM-15-005 Crash 与 recovery

Given crash 在 callback outcome 提交前，Then恢复根据 handler 幂等能力重试或要求 reconcile。Given command Hook 已 dispatch 且无 receipt，Then进入 ITEM-10 reconciliation_required，目标 Tool 不继续。

## BEH-ITEM-15-006 Concurrency

Given多个 Operation 同时触发 Hook，Then各自使用冻结 snapshot并可跨 Operation 并行；同一 event chain 内保持串行确定顺序。并发 unregister 不改变已开始 chain。

## BEH-ITEM-15-007 Redaction

Given Tool input、用户 prompt 或 failure cause 含敏感内容，When构造 HookEvent、error/audit，Then只含安全摘要、hash 和 ResultResourceRef；Hook 没有权限时无法读取正文。

## BEH-ITEM-15-008 Rewrite 重新求值

Given PreToolUse 将只读输入改写为写入目标，When chain 完成，Then重新 schema、Policy 与 approval；旧 allow/grant 不可用。新输入被 deny 时 Tool 调用数为零。

## BEH-ITEM-15-009 安全拒绝不可吞

Given Tool 已被 hard deny 或处于 reconciliation_required，When post/failure Hook 返回 continue 或自身失败，Then原安全状态保持且 audit 必须可见。

## BEH-ITEM-15-010 重入限制

Given Hook 执行触发另一个受 Hook 管理的动作，When达到配置深度或形成同 event cycle，Then返回 HOOK_REENTRANCY_LIMIT 并停止递归，不消耗无界预算。

`WO-ITEM-15-001-C` 已验收 Domain 重入：depth 硬顶 8、同 `hookRef+eventRef` cycle 立即失败。bus 仍归 001 整页。

`WO-ITEM-15-001-D` 已验收 Domain handler failure 表：`timeout|throw`。Pre/SessionStart fail-closed；post/end/stop 独立 receipt。未登记 event/policy 为 `HOOK_EVENT_UNSUPPORTED`。block/rewrite / bus 仍归 001-A / 001 整页。

## BEH-ITEM-15-011 Session/Stop lifecycle

Given Session start、正常结束、stop 接受或 stop 失败的 canonical event 重复投递，When HookBus 恢复，Then每个 lifecycle delivery key 只有一个 receipt，顺序保持 source cursor；SessionEnd 不早于 terminal commit，StopFailure 保留 reconciliation_required，Hook 不能伪造结束成功。

## BEH-ITEM-15-012 PostToolUse failure isolation

Given Tool 成功、稳定失败或 dispatch 结果未知，When对应 post event 触发且 Hook block/throw/timeout，Then原 ToolReceipt/Error/Effect state 完全不变；独立 Hook failure 可审计，目标 Tool 调用次数不增加。

## BEH-ITEM-15-013 Callback retry safety

Given callback 在 outcome commit 前 crash，When recovery 读取 frozen Hook snapshot，Then `pure|idempotent_by_delivery_key` 仅在可证明无 committed receipt/外部 dispatch时用原 deliveryKey 重试；`non_idempotent` 或证据不足直接产生 `HOOK_RECEIPT_UNKNOWN` 与 reconciliation_required，不再次 invoke。同 key 异 event fingerprint 返回 IDEMPOTENCY_CONFLICT。

## BEH-ITEM-15-014 Event failure policy closed matrix

Given P0 七类 event 分别触发 throw/timeout/block/rewrite，When按 contract matrix 求值，Then PreToolUse/SessionStart fail closed 且目标新工作为零；PostToolUse/PostToolUseFailure/SessionEnd/Stop/StopFailure 只写独立 Hook receipt并保留原事实。任何未登记 event/policy 以 HOOK_EVENT_UNSUPPORTED 失败，执行者不得选择默认。

## BEH-ITEM-15-015 Runtime/Mock/consumer parity

Given 同一 hook/event/delivery fixture 分别进入 Runtime 与 Mock，When callback/command 成功、deny、timeout、invalid outcome、safe retry 与 unknown 窗口逐项执行，Then ordering、状态、稳定错误、receipt fingerprint 与 public projection 相同；只有真实 Host capability/安全声明允许不同且必须由 capability manifest 明示。Given consumer 仅从 public export 注册并读取 receipt，Then不得 deep import、取得 callback executable、raw Tool input 或 command/network handle。

## BEH-ITEM-15-016 Lane availability 与 exact execution identity

Given Model/Loop canonical event 将 reasoning、tool 或 text lane 标为 available、partial 或 unavailable，When Hook 投影该事件，Then envelope 保留同一 `runRef/turnRef/iterationRef/modelCallRef/operationRef` 与 source event ref，不把 partial 改 completed、不把 unavailable 兜底为 available。Given stop→retry/restore，Then旧 Turn 的 Hook delivery/receipt 保持旧 identity；新 retry 按 ITEM-04/08 建新 Operation/Turn linkage，Hook 不跨轮复用 grant、outcome 或 cursor。

`ACT-ITEM-15-016` 的 P0 aggregate 行为固定如下；表中的 producer 在调用纯 compiler 前完成 canonical source、owner 与 unavailable/gap handoff，compiler 只做 closed aggregate validation、accepted 子 validator 选择和 deliveryKey 编译：

| event | accepted projection selection | required linkage / subject | producer / source predecessor |
|---|---|---|---|
| `PreToolUse` | 最少 SESS；有连续 execution prefix 时选实际最深 RUN/ATRN/ITER/CALL/OPER | owner + session + operation；`tool`；cause/status forbidden | `ACT-ITEM-15-005` / `CTR-ITEM-14-002`、`CTR-ITEM-04-003` |
| `PostToolUse` | 最少 SESS；有连续 execution prefix 时选实际最深 RUN/ATRN/ITER/CALL/OPER | owner + session + operation；`tool-receipt`；cause/status forbidden | `ACT-ITEM-15-006` / `CTR-ITEM-14-003`、`CTR-ITEM-04-003` |
| `PostToolUseFailure` | 最少 SESS；有连续 execution prefix 时选实际最深 RUN/ATRN/ITER/CALL/OPER | owner + session + operation；`tool`；cause/status forbidden | `ACT-ITEM-15-006` / `CTR-ITEM-14-003/009`、`CTR-ITEM-04-003` |
| `SessionStart` | RUN；禁止 turn/iteration/modelCall | owner + session + run + operation；`session`；cause/status required | mapping=`ACT-ITEM-15-007` docs；foreign topology blocked；transition candidate=`ACT-ITEM-08-002` |
| `SessionEnd` | RUN；禁止 turn/iteration/modelCall | owner + session + run + operation；`session`；cause/status required | mapping=`ACT-ITEM-15-007` docs；production writer unallocated；08-004 excluded，08-008 reuse undecided |
| `Stop` | RUN；禁止 turn/iteration/modelCall | owner + session + run + operation；`agent-run`；cause/status required | mapping=`ACT-ITEM-15-007` docs；foreign topology blocked；transition candidate=`ACT-ITEM-08-005` |
| `StopFailure` | RUN；禁止 turn/iteration/modelCall | owner + session + run + operation；`agent-run`；cause/status required | mapping=`ACT-ITEM-15-007` docs；foreign topology blocked；transition candidate=`ACT-ITEM-08-005` |

Tool execution refs 只能形成 `run→turn→iteration→modelCall` 连续前缀，只有完整前缀才选 OPER；缺中间 ref、错误 subject/cause/status 或子 validator 失败均为 `HOOK_OUTPUT_INVALID`，handler 与 delivery/receipt 调用数为零。Lifecycle 的 root cause/status literals 与 source-state mapping 仍由 `BLOCK-ITEM-15-016-03` 精确阻塞：foreign ITEM-08 + ITEM-04 尚未决定 authoritative durable fact、production writers、intent retention、跨 CAS/append recovery 与 idempotent append identity，`ACT-ITEM-15-007` 也未完成 docs-only 一对一 mapping；compiler 因此不接受 adapter 私有字面，也不从 `safeSummary` 猜值。08-002/005 只是 transition candidates，08-004 非 terminal writer，08-008 只是 scripted candidate，08-007 只读投影。source unavailable/gap 在 compiler 前由对应 producer 返回 `HOOK_EVENT_SOURCE_UNAVAILABLE | HOOK_EVENT_SOURCE_GAP`；跨 owner/source linkage 非法也由 producer 在 compiler 前返回 `HOOK_OUTPUT_INVALID`，三者均令 compiler/handler/delivery/receipt 调用数为零。ACT-016 自身不 delivery、不 claim、不 replay、不写 receipt。

## BEH-ITEM-15-017 P1 lifecycle catalog / causal order / replay / redaction / unavailable

Given `UserPromptSubmit`、`PreCompact/PostCompact`、`SubagentStart/SubagentStop`、`TaskCreated/TaskCompleted` 的 owning service 已提交 exact source event/receipt，When P1 Hook integration 投影，Then只产生同名 catalog event，保留同一 owner/session/run/operation、subject、source cursor/sequence 与 causal refs；单 event 内按 frozen Hook order，跨 event 不越过 CTR-ITEM-15-013 的 pre/post boundary。UserPromptSubmit rewrite 只携同 owner bounded resource refs并在 model/tool dispatch 前重验；PreCompact/SubagentStart block或handler failure使对应 compaction commit/child work dispatch=0；PostCompact/SubagentStop/TaskCreated/TaskCompleted handler block/throw/timeout只产生独立 receipt，原 source truth不变。

Given crash/restart 重投同一 delivery key/fingerprint，Then每个 Hook只存在一个 committed receipt且原 cursor不变；同 key 异 fingerprint 返回 IDEMPOTENCY_CONFLICT。Given producer capability unavailable、source gap/missing/corrupt、跨 owner ref 或仅存在旧 alias `SubagentEnd/TaskAssigned`，Then返回稳定 unavailable/gap/unsupported error，handler/model/tool/compaction/child/task mutation count均为0，不合成 event、不 silent latest。Given prompt、compaction正文、child transcript/result、task description、secret/path/reasoning canary，Then event/error/receipt/audit 只含 bounded safe summary/hash/refs，canary泄漏为0。

## BEH-ITEM-15-018 P1 http/prompt handler canonical Effect / cancel / reconcile / no fallback

Given enabled exact http endpoint/config 或 prompt Contract/Function/model-resolution/config 且 capability island、Host、Policy/Approval允许，When handler运行，Then以 `hookRef + deliveryKey + exact handler refs/fingerprints + canonical input + permission snapshot` 创建一个 canonical Effect，经 authorize/fence 后只 dispatch 对应 Host network 或 Product Function/Model Call path；validated HookOutcome 与 HookReceipt 引用同一 Effect/downstream receipt。Public投影中 request/prompt/model output正文、Authorization、cookie、credential、endpoint secret 与 raw Provider frame泄漏为0。

Given config/attachment/endpoint/model/contract stale、missing、disabled、credential/Host enforcement unavailable、Policy deny、approval missing/expired 或 capability越权，Then fence/network/model dispatch=0并显式失败；fallback到callback、command、alternate endpoint/model/provider、web-fetch或no-auth的次数均为0。Given cancel/timeout在fence前，Then dispatch=0；fence后Abort传播，可证明known-no-effect才terminal cancel/fail。Given external dispatch后crash且无durable receipt，Then Hook=`reconciliation_required`、target pre-chain不继续、自动retry/fallback=0；terminal同 key replay不增加executor count，同 key异fingerprint冲突。

## BEH-ITEM-15-019 SubagentFinalize terminal gate（P1）

Given child candidate/evidence 已提交但 terminal 未提交，When `SubagentFinalize` continue/block/annotate，Then continue 才允许 ITEM-17 terminal CAS，block 保留 child nonterminal 并交 refinement policy，annotation 只增加 safe refs。Given handler throw/timeout/outcome unknown，Then terminal success commit=0，不以 `SubagentStop` 补偿或默认放行。

## BEH-ITEM-15-020 Finalize crash/replay/redaction（P1）

Given Finalize outcome commit 前后 crash 或重复 delivery，When recovery，Then 依 deliveryKey/fingerprint 返回唯一 receipt；无证据不重调 non-idempotent handler。Given child transcript/reasoning/path/secret，Then payload/event/error/receipt 只含 safe summary 与 exact refs，canary=0。
