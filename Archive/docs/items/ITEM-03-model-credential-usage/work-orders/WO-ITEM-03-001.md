# WO-ITEM-03-001 Provider canonical protocol 与 process-local attachment

> 这是本 Work Order 的唯一开工入口。执行者只读取本页与第 2.1 节列出的 accepted source；不得从聊天、相邻 Work Order、Provider SDK、历史实现或未来 ModelCall 代码补猜接口。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-03-001` / `BEH-ITEM-03-001`、`BEH-ITEM-03-011`、`BEH-ITEM-03-012`、`BEH-ITEM-03-021`、`BEH-ITEM-03-022` |

**实现验收：** 本任务为 `ready / done`。九文件 implementation 的 production surface 已通过 focused 5/5、strict TypeScript 与独立 Grok 复审；后续 correction 又把 OpenAI 成功流修正为独立 empty-choices usage chunk，并补全 Anthropic named-SSE 的顶层 `type`、complete `message`、`index/content_block` 与 cumulative usage shape。Correction 只改两份 fixture 与独立 oracle，production bytes未变；focused 5/5、strict、scoped diff及Grok byte-exact复验均通过。未决项为无。

## 1. 功能与目标

App/runtime composition 可以把一个版本明确的 Provider adapter 附着到当前 Runtime，Model revision 可以安全持久化该 adapter 的 descriptor binding，后续 ModelCall 可以通过同一 closed protocol 生成请求、消费严格有序的 wire frame、取消解析并得到 canonical events/result，而不会让 raw Provider 类型、credential、endpoint 或 callback 进入 public SDK 与 durable Model row。

本任务只交付：

1. canonical request/event/result/failure 与 closed validators；
2. Provider descriptor、capability、durable binding、deterministic identity 与安全错误；
3. `prepare → consume* | cancel → finalize` internal Port；
4. process-local `attach / resolve / detach` registry；
5. 四份 closed synthetic fixture 与一个 focused test。

本任务不实现 OpenAI、Anthropic 或 OpenAI-compatible 字段/SSE mapping，不执行网络，不读 credential，不创建 Operation/Event/ResultResource，不做 retry/failover，也不新增 public package export。

## 2. 必要背景与系统边界

### 2.1 执行者可读取的 accepted source

解锁后，除本页外只需读取以下生产 source及本任务自己的九个目标文件：

| Source | 唯一事实 | 本任务用法 |
|---|---|---|
| `packages/sdk/src/kernel/identity.ts` | `ExactRef<K>` 唯一 declaration owner；`RuntimeIdentity.runtimeInstanceId` 的来源 | type-only import `ExactRef`；registry 只接收 composition 传入的当前 Runtime id，不重声明 identity |
| `packages/sdk/src/kernel/sha256.ts` | browser-safe 同步 `sha256Digest(Uint8Array)` | value import；descriptor/ref/binding/request/state/receipt digest 的唯一 hash 实现 |
| `packages/sdk/src/function/domain/contract.ts` | `JsonSchema`、`CompiledJsonSchemaV1` 与 schema fingerprint 的唯一 owner | type-only import；Provider 只携带 accepted compiled schema，不解释第二套 dialect或产生第二个 schema fingerprint |

无需读取 ITEM-04/06/12 source。它们没有本 Action 的直接 symbol；把未来 Operation、Admin、network source 状态当成本任务 blocker 属于错误依赖。

### 2.2 唯一 owner 与真实消费者

| 文件 / owner | 本任务生产 | 真实消费者 |
|---|---|---|
| `domain/provider.ts` | descriptor/capability、binding、identity、digest、Provider domain error | Runtime composition；WO-002/003/004 descriptors；WO-007 durable Model binding |
| `domain/canonical-model.ts` | Provider-facing canonical request/event/result/failure、wire envelope 与 validators | WO-002/003/004 adapters；WO-010 ModelCall mapper；scripted tests |
| `ports/provider-adapter.ts` | adapter Port、state/transition/cancel/finalize contract | WO-002/003/004 implementations；WO-010 orchestration |
| `application/provider-adapter-registry.ts` | 当前 Runtime 的 process-local attachment registry | Runtime composition；WO-008/010 exact resolve |
| 四 fixtures + focused test | closed protocol oracle | 当前 Action 与后续 adapter tests |

`WO-ITEM-03-007` 是 Model 侧真实 durable consumer：它只能保存 `ProviderAdapterBindingV1`，不能保存 adapter object、registry receipt 或 runtime id。`WO-ITEM-03-010` 是调用侧真实 consumer：它把 frozen Model/Tool/Contract facts映射为本页的 `CanonicalModelRequest`，再驱动 registry/adapter。二者都不能反向成为本任务 source owner。

## 3. 架构位置与调用链

```text
Runtime composition
→ createProviderAdapterRegistry(current runtimeInstanceId)
→ registry.attach(descriptor + adapter object)
→ process-local ProviderAttachmentReceipt

future Model Admin
→ createProviderAdapterBinding(accepted descriptor)
→ durable Model revision only stores binding data

future ModelCall
→ frozen Model/Tool/Contract facts
→ CanonicalModelRequest
→ registry.resolve(exact adapterRef + descriptorDigest)
→ adapter.prepare
→ ProviderWireRequest
→ future ITEM-12 Host transport
→ ProviderWireFrame sequence
→ adapter.consume* or adapter.cancel
→ adapter.finalize
→ future ITEM-04 event/result owner
```

本任务实际执行到 registry 与 internal protocol test 即停止。Host transport、durable call lifecycle 与 concrete parser 均不在 allowlist。

## 4. 技术逻辑

下列 symbols 只从各自 source module导出供仓库内部消费；本 Action 不改任何 package entrypoint。

### 4.1 Provider descriptor、capability、binding 与 error

```ts
import type { ExactRef } from "../../kernel/identity.js";

export interface ProviderOptionCapabilities {
  readonly temperature?: Readonly<{ readonly min: number; readonly max: number }>;
  readonly topP?: Readonly<{ readonly min: number; readonly max: number }>;
  readonly stopSequences?: Readonly<{
    readonly maxItems: number;
    readonly maxUtf8BytesPerItem: number;
  }>;
  readonly seed: boolean;
  readonly toolChoice: readonly ("auto" | "exact_tool" | "none" | "required")[];
  readonly parallelToolCalls: boolean;
  readonly reasoningEfforts: readonly ("high" | "low" | "medium" | "minimal" | "xhigh")[];
}

export interface ProviderAdapterCapabilities {
  readonly input: readonly ("image" | "text")[];
  readonly streaming: true;
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoningMetadata: boolean;
  readonly options: ProviderOptionCapabilities;
}

export interface ProviderAdapterDescriptor {
  readonly protocolVersion: 1;
  readonly providerId: string;
  readonly semanticVersion: string;
  readonly implementationFingerprint: `sha256:${string}`;
  readonly capabilities: ProviderAdapterCapabilities;
}

export interface ProviderAdapterBindingV1 {
  readonly schemaVersion: 1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  readonly descriptorDigest: `sha256:${string}`;
}

export interface ProviderAttachmentReceipt {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: string;
  readonly descriptorDigest: `sha256:${string}`;
  readonly implementationFingerprint: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type ProviderProtocolErrorCode =
  | "PROVIDER_INVALID"
  | "PROVIDER_VERSION_CONFLICT"
  | "PROVIDER_CAPABILITY_INVALID"
  | "ATTACHMENT_MISMATCH";

export interface ProviderProtocolError extends Error {
  readonly code: ProviderProtocolErrorCode;
  readonly retry: "never";
  readonly recovery: "fix_input" | "recompose_runtime";
}

export function validateProviderAdapterDescriptor(
  input: unknown,
): Readonly<ProviderAdapterDescriptor>;
export function canonicalProviderAdapterDescriptorBytes(
  input: ProviderAdapterDescriptor,
): Uint8Array;
export function providerAdapterDescriptorDigest(
  input: ProviderAdapterDescriptor,
): `sha256:${string}`;
export function createProviderAdapterBinding(
  input: ProviderAdapterDescriptor,
): Readonly<ProviderAdapterBindingV1>;
export function validateProviderAdapterBinding(
  input: unknown,
): Readonly<ProviderAdapterBindingV1>;
```

### 4.2 Canonical request、wire、event 与 result

```ts
import type { CompiledJsonSchemaV1 } from "../../function/domain/contract.js";
import type { ExactRef } from "../../kernel/identity.js";

export type ProviderMessagePart =
  | Readonly<{ readonly kind: "text"; readonly text: string }>
  | Readonly<{
      readonly kind: "resource";
      readonly ref: ExactRef<"result-resource">;
      readonly mediaType: string;
    }>
  | Readonly<{
      readonly kind: "tool_call";
      readonly toolCallId: string;
      readonly name: string;
      readonly argumentsText: string;
    }>
  | Readonly<{
      readonly kind: "tool_result";
      readonly toolCallId: string;
      readonly text?: string;
      readonly resourceRef?: ExactRef<"result-resource">;
    }>;

export interface ProviderMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly ProviderMessagePart[];
}

export interface ProviderToolDefinition {
  readonly toolRef: ExactRef<"tool">;
  readonly name: string;
  readonly description: string;
  /** Accepted ITEM-05 compiler output; Provider does not recanonicalize the dialect. */
  readonly inputSchema: CompiledJsonSchemaV1;
}

export type ProviderToolChoice =
  | Readonly<{ readonly kind: "auto" | "none" | "required" }>
  | Readonly<{ readonly kind: "exact_tool"; readonly toolRef: ExactRef<"tool"> }>;

export interface ProviderRequestOptions {
  readonly maxOutputTokens?: number;
  readonly temperature?: number;
  readonly topP?: number;
  readonly stopSequences?: readonly string[];
  readonly seed?: number;
  readonly toolChoice?: ProviderToolChoice;
  readonly parallelToolCalls?: boolean;
  readonly reasoningEffort?: "high" | "low" | "medium" | "minimal" | "xhigh";
}

export type ProviderStructuredOutput =
  | Readonly<{ readonly kind: "none" }>
  | Readonly<{
      readonly kind: "native_required" | "validated_json";
      readonly outputContract: ExactRef<"contract">;
      readonly compiledSchema: CompiledJsonSchemaV1;
    }>;

export interface CanonicalModelRequest {
  readonly schemaVersion: 1;
  readonly callId: string;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly providerModelName: string;
  readonly messages: readonly ProviderMessage[];
  readonly toolDefinitions: readonly ProviderToolDefinition[];
  readonly structuredOutput: ProviderStructuredOutput;
  readonly options: ProviderRequestOptions;
  readonly modelCapabilityFingerprint: `sha256:${string}`;
  readonly optionResolutionFingerprint: `sha256:${string}`;
}

export interface ProviderWireRequest {
  readonly routeKey: string;
  readonly method: "POST";
  readonly publicHeaders: readonly Readonly<{
    readonly name: string;
    readonly value: string;
  }>[];
  readonly body: Uint8Array;
  readonly bodyDigest: `sha256:${string}`;
}

export type ProviderWireFrame =
  | Readonly<{
      readonly sequence: number;
      readonly kind: "response_start";
      readonly status: number;
      readonly publicHeaders: readonly Readonly<{
        readonly name: string;
        readonly value: string;
      }>[];
    }>
  | Readonly<{
      readonly sequence: number;
      readonly kind: "body";
      readonly bytes: Uint8Array;
    }>
  | Readonly<{ readonly sequence: number; readonly kind: "response_end" }>;

export interface ProviderFailure {
  readonly code:
    | "AUTH"
    | "RATE_LIMIT"
    | "INVALID_REQUEST"
    | "CONTENT_FILTER"
    | "UNAVAILABLE"
    | "TIMEOUT"
    | "PROTOCOL"
    | "UNKNOWN";
  readonly retryEligible: boolean;
  readonly dispatchKnown: boolean;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly causeRef?: string;
}

export type ProviderCancellationReason =
  | "caller"
  | "connect_timeout"
  | "idle_timeout"
  | "total_timeout";

export type CanonicalModelEvent =
  | Readonly<{ readonly kind: "started" }>
  | Readonly<{ readonly kind: "text_delta"; readonly text: string }>
  | Readonly<{ readonly kind: "reasoning_metadata"; readonly summary: string }>
  | Readonly<{
      readonly kind: "tool_call_delta";
      readonly callId: string;
      readonly name?: string;
      readonly argumentsText?: string;
    }>
  | Readonly<{
      readonly kind: "usage";
      readonly inputTokens: number | null;
      readonly outputTokens: number | null;
      readonly provenance: "reported" | "estimated" | "unknown";
    }>
  | Readonly<{
      readonly kind: "finished";
      readonly finishReason: "stop" | "length" | "tool_calls";
    }>
  | Readonly<{ readonly kind: "failed"; readonly failure: ProviderFailure }>
  | Readonly<{ readonly kind: "cancelled"; readonly reason: ProviderCancellationReason }>;

export type CanonicalModelResult =
  | Readonly<{
      readonly terminal: "finished";
      readonly finishReason: "stop" | "length" | "tool_calls";
      readonly usage?: Readonly<{
        readonly inputTokens: number | null;
        readonly outputTokens: number | null;
        readonly provenance: "reported" | "estimated" | "unknown";
      }>;
      readonly resultFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      readonly terminal: "failed";
      readonly failure: ProviderFailure;
      readonly resultFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      readonly terminal: "cancelled";
      readonly reason: ProviderCancellationReason;
      readonly resultFingerprint: `sha256:${string}`;
    }>;

export function validateCanonicalModelRequest(
  input: unknown,
): Readonly<CanonicalModelRequest>;
export function validateProviderWireRequest(
  input: unknown,
): Readonly<ProviderWireRequest>;
export function validateProviderWireFrame(input: unknown): Readonly<ProviderWireFrame>;
export function validateCanonicalModelEvents(
  input: unknown,
): readonly CanonicalModelEvent[];
export function validateProviderFailure(input: unknown): Readonly<ProviderFailure>;
```

`CanonicalModelResult` 不含 `ResultResource` ref：只有 ITEM-04 可以创建/持久化正文资源。Adapter 只发受控 delta/terminal facts；未来 ModelCall 把它们交给 ITEM-04。

### 4.3 Adapter Port 与 registry

```ts
export interface ProviderStreamState {
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly callId: string;
  readonly phase:
    | "awaiting_response"
    | "streaming"
    | "ended"
    | "failed"
    | "cancelled";
  readonly nextWireSequence: number;
  readonly bufferedBytes: number;
  readonly terminalEventEmitted: boolean;
  readonly stateDigest: `sha256:${string}`;
}

export interface PreparedProviderCall<
  State extends ProviderStreamState = ProviderStreamState,
> {
  readonly request: ProviderWireRequest;
  readonly state: State;
}

export interface ProviderTransition<
  State extends ProviderStreamState = ProviderStreamState,
> {
  readonly state: State;
  readonly events: readonly CanonicalModelEvent[];
}

export interface ProviderAdapter<
  State extends ProviderStreamState = ProviderStreamState,
> {
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  prepare(input: CanonicalModelRequest): PreparedProviderCall<State>;
  consume(frame: ProviderWireFrame, state: State): ProviderTransition<State>;
  cancel(reason: ProviderCancellationReason, state: State): ProviderTransition<State>;
  finalize(state: State): CanonicalModelResult;
  classify(error: unknown): ProviderFailure;
}

export interface ProviderAdapterRegistry {
  attach(input: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly adapter: ProviderAdapter;
  }>): ProviderAttachmentReceipt;
  detach(input: Readonly<{
    readonly ref: ExactRef<"provider-adapter">;
    readonly expectedDescriptorDigest: `sha256:${string}`;
  }>): void;
  resolve(input: Readonly<{
    readonly ref: ExactRef<"provider-adapter">;
    readonly expectedDescriptorDigest: `sha256:${string}`;
  }>): ProviderAdapter;
}

export function createProviderAdapterRegistry(input: Readonly<{
  readonly runtimeInstanceId: string;
}>): ProviderAdapterRegistry;
```

### 4.4 固定算法与控制顺序

#### 4.4.1 Closed validation

1. 所有 unknown input 只接受 ordinary plain object / ordinary dense array / primitive / exact `Uint8Array`。必须拒绝 missing/extra/symbol/inherited/accessor/class/explicit `undefined`/cycle/coercion、non-finite、negative zero 和 unsafe integer。
2. 返回 object 与普通 array 都 detached、递归 frozen。`Uint8Array` 无法可靠物理 freeze，因此每个 seam 必须 fresh copy、进入相邻 digest，并在下一 consumer 使用前复算；不得保留 caller view。
3. string 必须 well-formed Unicode。所有长度规则按 UTF-8 bytes；排序只用 UTF-16 code-unit comparator，不用 `localeCompare`。
4. `CompiledJsonSchemaV1` 必须来自 accepted ITEM-05 Contract source；本任务只 closed-copy其公开 shape并保留 `schemaDialect/schema/schemaCanonicalJson/schemaFingerprint/metrics`。不得重新声明 `JsonSchema`、允许 keyword、canonicalizer 或 schema fingerprint。

#### 4.4.2 Descriptor、binding 与 attachment identity

1. `providerId`：1～128 bytes，regex `^[a-z0-9]+(?:[._-][a-z0-9]+)*$`。`semanticVersion`：1～64 bytes，exact SemVer 2.0.0；不接受 `v` prefix、range、trim或 leading zero。fingerprint exact `^sha256:[a-f0-9]{64}$`。
2. capability arrays 必须按第 3.1 节 union 的书写顺序形成唯一 subset；未声明即不支持。numeric range finite 且 `min <= max`；stop limits为positive safe integer。
3. descriptor canonical JSON固定 key order：`protocolVersion,providerId,semanticVersion,implementationFingerprint,capabilities`；capabilities固定 `input,streaming,toolCalls,nativeStructuredOutput,reasoningMetadata,options`；options固定 `temperature,topP,stopSequences,seed,toolChoice,parallelToolCalls,reasoningEfforts`，optional absent在 canonical projection 中写 `null`。UTF-8、无 whitespace/newline。
4. `descriptorDigest = sha256Digest(UTF8("prologue-provider-adapter-descriptor-v1\0") || descriptorCanonicalJsonBytes)`。
5. adapter ref preimage是 UTF-8 `"prologue-provider-adapter-ref-v1\0" + providerId + "\0" + semanticVersion`；ref exact `{kind:"provider-adapter",id:"provider-adapter:" + <digest hex>,revision:1}`。
6. binding exact为 `{schemaVersion:1,adapterRef,descriptor,descriptorDigest}`。`validateProviderAdapterBinding` closed-parse并重算 descriptor/ref/digest；任一 drift 为 `PROVIDER_INVALID`。Binding只证明 durable descriptor identity，不证明 callback 当前 attached。
7. registry attach先验证 factory input、input descriptor、`adapter.descriptor` canonical bytes和 object identity。same object + same descriptor返回 byte-equivalent原 receipt；same providerId+semanticVersion但不同 implementation fingerprint为 `PROVIDER_VERSION_CONFLICT`；同 ref 下 descriptor/object mismatch或同 object改投另一 identity为 `ATTACHMENT_MISMATCH`。
8. detach 保留当前 registry 内 tombstone。same ref+digest重复 detach 是 no-op；其他 mismatch、resolve tombstone、同 registry reattach tombstone均 `ATTACHMENT_MISMATCH`。新 Runtime 创建新 registry后可以 exact reattach durable binding。
9. receipt digest绑定 ref、runtimeInstanceId、descriptorDigest、implementationFingerprint；registry只使用 `Map`/`WeakMap` 保存当前进程 attachment与tombstone，不读 Store/clock/random/environment/network。

#### 4.4.3 Canonical request 与 wire envelope

1. `callId` 为 1～128 safe ASCII bytes。`adapterRef`、descriptor digest必须与 resolve input exact。`providerModelName`为1～128 bytes，regex `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`，不得从Model ref/provider/endpoint/environment猜测。
2. messages 数量 `1..1024`；每条 parts `1..256`；inline text/arguments每项最大262144 UTF-8 bytes。`tool_call`只允许assistant，`tool_result`只允许tool；call id 1～128 safe ASCII且request内唯一配对。Tool name regex `^[A-Za-z_][A-Za-z0-9_-]{0,63}$`。
3. resource part只携带 exact `ResultResource` ref + mediaType metadata，不含body/base64/path。具体 P0 adapter可明确拒绝resource，但不得读取资源或静默丢弃。
4. Tool name/ref唯一。其 `inputSchema.schemaFingerprint`直接使用ITEM-05 fingerprint。Structured output `none`不携带schema；其他 variant必须有 exact Contract ref与ITEM-05 compiled schema。Concrete adapter wire只消费`inputSchema.schema` / `compiledSchema.schema`，request/state/result关联沿用对应`schemaFingerprint`；不得对compiled envelope或raw schema复算`prologue-model-*-schema-v1`等第二schema fingerprint。Adapter只按自身 capability映射，不得降级或改写 schema identity。
5. options是 effective closed values：token `1..2147483647`；temperature `0..2`；topP `0..1`；stop最多16项且每项1～4096 bytes；seed为safe integer；requested field必须同时被 descriptor与frozen Model capability允许。否则 `PROVIDER_CAPABILITY_INVALID`，wire request count `0`。
6. prepared request routeKey为1～128 safe token、method固定POST、header最多64项。header name regex `^[a-z0-9][a-z0-9-]{0,127}$`，value 0～4096 safe ASCII bytes，禁止 `authorization|proxy-authorization|cookie|set-cookie|x-api-key`。不得包含endpoint/credential/secret。
7. body为1～1048576 copied bytes；`bodyDigest = sha256Digest(UTF8("prologue-provider-wire-body-v1\0") || body)`。Host dispatch前必须复算。caller mutation导致零 dispatch并进入安全失败，而不是重算接受新值。
8. wire exact sequence：`response_start(sequence=0)`一次，随后零或多个连续body，最后exact next `response_end`。status integer `100..599`；body每frame `1..65536` bytes；partial buffer最多262144 bytes；单次consume最多256 events。
9. gap/duplicate/reorder/body-before-start/second-start/frame-after-terminal/overflow/invalid state digest产生单一 `failed(PROTOCOL)` terminal，不repair、skip、truncate或retry。`classify`对任意 unknown只返回closed failure，不抛raw cause。

#### 4.4.4 Cancel、terminal race 与 finalize

1. `prepare`返回 `awaiting_response,nextWireSequence=0,bufferedBytes=0,terminalEventEmitted=false` 的initial state；caller不能自行mint/reset/rewind state。
2. `cancel(reason,state)` 在 `awaiting_response|streaming` 时产生一次 `cancelled(reason)`、phase=`cancelled`、terminalEventEmitted=`true`。重复cancel返回同state、events=`[]`。
3. `cancel`发生在 `ended|failed` 后为 no-op；cancel先发生时，后到frame只返回同cancelled state、events=`[]`。顺序以single ModelCall orchestrator交给adapter的调用顺序为准，因此cancel/finish race最多一个terminal。
4. Adapter cancel只终止parser state；真正的Host abort由未来 network owner执行。本页的cancel success不能证明请求未dispatch或远端未计费。
5. `finalize`只接受 `ended|failed|cancelled`。提前finalize返回 deterministic `failed(PROTOCOL)` result，不把partial output当成功。finalize重复调用同一terminal state必须 byte-equivalent且无新event/effect。
6. Provider result不携带raw body、header、error、prompt、response或ResultResource ref。`ProviderFailure.retryEligible`只是事实；本页永不自动retry。

#### 4.4.5 Error 与恢复

`ProviderProtocolError` enumerable own keys exact为 `code,retry,recovery`，`name/message`分别为 `ProviderProtocolError` / code，`stack=undefined`，没有 cause/context/path/raw input。policy exact：

| Code | recovery | 场景 |
|---|---|---|
| `PROVIDER_INVALID` | `fix_input` | descriptor/request/frame/binding/registry input shape或identity非法 |
| `PROVIDER_CAPABILITY_INVALID` | `fix_input` | capability set/range/schema/option不满足 |
| `PROVIDER_VERSION_CONFLICT` | `recompose_runtime` | 同providerId+semanticVersion出现不同implementation fingerprint |
| `ATTACHMENT_MISMATCH` | `recompose_runtime` | object/descriptor/ref/digest/tombstone不匹配 |

恢复边界：

- attach/detach只有process-local effect；进程崩溃后从 durable binding + composition exact reattach，不恢复旧object或receipt。
- prepare完成但Host尚未dispatch时，可由future orchestrator从同一frozen request重做；本页没有外部effect。
- 一旦Host可能dispatch或已收到frame，进程崩溃后不得靠本协议自动重放。future ITEM-04/12把Attempt标记unknown/reconciliation required并用原外部ledger处理。
- typed-byte/state drift只终止当前parser；不得以新的state/body digest继续。
- raw Provider protocol drift进入对应 concrete adapter Contract review，不能放宽本 canonical contract。

## 5. Contract

### CTR-ITEM-03-001

- **Surface：** internal Provider canonical request/event/result/failure、descriptor/binding、adapter Port与process-local registry；不从package entrypoint导出。
- **输入 / 输出：** exact descriptor产生durable binding或current-Runtime attachment receipt；Model-independent request携带ITEM-05 compiled schema并产生bounded wire request；ordered frame或cancel产生single-terminal canonical events/result。
- **稳定错误：** `PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`、`PROVIDER_CAPABILITY_INVALID`、`ATTACHMENT_MISMATCH`；stream/runtime protocol failure只用closed `ProviderFailure`。
- **Mock / 消费方：** scripted adapter/stream；Runtime composition、Model Admin、ModelCall与WO-002/003/004。
- **版本：** adapter protocol `1.0`；binding/request/fixture schema `1`；implementation fingerprint exact。

## 6. 行为与边界

### 6.1 Closed fixtures

#### 6.1.1 FX-ITEM-03-017 generic contract fixture

`provider-contract-v1.json` root own keys exact为 `schemaVersion,fixtureId,cases`，值为schema `1`、fixture id `FX-ITEM-03-017` 与以下恰好18个有序case：

```text
descriptor-valid
descriptor-extra-key
capability-order-invalid
binding-roundtrip
binding-drift
attach-replay
attach-version-conflict
attach-object-mismatch
detach-tombstone
request-schema-owner
request-byte-copy
wire-happy-path
wire-gap
wire-duplicate
wire-overflow
finalize-early
cancel-before-start
cancel-finish-race
```

每个case own keys exact为 `caseId,kind,input,expected`；`caseId`与`kind`同值。`input`与`expected`必须是closed JSON value且禁止 `$ref`/patch/default/merge DSL。digest/ref/fingerprint expected必须是literal，不在fixture load时从candidate output回填。运行时无法用JSON表达的 accessor/symbol/class/typed-byte mutation/raw Error redaction，由focused test用test-local constructor补齐。

#### 6.1.2 三个 raw stream JSONL

每个JSONL的第一非空行是closed header：

```ts
type ProviderStreamFixtureHeader = Readonly<{
  kind: "fixture";
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-001" | "FX-ITEM-03-002" | "FX-ITEM-03-003";
  protocol:
    | "openai-chat-completions-v1"
    | "anthropic-messages-v1"
    | "openai-compatible-chat-completions-v1";
  metadata: Readonly<{ brandHint: null | "deepseek-fixture-only" }>;
}>;
```

后续每行 own keys exact `kind,frame`，kind=`wire_frame`。frame为以下JSON representation，test以`TextEncoder`把`bodyUtf8`转成`Uint8Array`；不允许base64/path/file indirection：

```ts
type JsonProviderWireFrame =
  | Readonly<{
      sequence: number;
      kind: "response_start";
      status: number;
      publicHeaders: readonly Readonly<{ name: string; value: string }>[];
    }>
  | Readonly<{ sequence: number; kind: "body"; bodyUtf8: string }>
  | Readonly<{ sequence: number; kind: "response_end" }>;
```

- `FX-ITEM-03-001` exact positive语义为 start → text delta → stop → final empty-choice reported usage → `[DONE]` → end。
- `FX-ITEM-03-002` exact positive语义为 start → `message_start` → content block start → ping → text delta → block stop → cumulative usage/stop → `message_stop` → end。
- `FX-ITEM-03-003` exact positive语义为 start → reasoning delta → text delta → stop → final reported usage → `[DONE]` → end；只有header metadata可含`brandHint="deepseek-fixture-only"`，runtime source不得读取。

三份fixture只证明closed synthetic bytes可被后续adapter消费，不证明parser、network、credential、endpoint或live Provider。

### 6.2 Allowlist 与永久禁区

#### 6.2.1 唯一允许修改的九个文件

1. `packages/sdk/src/model/domain/provider.ts`
2. `packages/sdk/src/model/domain/canonical-model.ts`
3. `packages/sdk/src/model/ports/provider-adapter.ts`
4. `packages/sdk/src/model/application/provider-adapter-registry.ts`
5. `packages/sdk/test/fixtures/item-03/provider-contract-v1.json`
6. `packages/sdk/test/fixtures/item-03/openai-stream-v1.jsonl`
7. `packages/sdk/test/fixtures/item-03/anthropic-stream-v1.jsonl`
8. `packages/sdk/test/fixtures/item-03/openai-compatible-deepseek-v1.jsonl`
9. `packages/sdk/test/item-03/provider-contract.test.ts`

开工时九项预期均不存在；若任一已被其他 Action 创建或包含不属于本WO的实现，停止并由维护者裁决，不覆盖。

#### 6.2.2 永久禁止

- 任何其他 production/test/fixture、docs、package/lock/tsconfig/API report、Rust/Tauri、Host、Admin、Operation、public/testing entrypoint。
- provider SDK、fetch/network、endpoint/header/credential injection、environment/file/Store/clock/random、global plugin callback或durable registry。
- 第二 `ExactRef`、`JsonSchema`、schema compiler/canonicalizer/fingerprint、SHA、Runtime identity、Model registry、Operation/Event/ResultResource owner。
- OpenAI/Anthropic/compatible request/SSE parser；这些分别由 WO-002/003/004 实现。
- source SHA、checksum manifest、模型名称/reasoning档位 gate、独立治理测试、全树snapshot/zero-drift/evidence目录。
- raw error/frame/header/body/prompt/response/secret进入public error、receipt、fixture expected或log。

## 7. 验收

### 7.1 必须覆盖的行为

focused test必须直接覆盖：

1. 四fixture closed root/line schema、case顺序、敏感词与raw frame sequence；
2. descriptor正向与shape/capability/SemVer/fingerprint边界；
3. binding construct/validate/restart-data roundtrip与ref/digest/extra drift；
4. attach replay、version conflict、object mismatch、detach replay/tombstone/new-runtime reattach；
5. canonical request的Model-independent shape、accepted ITEM-05 compiled schema消费、role/Tool/resource/options边界；
6. body/frame copy与digest tamper、header/size/sequence/phase/event limits；
7. happy stream、gap/duplicate/reorder/overflow/finalize-early；
8. cancel before start、cancel while streaming、cancel/finish order race、late frame与repeated finalize；
9. unknown Error含auth/prompt/response/stack时只产生closed error/failure；
10. registry、validator、adapter scripted calls均无I/O、retry或public export。

### 7.2 Exact commands

全部命令 `cwd=/Users/yijunwang/code/prologue`，expected exit `0`。

1. **VAL-ITEM-03-011 focused Vitest**（timeout 180s）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-03/provider-contract.test.ts"]
```

2. **VAL-ITEM-03-012 strict direct TypeScript**（timeout 180s）：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/model/domain/provider.ts","packages/sdk/src/model/domain/canonical-model.ts","packages/sdk/src/model/ports/provider-adapter.ts","packages/sdk/src/model/application/provider-adapter-registry.ts","packages/sdk/test/item-03/provider-contract.test.ts"]
```

3. **VAL-ITEM-03-012-A scoped whitespace**（timeout 60s）：

```json
["git","diff","--check","--","packages/sdk/src/model/domain/provider.ts","packages/sdk/src/model/domain/canonical-model.ts","packages/sdk/src/model/ports/provider-adapter.ts","packages/sdk/src/model/application/provider-adapter-registry.ts","packages/sdk/test/fixtures/item-03/provider-contract-v1.json","packages/sdk/test/fixtures/item-03/openai-stream-v1.jsonl","packages/sdk/test/fixtures/item-03/anthropic-stream-v1.jsonl","packages/sdk/test/fixtures/item-03/openai-compatible-deepseek-v1.jsonl","packages/sdk/test/item-03/provider-contract.test.ts"]
```

不运行 downstream adapter tests、aggregate Item suite、clean consumer、live smoke、cargo、source checksum或全树diff gate。

### 7.3 Definition of Done

- [ ] 九个allowlist文件是全部产品diff；denylist零修改。
- [ ] Provider descriptor/binding/registry identity、error与recovery完全符合第3～4节。
- [ ] Canonical request不依赖未来Model source；Tool/structured schema只消费accepted ITEM-05 compiled type/fingerprint，wire只读取`compiled.schema`且不复算第二schema fingerprint。
- [ ] stream sequence、limits、typed-byte tamper、cancel/terminal race与finalize均single-terminal且无repair/retry。
- [ ] 四fixtures closed、synthetic、无secret/真实prompt/response/license污染；18个case全部命中。
- [ ] 第7.2节三条argv全部exit 0，无skip/todo/only/unhandled rejection/flaky retry。
- [ ] Handoff只报告九个changed paths、三条命令结果和unresolved；成功时unresolved exact为`无`。

## 8. 失败与恢复

- 页首不是 `ready / ready` 或 ITEM-05 source未accepted：产品写入为0，只报告这一 blocker。
- accepted ITEM-05 export迫使改变本页schema owner/interface/allowlist：把设计退回 `incomplete`，先由唯一 owner修订；不得建local alias/shim。
- 任一 validator/fixture/test失败：保留可检查的allowlist diff，不改需求、不删case、不把raw数据写入error。
- 若实现需要network、Host、credential、Operation/Event/Resource、Model/Admin或public export：立即停止，这是越界而非“缺少一个 helper”。
- parser状态崩溃后的恢复按第4.5节；没有dispatch evidence时不能由本页声明安全重放。
- 最终handoff不生成独立evidence/checksum目录，不修改roadmap或下游WO状态。

## 9. 开工顺序

1. 维护者先验收 `WO-ITEM-05-001` 并把本页改为 `ready / ready`。
2. 执行者直接核对第2.1节三个source export；不计算source SHA或全树snapshot。
3. fixture与focused test先建立closed oracle，再实现provider→canonical→port→registry。
4. 依次运行VAL-011、VAL-012、VAL-012-A；只修本页allowlist内的失败。
5. 对照第7.3节和实际diff自检后handoff；review accepted后再更新任务状态。
