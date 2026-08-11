# WO-ITEM-03-003 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-003` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

Apps can call Anthropic through the same canonical ModelCall seam for text, client Tool calls and schema-constrained JSON while credentials, API version, endpoint, network and provider-only features remain behind explicit owners.

**本次交付：** Implement the deterministic text/client-tool/native-structured Anthropic Messages adapter 1.0.0, its contract-frozen 26-case matrix and focused regression without network, credential, endpoint, beta or server-Tool behavior.

## 2. 必要背景与系统边界

The generic provider port is frozen and the OpenAI packet proves one implementation. Anthropic has different required max tokens, top-level system messages, alternating roles, named SSE content blocks, cumulative usage and forward-compatible events; leaving those decisions to an executor would recreate the ambiguity that caused earlier implementation drift.

**系统位置：** This Action is a pure Anthropic Messages protocol adapter between an already validated CanonicalModelRequest and an already ordered ProviderWireFrame stream. It prepares and parses bytes only; ModelCall composition, Host network policy, credential injection, durable events and result validation remain downstream owners.

**上游已冻结事实**

- WO-ITEM-03-001 is the sole direct predecessor and must be accepted before dispatch; it uniquely owns the canonical provider types, prepare/consume/finalize port and complete FX-ITEM-03-002 raw stream.
- CTR-ITEM-03-001 fixes descriptor validation, copied byte/digest rules, exact refs, initial state, strict wire sequence, bounded canonical events and safe failure shape.
- CTR-ITEM-03-014 and BEH-ITEM-03-024 freeze Messages 1.0.0 request bytes, role/Tool mapping, named SSE state machine, bounded unknown-event policy, usage/terminal order and explicit non-goals.
- D-07 includes Anthropic as a P0 provider family but does not authorize a live key, SDK dependency, beta header or server-side Tool behavior.
- FX-ITEM-03-002 is project-owned synthetic protocol input and proves no live connectivity, current model availability or Host enforcement.

**下游消费者**

- WO-ITEM-03-010 directly composes this adapter with the other provider adapters into one ModelCall application service and consumes only the canonical port.
- ACT-ITEM-03-011 performs final syntax/schema/semantic output validation after this adapter emits text; validated_json is not self-certifying.
- ACT-ITEM-03-012 and ITEM-12 later verify the body digest, apply network policy and inject opaque endpoint/version/credential facts without changing adapter bytes.
- ACT-ITEM-03-014 consumes descriptor and model capability truth for availability and must not infer support from the provider name.
- ITEM-30 consumer migration reaches this behavior only through the public Model facade and never imports anthropic.ts or raw SSE types.

**不做**

- Do not implement fetch, an Anthropic SDK client, endpoint, API key, anthropic-version/beta headers, timeout, cancellation, retry, failover, storage or Operation/event persistence.
- Do not implement image, PDF/resource, thinking/signature, citation, server Tool, web search, prompt cache, Files, batch, service tier, speed or fallback-event semantics.
- Do not modify the accepted canonical provider foundation, raw fixture owner, Item design, Work Order, package entrypoint or either design-frozen contract test.
- Do not expose this adapter, raw Messages body/frame/state or fixture through a public package entrypoint.
- Do not claim synthetic tests prove live Anthropic compatibility, credential secrecy, Host enforcement or support for an excluded model-specific capability.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Canonical input gate<br>Accepted CTR-ITEM-03-001 foundation | Model resolution, canonical messages, Tool definitions, structured mode, options and option-resolution receipt → Closed copied CanonicalModelRequest | No provider field, network, secret or model-name heuristic is introduced |
| 3 | Anthropic request mapping<br>packages/sdk/src/model/adapters/anthropic.ts | Validated canonical request with required maxOutputTokens → Exact route, one public header, canonical Messages body bytes, body digest and initial state | Pure bytes only; endpoint, version and credential remain Host-owned |
| 4 | Host dispatch boundary<br>Future ACT-ITEM-03-012 and ITEM-12 | Digest-covered ProviderWireRequest plus opaque policy and credential facts → Ordered ProviderWireFrame stream | Not executed or simulated as real network by this Action |
| 5 | Wire and named-SSE gate<br>anthropic.ts consume | Continuous response_start/body/response_end frames → Fatal UTF-8 exact named SSE records or one safe PROTOCOL failure | No repair, skip, reorder, retry or raw record persistence |
| 6 | Content block state machine<br>anthropic.ts consume | message/content/ping/unknown/message-delta/stop events → Ordered canonical started/text/tool/usage/terminal events and tamper-evident state | Unknown top-level events are only bounded ignored metadata; unknown content is never guessed |
| 7 | Tool JSON boundary<br>anthropic.ts strict JSON tokenizer | Historical argumentsText or streamed partial_json → Historical plain object request value or original canonical Tool argument deltas | No Tool execution, schema repair, default or side effect |
| 8 | Terminal and result<br>anthropic.ts consume/finalize | Stable stop reason, cumulative usage, message_stop and exact response_end, or safe failure → One finished/failed terminal and deterministic result fingerprint | message_stop reports usage; success is not visible until response_end |

## 4. 技术逻辑

### 模块职责

- **RESP-01** anthropic.ts is the only production owner in this Action and uniquely owns Messages 1.0.0 descriptor, request mapping, strict stream state and safe classification.
- **RESP-02** anthropic-adapter-v1.json is the exact contract-frozen 26-case behavior matrix and contains no executable implementation authority.
- **RESP-03** anthropic-adapter.test.ts is an focused regression consuming both fixtures and all case/assertion IDs, but it is not authoritative by itself.
- **RESP-04** Both frozen contract tests remain immutable and independently compute packet, fixture, byte, state, event and failure expectations.

### 必须实现的机制

- **MECH-01** The descriptor equals the exact Anthropic id, semantic version, fingerprint, sorted capabilities, option ranges and exclusions frozen by CTR-ITEM-03-014.
- **MECH-02** prepare requires explicit maxOutputTokens and emits fixed route, POST, one content-type header, canonical JSON bytes, size limit and domain-separated body digest.
- **MECH-03** Leading system, alternating user/assistant, grouped Tool results, historical Tool calls and final user position are mapped exactly or rejected before request creation.
- **MECH-04** Tool/schema fingerprints, tool_choice/parallel mapping, option conflicts and native/validated output_config are verified without clamp, default or downgrade.
- **MECH-05** Historical and streamed Tool JSON use a bounded duplicate-key detecting strict tokenizer; historical root must be object while stream text remains byte-for-byte canonical deltas.
- **MECH-06** Every ordinary object/array state is rebuilt and frozen; typed bytes are copied, digest-covered and revalidated before use.
- **MECH-07** The parser uses fatal UTF-8 and one consistent LF or CRLF exact two-line named-SSE grammar with event/data type equality.
- **MECH-08** Content blocks enforce contiguous indices, one open block, closed text/tool kinds, stable Tool id/name and bounded partial JSON.
- **MECH-09** Ping is exact-noop and unknown top-level events are ignored only under the bounded matching-name JSON rule and enter ignoredEventDigest.
- **MECH-10** Cumulative output usage never decreases; stop reason/sequence is stable; message_stop emits reported usage and response_end emits the sole successful terminal.
- **MECH-11** Refusal, stream error and HTTP statuses map to closed safe failures with bounded decimal retry-after and no raw text serialization.
- **MECH-12** Every invalid status, byte, SSE record, block, Tool JSON, usage, stop or end transition emits at most one failure and never repairs or retries.
- **MECH-13** FX-ITEM-03-019 equals all 26 sorted cases and VAL-016/017/018 bind the same three final output digests.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unprepared | prepare valid canonical text/client-Tool/structured request with explicit max tokens | awaiting_response | one exact request<br>initial wire sequence zero<br>copied digest-covered body<br>no external effect |
| awaiting_response | consume sequence-zero 200 response_start with exact SSE content type | streaming before_message | one started event<br>next sequence one<br>state digest current |
| awaiting_response | consume non-200 response_start | failed | one safe failed event<br>no body parsing<br>no retry |
| streaming before_message | consume exact message_start | streaming between_blocks | message id/model exact<br>input usage frozen<br>no open block |
| streaming between_blocks | consume contiguous content block start/deltas/stop with optional ping/bounded unknown top-level event | streaming between_blocks | at most one open block<br>events ordered<br>unknown metadata bounded and digest-covered |
| streaming between_blocks | consume stable message_delta then exact message_stop | streaming messageStopSeen | reported usage emitted once<br>finish reason frozen<br>no success terminal yet |
| streaming messageStopSeen | consume exact next-sequence response_end | ended | exactly one finished event<br>terminalEventEmitted true<br>result deterministic |
| awaiting_response or streaming | consume invalid status/sequence/state/bytes/SSE/block/Tool/usage/stop/end | failed | at most one failed event<br>no repair or retry<br>safe failure only |

### 禁止替代实现

- **NO-01** Do not use fetch, XMLHttpRequest, Anthropic SDK, endpoint, API key, API version/beta header, environment variable or arbitrary header.
- **NO-02** Do not branch on model name, endpoint, current documentation or payload shape to guess model capability, beta behavior or a newer adapter version.
- **NO-03** Do not use localeCompare, insertion-order serialization, platform newline, trim, lossy UTF-8 or generic serialization of unvalidated input/error.
- **NO-04** Do not treat Readonly typed bytes or Object.freeze of an outer state as runtime immutability without copy and digest verification.
- **NO-05** Do not omit, clamp, rename, merge or default max tokens, roles, Tool fields, options, schemas, usage or stop reasons.
- **NO-06** Do not execute a Tool, validate it against the application Tool schema, convert streamed arguments to an executable object or synthesize missing properties.
- **NO-07** Do not ignore unknown content blocks/deltas or repair, skip, reorder, deduplicate or replay malformed frames/SSE/state.
- **NO-08** Do not serialize Error message/stack/cause, refusal text, raw SSE/body/header, prompt, Tool arguments, response or secret into failure/log/fixture/evidence.
- **NO-09** Do not edit either contract test, accepted predecessor outputs, Item design, Work Order, package entrypoint or anything outside the exact three-path allowlist.
- **NO-10** Do not claim this zero-network packet proves live Anthropic connectivity, Host enforcement, model availability, multimodal, thinking, citation or server-Tool support.

## 5. Contract

### CTR-ITEM-03-001

- **Surface：** Provider adapter attachment
- **输入 / 输出：** exact provider id + semantic adapter version + capabilities + implementation fingerprint；返回 process-local exact attachment receipt
- **稳定错误：** `PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`、`PROVIDER_CAPABILITY_INVALID`、`ATTACHMENT_MISMATCH`
- **Mock / 消费方：** scripted adapter/stream；composition
- **版本：** adapter protocol `1.0`; implementation exact

### CTR-ITEM-03-014

- **Surface：** internal Anthropic Messages adapter
- **输入 / 输出：** exact canonical text/client-tool/native-structured request + required max tokens → deterministic route/body/state；strict named SSE/content-block/cumulative usage/terminal + bounded unknown-event/error mapping
- **稳定错误：** `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|PROTOCOL|UNKNOWN`
- **Mock / 消费方：** independent static/runtime 验收测试 + scripted frames；ModelCall composition
- **版本：** provider `anthropic` adapter `1.0.0`；thinking/server Tool/resource须新version

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-03-001` Happy path | 注册 adapter/credential/model，按 exact resolution 流式调用 | ITEM-04 Operation/Attempt 收到有序 canonical events、typed result、usage/resource refs 和冻结 receipt |
| `BEH-ITEM-03-011` Redaction | raw error/frame 含 auth header、prompt、response 或 endpoint secret | public event/error/log 只含 stable code、exact refs、causeRef；fixture 原文不可检索 |
| `BEH-ITEM-03-012` Mock parity | scripted adapter 注入同 frame/race/error | production parser 与 Mock 产生同 event/state/error；Mock 不声称真实 network/secret safety |
| `BEH-ITEM-03-024` Anthropic Messages adapter `1.0.0` | exact text/client-tool/native-structured request；system前缀/角色交替/Tool结果合组；named SSE跨任意frame/UTF-8切分；text/tool/ping/unknown顶层event/cumulative usage/message stop/end；refusal/error/非200、malformed event/block/JSON/state/early end | max_tokens与body bytes/route/header/digest exact且不含key/version/endpoint；Tool partial JSON原样发delta且block stop验证object；有界matching unknown event忽略并digest，其余未知语义fail closed；message_stop发reported usage、response_end才发唯一finished；refusal发usage后`CONTENT_FILTER`；任何路径最多一个terminal、无repair/retry；thinking/citation/server Tool/resource input必须新version |

**允许修改**

- `packages/sdk/src/model/adapters/anthropic.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-03/anthropic-adapter-v1.json` (create_or_modify)
- `packages/sdk/test/item-03/anthropic-adapter.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- Anthropic image/PDF/resource input, thinking, citations, server Tools, web search, prompt cache, fallback event semantics, beta headers and any implicit later-version compatibility
- Network dispatch, fetch, Anthropic SDK client, endpoint, API key, anthropic-version/header injection, timeout, retry, failover or persistence
- Changes to CTR-ITEM-03-001/014, BEH-ITEM-03-024, the accepted predecessor outputs, public package entrypoints or either contract test
- Real provider credentials, live smoke, raw provider body/error/refusal logging or evidence containing prompt/response/Tool argument text

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | maxOutputTokens is absent, zero, unsafe or inferred | PROVIDER_CAPABILITY_INVALID and zero prepared request |
| `CASE-02` | temperature and topP coexist or any unsupported option is requested | Stable capability rejection without dropping a field |
| `CASE-03` | system appears after user, roles do not alternate or final mapped role is assistant | PROVIDER_INVALID before body creation |
| `CASE-04` | resource input, unmatched Tool result, duplicate call id or historical Tool JSON is duplicate-key/nonobject | PROVIDER_INVALID with no Provider request |
| `CASE-05` | Tool or output schema/ref/fingerprint drifts | PROVIDER_CAPABILITY_INVALID with no prompt/Tool downgrade |
| `CASE-06` | SSE splits at every byte including inside multibyte text | LF and CRLF produce identical ordered events/state/result |
| `CASE-07` | caller mutates pending typed bytes or state fields between consume calls | One PROTOCOL failure before parsing tampered data |
| `CASE-08` | event name/data type mismatch, bare CR, mixed newline, extra line or invalid JSON | One PROTOCOL failure without trim/repair/skip |
| `CASE-09` | ping or a bounded matching new top-level event appears | No canonical output; unknown count/digest advances deterministically |
| `CASE-10` | unknown block/delta, content index gap or Tool id/name drift appears | One PROTOCOL failure; no forward-compatibility escape |
| `CASE-11` | streamed Tool partial JSON has duplicate keys, trailing token or nonobject root | Prior text deltas remain historical but one PROTOCOL terminal results |
| `CASE-12` | message_delta output token count decreases or stop reason changes | One PROTOCOL failure and no rewritten usage |
| `CASE-13` | refusal includes raw provider explanation | Reported usage then one CONTENT_FILTER failure; raw text absent from failure/evidence |
| `CASE-14` | stream error or 401/408/429/422/529 status includes raw message/header/body | Exact safe failure/retry metadata with no retry or raw copy |
| `CASE-15` | response_end arrives before message_stop | One PROTOCOL failure and no finished event |
| `CASE-16` | body arrives after message_stop before response_end | Usage may remain but success is not emitted; one PROTOCOL terminal results |

### Definition of Done

- [ ] **DOD-01** The exact Anthropic descriptor and minimal/full request bytes are deterministic, bounded, digest-covered and contain no Host-owned field.
- [ ] **DOD-02** Named SSE, content blocks, Tool JSON and state are chunk-independent, tamper-evident, bounded and reject malformed or unknown content without repair.
- [ ] **DOD-03** Cumulative usage, finish/message-stop/end, refusal, stream error and HTTP failures produce exact safe ordering with at most one terminal.
- [ ] **DOD-04** Exactly three outputs and no contract test/design/predecessor/public file change pass focused, static and runtime evidence on identical final bytes.
- [ ] **DOD-05** Evidence remains capability-honest and makes no live network, credential, model availability, multimodal, thinking, citation, server-Tool or production Host claim.

### 必跑命令

- **VAL-ITEM-03-016** `corepack pnpm exec vitest run packages/sdk/test/item-03/anthropic-adapter.test.ts` (cwd `.`, timeout 180s, exit 0)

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
