import type { ExactRef } from "../../../kernel/identity.js";
import type {
  ModelCatalogDefinitionV1,
  ModelCatalogFilterV1,
  ModelCatalogPatchV1,
  ModelCatalogSummaryV1,
} from "../domain/model.js";

export type ModelCatalogSnapshot = Readonly<{
  ref: ExactRef<"model">;
  value: Readonly<ModelCatalogDefinitionV1>;
  fingerprint: `sha256:${string}`;
  createdAtMs: number;
  updatedAtMs: number;
}>;

export type ModelCatalogMutationReceipt = Readonly<{
  receiptRef: ExactRef<"admin-mutation-receipt">;
  ref: ExactRef<"model">;
  snapshot: ModelCatalogSnapshot;
  commandFingerprint: `sha256:${string}`;
  changedFieldsDigest: `sha256:${string}`;
}>;

export type ModelCatalogDeleteReceipt = Readonly<{
  previousRef: ExactRef<"model">;
  tombstoneRef: ExactRef<"model">;
  commandFingerprint: `sha256:${string}`;
  mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}>;

export type ModelCatalogPage = Readonly<{
  items: readonly ModelCatalogSummaryV1[];
  snapshotDigest: `sha256:${string}`;
  nextCursor?: string;
}>;

/** Internal typed Admin Port for the Model catalog registration. */
export interface ModelCatalogAdminPort {
  create(input: Readonly<{
    resourceId: string;
    definition: Readonly<ModelCatalogDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<ModelCatalogMutationReceipt>;
  update(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    patch: Readonly<ModelCatalogPatchV1>;
    idempotencyKey: string;
  }>): Promise<ModelCatalogMutationReceipt>;
  delete(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ModelCatalogDeleteReceipt>;
  get(ref: ExactRef<"model">): Promise<ModelCatalogSnapshot>;
  list(input: Readonly<{
    filter: Readonly<ModelCatalogFilterV1>;
    limit: number;
    cursor?: string;
  }>): Promise<ModelCatalogPage>;
}
