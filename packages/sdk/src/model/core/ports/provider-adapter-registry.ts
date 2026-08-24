import type { ExactRef } from "../../../kernel/identity.js";
import type {
  ProviderAdapterDescriptor,
  ProviderAttachmentReceipt,
  ProviderDigest,
} from "../domain/provider.js";
import type { ProviderAdapter } from "./provider-adapter.js";

export interface ProviderAdapterUseLease {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: ProviderAttachmentReceipt["runtimeInstanceId"];
  readonly descriptorDigest: ProviderDigest;
  readonly implementationFingerprint: ProviderDigest;
  readonly attachmentReceiptDigest: ProviderDigest;
  readonly leaseDigest: ProviderDigest;
  readonly adapter: ProviderAdapter;
}

export interface ProviderAdapterRegistry {
  attach(input: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly adapter: ProviderAdapter;
  }>): ProviderAttachmentReceipt;
  resolveUseLease(input: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly expectedDescriptorDigest: ProviderDigest;
  }>): ProviderAdapterUseLease;
  detach(input: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly expectedDescriptorDigest: ProviderDigest;
    readonly expectedAttachmentReceiptDigest: ProviderDigest;
  }>): void;
}
