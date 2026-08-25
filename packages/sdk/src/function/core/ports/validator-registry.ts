import type { ExactRef } from "../../../kernel/identity.js";
import type { ContractSemanticValidatorDescriptor } from "../domain/contract.js";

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
  | "missing"
  | "mismatch"
  | "duplicate"
  | "contract_mismatch";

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
