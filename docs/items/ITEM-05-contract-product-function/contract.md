# ITEM-05 Contract Product Function Contracts

Contract version：`1.0.0-rc.16`；Contract schema dialect `prologue-json-schema-2020-12@1`；Canonical JSON encoding `1`；compiled-schema provenance `1`；compiled-schema instance `1`；invocation protocol `1`。

## Exact public 与 attachment types

```ts
export interface ContractApi {
  create<T>(input: ContractCreateInput<T>): Promise<ContractSnapshot<T>>;
  update<T>(input: ContractUpdateInput<T>): Promise<ContractSnapshot<T>>;
  delete(input: ContractDeleteInput): Promise<DefinitionMutationReceipt<"contract">>;
  get<T>(ref: ExactRef<"contract">): Promise<ContractSnapshot<T>>;
  list(input: ContractListInput): Promise<StablePage<ContractSnapshot<unknown>>>;
  attachValidator<TInput, TOutput>(
    input: ValidatorAttachmentInputV1<TInput, TOutput>,
  ): Promise<ValidatorAttachmentReceiptV1>;
}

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

export interface ProductFunctionApi {
  create<TInput, TOutput>(input: ProductFunctionCreateInput): Promise<ProductFunctionSnapshot>;
  update(input: ProductFunctionUpdateInput): Promise<ProductFunctionSnapshot>;
  delete(input: ProductFunctionDeleteInput): Promise<DefinitionMutationReceipt<"product-function">>;
  get(ref: ExactRef<"product-function">): Promise<ProductFunctionSnapshot>;
  list(input: ProductFunctionListInput): Promise<StablePage<ProductFunctionSnapshot>>;
  attachPromptBuilder<TInput>(input: PromptBuilderAttachmentInputV1<TInput>):
    Promise<PromptBuilderAttachmentReceiptV1>;
  prepare<TInput, TOutput>(input: PrepareProductFunctionInput<TInput>):
    Promise<PreparedProductFunctionRun<TOutput>>;
  run<TOutput>(input: { preparedOperationRef: ExactRef<"operation">; idempotencyKey: string }):
    Promise<OperationHandle<ProductFunctionResult<TOutput>>>;
  replay<TOutput>(operationRef: ExactRef<"operation">):
    Promise<ProductFunctionResult<TOutput>>;
  retry<TOutput>(input: RetryProductFunctionInput):
    Promise<PreparedProductFunctionRun<TOutput>>;
  readonly commands: ProductFunctionCommandPort;
}

/** P1 opt-in；不进入 P0 ProductFunctionApi/command schema v1。 */
export interface ProductFunctionRecoveryExtensionApi {
  retryWithFallback<TOutput>(input: RetryProductFunctionWithFallbackInput):
    Promise<PreparedProductFunctionRun<TOutput>>;
  dispatch<TOutput>(command: ProductFunctionFallbackCommand):
    Promise<PreparedProductFunctionRun<TOutput>>;
}
```

`ModelMessageInputV1`由ITEM-03 CTR-ITEM-03-004 / WO-ITEM-03-009-A语义拥有。ITEM-03 WO-009-C以docs-only delegation冻结原子迁移union；ITEM-05 WO-006-C是唯一串行implementation owner，在同exact5中将完整cluster迁到`packages/sdk/src/kernel/model-input.ts`、删除old Model Domain source、更新declaration test并切换Function consumers。迁移后ITEM-05只能使用`import type { ModelMessageInputV1 } from "../../kernel/model-input.js"`；不得本地声明alias、复制role/part/resource grammar、保留old-path re-export或import resolved/resource-binding metadata。后置runtime resolver、resource guard、codec、durable prompt intent与Provider multipart不是该owner correction前置。

`StructuredMode`同由ITEM-03 CTR-ITEM-03-004语义拥有，union只含`none`、`native_required(outputContract: ExactRef<"contract">)`与`validated_json(outputContract: ExactRef<"contract">)`。WO-006-C同一原子迁移后，named declaration的唯一source path为`packages/sdk/src/kernel/model-input.ts`；Product Function只能使用`import type { StructuredMode } from "../../kernel/model-input.js"`，不得复制union、建立alias owner或compat re-export。ModelCall、resolution、Provider与structured-output runtime不是Product Function Admin或本owner correction前置。

`ContractApi.list`与`ProductFunctionApi.list`的public structural outputs不变。Function Application内部不得直接import Host `StablePage`；`contract-admin.ts`与`function-admin.ts`分别从同域`ContractRepositoryPortV1["list"]`与`ProductFunctionRepositoryPortV1["list"]`的`Awaited<ReturnType<...>>`派生non-exported page type，不声明第二page owner或复制shape。

```ts
export type CanonicalJson =
  | null | boolean | number | string
  | readonly CanonicalJson[]
  | Readonly<{ readonly [key: string]: CanonicalJson }>;

export type JsonSchemaTypeName =
  | "null" | "boolean" | "object" | "array" | "number" | "integer" | "string";

/**
 * ITEM-05 is the sole declaration owner. Runtime validation still rejects any
 * keyword or shape outside the dialect-1 vocabulary frozen below.
 */
export type JsonSchema = Readonly<{
  readonly $ref?: string;
  readonly $defs?: Readonly<{ readonly [name: string]: JsonSchema }>;
  readonly type?: JsonSchemaTypeName;
  readonly const?: CanonicalJson;
  readonly enum?: readonly CanonicalJson[];
  readonly allOf?: readonly JsonSchema[];
  readonly anyOf?: readonly JsonSchema[];
  readonly oneOf?: readonly JsonSchema[];
  readonly properties?: Readonly<{ readonly [name: string]: JsonSchema }>;
  readonly required?: readonly string[];
  readonly additionalProperties?: false | JsonSchema;
  readonly minProperties?: number;
  readonly maxProperties?: number;
  readonly prefixItems?: readonly JsonSchema[];
  readonly items?: false | JsonSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly uniqueItems?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly exclusiveMinimum?: number;
  readonly exclusiveMaximum?: number;
}>;

export type ProductFunctionExecutableDescriptor = PromptBuilderDescriptorV1;

export interface ContractSemanticValidatorDescriptor {
  readonly kind: "product_function_v1" | "output_only_v1";
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}

export interface DefinitionMutationReceipt<K extends "contract" | "product-function"> {
  readonly previousRef: ExactRef<K>;
  readonly ref: ExactRef<K>;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly state: "tombstoned";
}

declare const contractType: unique symbol; // ContractSnapshot 的 module-private phantom brand，不属于 export surface
export declare const preparedOutputType: unique symbol;

export interface ContractLimitsV1 {
  readonly maxSchemaBytes: number;
  readonly maxSchemaDepth: number;
  readonly maxSchemaNodes: number;
  readonly maxSchemaProperties: number;
  readonly maxValueBytes: number;
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxObjectProperties: number;
  readonly maxArrayItems: number;
  readonly maxStringUtf8Bytes: number;
  readonly maxIssues: number;
}

export interface ContractDefinition {
  readonly contractId: string;
  readonly direction: "input" | "output"; // P0 Domain classifyContractDirectionV1({ direction })；未知字面 CONTRACT_DIRECTION_INVALID
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schema: JsonSchema;
  readonly semanticValidator?: ContractSemanticValidatorDescriptor;
  readonly limits: Readonly<ContractLimitsV1>;
}

export interface ContractSchemaMetrics {
  readonly canonicalBytes: number;
  readonly maxDepth: number;
  readonly nodeCount: number;
  readonly propertyDeclarationCount: number;
  readonly maxRefHops: number;
}

export interface CompiledJsonSchemaV1 {
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schema: JsonSchema;
  readonly schemaCanonicalJson: string;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly metrics: ContractSchemaMetrics;
}

export interface CompiledContractDefinitionV1 {
  readonly definition: ContractDefinition;
  readonly compiledSchema: CompiledJsonSchemaV1;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: `sha256:${string}`;
}

export type ContractSchemaIssueCode =
  | "CONTRACT_SHAPE_INVALID"
  | "CONTRACT_ID_INVALID"
  | "CONTRACT_DIRECTION_INVALID"
  | "CONTRACT_DIALECT_UNSUPPORTED"
  | "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID"
  | "CONTRACT_LIMIT_INVALID"
  | "SCHEMA_SHAPE_INVALID"
  | "SCHEMA_UNSUPPORTED_KEYWORD"
  | "SCHEMA_KEYWORD_INVALID"
  | "SCHEMA_CONSTRAINT_INVALID"
  | "SCHEMA_REFERENCE_INVALID"
  | "SCHEMA_REFERENCE_MISSING"
  | "SCHEMA_REFERENCE_CYCLE"
  | "SCHEMA_LIMIT_EXCEEDED";

export interface ContractSchemaError extends Error {
  readonly code: "CONTRACT_INVALID";
  readonly retry: "never";
  readonly recovery: "fix_input";
  readonly issueRefs: readonly Readonly<{
    code: ContractSchemaIssueCode;
    path: string;
  }>[];
}

export declare function compileJsonSchemaV1(input: Readonly<{
  schemaDialect: "prologue-json-schema-2020-12@1";
  schema: JsonSchema;
  limits: Readonly<ContractLimitsV1>;
}>): CompiledJsonSchemaV1;

export declare function compileContractDefinitionV1(
  input: unknown,
): CompiledContractDefinitionV1;

export interface ContractSnapshot<T> {
  readonly ref: ExactRef<"contract">;
  readonly definition: ContractDefinition;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly state: "active";
  readonly [contractType]?: T; // declaration-only phantom；runtime 无字段
}

export interface ContractCreateInput<T> {
  readonly definition: ContractDefinition;
  readonly idempotencyKey: string;
}

export interface ContractUpdateInput<T> {
  readonly ref: ExactRef<"contract">;
  readonly expectedRevision: number;
  readonly replacement: ContractDefinition;
  readonly idempotencyKey: string;
}

export interface ContractDeleteInput {
  readonly ref: ExactRef<"contract">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ContractListInput {
  readonly direction?: "input" | "output";
  readonly limit: number;
  readonly cursor?: string;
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

export interface ValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly severity: "error" | "warning";
}
```

`CanonicalJson` declaration仍只在`packages/sdk/src/kernel/contract-schema.ts`；其唯一runtime validator/encoder是ITEM-05拥有的`packages/sdk/src/kernel/canonical-json.ts#encodeCanonicalJsonValueV1`。该internal kernel source不经package entrypoint公开；Function compiler/validator、ITEM-10 Effect identity与prepared-input consumer direct-import该owner，不得从Function Domain deep import或复制canonicalizer。

Attachment lifecycle内部还提供 `attachValidator / resolveUseLease / detach` 三个同步方法；
public protocol 1只投影异步 `attachValidator`，不公开generic registry、detach或hot replace。
ITEM-06 executable attachment registry是slot/receipt/lease/detach linearization的唯一state owner；
ITEM-05只产生kind-bound descriptor并投影domain receipt/error。Lifecycle不查询Contract repository，
因此attach不证明definition存在、direction或active；真正use只能由accepted frozen Contract descriptor驱动。

`product_function_v1`只由ProductFunction result-validation consumer调用，context必须含original
input/function/operation/attempt、ITEM-05-owned bounded resolution context与signal；`output_only_v1`可由direct ModelCall或
ProductFunction调用，不伪造input/functionRef。Callback必须是function object，不能用带`validate`
method的object，也不得bind/wrap/freeze/serialize。Lifecycle不调用callback；return issue的closed
shape、`maxIssues <= 100`、path `<= 256` UTF-8 bytes、deadline/cancel、throw/timeout归结果验证owner。
`SemanticValidationResolutionContextV1`不import或别名化未落地的ITEM-03 receipt；WO-009只从其
accepted resolution result复制这四个bounded facts并负责closed validation，credential/provider/adapter
细节不进入validator callback。

## Contract schema dialect 1

`CanonicalJson`、`JsonSchemaTypeName`、`JsonSchema`、`ContractSchemaMetrics`、`CompiledJsonSchemaV1`的语义owner均是ITEM-05，唯一物理declaration source是`packages/sdk/src/kernel/contract-schema.ts`。`packages/sdk/src/function/core/domain/contract.ts`只type-import并显式type re-export这五个names，不得保留local declaration。ITEM-03/14/20/21只做type-only consumer，不重声明 alias、不另起 schema canonicalizer/fingerprint 或在 Provider/Tool adapter 内解释第二套 dialect。ITEM-27 Domain 对声称的 compiled output 只调用 CTR-ITEM-05-014 的 kernel `validateCompiledJsonSchemaOutputV1`，不得 import Function Domain、复制 ITEM-03 `parseCompiledJsonSchema` 或把 caller digest 当 provenance。ITEM-27 Application 对 metadata instance 只调用 CTR-ITEM-05-015，不得自签 ephemeral Contract。

Dialect `prologue-json-schema-2020-12@1` 是 JSON Schema 2020-12 的受限 assertion
profile，不声称实现完整 2020-12 vocabulary。它支持的 schema keyword 闭集为：

| 类别 | 支持的 keyword | 额外约束 |
|---|---|---|
| Core | `$ref`、root-only `$defs` | `$ref` 只接受 `#/$defs/<name>`；禁止 remote/dynamic/recursive ref |
| Any | `type`、`const`、`enum` | `type` 只是单个 closed type name；union 用 `anyOf`/`oneOf` |
| Applicator | `allOf`、`anyOf`、`oneOf` | 同一 node 最多一种；每组 `1..16` 个 subschema |
| Object | `properties`、`required`、`additionalProperties`、`minProperties`、`maxProperties` | `additionalProperties` 必填且只能是 `false` 或 subschema |
| Array | `prefixItems`、`items`、`minItems`、`maxItems`、`uniqueItems` | homogeneous array 显式给 `items`；tuple 同时给 non-empty `prefixItems` 与 tail `items` |
| String | `minLength`、`maxLength` | 长度按 Unicode code point；UTF-8 bytes 另受 Contract value limit |
| Number | `minimum`、`maximum`、`exclusiveMinimum`、`exclusiveMaximum` | 同一方向 inclusive/exclusive 二选一 |

其他 keyword 包括 `$schema`、`$id`、`$anchor`、`$dynamicRef`、`$dynamicAnchor`、
`pattern`、`patternProperties`、`format`、`multipleOf`、`not`、`if/then/else`、
`contains`、`dependentRequired`、`dependentSchemas`、`propertyNames`、
`unevaluatedProperties`、`unevaluatedItems`、annotations 与 content/media keywords 全部是
`SCHEMA_UNSUPPORTED_KEYWORD`。boolean schema 不是 dialect node；`false` 仅作为
`additionalProperties` 或 `items` 的 closed-tail value。

### Closed shape 与一致性

- `ContractDefinition` 只有 `contractId,direction,schemaDialect,schema,semanticValidator?,limits`
  这些 own enumerable data properties；拒绝 missing/extra/symbol/inherited/accessor/class/
  explicit `undefined`。因 ECMAScript 没有可移植的 Proxy 识别原语，此 compiler 不是
  hostile in-process object 的 sandbox；extension/IPC/Host 边界的 untrusted value 必须先由
  owner 解码成新的 plain JSON data graph，不得把 Proxy 直接交给 domain。`contractId`
  是 `1..128` UTF-8 bytes 且 exact 匹配
  `^[a-z][a-z0-9]*(?:[._:-][a-z0-9]+)*$`。
- validator descriptor 是 closed `kind,key,version,fingerprint`。`kind` 只是
  `product_function_v1|output_only_v1`；`key` 为 `1..128` bytes、`version` 为
  `1..64` bytes，二者 exact 匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]*$`；
  fingerprint exact 匹配 `^sha256:[a-f0-9]{64}$`。它是 persisted identity，不是
  ITEM-06 的 full descriptor；attachment application 后续用 exact Contract ref 与它组装
  ITEM-06 descriptor。
- schema node 只接受 ordinary plain object，至少有一个非 `$defs` assertion。
  同 node 中 `$ref` 与其他 assertion 不并存；只有 root 可同时持有 `$defs`
  与 `$ref`。`$defs` name exact 匹配 `^[A-Za-z][A-Za-z0-9_-]{0,63}$`。
- `properties` 与 `required` name exact 匹配
  `^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$`。`required` 无重复且每项必须存在于
  同 node `properties`。object-specific keyword 必须与 `type:"object"` 同 node；
  array/string/number keyword 也遵循同样的 type compatibility。
- `const` 与 `enum` 互斥；`enum` 长度 `1..128`，按 canonical JSON bytes
  判重。constant graph 同样受 Contract value limits，不能通过 schema 嵌入无界正文。
- size/count keywords `minProperties,maxProperties,minItems,maxItems,minLength,maxLength`
  是 non-negative safe integer，不得超过对应 Contract value limit，且 min
  不大于 max。numeric bounds 可为负数，但必须是 finite number、非 `-0`，绝对值不大于
  `Number.MAX_SAFE_INTEGER`；lower/upper 反转或只剩空 exclusive interval 为
  `SCHEMA_CONSTRAINT_INVALID`。
- local ref 必须 exact 命中 root `$defs`。缺失 target 为
  `SCHEMA_REFERENCE_MISSING`；self/mutual/indirect cycle 为 `SCHEMA_REFERENCE_CYCLE`。
  最长 acyclic ref hops 不得超 `maxSchemaDepth`。

### Limits 与 metrics

`limits` 键集 exact 等于 `ContractDefinition["limits"]` 的 11 项，值都为 positive
safe integer；不默认、clamp 或从 Host 猜测。允许的 hard range 为：

| Field | Range | 计数语义 |
|---|---:|---|
| `maxSchemaBytes` | `1..262144` | canonical schema JSON 的 UTF-8 bytes |
| `maxSchemaDepth` | `1..64` | root schema depth=`1`；每个 structural child `+1` |
| `maxSchemaNodes` | `1..4096` | root、`$defs`、property/item/combinator subschema 的 schema object 总数 |
| `maxSchemaProperties` | `1..4096` | 所有 `properties` entry 总数，不把 `$defs` 当 instance property |
| `maxValueBytes` | `1..16777216` | WO-002 接受的单个 JSON value source bytes |
| `maxDepth` | `1..64` | instance root depth=`1` |
| `maxNodes` | `1..1000000` | instance scalar/container node 总数 |
| `maxObjectProperties` | `1..100000` | 任一 instance object 的 own property 数 |
| `maxArrayItems` | `1..100000` | 任一 instance array 的 item 数 |
| `maxStringUtf8Bytes` | `1..8388608` | decoded instance string UTF-8 bytes |
| `maxIssues` | `1..100` | syntax/schema/semantic safe issue 上限 |

Compiler 对全部 schema node（包括 unreachable `$defs`）做一次 structural preorder，返回
`canonicalBytes,maxDepth,nodeCount,propertyDeclarationCount,maxRefHops`。任一 actual metric
超过 definition limit 是 `SCHEMA_LIMIT_EXCEEDED`。计数在分配/追加下一项前检查；
不截断 schema、issue 或 canonical bytes 后伪装成功。

### Canonical JSON 与 fingerprint

Canonical JSON encoding v1 只接受 `null|boolean|string|finite number|dense Array.prototype array|Object.prototype ordinary plain object`。string/key 必须是 well-formed Unicode且不做normalization；number非`-0`、绝对值不大于`Number.MAX_SAFE_INTEGER`（小数仍允许）。object key递归按raw decoded JS string的UTF-16 code units，用`a < b ? -1 : a > b ? 1 : 0`升序；array保留顺序；primitive/string lexical与escaping等于ECMAScript JSON serialization。输出是UTF-8、无whitespace/BOM/newline。对accepted values其bytes与RFC 8785 JCS一致，但Prologue额外拒绝部分JCS可编码number与non-closed JS graph，因此只称JCS-compatible accepted subset，不声称完整RFC 8785支持。

唯一callable surface同步接受closed unknown wrapper：

```ts
interface CanonicalJsonEncodingLimitsV1 {
  readonly maxDepth: number;                 // kernel hard max 256；value consumers hard max 64
  readonly maxNodes: number;                 // hard max 1000000
  readonly maxObjectProperties: number;      // hard max 100000
  readonly maxArrayItems: number;            // hard max 100000
  readonly maxStringUtf8Bytes: number;        // hard max 8388608
  readonly maxCanonicalBytes: number;         // hard max 16777216
}

type CanonicalJsonEncodingResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalJson;
      bytes: Readonly<Uint8Array>;
      canonicalJsonUtf8Bytes: number;
    }>
  | Readonly<{
      status: "invalid";
      issue: Readonly<{ code: CanonicalJsonEncodingIssueCodeV1; path: string }>;
    }>;

function encodeCanonicalJsonValueV1(input: unknown): CanonicalJsonEncodingResultV1;
// input own-data keys exact: schemaVersion=1, value, limits
```

Issue code闭集为call/limit/shape/number/Unicode与六类limit failures；path是wrapper-relative、UTF-8≤256 bytes的safe RFC 6901 pointer，invalid物理上无value/bytes/count。Accessor/getter读取0；symbol、custom/null prototype及其inherited application field、hidden non-enumerable/accessor、sparse/extra array、active cycle、unsafe number/Unicode与throwing/revoked Proxy均safe invalid；array intrinsic non-enumerable `length`和标准`Object.prototype`成员不是graph data。ECMAScript无法portable识别完全透明Proxy，因此只按可观察closed-graph行为裁决，不声称识别Proxy identity。返回value detached/deep-frozen；bytes每次为fresh caller-owned ArrayBuffer copy，因non-empty typed array不能可靠freeze而不宣称runtime immutable，mutating一份bytes不影响value、其他call或未来输出。

实现先descriptor-only复制并检查depth/nodes/container/string bounds，再精确计canonical bytes；只分配一次exact output并逐token写入。Value consumer逐项传Contract value limits；compiled schema保持semantic depth/nodes/properties优先，再用kernel graph depth `256`和`maxSchemaBytes`，所以不改变既有issue precedence。禁止整树canonical string、递归join、localeCompare、toJSON、getter、unbounded concatenate/cache或Node/WebCrypto/I/O。`schema-validation.ts`的CVF仍是独立`prologue-json-value-frame-v1` owner，不属于本JCS seam。

`FRAME(x)` 为 4-byte unsigned big-endian byte length 后接 exact bytes。所有 SHA-256
只调用 ITEM-02 accepted `packages/sdk/src/kernel/sha256.ts#sha256Digest`，输出
lowercase `sha256:<64 hex>`：

```text
schemaCanonicalBytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1, value: schema, limits: acceptedSchemaEncodingLimits
}).bytes
schemaCanonicalJson = UTF8_DECODE(schemaCanonicalBytes)

schemaFingerprint = SHA256(
  UTF8("prologue-json-schema-2020-12-v1\0")
  || FRAME(UTF8("prologue-json-schema-2020-12@1"))
  || FRAME(schemaCanonicalBytes)
)

limitsCanonicalBytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1, value: limits, limits: acceptedDefinitionEncodingLimits
}).bytes
limitsFingerprint = SHA256(
  UTF8("prologue-contract-limits-v1\0")
  || FRAME(limitsCanonicalBytes)
)

definitionCanonicalBytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: {
    contractId,
    direction,
    limits,
    schema,
    schemaDialect,
    semanticValidator: semanticValidator ?? null
  },
  limits: acceptedDefinitionEncodingLimits
}).bytes
definitionCanonicalJson = UTF8_DECODE(definitionCanonicalBytes)
definitionFingerprint = SHA256(
  UTF8("prologue-contract-definition-v1\0")
  || FRAME(definitionCanonicalBytes)
)
```

`acceptedSchemaEncodingLimits`使用kernel hard caps，`maxCanonicalBytes=limits.maxSchemaBytes`；schema compiler仍以自身`maxSchemaDepth/maxSchemaNodes/maxSchemaProperties`定义schema metrics。Kernel `maxDepth=256`只覆盖schema node之间的`$defs/properties/combinator` map/array包装层。`acceptedDefinitionEncodingLimits`使用六项kernel hard caps。Const/enum与instance validation则逐项传入Contract的`maxDepth/maxNodes/maxObjectProperties/maxArrayItems/maxStringUtf8Bytes/maxValueBytes`，因此其既有value边界仍hard max depth `64`、bytes `16777216`。

返回的 definition/schema/metrics 是 detached recursive frozen data；canonical JSON 是 immutable
string。Compiler 不返回可被 caller 修改后当成 durable truth 的 shared byte buffer。

跨 Domain 消费已编译 output 时，不得再走 Function Domain compiler，也不得信任 caller digest。唯一 kernel-safe provenance seam：

```ts
function validateCompiledJsonSchemaOutputV1(
  input: unknown,
): CompiledJsonSchemaOutputValidationResultV1;
// packages/sdk/src/kernel/compiled-schema.ts
// input own enumerable keys exact: schemaDialect, schema, schemaCanonicalJson, schemaFingerprint, metrics
```

算法：closed-read 上述五键。wrapper 与 `metrics` 都是 ordinary plain object：prototype exact `Object.prototype`；全部 own property 是 enumerable string-keyed data descriptor；`writable`/`configurable` 不影响接受冻结输入（与 CTR-ITEM-05-013 / WO-002-A 相同）。wrapper/metrics 的 extra 永远先于 missing：first extra 按 code-unit 升序，否则 first missing 按声明顺序。dialect exact `prologue-json-schema-2020-12@1`；`schemaCanonicalJson` 为 well-formed Unicode 且 UTF-8 `1..262144`；fingerprint 匹配 `^sha256:[0-9a-f]{64}$`；metrics 闭集且 `canonicalBytes∈1..262144`、`maxDepth∈1..64`、`nodeCount∈1..4096`、`propertyDeclarationCount∈0..4096`、`maxRefHops∈0..64`；用 private `acceptedSchemaEncodingLimits`（kernel hard caps，`maxCanonicalBytes=262144`）调用 `encodeCanonicalJsonValueV1`；fatal UTF-8(encoder bytes) 必须等于 `schemaCanonicalJson` 且 `metrics.canonicalBytes === bytes.byteLength`；再按上列 CTR-ITEM-05-001 公式对 **encoder bytes** 复算 fingerprint，必须等于 caller。禁止把 claimed canonical 文本做 `UTF8(C)` 后直接 FRAME/SHA。返回 detached frozen copy。不解释 keyword，不调用 `compileJsonSchemaV1`，不重算除 `canonicalBytes` 外的 metrics。`schemaFingerprint` 不绑定 `maxDepth/nodeCount/propertyDeclarationCount/maxRefHops`；那些字段只做 range 检查。自签但算法正确的 raw schema 会通过本 seam——需要 keyword 证明的 Application 仍须调用 compiler。

Issue code 闭集为 `COMPILED_SCHEMA_SHAPE_INVALID`、`COMPILED_SCHEMA_DIALECT_UNSUPPORTED`、`COMPILED_SCHEMA_METRICS_INVALID`、`COMPILED_SCHEMA_CANONICAL_MISMATCH`、`COMPILED_SCHEMA_FINGERPRINT_MISMATCH`。path 是 compiled-object-relative RFC 6901 pointer，构造必须与 WO-002-A `boundPath`/`childPath` 相同。invalid 不 throw、无 partial schema。`C ≠ encode(S)` 但 `fingerprint = SHA(...||FRAME(UTF8(C)))` 必须是 `COMPILED_SCHEMA_CANONICAL_MISMATCH` `/schemaCanonicalJson`。

跨 Domain Application 持有已编译 `CompiledJsonSchemaV1` 与 in-memory value、但没有 `CompiledContractDefinitionV1` 时，不得自签 ephemeral Contract。唯一 instance seam：

```ts
function validateJsonValueAgainstCompiledSchemaV1(input: unknown): JsonValueValidationResultV1;
// packages/sdk/src/function/core/application/compiled-schema-validation.ts
// input own enumerable keys exact: value, schema, limits
```

`limits` 由 caller 传入已 accepted `ContractLimitsV1`；本 seam 不默认、不 clamp。先走 CTR-ITEM-05-014 provenance，再以冻结 ephemeral `contractId="prologue.compiled-schema.instance.v1"` / `direction="input"` / 零 `semanticValidator` 调用 `compileContractDefinitionV1`，交叉核对 `schemaFingerprint` 后把 instance 交给 `validateJsonValueV1`。非法 compiled / compile 失败 / fingerprint mismatch 抛既有 `JsonValueValidationContextErrorV1`，不得冒充 `VALUE_TYPE_MISMATCH`。kernel 与 AppData Domain 不得 import 本文件。

### Error precedence

Compiler 每次只返回最早的一个 safe issue，`issueRefs` 物理上恒为长度 `1`。
path 是 RFC 6901（root=`""`），segment 先做 `~ -> ~0`、`/ -> ~1`；不含 schema
value、property value、descriptor text 或 raw cause。优先级固定为：

1. outer plain/closed shape；
2. `contractId → direction → schemaDialect → semanticValidator → limits` field order；
3. schema safe graph/canonical byte hard limit；
4. schema node preorder；每 node 先拒绝 code-unit 最小的 unknown keyword，再按
   `$ref,$defs,type,const,enum,allOf,anyOf,oneOf,properties,required,additionalProperties,`
   `prefixItems,items,minProperties,maxProperties,minItems,maxItems,uniqueItems,minLength,`
   `maxLength,minimum,exclusiveMinimum,maximum,exclusiveMaximum` 检查；map key code-unit 升序，
   array index 升序；
5. cross-keyword consistency；
6. ref syntax/missing/cycle/max hops；
7. configured schema metrics/bytes。

throw 的 `ContractSchemaError.message` exact 等于 `CONTRACT_INVALID`，enumerable keys
只有 `code,retry,recovery,issueRefs`；`stack` 不跨边界，没有 `cause`、`causeRef`、schema
fragment 或 caller object。这是 CTR-ITEM-05-001 的 domain validation error；WO-004 再把
ITEM-06 Admin error 映射成 public Contract Admin error，本 compiler 不拥有 Admin error factory。

```ts
export type ProductFunctionResultPolicy =
  | Readonly<{ kind: "inline_bounded"; maxEncodedBytes: number }>
  | Readonly<{ kind: "resource"; mediaType: string; maxBytes: number }>;

export interface ProductFunctionDefinition {
  readonly functionId: string;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly promptBuilder: ProductFunctionExecutableDescriptor;
  readonly modelSelection:
    | Readonly<{ kind: "exact"; modelRef: ExactRef<"model"> }>
    | Readonly<{ kind: "purpose"; purpose: string; requirementsFingerprint: string }>;
  readonly structuredMode: StructuredMode;
  readonly timeouts: Readonly<{ builderMs: number; modelTotalMs: number; validatorMs: number; operationTotalMs: number }>;
  readonly budget: Readonly<{ maxOutputTokens?: number; maxCostMicros?: bigint }>;
  readonly resultPolicy: ProductFunctionResultPolicy;
  readonly retryOverrides: readonly ("timeouts" | "budget" | "model_selection")[];
}

export interface ProductFunctionSnapshot {
  readonly ref: ExactRef<"product-function">;
  readonly definition: ProductFunctionDefinition;
  readonly fingerprint: string;
  readonly state: "active";
}

export interface ProductFunctionCreateInput {
  readonly definition: ProductFunctionDefinition;
  readonly idempotencyKey: string;
}

export interface ProductFunctionUpdateInput {
  readonly ref: ExactRef<"product-function">;
  readonly expectedRevision: number;
  readonly replacement: ProductFunctionDefinition;
  readonly idempotencyKey: string;
}

export interface ProductFunctionDeleteInput {
  readonly ref: ExactRef<"product-function">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ProductFunctionListInput {
  readonly inputContractRef?: ExactRef<"contract">;
  readonly outputContractRef?: ExactRef<"contract">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface PrepareProductFunctionInput<TInput> {
  readonly functionRef: ExactRef<"product-function">;
  readonly sessionRef: ExactRef<"session">;
  readonly input: Readonly<TInput>;
  readonly modelOverride?: ExactRef<"model">;
  readonly idempotencyKey: string;
}

export interface PreparedProductFunctionRun<TOutput> {
  readonly operationRef: ExactRef<"operation">;
  readonly functionRef: ExactRef<"product-function">;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly modelResolution: ModelResolutionReceipt;
  readonly attachmentFingerprints: readonly string[];
  readonly preparedFingerprint: string;
  readonly [preparedOutputType]?: TOutput; // declaration-only phantom；runtime 无字段
}

export interface RetryProductFunctionInput {
  readonly operationRef: ExactRef<"operation">;
  readonly newOperationId: string;
  readonly idempotencyKey: string;
  readonly overrides?: Readonly<{
    timeouts?: ProductFunctionDefinition["timeouts"];
    budget?: ProductFunctionDefinition["budget"];
    modelSelection?: ProductFunctionDefinition["modelSelection"];
  }>;
}

export interface RetryProductFunctionWithFallbackInput extends RetryProductFunctionInput {
  readonly fallbackConfirmation: ModelFallbackConfirmationReceipt;
}

export interface ProductFunctionFallbackCommand {
  readonly schemaVersion: 2;
  readonly commandId: string;
  readonly action: "retry_with_fallback";
  readonly payload: RetryProductFunctionWithFallbackInput;
}

export type ProductFunctionCommand<TInput = never> =
  | Readonly<{
    schemaVersion: 1;
    commandId: string;
    action: "prepare";
    payload: PrepareProductFunctionInput<TInput>;
  }>
  | Readonly<{
    schemaVersion: 1;
    commandId: string;
    action: "run";
    payload: Readonly<{ preparedOperationRef: ExactRef<"operation">; idempotencyKey: string }>;
  }>
  | Readonly<{
    schemaVersion: 1;
    commandId: string;
    action: "replay";
    payload: Readonly<{ operationRef: ExactRef<"operation"> }>;
  }>
  | Readonly<{
    schemaVersion: 1;
    commandId: string;
    action: "retry";
    payload: RetryProductFunctionInput;
  }>;

export interface ProductFunctionCommandPort {
  dispatch<TInput, TOutput>(command: Extract<ProductFunctionCommand<TInput>, { action: "prepare" }>):
    Promise<PreparedProductFunctionRun<TOutput>>;
  dispatch<TOutput>(command: Extract<ProductFunctionCommand, { action: "run" }>):
    Promise<OperationHandle<ProductFunctionResult<TOutput>>>;
  dispatch<TOutput>(command: Extract<ProductFunctionCommand, { action: "replay" }>):
    Promise<ProductFunctionResult<TOutput>>;
  dispatch<TOutput>(command: Extract<ProductFunctionCommand, { action: "retry" }>):
    Promise<PreparedProductFunctionRun<TOutput>>;
}

export type ProductFunctionResult<T> =
  | Readonly<{
    kind: "inline";
    value: Readonly<T>;
    functionRef: ExactRef<"product-function">;
    inputContractRef: ExactRef<"contract">;
    outputContractRef: ExactRef<"contract">;
    modelResolution: ModelResolutionReceipt;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
    validationReceiptDigest: string;
  }>
  | Readonly<{
    kind: "resource";
    resourceRef: ExactRef<"result-resource">;
    mediaType: string;
    encodedBytes: number;
    functionRef: ExactRef<"product-function">;
    inputContractRef: ExactRef<"contract">;
    outputContractRef: ExactRef<"contract">;
    modelResolution: ModelResolutionReceipt;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
    validationReceiptDigest: string;
  }>;
```

```ts
export interface ContractFunctionError extends Error {
  readonly code:
    | "CONTRACT_INVALID" | "CONTRACT_ALREADY_EXISTS" | "CONTRACT_NOT_FOUND"
    | "CONTRACT_REVISION_CONFLICT" | "CONTRACT_IN_USE" | "CONTRACT_ADMIN_UNAVAILABLE"
    | "IDEMPOTENCY_CONFLICT" | "CURSOR_INVALID"
    | "VALIDATOR_MISSING" | "VALIDATOR_FINGERPRINT_MISMATCH"
    | "VALIDATOR_DUPLICATE" | "VALIDATOR_THREW" | "VALIDATOR_TIMEOUT"
    | "PROMPT_BUILDER_MISSING" | "PROMPT_BUILDER_FINGERPRINT_MISMATCH"
    | "PROMPT_BUILDER_DUPLICATE" | "PROMPT_BUILDER_THREW" | "PROMPT_BUILDER_TIMEOUT"
    | "PROMPT_OUTPUT_INVALID" | "FUNCTION_INVALID" | "FUNCTION_NOT_FOUND"
    | "FUNCTION_REVISION_CONFLICT" | "FUNCTION_IN_USE" | "FUNCTION_INPUT_INVALID"
    | "FUNCTION_NOT_EXECUTABLE" | "MODEL_RESOLUTION_FAILED" | "FUNCTION_OUTPUT_INVALID"
    | "FUNCTION_CANCELLED" | "FUNCTION_TIMEOUT" | "RECONCILIATION_REQUIRED"
    | "OPERATION_NOT_TERMINAL" | "RETRY_NOT_SAFE" | "FUNCTION_REVISION_UNAVAILABLE"
    | "ATTACHMENT_MISSING" | "HARNESS_INPUT_INVALID" | "CONTRACT_MISMATCH"
    | "UNSCRIPTED_PROVIDER_CALL" | "FUNCTION_COMMAND_INVALID"
    | "FUNCTION_COMMAND_UNSUPPORTED_VERSION" | "FUNCTION_SESSION_MISMATCH"
    | "FUNCTION_RESOURCE_SCOPE_DENIED" | "FUNCTION_OPERATION_OWNER_VIOLATION";
  readonly retry: "never" | "same_prepared_operation" | "new_operation" | "after_reattach";
  readonly recovery: "fix_input" | "refresh_ref" | "remove_references" | "reattach" | "retry_as_new" | "reconcile" | "contract_review";
  readonly functionRef?: ExactRef<"product-function">;
  readonly contractRef?: ExactRef<"contract">;
  readonly operationRef?: ExactRef<"operation">;
  readonly issueRefs?: readonly Readonly<{ code: string; path: string }>[];
  readonly causeRef?: string;
}
```

Owner 由 Runtime 派生。所有 create/update/delete/prepare/run/retry inputs 带 idempotency key；update/delete 带 expectedRevision。

`ProductFunctionUpdateInput`有意不携带current/expected definition fingerprint。Application在closed
wrapper、exact ref/revision、replacement compile与rename检查后恰好调用一次
`ProductFunctionRepositoryPortV1.update`，不得先调用`get`、读取latest、维护cache或要求caller先读
snapshot。Repository在同一个ledger-first exact-current CAS/reference linearization内比较accepted current
definition fingerprint与replacement fingerprint：相同则以shared closed `ADMIN_INPUT_INVALID`写durable
`rejected-r1`，不返回snapshot；Application把它唯一投影为`FUNCTION_INVALID / never / fix_input`与
`[{ code: "FUNCTION_ADMIN_INPUT_INVALID", path: "/replacement" }]`。首次no-op的application repository
call count为1，Function row、Contract relation与Clock write/call均为0；same key/same command再次调用
repository但只replay terminal rejection，current row/reducer/relation/Clock增量均为0。same key/different
command仍在resource/reference/Clock前返回`IDEMPOTENCY_CONFLICT`。

Contract availability/direction guard不复用generic `ADMIN_INPUT_INVALID`。`ProductFunctionRepositoryPortV1`
为该窄范围声明closed `ProductFunctionContractGuardRejectionV1`：code只含
`PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE | PRODUCT_FUNCTION_CONTRACT_GUARD_DIRECTION_MISMATCH`，
并携带`role: input | output`、exact `contractRef`、`never/fix_input`。Application验证frozen Error shape和
role/ref cross-link后，分别投影为input/output unavailable或direction issue；当input/output是同一exact ref
时仍以role为唯一真相，不按ref匹配顺序猜测。该seam只补足Function repository语义，不建立第二generic
error owner；其他Admin/Host errors继续使用accepted channel，malformed/foreign guard统一reconcile。

Product Function domain另拥有internal `productFunctionContractReferenceDigestV1(references)`，复用definition
compiler的唯一reference normalization/preimage。Delete success必须用它重算`removedContractReferences`并与
repository `contractReferenceDigest`一致；digest仅语法有效不足以返回receipt。Application对repository
success/rejection的全部Proxy-sensitive reflection置于safe boundary，任意trap/revoked Proxy都稳定
`RECONCILIATION_REQUIRED`且不泄raw TypeError/stack。Definition compiler只沿固定十字段和bounded nested
shape读取；不得在outer closed-shape前whole-graph递归prewalk extra graph。

## Definition 与 result policy

`ContractDefinition` 在进入任何 Admin write 前必须经
`compileContractDefinitionV1(unknown)`。该 compiler 是 synchronous pure domain function，
仅产出 detached immutable definition、canonical JSON、schema/limits/definition fingerprints
与 metrics；其CanonicalJson graph/bytes只调用CTR-ITEM-05-013唯一kernel owner。WO-ITEM-05-002 唯一拥有 instance JSON syntax/schema validation与CVF，
WO-ITEM-05-004 唯一拥有 Contract Admin/CAS/persistence 编排。

`ProductFunctionDefinition` 必须含：exact input/output Contract refs、exact PromptBuilder attachment descriptor、model resolution policy（exact model 或 purpose+requirements）、`StructuredMode`、timeouts、budget、`resultPolicy`。`resultPolicy` closed union：

- `{ kind: "inline_bounded", maxEncodedBytes }`，其中 `maxEncodedBytes ∈ [1, 65536]`；
- `{ kind: "resource", mediaType, maxBytes }`，其中 `maxBytes ∈ [1, 2147483648]`。

`ProductFunctionResult<T>` 总含 exact function/input/output/model/operation/attempt refs、usage refs 与 validation receipt；只有 inline policy 且 encoded size 在限额内才含 `value: T`，resource policy 只含 `resourceRef` 和 bounded typed summary。

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-05-001 | Contract compiler + durable Admin；schema cluster唯一kernel declaration owner；Application page从同域Repository Port `list` ReturnType派生 | unknown closed definition → detached compiled definition；create/update/delete/get/list → active snapshot/page或tombstone receipt；exact CAS/key/cursor/reference guard | compiler `CONTRACT_INVALID`；Admin `CONTRACT_INVALID`、`CONTRACT_ALREADY_EXISTS`、`CONTRACT_NOT_FOUND`、`CONTRACT_REVISION_CONFLICT`、`CONTRACT_IN_USE`、`IDEMPOTENCY_CONFLICT`、`CURSOR_INVALID`、`CONTRACT_ADMIN_UNAVAILABLE`、`RECONCILIATION_REQUIRED` | independent compiler/Admin oracle；WO-001-A/002/002-B/004/006-B/013及ITEM-03/14/20/21；ITEM-27 经 CTR-ITEM-05-014 消费 compiled output | dialect `prologue-json-schema-2020-12@1`；Admin registration 1；owner path/page type dependency不改public schema；keyword/codec/CAS/cursor/delete/preimage变更均breaking review |
| CTR-ITEM-05-002 | Validator attachment | exact Contract ref + kind/key/version/fingerprint + discriminated callable；process-local attach receipt/use lease；receipt-guarded internal detach | lifecycle：`CONTRACT_INVALID` + `CONTRACT_VALIDATOR_ATTACHMENT_INVALID` issue、`VALIDATOR_MISSING`、`VALIDATOR_FINGERPRINT_MISMATCH`、`VALIDATOR_DUPLICATE`、`CONTRACT_MISMATCH`；invocation owner：`VALIDATOR_THREW`、`VALIDATOR_TIMEOUT` | scripted validator；WO-008 pre-dispatch resolve、WO-009 invoke、Runtime/public facade | attachment protocol 1；callback/lease never persisted；ITEM-06 registry唯一slot owner |
| CTR-ITEM-05-003 | PromptBuilder attachment + kernel model-input type consumer | exact Function ref + `prompt_builder_v1` descriptor + typed builder whose output type-only consumes ITEM-03-owned `ModelMessageInputV1`；process-local receipt/use lease；receipt-guarded internal detach | lifecycle：`FUNCTION_INVALID` + `FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID` issue、`PROMPT_BUILDER_MISSING`、`PROMPT_BUILDER_FINGERPRINT_MISMATCH`、`PROMPT_BUILDER_DUPLICATE`、`CONTRACT_MISMATCH`；invocation owner：`PROMPT_BUILDER_THREW`、`PROMPT_BUILDER_TIMEOUT`、`PROMPT_OUTPUT_INVALID` | accepted ITEM-06 registry + scripted functions；ITEM-03 semantic owner/kernel declaration source；WO-006-C owner migration；WO-006 descriptor、WO-007 frozen facts、WO-008 resolve/invoke、WO-011/013 projection | attachment protocol 1；output wrapper schema 1；message declaration schema 1；callback/receipt/lease never persisted；ITEM-06 registry唯一slot owner |
| CTR-ITEM-05-004 | Product Function Admin + kernel StructuredMode consumer；Application page从同域Repository Port `list` ReturnType派生 | exact contracts/model policy/builder descriptor + ITEM-03-owned StructuredMode + limits/result policy + key/CAS；snapshot/page/receipt；update no-op由repository exact-current reducer线性化判定，不增加public fingerprint或application read；Contract guard携带role；delete重算reference digest | `FUNCTION_INVALID`（role-bearing unavailable/direction issue；repository `ADMIN_INPUT_INVALID` no-op exact映射为`FUNCTION_ADMIN_INPUT_INVALID /replacement`）、`FUNCTION_NOT_FOUND`、`FUNCTION_REVISION_CONFLICT`、`FUNCTION_IN_USE`、malformed/Proxy trap→`RECONCILIATION_REQUIRED` | executable mutation + durable-state memory Admin；WO-006-B/006-C architecture correction；App composition | function schema 1；exact refs；StructuredMode declaration schema 1；owner/page dependency不改public protocol；role guard/reference digest/no-op durable rejection/call order改变需breaking review |
| CTR-ITEM-05-005 | prepare/run | prepare typed input/session/function/key；run exact prepared Operation/key；OperationHandle/result refs | `FUNCTION_INPUT_INVALID`、`FUNCTION_NOT_EXECUTABLE`、`MODEL_RESOLUTION_FAILED`、`FUNCTION_OUTPUT_INVALID`、`FUNCTION_CANCELLED`、`FUNCTION_TIMEOUT`、`RECONCILIATION_REQUIRED` | builder/provider/validator harness；four consumers | invocation protocol 1；output type locks Contract revision |
| CTR-ITEM-05-006 | replay/retry | replay terminal exact Operation；retry failed/cancelled Operation + new key + allowed overrides；typed result 或 new prepared linked Operation | `OPERATION_NOT_TERMINAL`、`RETRY_NOT_SAFE`、`FUNCTION_REVISION_UNAVAILABLE`、`ATTACHMENT_MISSING` | operation fixture；App recovery/ITEM-30 | reuses ITEM-04 schema/linkage |
| CTR-ITEM-05-007 | deterministic harness | typed definition, attachments, scripted provider/clock/fault schedule；machine receipt by CTR/BEH | `HARNESS_INPUT_INVALID`、`CONTRACT_MISMATCH`、`UNSCRIPTED_PROVIDER_CALL` | shared test surface；clean consumers | harness protocol 1 |
| CTR-ITEM-05-008 | typed finite command port | closed `prepare/run/replay/retry` union，schemaVersion/commandId + exact typed payload；delegates the same ProductFunction application service | `FUNCTION_COMMAND_INVALID`、`FUNCTION_COMMAND_UNSUPPORTED_VERSION` plus delegated stable error | command fixture；native shell adapters/ITEM-30 | command envelope 1；no Agent TaskCommand/UI DTO |
| CTR-ITEM-05-009 | explicit fallback retry extension（P1） | terminal retryable Function Operation + CTR-ITEM-03-008 confirmation + new operation/key → prepared linked Operation；optional schema-v2 `retry_with_fallback` command | `RETRY_NOT_SAFE`、`MODEL_FALLBACK_CANDIDATE_STALE`、`MODEL_FALLBACK_NOT_AUTHORIZED`、`FUNCTION_COMMAND_UNSUPPORTED_VERSION` | changing catalog/function fixture；App/Agent recovery | extension schema 1 / command 2；P1；P0 API/command无依赖 |
| CTR-ITEM-05-010 | Agent / ProductFunction shared Session-Resource conformance（P1） | same Runtime-derived owner + exact Session，Agent turn invokes ProductFunction public facade；returns one ITEM-04 Operation/Attempt/ResultResource lineage consumed by Agent result | `FUNCTION_SESSION_MISMATCH`、`FUNCTION_RESOURCE_SCOPE_DENIED`、`FUNCTION_OPERATION_OWNER_VIOLATION` | shared repository writer probe；Agent/F-04/AC consumer | conformance 1；无第二 facade/repository；P1 |
| CTR-ITEM-05-011 | Function Application page dependency correction | `contract-admin.ts` / `function-admin.ts`分别从同域Repository Port `list` ReturnType派生non-exported page type；public list input/output和runtime bytes不变 | 无新增runtime错误；existing Admin errors与scoped architecture findings为0 | Contract Admin 30-case、Function Admin 19-title tests；future public facades | correction 1；无schema/package/API版本变化；Host import、page copy或Port shape变更需Contract review |
| CTR-ITEM-05-012 | Atomic shared Model-input owner migration | exact5同时创建kernel唯一declaration source、删除old Model Domain source、更新declaration test并切换PromptBuilder/Product Function type imports；union与resolved shapes不变 | 无新增runtime错误；partial/duplicate/old-path/invalid literals由strict/source/architecture gates fail closed | ITEM-03 declaration test、PromptBuilder 14-title、Function Admin 19-title tests；ITEM-03 semantic owner与future model/function consumers | message/StructuredMode schema 1；correction 2；无package/API export；union或runtime semantics变更需ITEM-03/05联合breaking review |
| CTR-ITEM-05-013 | Internal Canonical JSON UTF-8 bytes owner | closed schemaVersion/value/limits unknown wrapper → valid detached frozen `CanonicalJson` + fresh caller-owned canonical bytes/count，或一个safe invalid issue；sync、descriptor-safe、bounded、JCS-compatible Prologue subset | `CANONICAL_JSON_CALL_INVALID`、`CANONICAL_JSON_LIMIT_INVALID`、`CANONICAL_JSON_SHAPE_INVALID`、`CANONICAL_JSON_NUMBER_UNSAFE`、`CANONICAL_JSON_UNICODE_INVALID`与六类`*_EXCEEDED`；invalid不throw/无partial output | literal independent oracle；Contract compiler、instance validator、compiled-schema provenance、ITEM-10 Effect identity、WO-007 prepared input | encoding/schema 1；internal-only；subset、UTF-16 order、escaping/number lexical、limit/counting、issue precedence、fresh-copy或consumer ownership变化均breaking review |
| CTR-ITEM-05-014 | Internal compiled schema output provenance owner | claimed `CompiledJsonSchemaV1` unknown → valid detached frozen copy，或一个 `{code,path}`；sync、descriptor-safe；复算 CTR-ITEM-05-001 schemaFingerprint，不解释 keyword | `COMPILED_SCHEMA_SHAPE_INVALID`、`COMPILED_SCHEMA_DIALECT_UNSUPPORTED`、`COMPILED_SCHEMA_METRICS_INVALID`、`COMPILED_SCHEMA_CANONICAL_MISMATCH`、`COMPILED_SCHEMA_FINGERPRINT_MISMATCH`；wrapper/metrics extra-first再missing；WO-002-A `boundPath`/`childPath`；invalid不throw/无partial schema | literal encoder-bytes oracle（先`encodeCanonicalJsonValueV1(input.schema)`）；`compileJsonSchemaV1` 输出；ITEM-27 AppData Domain | provenance schema 1；internal-only；closed keys、dialect、encoding limits、metrics range、canonical 等式、preimage 或 trust boundary 变化均breaking review |
| CTR-ITEM-05-015 | Internal compiled-schema instance validator | claimed `CompiledJsonSchemaV1` + in-memory `value` + caller `ContractLimitsV1` → 与 002 同形 valid/invalid result，或 compiled-context throw | instance 复用 002 `VALUE_*`；call/context 复用 `VALUE_VALIDATION_CALL_INVALID` / `VALUE_VALIDATION_CONTEXT_INVALID` / `VALUE_VALIDATION_CONTEXT_MISMATCH` | `FX-ITEM-05-018` + focused test；ITEM-27 Application；WO-007 继续直调 `validateJsonValueV1` | instance protocol `1`；internal-only；不进 package/API Report；ephemeral id/direction、wrapper keys、limits ownership 或 context/instance 分界变化均 breaking/security review |
| CTR-ITEM-05-016 | contract-direction domain（001-B） | closed `{ direction }` → frozen `{ direction }`；`input\|output` | `CONTRACT_DIRECTION_INVALID` | focused `FX-ITEM-05-019`；后继 001 compiler | `1`；compiler / fingerprint / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-017 | retry-override domain（006-D；historical/retired by 020） | 历史closed `{ override }` → frozen `{ override }`；`timeouts\|budget\|model_selection` | 历史`FUNCTION_RETRY_OVERRIDE_INVALID` | 历史accepted `FX-ITEM-05-020`；current production由ProductFunction compiler拥有 | `1`历史；单元素classifier不再是current surface |
| CTR-ITEM-05-018 | prepare-key domain（007-A） | closed `{ ownerNamespaceDigest, idempotencyKey }` → frozen prepare-key digest + derived ids | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-021`；后继 007 prepare | `1`；prepare / Ports / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-019 | prepare-command domain（007-B） | closed `{ ownerNamespaceDigest, sessionRef, functionRef, inputValueFingerprint, inputValidationReceiptDigest }` → frozen `{ commandFingerprint }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-022`；后继 007 prepare | `1`；prepare / Ports / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-020 | prepare-subkey domain（007-C） | closed `{ prepareKeyDigest, label }` → frozen `{ subkey }`；11 label | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-023`；后继 007 prepare | `1`；prepare / Ports / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-021 | prepare-deadline domain（007-D） | closed `{ operationId, attemptId, startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint }` → frozen `{ operationDeadlineDigest }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-024`；后继 007 prepare | `1`；prepare / Ports / 007 整页 / `operationTotalMs` 进入本切片为 breaking |
| CTR-ITEM-05-022 | prepared-input receipt domain（007-E） | closed 七键 → frozen `{ preparedInputResourceReceiptDigest }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-025`；后继 007 prepare | `1`；prepare / Resource persist / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-023 | prepare-failure domain（007-F） | closed 四键 + 可选 `safeCauseDigest` → frozen `{ failureFingerprint }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-026`；后继 007 prepare | `1`；prepare / 错误映射 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-024 | prepare freezeFunction application（007-G） | closed 五键 → 一次 Function `freeze()`；1 entry；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `freeze()` | focused `FX-ITEM-05-027`；后继 007 freeze Port | `1`；callContext / freezeContracts / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-025 | prepare freezeContracts application（007-H） | closed 七键 → 一次 Contract `freeze()`；2 distinct sorted entries；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `freeze()` | focused `FX-ITEM-05-028`；后继 007 freeze Port | `1`；callContext / 1+2 persist / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-026 | prepare recoverFunction application（007-I） | closed 四键 → 一次 Function `readBundle()`；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `readBundle()` | focused `FX-ITEM-05-029`；后继 007 recoverContracts | `1`；callContext / recoverContracts / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-027 | prepare recoverContracts application（007-J） | closed 四键 → 一次 Contract `readBundle()`；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `readBundle()` | focused `FX-ITEM-05-030`；后继 007 resume | `1`；callContext / resolveForUse / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-028 | prepare-core domain（007-K） | closed 十九必选 + 可选 validator bytes → frozen `{ preparedFingerprint }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-031`；后继 007 bindingDigest | `1`；bindingDigest / Ports / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-029 | prepare-binding domain（007-L） | closed `{ prepareCommandFingerprint, preparedFingerprint, preparedCoreBytes }` → frozen `{ bindingDigest }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-032`；后继 007 binding persist | `1`；binding persist / Ports / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-030 | prepare-error-policy domain（007-M） | closed `{ publicCode }` → frozen `{ retry, recovery }`；十一字面 | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-033`；后继 007 source 映射 | `1`；source 映射 / Ports / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-031 | prepare resolveModel application（007-N） | closed 五键 → 一次 `resolve()`；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `resolve()` | focused `FX-ITEM-05-034`；后继 007 model Port | `1`；callContext / recover / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-032 | prepare failPreparation application（007-O） | closed 五键 → 一次 004-R；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-R | focused `FX-ITEM-05-035`；后继 007 fail Port / inspect | `1`；callContext / 007-F 重算 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-033 | prepare inspectPreparation application（007-P） | closed `{ operationRef }` → 一次 004 inspect；resume+failed 原样 | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 inspect | focused `FX-ITEM-05-036`；后继 007 inspect Port | `1`；callContext / 完整 binding / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-034 | prepare beginPreparation application（007-Q） | closed 七键 → 一次 004-F；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-F | focused `FX-ITEM-05-037`；后继 007 begin Port | `1`；callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-035 | prepare recordStage application（007-R） | closed 六键 → 一次 004-J/K；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-J/K | focused `FX-ITEM-05-038`；后继 007 recordStage Port | `1`；callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-036 | prepare finalizeBinding application（007-S） | closed 六键 → 一次 004-P 两 digest；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-P | focused `FX-ITEM-05-039`；后继 007 finalize Port | `1`；完整 binding / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-037 | prepare input write application（007-T） | closed 八键 → 一次 04-007-H；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 04-007-H | focused `FX-ITEM-05-040`；后继 007 write Port | `1`；callContext / recover / read / 007-E / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-038 | prepare input recover application（007-U） | closed 五键 → 一次 04-007-I；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 04-007-I | focused `FX-ITEM-05-041`；后继 007 recover Port | `1`；callContext / read / 007-E / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-039 | prepare checkDeadline application（007-V） | closed 三键 → 一次 004-T；无 callContext | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-T | focused `FX-ITEM-05-042`；后继 007 checkDeadline Port | `1`；callContext / persist total / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-040 | prepare DeadlineV1 assemble（007-W） | closed 三键 → 004-Y + 007-D → DeadlineV1；无 signal | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-Y | focused `FX-ITEM-05-043`；后继 callContext | `1`；callContext / signal / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-041 | prepare cancelPreparation application（007-X） | closed 四键 → 一次 04 cancel；无 signal / reasonCode | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 cancel | focused `FX-ITEM-05-044`；后继 lifecycle cancel | `1`；signal / reasonCode / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-042 | prepare cancelled signal application（007-Y） | closed 五键 → 一次 004-AA；`aborted===true` | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-AA | focused `FX-ITEM-05-045`；后继 live abort / callContext | `1`；controller 登记 / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-043 | prepared-input receipt bytes domain（007-E2） | closed 七键 → `{ preparedInputResourceReceiptCanonicalBytes }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-046`；后继 007-K2 | `1`；改 007-E 返回 / preparedCoreBytes / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-044 | prepared-core bytes domain（007-K2） | 007-K 同键 → `{ preparedCoreBytes, preparedFingerprint }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-047`；后继 007-L 装配 | `1`；改 007-K 返回 / bindingDigest / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-045 | binding digest assemble domain（007-L2） | 007-K 同键 + command fingerprint → `{ preparedCoreBytes, preparedFingerprint, bindingDigest }` | `FUNCTION_PREPARE_INPUT_INVALID` | focused `FX-ITEM-05-048`；后继 004-P / 007-S | `1`；完整 BindingV1 / persist / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-046 | prepare finalize from L2 application（007-S2） | L2 键 + expectedStage + stage key → 一次 L2 + 一次 007-S | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-P | focused `FX-ITEM-05-049`；后继 orchestrator | `1`；完整 BindingV1 / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-047 | prepare context assemble application（007-Z） | closed 四键 → 007-W + 004-AB → 五键 context | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 007-W / 004-AB | focused `FX-ITEM-05-050`；后继 checkDeadline from context | `1`；phantom own key / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-048 | prepare checkDeadline from context（007-V2） | 007-Z 五键 → expires-started → 一次 007-V | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-T | focused `FX-ITEM-05-051`；后继 recordStage from context | `1`；改 007-V 三键 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-049 | prepare recordStage from context（007-R2） | 007-Z 五键 + 007-R 后四键 → 一次 007-R | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-J/K | focused `FX-ITEM-05-052`；后继 finalize from context | `1`；改 007-R 六键 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-050 | prepare finalize from context（007-S3） | 007-Z 五键 + 007-S 后四键 → 一次 007-S | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-P | focused `FX-ITEM-05-053`；后继 007 整页 orchestrator | `1`；改 007-S 六键 / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-051 | prepare freezeFunction from context（007-G2） | 007-Z 五键 + 007-G 后三键 → 一次 007-G 同款 `freeze()` | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `freeze()` | focused `FX-ITEM-05-054`；后继 freezeContracts from context | `1`；改 007-G 五键 / 1+2 persist / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-052 | prepare freezeContracts from context（007-H2） | 007-Z 五键 + 007-H 后五键 → 一次 007-H 同款 `freeze()` | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `freeze()` | focused `FX-ITEM-05-055`；后继 write from context | `1`；改 007-H 七键 / 1+2 persist / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-053 | prepare write from context（007-T2） | 007-Z 五键 + 007-T 后五键 → 一次 007-T 八键 | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 04-007-H | focused `FX-ITEM-05-056`；后继 resolve from context | `1`；改 007-T 八键 / 007-E 装配 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-054 | prepare resolve from context（007-N2） | 007-Z 五键 + 007-N 后三键 → 一次 007-N 同款 `resolve()` | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `resolve()` | focused `FX-ITEM-05-057`；后继 recoverFunction from context | `1`；改 007-N 五键 / recover / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-055 | prepare recoverFunction from context（007-I2） | 007-Z 五键 + 007-I 后两键 → 一次 007-I 同款 `readBundle()` | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `readBundle()` | focused `FX-ITEM-05-058`；后继 recoverContracts from context | `1`；改 007-I 四键 / `freeze()` / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-056 | prepare recoverContracts from context（007-J2） | 007-Z 五键 + 007-J 后两键 → 一次 007-J 同款 `readBundle()` | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `readBundle()` | focused `FX-ITEM-05-059`；后继 recover input from context | `1`；改 007-J 四键 / `freeze()` / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-057 | prepare recover input from context（007-U2） | 007-Z 五键 + 007-U 后两键 → 一次 007-U 五键 | `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 04-007-I | focused `FX-ITEM-05-060`；后继 007 整页 orchestrator | `1`；改 007-U 五键 / read / 007-E 装配 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-058 | BindingV1 inputResource verify（007-AA） | 外层三 ref + 十一键 receipt → 007-E 对账 | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-061`；后继 bundle/model 对账 | `1`；改 007-E 七键 / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-059 | BindingV1 inputValidationReceipt verify（007-AB） | 007-AA + valid 十二键 → bytes/fingerprint exact | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-062`；后继 bundle/model 对账 | `1`；改 007-AA / 复制 WO-002 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-060 | BindingV1 promptBuilder verify（007-AC） | 007-AB 五键 + `promptBuilder` → 一次 005 compiler | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-063`；后继 BindingV1 refs | `1`；改 007-AB / 005 compiler / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-061 | BindingV1 function/contract refs verify（007-AD） | 007-AC 六键 + 三 ref → same input/output 拒绝 | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-064`；后继 BindingV1 fingerprints | `1`；改 007-AC / exact-ref / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-062 | BindingV1 fingerprints verify（007-AE） | 007-AD 九键 + 四串 digest 语法 | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-065`；后继 output validator compiler | `1`；改 007-AD / 重算 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-063 | semantic validator descriptor compiler（001-C） | unknown 四键 → frozen descriptor | `CONTRACT_INVALID` + `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID` | focused `FX-ITEM-05-066`；后继 BindingV1 optional validator | `1`；改 001 parser 规则 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-064 | BindingV1 optional outputSemanticValidator（007-AF） | 007-AE 十三键 ± validator → 一次 001-C | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-067`；后继 bundle / BindingV1 compiler | `1`；改 007-AE / 001-C / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-065 | BindingV1 function/contract bundle refs（007-AG） | 007-AF + 四 bundle 字段 → 两 distinct `frozen-resource-bundle` | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-068`；后继 model receipt / BindingV1 compiler | `1`；改 007-AF / 复制 receipt digest / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-066 | BindingV1 modelResolution verify（007-AH） | 007-AG + `modelResolution` → 一次 03 parser，session/operation exact | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-069`；后继 BindingV1 compiler | `1`；改 007-AG / 03 parser / 第二 ledger / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-067 | BindingV1 schemaVersion / bindingKind verify（007-AI） | 007-AH + 两字面 | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-070`；后继 BindingV1 compiler | `1`；改 007-AH / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-068 | BindingV1 claimed digests verify（007-AJ） | 007-AI + 三串 digest 语法 | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-071`；后继 BindingV1 compiler | `1`；改 007-AI / 重算 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-069 | BindingV1 freeze-entry 对账（007-AK） | 007-AJ + 1+2 claimed entries → 一次 06-005-C | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-072`；后继 BindingV1 compiler | `1`；改 007-AJ / 005-C / 完整 BindingV1 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-070 | prepare 编排 + source error 映射（007-ORCH） | 闭集 prepare 键 → ready inspect 或 mapped public error | 007-M 十一 public code | focused `FX-ITEM-05-073` + 组合测试 | `1`；改 007-M 表 / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-071 | prepare begin 后终态化（007-TERM） | 已知 deny → 007-F + 007-O；inspect failed | 007-O 终态闭集（不含 reconcile） | 组合测试 | `1`；对 RECONCILIATION_REQUIRED 自动 fail 为 breaking |
| CTR-ITEM-05-072 | prepare mid-stage resume（007-RESUME） | inspect facts 已提交只 recover，未提交接 ORCH 到 ready | 同 007-ORCH/TERM | 组合测试：function_frozen 后 resume，function freeze=1 | `1`；对已提交 stage 再 freeze 为 breaking |
| CTR-ITEM-05-073 | prepare stage-boundary deadline（007-GATE） | RESUME + 每未提交 stage 前 007-V；过期 fail | `FUNCTION_TIMEOUT` + 同 007-ORCH/TERM | 组合测试：total=1 过期 fail；active 到 ready | `1`；过期仍继续后继 stage 为 breaking |
| CTR-ITEM-05-074 | prepare finalize 装配 binding（007-BIND） | GATE 控制序 + 一次 007-S2；不信任 caller digest | 同 007-ORCH/TERM/GATE | 组合测试：ready binding 等于同键 L2 | `1`；信任调用方 bindingDigest 写入 ready 为 breaking |
| CTR-ITEM-05-075 | BindingV1 compiler（007-COMPILE） | 一次 007-AK → 冻结 BindingV1 own-key 闭集 | `CONTRACT_MISMATCH` | focused `FX-ITEM-05-074` | `1`；改 AK 输出键 / persist / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-076 | BindingV1 从 ready facts 投影（007-PROJ） | inspect facts + receipts → 一次 COMPILE | extra-key / reconcile / COMPILE mismatch | 组合测试：ready 后 BindingV1.bundle=facts | `1`；信任调用方 bundle / persist / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-077 | BindingV1 persist via 004-AC（007-PUT） | BIND 接续 + L2 + COMPILE + 004-AC | 同 BIND + CONTRACT_MISMATCH | 组合测试：inspect.object.digest 对齐 | `1`；仍走 004-P 无 object / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-078 | cancel-aware mid-stage halt（007-HALT） | prepared → 007-F + 007-X；再 PUT 只读 cancelled | `FUNCTION_CANCELLED` | 组合测试：function_frozen halt 后 PUT 零写 | `1`；cancelled 后仍 freeze / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-079 | prepared handle + parent pipeline（007-PIPE） | ready object → `PreparedProductFunctionRunV1`；同 Store 重启相等 | extra-key / reconcile / cancelled | 组合测试：PUT 后 handle；halt 后不可投影 | `1`；信任 caller 拼 handle / 007 整页进入本切片为 breaking |
| CTR-ITEM-05-080 | run begin 编排（008-BEGIN） | ready Operation 四键 → `execute\|join_running\|resume` | extra-key / reconcile / `FUNCTION_RUN_ALREADY_BOUND` | 组合测试 | `1`；第二 Operation / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-081 | run builder-fence 编排（008-FENCE） | `run_reserved` + fact → `builder_invocation_fenced` | extra-key / reconcile | 组合测试 | `1`；调用 builder / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-082 | run recordPrompt 编排（008-PROMPT） | fenced + receipt → `prompt_persisted` | extra-key / reconcile | 组合测试 | `1`；写正文 / 调用 builder / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-083 | run prompt body 编排（008-WRITE） | fenced → 007-K write → record → `prompt_persisted` | extra-key / reconcile | 组合测试 | `1`；codec / 调用 builder / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-084 | run prompt body 恢复（008-RECOVER） | `prompt_persisted` + write-time attempt → recover/read 同一 bytes | extra-key / reconcile | 组合测试 | `1`；codec / 调用 builder / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-085 | run prompt intent parse（008-PARSE） | recover bytes + 009-D → `messages` | extra-key / reconcile | 组合测试 | `1`；调用 builder / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-086 | run prompt intent encode（008-ENCODE） | fenced messages → 009-D compile → 008-WRITE | extra-key / invalid / reconcile | 组合测试 | `1`；调用 builder / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-087 | run PromptBuilder 一次调用（008-BUILD） | fenced → at-most-once `builder.build` | extra-key / reconcile | 组合测试 | `1`；自动重调 / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-088 | run builder→encode 编排（008-ASSEMBLE） | fenced → build + encode → `prompt_persisted` | extra-key / reconcile | 组合测试 | `1`；自动重调 / dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-089 | run prompt → ModelInput resolve（008-RESOLVE） | `prompt_persisted` → PARSE + 009 resolve | extra-key / reconcile | 组合测试 | `1`；发明 `resourceGuardSetDigest` / dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-090 | run prompt-intent receiptDigest（008-RECEIPT） | recover → 008 已写死 receipt 预像 | extra-key / reconcile | 组合测试 | `1`；另写预像 / dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-091 | run promptFactDigest（008-FACT） | fence fingerprint + receipt core → 008 fact 预像 | extra-key / reconcile | 组合测试 | `1`；另写预像 / 改 004-AG / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-092 | run prompt 一次收口（008-PACKAGE） | fenced → assemble + resolve + receipt + fact | extra-key / reconcile | 组合测试 | `1`；dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-093 | run ModelCall policy（008-POLICY） | 010-C 三整数 + 空 tools → closed policy | extra-key / invalid timeout | 组合测试 | `1`；发明 timeout 拆分 / dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-094 | run prompt + policy 预检（008-PREFLIGHT） | PACKAGE → POLICY | extra-key / invalid timeout | 组合测试 | `1`；dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-095 | run handle 投影（008-HANDLE） | Operation ref → same handle | extra-key / reconcile | 组合测试 | `1`；发明 result / dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-096 | run existing-attempt intent（008-ATTEMPT） | prompt_persisted → 010-D compile | extra-key / reconcile | 组合测试 | `1`；dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-097 | run preflight + existing-attempt（008-READY） | PREFLIGHT → ATTEMPT | extra-key | 组合测试 | `1`；dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-098 | run existing-attempt persist（008-RECORD） | READY → 004-AH | extra-key / reconcile | 组合测试 | `1`；dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-099 | run existing-attempt confirm（008-CONFIRM） | Operation ref → handle + `run.attempt` | extra-key / reconcile | 组合测试 | `1`；dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-100 | run existing-attempt seal（008-SEAL） | RECORD → CONFIRM | extra-key / reconcile | 组合测试 | `1`；dispatch / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-101 | run existing-attempt wire prepare（008-WIRE） | CONFIRM → 010-E | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-102 | run existing-attempt request persist（008-STORE） | WIRE → 004-AI | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-103 | run existing-attempt request proof（008-PROOF） | Operation ref → handle + `run.request` | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-104 | run existing-attempt request close（008-CLOSE） | STORE → PROOF | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-105 | run existing-attempt dispatch prepare（008-PREP） | PROOF → 012-A | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-106 | run existing-attempt dispatch prime（008-PRIME） | CLOSE → PREP | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-107 | run existing-attempt dispatch stamp（008-STAMP） | PRIME → 004-AJ | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-108 | run existing-attempt dispatch sight（008-SIGHT） | Operation ref → handle + `run.prepare` | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-109 | run existing-attempt dispatch lock（008-LOCK） | STAMP → SIGHT | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-110 | run existing-attempt dispatch hook（008-HOOK） | SIGHT → 012-B | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-111 | run existing-attempt dispatch tie（008-TIE） | LOCK → HOOK | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-112 | run existing-attempt dispatch quit（008-QUIT） | SIGHT → cancel | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-113 | run existing-attempt dispatch stop（008-STOP） | TIE → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-114 | run existing-attempt dispatch fail（008-FAIL） | SIGHT → fail-preparation | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-115 | run existing-attempt dispatch halt（008-HALT） | TIE → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-116 | run existing-attempt dispatch route（008-ROUTE） | SIGHT → 012-C | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-117 | run existing-attempt dispatch seat（008-SEAT） | LOCK → 004-AK | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-118 | run existing-attempt dispatch view（008-VIEW） | Operation ref → handle + `run.route` | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-119 | run existing-attempt dispatch hold（008-HOLD） | SEAT → VIEW | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-120 | run existing-attempt dispatch pin（008-PIN） | VIEW → 012-C | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-121 | run existing-attempt dispatch tack（008-TACK） | HOLD → PIN | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-122 | run existing-attempt dispatch drop（008-DROP） | TACK → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-123 | run existing-attempt dispatch slip（008-SLIP） | TACK → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-124 | run existing-attempt dispatch auth（008-AUTH） | VIEW → 012-D | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-125 | run existing-attempt dispatch clamp（008-CLAMP） | TACK → 004-AL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-126 | run existing-attempt dispatch look（008-LOOK） | Operation ref → handle + `run.auth` | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-127 | run existing-attempt dispatch grip（008-GRIP） | CLAMP → LOOK | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-128 | run existing-attempt dispatch snap（008-SNAP） | GRIP → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-129 | run existing-attempt dispatch slide（008-SLIDE） | GRIP → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-130 | run existing-attempt dispatch peg（008-PEG） | LOOK → 012-D | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-131 | run existing-attempt dispatch rivet（008-RIVET） | GRIP → PEG | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-132 | run existing-attempt dispatch crack（008-CRACK） | RIVET → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-133 | run existing-attempt dispatch split（008-SPLIT） | RIVET → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-134 | run existing-attempt dispatch band（008-BAND） | LOOK → 012-E | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-135 | run existing-attempt dispatch wrap（008-WRAP） | CLAMP → 004-AM | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-136 | run existing-attempt dispatch face（008-FACE） | LOOK → inspect `run.header` | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-137 | run existing-attempt dispatch fold（008-FOLD） | WRAP → FACE | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-138 | run existing-attempt dispatch tear（008-TEAR） | FOLD → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-139 | run existing-attempt dispatch rip（008-RIP） | FOLD → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-140 | run existing-attempt dispatch hem（008-HEM） | FACE → 012-E | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-141 | run existing-attempt dispatch seam（008-SEAM） | FOLD → HEM | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-142 | run existing-attempt dispatch fray（008-FRAY） | SEAM → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-143 | run existing-attempt dispatch snag（008-SNAG） | SEAM → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-144 | run existing-attempt dispatch cite（008-CITE） | WRAP → 004-AN | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-145 | run existing-attempt dispatch peek（008-PEEK） | FACE → inspect `run.profile` | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-146 | run existing-attempt dispatch note（008-NOTE） | CITE → PEEK | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-147 | run existing-attempt dispatch scan（008-SCAN） | NOTE → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-148 | run existing-attempt dispatch cast（008-CAST） | NOTE → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-149 | run existing-attempt dispatch lace（008-LACE） | PEEK → 012-E match `run.profile` | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-150 | run existing-attempt dispatch stitch（008-STITCH） | NOTE → LACE | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-151 | run existing-attempt dispatch rend（008-REND） | STITCH → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-152 | run existing-attempt dispatch yank（008-YANK） | STITCH → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-153 | run existing-attempt dispatch bind（008-BIND） | PEEK → 012-F | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-154 | run existing-attempt dispatch knot（008-KNOT） | NOTE → BIND | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-155 | run existing-attempt dispatch slash（008-SLASH） | KNOT → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-156 | run existing-attempt dispatch loose（008-LOOSE） | KNOT → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-157 | run existing-attempt dispatch dock（008-DOCK） | PEEK → 012-H | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-158 | run existing-attempt dispatch moor（008-MOOR） | NOTE → DOCK | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-159 | run existing-attempt dispatch twine（008-TWINE） | MOOR → FAIL | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-160 | run existing-attempt dispatch cleat（008-CLEAT） | MOOR → QUIT | extra-key / reconcile | 组合测试 | `1`；execute / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-161 | run existing-attempt official two-stage prepare（008-SPLICE） | CONFIRM → 010-F | extra-key / reconcile | 组合测试 | `1`；execute 三态 / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-162 | run existing-attempt official 010 Port prepare（008-FUSE） | CONFIRM → 010-G | extra-key / reconcile | 组合测试 | `1`；execute 三态 / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-163 | run existing-attempt official 010-I prepare（008-WELD） | CONFIRM → 010-I | extra-key / reconcile | 组合测试 | `1`；execute 三态 / origin / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-164 | run existing-attempt official 010-I reconcile（008-SEIZE） | PEEK → 010-I 对账 | extra-key / reconcile | 组合测试 | `1`；execute 三态 / persist / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-165 | run existing-attempt official 010-I write-source persist（008-BELAY） | WELD → 004-AI…004-AN | extra-key / reconcile | 组合测试 | `1`；execute 三态 / persist profileRef / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-166 | run existing-attempt official 010-I write-source attest（008-ATTEST） | BELAY → PEEK | extra-key / reconcile | 组合测试 | `1`；execute 三态 / persist profileRef / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-167 | run existing-attempt official execute-intent compile（008-ADMIT） | PEEK → 010-J | extra-key / reconcile | 组合测试 | `1`；execute 三态 / persist profileRef / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-168 | run existing-attempt official write and execute-intent close（008-APPLY） | ATTEST → ADMIT | extra-key / reconcile | 组合测试 | `1`；execute 三态 / persist profileRef / persist execute-intent / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-169 | run existing-attempt execute-intent persist consume（008-BOUND） | APPLY → 004-AP | extra-key / timeout / reconcile | 组合测试 | `1`；execute 三态 / persist profileRef / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-170 | run existing-attempt execute-intent inspect（008-READ） | PEEK → run.executeIntent | extra-key / 未 BOUND | 组合测试 | `1`；execute 三态 / persist / 008 整页进入本切片为 breaking |
| CTR-ITEM-05-171 | run existing-attempt Host execute compose（008 父页剩余） | READ → Host 十九键 execute → 三态 `open` | extra-key / 未 BOUND / mismatch | `FX-ITEM-05-171` | `1`；sink / Function 发网 / 标 03-012 ready 为 breaking |
| CTR-ITEM-05-172 | type-only ProductFunctionP0PartialV1（012 leftover） | prepare+run P0 types | extra replay/retry/commands/typed T | `FX-ITEM-05-172` | `1`；command / public barrel / generic T / 标 012 整页 ready 为 breaking |
| CTR-ITEM-05-181 | public Function catalog create leftover-pin（024） | `functions.create({definition,idempotencyKey})` → Admin snapshot.ref；随后 `run` 对该 ref 不是 `FUNCTION_NOT_FOUND` | 畸形=`FUNCTION_INVALID`；冲突=`IDEMPOTENCY_CONFLICT`；未 create 仍 `FUNCTION_NOT_FOUND` | focused source + composition public create→run；01-109 WebView。内部 repository.create ≠ 本条 | `1`；解冻 007 整页、新建 `007-PUBLIC`、静默 seed catalog.get 为 breaking |
| CTR-ITEM-05-182 | public Contract catalog create leftover-pin（025） | `functions.createContract({definition,idempotencyKey})` → Admin snapshot.ref；Function+input/output create 后 `run` 不是 `CONTRACT_NOT_FOUND` | 畸形=`CONTRACT_INVALID`；冲突=`IDEMPOTENCY_CONFLICT`；未 createContract 仍 `CONTRACT_NOT_FOUND` | focused source + composition create→contract→run；01-109 WebView。内部 repository.create ≠ 本条 | `1`；解冻 007、新建 `007-PUBLIC`、新增 `runtime.contracts` 键、静默 seed contracts 为 breaking |
| CTR-ITEM-05-183 | PromptBuilder lifecycle leftover-pin（026） | composition 套 accepted lifecycle；未 attach 的 `functions.run`（空 catalog 与 seed） | `PROMPT_BUILDER_MISSING`；不得 THREW；prepare=0；空 catalog `functions.run` 不再 STALE | shipped `createRuntime` compose；01-109 WebView。裸 registry Port ≠ 本条 | `2`；composition 继续注入裸 registry Port 为 breaking |
| CTR-ITEM-05-184 | public attachPromptBuilder leftover-pin（027） | `functions.attachPromptBuilder({functionRef,descriptor,builder})` 再 run | attach 后 run 不是 `PROMPT_BUILDER_MISSING`；未 attach 仍 MISSING；畸形抛 `FUNCTION_INVALID` | focused source + shipped `createRuntime`；01-109 WebView。内部 lifecycle.attach ≠ 本条 | `1`；解冻 007、静默默认 builder 为 breaking |

## Invocation algorithm 与 limits

**作用域：** 本节五步algorithm只描述accepted legacy `CTR-ITEM-05-005` prepare/run与`CTR-ITEM-05-006/009` explicit-new-retry surface。`ACT-ITEM-05-021 / CTR-ITEM-05-178 / BEH-ITEM-05-023`不继承Function-local builder terminal、Function-owned Operation或same-key new Operation；021唯一规则是Model owner同一pair pre-builder claim、generic abandon，以及same-key replay/reconciliation。

1. `prepare` resolves exact Function/Contract/attachments/model, validates input, freezes fingerprints, and calls ITEM-04 prepare。Provider call count remains 0。
2. `run` verifies prepared fingerprint and one-shot run key, resolves one PromptBuilder use lease, invokes the same builder identity (deadline max 30s), validates the `PromptBuilderOutputV1` outer wrapper, then delegates `messages` to the accepted ITEM-03 input-resolution service and ModelCall using the same ITEM-04 Operation context。
3. Provider output goes syntax→schema→`validator(output,input,context)`；issue list stable sort and max 100 issues，each path max 256 chars。
4. Result and terminal event commit through ITEM-04；large/raw invalid output only via controlled ResultResource ref。
5. terminal replay has zero callback/provider/effect calls。retry creates a new Operation via CTR-ITEM-04-008 and re-resolves only fields explicitly allowed by Function policy；old Operation remains terminal。

### CTR-ITEM-05-016 Contract-direction domain（001-B）

`WO-ITEM-05-001-B` 已验收 `classifyContractDirectionV1` 的二字面。不实现 compiler、fingerprint 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/contract-direction.ts#classifyContractDirectionV1`。无 public export。
- **输入 / 输出：** closed `{ direction }` → frozen `{ direction }`。
- **稳定错误：** `CONTRACT_DIRECTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-019`。后继 001 compiler。
- **版本：** `1`。compiler / fingerprint / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-017 Retry-override domain（006-D）

> Current status：`retired / superseded`，由WO-ITEM-05-020 accepted。单元素classifier没有production consumer，真实ProductFunction definition由`core/domain/product-function.ts`的closed `retryOverrides` compiler、canonical bytes与fingerprint覆盖。退役没有删除F-02、三字面允许集合或未来WO-010的linked retry行为。

`WO-ITEM-05-006-D` 已验收 `classifyFunctionRetryOverrideV1` 的三字面。不实现数组、digest 或 007 整页。

- **Historical surface：** `packages/sdk/src/function/domain/retry-override.ts#classifyFunctionRetryOverrideV1`；current source已删除，且从未有public export。
- **输入 / 输出：** closed `{ override }` → frozen `{ override }`。
- **稳定错误：** `FUNCTION_RETRY_OVERRIDE_INVALID`。
- **Historical Mock / 消费方：** `FX-ITEM-05-020`与focused test已随020删除；accepted历史仍由006-D记录。
- **版本：** `1`历史。current三字面数组、canonical bytes、fingerprint与definition error由ProductFunction compiler Contract拥有。

### CTR-ITEM-05-018 Prepare-key domain（007-A）

`WO-ITEM-05-007-A` 已验收 `digestProductFunctionPrepareKeyV1` 的 §4.3 prepare-key / derived-id 预像。不实现 prepare、Ports 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-key.ts#digestProductFunctionPrepareKeyV1`。无 public export。
- **输入 / 输出：** closed `{ ownerNamespaceDigest, idempotencyKey }` → frozen `{ prepareKeyDigest, operationId, attemptId, inputResourceId }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-021`。后继 007 prepare。
- **版本：** `1`。prepare / Ports / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-019 Prepare-command domain（007-B）

`WO-ITEM-05-007-B` 已验收 `digestProductFunctionPrepareCommandV1` 的 §4.3 command fingerprint 预像。不实现 prepare、Ports 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-command.ts#digestProductFunctionPrepareCommandV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ commandFingerprint }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-022`。后继 007 prepare。
- **版本：** `1`。prepare / Ports / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-020 Prepare-subkey domain（007-C）

`WO-ITEM-05-007-C` 已验收 `digestProductFunctionPrepareSubkeyV1` 的 §4.3 11 label subkey 预像。不实现 prepare、Ports 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-subkey.ts#digestProductFunctionPrepareSubkeyV1`。无 public export。
- **输入 / 输出：** closed `{ prepareKeyDigest, label }` → frozen `{ subkey }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-023`。后继 007 prepare。
- **版本：** `1`。prepare / Ports / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-021 Prepare-deadline domain（007-D）

`WO-ITEM-05-007-D` 已验收 `digestProductFunctionPrepareDeadlineV1` 的 §4.3 deadline 预像。不实现 prepare、Ports、Clock sample 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-deadline.ts#digestProductFunctionPrepareDeadlineV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ operationDeadlineDigest }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-024`。后继 007 prepare。
- **版本：** `1`。prepare / Ports / 007 整页 / `operationTotalMs` 进入本切片为 breaking。

### CTR-ITEM-05-022 Prepared-input receipt domain（007-E）

`WO-ITEM-05-007-E` 已验收 `digestProductFunctionPreparedInputResourceReceiptV1` 的 §4.7 receipt 预像。不实现 Resource persist、Ports 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-input-receipt.ts#digestProductFunctionPreparedInputResourceReceiptV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen `{ preparedInputResourceReceiptDigest }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-025`。后继 007 prepare。
- **版本：** `1`。prepare / Resource persist / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-023 Prepare-failure domain（007-F）

`WO-ITEM-05-007-F` 已验收 `digestProductFunctionPrepareFailureV1` 的 §4.7 failure 预像。不实现错误映射、Ports 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-failure.ts#digestProductFunctionPrepareFailureV1`。无 public export。
- **输入 / 输出：** closed 四键 + 可选 `safeCauseDigest` → frozen `{ failureFingerprint }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-026`。后继 007 prepare。
- **版本：** `1`。prepare / 错误映射 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-024 Prepare freezeFunction application（007-G）

`WO-ITEM-05-007-G` 已验收 `createProductFunctionPrepareFunctionFreeze` / `freezeFunction`。不带 callContext。不走 1+2 persist。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-function-freeze.ts#createProductFunctionPrepareFunctionFreeze` / `freezeFunction`。无 public export。
- **输入 / 输出：** closed 五键 → 已有 Function `FrozenResourceReceipt`；bundle 恰好 1 entry。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `freeze()`。
- **Mock / 消费方：** focused `FX-ITEM-05-027`。后继 05-007 freeze Port / recordStage。
- **版本：** `1`。callContext / freezeContracts / 007 整页 / 改 `freeze-service.ts` 进入本切片为 breaking。

### CTR-ITEM-05-025 Prepare freezeContracts application（007-H）

`WO-ITEM-05-007-H` 已验收 `createProductFunctionPrepareContractFreeze` / `freezeContracts`。不带 callContext。不走 1+2 persist。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-contract-freeze.ts#createProductFunctionPrepareContractFreeze` / `freezeContracts`。无 public export。
- **输入 / 输出：** closed 七键 → 已有 Contract `FrozenResourceReceipt`；bundle 恰好 2 distinct sorted entries。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `freeze()`。
- **Mock / 消费方：** focused `FX-ITEM-05-028`。后继 05-007 freeze Port / recordStage。
- **版本：** `1`。callContext / 1+2 persist / 007 整页 / 改 `freeze-service.ts` 进入本切片为 breaking。

### CTR-ITEM-05-026 Prepare recoverFunction application（007-I）

`WO-ITEM-05-007-I` 已验收 `createProductFunctionPrepareFunctionRecover` / `recoverFunction`。不带 callContext。不调用 `freeze()` / `resolveForUse`。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-function-recover.ts#createProductFunctionPrepareFunctionRecover` / `recoverFunction`。无 public export。
- **输入 / 输出：** closed 四键 → 已有 Function `FrozenResourceReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `readBundle()`。
- **Mock / 消费方：** focused `FX-ITEM-05-029`。后继 05-007 recoverContracts / resume。
- **版本：** `1`。callContext / recoverContracts / 007 整页 / 改 `freeze-service.ts` 进入本切片为 breaking。

### CTR-ITEM-05-027 Prepare recoverContracts application（007-J）

`WO-ITEM-05-007-J` 已验收 `createProductFunctionPrepareContractRecover` / `recoverContracts`。不带 callContext。不调用 `freeze()` / `resolveForUse`。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-contract-recover.ts#createProductFunctionPrepareContractRecover` / `recoverContracts`。无 public export。
- **输入 / 输出：** closed 四键 → 已有 Contract `FrozenResourceReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `readBundle()`。
- **Mock / 消费方：** focused `FX-ITEM-05-030`。后继 05-007 resume / 007 整页。
- **版本：** `1`。callContext / resolveForUse / 007 整页 / 改 `freeze-service.ts` 进入本切片为 breaking。

### CTR-ITEM-05-028 Prepare-core domain（007-K）

`WO-ITEM-05-007-K` 已验收 `digestProductFunctionPreparedCoreV1` 的 §4.7 prepared-core 预像。不实现 `bindingDigest`、Ports 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-core.ts#digestProductFunctionPreparedCoreV1`。无 public export。
- **输入 / 输出：** closed 十九必选 + 可选 validator bytes → frozen `{ preparedFingerprint }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-031`。后继 007 bindingDigest。
- **版本：** `1`。bindingDigest / Ports / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-029 Prepare-binding domain（007-L）

`WO-ITEM-05-007-L` 已验收 `digestProductFunctionPreparationBindingV1` 的 §4.7 binding digest 预像。不实现 binding persist、Ports 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding.ts#digestProductFunctionPreparationBindingV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ bindingDigest }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-032`。后继 007 binding persist。
- **版本：** `1`。binding persist / Ports / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-030 Prepare-error-policy domain（007-M）

`WO-ITEM-05-007-M` 已验收 `classifyProductFunctionPrepareErrorPolicyV1` 的 §5.3 十一字面 retry/recovery。不实现 source→public 映射、Ports 或 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-error-policy.ts#classifyProductFunctionPrepareErrorPolicyV1`。无 public export。
- **输入 / 输出：** closed `{ publicCode }` → frozen `{ retry, recovery }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-033`。后继 007 source 映射 / 007 整页。
- **版本：** `1`。source 映射 / Ports / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-031 Prepare resolveModel application（007-N）

`WO-ITEM-05-007-N` 已验收 `createProductFunctionPrepareModelResolve` / `resolveModel`。不带 callContext。不实现 `recover`。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-model-resolve.ts#createProductFunctionPrepareModelResolve` / `resolveModel`。无 public export。
- **输入 / 输出：** closed 五键 → 已有 `ModelResolutionReceiptV1`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `resolve()`。
- **Mock / 消费方：** focused `FX-ITEM-05-034`。后继 05-007 model Port / recordStage。
- **版本：** `1`。callContext / recover / 007 整页 / 改 ITEM-03 进入本切片为 breaking。

### CTR-ITEM-05-032 Prepare failPreparation application（007-O）

`WO-ITEM-05-007-O` 已验收 `createProductFunctionPrepareFail` / `failPreparation`。不带 callContext。不重算 007-F。不实现 inspect。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-fail.ts#createProductFunctionPrepareFail` / `failPreparation`。无 public export。
- **输入 / 输出：** closed 五键 → 已有 `OperationMutationReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-R。
- **Mock / 消费方：** focused `FX-ITEM-05-035`。后继 05-007 fail Port / inspect。
- **版本：** `1`。callContext / 007-F 重算 / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

### CTR-ITEM-05-033 Prepare inspectPreparation application（007-P）

`WO-ITEM-05-007-P` 已验收 `createProductFunctionPrepareInspect` / `inspectPreparation`。不带 callContext。resume 与 failed 原样转发。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-inspect.ts#createProductFunctionPrepareInspect` / `inspectPreparation`。无 public export。
- **输入 / 输出：** closed `{ operationRef }` → 已有 `ProductFunctionPreparationInspectReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 inspect。
- **Mock / 消费方：** focused `FX-ITEM-05-036`。后继 05-007 inspect Port。
- **版本：** `1`。callContext / 完整 binding / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

### CTR-ITEM-05-034 Prepare beginPreparation application（007-Q）

`WO-ITEM-05-007-Q` 已验收 `createProductFunctionPrepareBegin` / `beginPreparation`。不带 callContext。不重算 fingerprint。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-begin.ts#createProductFunctionPrepareBegin` / `beginPreparation`。无 public export。
- **输入 / 输出：** closed 七键 → 已有 `OperationMutationReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-F。
- **Mock / 消费方：** focused `FX-ITEM-05-037`。后继 05-007 begin Port。
- **版本：** `1`。callContext / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

### CTR-ITEM-05-035 Prepare recordStage application（007-R）

`WO-ITEM-05-007-R` 已验收 `createProductFunctionPrepareRecordStage` / `recordStage`。不带 callContext。四邻接字面本页拒绝非法。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-record-stage.ts#createProductFunctionPrepareRecordStage` / `recordStage`。无 public export。
- **输入 / 输出：** closed 六键 → 已有 `OperationMutationReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-J/K。
- **Mock / 消费方：** focused `FX-ITEM-05-038`。后继 05-007 recordStage Port。
- **版本：** `1`。callContext / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

### CTR-ITEM-05-036 Prepare finalizeBinding application（007-S）

`WO-ITEM-05-007-S` 已验收 `createProductFunctionPrepareFinalizeBinding` / `finalizePreparationBinding`。不带 callContext。不重算 digest。不组装完整 binding。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-finalize-binding.ts#createProductFunctionPrepareFinalizeBinding` / `finalizePreparationBinding`。无 public export。
- **输入 / 输出：** closed 六键 → 已有 `OperationMutationReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-P。
- **Mock / 消费方：** focused `FX-ITEM-05-039`。后继 05-007 finalize Port。
- **版本：** `1`。完整 binding / callContext / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

### CTR-ITEM-05-037 Prepare input write application（007-T）

`WO-ITEM-05-007-T` 已验收 `createProductFunctionPrepareInputWrite` / `writePreparedInputForPreparation`。不带 callContext。不装配 007-E。不包 recover/read。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-input-write.ts#createProductFunctionPrepareInputWrite` / `writePreparedInputForPreparation`。无 public export。
- **输入 / 输出：** closed 八键 → 已有 `PreparedInputWriteReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 04-007-H。
- **Mock / 消费方：** focused `FX-ITEM-05-040`。后继 05-007 write Port。
- **版本：** `1`。callContext / recover / read / 007-E 装配 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-038 Prepare input recover application（007-U）

`WO-ITEM-05-007-U` 已验收 `createProductFunctionPrepareInputRecover` / `recoverPreparedInputForPreparation`。不带 callContext。不读正文。不装配 007-E。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-input-recover.ts#createProductFunctionPrepareInputRecover` / `recoverPreparedInputForPreparation`。无 public export。
- **输入 / 输出：** closed 五键 → 已有 `PreparedInputRecoverReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 04-007-I。
- **Mock / 消费方：** focused `FX-ITEM-05-041`。后继 05-007 recover Port。
- **版本：** `1`。callContext / read / 007-E 装配 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-039 Prepare checkDeadline application（007-V）

`WO-ITEM-05-007-V` 已验收 `createProductFunctionPrepareDeadlineCheck` / `checkDeadline`。不带 callContext。不 persist total。不重算 007-D。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-deadline-check.ts#createProductFunctionPrepareDeadlineCheck` / `checkDeadline`。无 public export。
- **输入 / 输出：** closed 三键 → 已有 `{ outcome:"active"|"expired" }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-T。
- **Mock / 消费方：** focused `FX-ITEM-05-042`。后继 05-007 checkDeadline Port。
- **版本：** `1`。callContext / persist total / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-040 Prepare DeadlineV1 assemble（007-W）

`WO-ITEM-05-007-W` 已验收 `createProductFunctionPrepareDeadline` / `assembleDeadline`。004-Y 三元组 + 007-D。`deadlineDigest` = `operationDeadlineDigest`。不带 `callContext.signal`。

- **Surface：** `packages/sdk/src/function/application/prepare-deadline-assemble.ts#createProductFunctionPrepareDeadline` / `assembleDeadline`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ schemaVersion:1, startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint, deadlineDigest }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-Y。
- **Mock / 消费方：** focused `FX-ITEM-05-043`。后继 callContext 装配。
- **版本：** `1`。callContext / signal / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-041 Prepare cancelPreparation application（007-X）

`WO-ITEM-05-007-X` 已验收 `createProductFunctionPrepareCancel` / `cancelPreparation`。不带 `AbortSignal`。不转发 `reasonCode`。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-cancel.ts#createProductFunctionPrepareCancel` / `cancelPreparation`。无 public export。
- **输入 / 输出：** closed 四键 → 已有 `OperationMutationReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `cancel`。
- **Mock / 消费方：** focused `FX-ITEM-05-044`。后继 lifecycle cancel / callContext signal。
- **版本：** `1`。signal / reasonCode / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-042 Prepare cancelled signal application（007-Y）

`WO-ITEM-05-007-Y` 已验收 `createProductFunctionPrepareCancelledSignal` / `projectCancelledSignal`。一次转发 004-AA。不建 controller 登记。不装配 `callContext`。不实现 007 整页 Port。

- **Surface：** `packages/sdk/src/function/application/prepare-cancel-signal.ts#createProductFunctionPrepareCancelledSignal` / `projectCancelledSignal`。无 public export。
- **输入 / 输出：** closed 五键 → 已有 `{ signal }` 且 `aborted===true`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-AA。
- **Mock / 消费方：** focused `FX-ITEM-05-045`。后继 live abort / `callContext`。
- **版本：** `1`。controller 登记 / `callContext` / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-043 Prepared-input receipt bytes domain（007-E2）

`WO-ITEM-05-007-E2` 已验收 `encodeProductFunctionPreparedInputResourceReceiptV1`：007-E 同七键 → `core || FRAME(UTF8(digest))`。不改 007-E digest 返回。

- **Surface：** `packages/sdk/src/function/domain/prepare-input-receipt.ts#encodeProductFunctionPreparedInputResourceReceiptV1`。无 public export。
- **输入 / 输出：** closed 七键 → `{ status:"ok", value:{ preparedInputResourceReceiptCanonicalBytes } }` 或 `{ status:"error", code }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-046`。后继 007-K2 `preparedCoreBytes`。
- **版本：** `1`。改 007-E digest 返回 / `preparedCoreBytes` / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-044 Prepared-core bytes domain（007-K2）

`WO-ITEM-05-007-K2` 已验收 `encodeProductFunctionPreparedCoreV1`：007-K 同键 → `{ preparedCoreBytes, preparedFingerprint }`。不改 007-K digest 返回。

- **Surface：** `packages/sdk/src/function/domain/prepare-core.ts#encodeProductFunctionPreparedCoreV1`。无 public export。
- **输入 / 输出：** 007-K 同键 → `{ status:"ok", value:{ preparedCoreBytes, preparedFingerprint } }` 或 `{ status:"error", code }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-047`。后继 007-L 消费方装配。
- **版本：** `1`。改 007-K 返回 / `bindingDigest` / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-045 Binding digest assemble domain（007-L2）

`WO-ITEM-05-007-L2` 已验收 `assembleProductFunctionPreparationBindingDigestV1`：一次 007-K2 + 一次 007-L。不 persist。不改 K/L 返回。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-assemble.ts#assembleProductFunctionPreparationBindingDigestV1`。无 public export。
- **输入 / 输出：** 007-K 同键 + `prepareCommandFingerprint` → `{ preparedCoreBytes, preparedFingerprint, bindingDigest }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-048`。后继 004-P / 007-S。
- **版本：** `1`。完整 BindingV1 / persist / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-046 Prepare finalize from L2 application（007-S2）

`WO-ITEM-05-007-S2` 已验收 `createProductFunctionPrepareFinalizeBindingAssemble` / `finalizePreparationBindingAssembled`。一次 L2 + 一次 007-S。不改 007-S 六键。不带 callContext。

- **Surface：** `packages/sdk/src/function/application/prepare-finalize-binding-assemble.ts#createProductFunctionPrepareFinalizeBindingAssemble` / `finalizePreparationBindingAssembled`。无 public export。
- **输入 / 输出：** L2 键 + `expectedStage` + `stageIdempotencyKey` → 已有 `OperationMutationReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-P。
- **Mock / 消费方：** focused `FX-ITEM-05-049`。后继 007 整页 orchestrator。
- **版本：** `1`。完整 BindingV1 / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-047 Prepare context assemble application（007-Z）

`WO-ITEM-05-007-Z` 已验收 `createProductFunctionPrepareContext` / `mintPreparationContext`。一次 007-W + 一次 004-AB。无 phantom own key。

- **Surface：** `packages/sdk/src/function/application/prepare-context.ts#createProductFunctionPrepareContext` / `mintPreparationContext`。无 public export。
- **输入 / 输出：** closed 四键 → `{ sessionRef, operationRef, attemptRef, deadline, signal }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 007-W / 004-AB。
- **Mock / 消费方：** focused `FX-ITEM-05-050`。后继 checkDeadline from context。
- **版本：** `1`。phantom own key / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-048 Prepare checkDeadline from context（007-V2）

`WO-ITEM-05-007-V2` 已验收 `createProductFunctionPrepareDeadlineCheckFromContext` / `checkDeadlineFromContext`。`operationTotalMs = expires-started`。不改 007-V 三键。

- **Surface：** `packages/sdk/src/function/application/prepare-deadline-check-context.ts#createProductFunctionPrepareDeadlineCheckFromContext` / `checkDeadlineFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 → 已有 `{ outcome:"active"|"expired" }`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-T。
- **Mock / 消费方：** focused `FX-ITEM-05-051`。后继 recordStage from context。
- **版本：** `1`。改 007-V 三键 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-049 Prepare recordStage from context（007-R2）

`WO-ITEM-05-007-R2` 已验收 `createProductFunctionPrepareRecordStageFromContext` / `recordStageFromContext`。不改 007-R 六键。

- **Surface：** `packages/sdk/src/function/application/prepare-record-stage-context.ts#createProductFunctionPrepareRecordStageFromContext` / `recordStageFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-R 后四键 → 已有 `OperationMutationReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-J/K。
- **Mock / 消费方：** focused `FX-ITEM-05-052`。后继 finalize from context。
- **版本：** `1`。改 007-R 六键 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-050 Prepare finalize from context（007-S3）

`WO-ITEM-05-007-S3` 已验收 `createProductFunctionPrepareFinalizeBindingFromContext` / `finalizePreparationBindingFromContext`。不改 007-S 六键。

- **Surface：** `packages/sdk/src/function/application/prepare-finalize-binding-context.ts#createProductFunctionPrepareFinalizeBindingFromContext` / `finalizePreparationBindingFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-S 后四键 → 已有 `OperationMutationReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-P。
- **Mock / 消费方：** focused `FX-ITEM-05-053`。后继 007 整页 orchestrator。
- **版本：** `1`。改 007-S 六键 / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-051 Prepare freezeFunction from context（007-G2）

`WO-ITEM-05-007-G2` 已验收 `createProductFunctionPrepareFunctionFreezeFromContext` / `freezeFunctionFromContext`。不改 007-G 五键。

- **Surface：** `packages/sdk/src/function/application/prepare-function-freeze-context.ts#createProductFunctionPrepareFunctionFreezeFromContext` / `freezeFunctionFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-G 后三键 → 已有 Function `FrozenResourceReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `freeze()`。
- **Mock / 消费方：** focused `FX-ITEM-05-054`。后继 freezeContracts from context。
- **版本：** `1`。改 007-G 五键 / 1+2 persist / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-052 Prepare freezeContracts from context（007-H2）

`WO-ITEM-05-007-H2` 已验收 `createProductFunctionPrepareContractFreezeFromContext` / `freezeContractsFromContext`。不改 007-H 七键。

- **Surface：** `packages/sdk/src/function/application/prepare-contract-freeze-context.ts#createProductFunctionPrepareContractFreezeFromContext` / `freezeContractsFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-H 后五键 → 已有 Contract `FrozenResourceReceipt`；bundle 恰好 2 distinct sorted entries。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `freeze()`。
- **Mock / 消费方：** focused `FX-ITEM-05-055`。后继 write from context。
- **版本：** `1`。改 007-H 七键 / 1+2 persist / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-053 Prepare write from context（007-T2）

`WO-ITEM-05-007-T2` 已验收 `createProductFunctionPrepareInputWriteFromContext` / `writePreparedInputFromContext`。不改 007-T 八键。

- **Surface：** `packages/sdk/src/function/application/prepare-input-write-context.ts#createProductFunctionPrepareInputWriteFromContext` / `writePreparedInputFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-T 后五键 → 已有 `PreparedInputWriteReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 04-007-H。
- **Mock / 消费方：** focused `FX-ITEM-05-056`。后继 resolve from context。
- **版本：** `1`。改 007-T 八键 / 007-E 装配 / recover / read / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-054 Prepare resolve from context（007-N2）

`WO-ITEM-05-007-N2` 已验收 `createProductFunctionPrepareModelResolveFromContext` / `resolveModelFromContext`。不改 007-N 五键。

- **Surface：** `packages/sdk/src/function/application/prepare-model-resolve-context.ts#createProductFunctionPrepareModelResolveFromContext` / `resolveModelFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-N 后三键 → 已有 `ModelResolutionReceiptV1`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `resolve()`。
- **Mock / 消费方：** focused `FX-ITEM-05-057`。后继 recoverFunction from context。
- **版本：** `1`。改 007-N 五键 / recover / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-055 Prepare recoverFunction from context（007-I2）

`WO-ITEM-05-007-I2` 已验收 `createProductFunctionPrepareFunctionRecoverFromContext` / `recoverFunctionFromContext`。不改 007-I 四键。

- **Surface：** `packages/sdk/src/function/application/prepare-function-recover-context.ts#createProductFunctionPrepareFunctionRecoverFromContext` / `recoverFunctionFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-I 后两键 → 已有 Function `FrozenResourceReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `readBundle()`。
- **Mock / 消费方：** focused `FX-ITEM-05-058`。后继 recoverContracts from context。
- **版本：** `1`。改 007-I 四键 / `freeze()` / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-056 Prepare recoverContracts from context（007-J2）

`WO-ITEM-05-007-J2` 已验收 `createProductFunctionPrepareContractRecoverFromContext` / `recoverContractsFromContext`。不改 007-J 四键。

- **Surface：** `packages/sdk/src/function/application/prepare-contract-recover-context.ts#createProductFunctionPrepareContractRecoverFromContext` / `recoverContractsFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-J 后两键 → 已有 Contract `FrozenResourceReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 `readBundle()`。
- **Mock / 消费方：** focused `FX-ITEM-05-059`。后继 recover input from context。
- **版本：** `1`。改 007-J 四键 / `freeze()` / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-057 Prepare recover input from context（007-U2）

`WO-ITEM-05-007-U2` 已验收 `createProductFunctionPrepareInputRecoverFromContext` / `recoverPreparedInputFromContext`。不改 007-U 五键。

- **Surface：** `packages/sdk/src/function/application/prepare-input-recover-context.ts#createProductFunctionPrepareInputRecoverFromContext` / `recoverPreparedInputFromContext`。无 public export。
- **输入 / 输出：** 007-Z 五键 + 007-U 后两键 → 已有 `PreparedInputRecoverReceipt`。
- **稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 04-007-I。
- **Mock / 消费方：** focused `FX-ITEM-05-060`。后继 007 整页 orchestrator。
- **版本：** `1`。改 007-U 五键 / read / 007-E 装配 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-058 BindingV1 inputResource verify（007-AA）

`WO-ITEM-05-007-AA` 已验收 `verifyProductFunctionPreparationBindingInputResourceV1`。不实现完整 BindingV1 compiler。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-input-resource.ts#verifyProductFunctionPreparationBindingInputResourceV1`。无 public export。
- **输入 / 输出：** 外层三 ref + 十一键 `inputResource` → `{ status:"ok", value:{ inputResource } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-061`。后继 bundle/model 对账。
- **版本：** `1`。改 007-E 七键 / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-059 BindingV1 inputValidationReceipt verify（007-AB）

`WO-ITEM-05-007-AB` 已验收 `verifyProductFunctionPreparationBindingInputValidationV1`。不重算 WO-002 digest。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-input-validation.ts#verifyProductFunctionPreparationBindingInputValidationV1`。无 public export。
- **输入 / 输出：** 007-AA 四键 + valid 十二键 → `{ status:"ok", value:{ inputResource, inputValidationReceipt } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-062`。后继 bundle/model 对账。
- **版本：** `1`。改 007-AA / 复制 WO-002 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-060 BindingV1 promptBuilder verify（007-AC）

`WO-ITEM-05-007-AC` 已验收 `verifyProductFunctionPreparationBindingPromptBuilderV1`。不调用 `promptBuilderBindingFingerprintV1`。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-prompt-builder.ts#verifyProductFunctionPreparationBindingPromptBuilderV1`。无 public export。
- **输入 / 输出：** 007-AB 五键 + `promptBuilder` → `{ status:"ok", value:{ inputResource, inputValidationReceipt, promptBuilder } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-063`。后继 BindingV1 refs。
- **版本：** `1`。改 007-AB / 005 compiler / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-061 BindingV1 function/contract refs verify（007-AD）

`WO-ITEM-05-007-AD` 已验收 `verifyProductFunctionPreparationBindingFunctionContractRefsV1`。不复制 001 `parseSemanticValidator`。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-function-contract-refs.ts#verifyProductFunctionPreparationBindingFunctionContractRefsV1`。无 public export。
- **输入 / 输出：** 007-AC 六键 + 三 ref → `{ status:"ok", value:{ inputResource, inputValidationReceipt, promptBuilder, functionRef, inputContractRef, outputContractRef } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-064`。后继 BindingV1 fingerprints。
- **版本：** `1`。改 007-AC / exact-ref / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-062 BindingV1 fingerprints verify（007-AE）

`WO-ITEM-05-007-AE` 已验收 `verifyProductFunctionPreparationBindingFingerprintsV1`。不重算 007-D/K。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-fingerprints.ts#verifyProductFunctionPreparationBindingFingerprintsV1`。无 public export。
- **输入 / 输出：** 007-AD 九键 + 四串 digest → `{ status:"ok", value:{ inputResource, inputValidationReceipt, promptBuilder, functionRef, inputContractRef, outputContractRef, functionFingerprint, inputContractFingerprint, outputContractFingerprint, operationDeadlineDigest } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-065`。后继 output validator compiler。
- **版本：** `1`。改 007-AD / 重算 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-063 semantic validator descriptor compiler（001-C）

`WO-ITEM-05-001-C` 已验收 `compileContractSemanticValidatorDescriptorV1`。不改 `parseSemanticValidator` 规则。

- **Surface：** `packages/sdk/src/function/domain/contract.ts#compileContractSemanticValidatorDescriptorV1`。无新 public package export。
- **输入 / 输出：** unknown 四键 → frozen `ContractSemanticValidatorDescriptor`，或抛已有 `CONTRACT_INVALID`。
- **稳定错误：** `CONTRACT_INVALID` + issue `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-05-066`。后继 BindingV1 optional validator。
- **版本：** `1`。改 001 parser 规则 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-064 BindingV1 optional outputSemanticValidator（007-AF）

`WO-ITEM-05-007-AF` 已验收 `verifyProductFunctionPreparationBindingOutputValidatorV1`。不复制 001 parser。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-output-validator.ts#verifyProductFunctionPreparationBindingOutputValidatorV1`。无 public export。
- **输入 / 输出：** 007-AE 十三键 ± `outputSemanticValidator` → `{ status:"ok", value:{ ...AE, outputSemanticValidator? } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-067`。后继 bundle / BindingV1 compiler。
- **版本：** `1`。改 007-AE / 001-C / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-065 BindingV1 function/contract bundle refs（007-AG）

`WO-ITEM-05-007-AG` 已验收 `verifyProductFunctionPreparationBindingBundleRefsV1`。不打开 FrozenResourceReceipt。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-bundle-refs.ts#verifyProductFunctionPreparationBindingBundleRefsV1`。无 public export。
- **输入 / 输出：** 007-AF 键 + 四 bundle 字段 → `{ status:"ok", value:{ ...AF, functionBundleRef, functionBundleReceiptDigest, contractBundleRef, contractBundleReceiptDigest } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-068`。后继 model receipt / BindingV1 compiler。
- **版本：** `1`。改 007-AF / 复制 receipt digest / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-066 BindingV1 modelResolution verify（007-AH）

`WO-ITEM-05-007-AH` 已验收 `verifyProductFunctionPreparationBindingModelResolutionV1`。不发明第二 ledger。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-model-resolution.ts#verifyProductFunctionPreparationBindingModelResolutionV1`。无 public export。
- **输入 / 输出：** 007-AG 键 + `modelResolution` → `{ status:"ok", value:{ ...AG, modelResolution } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-069`。后继 BindingV1 compiler。
- **版本：** `1`。改 007-AG / 03 parser / 第二 ledger / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-067 BindingV1 schemaVersion / bindingKind verify（007-AI）

`WO-ITEM-05-007-AI` 已验收 `verifyProductFunctionPreparationBindingSchemaKindV1`。不重算 digest。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-schema-kind.ts#verifyProductFunctionPreparationBindingSchemaKindV1`。无 public export。
- **输入 / 输出：** 007-AH 键 + 两字面 → `{ status:"ok", value:{ ...AH, schemaVersion: 1, bindingKind: "product_function_v1" } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-070`。后继 BindingV1 compiler。
- **版本：** `1`。改 007-AH / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-068 BindingV1 claimed digests verify（007-AJ）

`WO-ITEM-05-007-AJ` 已验收 `verifyProductFunctionPreparationBindingClaimedDigestsV1`。不重算 007-B/K/L。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-claimed-digests.ts#verifyProductFunctionPreparationBindingClaimedDigestsV1`。无 public export。
- **输入 / 输出：** 007-AI 键 + 三串 digest → `{ status:"ok", value:{ ...AI, commandFingerprint, preparedFingerprint, bindingDigest } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-071`。后继 BindingV1 compiler。
- **版本：** `1`。改 007-AI / 重算 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-069 BindingV1 freeze-entry 对账（007-AK）

`WO-ITEM-05-007-AK` 已验收 `verifyProductFunctionPreparationBindingFreezeEntriesV1`。不打开 FrozenResourceReceipt。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-freeze-entries.ts#verifyProductFunctionPreparationBindingFreezeEntriesV1`。无 public export。
- **输入 / 输出：** 007-AJ 键 + `functionEntries` + `contractEntries` → `{ status:"ok", value:{ ...AJ, functionResources, contractResources } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。
- **稳定错误：** `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-072`。后继 BindingV1 compiler。
- **版本：** `1`。改 007-AJ / 005-C / 完整 BindingV1 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-070 prepare 编排 + source error 映射（007-ORCH）

`WO-ITEM-05-007-ORCH` 交付 Domain `mapProductFunctionPrepareSourceErrorV1` 与 Application `createProductFunctionPrepare`。不覆盖 public facade / FX-015 / 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-source-error.ts#mapProductFunctionPrepareSourceErrorV1`；`packages/sdk/src/function/application/prepare-product-function.ts#createProductFunctionPrepare`。无 public export。
- **输入 / 输出：** `{ sourceCode }` → `{ code, retry, recovery }`；`prepare` → ready inspect 或 mapped public error。
- **稳定错误：** mapper 形状 `FUNCTION_PREPARE_INPUT_INVALID`；prepare 只发 007-M 十一 public code。
- **Mock / 消费方：** focused `FX-ITEM-05-073` + 组合测试。后继 007 / 013。
- **版本：** `1`。改 007-M 表 / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-071 prepare begin 后终态化（007-TERM）

`WO-ITEM-05-007-TERM` 让 begin 后的已知 deny 先 007-F 再一次 007-O。`RECONCILIATION_REQUIRED` 不 fail。

- **Surface：** 既有 `packages/sdk/src/function/application/prepare-product-function.ts#createProductFunctionPrepare`。无 public export。
- **输入 / 输出：** 同 007-ORCH；已知 deny 后 inspect `outcome==="failed"`。
- **稳定错误：** 007-O 终态闭集。fail CAS 失败对外 `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 resume / 007。
- **版本：** `1`。对 `RECONCILIATION_REQUIRED` 自动 fail 为 breaking。

### CTR-ITEM-05-072 prepare mid-stage resume（007-RESUME）

`WO-ITEM-05-007-RESUME` 交付 Application `createProductFunctionPrepareResume`：inspect 已有 facts，已提交 stage 只 recover，从未提交 stage 继续 ORCH 控制序到 ready。不覆盖 public facade / 007 整页。

- **Surface：** `packages/sdk/src/function/application/prepare-product-function-resume.ts#createProductFunctionPrepareResume`。无 public export。
- **输入 / 输出：** `{ operationRef }` + ORCH 剩余 prepare 键 → ready inspect 或 mapped public error。
- **稳定错误：** 同 007-ORCH/TERM。缺 fact / recover 对不上 → `RECONCILIATION_REQUIRED`，不 fail。
- **Mock / 消费方：** 组合测试。后继 007 / 008。
- **版本：** `1`。对已提交 stage 再 freeze 为 breaking。

### CTR-ITEM-05-073 prepare stage-boundary deadline（007-GATE）

`WO-ITEM-05-007-GATE` 交付 Application `createProductFunctionPrepareGate`：007-RESUME 控制序上，每个未提交 stage 前一次 007-V。过期则 007-F + 007-O，返回 `FUNCTION_TIMEOUT`。不覆盖 public facade / 007 整页。

- **Surface：** `packages/sdk/src/function/application/prepare-product-function-gate.ts#createProductFunctionPrepareGate`。无 public export。
- **输入 / 输出：** `{ operationRef, operationTotalMs }` + RESUME 剩余键 → ready inspect 或 mapped public error。
- **稳定错误：** 同 007-ORCH/TERM；过期固定 `FUNCTION_TIMEOUT`。
- **Mock / 消费方：** 组合测试。后继 007 / 008。
- **版本：** `1`。过期仍继续后继 stage 为 breaking。

### CTR-ITEM-05-074 prepare finalize 装配 binding（007-BIND）

`WO-ITEM-05-007-BIND` 交付 Application `createProductFunctionPrepareBind`：007-GATE 控制序上 finalize 走一次 007-S2。调用方 `bindingDigest` / `preparedFingerprint` 为 extra-key。不覆盖完整 BindingV1 / public facade / 007 整页。

- **Surface：** `packages/sdk/src/function/application/prepare-product-function-bind.ts#createProductFunctionPrepareBind`。无 public export。
- **输入 / 输出：** `{ operationRef, operationTotalMs }` + GATE 剩余非 digest 键 + L2 预像键 → ready inspect 或 mapped public error。
- **稳定错误：** 同 007-ORCH/TERM/GATE。
- **Mock / 消费方：** 组合测试。后继 007 / 008。
- **版本：** `1`。信任调用方 `bindingDigest` 写入 ready 为 breaking。

### CTR-ITEM-05-075 BindingV1 compiler（007-COMPILE）

`WO-ITEM-05-007-COMPILE` 交付 Domain `compileProductFunctionPreparationBindingV1`：一次 007-AK，投影冻结 BindingV1。不 persist，不改 inspect。不覆盖 007 整页。

- **Surface：** `packages/sdk/src/function/domain/prepare-binding-compile.ts#compileProductFunctionPreparationBindingV1`。无 public export。
- **输入 / 输出：** 007-AK 闭集 → BindingV1 或 `CONTRACT_MISMATCH`。
- **稳定错误：** 仅 `CONTRACT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-05-074`。后继 007 / 008。
- **版本：** `1`。改 AK 输出键 / persist / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-076 BindingV1 从 ready facts 投影（007-PROJ）

`WO-ITEM-05-007-PROJ` 交付 Application `createProductFunctionPrepareBindingProject`：ready inspect facts + 调用方 receipts → 一次 007-COMPILE。不 persist，不改 ITEM-04 inspect。不覆盖 007 / 008 / 04-011 整页。

- **Surface：** `packages/sdk/src/function/application/prepare-product-function-binding-project.ts#createProductFunctionPrepareBindingProject`。无 public export。
- **输入 / 输出：** `{ operationRef }` + receipts → BindingV1 或 mapped public error。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；非 ready `RECONCILIATION_REQUIRED`；COMPILE 失败 `CONTRACT_MISMATCH`。
- **Mock / 消费方：** 组合测试。后继 007 / 008。
- **版本：** `1`。信任调用方 bundle / persist / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-077 BindingV1 persist via 004-AC（007-PUT）

`WO-ITEM-05-007-PUT` 交付 Application `createProductFunctionPrepareBindPersist`：BIND 控制序上一次 L2 + COMPILE + 004-AC。inspect 带 `binding.object`。不改 004-P。不覆盖 007 / 008 / 04-011 整页。

- **Surface：** `packages/sdk/src/function/application/prepare-product-function-bind-persist.ts#createProductFunctionPrepareBindPersist`。无 public export。
- **输入 / 输出：** BIND 键 + receipts → ready inspect（含 object）或 mapped error。
- **稳定错误：** 同 BIND；COMPILE 失败 `CONTRACT_MISMATCH`。
- **Mock / 消费方：** 组合测试。后继 007 / 008。
- **版本：** `1`。仍走 004-P 导致 object 缺失为 breaking。

### CTR-ITEM-05-078 cancel-aware mid-stage halt（007-HALT）

`WO-ITEM-05-007-HALT` 交付 Application `createProductFunctionPrepareHalt`：prepared stage 一次 007-F + 007-X。之后 PUT/BIND 只读 `FUNCTION_CANCELLED`。不覆盖 AbortSignal / 007 整页。

- **Surface：** `packages/sdk/src/function/application/prepare-product-function-halt.ts#createProductFunctionPrepareHalt`。无 public export。
- **输入 / 输出：** `{ operationRef }` → ready inspect 或 mapped error。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；prepared `FUNCTION_CANCELLED`。
- **Mock / 消费方：** 组合测试。后继 007-PIPE。
- **版本：** `1`。cancelled 后仍继续 freeze 为 breaking。

### CTR-ITEM-05-079 prepared handle + parent pipeline（007-PIPE）

`WO-ITEM-05-007-PIPE` 交付 Application `createProductFunctionPrepareOutcome`：ready inspect + `binding.object` 无损投影 `PreparedProductFunctionRunV1`。同 Store 重启 handle 相等。不覆盖 public facade / 007 整页。

- **Surface：** `packages/sdk/src/function/application/prepare-product-function-outcome.ts#createProductFunctionPrepareOutcome`。无 public export。
- **输入 / 输出：** `{ operationRef }` → ready handle 或 mapped error。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；prepared / 缺 object `RECONCILIATION_REQUIRED`；cancelled `FUNCTION_CANCELLED`。
- **Mock / 消费方：** 组合测试。后继 008-BEGIN。
- **版本：** `1`。信任 caller 拼 handle / 007 整页进入本切片为 breaking。

### CTR-ITEM-05-105 run existing-attempt dispatch prepare（008-PREP）

`WO-ITEM-05-008-PREP` 交付 Application `createProductFunctionRunPreparedAttemptPrep`：PROOF 后再注入 012-A。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-prep.ts#createProductFunctionRunPreparedAttemptPrep`。无 public export。
- **输入 / 输出：** `{operationRef}` → PROOF handle + `{phase:"prepare",providerEffect:0}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 store `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-PRIME。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-106 run existing-attempt dispatch prime（008-PRIME）

`WO-ITEM-05-008-PRIME` 交付 Application `createProductFunctionRunPreparedAttemptPrime`：008-CLOSE 后再 008-PREP。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-prime.ts#createProductFunctionRunPreparedAttemptPrime`。无 public export。
- **输入 / 输出：** 四键 CLOSE → PREP handle + `{phase:"prepare",providerEffect:0}`；operation rev 12。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-STAMP。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-107 run existing-attempt dispatch stamp（008-STAMP）

`WO-ITEM-05-008-STAMP` 交付 Application `createProductFunctionRunPreparedAttemptStamp`：008-PRIME 后再调 004-AJ。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-stamp.ts#createProductFunctionRunPreparedAttemptStamp`。无 public export。
- **输入 / 输出：** 五键 → PRIME handle + inspect `run.prepare`；operation rev 13。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SIGHT。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-108 run existing-attempt dispatch sight（008-SIGHT）

`WO-ITEM-05-008-SIGHT` 交付 Application `createProductFunctionRunPreparedAttemptSight`：inspect 必须带 durable `run.prepare` 两键。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-sight.ts#createProductFunctionRunPreparedAttemptSight`。无 public export。
- **输入 / 输出：** 一键 → PRIME handle + `{prepare:{phase:"prepare",providerEffect:0}}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-LOCK。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-109 run existing-attempt dispatch lock（008-LOCK）

`WO-ITEM-05-008-LOCK` 交付 Application `createProductFunctionRunPreparedAttemptLock`：008-STAMP 后再 008-SIGHT。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-lock.ts#createProductFunctionRunPreparedAttemptLock`。无 public export。
- **输入 / 输出：** 五键 STAMP → SIGHT handle + `run.prepare`；operation rev 13。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-HOOK。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-110 run existing-attempt dispatch hook（008-HOOK）

`WO-ITEM-05-008-HOOK` 交付 Application `createProductFunctionRunPreparedAttemptHook`：008-SIGHT 后再注入 012-B。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-hook.ts#createProductFunctionRunPreparedAttemptHook`。无 public export。
- **输入 / 输出：** 一键 → SIGHT handle + `{phase:"prepare",providerEffect:0}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-TIE。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-111 run existing-attempt dispatch tie（008-TIE）

`WO-ITEM-05-008-TIE` 交付 Application `createProductFunctionRunPreparedAttemptTie`：008-LOCK 后再 008-HOOK。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-tie.ts#createProductFunctionRunPreparedAttemptTie`。无 public export。
- **输入 / 输出：** 五键 LOCK → HOOK handle + `{phase:"prepare",providerEffect:0}`；operation rev 13。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-QUIT。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-112 run existing-attempt dispatch quit（008-QUIT）

`WO-ITEM-05-008-QUIT` 交付 Application `createProductFunctionRunPreparedAttemptQuit`：SIGHT 后再走已有 `cancel`。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-quit.ts#createProductFunctionRunPreparedAttemptQuit`。无 public export。
- **输入 / 输出：** `{operationRef,terminalFingerprint,idempotencyKey}` → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-STOP。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-113 run existing-attempt dispatch stop（008-STOP）

`WO-ITEM-05-008-STOP` 交付 Application `createProductFunctionRunPreparedAttemptStop`：008-TIE 后再 008-QUIT。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-stop.ts#createProductFunctionRunPreparedAttemptStop`。无 public export。
- **输入 / 输出：** 七键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-FAIL。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-114 run existing-attempt dispatch fail（008-FAIL）

`WO-ITEM-05-008-FAIL` 交付 Application `createProductFunctionRunPreparedAttemptFail`：SIGHT 后再走已有 `failProductFunctionPreparation`。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-fail.ts#createProductFunctionRunPreparedAttemptFail`。无 public export。
- **输入 / 输出：** `{operationRef,terminalFingerprint,errorCode,idempotencyKey}` → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-HALT。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-115 run existing-attempt dispatch halt（008-HALT）

`WO-ITEM-05-008-HALT` 交付 Application `createProductFunctionRunPreparedAttemptHalt`：008-TIE 后再 008-FAIL。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-halt.ts#createProductFunctionRunPreparedAttemptHalt`。无 public export。
- **输入 / 输出：** 八键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 012-C P0 routeKey。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-116 run existing-attempt dispatch route（008-ROUTE）

`WO-ITEM-05-008-ROUTE` 交付 Application `createProductFunctionRunPreparedAttemptRoute`：008-SIGHT 后再 012-C。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-route.ts#createProductFunctionRunPreparedAttemptRoute`。无 public export。
- **输入 / 输出：** `{operationRef,routeKey}` → handle + P0 `routeKey`；execute=0。
- **稳定错误：** extra-key / compatible `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SEAT。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-117 run existing-attempt dispatch seat（008-SEAT）

`WO-ITEM-05-008-SEAT` 交付 Application `createProductFunctionRunPreparedAttemptSeat`：008-LOCK 后再 004-AK。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-seat.ts#createProductFunctionRunPreparedAttemptSeat`。无 public export。
- **输入 / 输出：** 七键 → handle + durable `run.route`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-VIEW。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-118 run existing-attempt dispatch view（008-VIEW）

`WO-ITEM-05-008-VIEW` 交付 Application `createProductFunctionRunPreparedAttemptView`：SIGHT 后再要求 durable `run.route`。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-view.ts#createProductFunctionRunPreparedAttemptView`。无 public export。
- **输入 / 输出：** 一键 → handle + `run.route`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seat `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-HOLD。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-119 run existing-attempt dispatch hold（008-HOLD）

`WO-ITEM-05-008-HOLD` 交付 Application `createProductFunctionRunPreparedAttemptHold`：008-SEAT 后再 008-VIEW。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-hold.ts#createProductFunctionRunPreparedAttemptHold`。无 public export。
- **输入 / 输出：** 七键 → handle + `run.route`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-PIN。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-120 run existing-attempt dispatch pin（008-PIN）

`WO-ITEM-05-008-PIN` 交付 Application `createProductFunctionRunPreparedAttemptPin`：008-VIEW 后再 012-C。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-pin.ts#createProductFunctionRunPreparedAttemptPin`。无 public export。
- **输入 / 输出：** 一键 → handle + 同一 P0 `routeKey`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seat `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-TACK。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-121 run existing-attempt dispatch tack（008-TACK）

`WO-ITEM-05-008-TACK` 交付 Application `createProductFunctionRunPreparedAttemptTack`：008-HOLD 后再 008-PIN。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-tack.ts#createProductFunctionRunPreparedAttemptTack`。无 public export。
- **输入 / 输出：** 七键 → handle + 同一 P0 `routeKey`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-DROP。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-122 run existing-attempt dispatch drop（008-DROP）

`WO-ITEM-05-008-DROP` 交付 Application `createProductFunctionRunPreparedAttemptDrop`：008-TACK 后再 008-FAIL。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-drop.ts#createProductFunctionRunPreparedAttemptDrop`。无 public export。
- **输入 / 输出：** 十键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SLIP。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-123 run existing-attempt dispatch slip（008-SLIP）

`WO-ITEM-05-008-SLIP` 交付 Application `createProductFunctionRunPreparedAttemptSlip`：008-TACK 后再 008-QUIT。不调 Host / execute。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-slip.ts#createProductFunctionRunPreparedAttemptSlip`。无 public export。
- **输入 / 输出：** 九键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 012-D P0 method/authScheme。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-124 run existing-attempt dispatch auth（008-AUTH）

`WO-ITEM-05-008-AUTH` 交付 Application `createProductFunctionRunPreparedAttemptAuth`：008-VIEW 后再 012-D。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-auth.ts#createProductFunctionRunPreparedAttemptAuth`。无 public export。
- **输入 / 输出：** 一键 → handle + `{method:"POST",authScheme}`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seat `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 004-AL persist `run.auth`。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-125 run existing-attempt dispatch clamp（008-CLAMP）

`WO-ITEM-05-008-CLAMP` 交付 Application `createProductFunctionRunPreparedAttemptClamp`：008-TACK 后再 004-AL。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-clamp.ts#createProductFunctionRunPreparedAttemptClamp`。无 public export。
- **输入 / 输出：** 十键 → handle + `run.auth`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-LOOK。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-126 run existing-attempt dispatch look（008-LOOK）

`WO-ITEM-05-008-LOOK` 交付 Application `createProductFunctionRunPreparedAttemptLook`：inspect 必须看到 durable `run.auth`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-look.ts#createProductFunctionRunPreparedAttemptLook`。无 public export。
- **输入 / 输出：** 一键 → handle + `{method:"POST",authScheme}`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 clamp `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-GRIP。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-127 run existing-attempt dispatch grip（008-GRIP）

`WO-ITEM-05-008-GRIP` 交付 Application `createProductFunctionRunPreparedAttemptGrip`：008-CLAMP 后再 008-LOOK。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-grip.ts#createProductFunctionRunPreparedAttemptGrip`。无 public export。
- **输入 / 输出：** 十键 → handle + `run.auth`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SNAP。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-128 run existing-attempt dispatch snap（008-SNAP）

`WO-ITEM-05-008-SNAP` 交付 Application `createProductFunctionRunPreparedAttemptSnap`：008-GRIP 后再 008-FAIL。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-snap.ts#createProductFunctionRunPreparedAttemptSnap`。无 public export。
- **输入 / 输出：** 十三键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SLIDE。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-129 run existing-attempt dispatch slide（008-SLIDE）

`WO-ITEM-05-008-SLIDE` 交付 Application `createProductFunctionRunPreparedAttemptSlide`：008-GRIP 后再 008-QUIT。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-slide.ts#createProductFunctionRunPreparedAttemptSlide`。无 public export。
- **输入 / 输出：** 十二键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-PEG。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-130 run existing-attempt dispatch peg（008-PEG）

`WO-ITEM-05-008-PEG` 交付 Application `createProductFunctionRunPreparedAttemptPeg`：008-LOOK 后再 012-D。官方 method/authScheme 必须等于 durable `run.auth`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-peg.ts#createProductFunctionRunPreparedAttemptPeg`。无 public export。
- **输入 / 输出：** 一键 → handle + `{method:"POST",authScheme}`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 clamp `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-RIVET。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-131 run existing-attempt dispatch rivet（008-RIVET）

`WO-ITEM-05-008-RIVET` 交付 Application `createProductFunctionRunPreparedAttemptRivet`：008-GRIP 后再 008-PEG。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-rivet.ts#createProductFunctionRunPreparedAttemptRivet`。无 public export。
- **输入 / 输出：** 十键 → handle + 同一 `{method:"POST",authScheme}`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-CRACK。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-132 run existing-attempt dispatch crack（008-CRACK）

`WO-ITEM-05-008-CRACK` 交付 Application `createProductFunctionRunPreparedAttemptCrack`：008-RIVET 后再 008-FAIL。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-crack.ts#createProductFunctionRunPreparedAttemptCrack`。无 public export。
- **输入 / 输出：** 十三键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SPLIT。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-133 run existing-attempt dispatch split（008-SPLIT）

`WO-ITEM-05-008-SPLIT` 交付 Application `createProductFunctionRunPreparedAttemptSplit`：008-RIVET 后再 008-QUIT。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-split.ts#createProductFunctionRunPreparedAttemptSplit`。无 public export。
- **输入 / 输出：** 十二键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-BAND。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-134 run existing-attempt dispatch band（008-BAND）

`WO-ITEM-05-008-BAND` 交付 Application `createProductFunctionRunPreparedAttemptBand`：008-LOOK 后再 012-E。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-band.ts#createProductFunctionRunPreparedAttemptBand`。无 public export。
- **输入 / 输出：** 一键 → handle + `{headerName:"content-type",headerValue:"application/json"}`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 clamp `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-WRAP。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-135 run existing-attempt dispatch wrap（008-WRAP）

`WO-ITEM-05-008-WRAP` 交付 Application `createProductFunctionRunPreparedAttemptWrap`：008-CLAMP 后再 004-AM。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-wrap.ts#createProductFunctionRunPreparedAttemptWrap`。无 public export。
- **输入 / 输出：** 十一键 → handle + `run.header`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-FACE。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-136 run existing-attempt dispatch face（008-FACE）

`WO-ITEM-05-008-FACE` 交付 Application `createProductFunctionRunPreparedAttemptFace`：008-LOOK 后再投影 durable `run.header`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-face.ts#createProductFunctionRunPreparedAttemptFace`。无 public export。
- **输入 / 输出：** 一键 → handle + `run.header`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 wrap `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-FOLD。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-137 run existing-attempt dispatch fold（008-FOLD）

`WO-ITEM-05-008-FOLD` 交付 Application `createProductFunctionRunPreparedAttemptFold`：008-WRAP 后再 008-FACE。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-fold.ts#createProductFunctionRunPreparedAttemptFold`。无 public export。
- **输入 / 输出：** 十一键 → handle + `run.header`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-TEAR。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-138 run existing-attempt dispatch tear（008-TEAR）

`WO-ITEM-05-008-TEAR` 交付 Application `createProductFunctionRunPreparedAttemptTear`：008-FOLD 后再 008-FAIL。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-tear.ts#createProductFunctionRunPreparedAttemptTear`。无 public export。
- **输入 / 输出：** 十四键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-RIP。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-139 run existing-attempt dispatch rip（008-RIP）

`WO-ITEM-05-008-RIP` 交付 Application `createProductFunctionRunPreparedAttemptRip`：008-FOLD 后再 008-QUIT。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-rip.ts#createProductFunctionRunPreparedAttemptRip`。无 public export。
- **输入 / 输出：** 十三键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-HEM。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-140 run existing-attempt dispatch hem（008-HEM）

`WO-ITEM-05-008-HEM` 交付 Application `createProductFunctionRunPreparedAttemptHem`：008-FACE 后再 012-E，且必须匹配 durable `run.header`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-hem.ts#createProductFunctionRunPreparedAttemptHem`。无 public export。
- **输入 / 输出：** 一键 → handle + `{headerName:"content-type",headerValue:"application/json"}`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 wrap `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SEAM。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-141 run existing-attempt dispatch seam（008-SEAM）

`WO-ITEM-05-008-SEAM` 交付 Application `createProductFunctionRunPreparedAttemptSeam`：008-FOLD 后再 008-HEM。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-seam.ts#createProductFunctionRunPreparedAttemptSeam`。无 public export。
- **输入 / 输出：** 十一键 → handle + 同一 `{headerName:"content-type",headerValue:"application/json"}`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-FRAY。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-142 run existing-attempt dispatch fray（008-FRAY）

`WO-ITEM-05-008-FRAY` 交付 Application `createProductFunctionRunPreparedAttemptFray`：008-SEAM 后再 008-FAIL。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-fray.ts#createProductFunctionRunPreparedAttemptFray`。无 public export。
- **输入 / 输出：** 十四键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SNAG。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-143 run existing-attempt dispatch snag（008-SNAG）

`WO-ITEM-05-008-SNAG` 交付 Application `createProductFunctionRunPreparedAttemptSnag`：008-SEAM 后再 008-QUIT。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-snag.ts#createProductFunctionRunPreparedAttemptSnag`。无 public export。
- **输入 / 输出：** 十三键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-CITE。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-144 run existing-attempt dispatch cite（008-CITE）

`WO-ITEM-05-008-CITE` 交付 Application `createProductFunctionRunPreparedAttemptCite`：008-WRAP 后再 004-AN。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-cite.ts#createProductFunctionRunPreparedAttemptCite`。无 public export。
- **输入 / 输出：** 十二键 → handle + `run.profile`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-PEEK 已验收；下一主链路 008-NOTE。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-145 run existing-attempt dispatch peek（008-PEEK）

`WO-ITEM-05-008-PEEK` 交付 Application `createProductFunctionRunPreparedAttemptPeek`：008-FACE 后再投影 durable `run.profile`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-peek.ts#createProductFunctionRunPreparedAttemptPeek`。无 public export。
- **输入 / 输出：** 一键 → handle + `run.profile`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-NOTE 已验收；下一主链路 008-SCAN。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-146 run existing-attempt dispatch note（008-NOTE）

`WO-ITEM-05-008-NOTE` 交付 Application `createProductFunctionRunPreparedAttemptNote`：008-CITE 后再 008-PEEK。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-note.ts#createProductFunctionRunPreparedAttemptNote`。无 public export。
- **输入 / 输出：** 十二键 → handle + `run.profile`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SCAN。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-147 run existing-attempt dispatch scan（008-SCAN）

`WO-ITEM-05-008-SCAN` 交付 Application `createProductFunctionRunPreparedAttemptScan`：008-NOTE 后再 008-FAIL。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-scan.ts#createProductFunctionRunPreparedAttemptScan`。无 public export。
- **输入 / 输出：** 十五键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-CAST。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-148 run existing-attempt dispatch cast（008-CAST）

`WO-ITEM-05-008-CAST` 交付 Application `createProductFunctionRunPreparedAttemptCast`：008-NOTE 后再 008-QUIT。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-cast.ts#createProductFunctionRunPreparedAttemptCast`。无 public export。
- **输入 / 输出：** 十四键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-LACE。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-149 run existing-attempt dispatch lace（008-LACE）

`WO-ITEM-05-008-LACE` 交付 Application `createProductFunctionRunPreparedAttemptLace`：008-PEEK 后再 012-E，且必须匹配 durable `run.profile`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-lace.ts#createProductFunctionRunPreparedAttemptLace`。无 public export。
- **输入 / 输出：** 一键 → handle + 官方 012-E 七键；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-STITCH。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-150 run existing-attempt dispatch stitch（008-STITCH）

`WO-ITEM-05-008-STITCH` 交付 Application `createProductFunctionRunPreparedAttemptStitch`：008-NOTE 后再 008-LACE。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-stitch.ts#createProductFunctionRunPreparedAttemptStitch`。无 public export。
- **输入 / 输出：** 十二键 → handle + 官方 012-E 七键；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-REND。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-151 run existing-attempt dispatch rend（008-REND）

`WO-ITEM-05-008-REND` 交付 Application `createProductFunctionRunPreparedAttemptRend`：008-STITCH 后再 008-FAIL。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-rend.ts#createProductFunctionRunPreparedAttemptRend`。无 public export。
- **输入 / 输出：** 十五键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-YANK。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-152 run existing-attempt dispatch yank（008-YANK）

`WO-ITEM-05-008-YANK` 交付 Application `createProductFunctionRunPreparedAttemptYank`：008-STITCH 后再 008-QUIT。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-yank.ts#createProductFunctionRunPreparedAttemptYank`。无 public export。
- **输入 / 输出：** 十四键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-BIND。
- **版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-153 run existing-attempt dispatch bind（008-BIND）

`WO-ITEM-05-008-BIND` 交付 Application `createProductFunctionRunPreparedAttemptBind`：008-PEEK 后再 012-F，且必须匹配不透明 `profileRef`。不调 Host / execute。不把 origin / path 放进 JS。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-bind.ts#createProductFunctionRunPreparedAttemptBind`。无 public export。
- **输入 / 输出：** 一键 → handle + opaque `profileRef`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-KNOT。
- **版本：** `1`。execute / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-154 run existing-attempt dispatch knot（008-KNOT）

`WO-ITEM-05-008-KNOT` 交付 Application `createProductFunctionRunPreparedAttemptKnot`：008-NOTE 后再 008-BIND。不调 Host / execute。不把 origin / path 放进 JS。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-knot.ts#createProductFunctionRunPreparedAttemptKnot`。无 public export。
- **输入 / 输出：** 十二键 → handle + opaque `profileRef`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SLASH。
- **版本：** `1`。execute / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-155 run existing-attempt dispatch slash（008-SLASH）

`WO-ITEM-05-008-SLASH` 交付 Application `createProductFunctionRunPreparedAttemptSlash`：008-KNOT 后再 008-FAIL。不调 Host / execute。不把 origin / path 放进 JS。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-slash.ts#createProductFunctionRunPreparedAttemptSlash`。无 public export。
- **输入 / 输出：** 十五键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-LOOSE。
- **版本：** `1`。execute / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-156 run existing-attempt dispatch loose（008-LOOSE）

`WO-ITEM-05-008-LOOSE` 交付 Application `createProductFunctionRunPreparedAttemptLoose`：008-KNOT 后再 008-QUIT。不调 Host / execute。不把 origin / path 放进 JS。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-loose.ts#createProductFunctionRunPreparedAttemptLoose`。无 public export。
- **输入 / 输出：** 十四键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-DOCK。
- **版本：** `1`。execute / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-157 run existing-attempt dispatch dock（008-DOCK）

`WO-ITEM-05-008-DOCK` 交付 Application `createProductFunctionRunPreparedAttemptDock`：008-PEEK 后再 012-H，且必须匹配不透明 `profileRef`。不调 Host / 发网。不把 origin / path 放进 JS。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-dock.ts#createProductFunctionRunPreparedAttemptDock`。无 public export。
- **输入 / 输出：** 一键 → handle + opaque `profileRef`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-MOOR。
- **版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-158 run existing-attempt dispatch moor（008-MOOR）

`WO-ITEM-05-008-MOOR` 交付 Application `createProductFunctionRunPreparedAttemptMoor`：008-NOTE 后再 008-DOCK。不调 Host / execute。不把 origin / path 放进 JS。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-moor.ts#createProductFunctionRunPreparedAttemptMoor`。无 public export。
- **输入 / 输出：** 十二键 → handle + opaque `profileRef`；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-TWINE。
- **版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-159 run existing-attempt dispatch twine（008-TWINE）

`WO-ITEM-05-008-TWINE` 交付 Application `createProductFunctionRunPreparedAttemptTwine`：008-MOOR 后再 008-FAIL。不调 Host / execute。不把 origin / path 放进 JS。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-twine.ts#createProductFunctionRunPreparedAttemptTwine`。无 public export。
- **输入 / 输出：** 十五键 → failed handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-CLEAT。
- **版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-160 run existing-attempt dispatch cleat（008-CLEAT）

`WO-ITEM-05-008-CLEAT` 交付 Application `createProductFunctionRunPreparedAttemptCleat`：008-MOOR 后再 008-QUIT。不调 Host / execute。不把 origin / path 放进 JS。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-cleat.ts#createProductFunctionRunPreparedAttemptCleat`。无 public export。
- **输入 / 输出：** 十四键 → cancelled handle；execute=0。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 JS 侧两阶段 prepare 失败/取消孪生已收口；不要冻 012-G / 004-AO / Host execute。
- **版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-161 run existing-attempt official two-stage prepare（008-SPLICE）

`WO-ITEM-05-008-SPLICE` 已验收 Application `createProductFunctionRunPreparedAttemptSplice`：CONFIRM 后再注入整把 010-F。不调 Host / 发网。`execute` 不可达。已关闭 `BLOCK-05-008-05` 官方两阶段 prepare 消费半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-splice.ts#createProductFunctionRunPreparedAttemptSplice`。无 public export。
- **输入 / 输出：** `{operationRef,intent,request,routeKey}` → CONFIRM handle + `{request,requestBodyDigest,profileRef,providerEffect:0}`；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-FUSE`](./work-orders/WO-ITEM-05-008-FUSE.md) 已冻 `ready/ready`。不要冻 Host execute。
- **版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-162 run existing-attempt official 010 Port prepare（008-FUSE）

`WO-ITEM-05-008-FUSE` 已验收 Application `createProductFunctionRunPreparedAttemptFuse`：CONFIRM 后再注入整把 010-G。不调 Host / 发网。`execute` 不可达。已关闭 `BLOCK-05-008-05` 官方 010 Port 消费半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-fuse.ts#createProductFunctionRunPreparedAttemptFuse`。无 public export。
- **输入 / 输出：** 十键 → CONFIRM handle + `{intent,request,requestBodyDigest,profileRef,providerEffect:0}`；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-WELD`](./work-orders/WO-ITEM-05-008-WELD.md) 已冻 `ready/ready`。不要冻 Host execute。
- **版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-163 run existing-attempt official 010-I prepare（008-WELD）

`WO-ITEM-05-008-WELD` 已验收 Application `createProductFunctionRunPreparedAttemptWeld`：CONFIRM 后再注入整把 010-I。不调 Host / 发网。`execute` 不可达。已关闭 `BLOCK-05-008-05` 官方 010 Port 012-E 闭集消费半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-weld.ts#createProductFunctionRunPreparedAttemptWeld`。无 public export。
- **输入 / 输出：** 十键 → CONFIRM handle + `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-SEIZE`](./work-orders/WO-ITEM-05-008-SEIZE.md) 已 `done`。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-164 run existing-attempt official 010-I reconcile（008-SEIZE）

`WO-ITEM-05-008-SEIZE` 已验收 Application `createProductFunctionRunPreparedAttemptSeize`：PEEK 后再注入整把 010-I，活七键和 digest 必须等于 durable。不调 Host / 发网。不 persist。`execute` 不可达。已关闭 `BLOCK-05-008-05` 官方 010-I 与 durable 004-AN/004-AI 对账半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-seize.ts#createProductFunctionRunPreparedAttemptSeize`。无 public export。
- **输入 / 输出：** 十键 → PEEK handle + `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite / 对账失败 `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-BELAY`](./work-orders/WO-ITEM-05-008-BELAY.md) 已 `done`。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / persist / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-165 run existing-attempt official 010-I write-source persist（008-BELAY）

`WO-ITEM-05-008-BELAY` 已验收 Application `createProductFunctionRunPreparedAttemptBelay`：SEAL 后只 prepare 一次官方 010-I，再用它的 digest 和七键走已有 004-AI…004-AN。不调 Host / 发网。不 persist `profileRef`。`execute` 不可达。已关闭 `BLOCK-05-008-05` 官方 010-I 作为 digest + profile 唯一写入源半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-belay.ts#createProductFunctionRunPreparedAttemptBelay`。无 public export。
- **输入 / 输出：** 十六键 → WELD handle + `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；inspect digest 与七键等于本次 010-I；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal / 对账失败 `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-ATTEST`](./work-orders/WO-ITEM-05-008-ATTEST.md) 已 `done`。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / persist `profileRef` / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-166 run existing-attempt official 010-I write-source attest（008-ATTEST）

`WO-ITEM-05-008-ATTEST` 已验收 Application `createProductFunctionRunPreparedAttemptAttest`：BELAY 后再 PEEK。同一把 factory 既能第一次官方写入，也能只凭 Operation ref 核验。不调 Host / 发网。不 persist `profileRef`。`execute` 不可达。已关闭 `BLOCK-05-008-05` 官方 010-I 写入结果可只凭 Operation ref 核验半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-attest.ts#createProductFunctionRunPreparedAttemptAttest`。无 public export。
- **输入 / 输出：** persist 十六键 → PEEK handle + `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；project 一键 → 已写入 digest + 七键；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal / 未官方写入 `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-03-010-J`](../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-J.md) 与 [`WO-ITEM-05-008-ADMIT`](./work-orders/WO-ITEM-05-008-ADMIT.md) 已 `done`。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / persist `profileRef` / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-167 run existing-attempt official execute-intent compile（008-ADMIT）

`WO-ITEM-05-008-ADMIT` 已验收 Application `createProductFunctionRunPreparedAttemptAdmit`：PEEK 后再注入 010-J compile。不调 Host / 发网。无 `execute()`。不 persist `profileRef`。已关闭 `BLOCK-05-008-05` 官方 execute-intent 编译消费半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-admit.ts#createProductFunctionRunPreparedAttemptAdmit`。无 public export。
- **输入 / 输出：** 一键 → PEEK handle + `{disposition,newOperationCount:0,newAttemptCount:0,phase:"execute",providerEffect:0,requestBodyDigest,profile}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 ATTEST `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-APPLY`](./work-orders/WO-ITEM-05-008-APPLY.md) 已 `done`。不要冻 Host execute / 004-AO / 004-AP。
- **版本：** `1`。execute 三态 / persist `profileRef` / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-168 run existing-attempt official write and execute-intent close（008-APPLY）

`WO-ITEM-05-008-APPLY` 已验收 Application `createProductFunctionRunPreparedAttemptApply`：ATTEST 后再 ADMIT。SEAL 一次 persist 交出 `phase=execute`。不调 Host / 发网。无 `execute()`。不 persist `profileRef`。已关闭 `BLOCK-05-008-05` 官方写入与 execute-intent 编译可由 SEAL 一次 persist 收口半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-apply.ts#createProductFunctionRunPreparedAttemptApply`。无 public export。
- **输入 / 输出：** 十六键 → ATTEST handle + execute-intent 闭集。
- **稳定错误：** `FUNCTION_NOT_EXECUTABLE`、`RECONCILIATION_REQUIRED`、`MODEL_RESOLUTION_FAILED`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-BOUND`](./work-orders/WO-ITEM-05-008-BOUND.md) 已冻 `ready/ready`。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / persist `profileRef` / persist execute-intent / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-169 run existing-attempt execute-intent persist consume（008-BOUND）

`WO-ITEM-05-008-BOUND` 已验收 Application `createProductFunctionRunPreparedAttemptBound`：APPLY 后再 004-AP，SEAL 一次 persist 写出 durable `run.executeIntent`。不调 Host / 发网。无 `execute()`。不 persist `profileRef`。已关闭 `BLOCK-05-008-05` 的 execute-intent 五键可由 SEAL 一次 persist 写成 durable 半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-bound.ts#createProductFunctionRunPreparedAttemptBound`。无 public export。
- **输入 / 输出：** 十七键 → APPLY handle + `run.executeIntent` 六键。
- **稳定错误：** extra-key / 非法 timeout `FUNCTION_NOT_EXECUTABLE`；未 SEAL / 已写入再 persist `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / persist `profileRef` / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-170 run existing-attempt execute-intent inspect（008-READ）

`WO-ITEM-05-008-READ` 已验收 Application `createProductFunctionRunPreparedAttemptRead`：PEEK 后再核验 durable `run.executeIntent`。不调 Host / 发网。无 `execute()`。不 persist。已关闭 `BLOCK-05-008-05` 的 execute-intent 五键可只凭 Operation ref 核验半边。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-read.ts#createProductFunctionRunPreparedAttemptRead`。无 public export。
- **输入 / 输出：** 一键 `{operationRef}` → handle + `run.executeIntent` 六键。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 BOUND `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / persist / origin 进入 JS / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-172 type-only ProductFunctionP0PartialV1（012 leftover）

`WO-ITEM-05-012` leftover remaining unique 交付 type-only `ProductFunctionP0PartialV1`。producer 为已验收 `ProductFunctionPreparePort.prepare(unknown)` 与 `ProductFunctionRunPort.run(unknown)`。不 wrapping PIPE / leftover-pin finalize / Host execute 当 command 或 `@prologue/sdk/function`。typed `T` / replay / retry / `requiredCapabilities` 诚实 out of scope。禁止 `007-PUBLIC`。

- **Surface：** `packages/sdk/src/function/public/product-function-p0-partial.ts`。type-only；value=[]。
- **输入 / 输出：** keys exact `prepare` / `run`。两 producer assignable → 本表面。
- **稳定错误：** N/A（无 runtime value）。
- **Mock / 消费方：** focused `FX-ITEM-05-172`。不要冻 command / public barrel / generic T。
- **版本：** `1`。command / `@prologue/sdk/function` implemented cut / typed `T` / 标 012 整页 ready 为 breaking。

### CTR-ITEM-05-171 run existing-attempt Host execute compose（accepted baseline + detached snapshot correction）

`WO-ITEM-05-008` 的 Host execute leftover 与 detached snapshot correction 均已验收：Function 对已 BOUND `run.executeIntent` 编排一次 ITEM-03 Host `execute`，并闭合 caller-owned execute 在校验与 `read.project` await 之间的 TOCTOU；十九键首次校验即形成 detached frozen snapshot，后续 durable 对账与 Host 调用只消费该 snapshot。历史完整父 Action仍 `incomplete/blocked`。三态 owner 仍是 03-012。本条不发明 sink。无 public export。无 `fetch`。

- **Surface：** `packages/sdk/src/function/application/run-function.ts#createProductFunctionRun`。
- **输入 / 输出：** factory `{operation, modelNetwork}`；`run` 闭集 `{schemaVersion, operationRef, execute}`（`execute` 为 03-012 十九键）→ READ handle + `open` 三态。Function 按 03-012 同一稳定 Contract 做调用前闭集结构校验并构造 fresh outer：`schemaVersion=1`；七个 ExactRef（`attemptRef`、`ref`、`credentialRef`、`sandboxLeaseRef`、`policyReceiptRef`、`effectRef`、`dispatchFenceRef`）复制为 fresh frozen refs，preparation ref 还要求 revision=1 与 `mnprep:` id；六个 lowercase sha256 digest；safe-identifier string `useTokenRef`；三 timeout 使用 03-012 exact ranges 且 connect/idle<=total；非空 string `body`；最后冻结 outer。caller 后续修改原 outer、nested ref 或 `body` 不得改变 durable 对账或 Host input。03-012 仍是十九键语义 owner；Rust Host 仍唯一负责 canonical-base64 解码、正文 digest 对账和执行前安全复验，Function 不复制这些逻辑。
- **稳定错误：** extra-key / `origin` / `path` / symbol / inherited / accessor 在 Function 层为 `FUNCTION_NOT_EXECUTABLE`，Host execute=0；未 BOUND `RECONCILIATION_REQUIRED`，Host execute=0；attempt/timeout mismatch `FUNCTION_NOT_EXECUTABLE`，Host execute=0。不得依赖 Host 二次拒绝来补 detached snapshot。
- **Mock / 消费方：** focused `FX-ITEM-05-171` 与 recording Host Port；既有 helper 必须先把假 `useTokenRef: ExactRef` / `body: {}` 改为 Host-valid `"tok:legal-1"` / `"e30="`，再增加 `read.project` pending 窗口的 caller-mutation red/green 测试，并跑 ITEM-03 `model-network-host-port.test.ts` 回归。不要冻 007 / 12-005 / 04-011 / sink。
- **版本：** `1`。本 correction 是既有 closed-input 安全语义的 conforming fix，不改 public / Port / error / state / Effect / 三态 Contract。第四态 / Function 发网 / ResultResource sink / 标 03-012 ready 为 breaking。

### CTR-ITEM-05-104 run existing-attempt request close（008-CLOSE）

`WO-ITEM-05-008-CLOSE` 交付 Application `createProductFunctionRunPreparedAttemptClose`：008-STORE 后再 008-PROOF。不调 execute / Host。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-close.ts#createProductFunctionRunPreparedAttemptClose`。无 public export。
- **输入 / 输出：** 四键 STORE → PROOF handle + `request` 两键；operation rev 12。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-PREP / 008-PRIME。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-103 run existing-attempt request proof（008-PROOF）

`WO-ITEM-05-008-PROOF` 交付 Application `createProductFunctionRunPreparedAttemptProof`：inspect 必须带 durable `run.request` 两键。不调 execute / Host。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-proof.ts#createProductFunctionRunPreparedAttemptProof`。无 public export。
- **输入 / 输出：** 一键 → CONFIRM handle + `{request:{requestBodyDigest,providerEffect:0}}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 store `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-CLOSE。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-102 run existing-attempt request persist（008-STORE）

`WO-ITEM-05-008-STORE` 交付 Application `createProductFunctionRunPreparedAttemptStore`：008-WIRE 后再调 004-AI。不调 execute / Host。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-store.ts#createProductFunctionRunPreparedAttemptStore`。无 public export。
- **输入 / 输出：** 四键 → WIRE 字段 + inspect `run.request`；operation rev 12。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-PROOF。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-101 run existing-attempt wire prepare（008-WIRE）

`WO-ITEM-05-008-WIRE` 交付 Application `createProductFunctionRunPreparedAttemptWire`：CONFIRM 后再注入 010-E。不调 execute / Host。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-wire.ts#createProductFunctionRunPreparedAttemptWire`。无 public export。
- **输入 / 输出：** `{operationRef,intent,request}` → CONFIRM handle + `{request,requestBodyDigest,providerEffect:0}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-STORE。
- **版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-100 run existing-attempt seal（008-SEAL）

`WO-ITEM-05-008-SEAL` 交付 Application `createProductFunctionRunPreparedAttemptSeal`：008-RECORD 后再 008-CONFIRM。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-seal.ts#createProductFunctionRunPreparedAttemptSeal`。无 public export。
- **输入 / 输出：** 十三键 → CONFIRM handle + `attempt` 三键；operation rev 11。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 fenced `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-WIRE。
- **版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-099 run existing-attempt confirm（008-CONFIRM）

`WO-ITEM-05-008-CONFIRM` 交付 Application `createProductFunctionRunPreparedAttemptConfirm`：inspect 必须带 durable `run.attempt` 三键。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-confirm.ts#createProductFunctionRunPreparedAttemptConfirm`。无 public export。
- **输入 / 输出：** 一键 → HANDLE 字段 + `{attempt:{disposition:"existing_attempt",newOperationCount:0,newAttemptCount:0}}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 record `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-SEAL。
- **版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-098 run existing-attempt persist（008-RECORD）

`WO-ITEM-05-008-RECORD` 交付 Application `createProductFunctionRunPreparedAttemptRecord`：008-READY 后再调 004-AH。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-record.ts#createProductFunctionRunPreparedAttemptRecord`。无 public export。
- **输入 / 输出：** 十三键 → READY 字段 + inspect `run.attempt` 三键；operation rev 11。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-CONFIRM。
- **版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-097 run preflight + existing-attempt（008-READY）

`WO-ITEM-05-008-READY` 交付 Application `createProductFunctionRunPreparedAttemptReady`：008-PREFLIGHT 再 008-ATTEMPT。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-ready.ts#createProductFunctionRunPreparedAttemptReady`。无 public export。
- **输入 / 输出：** 十二键 → preflight 字段 + `{attempt:{disposition:"existing_attempt",newOperationCount:0,newAttemptCount:0}}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`。
- **Mock / 消费方：** 组合测试。后继 008-RECORD。
- **版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-096 run existing-attempt intent（008-ATTEMPT）

`WO-ITEM-05-008-ATTEMPT` 交付 Application `createProductFunctionRunPreparedAttemptIntent`：HANDLE inspect 后再注入 010-D compile。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-intent.ts#createProductFunctionRunPreparedAttemptIntent`。无 public export。
- **输入 / 输出：** 七键 → `{disposition:"existing_attempt",newOperationCount:0,newAttemptCount:0}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 transport。
- **版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-095 run handle 投影（008-HANDLE）

`WO-ITEM-05-008-HANDLE` 交付 Application `createProductFunctionRunPromptHandle`：inspect 投影 same handle。不发明 result 正文。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-handle.ts#createProductFunctionRunPromptHandle`。无 public export。
- **输入 / 输出：** 一键 → `{schemaVersion:1,outcome,stage,operationRef,attemptRef,runStage}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；无 run `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 dispatch / result。
- **版本：** `1`。发明 result 正文 / dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-094 run prompt + policy 预检（008-PREFLIGHT）

`WO-ITEM-05-008-PREFLIGHT` 交付 Application `createProductFunctionRunPromptPreflight`：008-PACKAGE 再 008-POLICY。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-preflight.ts#createProductFunctionRunPromptPreflight`。无 public export。
- **输入 / 输出：** 十二键 → package 字段 + `policy`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；非法 timeout 走 007 映射。
- **Mock / 消费方：** 组合测试。后继 dispatch。
- **版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-093 run ModelCall policy（008-POLICY）

`WO-ITEM-05-008-POLICY` 交付 Application `createProductFunctionRunPromptPolicy`：注入 010-C classify，交出空 tools closed policy。不发明 timeout 拆分。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-policy.ts#createProductFunctionRunPromptPolicy`。无 public export。
- **输入 / 输出：** 四键 → `{schemaVersion:1,structuredMode,connectTimeoutMs,idleTimeoutMs,totalTimeoutMs,tools:[],toolChoice:"none",parallelToolCalls:false}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；非法 timeout 走 007 映射。
- **Mock / 消费方：** 组合测试。后继 dispatch。
- **版本：** `1`。发明 timeout 拆分 / dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-092 run prompt 一次收口（008-PACKAGE）

`WO-ITEM-05-008-PACKAGE` 交付 Application `createProductFunctionRunPromptPackage`：008-ASSEMBLE → 008-RESOLVE → 008-RECEIPT → 008-FACT。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-package.ts#createProductFunctionRunPromptPackage`。无 public export。
- **输入 / 输出：** 八键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages,resolved,resourceRef,contentDigest,receiptDigest,promptFactDigest}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；新实例 `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 dispatch。
- **版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-091 run promptFactDigest（008-FACT）

`WO-ITEM-05-008-FACT` 交付 Domain `digestProductFunctionPromptFactV1` 与 Application `createProductFunctionRunPromptFact`：inspect fence fingerprint + 008-RECEIPT 后再算 008 已写死 `promptFactDigest`。不改 004-AG。不调 dispatch。

- **Surface：** `packages/sdk/src/function/domain/prompt-intent-receipt.ts` 与 `packages/sdk/src/function/application/run-product-function-prompt-fact.ts`。无 public export。
- **输入 / 输出：** 五键 → `{stage:"prompt_persisted",promptFactDigest,receiptDigest,invocationFingerprint}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 dispatch。
- **版本：** `1`。另写预像 / 改 004-AG / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-090 run prompt-intent receiptDigest（008-RECEIPT）

`WO-ITEM-05-008-RECEIPT` 交付 Domain `digestProductFunctionPromptIntentReceiptV1` 与 Application `createProductFunctionRunPromptReceipt`：008-RECOVER 后再算 008 已写死 `receiptDigest`。不重算 `promptFactDigest`。不调 dispatch。

- **Surface：** `packages/sdk/src/function/domain/prompt-intent-receipt.ts` 与 `packages/sdk/src/function/application/run-product-function-prompt-receipt.ts`。无 public export。
- **输入 / 输出：** 五键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,receiptDigest,canonicalUtf8Bytes}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 promptFactDigest / dispatch。
- **版本：** `1`。另写预像 / dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-089 run prompt → ModelInput resolve（008-RESOLVE）

`WO-ITEM-05-008-RESOLVE` 交付 Application `createProductFunctionRunPromptResolve`：008-PARSE 再注入 009 resolve。不发明 `resourceGuardSetDigest`。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-resolve.ts#createProductFunctionRunPromptResolve`。无 public export。
- **输入 / 输出：** 四键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages,resolved}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 dispatch / receiptDigest。
- **版本：** `1`。发明 `resourceGuardSetDigest` / dispatch / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-088 run builder→encode 编排（008-ASSEMBLE）

`WO-ITEM-05-008-ASSEMBLE` 交付 Application `createProductFunctionRunPromptAssemble`：008-BUILD 再 008-ENCODE。不调 dispatch。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-assemble.ts#createProductFunctionRunPromptAssemble`。无 public export。
- **输入 / 输出：** 八键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages,resourceRef,contentDigest}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；新实例无 prompt `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 008-RESOLVE。
- **版本：** `1`。自动重调 builder / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-087 run PromptBuilder 一次调用（008-BUILD）

`WO-ITEM-05-008-BUILD` 交付 Application `createProductFunctionRunPromptBuild`：fenced 上至多一次注入 builder。无 prompt 的新实例不重调。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-build.ts#createProductFunctionRunPromptBuild`。无 public export。
- **输入 / 输出：** 三键 → `{schemaVersion:1,messages}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；新实例无 prompt `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 ENCODE。
- **版本：** `1`。自动重调 / persist lease / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-086 run prompt intent encode（008-ENCODE）

`WO-ITEM-05-008-ENCODE` 交付 Application `createProductFunctionRunPromptEncode`：009-D compile 后 008-WRITE。不调 PromptBuilder。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-encode.ts#createProductFunctionRunPromptEncode`。无 public export。
- **输入 / 输出：** 八键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages,resourceRef,contentDigest}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；非法 messages 走 007 映射；未 fenced `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 builder。
- **版本：** `1`。调用 builder / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-085 run prompt intent parse（008-PARSE）

`WO-ITEM-05-008-PARSE` 交付 Application `createProductFunctionRunPromptParse`：008-RECOVER bytes + 009-D parse。不调 PromptBuilder。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-parse.ts#createProductFunctionRunPromptParse`。无 public export。
- **输入 / 输出：** 四键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 builder / dispatch。
- **版本：** `1`。调用 builder / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-084 run prompt body 恢复（008-RECOVER）

`WO-ITEM-05-008-RECOVER` 交付 Application `createProductFunctionRunPromptRecover`：inspect `prompt_persisted` 后 007-K recover/read。不 parse，不调 PromptBuilder。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-recover.ts#createProductFunctionRunPromptRecover`。无 public export。
- **输入 / 输出：** 四键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,bytes}`。`attemptRef` 取 write 当时 produced-by Attempt。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 codec parse。
- **版本：** `1`。codec / 调用 builder / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-083 run prompt body 编排（008-WRITE）

`WO-ITEM-05-008-WRITE` 交付 Application `createProductFunctionRunPromptWrite`：inspect fenced 后写 007-K 正文再 record。不发明 codec，不调 PromptBuilder。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt-write.ts#createProductFunctionRunPromptWrite`。无 public export。
- **输入 / 输出：** 十键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,resourceRef,contentDigest}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 fenced `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 codec / builder。
- **版本：** `1`。codec / 调用 builder / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-082 run recordPrompt 编排（008-PROMPT）

`WO-ITEM-05-008-PROMPT` 交付 Application `createProductFunctionRunPrompt`：注入 04 recordPrompt/inspect。不写正文，不调 PromptBuilder。

- **Surface：** `packages/sdk/src/function/application/run-product-function-prompt.ts#createProductFunctionRunPrompt`。无 public export。
- **输入 / 输出：** 七键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 fenced `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 body writer。
- **版本：** `1`。写正文 / 调用 builder / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-081 run builder-fence 编排（008-FENCE）

`WO-ITEM-05-008-FENCE` 交付 Application `createProductFunctionRunFence`：注入 04 fence/inspect。不调 PromptBuilder。

- **Surface：** `packages/sdk/src/function/application/run-product-function-fence.ts#createProductFunctionRunFence`。无 public export。
- **输入 / 输出：** 四键 → `{stage:"builder_invocation_fenced",operationRef,attemptRef,invocationFingerprint}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 reserved `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** 组合测试。后继 prompt persist。
- **版本：** `1`。调用 builder / 008 整页进入本切片为 breaking。

### CTR-ITEM-05-080 run begin 编排（008-BEGIN）

`WO-ITEM-05-008-BEGIN` 交付 Application `createProductFunctionRunBegin`：注入 04 begin/release/inspect。不覆盖 builder fence / 008 整页。

- **Surface：** `packages/sdk/src/function/application/run-product-function-begin.ts#createProductFunctionRunBegin`。无 public export。
- **输入 / 输出：** begin 四键 → `{runOutcome,stage,operationRef,attemptRef}`；release `{operationRef}` → `{released:true}`。
- **稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 ready `RECONCILIATION_REQUIRED`；换 key `FUNCTION_RUN_ALREADY_BOUND`。
- **Mock / 消费方：** 组合测试。后继 008 fence。
- **版本：** `1`。新建第二 Operation / 008 整页进入本切片为 breaking。
6. P0 `commands.dispatch` 只做 schema-v1 version/discriminant validation 和 typed routing；command fingerprint、idempotency、write owner 与直接 methods 完全相同，不建立第二 Operation/Function repository。P0 `retry` 不接受 fallback confirmation。P1 CTR-ITEM-05-009 才消费 CTR-ITEM-03-008，并以独立 API/schema-v2 command替换 model resolution后创建 new Operation。
7. F-04 不创建新的 Agent→Function transport：Agent application service以当前 exact Session调用同一 public ProductFunction facade；Function仍经 ITEM-04唯一创建 Operation/Attempt/ResultResource。Agent只能获得 public handle/result refs，不能取得 Function/Session/Resource repository。

CTR-ITEM-05-003的type owner已冻结：`PromptBuilderOutputV1.messages`只消费ITEM-03语义拥有的`ModelMessageInputV1`；WO-ITEM-05-006-C作为唯一串行implementation owner，在exact5内将其完整declaration cluster与所有current consumers原子迁到kernel。ITEM-05不得复制message/resource/tool grammar、保留old-path shim或以`unknown`绕过typed output。Lifecycle只负责
attach/resolve/detach；builder invocation、runtime output/message validation、resource resolve、codec、
durable intent、timeout/cancel/late output与dispatch fence唯一归WO-008及其ITEM-03/04前置。

PromptBuilder context has no Runtime, Host, Tool, network, clock, random or repository handle. If an App needs external data, it resolves that in its own application service before `prepare` and passes validated typed input/ref。

NX-DLG-005 draft、NX-DLG-006 split view、status bar 及其 layout/selection state 不成为 ProductFunction definition 或 command。App 可将 draft/view profile 保存为 ITEM-27 typed AppData，并以 ITEM-04 Session snapshot/readonly replay/recovery status 和本 Item typed invocation receipt 恢复界面；UI object 被排除不等于 invocation 持久化/恢复被排除。

Public error/event context contains only exact refs、issue code/path、retry/recovery and causeRef；no input/output/prompt/response/callback stack/secret。

`ContractFunctionError.code`、definition state、result kind、typed command action/schemaVersion、structured mode、schema dialect、Canonical JSON encoding与 invocation protocol 是 closed discriminant；新增成员为 additive minor。改变 schema keyword、CanonicalJson subset、limit/counting、canonical bytes/preimage、validation order、retry linkage 或 attachment semantics 是 breaking review。

### CTR-ITEM-05-173 Function catalog module-core topology

`WO-ITEM-05-016`把accepted Contract、ProductFunction catalog、schema validation与attachment lifecycle收入首个Function module-local core。它不新增产品能力，不解冻007～015父页或M2。

- **Surface：** `function/core/{domain,application,ports,index.ts}`只named投影本切片Domain/Application/semantic Port；index的机械规则是投影14个core source的全部exported declarations，排除module-private `contractType`、adapter-only `ContractReferenceTruthPortV1`以及两个registry factory；`function/public/{contract,compiled-schema-validation}.ts`只从core index做exact named薄投影，不直连core Domain，其exported name与API Report不变；Contract repository、PromptBuilder registry与Validator registry的generic Admin实现只在adapter。
- **输入 / 输出：** Contract/ProductFunction compile、Admin CRUD/list、schema validation、PromptBuilder/Validator attach-resolve-detach的closed输入、输出与runtime字段不变。core repository page固定为`{items:readonly T[],nextCursor?:string,snapshotDigest:string}`，与既有runtime page同shape但不依赖Host type owner。`ContractSnapshot<T>`连同private symbol归Contract Domain，`ProductFunctionSnapshot.state`仍只允许`active`；Application继续从Port `list` ReturnType派生page。
- **内部Port：** repository CRUD方法逐字保持；ProductFunction core repository移除只供Contract tombstone adapter使用的reference-truth继承，`createProductFunctionAdminServiceV1` required callable set唯一从七项收窄为CRUD五项。CRUD-only repository可构造，缺任一CRUD在I/O前拒绝，legacy `inspect/commitTombstone` extra不影响；proper repository CRUD/receipt行为不变。Contract adapter直接注入generic Admin reference-truth adapter。registry core Port只保留declaration；两个既有factory保持名称与行为并迁入adapter。snapshot type归Domain，Port不再反向import Application。
- **稳定错误与显式Contract修复：** Contract、Function Admin、PromptBuilder、Validator及Admin fault mapping、retry/recovery、安全context逐字不变；本刀五个core与三个adapter ExactRef site统一使用Kernel core checked decoder，ProductFunction canonical bytes使用checked encoder。此前`contract-admin.ts`与`contract-admin-repository.ts`局部parser会接受空串、超长、非法字符或unpaired-surrogate id，这些值从未属于Kernel `ExactRef` Contract；revision 1显式关闭该缺口，按对应调用点既有invalid/contract-mismatch错误拒绝并保持下游调用为0。对原本合法ExactRef，ref输出、digest bytes与调用顺序逐字不变；producer original-frozen门按WO §4现有字段保持，既不放宽，也不新增到Function Admin当前未检查的nested ref。
- **Mock / 消费方：** 21条/11文件同模块direct production consumer、13份direct-import baseline测试与1份public governance baseline同刀换向或复核；两个public facade的7个ITEM-27 foreign production consumers通过99-test闭包复核。Function之外direct-import core implementation的production importer保持0。现有public compile/validation surface继续可用，ProductFunction Runtime composition不新增。
- **版本：** topology revision=`1`；fixture/wire/schema/digest/public/API/capability maturity不变。恢复flat路径、SCC、core Host/Admin依赖、第二registry factory或adapter export为breaking。

### CTR-ITEM-05-174 Function prepare module-core topology

`WO-ITEM-05-017`把既有59个prepare Domain/Application source与三个ProductFunction-specific freeze owner收入Function module-local core，不新增ProductFunction能力，不解冻007～015父页或M2。

- **Surface：** `function/core/domain/prepare-*`拥有prepare value、digest、binding与freeze plan/reconcile；`function/core/application/prepare-*`拥有accepted use-case、context wrapper与1+2 freeze persist；`function/core/ports/prepare-dependencies.ts`以method-specific generic result描述Session/Model use-case依赖，`prepare-freeze.ts`分开freeze-only/read-only。现有Session/Model/Admin service按structural typing实现Port；当前无production composition owner，不创建unused adapter。core index exact named投影，public/package export与API Report不变。
- **输入 / 输出：** 既有prepare函数的closed输入、输出、stage、receipt、digest、call count、idempotency与恢复逐字不变。freeze persist保持Function成功后才Contract，Function失败时Contract=0；recovery只readBundle；Application factory以`.call(originalHost,same frozen payload)`保持receiver、fulfilled receipt object identity与既有coded/uncoded error映射，不排序、不生成digest、不重试；Promise identity不属于Contract。
- **校验：** 39个旧Admin helper importer与8个local reader统一消费Kernel checked decoder/encoder。合法unfrozen caller object允许并投影fresh frozen ref；malformed/wrong-kind/extra/symbol/accessor/hidden/empty/illegal/超长/unpaired-surrogate id按site保持`FUNCTION_PREPARE_INPUT_INVALID`、`CONTRACT_MISMATCH`、`ADMIN_INPUT_INVALID`、资源/对账错误或deterministic revision fallback，失败点后续副作用为0；合法ref canonical bytes/digest不变。
- **委托：** 十个`*-context` symbol与closed input/output保持，自身context验证后只调用对应base Application一次；invalid时base/dependency=0。不得建立generic context decoder或由wrapper直接持外部Port。
- **Mock / 消费方：** 94个production consumer、68个ITEM-05 direct tests与3个ITEM-06 owner tests同刀换向；新增prepare topology test，016既有Function core boundary test只更新stale prepare source/index truth并保留catalog/Admin/attachment gates。Function之外direct core implementation importer不新增。
- **版本：** topology revision=`1`；fixture/wire/digest/error/public/API/capability maturity不变。恢复旧flat/kernel-admin owner、core反向依赖、compat shim、第二freeze owner或高层状态机重写为breaking。

### CTR-ITEM-05-175 Function prompt module-core topology

`WO-ITEM-05-018`把accepted prompt intent、builder、ResultResource、ModelInput、policy、receipt/fact与preflight闭包收入Function core，不新增能力或解冻008/M2。

- **Surface：** `core/domain/prompt-intent-receipt.ts`、14个`core/application/run-product-function-prompt*`与`core/ports/run-prompt-dependencies.ts`；9个new method-specific generic Port加017 inspect Port；9个new method允许`Result | PromiseLike<Result>`，inspect保持017已冻结Promise返回；core index exact named投影，无public/package新增。
- **行为：** builder fence/once、body write→record、recover read-only、compile/parse/resolve、policy、receipt/fact digest、package/preflight顺序、stage/idempotency/restart与dispatch=0逐字不变。Port保持receiver、payload、调用次数、fulfilled value与同步throw/Promise reject映射。package先验证caller operation，invalid时inspect/assemble=0；只有inspect返回attempt invalid时才不前移assemble并保留assemble error优先。
- **校验：** 8 owner/22 ref site消费Kernel checked decoder/encoder；合法caller无需原始frozen并投影fresh frozen，invalid按site既有Function/reconcile/model错误且失败点后新调用=0；canonical bytes/digest不变。
- **Mock / 消费方：** 2 production/3 edges与90 tests/424同刀换向；14份prompt测试可补sync/Promise、shared hostile-ref 22-site、package三分支与Domain byte-parity证据，prepared-attempt/run测试只换import；三份Function topology truth更新，foreign owner focused复核；prepared-attempt/runtime不改。
- **版本：** topology/internal generic=`1`；fixture/wire/digest/public/API/capability不变。旧路径/shim、万能Port、第二decoder、foreign implementation边或调用顺序/错误优先级漂移为breaking。

### CTR-ITEM-05-176 Function prepared-attempt module-core topology

`WO-ITEM-05-019`把accepted prepared-attempt的75个Application与Model/Session依赖边收入Function core，不新增能力或解冻008/010/012/M2。

- **Surface：** `core/application/run-product-function-prepared-attempt-*.ts` exact 75、`core/ports/run-prepared-attempt-dependencies.ts`与core index exact named投影；24 new method-specific generic Port加12个017/018 reused method，无public/package新增。
- **行为：** Session八个record保持Promise-only，Model十六个method保持sync/PromiseLike；own callable、receiver、frozen payload、count、fulfilled identity、coded/uncoded error、status-error、不可达execute逐字不变。prepared-attempt的persist/inspect/cache、route/auth/header/profile、cancel/fail、restart/reconcile顺序不变。
- **校验：** 20 owner/45 ref site消费Kernel checked decoder；合法unfrozen caller投影fresh frozen；caller、mutation result、inspect result与route-profile ref按原失败位置/调用数fail closed，profile仍绑定routeKey/revision=1。
- **Mock / 消费方：** 1 production/1 edge与76 tests/357基线同刀换向；prepared topology新增并更新Function/prepare/prompt truth；run shell只改prepared-read import。
- **版本：** topology/internal generic=`1`；fixture/wire/digest/public/API/capability不变。旧path/shim、万能Port、第二decoder、foreign implementation边、execute激活或状态/错误顺序漂移为breaking。

### CTR-ITEM-05-177 Function run shell module-core topology

- **Surface：** `run-function`、`run-product-function-begin/fence`、`function-run`与`run-function` Port归Function core；四个Promise-only method-specific dependency Port与既有inspect seam；core index exact named projection。无public/package export。
- **边界：** run先验证caller与execute snapshot refs、read durable execute intent、再一次Model network execute；begin/fence保持Session mutation-first，再验证returned committed refs并inspect；release保持Session owner校验caller raw ref。
- **错误：** dependency invalid保持`RUNTIME_OPTIONS_INVALID`或`FUNCTION_NOT_EXECUTABLE`的既有factory差异；caller invalid零副作用，foreign mutation/execute后ref或response invalid进入`RECONCILIATION_REQUIRED`且不自动重放。
- **Retirement：** CTR-017单元素classifier source/test/fixture退役；三字面集合与definition validation继续由ProductFunction compiler拥有，F-02与WO-010产品范围不变。
- **Breaking：** 旧path/shim、万能Port、第二decoder、foreign Application/Admin deep import、同步成功扩约、classifier复活，或改变lease/stage/digest/timeout/error/call order/public/API。

### CTR-ITEM-05-178 — M2 Product Function production source

source-internal surface目标仍为`createM2ProductFunctionSourceV1`、`M2ProductFunctionSourceV1`、`M2ProductFunctionRunInputV1<TInput>`、`M2ProductFunctionTerminalV1<TOutput>`、`M2ProductFunctionEvidenceV1`及failure/stage terminal family；不新增package/public export。caller required keys恰为`schemaVersion,sessionRef,functionRef,modelOperationId,modelAttemptId,input,idempotencyKey`，只有`signal` optional；caller不提交deadline/fingerprint、Model projection、foreign refs/receipts、Port、Host或secret。revision 3只冻结Function-owned半边；failure union、partial/full evidence、factory的Model method set等待foreign seams后由revision 4冻结。

Function在Model前exact读取Function与input/output Contract revision、用owner compiler重编译并核对snapshot fingerprints、验证input并冻结PromptBuilder/Validator lease；attachment lease的真实producer是accepted两个Function lifecycle factory，021不直连registry。Function definition直接提供selection、structured mode、四个Function timeouts与`maxOutputTokens/maxCostMicros`预算；revision 4由Function owner从该validated definition派生固定Model capability profile和`connect=idle=total=modelTotalMs`，不要求03-037扩Definition。accepted Session `inspectResultResource`继续是唯一Resource read seam；accepted Session source没有Function-specific settle/cancel/fail seam，durable Operation/Attempt唯一归Model。Function不得创建第二个无法终结的Operation，也不得以CTR-177旧`modelNetwork.execute` shell冒充M2。

`completed`目标shape与typed-value gate不变。revision 4必须分别投影03-037 resolution-bearing full context、final `terminal_without_context`、retryable `retry_required_without_context`与resolution reconciliation；后三者均无resolution context且Validator=0，不能把context改optional。retry-required不得重跑builder，caller只有提供fresh modelAttemptId并经Model owner接受successor后才可继续；exact Function terminal/retry surface仍待actual preflight冻结。

future Model execute至多一次。037 Operation terminal proof只含legacy DTO可见kind/code/cause/reason/terminalResult/result+usage refs/digests与resolution binding，不含stored terminalFingerprint、retryEligible或final，也不从hidden Operation state注入flags；terminal kind本身证明Operation terminal。首次Model调用04 final fail仍传false/true，但fresh proof不重证hidden flags；retryable nonterminal `true/false`只从inspect projection读取。builder failed/invalid分别以distinct Model code走04 final `failAttemptPreparation`并写causeRef，禁止settle；cancel/timeout继续distinct reasonCode。safeRetry tuple由Model计算，04只投影inputs并绑定new command。038 ordinary absent含并发freeze未可见始终走current resolve/freeze，只有historical absent无fallback。

021保持`incomplete/blocked`。06-018与04-034 revision 4 Contract review均=`ACCEPT 0/0/0`且`ready/ready`但未实现；03 corrections尚未accepted。revision 4 projection/budget与01-026边界不变。

当前M2 failure union仍未冻结。revision 4至少逐行冻结Prompt/Validator lifecycle与invocation、四类generic abandon、resolution-bearing context、final `terminal_without_context`、retryable `retry_required_without_context`及resolution reconciliation的first/restart mapping、issueRefs、evidence、receipt preimage、Validator与038 calls。retry-required行必须证明same attempt不调builder/resolve、fresh attemptId才进入Model successor；final/null-proof与unknown也不得调038。五窗口、64上限与retry concurrency一起证明builder≤1、binding前dispatch=0。foreign owners accepted后仍须021 actual preflight与fresh A review才可`ready/ready`；05-022、8-file future allowlist、public/composition unavailable与01-026唯一activation owner不变。

### CTR-ITEM-05-179 — Function core direct-strict baseline correction

`WO-ITEM-05-022` revision 11唯一拥有A级baseline strict与安全/Contract correction：真实consumer `secure-record-commit-service.ts → function/public/compiled-schema-validation.ts → function/core/index.ts`保持不变；29项diagnostics实际落在10个existing Function Domain/Application source。合法输入的success/error、状态、bytes/digest/preimage、dependency receiver/payload/count、public/package/API与core runtime exports逐字不变；core export set唯一允许的变化是新增`RunPreparedAttemptProviderWireRequestValidationResultV1`与`RunPreparedAttemptProviderWireRequestValidationDependencyPort`两个internal named type projection。不得把本切片泛称完全behavior-preserving。

唯一允许的非法输入行为变化是：prepare ready outcome的top-level与binding wrapper逐字段closed own-data validate。现有compiler消费编译前top-level session/operation/attempt refs与entries，故revision 11在同一`prepare-binding-compile.ts` owner新增`verifyCompiledProductFunctionPreparationBindingV1`，closed接纳compiled BindingV1 exact 22 required + optional `outputSemanticValidator`；它只用fail-safe own-data descriptor从`inputResource`提取三项ref补回compiler输入，把`functionResources/contractResources`映射为`functionEntries/contractEntries`并恰复用existing compiler一次，ref grammar/relationship仍由compiler chain唯一验证。`commandFingerprint`须为canonical digest，`functionResources`须是匹配Function ref/fingerprint的exact 1-tuple，`contractResources`须按existing `(ref.id,ref.revision)`升序匹配两组Contract ref/fingerprint的exact 2-tuple，而非固定input/output角色顺序；三项只作完整性证据，不投影到`PreparedProductFunctionRunV1`。Application raw object只交verifier一次，不维护第二份Binding key decoder，只在typed owner result上绑定outer digest/prepared claims及ExactRef关系。handle的Operation/Attempt取inspect live refs；nested input-resource refs是write-time snapshot，只比较kind+id且允许revision不同，ID drift才reconcile。unknown/symbol/accessor/throwing或descriptor-violating Proxy/foreign ref稳定`RECONCILIATION_REQUIRED / never / reconcile`且mutation/后继为0。prepared-attempt seize继续经Function core generic窄Result/Port与Function adapter唯一消费Model owner既有`validateProviderWireRequest`返回的owned typed wire request。Result success exact=`{status:"ok",value:Value,bodyDigest:\`sha256:${string}\`}`、error exact=`{status:"error"}`，Port exact sync method=`validate(input:unknown):Result<Value>`；seize factory exact required keys=`operation,intentProfilePrepare,providerWireRequestValidation`并捕获validate+original receiver。Seize value以`Omit<PeekValue,"request">`后写入同一generic validated value，Function core不得跨域import Model、adapter/core不得第二次解析request内部字段或cast，并强制`adapterResult.bodyDigest === foreign result.requestBodyDigest === durable peek.requestBodyDigest`；`null/{}`、accessor、throwing/revoked/descriptor-violating Proxy、unknown或任一digest drift稳定同一reconciliation，providerEffect/execute/network为0。tiny adapter只允许WO冻结的exact四语句AST，optional chain、generic function/call、import attributes/ImportType/dynamic dependency均拒绝。prepare-core拒绝SharedArrayBuffer-backed bytes与spoofed cross-shape为`FUNCTION_PREPARE_INPUT_INVALID`并复制ordinary ArrayBuffer bytes。可观察行为等同plain data的transparent Proxy无法由JavaScript可靠识别，按owner validator/真实view结果处理，不虚构Proxy身份安全门。禁止另建foreign decoder或未由既有owner保证的seam。

禁止public→Application deep import、Function core跨域import Model、`@ts-ignore/@ts-expect-error`、关闭strict、`skipLibCheck true`、任何`any`、`as unknown as`、裸`as PreparedProductFunctionRunV1`或改变合法测试期望。`prepare-binding-compile.ts`进入allowlist后，其existing double cast必须改为typed explicit BindingV1 projection且runtime/freeze/error不变。core index只允许新增上述compiled-binding verifier runtime及Result/Port两个internal named type projection；Function topology test只允许登记adapter、补foreign-core漏判、核对三个new core projections并运行WO冻结的canonical+mutant AST/strict matrix，不放宽边界。exact 14 source+14 test allowlist（29项diagnostic仍只在其中10个existing source）、29项code/file分类、adversarial/focused/full/direct-strict/static/API/docs/forbidden/AST import/allowlist外diff命令与fresh A级 review门只由022自包含冻结。revision 11 Contract review=`ACCEPT 0/0/0`；首轮implementation review的byte-brand P1已关闭，fresh re-review=`ACCEPT 0/0/0`，现为`ready/done/accepted`。27-013与021 strict门已关闭，GOAL/roadmap/ITEM-27由协调者同步。

### CTR-ITEM-05-180 — Output Contract schema owner use case

Revision 2固定Function core internal surface为`createOutputContractSchemaResolverV1`、`OutputContractSchemaResolverV1`、`OutputContractSchemaResolutionInputV1`、`OutputContractSchemaResolutionV1`、`OutputContractSchemaResolutionErrorV1`与closed error code type；唯一production source是`packages/sdk/src/function/core/application/resolve-output-contract-schema.ts`，只经`function/core/index.ts`做internal named projection，不进入`function/public`、package exports或API Report。

Trusted composition authority唯一负责actual service provenance。Factory runtime input own-data keys恰为`schemaVersion,contracts`且`schemaVersion=1`；`contracts`自身own-data keys恰为`create,update,delete,get,list`且五项均为function。该closed结构检查只证明accepted service shape，不声称能从JavaScript结构证明actual identity。factory捕获direct own-data`contracts.get`与original receiver，不接受get-only service、compiler/repository/reader injection，也不在运行时调用其余四方法。resolve input exact为`{schemaVersion:1,outputContract:ExactRef<"contract">}`；每次调用以Kernel checked ExactRef owner形成fresh frozen ref，随后通过captured receiver恰调用一次accepted `get(outputContract)`，不读latest、不重试、不缓存。

本use case依赖accepted get的typed detached snapshot与coded/unknown throw Contract，不复制Admin snapshot/error closed decoder，也不对dependency返回的任意foreign object重新发明shape。get success后只核对same exact ref、active state、`definition.direction === "output"`及compiler output与snapshot Contract id/schema/limits/definition fingerprints relation。方向gate通过后，resolver source自身direct调用`compileContractDefinitionV1(snapshot.definition)`恰一次；direction mismatch时resolver direct invocation=`0`。accepted Admin get内部可为自身验证调用同一个compiler，因此`unique compiler`只指Function Domain唯一implementation owner，不表示whole-chain invocation总数为1。结果fresh frozen own-data keys恰为`schemaVersion,outputContract,compiledSchema,schemaFingerprint,definitionFingerprint`，不返回definition/limits/raw snapshot。

`OutputContractSchemaResolutionErrorV1`是code/recovery不可非法组合的四分支discriminated union，所有分支`retry="never"`：`OUTPUT_CONTRACT_RESOLVER_INVALID`只能配`recompose_runtime`；`OUTPUT_CONTRACT_INPUT_INVALID`只能配`fix_input`；accepted get的`CONTRACT_NOT_FOUND|CONTRACT_REVISION_CONFLICT`映射`OUTPUT_CONTRACT_STALE`且只能配`refresh_ref`；accepted dependency unknown throw、input direction、compile failure或same-ref/active/fingerprint relation drift映射`OUTPUT_CONTRACT_RELATION_MISMATCH`且只能配`reconcile`。error own enumerable keys只含`code,retry,recovery`，无raw definition/schema/cause/stack/absolute path；失败无partial result或第二get。

本WO自身的topology证据只覆盖new Function source singleton SCC、Function core→Model=`0`、05-022 source/test unchanged与public/API零投影；03-029 revision 27仍保留当前production环，不能由023宣称全production SCC=`0`。直接后继03-029 revision 28必须让Model schema adapter对Function module的static value/type import、export-from、`importType`与dynamic import全部为0：Model本地只定义接收`unknown`的一方法object结构，closed校验并捕获`resolve`+original receiver。01-026 composition构造actual Function resolver，再以object注入Model factory；建议exact key=`outputContractSchemas`，最终由03-029 revision 28冻结。Model exact调用一次后按值投影既有五键M2 result；stale/error映射、public/状态机/DTO、05-022 wire adapter与Function API均不变。full production SCC=`0`、Model get/compiler/schema reader=`0`只由03-029 rev28实现与验收。

Revision 3不改变上述runtime Contract，只纠正验收命令的证据边界。通用类型逃逸禁令扫描exact four allowlist；production dependency/import、second validator/compiler与injection禁令只扫描new Function production source及`function/core/index.ts`。`function-core-boundary.test.ts`保留05-022 accepted wire predicate与mutant fixture字面量，并以AST/graph证明parsed imports、new source singleton、Function core→Model=`0`、public零投影和05-022 unchanged。fresh scoped A级implementation review=`ACCEPT 0/0/0`，focused/05-022 regression/ITEM-05 full=`19/209/1842`均通过；当前Contract为`ready/done/accepted`，只向03-029 revision 28交付internal object seam。

### CTR-ITEM-05-181 public Function catalog create leftover-pin（024）

- **Surface：** 无新 package specifier。`runtime.functions` 仍是 Runtime unknown facade。`M2ProductFunctionSourceV1` 增加 `create`。不进入新 public barrel。
- **输入 / 输出：** `create` own enumerable keys 恰好 `definition,idempotencyKey`（Admin `CREATE_KEYS`）。`definition` 交给既有 `compileProductFunctionDefinitionV1`。success 返回 Admin snapshot，含 `ref: ExactRef<"product-function">`。`run` 输入输出不变。
- **稳定错误：** `create` 抛 006 Admin 错误，不返回 `{ kind: "failed" }`。形状/definition 非法=`FUNCTION_INVALID`。同 key 冲突=`IDEMPOTENCY_CONFLICT`。get-only catalog 上 `create()`=`FUNCTION_INVALID` 零写。未 create 的 `run` 仍返回 `FUNCTION_NOT_FOUND`。source factory 构造时不得调用 Admin。
- **Mock / 消费方：** focused factory；01-026 composition 经 public `functions.create` 再 `run`。01-109 WebView。内部 repository.create 不能关闭本条。
- **版本：** `1`。解冻 007 整页、新建 `007-PUBLIC`、静默 seed `catalog.get` 为 breaking。

### CTR-ITEM-05-182 public Contract catalog create leftover-pin（025）

- **Surface：** 无新 package specifier，无新 Runtime 键。`M2ProductFunctionSourceV1` 增加 `createContract`。`create` / `run` 不变。
- **输入 / 输出：** `createContract` own enumerable keys 恰好 `definition,idempotencyKey`。`definition` 交给既有 `compileContractDefinitionV1`。success 返回 Admin snapshot，含 `ref: ExactRef<"contract">`。
- **稳定错误：** `createContract` 抛 006 Contract Admin 错误，不返回 `{ kind: "failed" }`。形状/definition 非法=`CONTRACT_INVALID`。同 key 冲突=`IDEMPOTENCY_CONFLICT`。get-only catalog 上 `createContract()`=`CONTRACT_INVALID` 零写。未 createContract 的 `run` 仍返回 `CONTRACT_NOT_FOUND`。source factory 构造时不得调用 Admin。
- **Mock / 消费方：** focused factory；01-026 composition 经 public `create` + `createContract` 再 `run`。01-109 WebView。内部 repository.create 不能关闭本条。
- **版本：** `1`。解冻 007 整页、新建 `007-PUBLIC`、新增 `runtime.contracts` 键、静默 seed contracts 为 breaking。

### CTR-ITEM-05-183 PromptBuilder lifecycle leftover-pin（026）

- **Surface：** 无新 package specifier、无新 Runtime 键。composition `promptBuilders` 注入 accepted `createPromptBuilderAttachmentLifecycleV1`。
- **输入 / 输出：** 未 attach 的 `functions.run`（空 catalog 与 seed）=`kind=failed` `PROMPT_BUILDER_MISSING`。不得 `PROMPT_BUILDER_THREW`。`model.prepare`=0。`runtime.model.prepare`/`start` 空 catalog 仍 `AMBIGUOUS`/`STALE`。
- **稳定错误：** 不新增码。`PROMPT_BUILDER_THREW` 仍只表示 builder 被调用后 throw。空 catalog `functions.run` 不再是 `MODEL_REF_STALE`。
- **Mock / 消费方：** shipped `createRuntime` compose；01-109 WebView。裸 registry Port 不能关闭本条。Host/Provider smoke 默认 `not_run`。
- **版本：** `2`。composition 继续把裸 registry Port 交给 Function source 为 breaking。

### CTR-ITEM-05-184 public attachPromptBuilder leftover-pin（027）

- **Surface：** 无新 package specifier、无新 Runtime 键。`M2ProductFunctionSourceV1` 增加 `attachPromptBuilder`。
- **输入 / 输出：** own enumerable keys 恰好 `{functionRef,descriptor,builder}`。success 返回 lifecycle receipt。随后 `run` 不得 `PROMPT_BUILDER_MISSING`。
- **稳定错误：** 抛 lifecycle 错，不返回 `{kind:failed}`。畸形=`FUNCTION_INVALID`。缺 attach 方法=`FUNCTION_NOT_EXECUTABLE`。未 attach 的 `run` 仍 `PROMPT_BUILDER_MISSING`。
- **Mock / 消费方：** focused source + shipped `createRuntime` compose；01-109 WebView。内部 lifecycle.attach 不能关闭本条。Host/Provider smoke 默认 `not_run`。
- **版本：** `1`。解冻 007 整页、新建 `007-PUBLIC`、静默默认 builder 为 breaking。
