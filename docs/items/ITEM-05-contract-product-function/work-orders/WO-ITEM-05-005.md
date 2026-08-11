# WO-ITEM-05-005 PromptBuilder attachment lifecycle

> 本文件是本 Work Order 的唯一设计入口。真实 lifecycle owner、generic registry 与 run consumer 已完成审计；但 ITEM-05 shared Contract/Behavior/Plan、ITEM-03 model input 与执行 source 尚未形成可实现 fixed point。第 4～8 节冻结的是唯一可接受的最小上游修订目标，不授权执行者先写 callback wrapper、第二 registry、timeout runner 或产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-005` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-003` / `BEH-ITEM-05-002`、`BEH-ITEM-05-004`、`BEH-ITEM-05-009` |
| Attachment protocol target | `1` |

**不可开始开发。** 当前 Action 输入只足以完成 process-local attachment lifecycle；builder 的真实调用必须等 `run` 已取得 exact Operation、Model resolution、validated input 与 total deadline 后发生。shared Contract 却把 attach、callback invocation、timeout、output validation 和 output fingerprint 混在同一 CTR，且 callback/object shape 与 ITEM-06 generic registry 不兼容。现在实现会迫使 Runtime猜 public/Port Contract、创建第二 callback identity owner，或在 Provider dispatch 前留下无法恢复的半 output，所以本页保持 `incomplete / blocked`。

## 0. 当前 blockers 与唯一解锁路径

| ID | exact gap | 唯一 owner | 最小上游修订 | 精确解锁条件 |
|---|---|---|---|---|
| `BLOCK-05-005-01` | ITEM-06 CTR-006只接受 `typeof callback === "function"`；ITEM-05 `PromptBuilder`却是带 `build` method 的object。临时 `bind`/wrapper改变 `Object.is` identity；缓存wrapper又会创建第二Map/WeakMap owner | ITEM-05 CTR-003 | 用第4.1节 callable `PromptBuilderV1<TInput>`替换object；禁止adapter wrapper | shared Contract与focused type/runtime cases byte-equivalent；same function retry可原样交给generic registry |
| `BLOCK-05-005-02` | `ProductFunctionExecutableDescriptor`没有slot kind，generic descriptor fingerprint若直接使用App fingerprint，不能证明receipt绑定 `prompt_builder_v1` protocol | ITEM-05 CTR-003 | 接受closed `PromptBuilderDescriptorV1`与第4.3节 domain binding fingerprint；App fingerprint仍只是声明，不是code attestation | Contract冻结kind/helper/preimage；independent literals对kind/key/version/original fingerprint任一变化敏感 |
| `BLOCK-05-005-03` | ACT-005没有pure type/helper source；若把descriptor/callback放到ACT-006 `product-function.ts`，ACT-005与当前“ACT-006 depends ACT-005”形成source cycle | ITEM-05 Plan / CTR-003 | 给ACT-005增加唯一 `function/domain/prompt-builder.ts`，只拥有descriptor/callable/output declarations与pure descriptor compiler/binding helper；ACT-006只消费，不重声明 | Plan output/allowlist含该文件；ACT-006 prerequisite与type imports单向；没有duplicate descriptor/compiler/error factory |
| `BLOCK-05-005-04` | public `AttachmentReceipt`把validator与builder descriptor做union，不能由receipt discriminant安全恢复原slot；没有builder-specific receipt/use lease | ITEM-05 CTR-002/003 | 接受第4.2节 `PromptBuilderAttachmentReceiptV1`、`PromptBuilderUseLeaseV1`与窄lifecycle Port；validator保留自己的receipt | public member、internal Port、exact own-key/freeze rules与negative type cases accepted；不再要求consumer从union猜kind |
| `BLOCK-05-005-05` | callback output写成 `CanonicalModelMessage[] + resourceRefs[]`；ITEM-03 WO-009已指出当前public resource part允许caller伪造mediaType，且正收敛 `ModelMessageInputV1 → ResolvedModelInputV1`。独立 `resourceRefs`与message内refs的关系完全未定义 | ITEM-03 CTR-004 / WO-009拥有model input；ITEM-05 CTR-003只消费 | 接受第4.1节output：closed `schemaVersion:1 + ModelMessageInputV1[]`，删除重复 `resourceRefs`；resource抽取/bind/limits只调用accepted ITEM-03 service | ITEM-03 WO-009 design/source accepted；ITEM-05 Contract不再重声明message grammar、resource metadata或第二resolver；all resource refs只来自message parts |
| `BLOCK-05-005-06` | callback context依赖未来 `ProductFunctionSnapshot`，会把ACT-006 source倒灌ACT-005；同时当前context没有cancel signal | ITEM-05 CTR-003 | 接受capability-minimal invocation context：exact function/input/output/session/operation refs、validated typed value、accepted ModelResolution receipt与`AbortSignal`；不传Runtime/Host/repository/full snapshot | shared type exact等于第4.1节；ACT-005只把callable当opaque reference，ACT-008负责构造context/signal |
| `BLOCK-05-005-07` | CTR-003把 lifecycle errors和 `PROMPT_BUILDER_THREW/TIMEOUT/PROMPT_OUTPUT_INVALID`混在ACT-005；ACT-005没有value、Operation、Clock、deadline或callback output，不能拥有后三者 | ITEM-05 Plan / CTR-003 / Behavior | ACT-005只拥有attach/resolve/detach及missing/mismatch/duplicate映射；ACT-008唯一拥有resolve后的调用、cancel/timeout、output schema/resource resolution与pre-dispatch terminal | Plan owner/prerequisite matrix与CTR error producer列明确；ACT-005 callback calls恒为0；ACT-008不创建registry或重新attach |
| `BLOCK-05-005-08` | shared algorithm说 `run`调用builder，但ACT-008只依赖ACT-007，没有direct ACT-005、ITEM-02 Clock、ITEM-03 model-input source；ACT-007反而依赖ACT-005却不应持有process lease | ITEM-05 Plan / CTR-005；ACT-007/008只消费 | single resolve owner：ACT-007仅冻结descriptor/exact refs；ACT-008在每次run、Provider call前resolve一次并stack-hold lease，调用/validate/commit后dispatch | Plan给ACT-008 direct ACT-005、Clock、ITEM-03 WO-009 prerequisites；ACT-007不resolve/持久化lease；missing/mismatch/invalid时Provider call 0 |
| `BLOCK-05-005-09` | builder output fingerprint没有canonical source或commit位置；若ACT-005自建message canonicalizer会与ITEM-03冲突，若未在dispatch fence前commit则crash后可能重build并发第二请求 | ITEM-03 model-input fingerprint owner；ITEM-04/ACT-008 dispatch owner | 第4.7节只复用accepted `ResolvedModelInputV1.messagesFingerprint`，并由ACT-008在首次Provider dispatch fence中原子绑定attachment receipt/lease + messages fingerprint；不另建ITEM-05 prompt hash | ITEM-03 preimage与ITEM-04 fence seam accepted；crash matrix证明fence前可新run、fence后只reconcile/settle且builder/provider不自动重放 |
| `BLOCK-05-005-10` | public API只有attach；internal resolve/detach、orphan attach、hot replacement、ABA guard与restart reattach owner未冻结 | ITEM-05 CTR-003 | 接受第4.2/4.4节：protocol 1 public只attach；internal Port供Runtime dispose和ACT-008 use；attach不查询definition，hot replace不公开 | Contract明确attach不证明Function exists/active；use必须由frozen exact Function descriptor驱动；replacement需current receipt detach或new Runtime |
| `BLOCK-05-005-11` | ITEM-06 `ADMIN_INPUT_INVALID/ATTACHMENT_*`到ITEM-05 error的trigger、precedence、retry/recovery、safe shape未冻结；generic error不能按message/cause映射 | ITEM-05 CTR-003 | 接受第4.5节一一映射；增加唯一 `FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID` issue并指定本Action窄error projection | shared error table、enumerable shape、RFC6901 path与redaction exact；no raw generic error/cause/current descriptor |
| `BLOCK-05-005-12` | Plan现有FX-004同时要求deterministic output、throw、timeout、oversize，却没有attachment lifecycle的restart/ABA/identity oracle；ACT-005 output也漏fixture/domain file | ITEM-05 Plan / fixture registry owner | 保留FX-004给ACT-008 invocation；新增第7节 `FX-ITEM-05-013`及 `prompt-builder-attachment-v1.json` 给ACT-005，扩为五文件allowlist | Plan row/fixture table/validation ID、fixture root、case order、test与direct argv一致；WO-004已条件预留FX-012，不重号 |
| `BLOCK-05-005-13` | 顺序前置ITEM-05 WO-001～004尚未全部完成；direct source前置ITEM-06 WO-001/006与ITEM-03 WO-008/009也未完成，当前没有Admin error/exact-ref/registry或Model resolution/input source | 各前置WO唯一owner | 只完成各自accepted allowlist；本Action不复制/预实现，也不跳过顺序前置 | ITEM-05 WO-001～004均done/accepted；direct source WOs均 `ready / done`；actual source SHA写入第7.3节command 1，focused tests与strict TS通过；这是execution blocker，不替代design修订 |

解锁顺序固定：先由ITEM-05/03/04 owners关闭 `01～12`，同步Contract/Behavior/Plan与受影响WO source pins，再复审本页第4～8节；只有byte-equivalent才可把设计改为`ready`。随后关闭execution-only `13`，补真实source SHA并确认所有前置accepted，执行状态才可改为`ready`。若owner接受的API、preimage、error或调用阶段不同，不能status-only解锁，必须重审本页。

## 1. 功能与目标

### 1.1 真实职责

本Action只把一个typed PromptBuilder callable绑定到当前Runtime唯一ITEM-06 executable attachment registry：

- App/Runtime composition提交exact Product Function ref、closed prompt-builder descriptor与opaque callable；
- ITEM-05安全编译descriptor，生成protocol-bound generic descriptor并委托唯一registry attach；
- ACT-008以frozen exact Function descriptor取得一次process-local use lease；
- Runtime lifecycle owner以current receipt guard detach，关闭detach→reattach ABA；
- restart后registry为空，durable Product Function仍可管理，但exact reattach前resolve稳定missing。

本Action不调用builder。Validated input、Operation、Model resolution、Clock/deadline/cancel、output validation、messages fingerprint、dispatch fence、Provider call和Operation terminal都属于ACT-008及其ITEM-03/04 owners。

### 1.2 用户结果

- Product Function definition可以持久化descriptor而不持久化JS function；Runtime启动时按exact revision重挂。
- same descriptor + same function identity是安全retry；different function不silent replace；version/fingerprint/protocol drift不误命中。
- 已发use lease保持当时callable identity；随后detach只影响future resolve。Restart不伪恢复callback。
- callback只得到typed value与必要exact refs/signal，不得到Runtime、Host、Tool、Store、raw Provider、Clock、secret或path handle。
- lifecycle error只含safe code/ref/retry/recovery；callback body/name/stack、descriptor text、runtime ID、input/prompt与private closure不泄漏。

### 1.3 明确非目标

- 不实现Product Function Admin、Contract/schema value validation、prepare/run/replay/retry或public facade。
- 不查询Function exists/current/latest/state，不读取Function repository，不验证descriptor是否已durable commit。
- 不执行builder，不验证messages，不resolve ResultResource，不处理throw/reject/timeout/cancel/late output。
- 不创建第二Map/WeakMap/cache/registry、callback wrapper/bind、lease manager、Clock/timer/signal controller或background cleanup。
- 不持久化callback/use lease/receipt/runtime ID，不写Store/file/Host/Event/Operation/Attempt/ResultResource。
- 不声称fingerprint证明callback源码、purity或安全；它是App声明的content identity。
- 不新增package/lock/tsconfig/export/API report/generated output、compat、产品schema/entity或额外结果文件。

## 2. 必要背景与系统边界

### 2.1 产品与架构来源

本任务支撑`F-01/F-02`的启动重挂与App-owned PromptBuilder，但只交付process attachment lifecycle。全局链路仍是 `App adapter → public facade → application → Port → Host/Provider → receipt/event`；ITEM-06 registry是process-local generic primitive，不是Host或durable authority。App callback可借自身closure触碰外界，SDK不能从function object证明pure；本Action只保证自身不注入高权限handle、不读取function metadata且不调用它。

Adeptify当前reference source证明“PromptBuilder在模型调用前被消费”和“历史形态是带build method的object”，但它不是Prologue source truth，也不能推翻ITEM-06 callable identity、exact ref、single-owner与restart Contract。本任务不复制该实现、prompt文案或产品TaskContext。

### 2.2 当前 source pins

这些SHA只记录审计时事实，不是执行许可。上游修订必然改变其中部分；解锁时必须逐项review并替换literal，禁止自动接受漂移。

| Source | 当前事实 | SHA-256（hex） |
|---|---|---|
| `docs/product/requirements.md` | F-01/F-02、KIT-02/03、public六要素与security边界 | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` |
| `docs/product/architecture.md` | layer、single owner、startup reattach、Host boundary | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` |
| `ITEM-05/README.md` | WO-005 `incomplete / blocked` | `99e85484f0290c20f04d78d6633f6f92a2b2695bc6be7abef7da8cce156daa63` |
| `ITEM-05/plan.md` | spec rc.2；当前Action/fixture/consumer gap | `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` |
| `ITEM-05/contract.md` | callback object、ambiguous receipt与mixed error ownership | `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` |
| `ITEM-05/behavior.md` | pre-dispatch/cancel/timeout/redaction outcome，未分owner | `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` |
| `WO-ITEM-05-001.md` | Contract compiler design `ready / blocked` | `e30332b57859d552240f86998e993ab0e9dd433daad92a01bcff47da26501116` |
| `WO-ITEM-05-002.md` | instance validation design `ready / blocked` | `18587a1eee5d415ace855899de7bb60c58ffdfe063dfef0fc20e6b22289de682` |
| `WO-ITEM-05-003.md` | analogous validator lifecycle fixed-point `incomplete / blocked` | `e59970bbaecf8cdd347fd31a2eb854203e86c82a5d50af61e84c6ce52837d6cb` |
| `WO-ITEM-05-004.md` | Contract Admin fixed-point `incomplete / blocked` | `abadb789cdc10c689e1e4e9d2f8049ecfd721ae13fdbbae2006b6fac90dcfaf2` |
| `WO-ITEM-05-006.md` | Product Function Admin placeholder | `ab40f2718d5e5a7508fedb35776eeffa09b11a57726a8b77003ad6f229702ea6` |
| `WO-ITEM-05-007.md` | prepare placeholder | `974f4db4721e814a9c358801785ce86a367a8861c955b1e1a5e3c337ace742d8` |
| `WO-ITEM-05-008.md` | true run/invocation consumer placeholder | `8f6c62ef42c081714b2f0f260e3da8beb62c61fcdd5b8da8e1b2fa50a11c8303` |
| `ITEM-06/contract.md` | generic descriptor/registry/preimages protocol 1 | `73748e8007148dae1082baef9f7939f4a8c55dad02c3feb4ed5a22b4efe2eac4` |
| `ITEM-06/behavior.md` | attachment/restart/ABA/linearization | `6184404bed53035d48d5ec3e00451a85a2973a24f1673ffeb9f5b9c5e64175cb` |
| `WO-ITEM-06-001.md` | exact-ref/Admin error design `ready / blocked` | `ebc8d7562dae2e991669d1ac6e1f5d86b60c53da7ad46a2c38bc11b0a72b1fb0` |
| `WO-ITEM-06-006.md` | generic registry design `ready / blocked` | `2840c13a18b876ffaebcbb81a11d022d1161fb9185d1bfb64139c14b7ac8644c` |
| `ITEM-03/contract.md` | current message type；known resource authority gap | `bb2ae632a0e1769717bd0597011efab646dd2df37cd40fa8f7498a74585fc4ea` |
| `WO-ITEM-03-008.md` | Model resolution target `incomplete / blocked` | `7f625ca965d32e18340de4d8a8a6a202b0473604e8a03d46794706b3426255fa` |
| `WO-ITEM-03-009.md` | model input/resolution target `incomplete / blocked` | `706a0b0e06177790f8b9caea9f9a1af122a34a8d625c07f85836fa3119520186` |
| `packages/sdk/src/host/contract.ts` | accepted `ExactRef<K>` declaration source | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` |
| `packages/sdk/src/kernel/sha256.ts` | accepted唯一同步SHA | `09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc` |
| Adeptify `single-agent/prompt-builder.ts` | behavior/reference only；object callback | `07910cfa3d491984576043a93d4aaf3ab6050f1026bcb52d1ccfe185b95c1f27` |
| Adeptify `single-agent/executor.ts` | behavior/reference only；build precedes model | `5b4124081eab4180ac9331aa427cd5a92930b89666cba92f405bb42f0be6c674` |

### 2.3 当前真实 source truth

- `packages/sdk/src/function/`、`packages/sdk/test/item-05/`、`packages/sdk/test/fixtures/item-05/`均不存在；ITEM-05 WO-001～005未执行。
- `packages/sdk/src/kernel/admin/errors.ts`、`exact-ref.ts`、`attachment-registry.ts`不存在；ITEM-06 WO-001/006仍blocked。
- `packages/sdk/src/model/domain/resolution.ts`与`model-input.ts`不存在；ITEM-03 WO-008/009仍incomplete/blocked。
- 当前只有accepted `sha256.ts`、Host Contract/identity/Clock等更早source；没有可复用PromptBuilder descriptor compiler、domain lifecycle Port、ITEM-05 error factory或FX-013。
- 历史SDK与相邻Item实现只能说明consumer need；不得成为callback shape、message schema、timeout或error的Prologue source truth。

### 2.4 真实直接上下游与唯一owner

| 关系 | 唯一owner | 本任务消费/提供 |
|---|---|---|
| ref/hash upstream | ITEM-06 ACT-001 / ITEM-02 ACT-001 | exact Product Function ref validation/canonical bytes；唯一sync SHA |
| generic state upstream | ITEM-06 CTR-006 / WO-006 | each Runtime one registry、attach/resolve/detach、receipt/lease/ABA/restart |
| model facts upstream | ITEM-03 WO-008/009 | accepted ModelResolution receipt与untrusted model-message input type/service；本任务不重声明 |
| definition consumer | WO-006 / ACT-006 | ProductFunctionDefinition只引用`PromptBuilderDescriptorV1`；不拥有callback或registry |
| prepare consumer | WO-007 / ACT-007 | 冻结exact Function/Contract/model/descriptor facts；不resolve、不持有lease |
| direct resolve/invoke consumer | WO-008 / ACT-008 | 每run pre-dispatch exact resolve一次；stack-hold lease；唯一调用/timeout/output resolve/fingerprint/fence owner |
| harness/public consumers | WO-011/013 | scripted builder与public `attachPromptBuilder`投影；不取得generic registry handle |
| durable truth owner | ITEM-04 | Operation/Attempt/dispatch fence/terminal/reconcile；ACT-005零durable write |

## 3. 架构位置与调用链

### 3.1 Conditional target调用链

```text
Runtime composition（持有唯一 ITEM-06 registry；App不可mint runtime ID）
→ future ProductFunction facade attachPromptBuilder
→ PromptBuilderAttachmentLifecycleService（本Action application）
→ compilePromptBuilderDescriptorV1（本Action唯一pure rule）
→ promptBuilderBindingFingerprint（本Action唯一domain binding）
→ PromptBuilderAttachmentRegistryPort（本Action窄Port）
→ injected ITEM-06 ExecutableAttachmentRegistry
→ process-local PromptBuilderAttachmentReceiptV1

WO-007 prepared truth（只含exact refs/descriptor/fingerprints，不含callback/lease）
→ WO-008 starts one run and loads frozen facts
→ lifecycle.resolveUseLease immediately before builder invocation
→ ITEM-06 current-generation lease + original callable（held on run stack）
→ invoke with validated value/exact refs/Model resolution/AbortSignal
→ validate PromptBuilderOutputV1 wrapper
→ ITEM-03 ModelInputService.resolve(messages)
→ ResolvedModelInputV1.messagesFingerprint
→ ITEM-04 first dispatch fence atomically binds attachment + messages fingerprint
→ ITEM-03 ModelCall / Provider
→ ITEM-04 terminal receipt/event
```

Attach receipt只证明当前Runtime slot绑定descriptor facts与function identity，不证明Product Function存在、active、未tombstone或可执行。真正use只能由WO-007/008已冻结的exact Product Function definition驱动。Orphan slot在process退出时自然消失。

### 3.2 Conditional模块owner

| Conditional file | 唯一职责 | 永久禁止 |
|---|---|---|
| `function/domain/prompt-builder.ts` | descriptor/callable/output declarations、safe descriptor compiler、binding digest | ProductFunction Admin、message grammar、callback call、I/O、Clock、global state |
| `function/ports/prompt-builder-registry.ts` | ITEM-05 lifecycle Port/types；隐藏generic registry | Map/WeakMap、wrapper/invocation、Store、public facade |
| `function/application/prompt-builder-attachments.ts` | safe ref/descriptor compile、generic mapping、narrow lifecycle error projection | Function lookup/Admin write、callback execute、timeout、message validation |
| `fixtures/item-05/prompt-builder-attachment-v1.json` | closed literal binding/receipt/lease/race/restart oracle | prompt/input/output body、function source、path/secret、production-generated expected |
| `test/item-05/prompt-builder.test.ts` | independent digest/error/call-order/mutation test | second production registry、Host/durability claim、builder invocation |

该五文件owner只有在BLOCK-03/12的Plan修订accepted后成立；当前产品write allowlist为空。

## 4. 技术逻辑（conditional target，未accepted）

### 4.1 Required shared descriptor、callback与output types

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
  readonly modelResolution: ModelResolutionReceiptV1;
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

export declare function compilePromptBuilderDescriptorV1(
  input: unknown,
): PromptBuilderDescriptorV1;

export interface PromptBuilderDescriptorSyntaxError extends Error {
  readonly code: "PROMPT_BUILDER_DESCRIPTOR_INVALID";
  readonly path: "" | "/kind" | "/key" | "/version" | "/fingerprint";
}
```

`PromptBuilderDescriptorV1` closed own keys exact `kind,key,version,fingerprint`；拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy trap/coercion/explicit undefined。`kind` exact literal；`key`为1～128 UTF-8 bytes、`version`为1～64 UTF-8 bytes，二者匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]*$`；fingerprint exact lowercase `sha256:<64 hex>`。返回fresh recursively frozen descriptor。

Compiler只抛上面的internal syntax error：own enumerable keys exact `code,path`，`message===code`、`stack=undefined`、object frozen。最早检查顺序是outer shape → `kind,key,version,fingerprint`；无法安全枚举/Proxy trap的path=`""`。它不含caller value/raw cause。Attachment application只识别这个closed error并把non-empty path前缀为`/descriptor`；任意foreign throw或不可能shape映射`CONTRACT_MISMATCH`。ACT-006可复用同一compiler并按Function-definition字段prefix映射，不能重写regex或创建第二descriptor validator。

Public protocol 1 member target：

```ts
export interface ProductFunctionApi {
  attachPromptBuilder<TInput>(
    input: PromptBuilderAttachmentInputV1<TInput>,
  ): Promise<PromptBuilderAttachmentReceiptV1>;
}
```

本节只定义callable的typed declaration；ACT-005 runtime不检查parameter/return TypeScript shape，只检查`typeof builder === "function"`并保存原reference。`signal`由ACT-008创建；ACT-005不创建、不触发、不读取。`value`必须是WO-002已验证、detached/frozen的typed input；callback context没有full ProductFunction snapshot、Runtime、Host、Tool、Store、Provider adapter、Clock/random或repository。

Builder return仍视为untrusted unknown。ACT-008必须先验证outer exact keys `schemaVersion,messages`与literal version，再调用accepted ITEM-03 ModelInputService处理message grammar、bounds、resource authority与fingerprint；ACT-005不读取return。删除独立`resourceRefs`避免两个资源清单漂移。

### 4.2 Required lifecycle Port

```ts
/** 只用于传入generic registry的contravariant-safe opaque erasure；从不直接调用。 */
export type PromptBuilderCallableV1 =
  (...args: never[]) => Promise<Readonly<PromptBuilderOutputV1>>;

export interface PromptBuilderAttachmentReceiptV1 {
  readonly definitionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly attachedAtRuntimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export interface PromptBuilderUseLeaseV1<TInput = unknown> {
  readonly functionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly builder: PromptBuilderV1<TInput>;
}

export interface PromptBuilderAttachmentLifecyclePort {
  attach<TInput>(
    input: PromptBuilderAttachmentInputV1<TInput>,
  ): PromptBuilderAttachmentReceiptV1;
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
```

具体builder可安全赋给`(...args: never[])`；不得用`unknown`参数扩宽、`as any`、wrapper或bind。`resolveUseLease`唯一type correlation位于`prompt-builder-attachments.ts`：先复验caller descriptor、domain binding与generic lease shape，再把同一`lease.callback` reference投影为`PromptBuilderV1<TInput>`。Focused test必须断言 `Object.is(returned.builder, attached.builder)`。

三方法input都是ordinary plain closed object。Own-key/field validation order exact：attach=`functionRef,descriptor,builder`；resolve=`functionRef,descriptor`；detach=`functionRef,descriptor,expectedAttachmentReceiptDigest`。ref只调用accepted `validateExactRef(input,"product-function")`；descriptor只调用本Action helper；expected digest exact lowercase SHA。任何local invalid在hash/generic call前结束。

Receipt own enumerable keys exact `definitionRef,descriptor,attachedAtRuntimeInstanceId,receiptDigest`；use lease exact `functionRef,descriptor,attachmentReceiptDigest,leaseDigest,builder`；detach返回`undefined`。Outer/ref/descriptor metadata fresh detached recursively frozen，不alias caller/generic object；opaque builder保持原identity且不freeze。Use lease不暴露runtimeInstanceId、generic descriptor或binding fingerprint。

Port implementation只包装Runtime composition注入的唯一 `ExecutableAttachmentRegistry<"product-function", PromptBuilderCallableV1>`。它不得实例化registry、保存function→wrapper correlation、跨Runtime缓存lease或暴露generic registry。Public attach只把sync receipt包成Promise；protocol 1不暴露public detach/hot replace。

### 4.3 Domain binding与generic preimages

`UTF8`无BOM，`FRAME(x)`为4-byte unsigned big-endian length后接bytes。Original descriptor fingerprint是App声明的implementation/content identity；Runtime只验证lexical，不读function text、不声称attest code。

```text
promptBuilderBindingFingerprint = SHA256(
  UTF8("prologue-product-function-prompt-builder-binding-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(key))
  || FRAME(UTF8(version))
  || FRAME(UTF8(originalFingerprint))
)

genericDescriptor = {
  ref: functionRef,
  key,
  version,
  fingerprint: promptBuilderBindingFingerprint
}
```

随后完全复用ITEM-06 accepted bytes，不创建domain第二receipt/preimage：

```text
descriptorBytes = UTF8("prologue-admin-attachment-descriptor-v1\0")
  || FRAME(canonicalExactRefBytes(functionRef, "product-function"))
  || FRAME(UTF8(key))
  || FRAME(UTF8(version))
  || FRAME(UTF8(promptBuilderBindingFingerprint))

generic receiptDigest / leaseDigest = exact CTR-ITEM-06-006 preimages
```

ITEM-05 receipt digest exact等于generic receipt digest；definitionRef等于generic ref，runtime ID只投影到attach receipt。Use lease隐藏runtime ID与binding digest。任一kind/key/version/original fingerprint/ref revision变化必须改变domain/generic identity；callback identity不进digest。

### 4.4 Lifecycle control order与state

#### Attach

1. closed-validate wrapper、exact Function ref、descriptor与callable；失败generic calls=0。
2. 计算binding fingerprint与fresh generic descriptor；不查Function repository/current/latest。
3. generic `attach`恰好一次：same function retry返回原receipt；different function duplicate；same ref+key的version/fingerprint/binding drift mismatch。
4. 复验generic receipt exact descriptor/ref/digest shape；投影fresh frozen domain receipt。Unexpected shape按contract mismatch，不伪造rollback。

#### Resolve

1. 只接受ACT-008从frozen exact Function definition取得的ref+descriptor；compile/copy并重算binding。
2. generic `resolveUseLease`恰好一次；missing/mismatch按第4.5节映射。
3. 复验lease绑定same generic descriptor/current receipt；返回fresh metadata与原callable。不得调用builder。

#### Detach

1. safe compile descriptor、重算binding、验证expected current receipt digest。
2. generic `detach`恰好一次；current exact成功，missing/mismatch映射。
3. 不撤销已发lease，不保留domain tombstone/cache。随后reattach由generic new generation决定。

ACT-005自身无state、CAS或durable idempotency ledger；唯一slot/generation/lease sequence都在ITEM-06 registry。Same descriptor+same function identity是process-local safe retry；different function永不last-writer-wins。Attach允许orphan exact ref，因为不读durable truth；orphan receipt不是Function use proof。

### 4.5 Lifecycle error mapping与固定precedence

| Priority / trigger | ITEM-06 source | ITEM-05 stable code | retry / recovery | effect |
|---:|---|---|---|---|
| 1 wrapper/ref/descriptor/callback/digest invalid | local helper拒绝；generic call 0 | `FUNCTION_INVALID` + one `FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID` issue | `never / fix_input` | slot/counter 0 |
| 2 helper/hash/generic receipt/lease shape内部矛盾 | unexpected `ADMIN_INPUT_INVALID`、`CONTRACT_MISMATCH`或local invariant | `CONTRACT_MISMATCH` | `never / contract_review` | no domain result；已linearize不伪造rollback |
| 3 exact slot absent on resolve/detach | `ATTACHMENT_MISSING` | `PROMPT_BUILDER_MISSING` | `after_reattach / reattach` | slot unchanged |
| 4 version/original fingerprint/kind/binding/current receipt drift | `ATTACHMENT_MISMATCH` | `PROMPT_BUILDER_FINGERPRINT_MISMATCH` | `after_reattach / reattach` | existing slot unchanged |
| 5 exact descriptor occupied by different function | `ATTACHMENT_DUPLICATE` | `PROMPT_BUILDER_DUPLICATE` | `never / reattach` | existing callback unchanged |

Input precedence为wrapper own-key order → `functionRef` → descriptor `kind,key,version,fingerprint` → callable或detach digest → binding invariant。不可安全枚举的wrapper/Proxy path=`""`；missing/extra/field invalid使用最早RFC6901 path。Generic error只按closed `code`映射，绝不读message/cause。

`FUNCTION_INVALID` own enumerable keys exact `code,retry,recovery,issueRefs`，singleton issue是frozen `{code:"FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID",path}`。其他lifecycle errors与`CONTRACT_MISMATCH` own enumerable keys exact `code,retry,recovery,functionRef`，ref为fresh frozen validated exact ref。所有error `message===code`、name/message non-enumerable、`stack=undefined`，无cause/key/version/fingerprint/runtime ID/receipt/lease/callback/input/messages/secret。`PROMPT_BUILDER_THREW/TIMEOUT/PROMPT_OUTPUT_INVALID`不在本Action产生。

### 4.6 Concurrency、cancel、crash、restart与security

- 三方法sync且无I/O；outer cancel在call前为0 effect，sync return后fact已linearize，不伪造rollback/timeout。
- attach/attach、resolve/detach、detach/reattach ABA完全继承同一ITEM-06 registry顺序；domain wrapper前后不得保留可竞争state。
- resolve先linearize时returned lease继续持有old builder，之后detach不能追溯撤销；detach先linearize时resolve missing。
- return前process crash使registry/receipt/lease全丢失；restart new runtime registry为空，resolve missing，exact reattach产生new receipt。Durable Function不删除。
- issued lease只供当前ACT-008 run；cancel/timeout/throw/late result由ACT-008丢弃并terminalize，不回到registry重放、release或自动detach。
- callback opaque：不读name/length/prototype/keys/toString，不bind/freeze/clone/hash/serialize/call。Errors/log/fixture无function/private marker。
- App callback closure仍是explicit trust boundary；Mock不能宣称sandbox、purity、Host identity authenticity、durability或timeout preemption。

### 4.7 Invocation handoff（ACT-008唯一owner，非本Action实现）

为了让本Action的lease有单一consumer，shared design必须同时冻结下列handoff：

1. ACT-007准备并持久化exact Function/Contract/model/descriptor facts，但不resolve、不持有callback/lease，Provider call 0。
2. ACT-008 join/replay existing run key后，若existing dispatch/terminal fact存在则不得重新resolve或invoke builder。
3. new run在Provider call前exact resolve一次；missing/mismatch local terminal且Provider 0。
4. ACT-008从accepted Clock与Operation total deadline创建builder signal；pre-call cancelled时callback 0。Callback invocation最多一次；cancel、builder deadline、operation deadline与settlement由单一ordered arbiter决定，late settlement丢弃。
5. throw/reject映射`PROMPT_BUILDER_THREW`；builder deadline映射`PROMPT_BUILDER_TIMEOUT`；operation total映射`FUNCTION_TIMEOUT`；outer cancel映射`FUNCTION_CANCELLED`。Stable tie/ordering必须由ACT-008 WO冻结，不能由ACT-005 timer猜测。
6. returned unknown先验证`PromptBuilderOutputV1` wrapper，再恰好一次调用ITEM-03 ModelInputService。Malformed output/message/resource authority为accepted mapping；当前code/retry表尚未闭合，是BLOCK-05/07的一部分。
7. 不创建ITEM-05第二message canonicalizer。`ResolvedModelInputV1.messagesFingerprint`是唯一builder output fingerprint。
8. first Provider dispatch fence必须原子绑定function/attachment receipt+lease、model resolution与messages fingerprint。Fence前crash无request；fence后crash不得rebuild/re-request，只按ITEM-04 receipt settle或reconcile。

## 5. Contract（当前未accepted）

### CTR-ITEM-05-003 lifecycle slice

**Surface：** 条件目标为callable PromptBuilder types、`PromptBuilderAttachmentLifecyclePort`与binding mapping；底层只消费每Runtime唯一ITEM-06 registry。本Action不拥有builder invocation、message/resource resolution、timeout或public generic registry。

**Input / output：** exact Product Function ref + compiled descriptor + same opaque function → sync frozen attachment receipt；public facade只把receipt包成Promise。Frozen-use ref/descriptor → process-local typed use lease；exact descriptor/current receipt digest → internal sync detach。Attach不查询或证明durable Function存在。

**Stable errors：** lifecycle只产生 `FUNCTION_INVALID`、`CONTRACT_MISMATCH`、`PROMPT_BUILDER_MISSING`、`PROMPT_BUILDER_FINGERPRINT_MISMATCH`、`PROMPT_BUILDER_DUPLICATE`，trigger/precedence/retry/recovery按第4.5节。Throw/timeout/output-invalid归ACT-008；owner修订前CTR-003不闭合。

**Mock / consumers：** focused test使用accepted production generic registry与synthetic functions A/B；ACT-008直接resolve并消费typed lease；WO-011/013投影同一domain surface。ACT-006只持descriptor，ACT-007只持frozen facts。Mock不声称callback content attestation/purity、Host identity、durability、deadline preemption或cross-process lease。

**Version：** prompt builder attachment protocol `1`，generic registry protocol `1`，output wrapper schema `1`。改变object/function representation、descriptor kind/context、binding preimage、generic mapping、error trigger、orphan attach、linearization、detach guard、restart或message-input owner均为breaking/security review。

**Owner：** ACT-005唯一写domain projection code；ITEM-06唯一写process slot；ACT-008唯一调用builder；ITEM-03唯一解释messages/resources/fingerprint；ITEM-04唯一写Operation/Attempt/fence/terminal。无双写或fallback path。

## 6. 行为与边界

### 6.1 Conditional behavior matrix

| 类别 | 场景 | exact target |
|---|---|---|
| Happy | attach→resolve→detach | receipt/lease exact；builder calls 0；detach后resolve missing |
| Safe retry | same descriptor + same function repeated/interleaved | same receipt；generation一次；no wrapper |
| Duplicate | same descriptor + different function | `PROMPT_BUILDER_DUPLICATE`；old function仍resolve |
| Mismatch | version/original fingerprint drift | binding changes；stable mismatch；old slot不泄漏/替换 |
| Exact ref | same id different revision | distinct slot；never latest/name resolve |
| Orphan | exact ref尚无durable Function | attach可成功但不是use proof；repository calls 0 |
| Lease/detach | resolve first then detach；detach first then resolve | old lease retained/new resolve missing；或resolve missing |
| ABA | detach old→reattach same descriptor/new function→old detach | new receipt；old guard mismatch；new function保留 |
| Restart | durable descriptor存在、new registry empty | resolve missing；exact reattach后new runtime receipt |
| Cancel/timeout | lifecycle call前/后cancel | pre-call 0；post-return process fact；本Action无timer/timeout |
| Redaction | function/Proxy/private marker | error/receipt/fixture无marker/function text/stack；trap safe mapping |

### 6.2 当前唯一write裁决

**当前design incomplete时产品write allowlist为空。** 不得创建candidate source/fixture/test。

BLOCK-03/12 accepted后，唯一conditional allowlist为：

1. `packages/sdk/src/function/domain/prompt-builder.ts`
2. `packages/sdk/src/function/ports/prompt-builder-registry.ts`
3. `packages/sdk/src/function/application/prompt-builder-attachments.ts`
4. `packages/sdk/test/fixtures/item-05/prompt-builder-attachment-v1.json`
5. `packages/sdk/test/item-05/prompt-builder.test.ts`

### 6.3 永久denylist

- 其他ITEM-05 source/test/fixture、shared docs、其他Item、examples、scripts、native/Host/Store/Provider。
- ITEM-03/04/06 source；缺export必须由其owner修订，不复制。
- package/lock/tsconfig/export/API report/generated bundle/coverage/cache。
- second Map/WeakMap/registry/error ledger、callback wrapper/bind/cache、Clock/timer/signal、invocation、Function repository/latest lookup。
- message/resource grammar或canonicalizer、callback serialization/function text、prompt/input/output body、产品schema/entity、secret/path。

## 7. 验收目标（BLOCK-03/12 accepted后生效）

### 7.1 FX-ITEM-05-013 closed schema

Top-level own keys exact `schemaVersion,fixtureId,descriptors,attachCases,useDetachCases,restartCases,invalidCases`；`schemaVersion=1`、`fixtureId="FX-ITEM-05-013"`。

```ts
interface PromptBuilderAttachmentFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-013";
  readonly descriptors: readonly Readonly<{
    descriptorId: string;
    functionRef: Readonly<{
      kind: "product-function";
      id: string;
      revision: number;
    }>;
    kind: "prompt_builder_v1";
    key: string;
    version: string;
    fingerprint: `sha256:${string}`;
    expectedBindingFingerprint: `sha256:${string}`;
  }>[];
  readonly attachCases: readonly Readonly<{
    caseId: string;
    runtimeInstanceId: string;
    firstDescriptorId: string;
    retryDescriptorId: string;
    firstCallbackLabel: "builder-a" | "builder-b";
    retryCallbackLabel: "builder-a" | "builder-b";
    relation: "same" | "different-callback" | "version-drift" |
      "fingerprint-drift";
    expected: "SUCCESS" | "PROMPT_BUILDER_DUPLICATE" |
      "PROMPT_BUILDER_FINGERPRINT_MISMATCH";
    expectedReceiptDigest?: `sha256:${string}`;
  }>[];
  readonly useDetachCases: readonly Readonly<{
    caseId: string;
    runtimeInstanceId: string;
    initialDescriptorId: string;
    resolveDescriptorId: string;
    initialCallbackLabel: "builder-a" | "builder-b";
    reattachCallbackLabel?: "builder-a" | "builder-b";
    order: "two-resolves" | "resolve-then-detach" |
      "detach-then-resolve" | "detach-reattach-old-detach" |
      "revision-isolation";
    expectedResolve: readonly ("SUCCESS" | "PROMPT_BUILDER_MISSING")[];
    expectedDetach: readonly ("SUCCESS" |
      "PROMPT_BUILDER_FINGERPRINT_MISMATCH")[];
    expectedAttachmentReceiptDigests: readonly `sha256:${string}`[];
    expectedLeaseDigests: readonly `sha256:${string}`[];
  }>[];
  readonly restartCases: readonly Readonly<{
    caseId: string;
    descriptorId: string;
    oldRuntimeInstanceId: string;
    newRuntimeInstanceId: string;
    callbackLabel: "builder-a" | "builder-b";
    reattach: boolean;
    expected: "PROMPT_BUILDER_MISSING" | "SUCCESS";
    expectedReceiptDigest?: `sha256:${string}`;
    expectedLeaseDigest?: `sha256:${string}`;
  }>[];
  readonly invalidCases: readonly Readonly<{
    caseId: string;
    method: "attach" | "resolveUseLease" | "detach";
    target: "wrapper" | "functionRef" | "descriptor" | "callback" |
      "expectedAttachmentReceiptDigest";
    variant: "missing" | "extra" | "accessor" | "inherited" |
      "proxy-throw" | "kind" | "key" | "version" | "fingerprint" |
      "ref" | "non-callable" | "receipt-digest";
    expectedCode: "FUNCTION_INVALID";
    expectedIssuePath: string;
    expectedGenericCalls: 0;
  }>[];
}
```

Descriptor baseline固定：ref为 `{kind:"product-function",id:"prompt.fixture",revision:7}`、key=`prompt.main`、kind=`prompt_builder_v1`。`base` version=`1`、fingerprint=`sha256:` + 64个`1`；`version-drift`只把version改为`2`；`fingerprint-drift`只把hex改为64个`2`；`revision-drift`只把ref revision改为`8`。Runtime IDs只用`runtime-fixture-a/b`。每个case创建fresh registry，不跨case共享counter/slot。

Counts exact：descriptors `4`、attachCases `4`、useDetachCases `5`、restartCases `2`、invalidCases `12`。数组顺序与IDs exact：

```text
descriptors:
base,version-drift,fingerprint-drift,revision-drift

attachCases:
same-callback,different-callback,version-drift,fingerprint-drift

useDetachCases:
two-resolves,resolve-then-detach,detach-then-resolve,aba,revision-isolation

restartCases:
restart-missing,restart-reattach

invalidCases:
wrapper-missing,wrapper-extra,wrapper-accessor,wrapper-inherited,
wrapper-proxy-throw,ref-invalid,kind-invalid,key-invalid,version-invalid,
fingerprint-invalid,callback-non-callable,receipt-digest-invalid
```

Attach relations exact：same a→a success且有receipt；different a→b duplicate；base→version mismatch；base→fingerprint mismatch。Use rows的`initialDescriptorId/resolveDescriptorId`依次为`base/base,base/base,base/base,base/base,base/revision-drift`：two-resolves=`SUCCESS,SUCCESS`；resolve-then-detach=`SUCCESS,PROMPT_BUILDER_MISSING`且detach success；detach-then-resolve=detach success后missing；ABA=detach success、reattach b、old detach mismatch、new resolve success；revision-isolation只attachbase而resolve revision-drift，结果missing。Restart missing在old runtime attach a，new runtime不reattach并missing；restart reattach在new runtime attach a后success。

Invalid paths exact：`/builder`、`/extra`、`/builder`、`/functionRef`、`""`、`/functionRef`、`/descriptor/kind`、`/descriptor/key`、`/descriptor/version`、`/descriptor/fingerprint`、`/builder`、`/expectedAttachmentReceiptDigest`，顺序对应上列12 IDs。全部generic calls=0。

Callback只以label由test创建real functions；A/B各有会throw的own property getter与private marker，fixture不含function或marker。所有expected binding/receipt/lease digest是lowercase literal，由independent Node SHA离线计算，不调用production helper生成；test-local oracle先复算literal，再dynamic import candidate。

### 7.2 Focused oracle与mutation strength

Test必须：

1. dynamic candidate import前验证fixture exact keys/count/order/unique/digest/sensitivity；
2. test-local只用`node:crypto`实现UTF8/FRAME、binding及ITEM-06 descriptor/receipt/lease oracle；
3. dynamic import accepted ITEM-06 registry证明generic facts，再import candidate；
4. 逐字段比较attach/retry/duplicate/mismatch/resolve/detach/ABA/restart/ref-isolation与generic call count；
5. 断言callback calls恒0、identity exact、throwing properties未读、对象未freeze/serialize；
6. source scan证明无Map/WeakMap/create registry/wrapper/bind/call/Clock/timer/Store/Function lookup/second canonicalizer。

| Mutant | 必须失败的oracle |
|---|---|
| object builder被bind/wrap后attach | same retry变duplicate；identity/source scan |
| kind或original fingerprint漏出binding | independent binding literal/sensitivity mismatch |
| key/version/frame/domain tag漏掉或换序 | independent digest mismatch |
| generic descriptor直接用original fingerprint | generic receipt/lease literal mismatch |
| attach前查Function/latest | orphan/ref-isolation call-order与source scan |
| different function silent replace | duplicate后old function仍resolve |
| mismatch按message映射或泄漏current descriptor | exact code/shape/redaction |
| detach无receipt guard | ABA old detach误删new slot |
| issued lease被detach改写 | resolve-first old identity丢失 |
| callback序列化/冻结/执行/hash | getter/private marker/call counter失败 |
| module-local Map/WeakMap/cache | restart/Runtime isolation/source scan |
| ACT-005产生timeout/threw/output-invalid | exact error coverage与callback calls 0 |

### 7.3 Direct argv target

全部`cwd=/Users/yijunwang/code/prologue`、environment exact `CI=1`、`NO_COLOR=1`、timeout `180s`。Toolchain：Node `v24.14.0`、TypeScript `5.9.3`、Vitest `4.1.10`。当前command 1必须失败 `DESIGN_NOT_ACCEPTED`；design blockers `01～12`关闭后由维护者把`accepted=false`改为`true`并填满exact pins，才可期望exit `0`。

1. Design/source gate：

```json
["node","--input-type=module","--eval","import{createHash}from'node:crypto';import{existsSync,readFileSync}from'node:fs';const accepted=false;if(!accepted)throw new Error('DESIGN_NOT_ACCEPTED');const p={},required=['packages/sdk/src/host/contract.ts','packages/sdk/src/model/domain/resolution.ts','packages/sdk/src/model/domain/model-input.ts','packages/sdk/src/kernel/sha256.ts','packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/exact-ref.ts','packages/sdk/src/kernel/admin/attachment-registry.ts'];if(required.some(f=>!existsSync(f))||Object.keys(p).sort().join(',')!==[...required].sort().join(','))throw new Error('UPSTREAM_NOT_ACCEPTED');for(const f of required)if(createHash('sha256').update(readFileSync(f)).digest('hex')!==p[f])throw new Error('SOURCE_DRIFT:'+f)"]
```

2. Closed fixture：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/prompt-builder-attachment-v1.json','utf8')),k=(o,a)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...a].sort().join(','),d=/^sha256:[a-f0-9]{64}$/,order=(a,s)=>a.map(v=>v.caseId??v.descriptorId).join(',')===s;if(!k(x,['schemaVersion','fixtureId','descriptors','attachCases','useDetachCases','restartCases','invalidCases'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-013')throw new Error('ROOT');if(!order(x.descriptors,'base,version-drift,fingerprint-drift,revision-drift')||!order(x.attachCases,'same-callback,different-callback,version-drift,fingerprint-drift')||!order(x.useDetachCases,'two-resolves,resolve-then-detach,detach-then-resolve,aba,revision-isolation')||!order(x.restartCases,'restart-missing,restart-reattach')||!order(x.invalidCases,'wrapper-missing,wrapper-extra,wrapper-accessor,wrapper-inherited,wrapper-proxy-throw,ref-invalid,kind-invalid,key-invalid,version-invalid,fingerprint-invalid,callback-non-callable,receipt-digest-invalid'))throw new Error('ORDER');if(x.descriptors.length!==4||x.attachCases.length!==4||x.useDetachCases.length!==5||x.restartCases.length!==2||x.invalidCases.length!==12)throw new Error('COUNT');const one='sha256:'+'1'.repeat(64),two='sha256:'+'2'.repeat(64),idsD=new Set(x.descriptors.map(v=>v.descriptorId));if(idsD.size!==4||x.descriptors.some(v=>!k(v,['descriptorId','functionRef','kind','key','version','fingerprint','expectedBindingFingerprint'])||!k(v.functionRef,['kind','id','revision'])||v.functionRef.kind!=='product-function'||v.functionRef.id!=='prompt.fixture'||v.kind!=='prompt_builder_v1'||v.key!=='prompt.main'||!d.test(v.expectedBindingFingerprint)))throw new Error('DESCRIPTORS');const[b,v,f,r]=x.descriptors;if(b.version!=='1'||b.fingerprint!==one||b.functionRef.revision!==7||v.version!=='2'||v.fingerprint!==one||v.functionRef.revision!==7||f.version!=='1'||f.fingerprint!==two||f.functionRef.revision!==7||r.version!=='1'||r.fingerprint!==one||r.functionRef.revision!==8)throw new Error('BASELINE');const ae=[['same-callback','base','base','builder-a','builder-a','same','SUCCESS'],['different-callback','base','base','builder-a','builder-b','different-callback','PROMPT_BUILDER_DUPLICATE'],['version-drift','base','version-drift','builder-a','builder-a','version-drift','PROMPT_BUILDER_FINGERPRINT_MISMATCH'],['fingerprint-drift','base','fingerprint-drift','builder-a','builder-a','fingerprint-drift','PROMPT_BUILDER_FINGERPRINT_MISMATCH']];if(JSON.stringify(x.attachCases.map(c=>[c.caseId,c.firstDescriptorId,c.retryDescriptorId,c.firstCallbackLabel,c.retryCallbackLabel,c.relation,c.expected]))!==JSON.stringify(ae)||x.attachCases.some(c=>c.runtimeInstanceId!=='runtime-fixture-a'||!idsD.has(c.firstDescriptorId)||!idsD.has(c.retryDescriptorId)||!k(c,c.expected==='SUCCESS'?['caseId','runtimeInstanceId','firstDescriptorId','retryDescriptorId','firstCallbackLabel','retryCallbackLabel','relation','expected','expectedReceiptDigest']:['caseId','runtimeInstanceId','firstDescriptorId','retryDescriptorId','firstCallbackLabel','retryCallbackLabel','relation','expected'])))throw new Error('ATTACH');const ue=[['two-resolves','base','base','two-resolves','SUCCESS|SUCCESS','',1,2],['resolve-then-detach','base','base','resolve-then-detach','SUCCESS|PROMPT_BUILDER_MISSING','SUCCESS',1,1],['detach-then-resolve','base','base','detach-then-resolve','PROMPT_BUILDER_MISSING','SUCCESS',1,0],['aba','base','base','detach-reattach-old-detach','SUCCESS','SUCCESS|PROMPT_BUILDER_FINGERPRINT_MISMATCH',2,1],['revision-isolation','base','revision-drift','revision-isolation','PROMPT_BUILDER_MISSING','',1,0]];if(JSON.stringify(x.useDetachCases.map(c=>[c.caseId,c.initialDescriptorId,c.resolveDescriptorId,c.order,c.expectedResolve.join('|'),c.expectedDetach.join('|'),c.expectedAttachmentReceiptDigests.length,c.expectedLeaseDigests.length]))!==JSON.stringify(ue)||x.useDetachCases.some(c=>c.runtimeInstanceId!=='runtime-fixture-a'||!idsD.has(c.initialDescriptorId)||!idsD.has(c.resolveDescriptorId)||c.initialCallbackLabel!=='builder-a'||!k(c,c.caseId==='aba'?['caseId','runtimeInstanceId','initialDescriptorId','resolveDescriptorId','initialCallbackLabel','reattachCallbackLabel','order','expectedResolve','expectedDetach','expectedAttachmentReceiptDigests','expectedLeaseDigests']:['caseId','runtimeInstanceId','initialDescriptorId','resolveDescriptorId','initialCallbackLabel','order','expectedResolve','expectedDetach','expectedAttachmentReceiptDigests','expectedLeaseDigests'])||(c.caseId==='aba'&&c.reattachCallbackLabel!=='builder-b')))throw new Error('USE');const re=[['restart-missing',false,'PROMPT_BUILDER_MISSING'],['restart-reattach',true,'SUCCESS']];if(JSON.stringify(x.restartCases.map(c=>[c.caseId,c.reattach,c.expected]))!==JSON.stringify(re)||x.restartCases.some(c=>c.descriptorId!=='base'||c.oldRuntimeInstanceId!=='runtime-fixture-a'||c.newRuntimeInstanceId!=='runtime-fixture-b'||c.callbackLabel!=='builder-a'||!k(c,c.expected==='SUCCESS'?['caseId','descriptorId','oldRuntimeInstanceId','newRuntimeInstanceId','callbackLabel','reattach','expected','expectedReceiptDigest','expectedLeaseDigest']:['caseId','descriptorId','oldRuntimeInstanceId','newRuntimeInstanceId','callbackLabel','reattach','expected'])))throw new Error('RESTART');const ie=[['wrapper-missing','attach','wrapper','missing','/builder'],['wrapper-extra','attach','wrapper','extra','/extra'],['wrapper-accessor','attach','wrapper','accessor','/builder'],['wrapper-inherited','attach','wrapper','inherited','/functionRef'],['wrapper-proxy-throw','attach','wrapper','proxy-throw',''],['ref-invalid','attach','functionRef','ref','/functionRef'],['kind-invalid','attach','descriptor','kind','/descriptor/kind'],['key-invalid','attach','descriptor','key','/descriptor/key'],['version-invalid','attach','descriptor','version','/descriptor/version'],['fingerprint-invalid','attach','descriptor','fingerprint','/descriptor/fingerprint'],['callback-non-callable','attach','callback','non-callable','/builder'],['receipt-digest-invalid','detach','expectedAttachmentReceiptDigest','receipt-digest','/expectedAttachmentReceiptDigest']];if(JSON.stringify(x.invalidCases.map(c=>[c.caseId,c.method,c.target,c.variant,c.expectedIssuePath]))!==JSON.stringify(ie)||x.invalidCases.some(c=>!k(c,['caseId','method','target','variant','expectedCode','expectedIssuePath','expectedGenericCalls'])||c.expectedCode!=='FUNCTION_INVALID'||c.expectedGenericCalls!==0))throw new Error('INVALID');const ids=[...x.attachCases,...x.useDetachCases,...x.restartCases,...x.invalidCases].map(v=>v.caseId),raw=JSON.stringify(x),dig=[];for(const q of x.descriptors)dig.push(q.fingerprint,q.expectedBindingFingerprint);for(const q of x.attachCases)if(q.expectedReceiptDigest)dig.push(q.expectedReceiptDigest);for(const q of x.useDetachCases)dig.push(...q.expectedAttachmentReceiptDigests,...q.expectedLeaseDigests);for(const q of x.restartCases)dig.push(...[q.expectedReceiptDigest,q.expectedLeaseDigest].filter(Boolean));if(new Set(ids).size!==ids.length||dig.some(q=>!d.test(q))||/authorization|bearer|secret|tokenValue|promptBody|responseBody|endpoint/i.test(raw)||raw.includes('/Users/'))throw new Error('CONTENT')"]
```

3. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/prompt-builder.test.ts"]
```

4. Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/function/domain/prompt-builder.ts","packages/sdk/src/function/ports/prompt-builder-registry.ts","packages/sdk/src/function/application/prompt-builder-attachments.ts","packages/sdk/src/model/domain/resolution.ts","packages/sdk/src/model/domain/model-input.ts","packages/sdk/src/kernel/sha256.ts","packages/sdk/src/kernel/admin/errors.ts","packages/sdk/src/kernel/admin/exact-ref.ts","packages/sdk/src/kernel/admin/attachment-registry.ts","packages/sdk/test/item-05/prompt-builder.test.ts"]
```

5. Source-boundary scan：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const ps=['packages/sdk/src/function/domain/prompt-builder.ts','packages/sdk/src/function/ports/prompt-builder-registry.ts','packages/sdk/src/function/application/prompt-builder-attachments.ts'],s=ps.map(p=>readFileSync(p,'utf8')).join('\\n');for(const x of['new Map','WeakMap','createExecutableAttachmentRegistry(','.bind(','.call(','.apply(','Reflect.apply','Object.is(','builder(','callback(','setTimeout','setInterval','Date.now','Math.random','fetch(','node:','readFile','writeFile','process.env','repository','latest','CanonicalModelMessage','resourceRefs'])if(s.includes(x))throw new Error('FORBIDDEN:'+x)"]
```

6. Scoped whitespace：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';for(const f of['packages/sdk/src/function/domain/prompt-builder.ts','packages/sdk/src/function/ports/prompt-builder-registry.ts','packages/sdk/src/function/application/prompt-builder-attachments.ts','packages/sdk/test/fixtures/item-05/prompt-builder-attachment-v1.json','packages/sdk/test/item-05/prompt-builder.test.ts']){const s=readFileSync(f,'utf8');if(!s.endsWith('\\n')||/[\\t ]+$/m.test(s)||s.includes('\\r'))throw new Error('WHITESPACE:'+f)}"]
```

## 8. 失败与恢复

### 8.1 当前失败行为

- design blockers存在时allowlist为空；任何product source/fixture/test写入都越界。
- generic/model source缺失不能用test double、domain Map、local message type/canonicalizer、callback wrapper或copy-paste预实现。
- shared docs修订会使WO-001～004及ITEM-03/06 pins drift；各owner必须显式review/re-pin，不能只改本页status。

### 8.2 Conditional Definition of Done

只有全部成立才完成：

1. Design blockers `01～12`由唯一owner关闭；shared Contract/Behavior/Plan与第4～7节byte-equivalent，本页design改ready。
2. 受影响WO source pins逐项review；顺序前置ITEM-05 WO-001～004与direct source前置ITEM-03 WO-008/009、ITEM-06 WO-001/006均done/accepted，actual source SHA进入command 1；execution改ready后才写代码。
3. 五个conditional allowlist文件是全部diff；denylist零修改，无dependency/export/generated output。
4. Callable、descriptor compiler、binding digest、generic projection、five lifecycle error mappings与orphan semantics exact。
5. Fixture counts/closed schema/literal digests通过；independent oracle先于candidate import，全部mutants被杀死。
6. Attach/retry/duplicate/mismatch/ref-isolation/resolve/detach/ABA/restart/concurrency/redaction通过；builder invocation count恒0。
7. 六条direct argv exit0，无skip/todo/only/flaky retry；source scan无第二state/message owner。
8. Handoff只报告五个changed paths、六条命令结果与未决项；成功时未决项exact为`无`，不生成额外目录或状态文件。

### 8.3 Crash/restart与不可回滚边界

- lifecycle validation/hash failure在generic call前无effect；generic sync failure按accepted slot state，domain无partial cache。
- attach/resolve/detach return后是process fact，不伪造rollback。Process crash使slot/lease丢失；new runtime exact reattach。
- issued lease后callback/timeout/terminal failure归ACT-008/ITEM-04，不由registry重放、reconcile或自动detach。
- descriptor/callback replacement只允许current receipt exact detach后new attach；different callback attach不能silent overwrite。
- Provider dispatch后不可回滚；ACT-008只能读取fence/receipt settle或进入reconciliation，不能因builder是deterministic便自动再次调用。

### 8.4 Handoff when still blocked

若accepted owner选择不同callback/API/preimage/error/message owner/allowlist，维护者必须保留`incomplete`并报告exact changed symbol、唯一owner、最小修订、受影响pins与machine unlock case。不得让实现者自行裁决或用实现反推设计。

## 9. 开工顺序

1. **Design owners：** 按第0节修订ITEM-05 Contract/Behavior/Plan、ACT-006/007/008投影、ITEM-03 model-input与ITEM-04 fence seam；同步所有受影响pins。
2. **Design review：** 逐项证明第4～8节与accepted source byte-equivalent，再把design改`ready`；不等价则继续incomplete。
3. **Execution prerequisites：** 等ITEM-05 WO-001～004、ITEM-03 WO-008/009、ITEM-06 WO-001/006 done/accepted，补actual SHA并把execution改`ready`。
4. **Fixture/oracle first：** 创建FX-013与independent test；dynamic candidate import红灯只因target modules missing。
5. **Implement lifecycle：** 创建pure domain/Port/application adapter，仅委托唯一generic registry，不实现callback invocation/message resolution/state。
6. **Verify：** 依次运行第7.3节commands 1→2→3→4→5→6；不放宽fixture/error/race/source scan。
7. **Scope/handoff：** 比较开工前后status，只交付五个allowlist paths与exact results，保留共享工作树其他改动。
