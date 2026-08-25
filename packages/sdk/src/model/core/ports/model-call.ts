import type { ExactRef } from "../../../kernel/identity.js";
import type { ModelNetworkOpenResultV1 } from "./model-network-host.js";

export type ModelCallDigest = `sha256:${string}`;

export type ModelCallOperationReceiptV1 = Readonly<{
  readonly disposition: "applied" | "replayed" | "no_change";
  readonly committedOperationRef?: ExactRef<"operation">;
  readonly changedAttemptRef?: ExactRef<"attempt">;
}>;

export type ModelCallPrepareOperationInputV1 = Readonly<{
  readonly kind: "model_call";
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly inputFingerprint: ModelCallDigest;
  readonly idempotencyKey: string;
}>;

export type ModelCallPrepareAttemptInputV1 = Readonly<{
  readonly operationRef: ExactRef<"operation">;
  readonly attemptId: string;
  readonly idempotencyKey: string;
}>;

export type ModelCallMarkDispatchedInputV1 = Readonly<{
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly dispatchFingerprint: ModelCallDigest;
  readonly idempotencyKey: string;
}>;

export type ModelCallSettleAttemptInputV1 =
  | Readonly<{
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly outcome: Readonly<{
        readonly kind: "failed";
        readonly errorCode: "MODEL_NETWORK_NOT_DISPATCHED";
        readonly retryEligible: false;
        readonly final: true;
      }>;
      readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
      readonly terminalFingerprint: ModelCallDigest;
      readonly idempotencyKey: string;
    }>
  | Readonly<{
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly outcome: Readonly<{
        readonly kind: "completed";
        readonly terminalResultRef: ExactRef<"result-resource">;
      }>;
      readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      readonly usageReceiptDigests: readonly ModelCallDigest[];
      readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
      readonly terminalFingerprint: ModelCallDigest;
      readonly idempotencyKey: string;
    }>;

export type ModelCallMarkAttemptUnknownInputV1 = Readonly<{
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly evidenceDigest: ModelCallDigest;
  readonly reasonCode: "unknown";
  readonly idempotencyKey: string;
}>;

export interface ModelCallOperationPort {
  prepare(input: ModelCallPrepareOperationInputV1): Promise<ModelCallOperationReceiptV1>;
  prepareAttempt(input: ModelCallPrepareAttemptInputV1): Promise<ModelCallOperationReceiptV1>;
  markDispatched(input: ModelCallMarkDispatchedInputV1): Promise<ModelCallOperationReceiptV1>;
  settleAttempt(input: ModelCallSettleAttemptInputV1): Promise<ModelCallOperationReceiptV1>;
  markAttemptUnknown(input: ModelCallMarkAttemptUnknownInputV1): Promise<ModelCallOperationReceiptV1>;
}

export interface ModelCallNetworkPort {
  execute(input: unknown): Promise<ModelNetworkOpenResultV1>;
}

export type ModelCallResultResourceCreateInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly resourceId: string;
}>;

export type ModelCallResultResourceCreateReceiptV1 = Readonly<{
  readonly ref: ExactRef<"result-resource">;
}>;

export interface ModelCallResultResourcePort {
  create(input: ModelCallResultResourceCreateInputV1): Promise<ModelCallResultResourceCreateReceiptV1>;
}

export interface ModelCallProviderTransitionPort {
  consume(frame: unknown, state: unknown): unknown;
  finalize(state: unknown): ModelCallResultResourceCreateInputV1;
}

export type ModelCallUsageCommitInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "usage-receipt";
  readonly attemptRef: ExactRef<"attempt">;
}>;

export type ModelCallUsageCommitReceiptV1 = Readonly<{
  readonly ref: ExactRef<"usage-receipt">;
  readonly receiptDigest: ModelCallDigest;
}>;

export interface ModelCallUsageCommitRuntimePort {
  commit(input: ModelCallUsageCommitInputV1): Promise<ModelCallUsageCommitReceiptV1>;
}

export interface ModelCallUsageCommitPort extends ModelCallUsageCommitRuntimePort {
  readonly contract: "model-call-usage-commit-v1";
}

export interface ModelCallStructuredOutputPort {
  finalize(input: unknown): Promise<unknown>;
}

export type ModelCallDependenciesV1 = Readonly<{
  readonly operations: ModelCallOperationPort;
  readonly modelNetwork: ModelCallNetworkPort;
  readonly resources: ModelCallResultResourcePort;
  readonly adapter: ModelCallProviderTransitionPort;
  readonly usage: ModelCallUsageCommitPort;
  readonly structuredOutput: ModelCallStructuredOutputPort;
}>;
