# ITEM-05 Contract Product Function Contracts

Contract version：`1.0.0-rc.1`；Contract schema dialect `prologue-json-schema-2020-12@1`；invocation protocol `1`。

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

export interface ExecutableAttachmentDescriptor {
  readonly key: string;
  readonly version: string;
  readonly fingerprint: string;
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

export interface ContractDefinition {
  readonly contractId: string;
  readonly direction: "input" | "output";
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schema: Readonly<{ readonly [keyword: string]: CanonicalJson }>;
  readonly semanticValidator?: ExecutableAttachmentDescriptor;
  readonly limits: Readonly<{
    maxSchemaBytes: number;
    maxDepth: number;
    maxProperties: number;
    maxIssues: number;
  }>;
}

export interface ContractSnapshot<T> {
  readonly ref: ExactRef<"contract">;
  readonly definition: ContractDefinition;
  readonly schemaFingerprint: string;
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
  readonly descriptor: ExecutableAttachmentDescriptor;
  readonly validator: SemanticValidator<unknown, T>;
}

export interface AttachmentReceipt {
  readonly definitionRef: ExactRef<"contract"> | ExactRef<"product-function">;
  readonly descriptor: ExecutableAttachmentDescriptor;
  readonly attachedAtRuntimeInstanceId: string;
  readonly receiptDigest: string;
}

export interface ValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly severity: "error" | "warning";
}
```

```ts
export type ProductFunctionResultPolicy =
  | Readonly<{ kind: "inline_bounded"; maxEncodedBytes: number }>
  | Readonly<{ kind: "resource"; mediaType: string; maxBytes: number }>;

export interface ProductFunctionDefinition {
  readonly functionId: string;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly promptBuilder: ExecutableAttachmentDescriptor;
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
  readonly descriptor: ExecutableAttachmentDescriptor;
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

`ProductFunctionDefinition` 必须含：exact input/output Contract refs、exact PromptBuilder attachment descriptor、model resolution policy（exact model 或 purpose+requirements）、`StructuredMode`、timeouts、budget、`resultPolicy`。`resultPolicy` closed union：

- `{ kind: "inline_bounded", maxEncodedBytes }`，其中 `maxEncodedBytes ∈ [1, 65536]`；
- `{ kind: "resource", mediaType, maxBytes }`，其中 `maxBytes ∈ [1, 2147483648]`。

`ProductFunctionResult<T>` 总含 exact function/input/output/model/operation/attempt refs、usage refs 与 validation receipt；只有 inline policy 且 encoded size 在限额内才含 `value: T`，resource policy 只含 `resourceRef` 和 bounded typed summary。

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-05-001 | Contract Admin/schema validation | typed schema、semantic descriptor、key/CAS；CRUD exact methods；snapshot/fingerprint/page/receipt | `CONTRACT_INVALID`、`CONTRACT_NOT_FOUND`、`CONTRACT_REVISION_CONFLICT`、`CONTRACT_IN_USE` | memory registry；Function/Agent/App | schema dialect 1；breaking schema=new revision |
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

`ContractFunctionError.code`、definition state、result kind、typed command action/schemaVersion、structured mode、schema dialect 与 invocation protocol 是 closed discriminant；新增成员为 additive minor，改变 validation order/retry linkage/attachment semantics 是 breaking review。
