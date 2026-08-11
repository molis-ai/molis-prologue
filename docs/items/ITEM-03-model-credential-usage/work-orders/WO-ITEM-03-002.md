# WO-ITEM-03-002 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-002` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

Apps can use one deterministic OpenAI Chat Completions adapter for text, native Tool calls and structured JSON while credentials, endpoints, network execution and raw provider protocol remain behind the Host boundary.

**本次交付：** Implement the single internal Chat Completions dialect core, the deterministic text/tool/native-structured OpenAI 1.0.0 wrapper, its contract-frozen 24-case matrix and focused regression without network, credential, endpoint or Responses API behavior.

## 2. 必要背景与系统边界

WO-ITEM-03-001 freezes the provider descriptor, canonical request/event language, initial parser state and ordered wire envelope. This first Chat Completions task must also establish one reusable internal dialect core before the compatible wrapper, otherwise a weaker runtime would duplicate SSE/state/error logic and create two drifting protocol owners.

**系统位置：** This Action owns one internal Chat Completions request/SSE/state/error core plus a thin exact OpenAI wrapper. It prepares and parses bytes only; ACT-ITEM-03-004 consumes the accepted core read-only, ACT-ITEM-03-010 orchestrates ModelCall, ITEM-12 owns network dispatch, and ITEM-04 alone persists Operations, events and ResultResources.

**上游已冻结事实**

- WO-ITEM-03-001 is the only direct predecessor and must be accepted before dispatch; its current exact revision is bound in dependencyContract, and it owns ProviderAdapterDescriptor, CanonicalModelRequest/Event/Failure, ProviderWireRequest/Frame, initial state and FX-ITEM-03-001.
- CTR-ITEM-03-001 fixes the generic prepare/consume/finalize/classify seam, copied byte/digest rules, exact refs, state phases and bounded canonical values.
- CTR-ITEM-03-013 and BEH-ITEM-03-023 freeze the OpenAI Chat Completions 1.0.0 descriptor, request mapping, strict SSE state machine, usage/terminal order, status mapping and explicit non-goals.
- D-07 freezes OpenAI as a P0 provider family; it does not authorize a provider SDK dependency, live network call or Responses API behavior.
- FX-ITEM-03-001 is synthetic accepted input with text, finish, final empty-choices usage, DONE and response_end; it is not evidence of real provider connectivity.

**下游消费者**

- WO-ITEM-03-004 directly consumes the non-public shared core to create a conservative compatible wrapper without a second parser.
- WO-ITEM-03-010 directly consumes this adapter with the Anthropic and compatible adapters to implement one ModelCall application service; its current exact revision is bound in dependencyContract.
- ACT-ITEM-03-011 consumes native_required and validated_json results but remains the schema/semantic validation owner after parsing.
- ACT-ITEM-03-012 and ITEM-12 later inject opaque credentials, endpoint policy and transport; they consume ProviderWireRequest but cannot change adapter bytes.
- ACT-ITEM-03-014 projects availability from exact descriptor/capability truth and must not infer support from provider name.
- ITEM-30 consumer migrations depend on stable canonical behavior through the public facade, never on this internal file or raw Chat Completions shapes.

**不做**

- Do not implement fetch, an OpenAI SDK client, endpoint URL, API key/header injection, timeout, cancellation, retry, failover, storage, Operation or event persistence.
- Do not implement OpenAI Responses API, audio, image, file/resource input, remote tools, web search, prompt cache, service tier, store or provider metadata.
- Do not expose arbitrary callbacks or dynamic dialect plugins; the shared config is a closed internal Contract for reviewed built-in wrappers only.
- Do not modify the accepted generic provider port, canonical types, descriptor registry, raw fixture or either design-frozen contract test.
- Do not expose this adapter, raw wire request/frame/state or fixture through a public package entrypoint in this Action.
- Do not claim synthetic tests prove credential safety, network enforcement, live provider compatibility, multimodal support or a production Host.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | OpenAI adapter prepare input fence<br>openai.ts thin wrapper plus openai-chat-completions-core.ts | Closed CanonicalModelRequest with exact resolution, providerModelName, options, Tool definitions and optional resolved structured schema → Validated OpenAI-supported subset or stable pre-dispatch provider error | Pure validation; no Model lookup, Contract lookup, environment, endpoint, credential or network access |
| 3 | Deterministic Chat Completions request mapper<br>packages/sdk/src/model/adapters/openai-chat-completions-core.ts | Validated canonical messages, Tool definitions, options and structured-output receipt → Copied body bytes, exact body digest, fixed route/method/content-type header and initial tamper-evident state | Pure canonical serialization; body is limited to 1048576 bytes and contains no Host-owned auth or endpoint data |
| 4 | Enforced Host transport<br>Future ACT-ITEM-03-012 plus ITEM-12 | Prepared wire request plus opaque credential and enforcement refs → Consecutive response_start/body/response_end frames | Context-only downstream step; this Work Order cannot call it, mock it as secure or produce real network evidence |
| 5 | Response-start classifier<br>packages/sdk/src/model/adapters/openai-chat-completions-core.ts | Sequence-zero status and bounded safe public headers → One started event and streaming state, or one redacted AUTH/TIMEOUT/RATE_LIMIT/INVALID_REQUEST/UNAVAILABLE/PROTOCOL failure | No response body, error message, header secret or retry action crosses the adapter |
| 6 | Strict SSE and UTF-8 state machine<br>packages/sdk/src/model/adapters/openai-chat-completions-core.ts | One consecutive copied body frame and the previous digest-verified state → Next copied state plus ordered bounded text/tool/usage/failure events | Fatal decode and exact LF/CRLF grammar only; malformed input is never repaired, skipped, trimmed or retried |
| 7 | Tool, finish and usage accumulator<br>packages/sdk/src/model/adapters/openai-chat-completions-core.ts | Choice zero deltas, exact Tool indices, final empty-choices usage, finish reason and DONE → Ordered deltas, reported or unknown usage, frozen finish facts and doneSeen state | Tool arguments remain text; no execution/schema validation, zero default, provider metadata or raw response persistence |
| 8 | Response-end and finalize<br>packages/sdk/src/model/adapters/openai-chat-completions-core.ts | Exact next-sequence response_end after DONE, or a previously failed state → One finished event and ended result, or the existing single safe failure | DONE emits usage but not success terminal; early end or DONE-trailing body fails before a successful terminal |

## 4. 技术逻辑

### 模块职责

- **RESP-01** openai-chat-completions-core.ts uniquely owns Chat Completions request, strict stream state and safe classification; openai.ts owns only the exact OpenAI descriptor/config/factory wrapper.
- **RESP-02** openai-adapter-v1.json is the exact contract-frozen 24-case behavior matrix and contains no executable implementation choice.
- **RESP-03** openai-adapter.test.ts is an focused regression that consumes both fixtures and covers all declared case/assertion IDs but is not authoritative by itself.
- **RESP-04** The independent static and runtime contract test files remain immutable, independently compute expected bytes/state/events and jointly prove both the shared core and thin OpenAI wrapper.

### 必须实现的机制

- **MECH-01** The exported descriptor/config equals the exact provider id, semantic version, fingerprint, sorted capability arrays, option ranges and closed OpenAI dialect fields frozen by CTR-ITEM-03-013.
- **MECH-02** prepare maps only validated providerModelName/messages/options and emits fixed route, POST, one content-type header, canonical JSON bytes, a 1048576-byte limit and domain-separated body digest.
- **MECH-03** Message role/part combinations, Tool definitions/history/choice and all option ranges are mapped exactly or rejected before a wire request.
- **MECH-04** Tool and output schemas use the three frozen domain-separated canonical hashes and native_required never degrades to json_object or prompt instructions.
- **MECH-05** Every state object and ordinary array is rebuilt/frozen; typed bytes are copied, digest-covered and revalidated before use so caller mutation becomes one PROTOCOL failure.
- **MECH-06** The stream parser uses fatal UTF-8 and one consistent exact LF or CRLF single-data-line SSE grammar with bounded pending bytes.
- **MECH-07** Only choice zero is accepted and Tool accumulators enforce contiguous indices plus stable call id/name while appending arguments text exactly.
- **MECH-08** Final empty-choices usage is reported exactly; missing usage becomes null/null unknown; DONE emits usage and response_end emits the sole finished event.
- **MECH-09** Refusal/content filter and HTTP statuses map to closed safe failures with bounded decimal retry-after and no raw body/error/header serialization.
- **MECH-10** Every invalid byte, SSE record, response id, choice, Tool delta, finish, usage, DONE or end transition produces at most one terminal failure and never repairs or retries.
- **MECH-11** FX-ITEM-03-018 equals all 24 sorted cases and VAL-013/014/015 run on the same four final output digests.
- **MECH-12** The entire Action is deterministic and side-effect free except for the four explicitly allowed repository outputs; test results remain in the normal test runner output.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unprepared | prepare valid canonical text/tool/structured request | awaiting_response | one exact request<br>initial sequence zero<br>copied digest-covered body<br>no external effect |
| awaiting_response | consume sequence-zero 200 response_start with exact SSE content-type | streaming | one started event<br>next sequence one<br>state digest current |
| awaiting_response | consume non-200 response_start | failed | one safe failed event<br>no body parsing<br>no retry |
| streaming | consume consecutive partial or complete valid SSE body | streaming | pending bytes bounded<br>events ordered<br>state copied and digest-covered |
| streaming | consume accepted finish and optional final usage then DONE | streaming doneSeen | exactly one usage event<br>no success terminal yet<br>no later body accepted |
| streaming doneSeen | consume exact next-sequence response_end | ended | exactly one finished event<br>terminalEventEmitted true<br>final result deterministic |
| awaiting_response or streaming | consume invalid status/header/sequence/bytes/SSE/chunk/Tool/usage/DONE/end | failed | at most one failed event<br>no repair or retry<br>safe failure only |
| failed | caller supplies another frame or finalize | failed | no raw parsing<br>no repeated terminal event<br>same deterministic failed result |

### 禁止替代实现

- **NO-01** Do not use fetch, XMLHttpRequest, an OpenAI SDK, endpoint/base URL, API key, Authorization header or environment variable.
- **NO-02** Do not branch on model name, endpoint brand, payload shape or error text to guess capability or Responses API compatibility.
- **NO-03** Do not use localeCompare, insertion-order serialization, platform newline, trim, lossy UTF-8 replacement or generic JSON.stringify(input) for exact bytes.
- **NO-04** Do not treat Readonly Uint8Array or an outer Object.freeze as byte immutability without copying and digest revalidation.
- **NO-05** Do not drop, clamp, rename or default a requested option, Tool, schema, message part, finish reason or usage count.
- **NO-06** Do not parse streamed Tool arguments into an object or execute/validate a Tool inside this adapter.
- **NO-07** Do not repair, skip, reorder, deduplicate or retry malformed SSE, UTF-8, choice, Tool, usage, DONE or frame sequences.
- **NO-08** Do not serialize Error message/stack/cause, refusal text, raw chunk, header, prompt, response or secret into failure, log, fixture or evidence.
- **NO-09** Do not edit either contract test, the accepted predecessor outputs, Item design, Work Order, package entrypoint or a file outside the exact four-path allowlist.
- **NO-10** Do not claim this synthetic zero-network packet proves live OpenAI connectivity, Host enforcement, credential secrecy, multimodal support or Responses API support.

## 5. Contract

### CTR-ITEM-03-001

- **Surface：** Provider adapter attachment
- **输入 / 输出：** exact provider id + semantic adapter version + capabilities + implementation fingerprint；返回 process-local exact attachment receipt
- **稳定错误：** `PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`、`PROVIDER_CAPABILITY_INVALID`、`ATTACHMENT_MISMATCH`
- **Mock / 消费方：** scripted adapter/stream；composition
- **版本：** adapter protocol `1.0`; implementation exact

### CTR-ITEM-03-013

- **Surface：** internal OpenAI Chat Completions adapter
- **输入 / 输出：** exact canonical request + text/tool/native-structured capability receipt → deterministic route/body/state；strict SSE→canonical delta/usage/terminal + safe status/error mapping
- **稳定错误：** `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|PROTOCOL`
- **Mock / 消费方：** independent static/runtime 验收测试 + scripted frames；ModelCall composition
- **版本：** provider `openai` adapter `1.0.0`；Responses API/多模态须新version

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-03-001` Happy path | 注册 adapter/credential/model，按 exact resolution 流式调用 | ITEM-04 Operation/Attempt 收到有序 canonical events、typed result、usage/resource refs 和冻结 receipt |
| `BEH-ITEM-03-011` Redaction | raw error/frame 含 auth header、prompt、response 或 endpoint secret | public event/error/log 只含 stable code、exact refs、causeRef；fixture 原文不可检索 |
| `BEH-ITEM-03-012` Mock parity | scripted adapter 注入同 frame/race/error | production parser 与 Mock 产生同 event/state/error；Mock 不声称真实 network/secret safety |
| `BEH-ITEM-03-023` OpenAI Chat Completions adapter `1.0.0` | exact text/tool/native-structured request；SSE跨任意frame/UTF-8切分；text/tool/finish/final usage/DONE/end；usage缺失、DONE后body、refusal/content-filter、非200、malformed SSE/JSON/multi-choice/tool drift/early end | body bytes/route/header/digest exact且不含auth/endpoint；delta顺序不变；DONE发reported/unknown usage、end才发唯一finished；refusal→`CONTENT_FILTER`且正文不泄漏；任何路径最多一个terminal；协议异常单一`PROTOCOL`、无repair/retry；Responses API/resource input必须新adapter/version |

**允许修改**

- `packages/sdk/src/model/adapters/openai-chat-completions-core.ts` (create_or_modify)
- `packages/sdk/src/model/adapters/openai.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-03/openai-adapter-v1.json` (create_or_modify)
- `packages/sdk/test/item-03/openai-adapter.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- OpenAI Responses API, multimodal/resource input and any implicit 1.1 compatibility
- Network dispatch, fetch, SDK client, endpoint/base URL, credential/header injection, timeout, retry, failover or persistence
- A second parser in openai.ts, an arbitrary callback/plugin dialect surface, or any public export of the shared core/config
- Changes to CTR-ITEM-03-001/013, BEH-ITEM-03-023, the accepted predecessor outputs, public package entrypoints or any contract test
- Real provider credentials, live smoke, raw provider body/error logging or evidence containing prompt/response text

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | providerModelName is missing, unsafe or inferred from modelRef | PROVIDER_INVALID and zero prepared request |
| `CASE-02` | resource input or invalid role/part combination reaches text-only v1 | PROVIDER_INVALID before body creation |
| `CASE-03` | Tool schema, exact_tool ref, id, name or history drifts | Stable pre-dispatch rejection with no Tool guess |
| `CASE-04` | native structured schema/ref/fingerprint is missing or stale | PROVIDER_CAPABILITY_INVALID and no json_object downgrade |
| `CASE-05` | request canonical body exceeds 1048576 bytes | Pre-dispatch provider error without truncation |
| `CASE-06` | SSE splits at every byte including inside a multibyte character | LF and CRLF variants produce identical ordered canonical events |
| `CASE-07` | caller mutates pending typed bytes between consume calls | State digest mismatch produces one PROTOCOL failure |
| `CASE-08` | SSE has bare CR, mixed newline, multiple data lines, comment or invalid JSON | One PROTOCOL failure with no repair or skipped record |
| `CASE-09` | chunk has multiple/nonzero choices or response id drift | One PROTOCOL failure without choosing a value |
| `CASE-10` | Tool index gaps or call id/name changes across deltas | One PROTOCOL failure and no rewritten Tool call |
| `CASE-11` | final usage is absent or total_tokens disagrees | Absent maps unknown nulls; inconsistent totals fail PROTOCOL |
| `CASE-12` | refusal or content_filter includes raw provider text | One CONTENT_FILTER failure and raw text is absent |
| `CASE-13` | 401, 408, 429, other 4xx or 5xx response_start arrives | Exact closed status code and bounded retry-after with no retry |
| `CASE-14` | response_end arrives before DONE | One PROTOCOL failure and no finished event |
| `CASE-15` | body or trailing payload arrives after DONE before response_end | Usage may remain but success is not emitted; one PROTOCOL terminal results |

### Definition of Done

- [ ] **DOD-01** The exact OpenAI 1.0.0 descriptor and minimal/full request bytes are deterministic, bounded, digest-covered and contain no Host-owned field.
- [ ] **DOD-02** Strict SSE, Tool and state handling is chunk-independent, tamper-evident, bounded and rejects every malformed or drifting protocol case without repair.
- [ ] **DOD-03** Reported and missing usage, finish/DONE/end, refusal/content-filter and HTTP errors produce exact safe ordering with at most one terminal event.
- [ ] **DOD-04** Exactly four outputs—the single shared Chat Completions core, thin OpenAI wrapper, fixture and executor test—and no contract test/design/predecessor/public file change pass all focused, static and runtime evidence on identical bytes.
- [ ] **DOD-05** Evidence remains capability-honest: no network, credential, live provider, multimodal, Responses API or production Host claim is made.

### 必跑命令

- **VAL-ITEM-03-013** `corepack pnpm exec vitest run packages/sdk/test/item-03/openai-adapter.test.ts` (cwd `.`, timeout 180s, exit 0)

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
