# WO-ITEM-03-009 技术任务书

> 这是本 Work Order 的唯一设计入口。逐任务审计已经完成，但 ResultResource use binding与P0 Provider multipart source尚未形成fixed point；第4～8节是必须上收的目标设计，不授权执行者先写产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-009` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / canonical model input target schema `1` / FX-ITEM-03-021 |

## 0. 当前裁决与精确 blockers

**不可开始开发。** 当前三文件候选无法同时兑现“missing/stale ResultResource拒绝”“不读取正文/路径”和“dispatch前purge race关闭”。下列缺口不能由domain validator补猜。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-009-01` | direct predecessor `WO-ITEM-04-007`仍为`incomplete / blocked`；CTR-ITEM-04-005只有create/get/read高层shape，没有model-input metadata-only batch binding、same-Session authority、use guard或错误优先级 | ITEM-04 ResultResource application/repository | 在WO-ITEM-04-007/CTR-005冻结第4.2节窄Port或同等单owner方案；只返回安全metadata/guard，不读取body/path；评审为design `ready` |
| `BLOCK-03-009-02` | public `CanonicalModelPart.resource`让caller提交`mediaType`，却没有区分untrusted input与resolved internal message；当前三文件allowlist也没有application层调用ResultResource | ITEM-03 / CTR-ITEM-03-004、Plan ACT-009 | 接受第4.1节`ModelMessageInputV1 → ResolvedModelInputV1`两层schema，并增加`application/resolve-model-input.ts`；caller不得声明resource metadata |
| `BLOCK-03-009-03` | role/part矩阵、tool call/result关联、resource/text/tool bounds、canonical preimage与resource错误projection未冻结 | ITEM-03 / CTR-ITEM-03-004、BEH-ITEM-03-001/004 | 接受第4.3～5.3节唯一grammar、limits、preimage与error表；同步ModelDomainError union/version |
| `BLOCK-03-009-04` | metadata bind后到dispatch fence之间可并发purge/expiry；当前ITEM-04 Attempt fence不能消费ResultResource use guard，也没有durable in-use relation | ITEM-04 resource/fence owner；ACT-010只消费 | ITEM-04选择并冻结唯一方案：fence同事务复验guard并建立其既有resource-use relation，或提供等价durable lease；purge先赢则零dispatch，fence先赢则purge见in-use；不得用JS check/boolean |
| `BLOCK-03-009-05` | M-07是P0，但OpenAI/Anthropic/OpenAI-compatible `1.0.0` Contract均明确拒绝resource，Plan无`1.1.0`/其他multipart adapter Action；canonical input没有真实P0 dispatch consumer | ITEM-03 Provider Plan/Contract | 新增具名P0 adapter version/Action与media-type capability matrix，或明确一个现有Action的非breaking-independent output；不得修改`1.0.0` descriptor偷开image，不得让ACT-009读bytes/base64 |
| `BLOCK-03-009-06` | FX-021虽已登记，但无closed schema/case count；ACT-009无focused Node/Vitest/strict TS/allowlist gate | ITEM-03 Plan | 接受第7节fixture schema、第8节四文件allowlist与四个direct gate并分配validation IDs |

解锁顺序：先关闭 `01/04` 的ITEM-04 source与 `05` 的真实consumer，再关闭 `02/03/06` 的ITEM-03投影。六项全部accepted后才可把设计状态改为`ready`；执行还必须等待WO-ITEM-04-007真实实现accepted。

## 1. 功能与目标

本任务把App提交的text/resource/tool history校验为Provider-independent canonical model input。它只读取ResultResource的安全manifest绑定，不读取正文或二进制；Provider adapter只能消费已解析、已冻结且带exact resource guard的internal message。

用户结果：

- text保持原顺序与exact bytes；image/large-text只以`ExactRef<"result-resource">`进入public input，不接受inline bytes/base64/path字段。
- caller不能伪造mediaType、byteLength、contentDigest或Session；这些只从ITEM-04 exact published resource projection取得。
- role/part组合与historical Tool call/result一一对应；duplicate、unmatched、result-before-call、空part、超限全部在Operation/Provider之前拒绝。
- 同一批resource refs一次解析；全部合法才返回一个detached/deep-frozen internal input和literal digest，任一失败不返回partial。
- 本任务没有write、Provider、network、secret、Operation/Event/ResultResource body read；crash或response loss可安全重算。

非目标：

- 不create/read bytes/regenerate/purge ResultResource，不接收`OpaqueFileRef`、raw path、`Uint8Array`、Blob、base64或data URL。
- 不把resource编码为Provider body，不实现OpenAI/Anthropic multipart字段；adapter version属于BLOCK-05 owner。
- 不创建Operation/Attempt/Event、dispatch fence、resource lease/reference repository、Tokenizer、Tool registry或structured-output validator。
- 不校验Tool definition/schema是否存在；ACT-010消费frozen Tool definitions后完成该检查。本任务只校验history语法与call/result关联。
- 不根据文本内容猜“它像base64/path”；closed schema拒绝专用`bytes/base64/path/url`字段，合法text即text。
- 不持久化canonical正文，不写第二resource cache/index/manifest，不创建public raw resource metadata API。

需求：`M-07`、`REL-03`、`REL-06`、`SEC-01`。行为：`BEH-ITEM-03-001/004/011/012`。

## 2. 必要背景与系统边界

### 2.1 accepted source fixed point

| source | 本任务只消费 |
|---|---|
| WO-ITEM-04-007 / CTR-ITEM-04-005 | exact published ResultResource safe metadata、same-Session batch bind、current use guard、stable safe errors |
| CTR-ITEM-02-002 | `ExactRef` closed validator与唯一SHA helper |
| CTR-ITEM-03-004 | public model-message input、internal resolved input、ModelDomainError、consumer version |
| ACT-ITEM-03-001 | Provider-independent `CanonicalModelRequest` type consumer；本任务不修改Provider port |

任一accepted path/export/schema/preimage/error漂移时停止，不写shim、permissive alias、`as unknown as`、local resource Map或fallback read。

### 2.2 owner与文件职责

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `domain/model-input.ts` | input/resolved types、closed validator、role/tool reducer、resource-binding validator、canonical bytes/digest、safe error projection | I/O、resource lookup/body read、Provider mapping、Operation |
| `application/resolve-model-input.ts` | 先同步copy/validate，再一次batch bind refs，复验binding，返回internal resolved input | raw Store/resource repo、read stream、path/Host、dispatch/lease owner |
| `model-input-v1.json` | FX-021独立literal input/digest/call-count/race oracle | production helper生成expected、真实正文/path/bytes/token |
| `multipart-input.test.ts` | focused domain/application/Mock parity与mutation-kill | 第二validator、真实Host/network、修改fixture |

ITEM-04仍是ResultResource manifest/body/purge/use relation唯一owner；ITEM-03只拥有模型输入语法与安全projection。ACT-010是唯一Model Call application consumer；Provider adapter只消费resolved internal类型。

## 3. 架构位置与调用链

```text
App / Function / Agent
→ future runtime.modelCalls.start (ACT-019 thin facade)
→ ACT-010 ModelCall application service
→ ModelInputService.resolve
→ domain closed-copy + role/tool/resource-ref validation
→ ITEM-04 ResultResourceModelInputPort.bindForUse once
→ validate exact same-Session published metadata + use guards
→ ResolvedModelInputV1 + messagesFingerprint
→ model/resource/media capability preflight
→ ITEM-04 Operation prepare
→ ITEM-04 dispatch fence atomically revalidates all resource guards
→ multipart-capable exact Provider adapter
→ Host resource/network path
```

本任务只实现到`ResolvedModelInputV1`。它不把metadata binding冒充dispatch授权；ACT-010必须消费BLOCK-04的fence seam。text-only call在resourceRefs为空时Port调用0。

## 4. 技术逻辑

本节是关闭BLOCK-02/03的唯一候选；未accepted到Item Contract前不得实现。

### 4.1 Untrusted public input与resolved internal schema

```ts
export type ModelMessageInputPartV1 =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "resource"; ref: ExactRef<"result-resource"> }>
  | Readonly<{
      kind: "tool_call";
      toolCallId: string;
      name: string;
      argumentsText: string;
    }>
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text?: string;
      resourceRef?: ExactRef<"result-resource">;
    }>;

export interface ModelMessageInputV1 {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly ModelMessageInputPartV1[];
}

export interface ModelInputResourceBindingV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly resourceKind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly inputKind: "text" | "image";
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
}

export type ResolvedCanonicalModelPartV1 =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "resource"; binding: ModelInputResourceBindingV1 }>
  | Readonly<{
      kind: "tool_call";
      toolCallId: string;
      name: string;
      argumentsText: string;
    }>
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text?: string;
      resourceBinding?: ModelInputResourceBindingV1;
    }>;

export interface ResolvedCanonicalModelMessageV1 {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly ResolvedCanonicalModelPartV1[];
}

export interface ResolvedModelInputV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly messages: readonly ResolvedCanonicalModelMessageV1[];
  readonly resourceBindings: readonly ModelInputResourceBindingV1[];
  readonly messagesFingerprint: `sha256:${string}`;
}

export interface ModelInputService {
  resolve(input: Readonly<{
    sessionRef: ExactRef<"session">;
    messages: readonly ModelMessageInputV1[];
  }>): Promise<ResolvedModelInputV1>;
}
```

`ModelCallStartInput.messages`必须使用untrusted `ModelMessageInputV1[]`；`CanonicalModelRequest.messages`只使用resolved类型。internal resource metadata不得从public/testing root单独导出，testing facade只能通过同service scripted Port返回相同projection。

### 4.2 ITEM-04窄source seam（待上游冻结）

下面是本任务需要的最小能力，不是本WO可实现的Port：

```ts
export interface ResultResourceModelInputBinding {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: ResultResourceSnapshot["kind"];
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
}

export interface ResultResourceModelInputPort {
  bindForUse(input: Readonly<{
    sessionRef: ExactRef<"session">;
    refs: readonly ExactRef<"result-resource">[];
  }>): Promise<Readonly<{
    bindings: readonly ResultResourceModelInputBinding[];
    batchGuardDigest: `sha256:${string}`;
  }>>;
}
```

`refs`按first-occurrence order去重且最多32项；Port result必须同序、同数量、无extra/duplicate。它只读取manifest metadata，不调用`read()`、不返回chunks/path/staging ref/owner/retention secret。foreign Session与absent同形。`useGuardDigest`必须可由ITEM-04 dispatch fence复验；若上游选择durable use relation替代guard，必须同等关闭purge race且保持本页输出不包含执行capability。

### 4.3 Closed grammar与bounds

所有input/output是plain closed own-enumerable data graph；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/显式`undefined`/cycle。application必须在第一个`await`前完成input的detached copy，之后caller mutation不能改变结果。

Role/part矩阵唯一为：

| role | allowed parts | 额外约束 |
|---|---|---|
| `system` | `text` | 每个part非空；禁止resource/tool |
| `user` | `text | resource` | 至少一个part；保持原序 |
| `assistant` | `text | tool_call` | tool_call ID在整个request唯一 |
| `tool` | `tool_result` | 每项引用一个此前未消费的assistant tool_call |

`tool_result`必须恰好拥有`toolCallId`并至少有`text`或`resourceRef`之一；二者可同时存在。每个tool_call最终必须恰好被一个后续tool_result消费；result-before-call、unmatched、duplicate result、duplicate call id全部拒绝。Tool name regex沿用CTR-003；toolCallId为1～128 safe ASCII，regex `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`。`argumentsText`必须是1～262144 UTF-8 bytes、strict JSON object text：拒绝duplicate key、trailing token、非object root、nonfinite/coercion；验证后保留原exact string，不执行、不重排。

Limits：messages `1..1024`；每message parts `1..256`；总parts `1..4096`；每text `1..262144` UTF-8 bytes；distinct resource refs `0..32`、resource occurrences `0..64`；总canonical metadata（不含resource body）`1..1048576` bytes。超限不截断、不压缩、不转Resource。

public resource part没有mediaType/kind/bytes/path/base64/url字段。binding必须same exact ref/session、published且digest/bytes/mediaType closed。mediaType为lowercase ASCII type/subtype token加受控参数的exact canonical form，最大255 bytes；不trim/guess/sniff。`inputKind`映射与每Provider supported media types仍被BLOCK-05阻塞，执行者不得按extension、resource id、provider/model name猜。

### 4.4 控制顺序

1. closed-validate factory/options/session/messages并同步copy；失败`MODEL_INPUT_INVALID`，Port调用0。
2. 单pass验证role/part/bounds与Tool关联，按first occurrence收集unique resource refs；失败Port调用0。
3. 无resource时直接构造resolved text/tool input，Port调用0。
4. 有resource时恰好调用一次`bindForUse({sessionRef,refs})`；不逐项`get/read`。
5. 复验result closed shape、顺序、ref/session、kind/mediaType/byteLength/content/use guard；任一missing/extra/drift不返回partial。
6. 按accepted inputKind/media capability mapping生成binding；caller原part位置保持不变，unique bindings只在`resourceBindings`中first-occurrence排序。
7. 连续构造canonical bytes两次；必须byte-equivalent，否则`RECONCILIATION_REQUIRED`。生成fingerprint，重建并deep-freeze全部object/array。

## 5. Contract

### 5.1 Canonical preimages

```text
resourceBindingDigest = SHA256(
  UTF8("prologue-model-input-resource-binding-v1\0")
  || FRAME(canonicalExactRefBytes(ref, "result-resource"))
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(UTF8(resourceKind))
  || FRAME(UTF8(inputKind))
  || FRAME(UTF8(mediaType))
  || FRAME(UTF8(base10ByteLength))
  || FRAME(UTF8(contentDigest))
  || FRAME(UTF8(useGuardDigest))
)

messagesFingerprint = SHA256(
  UTF8("prologue-model-input-messages-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(base10MessageCount)
  || FRAME(canonicalMessageBytes(message[0]))
  || ...
)
```

Canonical message按caller顺序；message key order=`role,parts`。Part discriminant后固定：text=`kind,text`；resource=`kind,binding`；tool_call=`kind,toolCallId,name,argumentsText`；tool_result=`kind,toolCallId,text,resourceBinding`，optional缺省写EMPTY。binding字段按第5.1节preimage顺序。String为exact UTF-8；count为无前导零base10；所有可变段用4-byte unsigned big-endian FRAME。只调用ITEM-02唯一SHA helper，不用locale sort、generic serializer、`toJSON`、Clock/random/path或resource bytes。

### 5.2 Stable errors与优先级（待source revision）

| 顺序 | source | target code | 后续调用 |
|---:|---|---|---|
| 1 | malformed session/message/part/ref/tool JSON、bounds | `MODEL_INPUT_INVALID` | resource/Operation/Provider 0 |
| 2 | resource absent/foreign Session/purged/expired/ref stale | `MODEL_INPUT_RESOURCE_STALE`（新增） | Operation/Provider 0 |
| 3 | unsupported resource kind/media/input capability | `MODEL_INPUT_RESOURCE_UNSUPPORTED`（新增） | Operation/Provider 0 |
| 4 | manifest/content/use-guard malformed或integrity drift | `RECONCILIATION_REQUIRED` | Operation/Provider 0 |
| 5 | ITEM-04 storage/capability unavailable | `MODEL_INPUT_RESOURCE_UNAVAILABLE`（新增） | Operation/Provider 0 |
| 6 | dispatch-fence resource guard drift | `MODEL_INPUT_RESOURCE_STALE` | fence/Provider 0 |

新增code必须进入ITEM-03唯一Model error factory：`STALE=(never,refresh_ref)`、`UNSUPPORTED=(never,fix_input)`、`UNAVAILABLE=(same_operation,reconcile)`。message exact等于code，stack/raw cause无公开值。错误/log不得含text、Tool arguments、resource metadata原文、content digest、owner/session existence、path、body、chunk、base64、URL或Provider payload。

### 5.3 Contract六要素

- **Input / output：** public untrusted messages + Runtime-derived exact Session → internal resolved messages/bindings/fingerprint；无public resource metadata authority。
- **Errors：** 只用第5.2节closed codes；unknown/contract violation fail closed，不返回partial。
- **Mock：** scripted metadata-binding Port与production共用domain validator/preimage/error；Mock不声称real storage、purge atomicity、Host streaming或Provider media support。
- **Consumers：** ACT-010 ModelCall、future multipart Provider versions、ITEM-05 Function、ITEM-08 Agent、ITEM-11 Tokenizer、ITEM-30四消费者。
- **Version：** public input schema1、internal resolved schema1、messages fingerprint1；role matrix、binding fields、preimage、media classification或error trigger变化为breaking/security review。
- **Owner：** ITEM-03只写model input；ITEM-04只写resource/use truth；ACT-010只编排，不能复制validator或resource cache。

## 6. 行为与边界

### 6.1 Idempotency/CAS/concurrency

- 本任务无mutation/idempotency key/Clock/CAS。same detached input + same exact resource bindings必须byte-equivalent；resource facts变化时新调用显式返回stale，不复用旧结果。
- metadata Port response loss可安全重调，因为write count必须0；不能把本地memo/cache称为idempotency truth。
- caller mutation在同步copy后不影响结果；Proxy trap/复制期mutation稳定invalid，不在await后重新读取caller object。
- bind vs purge/expiry：bind先取得的guard只有在dispatch fence建立ITEM-04 in-use truth后才能执行；purge先赢则bind/fence stale。不能两边都成功。
- 同ref出现多次只bind一次，但每个原位置保留同一个detached binding value；同id不同revision是两个exact refs并分别计数，不latest合并。
- 两个并发resolve共享Port也不得共享mutable output；各自返回独立deep-frozen graph。无module-global cache/Map。

### 6.2 Crash、response loss与restart

- structural validation或bind前崩溃：durable write 0；原input可重跑。
- bind Promise response loss：没有resource或Operation写入；可重新bind exact refs。若Port outcome包含durable relation，则只能由ITEM-04原identity恢复，不能由本任务猜。
- resolved input返回前崩溃：无新durable事实，重跑产生same fingerprint（source未变化时）。
- resolved input后、Operation prepare前崩溃：丢弃内存值；restart重新bind，不恢复use guard。
- Operation/fence后崩溃不属于本任务；ACT-010/ITEM-04按Attempt receipt/reconcile，禁止本页自动replay Provider。
- restart后exact ResultResource仍published且same Session则可重建；purged/expired/grant失效稳定stale/unavailable，不从path或cached bytes恢复。

### 6.3 安全与隐私

- domain/application不调用`ResultResourceApi.read`、AsyncIterable、Host intake、filesystem、fetch或Provider；测试断言body/chunk/path call count 0。
- canonical input正文只在当前调用内存与后续authorized Provider path使用；receipt、error、log、event、fixture expected不得复制真实正文/arguments。
- public只提交exact ref；mediaType/digest/bytes/use guard来自ITEM-04。禁止data URL、base64/Blob/Uint8Array/path字段；不对合法text做内容启发式扫描。
- resource metadata是不可信输入直到closed validator复验；MIME不能按extension/sniff/model/provider猜。
- total metadata limit在任何Provider body生成前执行；超限零Operation/Provider。

### 6.4 Exact implementation boundary

目标allowlist（BLOCK-02/06关闭后恰好四个文件）：

- `packages/sdk/src/model/domain/model-input.ts` (`create_or_modify`)
- `packages/sdk/src/model/application/resolve-model-input.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/model-input-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-03/multipart-input.test.ts` (`create_or_modify`)

永久deny：ITEM-04 resource/repository/Port实现；ACT-001 Provider/canonical-model source；ACT-010 call-model；built-in adapters；public/testing exports/API Report；Rust/Tauri/Host/file/network；其他fixture/test；第二ExactRef/SHA/error/resource manifest/cache/use relation/fence；`read/arrayBuffer/base64/path/fetch/Date/random/Map/mutex/latest`。source缺seam即contract review，不扩大allowlist。

## 7. 验收

### 7.1 FX-ITEM-03-021 closed schema

```ts
interface ModelInputFixtureV1 {
  readonly schemaVersion: 1;
  readonly positiveCases: readonly Readonly<{
    caseId: string;
    variant: "text-only" | "user-image" | "mixed-user" |
      "assistant-tool-call" | "text-tool-result" | "resource-tool-result";
    expectedUniqueResourceReads: 0 | 1;
    expectedResourceOccurrences: number;
    expectedMessagesFingerprint: `sha256:${string}`;
  }>[];
  readonly negativeCases: readonly Readonly<{
    caseId: string;
    trigger: "closed-shape" | "role-part" | "empty-part" | "text-oversize" |
      "metadata-oversize" | "inline-bytes" | "inline-base64-field" | "path-field" |
      "tool-id-duplicate" | "tool-result-unmatched" | "tool-result-before-call" |
      "tool-result-twice" | "tool-call-unconsumed" | "tool-json-invalid" |
      "resource-missing" | "resource-foreign-session" | "resource-stale" |
      "resource-unsupported";
    expectedCode: string;
    expectedBindingCalls: 0 | 1;
    expectedBodyReads: 0;
    expectedProviderCalls: 0;
  }>[];
  readonly recoveryCases: readonly Readonly<{
    caseId: string;
    point: "binding-response-loss" | "after-binding-before-return" |
      "restart-resource-present" | "restart-resource-purged";
    expectedWrites: 0;
    expectedProviderReplay: 0;
    expectedCode?: "MODEL_INPUT_RESOURCE_STALE";
  }>[];
  readonly concurrencyCases: readonly Readonly<{
    caseId: string;
    race: "bind-vs-purge" | "fence-vs-purge" |
      "caller-mutation-vs-copy" | "parallel-resolve-alias";
    winner: "left" | "right";
    expected: "READY" | "MODEL_INPUT_INVALID" | "MODEL_INPUT_RESOURCE_STALE" |
      "RESOURCE_IN_USE" | "INDEPENDENT_RESULTS";
    expectedProviderCalls: 0 | 1;
  }>[];
}
```

fixture必须恰好6 positive、18 negative、4 recovery、8 concurrency rows（四类race各两个winner），caseId全局唯一。literal digest由test author用独立Node `crypto`离线计算后写死；test运行时不得调用production digest helper生成expected。只允许synthetic短text/tool JSON与safe refs；禁止真实prompt/path/body/base64/credential/Host token。

### 7.2 Focused matrix

| Case | 必须证明 |
|---|---|
| `CASE-01` | text-only Port调用0，顺序/bytes/digest exact |
| `CASE-02` | user image/mixed input一次batch bind，caller无metadata authority |
| `CASE-03` | duplicate resource occurrence一次bind、每个位置binding byte-equivalent |
| `CASE-04` | 四role矩阵全部合法/非法组合 |
| `CASE-05` | call/result exact一一关联与strict JSON object；不执行arguments |
| `CASE-06` | message/part/text/resource/metadata边界min/max与+1失败 |
| `CASE-07` | extra bytes/base64/path/url字段closed拒绝；合法text不启发式误杀 |
| `CASE-08` | missing/foreign/purged/expired/stale safe projection，body read0 |
| `CASE-09` | unsupported kind/media在Operation/Provider前拒绝 |
| `CASE-10` | malformed/extra/reordered binding Port result不返回partial |
| `CASE-11` | response loss/restart deterministic重算且write/provider0 |
| `CASE-12` | bind/fence vs purge两个winner逐格固定，无both-success |
| `CASE-13` | caller mutation/parallel resolves无alias、结果deep-frozen |
| `CASE-14` | 删除closed-shape、session、Tool correlation、binding、guard、limit任一check或交换错误顺序，suite失败 |
| `CASE-15` | source scan无read/chunk/path/base64/fetch/Provider/Operation/Map/mutex/latest/Date/random |

### 7.3 Direct commands

全部`cwd=/Users/yijunwang/code/prologue`、expected exit0。

Node fixture/zero-drift，timeout60s：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-input-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',6],['negativeCases',18],['recoveryCases',4],['concurrencyCases',8]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/authorization|bearer|credential|realPrompt|responseBody|rawPath|\/Users\//i.test(JSON.stringify(x)))process.exit(1);"]
```

Vitest，timeout180s：

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/multipart-input.test.ts"]
```

ES2024/NodeNext strict TS，timeout180s：

```json
["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/model-input.ts","packages/sdk/src/model/application/resolve-model-input.ts","packages/sdk/test/item-03/multipart-input.test.ts"]
```

Exact allowlist whitespace，timeout60s：

```json
["git","diff","--check","--","packages/sdk/src/model/domain/model-input.ts","packages/sdk/src/model/application/resolve-model-input.ts","packages/sdk/test/fixtures/item-03/model-input-v1.json","packages/sdk/test/item-03/multipart-input.test.ts"]
```

Plan接受后必须分配四个focused validation IDs；aggregate VAL-ITEM-03-003等待ACT-009～013覆盖的所有Action，不得替代本页独立门。

### 7.4 Definition of Done

1. 第0节六个blocker由唯一owner关闭；Contract/Behavior/Plan/README与本页无API、error、preimage、owner、fixture、argv漂移。
2. 四文件是全部产品diff；denylist零修改，无新增dependency/export/Host command/resource repo/cache/lease/fence。
3. 第7.2节全部通过；四个direct命令exit0；mutation kill能杀死关键guard。
4. resource body/path/Host intake/Provider/Operation调用在本任务所有case均0；metadata batch最多1次。
5. same-Session、published exact ref、content/use guard、role/tool grammar、limits与literal digest全部固定。
6. Mock/production同validator/preimage/error；Mock不声称真实storage/purge/fence/Host streaming/Provider media能力。
7. M-07至少有一个具名multipart-capable P0 adapter consumer已在Plan形成可达路径；text-only `1.0.0`仍稳定拒绝resource。

## 8. 失败与恢复

- 当前状态下任何产品写入都越界；candidate type/Port不能反向替代source Contract。
- 实现若需要public caller提供mediaType/digest/path/bytes、直接调用ResultResource repository/read、修改Provider `1.0.0`、新增resource cache/use owner或扩大allowlist，立即停止。
- 报告exact symbol、source Contract、失败case、唯一owner与最小修订；不得在ACT-009临时实现ITEM-04 Port、Provider multipart或dispatch guard。
- Handoff只提交scoped Git diff与四个命令结果；不得生成额外目录或旁路状态文件。

## 9. 开工顺序

1. ITEM-04关闭BLOCK-01/04并把WO-ITEM-04-007评审为ready。
2. ITEM-03 Provider owner关闭BLOCK-05，形成M-07真实P0 consumer路径。
3. ITEM-03维护者关闭BLOCK-02/03/06，同步Contract/Behavior/Plan/README与ACT-010输入。
4. Sol复审accepted source与第3～8节byte-equivalent，再把设计状态改为`ready`。
5. 等WO-ITEM-04-007真实实现accepted后，执行状态才改为`ready`。
6. 执行者只改四个allowlist文件并运行四个direct命令；任何漂移按第8节停止。
