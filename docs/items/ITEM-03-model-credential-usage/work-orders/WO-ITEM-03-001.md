# WO-ITEM-03-001 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-001` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

Apps can attach versioned OpenAI, Anthropic and OpenAI-compatible adapters behind one canonical model protocol, then change provider implementations without leaking raw wire types, credentials or provider-specific control flow into the SDK public surface.

**本次交付：** 交付 closed canonical Provider 合同、safe durable `ProviderAdapterBindingV1`构造/复验、prepare/consume/finalize port、process-local attachment registry、四份冻结 fixture 与 focused contract test；exact 9-file owner ITEM-03

## 2. 必要背景与系统边界

The former Work Order named several files but did not define who implemented attach/resolve/detach, how an adapter created its initial parser state, how stream ordering and limits failed closed, or how capability truth was validated. Its only validation also required three downstream adapter tests even though those tasks depended on this one, creating a circular handoff that a weaker runtime could not satisfy honestly.

**系统位置：** This Action is the protocol foundation at the start of ITEM-03. It owns canonical types and validators, the internal provider port and one process-local registry. Later Actions implement provider-specific mapping, model resolution and network execution; ITEM-04 remains the only durable Operation/event/resource owner and ITEM-12 remains the network enforcement owner.

**上游已冻结事实**

- WO-ITEM-02-002 uniquely owns ExactRef, verified runtime identity and the stable Host error foundation consumed by this internal protocol; its current exact revision is bound in dependencyContract.
- M-01 requires versioned Provider Adapters for the three frozen P0 provider families without making provider SDKs a public dependency.
- ITEM-04 owns durable canonical event ordering and ResultResource; this Action validates event values but does not persist or publish them.
- ITEM-12 owns enforced network dispatch; this Action performs no network, credential, file, Store or Host side effect.

**下游消费者**

- WO-ITEM-03-002/003/004 implement OpenAI, Anthropic and OpenAI-compatible mapping against this exact port and the three frozen raw fixtures.
- WO-ITEM-03-010 resolves an exact adapter attachment and uses prepare/consume/finalize while ITEM-04 owns the call lifecycle.
- WO-ITEM-03-014 derives availability from exact adapter/model capability truth rather than provider-name heuristics.
- WO-ITEM-03-022 binds custom endpoints to exact OpenAI-compatible adapter revisions without changing this protocol.
- ITEM-03 public facades later expose model capabilities and receipts but must never export this registry, raw wire frames or fixture schema.

**不做**

- Do not implement any provider-specific JSON, SSE or option mapping in the four production files.
- Do not dispatch network requests, read environment credentials, open files, write storage, retry, fail over or create durable receipts.
- Do not create a second ExactRef, Runtime identity, Operation, event journal, ResultResource, policy or Host error owner.
- Do not export provider registry, descriptor validators, raw request/frame/state or protocol fixtures from @prologue/sdk.
- Do not claim the three synthetic JSONL fixtures prove that the downstream provider parsers or a real provider connection exist.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Descriptor validator<br>packages/sdk/src/model/domain/provider.ts | Unknown descriptor data from Runtime composition and adapter.descriptor → Copied frozen closed descriptor plus canonical descriptor digest or stable invalid error | Pure; no provider-name lookup, default, environment, clock or random source |
| 3 | Provider attachment registry<br>packages/sdk/src/model/application/provider-adapter-registry.ts | Verified runtimeInstanceId, exact descriptor and adapter object → Deterministic attachment receipt, idempotent replay, explicit conflict or tombstone | Process-local Map/WeakMap only; no persistent or external effect |
| 4 | Adapter port prepare<br>packages/sdk/src/model/ports/provider-adapter.ts | CanonicalModelRequest with exact adapter resolution → Copied bounded ProviderWireRequest and initial awaiting_response state | Pure mapping; current Action defines the seam but does not implement provider-specific mapping |
| 5 | Host transport boundary<br>Future ITEM-12/ACT-ITEM-03-012 consumer | Prepared wire request plus opaque credential and enforcement refs → Strictly ordered ProviderWireFrame stream | Read-only contextual step here; this Action cannot call the Host or network |
| 6 | Adapter consume loop<br>Downstream provider adapter under this port | One validated consecutive frame and the previous immutable state → Next immutable state and at most 256 validated canonical events | Protocol parsing only; gaps, overflow and invalid phase terminally fail instead of retrying |
| 7 | Adapter finalize/classify<br>Downstream provider adapter under this port | Ended/failed state or unknown provider error → Closed CanonicalModelResult or redacted ProviderFailure | No raw error/frame/body/header/prompt/response crosses the boundary |
| 8 | Candidate contract suite<br>provider-contract.test.ts | Nine candidate outputs and schema-1 18-case fixture → VAL-ITEM-03-011 bounded JSON test report | No downstream adapter test, network, key, repository scratch or durable data |
| 9 | Independent Provider contract test<br>independent contract validation | Current Work Order, all nine outputs and frozen source rules → Twelve assertions, fixture digest and eight mutation kills | This task must not modify contract test; static proof does not claim real provider parsing or connectivity |

## 4. 技术逻辑

### 模块职责

- **RESP-01** canonical-model.ts uniquely owns closed canonical request, frame, event, result and safe failure validation; objects/arrays are copied/frozen while typed bytes are copied and digest-verified at the next seam.
- **RESP-02** provider.ts uniquely owns the closed descriptor, capability truth validation, descriptor canonical bytes/digest, deterministic adapter ref and safe durable `ProviderAdapterBindingV1` constructor/validator.
- **RESP-03** provider-adapter.ts defines only the prepare/consume/finalize/classify internal port with no transport or registry implementation.
- **RESP-04** provider-adapter-registry.ts is the only process-local attachment implementation and owns receipts, conflicts and tombstones.
- **RESP-05** provider-contract.test.ts owns candidate behavioral proof while the independent contract test independently owns boundary and mutation proof.

### 必须实现的机制

- **MECH-01** Every descriptor and canonical validator rejects non-plain, inherited, accessor, extra, symbol, coerced, nonfinite or unsafe input; objects/ordinary arrays are rebuilt/frozen and every typed byte view is copied, digest-covered and revalidated before use.
- **MECH-02** Descriptor canonical bytes use fixed key order, sorted closed arrays and a domain-separated SHA-256 digest with code-unit comparison. `canonicalProviderAdapterDescriptorBytes` always returns a fresh copy.
- **MECH-02A** `createProviderAdapterBinding(descriptor)` returns only deep-frozen `{schemaVersion:1,adapterRef,descriptor,descriptorDigest}`；`validateProviderAdapterBinding(unknown)` closed-parses persisted data and recomputes ref/digest/descriptor bytes. Neither function reads registry state or captures adapter object、runtimeInstanceId、receipt、callback.
- **MECH-03** The registry validates descriptor equality, binds runtimeInstanceId and object identity, and derives exact ref/receipt with the frozen domain separators.
- **MECH-04** Attach replay, version conflict, object mismatch, detach replay and tombstoned resolve follow the exact closed state machine.
- **MECH-05** prepare returns both a copied wire request and initial awaiting_response state bound to callId and adapterRef; providerModelName, Tool/structured-schema identities, 1048576-byte body and bodyDigest are closed generic facts.
- **MECH-06** Wire validation enforces start-zero, exact consecutive body frames, one end, phase legality and terminal failure for any gap, reorder or duplicate.
- **MECH-07** Header, request-body, frame-body, buffered-byte and event-count limits match FX-017/CTR-ITEM-03-001 exactly and overflow or digest drift fails without truncating content.
- **MECH-08** classify always returns one closed ProviderFailure containing only code, booleans, bounded status/retryAfter and opaque causeRef.
- **MECH-09** All four output fixtures match the design-frozen schema/bytes and the generic fixture contains exactly 18 ordered cases including durable binding construct/drift/restart-data semantics、providerModelName, Tool/structured schema, request digest and typed-byte tamper semantics.
- **MECH-10** VAL-011 is focused on this task and VAL-012 independently binds nine outputs, twelve assertions and eight killed mutations.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| absent | attach valid descriptor and adapter object | attached | revision is one<br>receipt binds runtime, descriptor and implementation<br>one object owns the identity |
| attached | attach same object and exact descriptor | attached | receipt is byte-equivalent<br>no second entry or mutation |
| attached | attach conflicting fingerprint or object | attached | stable conflict code<br>existing attachment is unchanged |
| attached | detach exact ref and fingerprint | detached | tombstone retained<br>adapter cannot resolve |
| detached | repeat detach exact ref and fingerprint | detached | idempotent no-op<br>no resurrection |
| awaiting_response | consume response_start sequence zero | streaming | next sequence increments<br>headers are safe and bounded |
| streaming | consume consecutive body or response_end | streaming or ended | buffer/events stay bounded<br>objects are frozen and typed bytes are copied/digest-verified |
| awaiting_response or streaming or ended | consume invalid phase, sequence, frame or limit | failed | single terminal PROTOCOL<br>no repair, retry or raw leak |

### 禁止替代实现

- **NO-01** Do not duplicate ExactRef, Provider canonical types, registry ownership or Host/Operation/event/resource owners.
- **NO-02** Do not infer capabilities, defaults or option support from providerId, model name, brandHint or fixture filename.
- **NO-03** Do not use localeCompare, trim, numeric parsing, generic serializer ordering or platform line endings for identity bytes.
- **NO-04** Do not expose normalizeRequest without initial state or allow callers to mint, reset, rewind or edit ProviderStreamState.
- **NO-05** Do not reorder, deduplicate, skip, truncate or auto-retry malformed and oversized provider frames.
- **NO-06** Do not persist attachments or read environment, path, clock, random, network, Store or browser storage in the registry.
- **NO-07** Do not return or log raw errors, frames, headers, bodies, prompts, responses, authorization data or secrets.
- **NO-08** Do not export adapter registry, descriptor validators, raw wire/state or fixtures from any public package entrypoint.
- **NO-09** Do not edit or require downstream OpenAI, Anthropic or OpenAI-compatible adapter tests to accept this Work Order.
- **NO-10** Do not claim synthetic fixtures, candidate tests or static contract test results prove real provider parsing, credentials, policy enforcement or connectivity.

## 5. Contract

### CTR-ITEM-03-001

- **Surface：** Provider adapter attachment
- **输入 / 输出：** exact provider id + semantic adapter version + capabilities + implementation fingerprint；返回fresh descriptor bytes/digest、deterministic safe durable binding或process-local exact attachment receipt。Binding不表示callback已attach，restart后必须exact reattach。
- **稳定错误：** `PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`、`PROVIDER_CAPABILITY_INVALID`、`ATTACHMENT_MISMATCH`
- **Mock / 消费方：** scripted adapter/stream；composition
- **版本：** adapter protocol `1.0`; implementation exact

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-03-001` Happy path | 注册 adapter/credential/model，按 exact resolution 流式调用 | ITEM-04 Operation/Attempt 收到有序 canonical events、typed result、usage/resource refs 和冻结 receipt |
| `BEH-ITEM-03-011` Redaction | raw error/frame 含 auth header、prompt、response 或 endpoint secret | public event/error/log 只含 stable code、exact refs、causeRef；fixture 原文不可检索 |
| `BEH-ITEM-03-012` Mock parity | scripted adapter 注入同 frame/race/error | production parser 与 Mock 产生同 event/state/error；Mock 不声称真实 network/secret safety |
| `BEH-ITEM-03-021` ModelCallOptions / Tool capability truth | temperature/topP/stop/seed/toolChoice/parallel/reasoning/maxOutputTokens 的支持、范围或 frozen Tool schema/ref 任一不满足，或 adapter 试图忽略字段 | dispatch fence/provider request=0 并返回对应稳定错误；合法输入生成 immutable option-resolution receipt；Runtime/Mock requested/effective/unsupported 与 fingerprints 完全相同 |
| `BEH-ITEM-03-022` Provider attachment / envelope | closed descriptor、providerModelName、tool/structured output 与 request body 被验证；attach/replay/conflict/detach；wire start/body/end 正常、gap/reorder/duplicate/overflow/finalize-early；raw failure 含 secret/body | canonical request copied/frozen、body digest/size exact；同 object+descriptor 重放为 byte-equivalent receipt；version/fingerprint/object drift 稳定拒绝；detach tombstone 不复活；wire 严格连续且有界，协议违反只产生 terminal `PROTOCOL`；public failure/receipt 不含 raw frame/header/prompt/response/secret |

**允许修改**

- `packages/sdk/src/model/domain/canonical-model.ts` (create_or_modify)
- `packages/sdk/src/model/domain/provider.ts` (create_or_modify)
- `packages/sdk/src/model/ports/provider-adapter.ts` (create_or_modify)
- `packages/sdk/src/model/application/provider-adapter-registry.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-03/provider-contract-v1.json` (create_or_modify)
- `packages/sdk/test/fixtures/item-03/anthropic-stream-v1.jsonl` (create_or_modify)
- `packages/sdk/test/fixtures/item-03/openai-compatible-deepseek-v1.jsonl` (create_or_modify)
- `packages/sdk/test/fixtures/item-03/openai-stream-v1.jsonl` (create_or_modify)
- `packages/sdk/test/item-03/provider-contract.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 无 provider SDK/raw frame public export；不联网；不修改 Host/predecessor/package export；不使用 ACT-002～004 的未实现测试作当前任务验收

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Descriptor contains an extra key or accessor | PROVIDER_INVALID before registry mutation |
| `CASE-02` | Capability arrays are unsorted or duplicated | PROVIDER_CAPABILITY_INVALID with no defaulting |
| `CASE-03` | Same adapter object and descriptor attach twice | Byte-equivalent receipt and one attachment |
| `CASE-04` | Same provider id/version uses a different fingerprint | PROVIDER_VERSION_CONFLICT without replacement |
| `CASE-05` | Different object claims the same exact descriptor | ATTACHMENT_MISMATCH without replacement |
| `CASE-06` | A detached ref is resolved or reattached | Permanent ATTACHMENT_MISMATCH tombstone |
| `CASE-07` | Body arrives before response_start | Terminal PROTOCOL and no body event |
| `CASE-08` | Frame sequence has a gap, duplicate or reorder | Terminal PROTOCOL without sequence repair |
| `CASE-09` | Body frame or partial buffer exceeds the exact limit | Terminal PROTOCOL without truncation |
| `CASE-10` | finalize is called before response_end | Terminal PROTOCOL rather than a partial success |
| `CASE-11` | Caller mutates descriptor, request/frame/state bytes or events after validation | Frozen objects remain byte-equivalent and typed-byte digest drift fails before use |
| `CASE-12` | Unknown error embeds auth, prompt, response and stack | Closed UNKNOWN failure with opaque causeRef only |
| `CASE-13` | Construct binding then closed-validate an exact persisted copy | Ref/digest/descriptor byte-equivalent, all data detached/deep-frozen, zero registry call |
| `CASE-14` | Binding ref/digest/descriptor/extra field drifts, or a restart only restores binding data without reattach | Stable invalid/mismatch before consumer use；binding data never proves attachment availability |

### Definition of Done

- [ ] **DOD-01** Descriptor/canonical validation、fresh canonical bytes、digests与durable binding are closed, deterministic and capability-explicit; typed bytes are copied and tamper-evident without provider-name inference.
- [ ] **DOD-02** Registry attach, replay, conflict, detach and tombstone behavior exactly matches the runtime-bound state machine with no I/O.
- [ ] **DOD-03** Provider port owns initial state and enforces exact wire phase, sequence and resource limits without repair, retry or truncation.
- [ ] **DOD-04** Canonical failures and evidence are bounded and redacted, internal provider types remain non-public and evidence claims stay honest.
- [ ] **DOD-05** Exactly nine outputs pass focused VAL-011 and independent VAL-012; all 18 fixture cases, 12 assertions and eight mutations are accounted for without downstream tests.

### 必跑命令

- **VAL-ITEM-03-011** `corepack pnpm exec vitest run packages/sdk/test/item-03/provider-contract.test.ts` (cwd `.`, timeout 180s, exit 0)

## 8. 失败与恢复

- 开始前：确认前置任务、输入文件和允许修改范围；不满足时停止，不产生产品改动。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 先确认本页顶部 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认前置 Work Order 和本任务声明的输入已完成。
3. 只修改“允许修改”清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
5. 输出改动摘要、命令结果和未决项；通过代码审查后更新任务状态。
