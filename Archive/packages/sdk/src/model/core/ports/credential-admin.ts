import type { ExactRef } from "../../../kernel/identity.js";
import type {
  CredentialDefinitionV1,
  CredentialPatchV1,
} from "../domain/credential.js";

export type CredentialAdminPortErrorCode =
  | "input_invalid"
  | "not_found"
  | "tombstoned"
  | "revision_conflict"
  | "idempotency_conflict"
  | "unavailable"
  | "reconciliation_required";

export interface CredentialAdminPortError extends Error {
  readonly name: "CredentialAdminPortError";
  readonly code: CredentialAdminPortErrorCode;
}

export type CredentialAdminSnapshot = Readonly<{
  ref: ExactRef<"credential">;
  value: Readonly<CredentialDefinitionV1>;
  createdAtMs: number;
  updatedAtMs: number;
}>;

export type CredentialAdminMutationReceipt = Readonly<{
  ref: ExactRef<"credential">;
  snapshot: CredentialAdminSnapshot;
}>;

export type CredentialAdminDeleteReceipt = Readonly<{
  previousRef: ExactRef<"credential">;
  tombstoneRef: ExactRef<"credential">;
  policy: "revoke_on_next_use";
  referenceCountAtCommit: number;
  commandFingerprint: `sha256:${string}`;
  mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}>;

/** Model-owned semantic Admin Port for Credential lifecycle orchestration. */
export type CredentialAdminRegistration = Readonly<{
  create(input: Readonly<{
    resourceId: string;
    definition: Readonly<CredentialDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<CredentialAdminMutationReceipt>;
  update(input: Readonly<{
    ref: ExactRef<"credential">;
    expectedRevision: number;
    patch: Readonly<CredentialPatchV1>;
    idempotencyKey: string;
  }>): Promise<CredentialAdminMutationReceipt>;
  delete(input: Readonly<{
    ref: ExactRef<"credential">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<CredentialAdminDeleteReceipt>;
  get(ref: ExactRef<"credential">): Promise<CredentialAdminSnapshot>;
}>;
