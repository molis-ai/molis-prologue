import type { ExactRef } from "../../../kernel/identity.js";
import type {
  PromptBuilderDescriptorV1,
  PromptBuilderV1,
} from "../domain/prompt-builder.js";

export type PromptBuilderCallableV1 = PromptBuilderV1<never>;

export interface PromptBuilderUseLeaseV1<TInput = unknown> {
  readonly functionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly builder: PromptBuilderV1<TInput>;
}

export type PromptBuilderRegistryFaultV1 =
  | "missing"
  | "mismatch"
  | "duplicate"
  | "contract_mismatch";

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
