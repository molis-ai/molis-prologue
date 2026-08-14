import type { StablePage } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { ProductFunctionSnapshot } from "../application/function-admin.js";
import type {
  CompiledProductFunctionDefinitionV1,
  ProductFunctionContractReferenceV1,
} from "../domain/product-function.js";
import type { ContractReferenceTruthPortV1 } from "./contract-repository.js";

export interface ProductFunctionRepositoryFilterV1 {
  readonly schemaVersion: 1;
  readonly inputContractRef: ExactRef<"contract"> | null;
  readonly outputContractRef: ExactRef<"contract"> | null;
}

export interface ProductFunctionRepositoryWriteResultV1 {
  readonly snapshot: ProductFunctionSnapshot;
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly contractReferenceDigest: `sha256:${string}`;
}

export interface ProductFunctionRepositoryDeleteResultV1 {
  readonly previousRef: ExactRef<"product-function">;
  readonly tombstoneRef: ExactRef<"product-function">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly removedContractReferences: readonly ProductFunctionContractReferenceV1[];
  readonly contractReferenceDigest: `sha256:${string}`;
}

export type ProductFunctionContractGuardRejectionV1 = Error & Readonly<{
  readonly code:
    | "PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE"
    | "PRODUCT_FUNCTION_CONTRACT_GUARD_DIRECTION_MISMATCH";
  readonly role: "input" | "output";
  readonly contractRef: ExactRef<"contract">;
  readonly retry: "never";
  readonly recovery: "fix_input";
}>;

export interface ProductFunctionRepositoryPortV1
  extends ContractReferenceTruthPortV1 {
  create(input: Readonly<{
    resourceId: string;
    compiled: CompiledProductFunctionDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryWriteResultV1>;
  update(input: Readonly<{
    ref: ExactRef<"product-function">;
    expectedRevision: number;
    replacement: CompiledProductFunctionDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryWriteResultV1>;
  delete(input: Readonly<{
    ref: ExactRef<"product-function">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryDeleteResultV1>;
  get(ref: ExactRef<"product-function">): Promise<ProductFunctionSnapshot>;
  list(input: Readonly<{
    filter: ProductFunctionRepositoryFilterV1;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ProductFunctionSnapshot>>;
}
