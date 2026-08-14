# WO-ITEM-05-003 semantic validator attachment lifecycle

> 本文件是本 Work Order 的唯一技术需求书。执行者只读取本文件与第 2.2 节列出的 current accepted source，不从历史 SDK、相邻 WO 或聊天记录补猜 callback、registry、error、digest 或 consumer 语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 唯一执行 blocker | 无；实现与独立交叉验收已 `accepted` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-002` / `BEH-ITEM-05-002`、`BEH-ITEM-05-009` |
| Attachment protocol | `1` |

**验收结论：`ready / done`，实现与独立交叉验收已 `accepted`。** WO-002 已 `done / accepted`；ITEM-06 `WO-ITEM-06-006` 已 `done`，current `packages/sdk/src/kernel/admin/attachment-registry.ts` 已提供唯一 process-local callback slot、use lease、receipt-guarded detach 与 restart 语义；ITEM-02 SHA、ITEM-06 exact-ref/Admin error source及 WO-001 Contract descriptor也都已存在。Semantic callback只依赖本任务owned bounded resolution context type，不依赖尚未落地的ITEM-03 receipt source。本任务不等待 ITEM-06 其他 Admin CRUD source，不建立 source checksum、文档 pin、全树 snapshot、zero-drift、模型绑定或独立 evidence gate。

## 1. 功能与目标

### 1.1 唯一 outcome

把 App 提供的 semantic validator callable 绑定到当前 Runtime 已创建的唯一 ITEM-06 executable attachment registry：

```text
exact Contract ref + semantic descriptor + callable
→ closed attachment-input validation
→ kind-bound registry descriptor
→ injected ITEM-06 registry attach
→ process-local ITEM-05 receipt

frozen Contract descriptor + same exact ref
→ resolve one current use lease
→ downstream invocation owner持有原 callable identity
```

Contract definition只持久化 descriptor；callback、use lease、runtime instance ID 和 slot 永不持久化。same descriptor + same function identity是幂等 retry；different function不能 silent replace；kind/version/fingerprint drift稳定 mismatch；新 Runtime registry为空，必须 exact reattach。

### 1.2 本 Action 不做

- 不调用 callback，不读取 callback own properties，不验证返回 issues，不处理 throw/reject/timeout/cancel/late result。它们唯一归 `WO-ITEM-05-009`。
- 不查询 Contract repository、direction、exists/current/latest，不实现 Contract Admin/CAS。Orphan attach只证明当前 process slot存在，不证明 durable definition存在或可执行。
- 不创建第二 `Map`、`WeakMap`、registry、callback wrapper、`.bind` cache、lease store、timer、Clock或background cleanup。
- 不持久化 callback/lease/receipt/runtime ID，不写 Store、Host、Operation、Event、ResultResource或Provider。
- 不新增 public facade、package export、API report、dependency、产品 schema/entity、compat adapter或结果归档。
- 不声称 caller fingerprint 是 Runtime 验证的 code attestation；Runtime只验证 descriptor lexical并把全部 identity facts绑定进 digest。

### 1.3 Adeptify source classification

| 分类 | 裁决 |
|---|---|
| direct | 复用产品目标：Contract semantic validator、ProductFunction input-aware result validator，以及 restart 后 executable callback必须重新注册的行为 |
| partial | 只借鉴“descriptor持久化、callback留在process、schema后执行semantic validation”的行为；Adeptify 的 WeakMap handle、callback object和错误体系不迁入 |
| borrow | 不复制源码；测试场景只保留 same callback retry、restart missing/reattach 和 schema-before-semantic 三个通用 oracle |
| greenfield | 两类 discriminated callable、ITEM-06 generic registry adapter、kind-bound fingerprint、use lease/ABA guard、safe error projection与 FX-003 均为 Prologue-owned design |

## 2. 必要背景与系统边界

### 2.1 唯一 owner

- ITEM-06 registry是 callback slot、generation、receipt、lease sequence 与 detach linearization 的唯一 state owner。
- ITEM-05 本 Action只拥有 semantic descriptor到generic descriptor的映射、ITEM-05 lifecycle Port、输入 fence与domain error projection。
- Runtime composition为每个已验证 `runtimeInstanceId` 创建恰好一个 ITEM-06 registry并注入本服务。本 Action不得自行实例化 registry或让 App mint runtime ID。
- `WO-ITEM-05-009` 是 callback invocation、issue normalization、deadline/cancel、`VALIDATOR_THREW/TIMEOUT` 的唯一 owner。
- ITEM-04 仍是 Operation/Attempt/Event/ResultResource 与 terminal race 的唯一 owner；本 Action不创建第二 execution state。

### 2.2 Current accepted direct source

| Source | 本任务消费的 exact fact |
|---|---|
| `packages/sdk/src/function/domain/contract.ts`（WO-001 `done`） | `ContractSemanticValidatorDescriptor`；kind/key/version/fingerprint rules |
| `packages/sdk/src/kernel/identity.ts` | type-only `ExactRef<"contract">` |
| `packages/sdk/src/kernel/sha256.ts` | `sha256Digest(Uint8Array): sha256:<lowercase hex>`；只用于 binding digest |
| `packages/sdk/src/kernel/admin/attachment-registry.ts`（ITEM-06 WO-006 `done`） | `ExecutableAttachmentRegistry`、attach/resolveUseLease/detach、same-function identity、receipt/lease |
| `packages/sdk/src/kernel/admin/errors.ts` | accepted generic error code vocabulary；raw error不透传 |
| `WO-ITEM-05-002` | Item内顺序前置；accepted 后才能开始本 WO，但本任务不 import schema validator |

若上述路径/export/signature不符，停止且产品 diff为 0，由对应 owner做最小修订；不得复制 SHA/exact-ref/error/registry或写local fallback。ITEM-06 WO-002/003/004没有进入本调用链，不是前置。

### 2.3 Exact consumers与 resolve owner

| Consumer | 消费方式 |
|---|---|
| `WO-ITEM-05-008` | 每次 run 在 Provider dispatch 前，用 frozen output Contract exact ref/descriptor resolve一次并把lease留在该run stack；missing/mismatch时Provider call count `0` |
| `WO-ITEM-05-009` | 只接收 WO-008 已取得的 typed lease；schema-valid output后调用，不重新resolve |
| `WO-ITEM-05-011` | scripted validator/harness parity；不取得generic registry handle |
| `WO-ITEM-05-013` | public `attachValidator`把同步 lifecycle attach投影为 Promise；protocol 1不暴露 public detach/hot replace |
| ITEM-03 direct ModelCall consumer | 只消费 `output_only_v1` callback/lease shape；不伪造 ProductFunction input/functionRef |

Resolve与detach只有 ITEM-06 registry的一次线性化：resolve先赢时已发lease继续指向旧callback；detach先赢时future resolve为missing。WO-007不持有或持久化lease，WO-009不二次resolve，因此不存在 prepare→dispatch 的 attachment TOCTOU owner分裂。

## 3. 架构位置与调用链

### 3.1 Shared callback和public attachment types

Shared Contract的 attachment protocol 1 exact surface为：

```ts
export interface ValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly severity: "error" | "warning";
}

export interface SemanticValidationResolutionContextV1 {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly source: "exact" | "purpose_binding";
  readonly resolutionReceiptDigest: `sha256:${string}`;
}

export type ProductFunctionSemanticValidatorV1<TInput, TOutput> =
  (input: Readonly<{
    output: Readonly<TOutput>;
    input: Readonly<TInput>;
    context: Readonly<{
      consumer: "product_function";
      functionRef: ExactRef<"product-function">;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      resolution: SemanticValidationResolutionContextV1;
      signal: AbortSignal;
    }>;
  }>) => Promise<readonly ValidationIssue[]>;

export type OutputOnlySemanticValidatorV1<TOutput> =
  (input: Readonly<{
    output: Readonly<TOutput>;
    context: Readonly<{
      consumer: "model_call" | "product_function";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      resolution: SemanticValidationResolutionContextV1;
      signal: AbortSignal;
    }>;
  }>) => Promise<readonly ValidationIssue[]>;

export type ValidatorAttachmentInputV1<TInput, TOutput> =
  | Readonly<{
      contractRef: ExactRef<"contract">;
      descriptor: ContractSemanticValidatorDescriptor &
        Readonly<{ kind: "product_function_v1" }>;
      validator: ProductFunctionSemanticValidatorV1<TInput, TOutput>;
    }>
  | Readonly<{
      contractRef: ExactRef<"contract">;
      descriptor: ContractSemanticValidatorDescriptor &
        Readonly<{ kind: "output_only_v1" }>;
      validator: OutputOnlySemanticValidatorV1<TOutput>;
    }>;

export interface ValidatorAttachmentReceiptV1 {
  readonly definitionRef: ExactRef<"contract">;
  readonly descriptor: ContractSemanticValidatorDescriptor;
  readonly attachedAtRuntimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ContractApi {
  attachValidator<TInput, TOutput>(
    input: ValidatorAttachmentInputV1<TInput, TOutput>,
  ): Promise<ValidatorAttachmentReceiptV1>;
}
```

Callback必须是function object；不接受 `{validate(){}}` object，不对function做bind/wrap/freeze/toString/hash/JSON serialization。ACT-003只检查 `typeof validator === "function"` 并保持 `Object.is` identity。Callback返回值上限为所用 frozen Contract的 `maxIssues`（hard cap 100），path最大256 UTF-8 bytes；这些规则由WO-009在调用时执行，本 Action不预读返回值。Validator使用调用方剩余的 Function/ModelCall deadline与同一 AbortSignal；本 Action不创建独立timeout。

`validator-registry.ts`是`SemanticValidationResolutionContextV1`与两类callable的source owner；
该context只携带schemaVersion、exact model ref、resolution source和receipt digest，不引用尚未落地的
ITEM-03 resolution receipt source，也不暴露credential/provider/adapter信息。ACT-003只保存callable
identity，永不构造或读取context；WO-009从届时accepted model-resolution result复制并closed-validate
这四项后才调用callback。

### 3.2 Internal lifecycle Port

`validator-registry.ts`导出以下窄surface；generic registry不得泄漏给consumer：

```ts
export type SemanticValidatorCallableV1 =
  | ProductFunctionSemanticValidatorV1<unknown, unknown>
  | OutputOnlySemanticValidatorV1<unknown>;

export interface ValidatorRegistryDescriptorV1 {
  readonly contractRef: ExactRef<"contract">;
  readonly kind: ContractSemanticValidatorDescriptor["kind"];
  readonly key: string;
  readonly version: string;
  readonly callbackFingerprint: `sha256:${string}`;
  readonly bindingFingerprint: `sha256:${string}`;
}

export type ValidatorRegistryFaultV1 =
  | "missing" | "mismatch" | "duplicate" | "contract_mismatch";

export type ValidatorRegistryResultV1<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; fault: ValidatorRegistryFaultV1 }>;

export interface ValidatorRegistryReceiptV1 {
  readonly runtimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ValidatorRegistryUseLeaseV1 extends ValidatorRegistryReceiptV1 {
  readonly leaseDigest: `sha256:${string}`;
  readonly validator: SemanticValidatorCallableV1;
}

export interface ValidatorRegistryPortV1 {
  attach(input: Readonly<{
    descriptor: ValidatorRegistryDescriptorV1;
    validator: SemanticValidatorCallableV1;
  }>): ValidatorRegistryResultV1<ValidatorRegistryReceiptV1>;
  resolveUseLease(input: Readonly<{
    descriptor: ValidatorRegistryDescriptorV1;
  }>): ValidatorRegistryResultV1<ValidatorRegistryUseLeaseV1>;
  detach(input: Readonly<{
    descriptor: ValidatorRegistryDescriptorV1;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): ValidatorRegistryResultV1<undefined>;
}

export function createValidatorRegistryPortV1(
  registry: ExecutableAttachmentRegistry<"contract", SemanticValidatorCallableV1>,
): ValidatorRegistryPortV1;
```

Adapter传给generic registry的descriptor exact为：

```ts
const registryDescriptor = {
  ref: descriptor.contractRef,
  key: descriptor.key,
  version: descriptor.version,
  fingerprint: descriptor.bindingFingerprint
} as const;
```

Adapter不得实例化registry或保存状态。它只把accepted ITEM-06 error投影为四个closed fault；`ADMIN_INPUT_INVALID`、未知/畸形throw或accepted primitive行为漂移一律 `contract_mismatch`，不读取message/stack/cause。

### 3.3 Application service

`validator-attachments.ts`导出：

```ts
export interface ValidatorAttachmentUseLeaseV1 {
  readonly definitionRef: ExactRef<"contract">;
  readonly descriptor: ContractSemanticValidatorDescriptor;
  readonly attachedAtRuntimeInstanceId: string;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly validator: SemanticValidatorCallableV1;
}

export interface ValidatorAttachmentLifecycleV1 {
  attachValidator<TInput, TOutput>(
    input: ValidatorAttachmentInputV1<TInput, TOutput>,
  ): ValidatorAttachmentReceiptV1;
  resolveUseLease(input: Readonly<{
    contractRef: ExactRef<"contract">;
    descriptor: ContractSemanticValidatorDescriptor;
  }>): ValidatorAttachmentUseLeaseV1;
  detach(input: Readonly<{
    contractRef: ExactRef<"contract">;
    descriptor: ContractSemanticValidatorDescriptor;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): void;
}

export function createValidatorAttachmentLifecycleV1(
  registry: ValidatorRegistryPortV1,
): ValidatorAttachmentLifecycleV1;
```

三方法input均须ordinary plain closed object；只接受own enumerable data fields，拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy trap/explicit undefined。Validation顺序：outer wrapper → contractRef → descriptor `kind,key,version,fingerprint` → callback或expected receipt digest。第一个extra key按code-unit排序；path用RFC 6901 escaping。

Descriptor attachment fence是本 Action的唯一 runtime request validator：kind closed union；key UTF-8 `1..128`、version UTF-8 `1..64`，两者exact `^[A-Za-z0-9][A-Za-z0-9._:@-]*$`；fingerprint exact lowercase `sha256:<64 hex>`。它不改变 WO-001 compiler对durable `ContractDefinition`的所有权，也不要求新增compiler export。

## 4. 技术逻辑

### 4.1 Binding fingerprint

`UTF8`无BOM；`U32`为4-byte unsigned big-endian；`FRAME(x)=U32(byteLength(x)) || x`：

```text
validatorBindingFingerprint = SHA256(
  UTF8("prologue-contract-semantic-validator-binding-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(key))
  || FRAME(UTF8(version))
  || FRAME(UTF8(callbackFingerprint))
)
```

四项任一变化必须改变 binding fingerprint。App callback fingerprint仍原样投影在 ITEM-05 receipt/lease descriptor；generic registry只看binding fingerprint，从而把`kind`纳入slot mismatch/receipt identity。不得把binding digest称为callback代码证明。

### 4.2 Exact control order

Attach：closed validate → binding SHA → port.attach → fresh recursive frozen receipt。Resolve：closed validate → binding SHA → port.resolve →验证returned runtime/digest/callback shape → fresh frozen lease。Detach：closed validate → binding SHA → port.detach with current receipt digest；return `void`。

所有local invalid在SHA/port前结束。Port success projection若missing/extra/accessor/unfrozen、digest不合法、descriptor/runtime drift或callback identity改变，按 `CONTRACT_MISMATCH`；不接受近似结果。Issued lease不被后续detach修改。

### 4.3 Stable error mapping

| Trigger | ITEM-05 code | retry / recovery |
|---|---|---|
| local wrapper/ref/descriptor/callback/digest invalid | `CONTRACT_INVALID` + one `CONTRACT_VALIDATOR_ATTACHMENT_INVALID` issue/path | `never / fix_input` |
| port `missing` | `VALIDATOR_MISSING` | `after_reattach / reattach` |
| port `mismatch`（含kind/version/fingerprint/current receipt drift） | `VALIDATOR_FINGERPRINT_MISMATCH` | `after_reattach / reattach` |
| port `duplicate`（same descriptor、different function） | `VALIDATOR_DUPLICATE` | `never / reattach` |
| malformed/unexpected port result/error | `CONTRACT_MISMATCH` | `never / contract_review` |

`CONTRACT_INVALID` enumerable keys exact `code,retry,recovery,issueRefs`；issueRefs是frozen singleton `{code:"CONTRACT_VALIDATOR_ATTACHMENT_INVALID",path}`。其余errors enumerable keys exact `code,retry,recovery,contractRef`，contractRef为fresh frozen validated ref。所有error `message===code`，`name/message` non-enumerable，`stack=undefined`，无cause/key/version/fingerprint/runtime ID/receipt/lease/callback/body/value。`VALIDATOR_THREW`、`VALIDATOR_TIMEOUT`不会由本 Action产生。

## 5. Contract

### CTR-ITEM-05-002

**Surface：** ITEM-05 internal `ValidatorRegistryPortV1`、`ValidatorAttachmentLifecycleV1`、
两类callable/descriptor/receipt/use-lease与kind-bound identity。Public protocol 1只由后续facade
投影`attachValidator`；generic ITEM-06 registry、resolve与detach不公开。

**输入 / 输出：** exact Contract ref + closed semantic descriptor + same function identity同步attach，
返回fresh frozen process receipt；frozen exact ref/descriptor同步resolve当前lease；current receipt-guarded
detach返回void。无callback invocation、Promise、I/O、durable write、Contract lookup或partial output。

**稳定错误：** lifecycle只产生`CONTRACT_INVALID`、`VALIDATOR_MISSING`、
`VALIDATOR_FINGERPRINT_MISMATCH`、`VALIDATOR_DUPLICATE`、`CONTRACT_MISMATCH`，shape、policy、
precedence与redaction按第4.3节。`VALIDATOR_THREW/TIMEOUT`归WO-009。

**Mock / 消费方：** Test注入accepted ITEM-06 registry与scripted functions；WO-008 resolve、WO-009
invoke、WO-011 harness、WO-013 facade及ITEM-03 output-only consumer消费窄surface。Mock不声称Host、
durability、sandbox、deadline interruption或cross-process safety。

**版本：** attachment protocol `1`。新增callback kind、改变binding preimage、slot key、same-function
identity、lease/detach/restart/error或public lifecycle surface均为breaking review。

### 5.1 文件 allowlist

#### 唯一四文件 allowlist

1. `packages/sdk/src/function/ports/validator-registry.ts`
2. `packages/sdk/src/function/application/validator-attachments.ts`
3. `packages/sdk/test/fixtures/item-05/attachment-restart-v1.json`
4. `packages/sdk/test/item-05/validator-attachment.test.ts`

若任一target在开工时已由未知owner创建，停止并报告；不得覆盖。WO-001/002和ITEM-06 source/test全部只读。

#### 永久 denylist

- 其他 ITEM-05 source/test/docs、其他 Item、`package.json`、lockfile、tsconfig、exports/API report/generated output。
- ITEM-02/06 source、Host/Store/Operation/Event/Provider/ResultResource/public facade。
- 第二 registry/Map/WeakMap、callback wrapper/bind/cache、Contract repository/latest lookup、timer/Clock、semantic invocation、product data。

Allowlist不足时停止，报告exact missing symbol、唯一owner、最小revision和machine unlock case；不得扩大scope。

## 6. 行为与边界

### 6.1 FX-ITEM-05-003 closed fixture

Top-level keys exact `schemaVersion,fixtureId,descriptors,attachCases,useDetachCases,restartCases,invalidCases`；`schemaVersion=1`、`fixtureId="FX-ITEM-05-003"`。Counts exact为 `4/6/6/2/12`：

```text
descriptors:
product-base,output-kind-drift,product-version-drift,product-fingerprint-drift

attachCases:
product-same-callback,output-same-callback,product-different-callback,
kind-drift,version-drift,fingerprint-drift

useDetachCases:
product-two-resolves,output-two-resolves,product-resolve-then-detach,
product-detach-then-resolve,product-aba,output-aba

restartCases:
restart-missing,restart-reattach

invalidCases:
wrapper-missing,wrapper-extra,wrapper-accessor,wrapper-inherited,
wrapper-proxy-throw,ref-invalid,kind-invalid,key-invalid,version-invalid,
fingerprint-invalid,callback-non-callable,receipt-digest-invalid
```

Baseline ref exact `{kind:"contract",id:"validator.fixture",revision:7}`，key `semantic.main`。Product base为kind `product_function_v1`、version `1`、fingerprint `sha256:` + 64个`1`；其他三个descriptor分别只改kind、version或fingerprint。Runtime只用`runtime-fixture-a/b`。Expected binding/receipt/lease digests必须为literal lowercase SHA，由test-local Node SHA oracle先复算；不得运行时从candidate output生成expected。Callback只以label进fixture，由test构造真实function。

Invalid expected paths exact：missing/accessor callback `/validator`，extra `/extra`，inherited ref `/contractRef`，Proxy `""`，ref `/contractRef`，descriptor fields `/descriptor/<field>`，non-callable `/validator`，detach digest `/expectedAttachmentReceiptDigest`；全部port call count `0`。

### 6.2 Focused matrix

- 两kind happy attach/resolve；same callback retry receipt exact；different callback duplicate后old identity仍resolve。
- kind/version/fingerprint各单变 mismatch；reverse object insertion order不改变binding/receipt。
- two resolves产生不同lease digest但同callback；resolve/detach两种顺序；receipt-guarded ABA old detach失败且new slot保留。
- restart new registry missing；exact reattach success且runtime/receipt/lease都属于new instance。
- 12 invalid cases及class/symbol/explicit undefined/throwing callback own property补充；callback invocation/property-read/freeze/serialization count均0。
- same Runtime interleaved两个exact Contract refs与两个Runtime并发隔离；结果与串行一致，无module state。
- all public errors/receipts/leases recursive frozen、closed/redacted；private marker不出现在JSON/message/stack。

### 6.3 Required mutant kills

| Mutant | 必须失败的 oracle |
|---|---|
| object callback或bind/wrapper | type/runtime negative、same function identity、source scan |
| kind/key/version/original fingerprint/frame/tag漏出preimage | four descriptor independent digest vectors |
| generic descriptor直接用original fingerprint | binding/receipt literal mismatch |
| Contract/latest lookup或orphan attach拒绝 | orphan attach call order/source scan |
| last-writer-wins replacement | duplicate后old callback identity |
| detach无current receipt guard | ABA old detach误删new slot |
| issued lease被detach改写 | resolve-first old lease identity |
| callback读取/执行/freeze/serialize/hash | throwing property/private marker/call counters |
| module Map/WeakMap/registry | restart与two-runtime isolation/source scan |
| ACT-003产生threw/timeout | error coverage exact排除、callback calls `0` |

## 7. 验收

全部命令 `cwd=/Users/yijunwang/code/prologue`，environment `CI=1 NO_COLOR=1`，timeout `180s`，expected exit `0`。不通过package-manager wrapper，不要求普通source checksum、snapshot或evidence文件。

1. Accepted source/export gate：

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';const p=['packages/sdk/src/function/domain/contract.ts','packages/sdk/src/function/domain/schema-validation.ts','packages/sdk/src/kernel/sha256.ts','packages/sdk/src/kernel/admin/attachment-registry.ts','packages/sdk/src/kernel/admin/errors.ts'];if(p.some(x=>!existsSync(x)))throw new Error('UPSTREAM_MISSING');const c=readFileSync(p[0],'utf8'),s=readFileSync(p[2],'utf8'),a=readFileSync(p[3],'utf8');for(const x of['export interface ContractSemanticValidatorDescriptor','export function compileContractDefinitionV1'])if(!c.includes(x))throw new Error('CONTRACT_SURFACE:'+x);if(!s.includes('export function sha256Digest'))throw new Error('SHA_SURFACE');for(const x of['export interface ExecutableAttachmentRegistry','export function createExecutableAttachmentRegistry'])if(!a.includes(x))throw new Error('REGISTRY_SURFACE:'+x)"]
```

2. FX-003 closed fixture gate：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/attachment-restart-v1.json','utf8')),exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),ids=(a)=>a.map(v=>v.caseId??v.descriptorId).join(','),d=/^sha256:[a-f0-9]{64}$/;if(!exact(x,['schemaVersion','fixtureId','descriptors','attachCases','useDetachCases','restartCases','invalidCases'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-003')throw new Error('ROOT');const e=['product-base,output-kind-drift,product-version-drift,product-fingerprint-drift','product-same-callback,output-same-callback,product-different-callback,kind-drift,version-drift,fingerprint-drift','product-two-resolves,output-two-resolves,product-resolve-then-detach,product-detach-then-resolve,product-aba,output-aba','restart-missing,restart-reattach','wrapper-missing,wrapper-extra,wrapper-accessor,wrapper-inherited,wrapper-proxy-throw,ref-invalid,kind-invalid,key-invalid,version-invalid,fingerprint-invalid,callback-non-callable,receipt-digest-invalid'];if([x.descriptors,x.attachCases,x.useDetachCases,x.restartCases,x.invalidCases].some((a,i)=>ids(a)!==e[i]))throw new Error('ORDER');const rows=[...x.descriptors,...x.attachCases,...x.useDetachCases,...x.restartCases,...x.invalidCases],all=JSON.stringify(rows),caseIds=[...x.attachCases,...x.useDetachCases,...x.restartCases,...x.invalidCases].map(v=>v.caseId);if(new Set(caseIds).size!==caseIds.length||[...all.matchAll(/sha256:[a-f0-9]+/g)].some(m=>!d.test(m[0]))||/authorization|bearer|secret|tokenValue|prompt|responseBody|endpoint|\\/Users\\//i.test(all))throw new Error('CONTENT')"]
```

3. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/validator-attachment.test.ts"]
```

4. Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/function/domain/contract.ts","packages/sdk/src/function/ports/validator-registry.ts","packages/sdk/src/function/application/validator-attachments.ts","packages/sdk/src/kernel/sha256.ts","packages/sdk/src/kernel/admin/errors.ts","packages/sdk/src/kernel/admin/attachment-registry.ts","packages/sdk/test/item-05/validator-attachment.test.ts"]
```

5. Production source-boundary scan：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const p=['packages/sdk/src/function/ports/validator-registry.ts','packages/sdk/src/function/application/validator-attachments.ts'],s=p.map(x=>readFileSync(x,'utf8')).join('\\n');for(const x of['new Map','WeakMap','createExecutableAttachmentRegistry(','.bind(','.call(','.apply(','Reflect.apply','Object.is(','callback(','validator(','toString','JSON.stringify','Date.now','Math.random','setTimeout','setInterval','fetch(','node:','readFile','writeFile','process.env','repository','latest','modelResolution:'])if(s.includes(x))throw new Error('FORBIDDEN:'+x)"]
```

6. Scoped whitespace：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';for(const f of['packages/sdk/src/function/ports/validator-registry.ts','packages/sdk/src/function/application/validator-attachments.ts','packages/sdk/test/fixtures/item-05/attachment-restart-v1.json','packages/sdk/test/item-05/validator-attachment.test.ts']){const s=readFileSync(f,'utf8');if(!s.endsWith('\\n')||/[\\t ]+$/m.test(s)||s.includes('\\r'))throw new Error('WHITESPACE:'+f)}"]
```

Definition of Done：

1. 开工时页首为 `ready / ready`，WO-002为`done / accepted`，command 1通过。
2. 四个allowlist path是全部本任务diff；denylist、upstream和docs零写入。
3. 两kind callback、ITEM-05 bounded resolution context、kind-bound digest、port/application exact API、five lifecycle error projections闭合；production不引用未落地ITEM-03 receipt type。
4. fixture `4/6/6/2/12`、focused matrix和全部mutants通过；independent oracle先于candidate import。
5. attach/retry/mismatch/duplicate/resolve/detach/ABA/restart/concurrency/redaction通过；callback invocation count恒为0。
6. 六条direct argv均exit 0，无skip/todo/only/flaky retry。
7. Handoff只报告四个changed paths、六条命令结果与unresolved；成功时unresolved exact `无`。

## 8. 失败与恢复

- Local validation或binding SHA失败：port call `0`，无slot/counter变化；local data丢弃。
- Generic attach/resolve/detach同步失败：按第4.3节投影；本层无partial cache或rollback。
- Process crash：slot/lease全部丢失；new Runtime exact reattach。Durable Contract仍由后续Admin owner查询，本层不伪恢复callback。
- Issued lease后的callback/terminal failure归WO-009/ITEM-04；registry不重放、detach或reconcile。
- Replacement只允许current receipt exact detach后new attach；different callback attach不能overwrite。

## 9. 开工顺序

1. 运行command 1，确认四个target仍不存在或由本任务新建。
2. 先创建FX-003和independent focused test，candidate missing是唯一预期红灯。
3. 实现窄Port adapter与application lifecycle；只委托唯一ITEM-06 registry。
4. 依次运行commands 1→2→3→4→5→6，审查actual scoped diff。
5. 按Definition of Done handoff；不更新source pin、checksum、evidence或全树门。
