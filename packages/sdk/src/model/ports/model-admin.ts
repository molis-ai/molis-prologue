import type { StablePage } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  AdminDeleteReceipt,
  AdminMutationReceipt,
} from "../../kernel/admin/mutation-service.js";
import type { AdminSnapshot } from "../../kernel/admin/snapshot.js";
import type {
  ModelCatalogDefinitionV1,
  ModelCatalogFilterV1,
  ModelCatalogPatchV1,
  ModelCatalogSummaryV1,
} from "../domain/model.js";

/** Internal typed Admin Port for the Model catalog registration. */
export interface ModelCatalogAdminPort {
  create(input: Readonly<{
    resourceId: string;
    definition: Readonly<ModelCatalogDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"model", ModelCatalogDefinitionV1>>;
  update(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    patch: Readonly<ModelCatalogPatchV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"model", ModelCatalogDefinitionV1>>;
  delete(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<"model">>;
  get(ref: ExactRef<"model">): Promise<AdminSnapshot<"model", ModelCatalogDefinitionV1>>;
  list(input: Readonly<{
    filter: Readonly<ModelCatalogFilterV1>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ModelCatalogSummaryV1>>;
}
