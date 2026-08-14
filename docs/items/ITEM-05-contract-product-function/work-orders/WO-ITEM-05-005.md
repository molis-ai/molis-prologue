# WO-ITEM-05-005 PromptBuilder attachment lifecycle

> 本文件是本 Work Order 的唯一技术设计书。ITEM-03已通过WO-ITEM-03-009-A冻结message declaration owner；本任务现已实现并accepted。不得从历史SDK、未来run WO或聊天记录补猜callback、registry、error或owner语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-005` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 设计 blocker | `无`；ITEM-03 `ModelMessageInputV1` declaration/path/export已由`WO-ITEM-03-009-A ready/done`冻结并实现 |
| 执行 blocker | `无`；WO-003/004与ITEM-03 WO-009-A均已`done / accepted` |
| 验收结论 | 第二次 Sol final review：`ACCEPT` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-003` / `BEH-ITEM-05-002`、`BEH-ITEM-05-004`、`BEH-ITEM-05-009` |
| Attachment protocol target | `1` |

**验收裁决：`ready / done`，第二次 Sol final review=`ACCEPT`。** Lifecycle的callable、descriptor binding、ITEM-06 adapter、receipt/lease/detach、错误与fixture已按本页allowlist实现并accepted；callback invocation仍唯一归WO-008。Builder output所需ITEM-03-owned untrusted type、唯一source path与named export来自accepted WO-009-A。ITEM-05仍不能复制message/resource grammar或用`unknown`伪装typed API。

## 0. Accepted execution baseline

| ID | exact gap | 唯一owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-05-005-01` | 已关闭：WO-003/004与ITEM-03 WO-009-A均已`done / accepted` | ITEM-05 WO-004 owner | 无剩余动作；开工只需核actual accepted exports与本页allowlist |

当前验收事实：WO-003/004与WO-009-A source均accepted，本任务已严格按allowlist实现并通过第二次Sol final review。若其type/path/export以后漂移，由对应owner先修订；registry、receipt、error、fixture语义不静默改变。

## 1. 功能与目标

### 1.1 用户结果与唯一outcome

把App提供的typed PromptBuilder callable绑定到当前Runtime唯一ITEM-06 executable attachment registry：

```text
exact Product Function ref + prompt-builder descriptor + callable
→ closed input / descriptor validation
→ ITEM-05 kind-bound binding fingerprint
→ injected ITEM-06 registry attach
→ process-local PromptBuilderAttachmentReceiptV1

frozen Function descriptor + same exact ref
→ resolve one current use lease
→ WO-008持有原builder identity并负责调用
```

Product Function definition只持久化descriptor；callback、receipt、lease和runtime instance ID不持久化。Same descriptor + same function identity是safe retry；different function不能silent replace；restart后registry为空，必须exact reattach。

### 1.2 Adeptify classification

| 分类 | 裁决 |
|---|---|
| 迁移 | 不直接迁移源码；Adeptify builder是`build(TaskContext)` object并混入Agent/Tool/Skill/Memory/product prompt，不符合Prologue finite ProductFunction与ITEM-06 callable identity |
| 借鉴 | 保留“App-owned async builder在首个model dispatch前运行”和callback不持久化两个行为 |
| partial | typed input→model messages的用户结果可参考；Adeptify的PromptBundle、TaskContext、default prompt文案与ReAct tools不进入本任务 |
| greenfield | exact Function ref、kind-bound descriptor、process receipt/use lease、receipt-guarded detach、ABA/restart、safe error与fixture均为Prologue-owned |

不复制Adeptify源码或prompt文案，无VENDOR登记。

### 1.3 明确非目标

- 不调用builder，不读取builder own properties，不验证return，不处理throw/reject/timeout/cancel/late output；这些唯一归WO-008。
- 不实现或复制ITEM-03 message grammar、resource metadata/binding、canonicalizer、fingerprint或ModelCall。
- 不查询Function exists/current/latest/state，不实现Product Function Admin、prepare/run/replay/retry或public facade。
- 不创建第二Map/WeakMap/registry/cache、callback wrapper/bind、Clock/timer/signal controller或background cleanup。
- 不持久化callback/lease/receipt/runtime ID，不写Store、Host、Operation、Attempt、Event或ResultResource。
- 不新增package export、API report、dependency、lockfile、compat、产品schema/entity或结果归档。

## 2. 必要背景与系统边界

### 2.1 Owner与消费者

- ITEM-06 registry是callback slot、generation、receipt、lease sequence和detach linearization的唯一state owner。
- ITEM-05本Action是PromptBuilder descriptor/compiler、kind binding、lifecycle Port和domain error projection唯一owner。
- Runtime composition每个verified runtime instance只创建一个ITEM-06 registry并注入；App不能mint runtime ID。
- WO-006 ProductFunction definition只消费descriptor；不拥有callback或registry。
- WO-007只冻结exact Function/Contract/model/descriptor facts，不resolve、不持久化lease。
- WO-008每个new run在Provider dispatch前resolve一次、stack-hold lease，且唯一负责callback invocation、output outer validation、ITEM-03 resolution、deadline/cancel和dispatch fence。
- WO-011 harness与WO-013 facade只消费本domain surface；不得取得generic registry handle。
- ITEM-04仍是Operation/Attempt/Event/ResultResource/dispatch fence/terminal唯一owner。

### 2.2 Current accepted direct source

| Source | 本任务消费的exact fact | 状态 |
|---|---|---|
| `packages/sdk/src/kernel/identity.ts` | `ExactRef<"product-function">` | accepted |
| `packages/sdk/src/kernel/sha256.ts` | 唯一sync `sha256Digest` | accepted |
| `packages/sdk/src/kernel/admin/exact-ref.ts` | `validateExactRef`、canonical exact-ref bytes | accepted |
| `packages/sdk/src/kernel/admin/errors.ts` | accepted `ADMIN_INPUT_INVALID/ATTACHMENT_*/CONTRACT_MISMATCH` vocabulary | accepted |
| `packages/sdk/src/kernel/admin/attachment-registry.ts` | `ExecutableAttachmentRegistry`、attach/resolveUseLease/detach、receipt/lease/ABA/restart | accepted；ITEM-06 WO-006 done |
| `packages/sdk/src/model/domain/model-input.ts` | accepted WO-009-A唯一owner；required named `export type ModelMessageInputV1`，ITEM-05只type-import | accepted；source gate当前通过 |

不需要ITEM-03 Model resolution receipt source：第4.1节callback context只携带bounded exact `modelRef/source/digest` facts，由WO-008从届时accepted resolution result复制。ITEM-03 WO-009-A declaration source已accepted；WO-009的resource-use/fence实现不是本lifecycle production import或execution prerequisite。

### 2.3 完整调用链

```text
Runtime composition
→ future ProductFunctionApi.attachPromptBuilder（WO-013）
→ PromptBuilderAttachmentLifecycleV1（application）
→ compilePromptBuilderDescriptorV1 + binding SHA（domain）
→ PromptBuilderRegistryPortV1（narrow Port adapter）
→ injected ITEM-06 ExecutableAttachmentRegistry
→ frozen domain receipt / use lease / void detach

future WO-008 only:
frozen Function descriptor → resolve one lease → call builder
→ validate PromptBuilderOutputV1 → ITEM-03 ModelInputService
→ ITEM-04 dispatch fence → Provider
```

Attach可以是orphan process slot，不证明Function存在或active。真正use必须由后续frozen exact Function definition驱动；本Action不查repository。

## 3. 架构位置与调用链

### 3.1 唯一模块owner与conditional allowlist

| Conditional file | 唯一职责 | 永久禁止 |
|---|---|---|
| `packages/sdk/src/function/domain/prompt-builder.ts` | public-shaped descriptor/callable/output declarations、safe descriptor compiler、binding digest | message grammar、callback call、I/O、Clock、global state |
| `packages/sdk/src/function/ports/prompt-builder-registry.ts` | generic registry adapter与narrow lifecycle Port types | second registry/Map、invocation、Store、public facade |
| `packages/sdk/src/function/application/prompt-builder-attachments.ts` | closed wrapper/ref validation、lifecycle orchestration、domain receipt/error projection | Function lookup/Admin write、callback execute、timeout、message validation |
| `packages/sdk/test/fixtures/item-05/prompt-builder-attachment-v1.json` | closed binding/receipt/lease/race/restart oracle | prompt/input/output body、function source、path/secret |
| `packages/sdk/test/item-05/prompt-builder.test.ts` | independent digest/error/call-order/mutation test | second production registry、Host/durability claim、builder invocation |

本任务accepted产品diff恰好落在上表五个paths；没有扩大allowlist。后续维护若发现未知owner重叠必须停止并先做owner review。

### 3.2 Conditional public-shaped API

`prompt-builder.ts`将成为下列types的唯一source owner；`ModelMessageInputV1`必须从ITEM-03 accepted source以`import type { ModelMessageInputV1 } from "../../model/domain/model-input.js"`消费：

```ts
export interface PromptBuilderDescriptorV1 {
  readonly kind: "prompt_builder_v1";
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}

export interface PromptBuilderInvocationV1<TInput> {
  readonly functionRef: ExactRef<"product-function">;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly value: Readonly<TInput>;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelRef: ExactRef<"model">;
  readonly modelResolutionSource: "exact" | "purpose_binding";
  readonly modelResolutionReceiptDigest: `sha256:${string}`;
  readonly signal: AbortSignal;
}

export interface PromptBuilderOutputV1 {
  readonly schemaVersion: 1;
  readonly messages: readonly ModelMessageInputV1[];
}

export type PromptBuilderV1<TInput> = (
  input: Readonly<PromptBuilderInvocationV1<TInput>>,
) => Promise<Readonly<PromptBuilderOutputV1>>;

export interface PromptBuilderAttachmentInputV1<TInput> {
  readonly functionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly builder: PromptBuilderV1<TInput>;
}

export interface PromptBuilderAttachmentReceiptV1 {
  readonly definitionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly attachedAtRuntimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export type PromptBuilderAttachmentErrorV1 =
  | (Error & Readonly<{
      code: "FUNCTION_INVALID";
      retry: "never";
      recovery: "fix_input";
      issueRefs: readonly Readonly<{
        code: "FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID";
        path: string;
      }>[];
    }>)
  | (Error & Readonly<{
      code: "PROMPT_BUILDER_MISSING" | "PROMPT_BUILDER_FINGERPRINT_MISMATCH";
      retry: "after_reattach";
      recovery: "reattach";
      functionRef: ExactRef<"product-function">;
    }>)
  | (Error & Readonly<{
      code: "PROMPT_BUILDER_DUPLICATE";
      retry: "never";
      recovery: "reattach";
      functionRef: ExactRef<"product-function">;
    }>)
  | (Error & Readonly<{
      code: "CONTRACT_MISMATCH";
      retry: "never";
      recovery: "contract_review";
      functionRef: ExactRef<"product-function">;
    }>);

export function compilePromptBuilderDescriptorV1(
  input: unknown,
): PromptBuilderDescriptorV1;

export function promptBuilderBindingFingerprintV1(
  descriptor: PromptBuilderDescriptorV1,
): `sha256:${string}`;
```

Public protocol 1 only adds `attachPromptBuilder<TInput>(input): Promise<PromptBuilderAttachmentReceiptV1>` in WO-013；detach/hot replace与generic registry不公开。

### 3.3 Internal Port与application surface

```ts
export type PromptBuilderCallableV1 = PromptBuilderV1<never>;

export interface PromptBuilderUseLeaseV1<TInput = unknown> {
  readonly functionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly builder: PromptBuilderV1<TInput>;
}

export type PromptBuilderRegistryFaultV1 =
  | "missing" | "mismatch" | "duplicate" | "contract_mismatch";

export type PromptBuilderRegistryResultV1<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; fault: PromptBuilderRegistryFaultV1 }>;

export interface PromptBuilderRegistryPortV1 {
  attach(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
    builder: PromptBuilderCallableV1;
  }>): PromptBuilderRegistryResultV1<Readonly<{
    runtimeInstanceId: string;
    receiptDigest: `sha256:${string}`;
  }>>;
  resolveUseLease(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
  }>): PromptBuilderRegistryResultV1<Readonly<{
    attachmentReceiptDigest: `sha256:${string}`;
    leaseDigest: `sha256:${string}`;
    builder: PromptBuilderCallableV1;
  }>>;
  detach(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): PromptBuilderRegistryResultV1<undefined>;
}

export interface PromptBuilderAttachmentLifecycleV1 {
  attach<TInput>(input: PromptBuilderAttachmentInputV1<TInput>):
    PromptBuilderAttachmentReceiptV1;
  resolveUseLease<TInput>(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
  }>): PromptBuilderUseLeaseV1<TInput>;
  detach(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): void;
}

export function createPromptBuilderRegistryPortV1(
  registry: ExecutableAttachmentRegistry<"product-function", PromptBuilderCallableV1>,
): PromptBuilderRegistryPortV1;

export function createPromptBuilderAttachmentLifecycleV1(
  registry: PromptBuilderRegistryPortV1,
): PromptBuilderAttachmentLifecycleV1;
```

具体builder可安全擦除为`PromptBuilderV1<never>`，且该type没有可构造的invocation input；不得用
`unknown`参数扩宽、`any`、bind或wrapper。Resolve复验generic lease closed shape与`typeof callback ===
"function"`后，只允许一处type-only `as PromptBuilderV1<TInput>`恢复caller phantom type；不读function
property且不创建新identity。Focused test必须断言`Object.is(lease.builder, attachedBuilder)`。

## 4. 技术逻辑

### 4.1 Descriptor compiler与binding

`compilePromptBuilderDescriptorV1(unknown)`只由`prompt-builder.ts`导出。Descriptor closed own keys exact `kind,key,version,fingerprint`；拒绝missing/extra/symbol/inherited/accessor/class/array/coercion/explicit undefined，也拒绝trap抛错、unreadable或无法完成closed own-data复制/验证的Proxy。完全透明Proxy在JavaScript中与target不可区分，按其可观察plain-target语义验证，不声称检测Proxy identity。Kind exact；key UTF-8 `1..128`、version `1..64`，匹配`^[A-Za-z0-9][A-Za-z0-9._:@-]*$`；fingerprint exact lowercase SHA-256。返回fresh recursively frozen value。

Internal syntax error code exact `PROMPT_BUILDER_DESCRIPTOR_INVALID`，path `""|"/kind"|"/key"|"/version"|"/fingerprint"`；own enumerable keys exact `code,path`，message exact code、stack undefined、无cause/caller value。Application只识别closed shape，foreign throw为contract mismatch。

`UTF8`无BOM，`FRAME`是4-byte unsigned big-endian length + bytes。Production SHA只用accepted `sha256Digest`：

```text
promptBuilderBindingFingerprint = SHA256(
  UTF8("prologue-product-function-prompt-builder-binding-v1\0")
  || FRAME(UTF8("prompt_builder_v1"))
  || FRAME(UTF8(key))
  || FRAME(UTF8(version))
  || FRAME(UTF8(originalFingerprint))
)
```

Generic descriptor exact `{ref:functionRef,key,version,fingerprint:bindingFingerprint}`；之后receipt/lease bytes完全归ITEM-06，不复制其preimage。任一kind/key/version/original fingerprint/ref revision变化必须改变domain/generic identity；callback identity不进digest。

### 4.2 Factory与method order

- Factory closed-validates injected Port once并返回frozen three-method lifecycle；不创建registry或持有第二state。
- Attach：wrapper → exact ref → descriptor → callable → binding SHA → Port attach once → validate/project receipt。Local invalid/hash failure Port calls 0。
- Resolve：wrapper → exact ref → descriptor → binding SHA → Port resolve once → validate receipt/lease/callback identity → project fresh lease。绝不调用builder。
- Detach：wrapper → exact ref → descriptor → expected receipt digest → binding SHA → Port detach once → return void。
- Application inputs own keys exact：attach `functionRef,descriptor,builder`；resolve `functionRef,descriptor`；detach `functionRef,descriptor,expectedAttachmentReceiptDigest`。
- Metadata fresh detached/frozen；opaque builder保持原identity且不freeze/read/hash/serialize。Use lease不暴露runtime instance ID、generic descriptor或binding fingerprint。

### 4.3 Errors与precedence

| Trigger/source | Stable code | retry / recovery |
|---|---|---|
| local wrapper/ref/descriptor/callback/digest invalid | `FUNCTION_INVALID` + singleton `FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID` issue | `never / fix_input` |
| helper/hash/generic result impossible；generic `CONTRACT_MISMATCH/ADMIN_INPUT_INVALID` | `CONTRACT_MISMATCH` | `never / contract_review` |
| generic `ATTACHMENT_MISSING` | `PROMPT_BUILDER_MISSING` | `after_reattach / reattach` |
| generic `ATTACHMENT_MISMATCH` | `PROMPT_BUILDER_FINGERPRINT_MISMATCH` | `after_reattach / reattach` |
| generic `ATTACHMENT_DUPLICATE` | `PROMPT_BUILDER_DUPLICATE` | `never / reattach` |

Precedence：wrapper own-key → functionRef → descriptor `kind,key,version,fingerprint` → callback/detach digest → binding/result invariant。Proxy trap/unreadable root path `""`；paths RFC6901。

`FUNCTION_INVALID` enumerable keys exact `code,retry,recovery,issueRefs`。Other lifecycle errors enumerable keys exact `code,retry,recovery,functionRef`；ref fresh frozen。Name/message non-enumerable，message exact code，stack undefined；无cause/key/version/fingerprint/runtime ID/receipt/lease/callback/input/messages/secret。`PROMPT_BUILDER_THREW/TIMEOUT/PROMPT_OUTPUT_INVALID`永不由本Action产生。

### 4.4 State、concurrency与restart

- Same exact descriptor + same function identity重复/interleaved attach返回same receipt；different function稳定duplicate，old function仍current。
- Resolve先于detach时issued lease继续持有old function；detach先于resolve时future resolve missing。
- Detach必须带current receipt digest。Detach→reattach new function后，old digest不能删除new generation。
- Same Function id different revision是distinct slot；无latest/name lookup或automatic fallback。
- Process crash丢失slot/receipt/lease；new Runtime resolve missing，exact reattach后new receipt。Durable Function不删除。
- 三methods sync且无I/O/timer。Pre-call cancel由caller不调用表达；return后fact已linearize，不伪造rollback。

## 5. Contract

### CTR-ITEM-05-003

**Surface：** conditional `PromptBuilderDescriptorV1`、typed callable/output、builder-specific receipt/use lease、sync lifecycle与ITEM-06 adapter；public protocol later只投影async attach。

**输入 / 输出：** exact Product Function ref + descriptor + same opaque function → receipt；frozen exact ref/descriptor → typed lease；current receipt digest → void detach。Attach不查询或证明durable Function存在。

**稳定错误：** 第4.3节五个lifecycle codes/policies。Builder throw/timeout/output invalid归WO-008，generic/raw error不穿透。

**Mock / 消费方：** focused test用accepted production ITEM-06 registry与synthetic functions A/B；WO-006只消费descriptor，WO-007只冻结facts，WO-008 resolve/invoke，WO-011/013消费domain/public projection。Mock不声称callback purity/sandbox、Host identity、durability、deadline preemption或cross-process lease。

**版本：** attachment protocol `1`、output wrapper schema `1`。改变callable representation、descriptor kind、binding preimage、generic mapping、error trigger、orphan semantics、linearization、detach guard、restart或message type owner均为breaking/security review。

## 6. 行为与边界

### 6.1 Behavior matrix

| 类别 | 场景 | exact outcome |
|---|---|---|
| Happy | attach→resolve→detach | receipt/lease exact；builder calls 0；detach后resolve missing |
| Retry | same descriptor + same function | same receipt；generation一次；no wrapper |
| Duplicate | same descriptor + different function | duplicate；old function仍resolve |
| Mismatch | kind/version/fingerprint drift | stable mismatch；old slot不替换 |
| Exact ref | same id different revision | distinct slot；never latest |
| Orphan | no durable Function | attach可成功但不是use proof；repository calls 0 |
| Linearization | resolve/detach两种winner | old lease retained或resolve missing |
| ABA | detach→reattach→old detach | old guard mismatch；new function保留 |
| Restart | new Runtime empty | resolve missing；reattach后new receipt |
| Redaction | function/private marker/Proxy | no function text/marker/stack/raw error |

### 6.2 Invocation handoff，非本Action实现

- WO-008 only在new run且无existing dispatch/terminal fact时resolve一次。
- WO-008构造第3.2节context和AbortSignal，调用builder最多一次；ACT-005不构造/read context。
- Return先验证outer exact `schemaVersion,messages`，再交accepted ITEM-03 service；ITEM-05不建第二message canonicalizer。
- `ResolvedModelInputV1.messagesFingerprint`及durable dispatch fence归ITEM-03/04/WO-008。Fence后crash不得重新build/request。

### 6.3 Security

- Callback opaque：不读name/length/prototype/keys/toString，不bind/freeze/clone/hash/serialize/call。
- No Runtime/Host/Tool/Store/Provider adapter/Clock/random/repository handles由lifecycle注入callback。
- App closure本身是explicit trust boundary；本层不声称sandbox/purity/content attestation。
- Error/log/fixture不含function、input、message、prompt、secret、path、owner或raw generic result。

## 7. 验收

### 7.1 Conditional five-file allowlist

Accepted实现的write allowlist恰好为：

1. `packages/sdk/src/function/domain/prompt-builder.ts`
2. `packages/sdk/src/function/ports/prompt-builder-registry.ts`
3. `packages/sdk/src/function/application/prompt-builder-attachments.ts`
4. `packages/sdk/test/fixtures/item-05/prompt-builder-attachment-v1.json`
5. `packages/sdk/test/item-05/prompt-builder.test.ts`

Denylist：其他ITEM-05 source/test/fixture、ITEM-03/04/06 source、Function repository/Admin/run、public/testing entrypoint、Host/Rust/Tauri、package/lock/config/export/API report、artifact/evidence/vendor/migration。Missing upstream export由owner修订，不扩大allowlist。

### 7.2 FX-ITEM-05-013

Fixture root keys exact `schemaVersion,fixtureId,descriptors,attachCases,useDetachCases,restartCases,invalidCases`；version `1`、ID `FX-ITEM-05-013`。Counts/order exact：

```text
descriptors 4:
base,version-drift,fingerprint-drift,revision-drift

attachCases 4:
same-callback,different-callback,version-drift,fingerprint-drift

useDetachCases 5:
two-resolves,resolve-then-detach,detach-then-resolve,aba,revision-isolation

restartCases 2:
restart-missing,restart-reattach

invalidCases 12:
wrapper-missing,wrapper-extra,wrapper-accessor,wrapper-inherited,
wrapper-proxy-throw,ref-invalid,kind-invalid,key-invalid,version-invalid,
fingerprint-invalid,callback-non-callable,receipt-digest-invalid
```

Baseline ref exact `{kind:"product-function",id:"prompt.fixture",revision:7}`；key `prompt.main`、kind `prompt_builder_v1`、version `1`、fingerprint `sha256:` + 64 `1`。Version/fingerprint/revision drift只改变对应field；Runtime IDs only `runtime-fixture-a/b`。

Expected rows exact：

| case | first / retry-or-resolve | callback / order | expected |
|---|---|---|---|
| `same-callback` | `base / base` | `builder-a / builder-a` | same receipt，success |
| `different-callback` | `base / base` | `builder-a / builder-b` | `PROMPT_BUILDER_DUPLICATE`，old builder remains |
| `version-drift` | `base / version-drift` | `builder-a / builder-a` | `PROMPT_BUILDER_FINGERPRINT_MISMATCH` |
| `fingerprint-drift` | `base / fingerprint-drift` | `builder-a / builder-a` | `PROMPT_BUILDER_FINGERPRINT_MISMATCH` |
| `two-resolves` | `base / base` | two resolves | two success leases，lease sequence `1 / 2`，same builder |
| `resolve-then-detach` | `base / base` | resolve → detach → resolve | success lease → detach success → missing |
| `detach-then-resolve` | `base / base` | detach → resolve | detach success → missing，lease count 0 |
| `aba` | `base / base` | attach A → detach → attach B → old detach → resolve | old detach mismatch；resolve B，generation 2 |
| `revision-isolation` | `base / revision-drift` | attach revision 7 → resolve revision 8 | missing；revision 7 remains |
| `restart-missing` | `base` | runtime A → fresh runtime B | missing |
| `restart-reattach` | `base` | runtime A → fresh runtime B → attach same builder | new receipt/lease，success |

| invalid case | method | target / variant | issue path |
|---|---|---|---|
| `wrapper-missing` | `attach` | `wrapper / missing` | `/builder` |
| `wrapper-extra` | `attach` | `wrapper / extra` | `/extra` |
| `wrapper-accessor` | `attach` | `wrapper / accessor` | `/builder` |
| `wrapper-inherited` | `attach` | `wrapper / inherited` | `/functionRef` |
| `wrapper-proxy-throw` | `attach` | `wrapper / proxy-throw` | `""` |
| `ref-invalid` | `attach` | `functionRef / ref` | `/functionRef` |
| `kind-invalid` | `attach` | `descriptor / kind` | `/descriptor/kind` |
| `key-invalid` | `attach` | `descriptor / key` | `/descriptor/key` |
| `version-invalid` | `attach` | `descriptor / version` | `/descriptor/version` |
| `fingerprint-invalid` | `attach` | `descriptor / fingerprint` | `/descriptor/fingerprint` |
| `callback-non-callable` | `attach` | `callback / non-callable` | `/builder` |
| `receipt-digest-invalid` | `detach` | `expectedAttachmentReceiptDigest / receipt-digest` | `/expectedAttachmentReceiptDigest` |

全部invalid rows expected code `FUNCTION_INVALID`、issue code
`FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID`、generic calls 0。

Expected binding/receipt/lease digests全部literal lowercase SHA。Test-local Node SHA oracle先复算literal再dynamic import candidate；不得从production helper输出生成expected。Callbacks只由labels `builder-a/b`在test创建，own property getter会throw；fixture无function、prompt、message、input或private marker。

Invalid paths order exact `/builder,/extra,/builder,/functionRef,"",/functionRef,/descriptor/kind,/descriptor/key,/descriptor/version,/descriptor/fingerprint,/builder,/expectedAttachmentReceiptDigest`；generic calls恒0。

核心mutants：object wrapper/bind、binding漏kind/fingerprint、preimage漏field/换序、直接透传original fingerprint、Function latest lookup、different function overwrite、message-based error mapping、detach无receipt guard、issued lease被detach改写、callback读取/调用/serialize、module-local registry、ACT-005产生timeout/output error。每项至少被一个named case杀死，不增加低价值regex mutant。

### 7.3 Direct gates

全部`cwd=/Users/yijunwang/code/prologue`、`CI=1 NO_COLOR=1`、timeout `180s`、expected exit `0`；不通过package-manager wrapper。Source gate与WO-004前置均已accepted；这些命令是本任务accepted实现的直接验收门。

1. Accepted source/export gate：

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';const q=[['packages/sdk/src/kernel/identity.ts',['export type ExactRef']],['packages/sdk/src/kernel/sha256.ts',['export function sha256Digest']],['packages/sdk/src/kernel/admin/exact-ref.ts',['export function validateExactRef']],['packages/sdk/src/kernel/admin/errors.ts',['export type AdminErrorCode','ATTACHMENT_MISSING','ATTACHMENT_MISMATCH','ATTACHMENT_DUPLICATE','CONTRACT_MISMATCH']],['packages/sdk/src/kernel/admin/attachment-registry.ts',['export interface ExecutableAttachmentRegistry','export function createExecutableAttachmentRegistry']],['packages/sdk/src/model/domain/model-input.ts',['export type ModelMessageInputPartV1','export type ModelMessageInputV1']]];for(const[p,x]of q){if(!existsSync(p))throw new Error('UPSTREAM_MISSING:'+p);const s=readFileSync(p,'utf8');for(const y of x)if(!s.includes(y))throw new Error('SURFACE:'+p+':'+y)}"]
```

2. Closed fixture gate：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/prompt-builder-attachment-v1.json','utf8')),e=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),id=a=>a.map(v=>v.caseId??v.descriptorId).join(','),d=/^sha256:[a-f0-9]{64}$/,one='sha256:'+'1'.repeat(64),two='sha256:'+'2'.repeat(64);if(!e(x,['schemaVersion','fixtureId','descriptors','attachCases','useDetachCases','restartCases','invalidCases'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-013'||id(x.descriptors)!=='base,version-drift,fingerprint-drift,revision-drift'||id(x.attachCases)!=='same-callback,different-callback,version-drift,fingerprint-drift'||id(x.useDetachCases)!=='two-resolves,resolve-then-detach,detach-then-resolve,aba,revision-isolation'||id(x.restartCases)!=='restart-missing,restart-reattach'||id(x.invalidCases)!=='wrapper-missing,wrapper-extra,wrapper-accessor,wrapper-inherited,wrapper-proxy-throw,ref-invalid,kind-invalid,key-invalid,version-invalid,fingerprint-invalid,callback-non-callable,receipt-digest-invalid')throw new Error('ROOT');const z=v=>JSON.stringify(v),de=[['base',7,'1',one],['version-drift',7,'2',one],['fingerprint-drift',7,'1',two],['revision-drift',8,'1',one]],ae=[['same-callback','base','base','builder-a','builder-a','SUCCESS'],['different-callback','base','base','builder-a','builder-b','PROMPT_BUILDER_DUPLICATE'],['version-drift','base','version-drift','builder-a','builder-a','PROMPT_BUILDER_FINGERPRINT_MISMATCH'],['fingerprint-drift','base','fingerprint-drift','builder-a','builder-a','PROMPT_BUILDER_FINGERPRINT_MISMATCH']],ue=[['two-resolves','base','base','two-resolves','SUCCESS|SUCCESS',''],['resolve-then-detach','base','base','resolve-then-detach','SUCCESS|PROMPT_BUILDER_MISSING','SUCCESS'],['detach-then-resolve','base','base','detach-then-resolve','PROMPT_BUILDER_MISSING','SUCCESS'],['aba','base','base','detach-reattach-old-detach','SUCCESS','SUCCESS|PROMPT_BUILDER_FINGERPRINT_MISMATCH'],['revision-isolation','base','revision-drift','revision-isolation','PROMPT_BUILDER_MISSING','']],re=[['restart-missing',false,'PROMPT_BUILDER_MISSING'],['restart-reattach',true,'SUCCESS']],ie=[['wrapper-missing','attach','wrapper','missing','/builder'],['wrapper-extra','attach','wrapper','extra','/extra'],['wrapper-accessor','attach','wrapper','accessor','/builder'],['wrapper-inherited','attach','wrapper','inherited','/functionRef'],['wrapper-proxy-throw','attach','wrapper','proxy-throw',''],['ref-invalid','attach','functionRef','ref','/functionRef'],['kind-invalid','attach','descriptor','kind','/descriptor/kind'],['key-invalid','attach','descriptor','key','/descriptor/key'],['version-invalid','attach','descriptor','version','/descriptor/version'],['fingerprint-invalid','attach','descriptor','fingerprint','/descriptor/fingerprint'],['callback-non-callable','attach','callback','non-callable','/builder'],['receipt-digest-invalid','detach','expectedAttachmentReceiptDigest','receipt-digest','/expectedAttachmentReceiptDigest']];if(z(x.descriptors.map(v=>[v.descriptorId,v.functionRef?.revision,v.version,v.fingerprint]))!==z(de)||x.descriptors.some(v=>v.functionRef?.kind!=='product-function'||v.functionRef?.id!=='prompt.fixture'||v.kind!=='prompt_builder_v1'||v.key!=='prompt.main'||!d.test(v.expectedBindingFingerprint))||z(x.attachCases.map(v=>[v.caseId,v.firstDescriptorId,v.retryDescriptorId,v.firstCallbackLabel,v.retryCallbackLabel,v.expected]))!==z(ae)||z(x.useDetachCases.map(v=>[v.caseId,v.initialDescriptorId,v.resolveDescriptorId,v.order,v.expectedResolve.join('|'),v.expectedDetach.join('|')]))!==z(ue)||z(x.restartCases.map(v=>[v.caseId,v.reattach,v.expected]))!==z(re)||z(x.invalidCases.map(v=>[v.caseId,v.method,v.target,v.variant,v.expectedIssuePath]))!==z(ie)||x.invalidCases.some(v=>v.expectedCode!=='FUNCTION_INVALID'||v.expectedGenericCalls!==0))throw new Error('ROWS');const raw=JSON.stringify(x);if([...raw.matchAll(/sha256:[a-f0-9]+/g)].some(m=>!d.test(m[0]))||/authorization|bearer|secret|promptBody|responseBody|endpoint|\\/Users\\//i.test(raw))throw new Error('CONTENT')"]
```

3. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/prompt-builder.test.ts"]
```

4. Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/model/domain/model-input.ts","packages/sdk/src/function/domain/prompt-builder.ts","packages/sdk/src/function/ports/prompt-builder-registry.ts","packages/sdk/src/function/application/prompt-builder-attachments.ts","packages/sdk/src/kernel/identity.ts","packages/sdk/src/kernel/sha256.ts","packages/sdk/src/kernel/admin/exact-ref.ts","packages/sdk/src/kernel/admin/errors.ts","packages/sdk/src/kernel/admin/attachment-registry.ts","packages/sdk/test/item-05/prompt-builder.test.ts"]
```

5. Source boundary：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const p=['packages/sdk/src/function/domain/prompt-builder.ts','packages/sdk/src/function/ports/prompt-builder-registry.ts','packages/sdk/src/function/application/prompt-builder-attachments.ts'],s=p.map(x=>readFileSync(x,'utf8')).join('\\n');for(const x of['new Map','WeakMap','createExecutableAttachmentRegistry(','.bind(','.call(','.apply(','Reflect.apply','Object.is(','builder(','callback(','setTimeout','setInterval','Date.now','Math.random','fetch(','node:','readFile','writeFile','process.env','repository','latest','CanonicalModelMessage','resourceRefs','modelResolution:'])if(s.includes(x))throw new Error('FORBIDDEN:'+x)"]
```

6. Scoped whitespace：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';for(const f of['packages/sdk/src/function/domain/prompt-builder.ts','packages/sdk/src/function/ports/prompt-builder-registry.ts','packages/sdk/src/function/application/prompt-builder-attachments.ts','packages/sdk/test/fixtures/item-05/prompt-builder-attachment-v1.json','packages/sdk/test/item-05/prompt-builder.test.ts']){const s=readFileSync(f,'utf8');if(!s.endsWith('\\n')||/[\\t ]+$/m.test(s)||s.includes('\\r'))throw new Error('WHITESPACE:'+f)}"]
```

Definition of Done：

1. Shared Contract/Plan/Behavior已同步且页首为`ready / done`；WO-009-A source与WO-003/004均accepted。
2. 五个allowlist paths是全部产品diff，denylist/upstream/docs零写入。
3. Descriptor/compiler/binding、Port/application exact API与five lifecycle errors闭合。
4. 4/4/5/2/12 fixture rows、independent literal oracle与core mutants通过。
5. Retry/mismatch/duplicate/ref isolation/resolve-detach/ABA/restart/redaction通过；builder calls恒0。
6. 六条direct argv exit0，无skip/todo/only/flaky retry。
7. Handoff只报告五个paths、六条结果和unresolved；成功时unresolved exact `无`。

## 8. 失败与恢复

- Accepted前置若以后漂移：停止后续修改；不能用local message type、`unknown` output、deep import candidate doc或复制ITEM-03 schema绕过。
- Local validation/binding失败：Port calls 0，无slot/counter变化。
- Generic sync error按第4.3节投影；domain无partial cache或rollback。
- Process crash丢失slot/lease；new Runtime exact reattach。Durable Function仍由后续Admin owner管理。
- Issued lease后的callback/timeout/terminal失败归WO-008/ITEM-04；registry不重放、reconcile或自动detach。
- Provider dispatch后的不可回滚与prompt intent recovery不属于本WO；不得因builder“看似deterministic”自动再次调用。
- 若以后发现WO-009-A actual type/path/export与accepted设计不同，将其视为source regression：停止后续consumer修改并只报告exact symbol、owner和第3.2/7.3节最小revision，不写compat alias或重开无关lifecycle设计。

## 9. 开工顺序

1. ITEM-03 WO-009-A的`ModelMessageInputV1` declaration source与WO-003/004均已accepted。
2. 已确认五个target owner并创建FX-013与independent focused oracle。
3. 已按domain→registry Port→application顺序实现，未实现message grammar或builder invocation。
4. 已完成direct gates、文档检查、scoped diff与第二次Sol final review；本WO状态为`done / accepted`。
