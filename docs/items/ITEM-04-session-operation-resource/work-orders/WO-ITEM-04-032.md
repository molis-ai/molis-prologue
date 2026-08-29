# WO-ITEM-04-032 M3 Operation binding / Event adapters

> ITEM-04 唯一实现 CTR-ITEM-08-034 的 pre-CAS Operation binding Port 与 opaque Event append adapter。不写 Run CAS、不建 sibling relation / 第二 Event ledger、不写 `src/composition/**`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-04` / `ACT-ITEM-04-032` / `CTR-ITEM-04-130` / `BEH-ITEM-04-049` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/2` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module adapter` |
| 前置 | `WO-ITEM-24-015` accepted；CTR-ITEM-08-034 frozen |
| 后继 | `WO-ITEM-08-016`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` |

## 1. 功能与目标

ITEM-08 lifecycle writer 在 Run CAS 前调用 `bind`，在 CAS 后调用 `append`。本页交付两个 ITEM-04-owned adapter：从 accepted Operation command facts 投影 exact citation + opaque relation token；把 08 编译的 immutable intent 交给既有 Event journal，再投影只含 `schemaVersion,streamRef,eventId,receiptToken` 的 opaque receipt。ITEM-08 不读 sequence/digest/cursor。

非目标：不实现 08 writers / drain / composition；不改 Operation aggregate/codec；不加 sibling relation；不改 `startAgentRunV1`。

## 2. 必要背景与系统边界

CTR-ITEM-08-034 已冻结 Port 形状与六类 expectation。现有 Operation `commandFacts` 与 Event `agent-run-transition-fact` union（04-005-A）足够闭合 citation/append。`ensure_state` 若当前 Operation state 不匹配，Port 返回 `RECONCILIATION_REQUIRED`，不得发明 no-op command。

## 3. 架构位置与调用链

```text
08 bindProduction…（后继）
→ operationBindings.bind(request)
   → operations.get(operationId) 只读
   → 按 expectation 从 commandFacts 选 exact fact
   → opaque relationToken
→ 08 Run CAS（非本页）
→ events.append(intent)
   → journal.append({intent})
   → opaque receiptToken；无 sequence/digest/cursor
```

## 4. 技术逻辑

Factory 捕获 object identity：binding 只捕获 `OperationRepository.get(operationId) → Promise<OperationStoredEnvelope | null>`；event 只捕获 `CanonicalEventJournalWriter.append`。禁止 bind/call `prepare` / `openMutation` / `commit`。

`bind` closed-decode 08-034 `AgentLifecycleOperationBindingRequestV1`。`expectation` 只接受七个 closed object（`cite_exact` 四支 `factRef` 必有；`ensure_state` 三支 `factRef` 缺席）。`cite_exact`：closed-copy `OperationStoredEnvelope`（own keys `ref,ownerDigest,valueDigest,record`）后 `copyOperationRecordForDomain` + closed commandFacts；`kind==="agent_run"` 且 `state===expectedState` 且存在 `committedOperationRef` 与 `factRef` 三键相等的 fact。`ensure_state`：state 匹配则引用 **last** command fact。`get` throw/unavailable → `AGENT_LIFECYCLE_RELATION_UNAVAILABLE`。`get` 返回 `null`、non-codec envelope、extra/missing/accessor、state/fact 不匹配 → `RECONCILIATION_REQUIRED`。same `transitionId+bindingFingerprint` 因 facts 只读而 byte-stable。本页无独立 ledger，changed identity 不伪造 `IDEMPOTENCY_CONFLICT`。

hash limits 与 CTR-ITEM-08-034 `AGENT_LIFECYCLE_HASH_LIMITS_V1` 六键逐字相同 `{maxDepth:8,maxNodes:4096,maxObjectProperties:32,maxArrayItems:64,maxStringUtf8Bytes:65536,maxCanonicalBytes:262144}`，本地 freeze，禁止 `session → agent/core`。`requestFingerprint=request.bindingFingerprint`。`relationToken=sha256Digest(UTF8("prologue-agent-lifecycle-relation-v1\0")||encodeCanonicalJsonValueV1({schemaVersion:1,value:{ref,commandId,commandFingerprint},limits:AGENT_LIFECYCLE_HASH_LIMITS_V1}).bytes)` branded 71 字符，1..512 UTF-8。

`append` closed-decode 08-034 `AgentLifecycleEventIntentV1`（required `schemaVersion,eventId,streamRef,occurredAtMs,kind,operationRef,payloadSchemaVersion,safePayload,source`；`attemptRef` 缺席）。`kind` 闭集 `agent.session_start|agent.session_end|agent.stop|agent.stop_failure`；`source.kind==="agent-run-transition-fact"` 且 closed `ref/transitionId/transitionFingerprint/operationFact`。extra/missing/accessor/non-union/wrong source → `EVENT_INVALID`。映射后 `validateCanonicalEventIntent` 再 `{intent}` 交给 captured `journal.append`。journal 五码原样；其他 throw → `RECONCILIATION_REQUIRED`。成功 receipt 四键，无 sequence/digest/cursor；`streamRef` 三键与 `eventId` 与 intent 全等。`receiptToken=sha256Digest(UTF8("prologue-agent-lifecycle-event-receipt-v1\0")||encodeCanonicalJsonValueV1({schemaVersion:1,value:{streamRef,eventId},limits:AGENT_LIFECYCLE_HASH_LIMITS_V1}).bytes)` branded 71，1..512 UTF-8。

revision 2 定点：`session-state-event-resource.sinkSymbols` **只追加** `packages/sdk/src/session/core/ports/agent-lifecycle.ts#AgentLifecycleEventPortV1.append`。revision 3 关闭 get-throw 码分裂、token 公式、envelope/intent closed-decode。禁止第二 Event family、禁止改 `delegationBoundaries`、禁止把 `m2-runtime.ts` 写入任何 family。

## 5. Contract

### CTR-ITEM-04-130

- **Surface：** `packages/sdk/src/session/adapters/agent-lifecycle-operation-binding.ts#createAgentLifecycleOperationBindingAdapterV1`；`packages/sdk/src/session/adapters/agent-lifecycle-event.ts#createAgentLifecycleEventAdapterV1`。Port 形状与 CTR-ITEM-08-034 `AgentLifecycleOperationBindingPortV1` / `AgentLifecycleEventPortV1` 结构同构。types 在 `session/core/ports/agent-lifecycle.ts`。无 public/package/composition。
- **输入 / 输出：** binding factory `{schemaVersion,operations:{get}}`，`get` 即 `OperationRepository.get`。`bind` 输入即 08-034 `AgentLifecycleOperationBindingRequestV1`。ok `{status:"ok",binding}` 三键 citation + opaque receipt；error 三码 `IDEMPOTENCY_CONFLICT|AGENT_LIFECYCLE_RELATION_UNAVAILABLE|RECONCILIATION_REQUIRED`。event factory `{schemaVersion,journal:{append}}`。`append` 输入即 08-034 `AgentLifecycleEventIntentV1`。ok 四键 opaque receipt；error 五码 `EVENT_INVALID|EVENT_GAP|EVENT_SEQUENCE_CONFLICT|IDEMPOTENCY_CONFLICT|RECONCILIATION_REQUIRED`。
- **稳定错误：** `get` throw → `AGENT_LIFECYCLE_RELATION_UNAVAILABLE`；bind extra/missing/non-codec/mismatch → `RECONCILIATION_REQUIRED`；append extra/missing/wrong source/kind → `EVENT_INVALID`；journal 五码原样。不发明 `LIFECYCLE_ADAPTER_*`。factory 非法 throw `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-128` 驱动 shipped factories + 真实 Operation repository Memory `prepare({kind:"agent_run"})` 后 `get` + 真实 Event journal。后继 08-016 / 01-027。
- **版本：** `1`。改 Port 方法、七类 expectation、opaque token 公式、hash limits 六键、architecture 该 sink 路径或升 public/composition 为 breaking。design revision `3` 关闭 get-throw / token / envelope+intent decode。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/session/adapters/agent-lifecycle-operation-binding.ts
packages/sdk/src/session/adapters/agent-lifecycle-event.ts
packages/sdk/src/session/core/ports/agent-lifecycle.ts
packages/sdk/test/item-04/agent-lifecycle-adapters.test.ts
packages/sdk/test/fixtures/item-04/agent-lifecycle-adapters.v1.json
docs/items/ITEM-04-session-operation-resource/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-032.md
docs/product/architecture.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 Operation aggregate/codec、event-journal 公式、composition、08 writers。`architecture.md` 只允许 `session-state-event-resource.sinkSymbols` 追加 `AgentLifecycleEventPortV1.append` 一条；禁止改其他 family、禁止第二 Event family、禁止改 `delegationBoundaries` / `writerBoundaries`。禁止占用 `FX-ITEM-04-001`～`127`。禁止 `new Date`。

## 7. 验收

fixture `FX-ITEM-04-128`。至少：Memory `prepare({kind:"agent_run"})` 后 cite_exact ok 且 `relationToken` 独立重算；ensure_state mismatch `RECONCILIATION_REQUIRED`；bind extra-key `RECONCILIATION_REQUIRED`；get throw `AGENT_LIFECYCLE_RELATION_UNAVAILABLE`；non-codec envelope `RECONCILIATION_REQUIRED`；append SessionStart opaque receipt 无 sequence 且 `receiptToken` 独立重算；append replay same token；append extra/wrong source `EVENT_INVALID`；journal `EVENT_INVALID` 原样；源码无 `openMutation` / `composition/` / `startAgentRunV1`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/agent-lifecycle-adapters.test.ts packages/sdk/test/item-04/canonical-event-source-union.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

binding 前无 citation。facts 不足 `RECONCILIATION_REQUIRED`，Run/Clock=0（本页无 Clock）。append response-loss 由 journal identity 返回同一 raw receipt，adapter 投影同一 token。

## 9. 开工顺序

24-015 accepted → 复核 CTR-08-034 → 本页冻结 CTR-130 → 实现两 adapter → revision 2 sink → revision 3 Contract/impl close → focused + 005-A 回归 → review → `done`。当前 `ready/done/accepted`。
