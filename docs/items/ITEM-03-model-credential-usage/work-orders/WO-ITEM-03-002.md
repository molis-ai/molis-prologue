# WO-ITEM-03-002 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-002` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |

**实现验收：** 本任务为 `ready / done`。四文件实现与独立交叉复审已完成；复审补齐 non-none Tool choice 无 Tool 定义时的 fail-closed、shared core 仅接受两组完整 dialect tuple，以及 compatible reasoning/HTTP/SSE 分支闭合。最终 focused 26/26、exact strict TypeScript 与 scoped diff-check 均通过；Adeptify 分类为 greenfield，未复制源码且无需 VENDOR 登记，未决项为无。

**执行输入：** 执行者只读 accepted `provider.ts`、`canonical-model.ts`、`provider-adapter.ts`、更正后的 `openai-stream-v1.jsonl`、`sha256.ts`、本页及四个 allowlist 目标；不计算 source SHA，不增加 checksum/evidence/full-tree 门。`WO-ITEM-03-003` 与本任务 allowlist 不重叠，可并行。

## 1. 功能与目标

Apps can use one deterministic OpenAI Chat Completions adapter for text, native Tool calls and structured JSON while credentials, endpoints, network execution and raw provider protocol remain behind the Host boundary.

**本次交付：** Implement the single internal Chat Completions dialect core, the deterministic text/tool/native-structured OpenAI 1.0.0 wrapper, its contract-frozen 24-case matrix and focused regression without network, credential, endpoint or Responses API behavior.

## 2. 必要背景与系统边界

WO-ITEM-03-001 freezes the provider descriptor, canonical request/event language, initial parser state and ordered wire envelope. This first Chat Completions task must also establish one reusable internal dialect core before the compatible wrapper, otherwise a weaker runtime would duplicate SSE/state/error logic and create two drifting protocol owners.

**系统位置：** This Action owns one internal Chat Completions request/SSE/state/error core plus a thin exact OpenAI wrapper. It prepares and parses bytes only; ACT-ITEM-03-004 consumes the accepted core read-only, ACT-ITEM-03-010 orchestrates ModelCall, ITEM-12 owns network dispatch, and ITEM-04 alone persists Operations, events and ResultResources.

**上游已冻结事实**

- WO-ITEM-03-001 is the only direct predecessor and owns ProviderAdapterDescriptor, ProviderMessage, CanonicalModelRequest/Event/Failure, ProviderWireRequest/Frame, initial state and the FX-ITEM-03-001 source/header; its current payload must receive the page-top accepted correction before execution.
- CTR-ITEM-03-001 fixes the generic prepare/consume/finalize/classify seam, copied byte/digest rules, exact refs, state phases and bounded canonical values.
- CTR-ITEM-03-013 and BEH-ITEM-03-023 freeze the OpenAI Chat Completions 1.0.0 descriptor, request mapping, strict SSE state machine, usage/terminal order, status mapping and explicit non-goals.
- D-07 freezes OpenAI as a P0 provider family; it does not authorize a provider SDK dependency, live network call or Responses API behavior.
- FX-ITEM-03-001 is intended to be synthetic text → finish → final empty-choices usage → DONE → end input and never live-connectivity evidence; the current source does not yet meet that semantic sequence, which is the sole page-top blocker.

**下游消费者**

- WO-ITEM-03-004 directly consumes the non-public shared core to create a conservative compatible wrapper without a second parser.
- WO-ITEM-03-010 directly consumes this adapter with the Anthropic and compatible adapters to implement one ModelCall application service.
- ACT-ITEM-03-011 consumes native_required and validated_json results but remains the schema/semantic validation owner after parsing.
- ACT-ITEM-03-012 and ITEM-12 later inject opaque credentials, endpoint policy and transport; they consume ProviderWireRequest but cannot change adapter bytes.
- ACT-ITEM-03-014 projects availability from exact descriptor/capability truth and must not infer support from provider name.
- ITEM-30 consumer migrations depend on stable canonical behavior through the public facade, never on this internal file or raw Chat Completions shapes.

**不做**

- Do not implement fetch, an OpenAI SDK client, endpoint URL, API key/header injection, timeout, cancellation, retry, failover, storage, Operation or event persistence.
- Do not implement OpenAI Responses API, audio, image, file/resource input, remote tools, web search, prompt cache, service tier, store or provider metadata.
- Do not expose arbitrary callbacks or dynamic dialect plugins; the shared config is a closed internal Contract for reviewed built-in wrappers only.
- Do not modify the accepted generic provider port, canonical types, descriptor registry or raw fixture.
- Do not expose this adapter, raw wire request/frame/state or fixture through a public package entrypoint in this Action.
- Do not claim synthetic tests prove credential safety, network enforcement, live provider compatibility, multimodal support or a production Host.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | OpenAI adapter prepare input fence<br>openai.ts thin wrapper plus openai-chat-completions-core.ts | Closed CanonicalModelRequest with copied providerModelName, ProviderMessage values, options, Tool definitions and optional compiled structured schema → Validated OpenAI-supported subset or stable pre-dispatch provider error | Pure validation; no second message type, Model lookup, Contract lookup, environment, endpoint, credential or network access |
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
- **RESP-04** The only independent execution gates are the focused fixture regression, exact-source strict TypeScript command and four-file scoped whitespace command in section 7.

### 必须实现的机制

- **MECH-01** The exported descriptor/config equals the exact provider id, semantic version, fingerprint, sorted capability arrays, option ranges and closed OpenAI dialect fields frozen by CTR-ITEM-03-013.
- **MECH-02** prepare maps only validated providerModelName/messages/options and emits fixed route, POST, one content-type header, canonical JSON bytes, a 1048576-byte limit and domain-separated body digest.
- **MECH-03** Message role/part combinations, Tool definitions/history/choice and all option ranges are mapped exactly or rejected before a wire request.
- **MECH-04** Tool/output schemas use accepted ITEM-05 compiled envelopes: wire maps only `compiled.schema`, request/state/result association uses `compiled.schemaFingerprint`, no `prologue-model-*-schema-v1` second fingerprint is computed, and native_required never degrades to json_object or prompt instructions.
- **MECH-05** Every state object and ordinary array is rebuilt/frozen; typed bytes are copied, digest-covered and revalidated before use so caller mutation becomes one PROTOCOL failure.
- **MECH-06** The stream parser uses fatal UTF-8 and one consistent exact LF or CRLF single-data-line SSE grammar with bounded pending bytes.
- **MECH-07** Only choice zero is accepted and Tool accumulators enforce contiguous indices plus stable call id/name while appending arguments text exactly.
- **MECH-08** Final empty-choices usage is reported exactly; missing usage becomes null/null unknown; DONE emits usage and response_end emits the sole finished event.
- **MECH-09** Refusal/content filter and HTTP statuses map to closed safe failures with bounded decimal retry-after and no raw body/error/header serialization.
- **MECH-10** Every invalid byte, SSE record, response id, choice, Tool delta, finish, usage, DONE or end transition produces at most one terminal failure and never repairs or retries.
- **MECH-11** FX-ITEM-03-018 equals all 24 sorted cases; VAL-013 focused regression, strict TypeScript and scoped whitespace all pass against the same four final outputs.
- **MECH-12** The entire Action is deterministic and side-effect free except for the four explicitly allowed repository outputs; test results remain in the normal test runner output.

### Exact module exports, descriptor 与 legal dialect config

`openai.ts` 的runtime value exports 只能是 `OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR` 与 `createOpenAIChatCompletionsAdapter`；config 必须是 module-private frozen value。`openai-chat-completions-core.ts` 的runtime value export只能是 `createOpenAIChatCompletionsDialectAdapter`，type-only exports为Contract已声明的 `OpenAIChatToolAccumulator`、`OpenAIChatStreamState`、`OpenAIChatCompletionsDialectConfig`；它们均不得从 package entrypoint re-export。OpenAI descriptor exact 为：

```ts
{
  protocolVersion: 1,
  providerId: "openai",
  semanticVersion: "1.0.0",
  implementationFingerprint: "sha256:bfb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39",
  capabilities: {
    input: ["text"],
    streaming: true,
    toolCalls: true,
    nativeStructuredOutput: true,
    reasoningMetadata: false,
    options: {
      temperature: { min: 0, max: 2 },
      topP: { min: 0, max: 1 },
      stopSequences: { maxItems: 4, maxUtf8BytesPerItem: 1024 },
      seed: true,
      toolChoice: ["auto", "exact_tool", "none", "required"],
      parallelToolCalls: true,
      reasoningEfforts: ["high", "low", "medium", "minimal", "xhigh"],
    },
  },
}
```

其 accepted descriptor digest 为 `sha256:9742011a234bc1cefd29d3fda1277301fe362b41d264c47b160cc0dcc33a872a`，adapter ref 为 `{kind:"provider-adapter",id:"provider-adapter:2143bc5f6087e03da7c188647604ae2148af17f99ca2b3af61938a5f9b367e09",revision:1}`。wrapper 使用的 exact config 是：

```ts
{
  schemaVersion: 1,
  dialectId: "openai-chat-completions-v1",
  descriptor: OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
  routeKey: "openai.chat-completions.v1",
  messageContentMode: "typed_text_parts",
  maxOutputTokensField: "max_completion_tokens",
  toolDefinitionStrict: true,
  structuredOutputMode: "json_schema_and_json_object",
  reasoningDeltaField: null,
  insufficientSystemResourceFailure: false,
}
```

shared factory 只接受以下两个**完整 tuple**，不得接受字段的任意笛卡尔积。第二行只是 ACT-004 的 future consumer contract；本任务不得创建 compatible wrapper或其 fixture。

| dialectId | descriptor exact | routeKey | messageContentMode | maxOutputTokensField | toolDefinitionStrict | structuredOutputMode | reasoningDeltaField | insufficientSystemResourceFailure |
|---|---|---|---|---|---:|---|---|---:|
| `openai-chat-completions-v1` | 上述 OpenAI descriptor | `openai.chat-completions.v1` | `typed_text_parts` | `max_completion_tokens` | `true` | `json_schema_and_json_object` | `null` | `false` |
| `openai-compatible-chat-completions-v1` | `providerId="openai-compatible"`、`semanticVersion="1.0.0"`、fingerprint=`sha256:14a45b48c0f0607d4de0fd84c5071e7c5f15fb823b7fa49b31deb7f9b845c48f`；capabilities exact 为 text/stream/tool、nativeStructuredOutput=`false`、reasoningMetadata=`true`、temperature `0..2`、topP `0..1`、stop `4/1024`、seed=`false`、同一 sorted toolChoice、parallel=`false`、reasoningEfforts=`[]` | `openai-compatible.chat-completions.v1` | `concatenated_text` | `max_tokens` | `false` | `json_object_only` | `reasoning_content` | `true` |

config 必须 closed-parse：own keys exact 为 declaration 中九项，拒绝 missing/extra/symbol/inherited/accessor/class/explicit `undefined`；descriptor 必须 canonical-byte equal 对应行。shape 非法为 `PROVIDER_INVALID`，字段均合法但 tuple/descriptor capability 交叉错配为 `PROVIDER_CAPABILITY_INVALID`。返回 config detached/deep-frozen。`configDigest = sha256(UTF8("prologue-openai-chat-dialect-config-v1\0") || canonicalConfigJsonBytes)`；config projection 键序按上述九项，嵌套 descriptor 使用 accepted descriptor canonical projection，无 whitespace/newline。`configDigest` 必须进入每个 state digest 与 result fingerprint，不能在 prepare 后重新读取 caller config。

### Exact request mapping 与 byte oracle

body top-level own keys闭集为 `max_completion_tokens|messages|model|n|parallel_tool_calls|reasoning_effort|response_format|seed|stop|stream|stream_options|temperature|tool_choice|tools|top_p`；required exact 为 `messages,model,n,stream,stream_options`。所有 object key 用 UTF-16 code-unit 升序，array 保持输入语义顺序，primitive 使用 ECMAScript JSON lexical form；无 BOM/whitespace/newline。

- minimal seed：`providerModelName="gpt-test"`，一条 user text `"hi"`，无 Tool/schema/options。expected body UTF-8 literal 是 `{"messages":[{"content":[{"text":"hi","type":"text"}],"role":"user"}],"model":"gpt-test","n":1,"stream":true,"stream_options":{"include_usage":true}}`，长度 `149`，bodyDigest=`sha256:493d9d009a11bba3f5cc6e22bcbf9f8f856e1fbc19e2b6d579c9934494ddb7d1`。
- full-options seed 在 minimal seed 上 exact 加 `maxOutputTokens=7,parallelToolCalls=false,reasoningEffort="low",seed=42,stopSequences=["END"],temperature=0.25,toolChoice={kind:"none"},topP=0.9`。expected body literal 是 `{"max_completion_tokens":7,"messages":[{"content":[{"text":"hi","type":"text"}],"role":"user"}],"model":"gpt-test","n":1,"parallel_tool_calls":false,"reasoning_effort":"low","seed":42,"stop":["END"],"stream":true,"stream_options":{"include_usage":true},"temperature":0.25,"tool_choice":"none","top_p":0.9}`，长度 `305`，bodyDigest=`sha256:2f1ff4debaa23ece6556244bb1fd430d261f903fc3339f136b9627fd12b57c05`。
- typed message object own keys：system/user 为 `content,role`，其中 content 是保持 part 顺序的 `{text,type:"text"}` array；assistant 为 `content,role,tool_calls`，无 text 时 `content=null`；tool 为 `content,role,tool_call_id`。Tool call own keys `function,id,type`，function own keys `arguments,name`，type exact `function`。
- Tool definition own keys `function,type`；function own keys `description,name,parameters,strict`，strict exact `true`。auto/none/required 映射同名 string；exact_tool 映射 `{function:{name},type:"function"}`。schema 只取 `inputSchema.schema`，association 只保留其 accepted `schemaFingerprint`。
- native output 的 response_format own keys `json_schema,type`；json_schema own keys `name,schema,strict`。schema name preimage 对 exact Contract ref 使用同一 code-unit canonical JSON；例如 `{kind:"contract",id:"contract:test-output",revision:1}` 的 canonical JSON 为 `{"id":"contract:test-output","kind":"contract","revision":1}`，name exact 为 `schema_293bc382142c65322d5df1ca054f8709f`。validated_json exact 为 `{type:"json_object"}`。
- 任一 explicit option 必须同时在 descriptor 与 frozen Model/option receipt 中允许；descriptor range 之外、stop 超 `4/1024`、exact Tool 非唯一、non-none choice 无 Tool、resource/role/history/schema drift或 body 超限都在返回 `PreparedProviderCall` 前抛 stable error，`wireRequestCount=0`。

### Exact raw Chat Completions grammar

每个非 `[DONE]` SSE data JSON 必须是 ordinary closed object。regular chunk top-level own keys只能来自 `choices,created,id,model,object,system_fingerprint,usage`，`choices`必需；ignored metadata 若存在，`created`为non-negative safe integer，`object="chat.completion.chunk"`，`model` exact 等于 prepared providerModelName，`system_fingerprint`为null或1..128 safe ASCII。`id`为1..128 safe ASCII；首次出现后所有后续出现值必须相等，缺省不生成或清空 identity。

- semantic chunk 的 `choices` exact length 为1；choice own keys只能来自 `delta,finish_reason,index,logprobs`，required为前三项，`index=0`，`logprobs`只能缺省或null。`finish_reason`为null或 `stop|length|tool_calls|content_filter`。非null finish要求delta为空object；finish后不再接受semantic delta。
- delta own keys只能来自 `content,function_call,refusal,role,tool_calls`。`function_call`出现即PROTOCOL；`role`若出现只能为`assistant`；content/refusal各为null或well-formed string，Tool array最多128项。non-null refusal在同record任何text/Tool发出前直接产生唯一CONTENT_FILTER failure，refusal正文不进入event/digest以外输出。
- Tool delta own keys只能来自 `function,id,index,type`，index为`0..127`。某index首次出现必须恰好给safe id、`type="function"`与function.name，可附arguments；后续只可给同id/type/name或省略它们并追加arguments。function own keys只能是 `arguments,name`，每条至少出现一项；index必须从0连续，id/name drift或累计arguments超262144 bytes为PROTOCOL。
- final usage chunk 若存在，必须 `choices=[]` 且有usage；usage own keys只能来自 `completion_tokens,completion_tokens_details,prompt_tokens,total_tokens`，OpenAI tuple 禁止 `completion_tokens_details`，required为前述input/output两项，total optional且必须相等。usage不得出现在non-empty choices；只能出现一次且在stable finish之后、DONE之前。整个final usage chunk缺失是合法unknown-usage路径，不是0。
- `[DONE]` 要求finish已冻结；它发唯一reported或unknown usage并设置doneSeen，不发success terminal。DONE缺finish、重复DONE、DONE后body/trailing record均PROTOCOL。exact next response_end才发唯一finished。
- response_start/SSE/content-type/newline/UTF-8/retry-after规则保持 MECH-06～10；LF与CRLF均可但一条stream不能混用。所有fatal parser failure先生成closed failure，再丢弃raw bytes；failed/cancelled/ended state的late frame events=`[]`。cancel/finalize严格复用 accepted Port：cancel-first只发一次cancelled，finish-first时cancel no-op，early finalize返回deterministic failed(PROTOCOL)。

更正后的 FX-ITEM-03-001 success body records exact 为：`data: {"choices":[{"delta":{"content":"hi"},"finish_reason":null,"index":0}]}\n\n` → `data: {"choices":[{"delta":{},"finish_reason":"stop","index":0}]}\n\n` → `data: {"choices":[],"usage":{"completion_tokens":1,"prompt_tokens":3,"total_tokens":4}}\n\n` → `data: [DONE]\n\n`；frame sequence 依次为 start `0`、四个body `1..4`、end `5`。它产生 `started,text_delta("hi"),usage(3/1/reported),finished(stop)`。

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
- **NO-09** Do not edit the accepted predecessor outputs, Item design, Work Order, package entrypoint or a file outside the exact four-path allowlist.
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
- **Mock / 消费方：** focused fixture regression + strict TypeScript/scoped whitespace；scripted frames、ModelCall composition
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
- Changes to CTR-ITEM-03-001/013, BEH-ITEM-03-023, the accepted predecessor outputs or public package entrypoints
- Real provider credentials, live smoke, raw provider body/error logging or evidence containing prompt/response text

## 7. 验收

### 验收案例

`openai-adapter-v1.json` root own keys exact 为 `header,cases`。header literal 必须是：

```json
{
  "kind": "adapter_contract_fixture",
  "schemaVersion": 1,
  "fixtureId": "FX-ITEM-03-018",
  "protocol": "openai-chat-completions-v1",
  "rawFixtureHeader": {
    "kind": "fixture",
    "schemaVersion": 1,
    "fixtureId": "FX-ITEM-03-001",
    "protocol": "openai-chat-completions-v1",
    "metadata": { "brandHint": null }
  },
  "networkDispatchCount": 0
}
```

`cases` 必须按 caseId code-unit 升序且恰好 24 项。每项 own keys exact 为 `caseId,kind,assertionIds,mutantIds,input,expected`；`assertionIds`/`mutantIds` 严格升序且无重复，`input` 是 closed JSON value，禁止 `$ref`/patch/default/merge DSL。`expected` own keys exact 为 `base,mutants`；`base` own keys exact 为 `wireRequestCount,networkDispatchCount,terminalEventCount,result`；`mutants` 是ordinary object，own keys 必须与 `mutantIds` 完全相等且code-unit升序，每个value也使用同一四键expected shape。network 在base/mutant中始终 `0`；下表count是base literal，每个mutant的count/result必须按mutant registry的exact变体单独写入fixture，不得继承或默认。digest/body/event/failure expected 必须是fixture literal或由本页明确preimage在test中独立计算，不得从candidate output回填。

| Case ID / kind | Assertion IDs | Mutant IDs | 输入与 exact oracle | base count `wire/network/terminal` |
|---|---|---|---|---|
| `OAI-CASE-001` / `descriptor-config-exact` | `OAI-ASSERT-001` | `OAI-MUT-001`,`OAI-MUT-002`,`OAI-MUT-003`,`OAI-MUT-004` | descriptor/config/digest/ref/module exports exact；任一fingerprint/capability order/extra key/cross-tuple 稳定拒绝 | `0/0/0` |
| `OAI-CASE-002` / `request-minimal-bytes` | `OAI-ASSERT-002`,`OAI-ASSERT-003` | `OAI-MUT-005`,`OAI-MUT-006` | 第4节 minimal literal、149 bytes、exact digest/route/header；无Host field | `1/0/0` |
| `OAI-CASE-003` / `request-full-options-bytes` | `OAI-ASSERT-002`,`OAI-ASSERT-004` | `OAI-MUT-007` | 第4节 full-options literal、305 bytes与exact digest；不丢字段、不改名/clamp | `1/0/0` |
| `OAI-CASE-004` / `request-tool-history-choice` | `OAI-ASSERT-005` | `OAI-MUT-008`,`OAI-MUT-009` | typed text、assistant historical tool_call、tool result、strict Tool definition与exact_tool bytes exact；只用compiled.schema/fingerprint | `1/0/0` |
| `OAI-CASE-005` / `request-native-structured` | `OAI-ASSERT-006` | `OAI-MUT-010`,`OAI-MUT-011` | native `json_schema`、strict/name hash/schema exact；无第二schema fingerprint | `1/0/0` |
| `OAI-CASE-006` / `request-validated-json` | `OAI-ASSERT-006` | `OAI-MUT-012` | body only `response_format={type:"json_object"}`；保留accepted schema association供下游验证 | `1/0/0` |
| `OAI-CASE-007` / `request-provider-model-invalid` | `OAI-ASSERT-007` | `OAI-MUT-013` | missing/unsafe/inferred providerModelName → `PROVIDER_INVALID` | `0/0/0` |
| `OAI-CASE-008` / `request-resource-role-invalid` | `OAI-ASSERT-007` | `OAI-MUT-014` | resource/resource-only result/role-part mismatch → `PROVIDER_INVALID` | `0/0/0` |
| `OAI-CASE-009` / `request-tool-schema-choice-invalid` | `OAI-ASSERT-005`,`OAI-ASSERT-007` | `OAI-MUT-015`,`OAI-MUT-016` | duplicate/ref/name/history/schema envelope/exact_tool drift → stable pre-dispatch error | `0/0/0` |
| `OAI-CASE-010` / `request-native-schema-invalid` | `OAI-ASSERT-006`,`OAI-ASSERT-007` | `OAI-MUT-017` | native compiled envelope/ref/capability drift → `PROVIDER_CAPABILITY_INVALID`；无downgrade | `0/0/0` |
| `OAI-CASE-011` / `request-body-overflow` | `OAI-ASSERT-002`,`OAI-ASSERT-007` | `OAI-MUT-018` | canonical body `1048577` bytes → stable error；不截断 | `0/0/0` |
| `OAI-CASE-012` / `stream-success-lf-every-byte` | `OAI-ASSERT-008`,`OAI-ASSERT-012`,`OAI-ASSERT-015` | `OAI-MUT-019` | corrected FX-001 LF bytes在每一byte切分；`started,text_delta,usage,finished`，reported `3/1`，finish stop | `1/0/1` |
| `OAI-CASE-013` / `stream-success-crlf-every-byte` | `OAI-ASSERT-008`,`OAI-ASSERT-012`,`OAI-ASSERT-015` | `OAI-MUT-020` | 只把整流delimiter改为CRLF；events/state/result与CASE-012字节等价 | `1/0/1` |
| `OAI-CASE-014` / `stream-tool-accumulation` | `OAI-ASSERT-005`,`OAI-ASSERT-011`,`OAI-ASSERT-015` | `OAI-MUT-021`,`OAI-MUT-022` | indices 0,1 连续，id/name稳定，arguments原序append，finish tool_calls | `1/0/1` |
| `OAI-CASE-015` / `stream-missing-usage` | `OAI-ASSERT-012`,`OAI-ASSERT-015` | `OAI-MUT-023` | finish后直接DONE；usage exact `null/null/unknown`，end后finished | `1/0/1` |
| `OAI-CASE-016` / `stream-state-tamper` | `OAI-ASSERT-009`,`OAI-ASSERT-015` | `OAI-MUT-024`,`OAI-MUT-025` | pending byte或digest-covered state field mutation → 唯一`failed(PROTOCOL)`，不解析tampered data | `1/0/1` |
| `OAI-CASE-017` / `stream-sse-grammar-invalid` | `OAI-ASSERT-010`,`OAI-ASSERT-015` | `OAI-MUT-026`,`OAI-MUT-027`,`OAI-MUT-028`,`OAI-MUT-029`,`OAI-MUT-030` | invalid UTF-8/bare CR/mixed delimiter/comment或multi-data/invalid JSON 各自单一PROTOCOL | `1/0/1` |
| `OAI-CASE-018` / `stream-choice-response-drift` | `OAI-ASSERT-011`,`OAI-ASSERT-015` | `OAI-MUT-031`,`OAI-MUT-032` | multiple/nonzero choice或已建立response id drift → PROTOCOL，不选值 | `1/0/1` |
| `OAI-CASE-019` / `stream-tool-drift` | `OAI-ASSERT-011`,`OAI-ASSERT-015` | `OAI-MUT-033`,`OAI-MUT-034` | Tool index gap或id/name drift → PROTOCOL，不重写 | `1/0/1` |
| `OAI-CASE-020` / `stream-usage-total-drift` | `OAI-ASSERT-012`,`OAI-ASSERT-015` | `OAI-MUT-035`,`OAI-MUT-036` | usage出现在non-empty choices或total≠input+output → PROTOCOL，不当成0 | `1/0/1` |
| `OAI-CASE-021` / `stream-refusal-content-filter` | `OAI-ASSERT-013`,`OAI-ASSERT-015` | `OAI-MUT-037` | non-null refusal或content_filter → 唯一CONTENT_FILTER，raw marker不可检索 | `1/0/1` |
| `OAI-CASE-022` / `http-status-map` | `OAI-ASSERT-014`,`OAI-ASSERT-015` | `OAI-MUT-038` | ordered variants 401/403→AUTH,408→TIMEOUT,429→RATE_LIMIT,422→INVALID_REQUEST,503→UNAVAILABLE；retry-after只接受0..86400十进制秒 | `1/0/1` |
| `OAI-CASE-023` / `stream-response-end-early` | `OAI-ASSERT-015` | `OAI-MUT-039` | DONE前response_end → PROTOCOL，无finished | `1/0/1` |
| `OAI-CASE-024` / `stream-body-after-done` | `OAI-ASSERT-012`,`OAI-ASSERT-015` | `OAI-MUT-040` | DONE后body/trailing payload → PROTOCOL；已发usage可保留，无success terminal | `1/0/1` |

mutant registry 是 test-local constructor 的 stable name，不是field patch DSL。各 ID 的 exact mutation 如下：

| IDs | Exact mutation |
|---|---|
| `OAI-MUT-001..004` | 依次：descriptor fingerprint 翻转1 hex、capability array交换相邻项、config加`extra:true`、把OpenAI descriptor与compatible route组成cross-tuple |
| `OAI-MUT-005..007` | 依次：publicHeaders加`authorization`、body改为insertion-order非canonical bytes、删掉explicit `reasoning_effort` |
| `OAI-MUT-008..012` | 依次：rewrite historical Tool arguments、Tool definition加第二schema fingerprint、native compiled envelope改非accepted fingerprint、schema-name preimage改用非canonical ref keys、validated_json改发`json_schema` |
| `OAI-MUT-013..018` | 依次：unsafe provider name、text改resource part、duplicate Tool name/ref、exact_tool改不存在ref、native outputContract revision drift、body增至1048577 bytes |
| `OAI-MUT-019..023` | 依次：LF每byte切分、全流CRLF每byte切分、Tool arguments每character切分、两个valid Tool index交错delta、删除final usage chunk |
| `OAI-MUT-024..030` | 依次：改pending byte、改digest-covered scalar、注入`c3 28` invalid UTF-8、把LF改bare CR、在LF流混入CRLF、加comment或第二data行、把data payload改invalid JSON |
| `OAI-MUT-031..034` | 依次：choices改multiple/nonzero index、第二semantic chunk改response id、Tool index从1起、后续Tool id/name改值 |
| `OAI-MUT-035..040` | 依次：usage移入non-empty choices、total加1、注入unique refusal/content-filter marker、运行有序status/retry-after vector、DONE前end、DONE后加body |

每个mutant只能从所属case的literal input构造，测试必须显式点名全40个ID。

15 个 assertion ID 的 oracle 唯一是：`001` descriptor/config/export exact；`002` route/header/body/digest/no-Host-field；`003` minimal bytes；`004` full options bytes；`005` Tool/history/schema-owner；`006` native/validated structured mapping；`007` pre-dispatch deny + request count；`008` LF/CRLF arbitrary split parity；`009` copied/tamper-evident state；`010` fatal UTF-8 + exact SSE grammar；`011` choice/response/Tool drift；`012` finish/usage/DONE order；`013` refusal redaction；`014` HTTP/retry-after mapping；`015` single-terminal/cancel/finalize/end。fixture 和test必须显式点名 `OAI-ASSERT-001..015`，无skip/todo/only。

### Definition of Done

- [ ] **DOD-00** FX-ITEM-03-001 的 accepted source已由01 owner更正为本页成功流，其上游 focused/strict/scoped gates 已重跑通过，本页状态已显式改为 `ready / ready`。
- [ ] **DOD-01** The exact OpenAI 1.0.0 descriptor and minimal/full request bytes are deterministic, bounded, digest-covered and contain no Host-owned field.
- [ ] **DOD-02** Strict SSE, Tool and state handling is chunk-independent, tamper-evident, bounded and rejects every malformed or drifting protocol case without repair.
- [ ] **DOD-03** Reported and missing usage, finish/DONE/end, refusal/content-filter and HTTP errors produce exact safe ordering with at most one terminal event.
- [ ] **DOD-04** Exactly four outputs—the single shared Chat Completions core, thin OpenAI wrapper, fixture and executor test—and no design/predecessor/public file change pass focused Vitest, exact-source strict TypeScript and scoped whitespace.
- [ ] **DOD-05** Evidence remains capability-honest: no network, credential, live provider, multimodal, Responses API or production Host claim is made.

### 必跑命令

全部命令`cwd=/Users/yijunwang/code/prologue`，expected exit `0`。

1. **VAL-ITEM-03-013 focused Vitest**（timeout 180s）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-03/openai-adapter.test.ts"]
```

2. **Exact-source strict TypeScript**（timeout 180s）：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/model/adapters/openai-chat-completions-core.ts","packages/sdk/src/model/adapters/openai.ts","packages/sdk/test/item-03/openai-adapter.test.ts"]
```

3. **Four-file scoped whitespace**（timeout 60s）：

```json
["git","diff","--check","--","packages/sdk/src/model/adapters/openai-chat-completions-core.ts","packages/sdk/src/model/adapters/openai.ts","packages/sdk/test/fixtures/item-03/openai-adapter-v1.json","packages/sdk/test/item-03/openai-adapter.test.ts"]
```

不存在额外编号门、独立contract test、checksum/evidence或全树门；aggregate `VAL-ITEM-03-001`只在002/003/004全部accepted后运行，不替代本页三条direct gate。

## 8. 失败与恢复

- 当前 blocker：accepted FX-ITEM-03-001 与 CTR-ITEM-03-013 的empty-choices usage成功语义冲突；在01 owner修正并accepted前，本任务产品写入必须为0。
- 解锁后开始前：确认`WO-ITEM-03-001`修订已accepted、输入文件语义与header均符合第4/7节，且允许修改范围精确；不满足时停止。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 当前页首是 `incomplete / blocked`；只报告 FX-001 语义 blocker，不写产品文件。
2. 01 owner修正fixture并accepted后，维护者复核本页24-case/15-assertion/40-mutant闭集未改变，再把页首改为 `ready / ready`。
3. 实现者确认页首已 `ready / ready`且页首列出的accepted source/header/semantic stream 全部相符；不读取或等待其他Work Order。
4. 只修改“允许修改”清单，按第 3–6 节实现。
5. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
6. 输出改动摘要、命令结果和未决项；通过代码审查后更新任务状态。
