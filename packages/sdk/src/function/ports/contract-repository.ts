import type { ExactRef } from "../../kernel/identity.js";
import type { StablePage } from "../../host/contract.js";
import type { AdminReferenceTruthAdapter } from "../../kernel/admin/delete-policy.js";
import type { CompiledContractDefinitionV1 } from "../domain/contract.js";
import type { ContractSnapshot } from "../application/contract-admin.js";

/**
 * Durable Contract repository Port (WO-ITEM-05-004).
 * Stateless surface only — composition and state live in the adapter.
 */

export interface ContractStoredDefinitionV1 {
  readonly schemaVersion: 1;
  readonly compiled: CompiledContractDefinitionV1;
}

export interface ContractRepositoryFilterV1 {
  readonly schemaVersion: 1;
  readonly direction: "input" | "output" | null;
}

export interface ContractRepositoryWriteResultV1 {
  readonly snapshot: ContractSnapshot<unknown>;
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface ContractRepositoryDeleteResultV1 {
  readonly previousRef: ExactRef<"contract">;
  readonly tombstoneRef: ExactRef<"contract">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface ContractRepositoryPortV1 {
  create(input: Readonly<{
    resourceId: string;
    compiled: CompiledContractDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryWriteResultV1>;

  update(input: Readonly<{
    ref: ExactRef<"contract">;
    expectedRevision: number;
    replacement: CompiledContractDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryWriteResultV1>;

  delete(input: Readonly<{
    ref: ExactRef<"contract">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryDeleteResultV1>;

  get(ref: ExactRef<"contract">): Promise<ContractSnapshot<unknown>>;

  list(input: Readonly<{
    filter: ContractRepositoryFilterV1;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ContractSnapshot<unknown>>>;
}

export type ContractReferenceTruthPortV1 =
  AdminReferenceTruthAdapter<"contract", ContractStoredDefinitionV1>;
