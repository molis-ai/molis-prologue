import type { ExactRef } from "../../../kernel/identity.js";
import type {
  ModelCapabilityRequirementV1,
  ResolveModelSelectionV1,
} from "../domain/resolution.js";
import type { ModelCatalogSnapshot } from "./model-admin.js";

export type ModelResolutionDigest = `sha256:${string}`;

export type ModelResolutionFreezeInput =
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      resources: readonly Readonly<{
        ref: ExactRef<"model">;
        expectedFingerprint: ModelResolutionDigest;
      }>[];
      capabilityContextDigest: ModelResolutionDigest;
      idempotencyKey: string;
    }>
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      resources: readonly Readonly<{
        ref: ExactRef<"model">;
        expectedFingerprint: ModelResolutionDigest;
      }>[];
      capabilityContextDigest: ModelResolutionDigest;
      idempotencyKey: string;
    }>;

export type ModelResolutionReadBundleInput =
  | Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: ModelResolutionDigest;
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      capabilityContextDigest: ModelResolutionDigest;
    }>
  | Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: ModelResolutionDigest;
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      capabilityContextDigest: ModelResolutionDigest;
    }>;

export type ModelResolutionResolveForUseInput =
  | Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: ModelResolutionDigest;
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      resourceRef: ExactRef<"model">;
      capabilityContextDigest: ModelResolutionDigest;
    }>
  | Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: ModelResolutionDigest;
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      resourceRef: ExactRef<"model">;
      capabilityContextDigest: ModelResolutionDigest;
    }>;

export type ModelResolutionFrozenReceipt = Readonly<{
  bundleRef: ExactRef<"frozen-resource-bundle">;
  resources: readonly Readonly<{ snapshot: ModelCatalogSnapshot }>[];
  receiptDigest: ModelResolutionDigest;
}>;

export type ModelResolutionFrozenUse = Readonly<{
  snapshot: ModelCatalogSnapshot;
  useDigest: ModelResolutionDigest;
}>;

export type ModelResolutionReadByCommandKeyInput = Readonly<{
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  selection: ResolveModelSelectionV1;
  requiredCapabilities: ModelCapabilityRequirementV1;
  idempotencyKey: string;
}>;

export type ModelResolutionReadByCommandKeyResult =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "present";
      bundle: ModelResolutionFrozenReceipt;
      historicalSessionRef: ExactRef<"session">;
      historicalOperationRef: ExactRef<"operation">;
      capabilityContextDigest: ModelResolutionDigest;
    }>;

export interface ModelResolutionFreezePort {
  freeze(input: ModelResolutionFreezeInput): Promise<ModelResolutionFrozenReceipt>;
  readBundle(input: ModelResolutionReadBundleInput): Promise<void>;
  readByCommandKey(
    input: ModelResolutionReadByCommandKeyInput,
  ): Promise<ModelResolutionReadByCommandKeyResult>;
  resolveForUse(input: ModelResolutionResolveForUseInput): Promise<ModelResolutionFrozenUse>;
}

export type ModelResolutionCredentialSnapshot =
  | Readonly<{
      ref: ExactRef<"credential">;
      state: "ready";
      providerId: string;
    }>
  | Readonly<{
      ref: ExactRef<"credential">;
      state: "reauth_required" | "unavailable" | "deleted";
    }>;

export interface ModelResolutionCredentialPort {
  inspect(ref: ExactRef<"credential">): Promise<ModelResolutionCredentialSnapshot>;
}
