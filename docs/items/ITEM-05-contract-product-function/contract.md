# ITEM-05 Contract Product Function Contracts

Contract version：`1.0.0-rc.2`；Contract schema dialect `prologue-json-schema-2020-12@1`；invocation protocol `1`。

## Exact public 与 attachment types

```ts
export interface ContractApi {
  create<T>(input: ContractCreateInput<T>): Promise<ContractSnapshot<T>>;
  update<T>(input: ContractUpdateInput<T>): Promise<ContractSnapshot<T>>;
  delete(input: ContractDeleteInput): Promise<DefinitionMutationReceipt<"contract">>;
  get<T>(ref: ExactRef<"contract">): Promise<ContractSnapshot<T>>;
  list(input: ContractListInput): Promise<StablePage<ContractSnapshot<unknown>>>;
  attachValidator<T>(input: ValidatorAttachmentInput<T>): Promise<AttachmentReceipt>;
}

export interface PromptBuilder<TInput> {
  build(input: Readonly<{
    functionSnapshot: ProductFunctionSnapshot;
    value: Readonly<TInput>;
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    modelResolution: ModelResolutionReceipt;
  }>): Promise<Readonly<{
    messages: readonly CanonicalModelMessage[];
    resourceRefs: readonly ExactRef<"result-resource">[];
  }>>;
}

export interface ProductFunctionApi {
  create<TInput, TOutput>(input: ProductFunctionCreateInput): Promise<ProductFunctionSnapshot>;
  update(input: ProductFunctionUpdateInput): Promise<ProductFunctionSnapshot>;
  delete(input: ProductFunctionDeleteInput): Promise<DefinitionMutationReceipt<"product-function">>;
  get(ref: ExactRef<"product-function">): Promise<ProductFunctionSnapshot>;
  list(input: ProductFunctionListInput): Promise<StablePage<ProductFunctionSnapshot>>;
  attachPromptBuilder<TInput>(input: PromptBuilderAttachmentInput<TInput>): Promise<AttachmentReceipt>;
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

export interface ProductFunctionExecutableDescriptor {
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}

export interface ContractSemanticValidatorDescriptor {
  readonly kind: "product_function_v1" | "output_only_v1";
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}

export interface DefinitionMutationReceipt<K extends "contract" | "product-function"> {
  readonly ref: ExactRef<K>;
  readonly commandFingerprint: string;
  readonly changedFieldsDigest: string;
  readonly state: "active" | "tombstoned";
  readonly idempotencyReplay: boolean;
}

export declare const contractType: unique symbol;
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
  readonly direction: "input" | "output";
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
  readonly state: "active" | "tombstoned";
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

export interface SemanticValidator<TInput, TOutput> {
  validate(input: Readonly<{
    output: Readonly<TOutput>;
    input: Readonly<TInput>;
    context: Readonly<{
      functionRef: ExactRef<"product-function">;
      operationRef: ExactRef<"operation">;
      modelResolution: ModelResolutionReceipt;
    }>;
  }>): Promise<readonly ValidationIssue[]>;
}

export interface ValidatorAttachmentInput<T> {
  readonly contractRef: ExactRef<"contract">;
  readonly descriptor: ContractSemanticValidatorDescriptor;
  readonly validator: SemanticValidator<unknown, T>;
}

export interface AttachmentReceipt {
  readonly definitionRef: ExactRef<"contract"> | ExactRef<"product-function">;
  readonly descriptor: ContractSemanticValidatorDescriptor | ProductFunctionExecutableDescriptor;
  readonly attachedAtRuntimeInstanceId: string;
  readonly receiptDigest: string;
}

export interface ValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly severity: "error" | "warning";
}
```

## Contract schema dialect 1

`JsonSchema` 的唯一 declaration owner 是 ITEM-05 的
`packages/sdk/src/function/domain/contract.ts`。ITEM-03/14/20/21/27 只做 type-only
consumer，不重声明 alias、不另起 schema canonicalizer/fingerprint 或在 Provider/Tool
adapter 内解释第二套 dialect。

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

Canonical JSON 只接受 `null|boolean|string|finite number|array|ordinary plain object`。
string/key 必须是 well-formed Unicode；number 非 `-0`、绝对值不大于
`Number.MAX_SAFE_INTEGER`。object key 递归用 JS UTF-16 code-unit comparator
`a < b ? -1 : a > b ? 1 : 0` 升序，array 保留合同顺序，primitive/string
使用 ECMAScript `JSON.stringify` lexical/escaping。输出无 whitespace、BOM、newline；禁止
locale/insertion order、`toJSON`、getter、`undefined`、non-finite、bigint、symbol、cycle。

`FRAME(x)` 为 4-byte unsigned big-endian byte length 后接 exact bytes。所有 SHA-256
只调用 ITEM-02 accepted `packages/sdk/src/kernel/sha256.ts#sha256Digest`，输出
lowercase `sha256:<64 hex>`：

```text
schemaCanonicalBytes = UTF8(schemaCanonicalJson)

schemaFingerprint = SHA256(
  UTF8("prologue-json-schema-2020-12-v1\0")
  || FRAME(UTF8("prologue-json-schema-2020-12@1"))
  || FRAME(schemaCanonicalBytes)
)

limitsCanonicalBytes = UTF8(canonicalJson(limits))
limitsFingerprint = SHA256(
  UTF8("prologue-contract-limits-v1\0")
  || FRAME(limitsCanonicalBytes)
)

definitionCanonicalJson = canonicalJson({
  contractId,
  direction,
  limits,
  schema,
  schemaDialect,
  semanticValidator: semanticValidator ?? null
})
definitionFingerprint = SHA256(
  UTF8("prologue-contract-definition-v1\0")
  || FRAME(UTF8(definitionCanonicalJson))
)
```

返回的 definition/schema/metrics 是 detached recursive frozen data；canonical JSON 是 immutable
string。Compiler 不返回可被 caller 修改后当成 durable truth 的 shared byte buffer。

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
  readonly state: "active" | "tombstoned";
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

export interface PromptBuilderAttachmentInput<TInput> {
  readonly functionRef: ExactRef<"product-function">;
  readonly descriptor: ProductFunctionExecutableDescriptor;
  readonly builder: PromptBuilder<TInput>;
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
    | "CONTRACT_INVALID" | "CONTRACT_NOT_FOUND" | "CONTRACT_REVISION_CONFLICT"
    | "CONTRACT_IN_USE" | "VALIDATOR_MISSING" | "VALIDATOR_FINGERPRINT_MISMATCH"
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
  readonly recovery: "fix_input" | "refresh_ref" | "reattach" | "retry_as_new" | "reconcile" | "contract_review";
  readonly functionRef?: ExactRef<"product-function">;
  readonly contractRef?: ExactRef<"contract">;
  readonly operationRef?: ExactRef<"operation">;
  readonly issueRefs?: readonly Readonly<{ code: string; path: string }>[];
  readonly causeRef?: string;
}
```

Owner 由 Runtime 派生。所有 create/update/delete/prepare/run/retry inputs 带 idempotency key；update/delete 带 expectedRevision。

## Definition 与 result policy

`ContractDefinition` 在进入任何 Admin write 前必须经
`compileContractDefinitionV1(unknown)`。该 compiler 是 synchronous pure domain function，
仅产出 detached immutable definition、canonical JSON、schema/limits/definition fingerprints
与 metrics；WO-ITEM-05-002 唯一拥有 instance JSON syntax/schema validation，
WO-ITEM-05-004 唯一拥有 Contract Admin/CAS/persistence 编排。

`ProductFunctionDefinition` 必须含：exact input/output Contract refs、exact PromptBuilder attachment descriptor、model resolution policy（exact model 或 purpose+requirements）、`StructuredMode`、timeouts、budget、`resultPolicy`。`resultPolicy` closed union：

- `{ kind: "inline_bounded", maxEncodedBytes }`，其中 `maxEncodedBytes ∈ [1, 65536]`；
- `{ kind: "resource", mediaType, maxBytes }`，其中 `maxBytes ∈ [1, 2147483648]`。

`ProductFunctionResult<T>` 总含 exact function/input/output/model/operation/attempt refs、usage refs 与 validation receipt；只有 inline policy 且 encoded size 在限额内才含 `value: T`，resource policy 只含 `resourceRef` 和 bounded typed summary。

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-05-001 | Contract schema compiler 及后续 Contract Admin | unknown closed definition → detached compiled definition/schema、canonical JSON、metrics 与 exact schema/limits/definition fingerprints；WO-004 再提供 key/CAS CRUD snapshot/page/receipt | compiler 只抛 `CONTRACT_INVALID` + one stable issue；Admin 后续映射 `CONTRACT_NOT_FOUND`、`CONTRACT_REVISION_CONFLICT`、`CONTRACT_IN_USE` | independent canonical/hash oracle；WO-002/004/006 及 ITEM-03/14/20/21/27 | dialect `prologue-json-schema-2020-12@1`；keyword/limit/counting/preimage 变更均为 breaking review |
| CTR-ITEM-05-002 | Validator attachment | exact Contract ref + key/version/fingerprint + `validate(output,input,context)` callback；process-local receipt | `VALIDATOR_MISSING`、`VALIDATOR_FINGERPRINT_MISMATCH`、`VALIDATOR_DUPLICATE`、`VALIDATOR_THREW`、`VALIDATOR_TIMEOUT` | scripted validator；Runtime/runner | attachment protocol 1；callback never persisted |
| CTR-ITEM-05-003 | PromptBuilder attachment | exact Function ref + key/version/fingerprint + typed builder；process-local receipt | `PROMPT_BUILDER_MISSING`、`PROMPT_BUILDER_FINGERPRINT_MISMATCH`、`PROMPT_BUILDER_DUPLICATE`、`PROMPT_BUILDER_THREW`、`PROMPT_BUILDER_TIMEOUT`、`PROMPT_OUTPUT_INVALID` | scripted builder；composition/runner | attachment protocol 1；callback never persisted |
| CTR-ITEM-05-004 | Product Function Admin | exact contracts/model policy/builder descriptor/limits/result policy + key/CAS；snapshot/page/receipt | `FUNCTION_INVALID`、`FUNCTION_NOT_FOUND`、`FUNCTION_REVISION_CONFLICT`、`FUNCTION_IN_USE` | memory Admin；App composition | function schema 1；exact refs |
| CTR-ITEM-05-005 | prepare/run | prepare typed input/session/function/key；run exact prepared Operation/key；OperationHandle/result refs | `FUNCTION_INPUT_INVALID`、`FUNCTION_NOT_EXECUTABLE`、`MODEL_RESOLUTION_FAILED`、`FUNCTION_OUTPUT_INVALID`、`FUNCTION_CANCELLED`、`FUNCTION_TIMEOUT`、`RECONCILIATION_REQUIRED` | builder/provider/validator harness；four consumers | invocation protocol 1；output type locks Contract revision |
| CTR-ITEM-05-006 | replay/retry | replay terminal exact Operation；retry failed/cancelled Operation + new key + allowed overrides；typed result 或 new prepared linked Operation | `OPERATION_NOT_TERMINAL`、`RETRY_NOT_SAFE`、`FUNCTION_REVISION_UNAVAILABLE`、`ATTACHMENT_MISSING` | operation fixture；App recovery/ITEM-30 | reuses ITEM-04 schema/linkage |
| CTR-ITEM-05-007 | deterministic harness | typed definition, attachments, scripted provider/clock/fault schedule；machine receipt by CTR/BEH | `HARNESS_INPUT_INVALID`、`CONTRACT_MISMATCH`、`UNSCRIPTED_PROVIDER_CALL` | shared test surface；clean consumers | harness protocol 1 |
| CTR-ITEM-05-008 | typed finite command port | closed `prepare/run/replay/retry` union，schemaVersion/commandId + exact typed payload；delegates the same ProductFunction application service | `FUNCTION_COMMAND_INVALID`、`FUNCTION_COMMAND_UNSUPPORTED_VERSION` plus delegated stable error | command fixture；native shell adapters/ITEM-30 | command envelope 1；no Agent TaskCommand/UI DTO |
| CTR-ITEM-05-009 | explicit fallback retry extension（P1） | terminal retryable Function Operation + CTR-ITEM-03-008 confirmation + new operation/key → prepared linked Operation；optional schema-v2 `retry_with_fallback` command | `RETRY_NOT_SAFE`、`MODEL_FALLBACK_CANDIDATE_STALE`、`MODEL_FALLBACK_NOT_AUTHORIZED`、`FUNCTION_COMMAND_UNSUPPORTED_VERSION` | changing catalog/function fixture；App/Agent recovery | extension schema 1 / command 2；P1；P0 API/command无依赖 |
| CTR-ITEM-05-010 | Agent / ProductFunction shared Session-Resource conformance（P1） | same Runtime-derived owner + exact Session，Agent turn invokes ProductFunction public facade；returns one ITEM-04 Operation/Attempt/ResultResource lineage consumed by Agent result | `FUNCTION_SESSION_MISMATCH`、`FUNCTION_RESOURCE_SCOPE_DENIED`、`FUNCTION_OPERATION_OWNER_VIOLATION` | shared repository writer probe；Agent/F-04/AC consumer | conformance 1；无第二 facade/repository；P1 |

## Invocation algorithm 与 limits

1. `prepare` resolves exact Function/Contract/attachments/model, validates input, freezes fingerprints, and calls ITEM-04 prepare。Provider call count remains 0。
2. `run` verifies prepared fingerprint and one-shot run key, calls PromptBuilder (deadline max 30s), validates canonical messages, then delegates to ITEM-03 ModelCall using the same ITEM-04 Operation context。
3. Provider output goes syntax→schema→`validator(output,input,context)`；issue list stable sort and max 100 issues，each path max 256 chars。
4. Result and terminal event commit through ITEM-04；large/raw invalid output only via controlled ResultResource ref。
5. terminal replay has zero callback/provider/effect calls。retry creates a new Operation via CTR-ITEM-04-008 and re-resolves only fields explicitly allowed by Function policy；old Operation remains terminal。
6. P0 `commands.dispatch` 只做 schema-v1 version/discriminant validation 和 typed routing；command fingerprint、idempotency、write owner 与直接 methods 完全相同，不建立第二 Operation/Function repository。P0 `retry` 不接受 fallback confirmation。P1 CTR-ITEM-05-009 才消费 CTR-ITEM-03-008，并以独立 API/schema-v2 command替换 model resolution后创建 new Operation。
7. F-04 不创建新的 Agent→Function transport：Agent application service以当前 exact Session调用同一 public ProductFunction facade；Function仍经 ITEM-04唯一创建 Operation/Attempt/ResultResource。Agent只能获得 public handle/result refs，不能取得 Function/Session/Resource repository。

PromptBuilder context has no Runtime, Host, Tool, network, clock, random or repository handle. If an App needs external data, it resolves that in its own application service before `prepare` and passes validated typed input/ref。

NX-DLG-005 draft、NX-DLG-006 split view、status bar 及其 layout/selection state 不成为 ProductFunction definition 或 command。App 可将 draft/view profile 保存为 ITEM-27 typed AppData，并以 ITEM-04 Session snapshot/readonly replay/recovery status 和本 Item typed invocation receipt 恢复界面；UI object 被排除不等于 invocation 持久化/恢复被排除。

Public error/event context contains only exact refs、issue code/path、retry/recovery and causeRef；no input/output/prompt/response/callback stack/secret。

`ContractFunctionError.code`、definition state、result kind、typed command action/schemaVersion、structured mode、schema dialect 与 invocation protocol 是 closed discriminant；新增成员为 additive minor。改变 schema keyword、limit/counting、canonical bytes/preimage、validation order、retry linkage 或 attachment semantics 是 breaking review。
