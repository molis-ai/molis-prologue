# WO-ITEM-03-004 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |

**Preflight 结论：** `WO-ITEM-03-002` 已 `ready / done`，本任务唯一 runtime/type 前置 `openai-chat-completions-core.ts` 已通过 focused、strict 与独立交叉复审；本页三文件 allowlist 与 accepted source owner 均已冻结，因此本任务解锁为 `ready / ready`。

**完成说明（2026-08-12）：** Terra已按exact三文件allowlist完成实现，focused 16/16、exact-source strict TypeScript与scoped diff-check均通过；Grok独立cross-accept结论为`ACCEPT`且零修订。本页技术设计、Contract、fixture与验收门未变。

**执行输入：** 读取 accepted `packages/sdk/src/model/adapters/openai-chat-completions-core.ts`及其factory/config exports、`packages/sdk/src/model/domain/provider.ts`、`packages/sdk/src/model/domain/canonical-model.ts`、`packages/sdk/src/model/ports/provider-adapter.ts`与`packages/sdk/test/fixtures/item-03/openai-compatible-deepseek-v1.jsonl`。执行者除此只读取本页和本页三个allowlist目标；不计算source SHA、不增加checksum/evidence/full-tree门。

## 1. 功能与目标

Apps can attach one conservative OpenAI-compatible adapter for text, Tool calls, validated JSON and reasoning metadata without leaking endpoint or provider-specific branches into ModelCall.

**本次交付：** Implement the thin portable OpenAI-compatible Chat Completions 1.0.0 wrapper over the accepted shared core, its contract-frozen 28-case matrix and focused regression without a second parser, brand heuristic, network, endpoint or credential behavior.

## 2. 必要背景与系统边界

The earlier task only named two files and said not to guess by brand. It did not define a portable request dialect, reasoning event order, unsupported options, shared parser ownership or independent acceptance, so an executor could copy the OpenAI parser and invent DeepSeek-specific behavior.

**系统位置：** This Action is a pure descriptor/config wrapper between an already validated CanonicalModelRequest and the accepted ACT-002 Chat Completions dialect core. It owns no SSE parser, network, endpoint, credential, retry, durable event or public API.

**上游已冻结事实**

- WO-ITEM-03-001 owns the canonical provider values, descriptor truth, wire envelope and complete FX-ITEM-03-003 synthetic stream.
- WO-ITEM-03-002 owns the only Chat Completions request/SSE/state/error core and proves it independently with OpenAI 1.0.0.
- CTR-ITEM-03-015 and BEH-ITEM-03-025 freeze the compatible descriptor, config, portable request fields, reasoning order, failures and explicit exclusions.
- D-07 requires a generic OpenAI-compatible P0 adapter and a separate DeepSeek-shaped fixture, not provider-name protocol detection.

**下游消费者**

- WO-ITEM-03-010 composes this exact adapter attachment with ModelCall and must see honest option/capability truth.
- WO-ITEM-03-022 later binds an approved endpoint to this exact adapter/model revision without changing request or parser semantics.
- ACT-ITEM-03-011 validates final structured output after this adapter emits text; json_object is not self-certifying.
- ITEM-04 persists canonical reasoning/text/Tool/usage events; this adapter never becomes a second event owner.
- ITEM-30 consumers reach the behavior through the public Model facade and never import the wrapper, core or raw fixture.

**不做**

- Do not implement or copy TextDecoder, SSE framing, JSON-record parsing, Tool accumulation, status mapping, retry-after, state digest or result digest in the wrapper.
- Do not inspect providerModelName, endpoint, hostname, brandHint or payload shape to choose capabilities, fields or parser behavior.
- Do not implement native JSON Schema, seed, parallel Tool, reasoning effort/thinking control, image/resource, strict Tool or provider beta behavior.
- Do not implement fetch, endpoint, path join, key/header injection, network policy, timeout, cancellation, retry, failover, storage or Operation/event persistence.
- Do not claim synthetic fixtures prove current DeepSeek models, arbitrary compatible providers, live connectivity, credential secrecy or Host enforcement.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Canonical input gate<br>Accepted CTR-ITEM-03-001 foundation | Closed CanonicalModelRequest containing copied providerModelName, ProviderMessage values, Tool definitions, structured output and options → Same validated request | No second message type, provider field, endpoint, brand or secret is introduced |
| 3 | Compatible wrapper<br>packages/sdk/src/model/adapters/openai-compatible.ts | Frozen descriptor and exact compatible dialect constants → One adapter created by accepted shared factory | No parser, callback, payload sniff or dynamic profile |
| 4 | Portable request mapping<br>Accepted openai-chat-completions-core.ts under frozen config | Validated canonical request → Exact route, public header, canonical legacy-compatible body bytes, digest and initial state | Pure bytes; endpoint, credential and network remain downstream |
| 5 | Host dispatch boundary<br>Future ACT-ITEM-03-012/022 and ITEM-12 | Digest-covered request plus opaque endpoint, credential and policy facts → Ordered ProviderWireFrame stream | Not executed or imitated as real network by this Action |
| 6 | Shared SSE/state engine<br>Accepted ACT-002 core | Continuous start/body/end frames and compatible config → Ordered reasoning/text/Tool/usage/terminal events or one safe failure | No wrapper parser, repair, retry or raw record persistence |

## 4. 技术逻辑

### 模块职责

- **RESP-01** openai-compatible.ts owns only the exact compatible descriptor, frozen dialect config and zero-argument factory.
- **RESP-02** openai-compatible-adapter-v1.json is the exact contract-frozen 28-case matrix and has no implementation authority.
- **RESP-03** The candidate test consumes both fixtures and all case/assertion IDs but cannot serve as its own sole oracle.
- **RESP-04** The accepted shared core is read-only; the only independent execution gates are the focused fixture regression, exact-source strict TypeScript command and three-file scoped whitespace command in section 7.

### 必须实现的机制

- **MECH-01** Descriptor id, version, fingerprint, conservative capabilities and sorted option sets equal CTR-ITEM-03-015.
- **MECH-02** The wrapper passes the exact nine-field compatible config to createOpenAIChatCompletionsDialectAdapter and contains no parser mechanism.
- **MECH-03** prepare emits fixed route, POST, one content-type header and strict canonical legacy-compatible bytes with max_tokens and string content.
- **MECH-04** Tool/output schemas use accepted ITEM-05 compiled envelopes: wire maps only `compiled.schema`, request/state/result association uses `compiled.schemaFingerprint`, no second schema fingerprint is computed, Tool definitions omit strict, validated_json maps only json_object, and native_required never downgrades.
- **MECH-05** Seed, parallel Tool and reasoning effort fail before request creation while Model capability truth may further narrow allowed fields.
- **MECH-06** reasoning_content emits reasoning_metadata before same-delta text and both enter only controlled events and output digest.
- **MECH-07** Usage, DONE, response_end, Tool deltas, status mapping and state tamper behavior remain exactly inherited from the accepted core.
- **MECH-08** insufficient_system_resource maps to one safe retry-eligible UNAVAILABLE failure and never to successful finish.
- **MECH-09** FX-ITEM-03-003 is a complete positive stream and brandHint is absent from all candidate control flow.
- **MECH-10** VAL-019 focused regression, strict TypeScript and scoped whitespace all pass against the same three final outputs, 28 cases and 17 assertions before completion.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unprepared | prepare valid portable canonical request | awaiting_response | one exact request<br>initial sequence zero<br>no external effect |
| unprepared | prepare unsupported option, native schema, resource or invalid role/Tool input | rejected | zero request<br>stable provider error<br>no silent downgrade |
| awaiting_response | consume valid 200 response_start | streaming | one started event<br>shared-core state digest current |
| streaming | consume reasoning/text/Tool/finish/usage/DONE records | streaming doneSeen | reasoning before same-delta text<br>one usage<br>no success terminal yet |
| streaming doneSeen | consume exact response_end | ended | one finished event<br>deterministic result |
| awaiting_response or streaming | consume invalid status, resource finish, bytes, SSE, drift, state or end | failed | at most one failed event<br>no repair or retry<br>safe failure only |

### 禁止替代实现

- **NO-01** Do not copy or implement TextDecoder, SSE, JSON-record, Tool, status, retry-after, state or result parsing in the wrapper.
- **NO-02** Do not branch on DeepSeek, brandHint, provider/model name, endpoint, hostname or payload shape.
- **NO-03** Do not fetch, read environment/key/header/endpoint, retry, persist or invoke an SDK client.
- **NO-04** Do not silently remove, clamp, rename or provider-default any explicit option, Tool, schema or capability.
- **NO-05** Do not downgrade native_required or claim reasoning output parsing controls provider thinking.
- **NO-06** Do not serialize reasoning, text, Tool arguments, raw frames, errors, headers, endpoints or secrets into failure/log/evidence.
- **NO-07** Do not edit the accepted core, predecessor output, Item design, Work Order or public entrypoint.
- **NO-08** Do not claim arbitrary compatible-provider or live DeepSeek conformance from synthetic tests.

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

### CTR-ITEM-03-015

- **Surface：** internal portable OpenAI-compatible Chat Completions adapter
- **输入 / 输出：** exact canonical text/tool/validated-json request + conservative capability receipt → deterministic legacy-compatible route/body over accepted shared core；strict reasoning/text/tool/usage/SSE→canonical events and safe failure
- **稳定错误：** `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|UNAVAILABLE|PROTOCOL`
- **Mock / 消费方：** focused fixture regression + strict TypeScript/scoped whitespace + complete DeepSeek-shaped fixture；ModelCall/custom endpoint composition
- **版本：** provider `openai-compatible` adapter `1.0.0`；native schema/reasoning control/provider extensions须新version

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-03-001` Happy path | 注册 adapter/credential/model，按 exact resolution 流式调用 | ITEM-04 Operation/Attempt 收到有序 canonical events、typed result、usage/resource refs 和冻结 receipt |
| `BEH-ITEM-03-011` Redaction | raw error/frame 含 auth header、prompt、response 或 endpoint secret | public event/error/log 只含 stable code、exact refs、causeRef；fixture 原文不可检索 |
| `BEH-ITEM-03-012` Mock parity | scripted adapter 注入同 frame/race/error | production parser 与 Mock 产生同 event/state/error；Mock 不声称真实 network/secret safety |
| `BEH-ITEM-03-023` OpenAI Chat Completions adapter `1.0.0` | exact text/tool/native-structured request；SSE跨任意frame/UTF-8切分；text/tool/finish/final usage/DONE/end；usage缺失、DONE后body、refusal/content-filter、非200、malformed SSE/JSON/multi-choice/tool drift/early end | body bytes/route/header/digest exact且不含auth/endpoint；delta顺序不变；DONE发reported/unknown usage、end才发唯一finished；refusal→`CONTENT_FILTER`且正文不泄漏；任何路径最多一个terminal；协议异常单一`PROTOCOL`、无repair/retry；Responses API/resource input必须新adapter/version |
| `BEH-ITEM-03-025` Portable OpenAI-compatible Chat Completions adapter `1.0.0` | exact portable text/tool/validated-json request；accepted shared core解析DeepSeek-shaped reasoning/text/Tool/final usage/DONE/end；显式native schema/seed/parallel/reasoning-control、resource、brand/model heuristic、insufficient resource、malformed/drift/tamper/early end | wrapper只提供frozen dialect config且无第二parser；legacy `max_tokens`/string content/Tool无strict/body bytes exact；reasoning先于同delta text映射为受控metadata；unsupported字段零request；resource exhaustion→safe `UNAVAILABLE`；DONE发reported/unknown usage、end发唯一finished；brandHint不参与runtime，任何协议异常单一`PROTOCOL`、无repair/retry |

**允许修改**

- `packages/sdk/src/model/adapters/openai-compatible.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-03/openai-compatible-adapter-v1.json` (create_or_modify)
- `packages/sdk/test/item-03/openai-compatible-adapter.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- Any duplicate TextDecoder/SSE/JSON-record/Tool/state/status/retry-after parser in the wrapper or candidate test
- Hostname, provider, model or DeepSeek brand heuristics; protocol sniffing; payload-driven capability upgrades or silent endpoint patches
- Native JSON Schema, seed, parallel Tool, reasoning effort/thinking control, strict Tool extension, image/resource or provider-specific beta fields
- Network dispatch, fetch, SDK client, endpoint/base URL/path join, credential/header injection, timeout, retry, failover or persistence
- Changes to CTR-ITEM-03-001/013/015, BEH-ITEM-03-023/025, accepted predecessor outputs or package entrypoints
- Real provider credentials, live smoke or evidence containing raw reasoning/text/Tool/error data

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Multiple text parts appear in one canonical message | They concatenate without separator in exact part order |
| `CASE-02` | seed, parallelToolCalls or reasoningEffort is explicit | PROVIDER_CAPABILITY_INVALID with zero request |
| `CASE-03` | native_required is requested | No json_object downgrade, no second schema fingerprint and zero request |
| `CASE-04` | compiled Tool definition is valid but provider strict extension is unavailable | `compiled.schema` is sent as standard function schema with no strict key; association retains `compiled.schemaFingerprint` |
| `CASE-05` | reasoning_content and content coexist in one delta | reasoning_metadata precedes text_delta exactly |
| `CASE-06` | DeepSeek brandHint changes or is removed | Candidate bytes and runtime events are unchanged |
| `CASE-07` | completion token details include reasoning_tokens | Bounded metadata validates but canonical outputTokens remains completion_tokens |
| `CASE-08` | finish reason is insufficient_system_resource | One retry-eligible UNAVAILABLE failure and no finished event |
| `CASE-09` | SSE splits at every byte under LF or CRLF | Identical ordered events, state and result |
| `CASE-10` | response id, choice index, Tool id/name or state bytes drift | One PROTOCOL failure without repair |
| `CASE-11` | response_end arrives before DONE or body arrives after DONE | One PROTOCOL failure and no successful terminal |
| `CASE-12` | HTTP failure or content filter includes secret-shaped raw text | Stable safe failure with no raw content serialization |

### Definition of Done

- [ ] **DOD-01** The exact conservative descriptor/config and portable request bytes are deterministic and contain no Host-owned field.
- [ ] **DOD-02** The wrapper delegates all parser/state/error behavior to the accepted core with no duplicated mechanism.
- [ ] **DOD-03** Reasoning, text, Tool, usage, finishes, resource exhaustion and failures have exact safe ordering and one terminal.
- [ ] **DOD-04** Exactly three outputs pass focused Vitest, exact-source strict TypeScript and scoped whitespace while the accepted core and design remain unchanged.
- [ ] **DOD-05** Evidence remains honest about synthetic scope and makes no arbitrary-provider, live DeepSeek, endpoint, key or Host claim.

### 必跑命令

全部命令`cwd=/Users/yijunwang/code/prologue`，expected exit `0`，且只在`WO-ITEM-03-002` accepted后运行。

1. **VAL-ITEM-03-019 focused Vitest**（timeout 180s）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-03/openai-compatible-adapter.test.ts"]
```

2. **Exact-source strict TypeScript**（timeout 180s）：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/model/adapters/openai-compatible.ts","packages/sdk/test/item-03/openai-compatible-adapter.test.ts"]
```

3. **Three-file scoped whitespace**（timeout 60s）：

```json
["git","diff","--check","--","packages/sdk/src/model/adapters/openai-compatible.ts","packages/sdk/test/fixtures/item-03/openai-compatible-adapter-v1.json","packages/sdk/test/item-03/openai-compatible-adapter.test.ts"]
```

不存在额外编号门、独立contract test、checksum/evidence或全树门；aggregate `VAL-ITEM-03-001`只在002/003/004全部accepted后运行，不替代本页三条direct gate。

## 8. 失败与恢复

- 开始前：确认`WO-ITEM-03-002`已accepted、shared core/input文件存在且允许修改范围精确；不满足时停止，不产生产品改动。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 先确认本页顶部 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认页首列出的accepted shared core、canonical source与fixture存在；不以001单独解锁本任务。
3. 只修改“允许修改”清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
5. 输出改动摘要、命令结果和未决项；通过代码审查后更新任务状态。
