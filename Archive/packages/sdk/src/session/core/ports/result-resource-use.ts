import type { ExactRef } from "../../../kernel/identity.js";
import type {
  ResultResourceKind,
  ResultResourceUsePurpose,
  Sha256Digest,
} from "../domain/result-resource.js";

export interface ResultResourceUseBinding {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: Sha256Digest;
  readonly manifestDigest: Sha256Digest;
  readonly useGuardDigest: Sha256Digest;
}

export interface ResultResourceUseBindingPort {
  bindForUse(input: Readonly<{
    sessionRef: ExactRef<"session">;
    refs: readonly ExactRef<"result-resource">[];
    purpose: ResultResourceUsePurpose;
  }>): Promise<Readonly<{
    bindings: readonly ResultResourceUseBinding[];
    batchGuardDigest: Sha256Digest;
  }>>;
}

export type ResourceUsePurposeV1 = ResultResourceUsePurpose;

export interface OperationDispatchResourceUseV1 {
  readonly purpose: ResourceUsePurposeV1;
  readonly bindings: readonly ResultResourceUseBinding[];
  readonly batchGuardDigest: Sha256Digest;
}
