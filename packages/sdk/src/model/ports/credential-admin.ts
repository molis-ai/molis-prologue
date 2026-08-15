import type { StablePage } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  AdminDeleteReceipt,
  AdminMutationReceipt,
} from "../../kernel/admin/mutation-service.js";
import type { AdminSnapshot } from "../../kernel/admin/snapshot.js";
import type {
  CredentialDefinitionV1,
  CredentialFilterV1,
  CredentialLiveSnapshot,
  CredentialPatchV1,
} from "../domain/credential.js";

/** Internal typed Admin Port for the Credential registration. */
export type CredentialAdminRegistration = Readonly<{
  create(input: Readonly<{
    resourceId: string;
    definition: Readonly<CredentialDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"credential", CredentialDefinitionV1>>;
  update(input: Readonly<{
    ref: ExactRef<"credential">;
    expectedRevision: number;
    patch: Readonly<CredentialPatchV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"credential", CredentialDefinitionV1>>;
  delete(input: Readonly<{
    ref: ExactRef<"credential">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<"credential">>;
  get(ref: ExactRef<"credential">): Promise<
    AdminSnapshot<"credential", CredentialDefinitionV1>
  >;
  list(input: Readonly<{
    filter: Readonly<CredentialFilterV1>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<CredentialLiveSnapshot>>;
}>;
