export { createAdminError } from "./domain/errors.js";
export type { AdminError, AdminErrorCode } from "./domain/errors.js";
export { canonicalExactRefBytes, validateExactRef } from "./domain/exact-ref.js";
export {
  canonicalizeAdminCreateCommand,
  canonicalizeAdminUpdateCommand,
  canonicalizeAdminDeleteCommand,
} from "./domain/commands.js";
export type {
  AdminDeleteCapability,
  AdminMutationDigest,
  CanonicalAdminCreateCommand,
  CanonicalAdminDeleteCommand,
  CanonicalAdminUpdateCommand,
  DeletePolicy,
} from "./domain/commands.js";
export {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
} from "./domain/snapshot.js";
export type {
  AdminSnapshot,
  AdminSnapshotCodec,
  CanonicalAdminDefinition,
} from "./domain/snapshot.js";
export {
  createAdminStoredRecordCodec,
  createLiveAdminStoredRecord,
} from "./domain/stored-record.js";
export type { AdminStoredRecord } from "./domain/stored-record.js";
export { createAdminTombstone, createAdminTombstoneCodec } from "./domain/tombstone.js";
export type {
  AdminReferenceTruthAdapter,
  GuardedTombstoneCommitResult,
  ReferenceGuardSnapshot,
} from "./domain/delete-policy.js";
export { classifyAdminDeleteCapabilityV1 } from "./domain/delete-capability.js";
export { classifyDeletePolicyV1 } from "./domain/delete-policy-kind.js";
export {
  ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  deepFreezeData,
} from "./domain/conformance-data.js";
export type { AdminConformanceExcludedHostClaims } from "./domain/conformance-data.js";

export {
  createAdminMutationLedger,
  createAdminMutationService,
} from "./application/mutation-service.js";
export type {
  AdminDeleteReceipt,
  AdminMutationLedger,
  AdminMutationReceipt,
  AdminMutationService,
  AdminMutationStateProjection,
} from "./application/mutation-service.js";
export { createAdminQueryService } from "./application/queries.js";
export type { AdminQueryCodec, AdminQueryService } from "./application/queries.js";
export { createAdminDeleteService } from "./application/delete-service.js";
export type { AdminDeleteService } from "./application/delete-service.js";
export { createNoActiveReferenceTruthAdapter } from "./application/no-active-reference.js";
export { createAdminFreezeService } from "./application/freeze-service.js";
export type {
  AdminFreezeService,
  FreezeExactInput,
  FrozenResourceReceipt,
  ReadFrozenBundleByCommandKeyInput,
  ReadFrozenBundleByCommandKeyResult,
} from "./application/freeze-service.js";
export { createExecutableAttachmentRegistry } from "./application/attachment-registry.js";
export type {
  AttachmentInput,
  ExecutableAttachmentDescriptor,
  ExecutableAttachmentRegistry,
} from "./application/attachment-registry.js";
