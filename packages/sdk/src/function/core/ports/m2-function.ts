import type { ClockPort } from "../../../kernel/clock.js";
import type { ExactRef } from "../../../kernel/identity.js";
import type { ContractSemanticValidatorDescriptor } from "../domain/contract.js";
import type { PromptBuilderDescriptorV1 } from "../domain/prompt-builder.js";
import type {
  M2ProductFunctionCapabilityDigestFnV1,
  M2ProductFunctionTerminalV1,
} from "../domain/m2-function.js";
import type { ContractRepositoryPortV1 } from "./contract-repository.js";
import type { ProductFunctionRepositoryPortV1 } from "./function-repository.js";
import type { PromptBuilderUseLeaseV1 } from "./prompt-builder-registry.js";
import type { SemanticValidatorCallableV1 } from "./validator-registry.js";

export type M2ProductFunctionRunInputV1<TInput = unknown> = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly functionRef: ExactRef<"product-function">;
  readonly modelOperationId: string;
  readonly modelAttemptId: string;
  readonly input: TInput;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}>;

export type M2ProductFunctionResultResourceHandleV1 = Readonly<{
  readonly snapshot: Readonly<{
    readonly ref: ExactRef<"result-resource">;
    readonly sessionRef: ExactRef<"session">;
    readonly state: "published";
    readonly kind: string;
    readonly byteLength: number;
    readonly contentDigest: `sha256:${string}`;
    readonly producedByAttemptRef?: ExactRef<"attempt">;
  }>;
  readonly read: (input: Readonly<{
    readonly range?: Readonly<{ readonly offset: number; readonly length: number }>;
    readonly signal?: AbortSignal;
  }>) => AsyncIterableIterator<Uint8Array>;
}>;

export type M2ProductFunctionSessionInspectV1 = Readonly<{
  readonly inspectResultResource: (
    ref: ExactRef<"result-resource">,
  ) => Promise<M2ProductFunctionResultResourceHandleV1>;
}>;

export type M2ProductFunctionModelPortV1 = Readonly<{
  readonly prepare: (input: unknown) => Promise<unknown>;
  readonly resume: (input: unknown) => Promise<unknown>;
  readonly abandon: (input: unknown) => Promise<unknown>;
}>;

export type M2ProductFunctionPromptBuilderPortV1 = Readonly<{
  readonly resolveUseLease: (input: Readonly<{
    readonly functionRef: ExactRef<"product-function">;
    readonly descriptor: PromptBuilderDescriptorV1;
  }>) => PromptBuilderUseLeaseV1;
}>;

export type M2ProductFunctionValidatorLeaseV1 = Readonly<{
  readonly definitionRef: ExactRef<"contract">;
  readonly descriptor: ContractSemanticValidatorDescriptor;
  readonly attachedAtRuntimeInstanceId: string;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly validator: SemanticValidatorCallableV1;
}>;

export type M2ProductFunctionValidatorPortV1 = Readonly<{
  readonly resolveUseLease: (input: Readonly<{
    readonly contractRef: ExactRef<"contract">;
    readonly descriptor: ContractSemanticValidatorDescriptor;
  }>) => M2ProductFunctionValidatorLeaseV1;
}>;

export type M2ProductFunctionFactoryDependenciesV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly functions: Pick<ProductFunctionRepositoryPortV1, "get">;
  readonly contracts: Pick<ContractRepositoryPortV1, "get">;
  readonly promptBuilders: M2ProductFunctionPromptBuilderPortV1;
  readonly validators: M2ProductFunctionValidatorPortV1;
  readonly session: M2ProductFunctionSessionInspectV1;
  readonly model: M2ProductFunctionModelPortV1;
  readonly clock: Pick<ClockPort, "now">;
}>;

export type M2ProductFunctionCapturedDependenciesV1 = Readonly<{
  readonly functionsGet: ProductFunctionRepositoryPortV1["get"];
  readonly functionsReceiver: object;
  readonly contractsGet: ContractRepositoryPortV1["get"];
  readonly contractsReceiver: object;
  readonly resolvePromptBuilderLease: M2ProductFunctionPromptBuilderPortV1["resolveUseLease"];
  readonly promptBuildersReceiver: object;
  readonly resolveValidatorLease: M2ProductFunctionValidatorPortV1["resolveUseLease"];
  readonly validatorsReceiver: object;
  readonly inspectResultResource: M2ProductFunctionSessionInspectV1["inspectResultResource"];
  readonly sessionReceiver: object;
  readonly modelPrepare: M2ProductFunctionModelPortV1["prepare"];
  readonly modelResume: M2ProductFunctionModelPortV1["resume"];
  readonly modelAbandon: M2ProductFunctionModelPortV1["abandon"];
  readonly modelReceiver: object;
  readonly clockNow: ClockPort["now"];
  readonly clockReceiver: object;
  readonly digestCapabilities: M2ProductFunctionCapabilityDigestFnV1;
}>;

export interface M2ProductFunctionSourceV1 {
  run(
    input: M2ProductFunctionRunInputV1 | unknown,
  ): Promise<M2ProductFunctionTerminalV1<unknown>>;
  create(input: unknown): Promise<unknown>;
  createContract(input: unknown): Promise<unknown>;
  attachPromptBuilder(input: unknown): Promise<unknown>;
}

export interface M2ProductFunctionRuntimeV1 {
  run(input: unknown): Promise<M2ProductFunctionTerminalV1<unknown>>;
}
