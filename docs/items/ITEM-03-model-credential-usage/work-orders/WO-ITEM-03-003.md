# WO-ITEM-03-003 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |

**实现验收：** 本任务为 `ready / done`。三文件实现与独立交叉复审已完成；复审实际驱动 duplicate-key fixture，并修复 decoded escaped lone surrogate 未拒绝及 `__proto__` assignment 触发原型 setter两处 strict JSON 缺口。最终 focused 28/28、exact strict TypeScript 与 scoped diff-check 均通过；Adeptify 分类为行为/测试 partial migration、production greenfield，未复制源码且无需 VENDOR 登记，未决项为无。

**执行输入：** 执行者只读 accepted `provider.ts`、`canonical-model.ts`、`provider-adapter.ts`、更正后的 `anthropic-stream-v1.jsonl`、`sha256.ts`、本页及三个 allowlist 目标；不计算 source SHA，不增加 checksum/evidence/full-tree 门。`WO-ITEM-03-002` 与本任务 allowlist 不重叠，可并行。

## 1. 功能与目标

Apps can call Anthropic through the same canonical ModelCall seam for text, client Tool calls and schema-constrained JSON while credentials, API version, endpoint, network and provider-only features remain behind explicit owners.

**本次交付：** Implement the deterministic text/client-tool/native-structured Anthropic Messages adapter 1.0.0, its contract-frozen 26-case matrix and focused regression without network, credential, endpoint, beta or server-Tool behavior.

## 2. 必要背景与系统边界

The generic provider port is frozen and the OpenAI packet proves one implementation. Anthropic has different required max tokens, top-level system messages, alternating roles, named SSE content blocks, cumulative usage and forward-compatible events; leaving those decisions to an executor would recreate the ambiguity that caused earlier implementation drift.

**系统位置：** This Action is a pure Anthropic Messages protocol adapter between an already validated CanonicalModelRequest and an already ordered ProviderWireFrame stream. It prepares and parses bytes only; ModelCall composition, Host network policy, credential injection, durable events and result validation remain downstream owners.

**上游已冻结事实**

- WO-ITEM-03-001 is the sole direct predecessor and uniquely owns ProviderMessage, the canonical provider types, prepare/consume/finalize port and the FX-ITEM-03-002 source/header; its current payload must receive the page-top accepted correction before execution.
- CTR-ITEM-03-001 fixes descriptor validation, copied byte/digest rules, exact refs, initial state, strict wire sequence, bounded canonical events and safe failure shape.
- CTR-ITEM-03-014 and BEH-ITEM-03-024 freeze Messages 1.0.0 request bytes, role/Tool mapping, named SSE state machine, bounded unknown-event policy, usage/terminal order and explicit non-goals.
- D-07 includes Anthropic as a P0 provider family but does not authorize a live key, SDK dependency, beta header or server-side Tool behavior.
- FX-ITEM-03-002 is intended to be the project-owned complete synthetic Messages success stream and never proves live connectivity, current model availability or Host enforcement; its current source lacks required named-SSE fields, which is the sole page-top blocker.

**下游消费者**

- WO-ITEM-03-010 directly composes this adapter with the other provider adapters into one ModelCall application service and consumes only the canonical port.
- ACT-ITEM-03-011 performs final syntax/schema/semantic output validation after this adapter emits text; validated_json is not self-certifying.
- ACT-ITEM-03-012 and ITEM-12 later verify the body digest, apply network policy and inject opaque endpoint/version/credential facts without changing adapter bytes.
- ACT-ITEM-03-014 consumes descriptor and model capability truth for availability and must not infer support from the provider name.
- ITEM-30 consumer migration reaches this behavior only through the public Model facade and never imports anthropic.ts or raw SSE types.

**不做**

- Do not implement fetch, an Anthropic SDK client, endpoint, API key, anthropic-version/beta headers, timeout, cancellation, retry, failover, storage or Operation/event persistence.
- Do not implement image, PDF/resource, thinking/signature, citation, server Tool, web search, prompt cache, Files, batch, service tier, speed or fallback-event semantics.
- Do not modify the accepted canonical provider foundation, raw fixture owner, Item design, Work Order or package entrypoint.
- Do not expose this adapter, raw Messages body/frame/state or fixture through a public package entrypoint.
- Do not claim synthetic tests prove live Anthropic compatibility, credential secrecy, Host enforcement or support for an excluded model-specific capability.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Canonical input gate<br>Accepted CTR-ITEM-03-001 foundation | Closed CanonicalModelRequest containing copied providerModelName, ProviderMessage values, Tool definitions, structured output and options → Same validated request | No second message type, provider field, network, secret or model-name heuristic is introduced |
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
- **RESP-04** The only independent execution gates are the focused fixture regression, exact-source strict TypeScript command and three-file scoped whitespace command in section 7.

### 必须实现的机制

- **MECH-01** The descriptor equals the exact Anthropic id, semantic version, fingerprint, sorted capabilities, option ranges and exclusions frozen by CTR-ITEM-03-014.
- **MECH-02** prepare requires explicit maxOutputTokens and emits fixed route, POST, one content-type header, canonical JSON bytes, size limit and domain-separated body digest.
- **MECH-03** Leading system, alternating user/assistant, grouped Tool results, historical Tool calls and final user position are mapped exactly or rejected before request creation.
- **MECH-04** Tool/output schemas use accepted ITEM-05 compiled envelopes: wire maps only `compiled.schema`, request/state/result association uses `compiled.schemaFingerprint`, no `prologue-model-*-schema-v1` second fingerprint is computed, and tool_choice/parallel/native/validated mapping never clamps, defaults or downgrades.
- **MECH-05** Historical and streamed Tool JSON use a bounded duplicate-key detecting strict tokenizer; historical root must be object while stream text remains byte-for-byte canonical deltas.
- **MECH-06** Every ordinary object/array state is rebuilt and frozen; typed bytes are copied, digest-covered and revalidated before use.
- **MECH-07** The parser uses fatal UTF-8 and one consistent LF or CRLF exact two-line named-SSE grammar with event/data type equality.
- **MECH-08** Content blocks enforce contiguous indices, one open block, closed text/tool kinds, stable Tool id/name and bounded partial JSON.
- **MECH-09** Ping is exact-noop and unknown top-level events are ignored only under the bounded matching-name JSON rule and enter ignoredEventDigest.
- **MECH-10** Cumulative output usage never decreases; stop reason/sequence is stable; message_stop emits reported usage and response_end emits the sole successful terminal.
- **MECH-11** Refusal, stream error and HTTP statuses map to closed safe failures with bounded decimal retry-after and no raw text serialization.
- **MECH-12** Every invalid status, byte, SSE record, block, Tool JSON, usage, stop or end transition emits at most one failure and never repairs or retries.
- **MECH-13** FX-ITEM-03-019 equals all 26 sorted cases; VAL-016 focused regression, strict TypeScript and scoped whitespace all pass against the same three final outputs.

### Exact module exports、descriptor 与 protocol config

`anthropic.ts` 的runtime value exports只能是 `ANTHROPIC_MESSAGES_V1_DESCRIPTOR` 与 `createAnthropicMessagesAdapter`，type-only exports只能是Contract已声明的 `AnthropicToolBlockAccumulator`、`AnthropicMessagesStreamState`；package entrypoint export 为零。descriptor exact 为：

```ts
{
  protocolVersion: 1,
  providerId: "anthropic",
  semanticVersion: "1.0.0",
  implementationFingerprint: "sha256:a0715258a70486f71853d0c22fbb3ebb2dc430babe6d50bd5a42edf5c95fffa2",
  capabilities: {
    input: ["text"],
    streaming: true,
    toolCalls: true,
    nativeStructuredOutput: true,
    reasoningMetadata: false,
    options: {
      temperature: { min: 0, max: 1 },
      topP: { min: 0, max: 1 },
      stopSequences: { maxItems: 4, maxUtf8BytesPerItem: 1024 },
      seed: false,
      toolChoice: ["auto", "exact_tool", "none", "required"],
      parallelToolCalls: true,
      reasoningEfforts: ["high", "low", "medium", "xhigh"],
    },
  },
}
```

其 accepted descriptor digest 为 `sha256:447280a7a77ac4127b7ba34d3cd33970baa3726b47f94509f06546dd7f666895`，adapter ref 为 `{kind:"provider-adapter",id:"provider-adapter:2872a66d8b4df178dc80b1d8dc3f5e906a05fcb9896b625309dc02582d78dd86",revision:1}`。

本 adapter 没有 exported dialect config；唯一 module-private frozen protocol config own keys/value 必须 exact 为：

```ts
{
  schemaVersion: 1,
  routeKey: "anthropic.messages.v1",
  publicHeaders: [{ name: "content-type", value: "application/json" }],
  maxBodyBytes: 1048576,
  stateDigestDomain: "prologue-anthropic-messages-state-v1\0",
  resultDigestDomain: "prologue-anthropic-messages-result-v1\0",
  acceptedContentTypes: ["text/event-stream", "text/event-stream; charset=utf-8"],
  newlineStyles: ["crlf", "lf"],
  namedSseLineOrder: ["event", "data"],
  maxIgnoredEventCount: 128,
  maxUnknownEventRecordBytes: 65536,
  maxJsonDepth: 16,
  maxJsonNodes: 4096,
  maxContentBlocks: 128,
  maxToolArgumentBytes: 262144,
  retryAfterMaxSeconds: 86400,
}
```

该值只作为同文件 parser/request 常量，构造时 deep-freeze，不能从 factory input、environment、model name、header或payload覆盖；不得 module/package export。state digest 必须绑定它的 canonical projection，projection key order按上面 declaration、array保持字面顺序、无 whitespace/newline；parser不能在 prepare 后重新读取可变外部 config。

### Exact request mapping 与 byte oracle

body top-level own keys闭集为 `max_tokens|messages|model|output_config|stop_sequences|stream|system|temperature|tool_choice|tools|top_p`；required exact 为 `max_tokens,messages,model,stream`。所有 object key 用 UTF-16 code-unit 升序，array保持语义顺序，primitive使用 ECMAScript JSON lexical form；无BOM/whitespace/newline。

- minimal seed：`providerModelName="claude-test"`、`maxOutputTokens=64`、一条user text `"hi"`。expected body literal 是 `{"max_tokens":64,"messages":[{"content":[{"text":"hi","type":"text"}],"role":"user"}],"model":"claude-test","stream":true}`，长度 `122`，bodyDigest=`sha256:62df8f794e0db73cbf27917da16dc1c8b37c928a1571c9e8857d24dd65787413`。
- full-options seed 在minimal上exact加 `reasoningEffort="low",stopSequences=["END"],temperature=0.25`。expected body literal 是 `{"max_tokens":64,"messages":[{"content":[{"text":"hi","type":"text"}],"role":"user"}],"model":"claude-test","output_config":{"effort":"low"},"stop_sequences":["END"],"stream":true,"temperature":0.25}`，长度 `199`，bodyDigest=`sha256:474993e52559777ef24fd62dcb13911da864e1ef1a58f174dafbe16854a61556`。
- system text blocks own keys `text,type`；top-level system array保持所有leading system message/part顺序。非system messages own keys `content,role`；user text block为`{text,type:"text"}`，assistant text同形，assistant Tool block own keys `id,input,name,type`，type=`tool_use`；grouped Tool result block own keys `content,is_error,tool_use_id,type`，type=`tool_result`、is_error=`false`。
- historical `argumentsText` tokenizer只接受JSON object：UTF-8 well-formed、深度≤16、节点≤4096、≤262144 bytes、duplicate key/trailing token/nonfinite/nonobject拒绝；成功后重建plain object。它不得按schema重排、补默认或执行。
- Tool definition own keys `description,input_schema,name,strict`，strict=`true`；schema只取accepted `inputSchema.schema`。tool choice exact：auto/none/any/tool object；own keys在有parallel时为`disable_parallel_tool_use,type`或`disable_parallel_tool_use,name,type`。`none`与任何explicit parallel组合稳定拒绝；non-none choice无Tool或exact ref非唯一也拒绝。
- `native_required|validated_json`都只把accepted `compiledSchema.schema`放进 `output_config.format={schema,type:"json_schema"}`，并沿用accepted fingerprint association。若reasoning effort同时存在，output_config own keys exact为 `effort,format`。无第二fingerprint、prompt/Tool/text downgrade。
- explicit temperature/topP互斥；stop≤4且每项1..1024 bytes；seed拒绝；reasoning只接受 `high|low|medium|xhigh`；maxOutputTokens缺失/越界、body超1048576或任一option/capability drift都在返回PreparedProviderCall前失败，`wireRequestCount=0`。

### Exact named-SSE payload grammar

200 start后每个record必须exact两行 `event: <name>` + `data: <JSON object>`，event name必须等于data.type。下列known event使用closed own-key set；missing/extra/错误type都PROTOCOL，不走unknown-event分支：

| Event | Exact data shape |
|---|---|
| `message_start` | `{type:"message_start",message}`；message own keys exact `content,id,model,role,stop_reason,stop_sequence,type,usage`，值要求`content=[]`、safe id、model exact prepared name、role=`assistant`、type=`message`、两个stop字段null；usage own keys可为`cache_creation_input_tokens,cache_read_input_tokens,input_tokens,output_tokens`，input/output必需且non-negative，cache字段optional且只验证不投影 |
| `content_block_start` | own keys `content_block,index,type`；index exact next `0..127`。text block exact `{text:"",type:"text"}`；client Tool block exact `{id,input:{},name,type:"tool_use"}` |
| `content_block_delta` | own keys `delta,index,type`；text delta exact `{text,type:"text_delta"}`；Tool delta exact `{partial_json,type:"input_json_delta"}`；delta类型必须匹配active block |
| `content_block_stop` | exact `{index,type:"content_block_stop"}`；index必须等于active block；Tool累计JSON在此strict parse且root object |
| `ping` | exact `{type:"ping"}`；任意合法stream phase均events=`[]` |
| `message_delta` | own keys `delta,type,usage`；delta exact `{stop_reason,stop_sequence}`，usage exact `{output_tokens}`。output_tokens是cumulative non-decreasing safe integer；stop reason为null或closed值且首次non-null后稳定 |
| `message_stop` | exact `{type:"message_stop"}`；要求message_start、无open block、finish已定且未stop；发唯一reported usage，不发success terminal |
| `error` | own keys `error,type`、type=`error`；error own keys只允许`message,type`且type必需safe，message optional well-formed≤65536 bytes但永不进入failure/digest/log |

unknown顶层event只在name符合`^[a-z][a-z0-9_]{0,63}$`、data是closed object且`data.type===name`、record≤65536 bytes、深度≤16、节点≤4096、累计count≤128时忽略并更新ignoredEventDigest；与任何known name相同但shape错误、unknown content block/delta、超限都PROTOCOL。

finish mapping exact：`end_turn|stop_sequence→stop`，`max_tokens|model_context_window_exceeded→length`，`tool_use→tool_calls`，`refusal`先发用start input + current cumulative output组成的reported usage，再发唯一CONTENT_FILTER；`pause_turn`与其他值PROTOCOL。stop_sequence reason时stop_sequence必须1..1024-byte string，其他reason必须null。SSE error type map exact：authentication→AUTH，rate_limit→RATE_LIMIT，overloaded/api→UNAVAILABLE，timeout→TIMEOUT，invalid/not_found/request_too_large→INVALID_REQUEST，其他safe type→UNKNOWN。HTTP map、retry-after、content-type、state/cancel/finalize规则按本页MECH与Contract，任何failed/cancelled/ended late frame events=`[]`。

更正后的 FX-ITEM-03-002 success body records exact 为：

```text
event: message_start
data: {"message":{"content":[],"id":"msg_test","model":"claude-test","role":"assistant","stop_reason":null,"stop_sequence":null,"type":"message","usage":{"input_tokens":3,"output_tokens":0}},"type":"message_start"}

event: content_block_start
data: {"content_block":{"text":"","type":"text"},"index":0,"type":"content_block_start"}

event: ping
data: {"type":"ping"}

event: content_block_delta
data: {"delta":{"text":"hi","type":"text_delta"},"index":0,"type":"content_block_delta"}

event: content_block_stop
data: {"index":0,"type":"content_block_stop"}

event: message_delta
data: {"delta":{"stop_reason":"end_turn","stop_sequence":null},"type":"message_delta","usage":{"output_tokens":1}}

event: message_stop
data: {"type":"message_stop"}

```

每个record以LF `\n\n`终止；frame sequence依次为start `0`、七个body `1..7`、end `8`。它产生 `started,text_delta("hi"),usage(3/1/reported),finished(stop)`，且每个data object都有与event name相等的top-level `type`。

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
- **NO-09** Do not edit accepted predecessor outputs, Item design, Work Order, package entrypoint or anything outside the exact three-path allowlist.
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
- **Mock / 消费方：** focused fixture regression + strict TypeScript/scoped whitespace；scripted frames、ModelCall composition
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
- Changes to CTR-ITEM-03-001/014, BEH-ITEM-03-024, the accepted predecessor outputs or public package entrypoints
- Real provider credentials, live smoke, raw provider body/error/refusal logging or evidence containing prompt/response/Tool argument text

## 7. 验收

### 验收案例

`anthropic-adapter-v1.json` root own keys exact 为 `header,cases`。header literal 必须是：

```json
{
  "kind": "adapter_contract_fixture",
  "schemaVersion": 1,
  "fixtureId": "FX-ITEM-03-019",
  "protocol": "anthropic-messages-v1",
  "rawFixtureHeader": {
    "kind": "fixture",
    "schemaVersion": 1,
    "fixtureId": "FX-ITEM-03-002",
    "protocol": "anthropic-messages-v1",
    "metadata": { "brandHint": null }
  },
  "networkDispatchCount": 0
}
```

`cases` 必须按caseId code-unit升序且恰好26项。每项own keys exact为 `caseId,kind,assertionIds,mutantIds,input,expected`；ID arrays严格升序且无重复，`input`是closed JSON value，禁止`$ref`/patch/default/merge DSL。`expected` own keys exact为 `base,mutants`；`base` own keys exact为 `wireRequestCount,networkDispatchCount,terminalEventCount,result`；`mutants`是ordinary object，own keys必须与`mutantIds`完全相等且code-unit升序，每个value也使用同一四键expected shape。network在base/mutant中始终`0`；下表count是base literal，每个mutant的count/result必须按mutant registry的exact变体单独写入fixture，不得继承或默认。digest/body/event/failure expected必须为fixture literal或由本页明确preimage在test中独立计算，不得从candidate output回填。

| Case ID / kind | Assertion IDs | Mutant IDs | 输入与 exact oracle | base count `wire/network/terminal` |
|---|---|---|---|---|
| `ANT-CASE-001` / `descriptor-config-exact` | `ANT-ASSERT-001` | `ANT-MUT-001`,`ANT-MUT-002`,`ANT-MUT-003`,`ANT-MUT-004` | descriptor/config/digest/ref/module exports exact；fingerprint/capability/config/export drift拒绝 | `0/0/0` |
| `ANT-CASE-002` / `request-minimal-bytes` | `ANT-ASSERT-002`,`ANT-ASSERT-003` | `ANT-MUT-005`,`ANT-MUT-006` | 第4节minimal literal、122 bytes、exact digest/route/header；无Host-owned field | `1/0/0` |
| `ANT-CASE-003` / `request-full-options-bytes` | `ANT-ASSERT-002`,`ANT-ASSERT-003` | `ANT-MUT-007` | 第4节full-options literal、199 bytes与exact digest；不丢/clamp/default | `1/0/0` |
| `ANT-CASE-004` / `request-native-structured` | `ANT-ASSERT-006` | `ANT-MUT-008` | native output_config format/schema exact，association沿用accepted fingerprint | `1/0/0` |
| `ANT-CASE-005` / `request-validated-structured` | `ANT-ASSERT-006` | `ANT-MUT-009` | validated_json使用同一json_schema wire mapping但不声称已完成下游验证 | `1/0/0` |
| `ANT-CASE-006` / `request-system-role-order` | `ANT-ASSERT-004` | `ANT-MUT-010`,`ANT-MUT-011` | leading system blocks保序，之后user/assistant交替且final user；违反零request | `1/0/0` |
| `ANT-CASE-007` / `request-tool-history-grouping` | `ANT-ASSERT-004`,`ANT-ASSERT-005` | `ANT-MUT-012` | historical tool_use object、连续Tool results合并为单user message且原序保持 | `1/0/0` |
| `ANT-CASE-008` / `request-max-tokens-required` | `ANT-ASSERT-003`,`ANT-ASSERT-007` | `ANT-MUT-013` | missing/0/unsafe/inferred maxOutputTokens → `PROVIDER_CAPABILITY_INVALID` | `0/0/0` |
| `ANT-CASE-009` / `request-option-conflict` | `ANT-ASSERT-003`,`ANT-ASSERT-007` | `ANT-MUT-014`,`ANT-MUT-015`,`ANT-MUT-016` | temperature+topP、seed、none+parallel依次稳定拒绝 | `0/0/0` |
| `ANT-CASE-010` / `request-role-final-invalid` | `ANT-ASSERT-004`,`ANT-ASSERT-007` | `ANT-MUT-017` | system-after-user/consecutive role/final assistant → `PROVIDER_INVALID` | `0/0/0` |
| `ANT-CASE-011` / `request-resource-tool-link-invalid` | `ANT-ASSERT-005`,`ANT-ASSERT-007` | `ANT-MUT-018`,`ANT-MUT-019` | resource/unmatched result/duplicate call id/result twice → zero request | `0/0/0` |
| `ANT-CASE-012` / `request-historical-tool-json-invalid` | `ANT-ASSERT-005`,`ANT-ASSERT-007` | `ANT-MUT-020`,`ANT-MUT-021` | duplicate-key/nonobject/trailing historical JSON → `PROVIDER_INVALID` | `0/0/0` |
| `ANT-CASE-013` / `request-schema-choice-invalid` | `ANT-ASSERT-006`,`ANT-ASSERT-007` | `ANT-MUT-022`,`ANT-MUT-023` | compiled envelope/ref/fingerprint drift或exact Tool miss → capability error；无第二fingerprint/downgrade | `0/0/0` |
| `ANT-CASE-014` / `stream-success-lf-every-byte` | `ANT-ASSERT-008`,`ANT-ASSERT-013`,`ANT-ASSERT-016` | `ANT-MUT-024` | corrected FX-002 LF bytes每byte切分；`started,text_delta,usage,finished`，usage `3/1`，finish stop | `1/0/1` |
| `ANT-CASE-015` / `stream-success-crlf-every-byte` | `ANT-ASSERT-008`,`ANT-ASSERT-013`,`ANT-ASSERT-016` | `ANT-MUT-025` | 整流delimiter改CRLF后events/state/result与CASE-014字节等价 | `1/0/1` |
| `ANT-CASE-016` / `stream-tool-partial-json` | `ANT-ASSERT-005`,`ANT-ASSERT-011`,`ANT-ASSERT-016` | `ANT-MUT-026` | Tool partial JSON每character切分仍原样delta，block stop strict-object验证，finish tool_calls | `1/0/1` |
| `ANT-CASE-017` / `stream-state-tamper` | `ANT-ASSERT-009`,`ANT-ASSERT-016` | `ANT-MUT-027`,`ANT-MUT-028` | pending byte或digest-covered state field mutation → 唯一PROTOCOL，不解析tampered data | `1/0/1` |
| `ANT-CASE-018` / `stream-named-sse-invalid` | `ANT-ASSERT-010`,`ANT-ASSERT-016` | `ANT-MUT-029`,`ANT-MUT-030`,`ANT-MUT-031`,`ANT-MUT-032` | invalid UTF-8、event/type mismatch、bare/mixed newline、extra line/invalid JSON 各自单一PROTOCOL | `1/0/1` |
| `ANT-CASE-019` / `stream-ping-unknown-top-level` | `ANT-ASSERT-012` | `ANT-MUT-033`,`ANT-MUT-034` | base为ping + one bounded matching unknown，events=[]且count/digest deterministic；MUT-034在128个accepted unknown后加第129个，expected `1/0/1 + PROTOCOL` | `1/0/0` |
| `ANT-CASE-020` / `stream-content-block-invalid` | `ANT-ASSERT-011`,`ANT-ASSERT-016` | `ANT-MUT-035`,`ANT-MUT-036` | unknown block/delta、index gap、两open block、Tool id/name drift → PROTOCOL | `1/0/1` |
| `ANT-CASE-021` / `stream-tool-json-invalid` | `ANT-ASSERT-005`,`ANT-ASSERT-011`,`ANT-ASSERT-016` | `ANT-MUT-037` | accumulated Tool JSON duplicate-key/trailing/nonobject → prior deltas保留但唯一PROTOCOL | `1/0/1` |
| `ANT-CASE-022` / `stream-usage-stop-drift` | `ANT-ASSERT-013`,`ANT-ASSERT-016` | `ANT-MUT-038`,`ANT-MUT-039` | cumulative output下降或stop reason/sequence改变 → PROTOCOL，不重写usage | `1/0/1` |
| `ANT-CASE-023` / `stream-refusal` | `ANT-ASSERT-014`,`ANT-ASSERT-016` | `ANT-MUT-040` | refusal先发reported usage再唯一CONTENT_FILTER，unique raw marker不可检索 | `1/0/1` |
| `ANT-CASE-024` / `stream-error-map` | `ANT-ASSERT-015`,`ANT-ASSERT-016` | `ANT-MUT-041` | ordered error.type vector映射AUTH/RATE_LIMIT/UNAVAILABLE/TIMEOUT/INVALID_REQUEST/UNKNOWN，message不透出 | `1/0/1` |
| `ANT-CASE-025` / `http-status-map` | `ANT-ASSERT-015`,`ANT-ASSERT-016` | `ANT-MUT-042` | 401/408/429/422/529 映射exact safe failure；retry-after只接受0..86400十进制秒 | `1/0/1` |
| `ANT-CASE-026` / `stream-terminal-sequence-invalid` | `ANT-ASSERT-013`,`ANT-ASSERT-016` | `ANT-MUT-043`,`ANT-MUT-044` | message_stop前response_end或message_stop后body；每个variant唯一PROTOCOL且无finished | `1/0/1` per variant |

mutant registry 是 test-local constructor 的 stable name，不是field patch DSL：

| IDs | Exact mutation |
|---|---|
| `ANT-MUT-001..004` | 依次：descriptor fingerprint翻1 hex、capability array交换相邻项、module-private config加extra key、候选module额外export config |
| `ANT-MUT-005..009` | 依次：加`x-api-key`、body改非canonical key order、删explicit effort、native schemaFingerprint改值、validated format改prompt text |
| `ANT-MUT-010..016` | 依次：system移到user后、final role改assistant、交换grouped Tool results、删maxOutputTokens、同时temperature/topP、加seed、none choice加parallel |
| `ANT-MUT-017..023` | 依次：user text改resource、Tool result改unknown id、duplicate call id、historical JSON duplicate key、historical JSON改nonobject/trailing、compiled fingerprint改值、exact Tool ref改missing |
| `ANT-MUT-024..028` | 依次：LF每byte切分、全流CRLF每byte切分、partial_json每character切分、改pending byte、改digest-covered scalar |
| `ANT-MUT-029..034` | 依次：`c3 28` invalid UTF-8、event name/data.type改不等、bare CR/混newline、加第三line或invalid JSON、插入ping、在128个accepted matching unknown后插入第129个 |
| `ANT-MUT-035..039` | 依次：block type改thinking、index跳号或Tool id/name漂移、streamed Tool JSON改duplicate-key/nonobject、cumulative output减1、第二stop reason改值 |
| `ANT-MUT-040..044` | 依次：注入refusal unique raw marker、运行closed SSE error vector、运行HTTP/retry-after vector、message_stop前end、message_stop后加body |

每个mutant只能从所属case的literal input构造，test必须显式点名全44个ID。16个assertion ID的oracle唯一是：`001` descriptor/config/export exact；`002` route/header/body/digest/no-Host-field；`003` required max/options；`004` system/role order；`005` Tool history/strict JSON；`006` schema/output_config owner；`007` pre-dispatch deny + request count；`008` LF/CRLF arbitrary split parity；`009` copied/tamper-evident state；`010` fatal UTF-8/named-SSE grammar；`011` content block/Tool state；`012` ping/unknown-event bounds；`013` cumulative usage/finish/message_stop/end；`014` refusal usage order/redaction；`015` SSE-error/HTTP/retry-after map；`016` single-terminal/cancel/finalize/end。fixture和test必须显式点名`ANT-ASSERT-001..016`，无skip/todo/only。

### Definition of Done

- [ ] **DOD-00** FX-ITEM-03-002 的 accepted source已由01 owner更正为本页完整 named-SSE 成功流，其上游 focused/strict/scoped gates 已重跑通过，本页状态已显式改为 `ready / ready`。
- [ ] **DOD-01** The exact Anthropic descriptor and minimal/full request bytes are deterministic, bounded, digest-covered and contain no Host-owned field.
- [ ] **DOD-02** Named SSE, content blocks, Tool JSON and state are chunk-independent, tamper-evident, bounded and reject malformed or unknown content without repair.
- [ ] **DOD-03** Cumulative usage, finish/message-stop/end, refusal, stream error and HTTP failures produce exact safe ordering with at most one terminal.
- [ ] **DOD-04** Exactly three outputs and no design/predecessor/public file change pass focused Vitest, exact-source strict TypeScript and scoped whitespace.
- [ ] **DOD-05** Evidence remains capability-honest and makes no live network, credential, model availability, multimodal, thinking, citation, server-Tool or production Host claim.

### 必跑命令

全部命令`cwd=/Users/yijunwang/code/prologue`，expected exit `0`。

1. **VAL-ITEM-03-016 focused Vitest**（timeout 180s）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-03/anthropic-adapter.test.ts"]
```

2. **Exact-source strict TypeScript**（timeout 180s）：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/model/adapters/anthropic.ts","packages/sdk/test/item-03/anthropic-adapter.test.ts"]
```

3. **Three-file scoped whitespace**（timeout 60s）：

```json
["git","diff","--check","--","packages/sdk/src/model/adapters/anthropic.ts","packages/sdk/test/fixtures/item-03/anthropic-adapter-v1.json","packages/sdk/test/item-03/anthropic-adapter.test.ts"]
```

不存在额外编号门、独立contract test、checksum/evidence或全树门；aggregate `VAL-ITEM-03-001`只在002/003/004全部accepted后运行，不替代本页三条direct gate。

## 8. 失败与恢复

- 当前 blocker：accepted FX-ITEM-03-002 缺 CTR-ITEM-03-014 成功流的 required named-SSE fields；在01 owner修正并accepted前，本任务产品写入必须为0。
- 解锁后开始前：确认`WO-ITEM-03-001`修订已accepted、输入文件语义与header均符合第4/7节，且允许修改范围精确；不满足时停止。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 当前页首是 `incomplete / blocked`；只报告 FX-002 语义 blocker，不写产品文件。
2. 01 owner修正fixture并accepted后，维护者复核本页26-case/16-assertion/44-mutant闭集未改变，再把页首改为 `ready / ready`。
3. 实现者确认页首已 `ready / ready`且页首列出的accepted source/header/semantic stream全部相符；不读取或等待其他Work Order。
4. 只修改“允许修改”清单，按第 3–6 节实现。
5. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
6. 输出改动摘要、命令结果和未决项；通过代码审查后更新任务状态。
