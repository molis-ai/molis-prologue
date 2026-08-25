import type { ExactRef } from "../../../kernel/identity.js";
import type { ResultResourceKeyDestructionProof } from "../domain/result-resource-retention.js";
import type {
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "../domain/result-resource.js";

declare const gcCursorBrand: unique symbol;
declare const orphanStageBrand: unique symbol;
export const resultResourceGcLeaseTokenBrand: unique symbol = Symbol("ResultResourceGcLeaseToken");

export type ResultResourceGcCursor = string & { readonly [gcCursorBrand]: true };
export type ResultResourceOrphanStageRef = string & { readonly [orphanStageBrand]: true };
export type ResultResourceGcLeaseToken = Readonly<{
  readonly [resultResourceGcLeaseTokenBrand]: true;
  readonly scopeDigest: Sha256Digest;
  readonly expiresAtMonotonicMs: number;
}>;

export type ResultResourceGcScope =
  | Readonly<{ kind: "owner" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

export interface StoredRetentionMutationReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly retention: ResultResourceRetention;
  readonly applied: boolean;
  readonly updatedAtMs: number;
}

export interface StoredResourcePurgeReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly keyDestroyed: true;
  readonly cleanup: "pending" | "complete";
  readonly purgedAtMs: number;
}

export type RetentionCommandInspection =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{
      kind: "retention-receipt";
      commandFingerprint: Sha256Digest;
      receipt: StoredRetentionMutationReceiptV1;
    }>
  | Readonly<{
      kind: "purge-prepared";
      commandFingerprint: Sha256Digest;
      control: ResultResourceRetentionControlV1;
    }>
  | Readonly<{
      kind: "purge-receipt";
      commandFingerprint: Sha256Digest;
      receipt: StoredResourcePurgeReceiptV1;
    }>;

export type ResultResourceGcCandidate =
  | Readonly<{
      kind: "cleanup-pending";
      ref: ExactRef<"result-resource">;
      manifestDigest: Sha256Digest;
      retentionRevision: number;
      eligibleAtMs: number;
      eligibilityDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "expired-published";
      ref: ExactRef<"result-resource">;
      manifestDigest: Sha256Digest;
      retentionRevision: number;
      expiresAtMs: number;
      eligibleAtMs: number;
      eligibilityDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "releasable-orphan";
      stageRef: ResultResourceOrphanStageRef;
      sessionRef: ExactRef<"session">;
      stageCommandFingerprint: Sha256Digest;
      producerFenceDigest: Sha256Digest;
      authorityDigest: Sha256Digest;
      eligibleAtMs: number;
      eligibilityDigest: Sha256Digest;
    }>;

export interface ResultResourceRetentionStorePort {
  inspectCommand(input: Readonly<{
    operation: "set-retention" | "purge";
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
  }>): Promise<RetentionCommandInspection>;
  getControl(ref: ExactRef<"result-resource">): Promise<ResultResourceRetentionControlV1 | null>;
  commitRetention(input: Readonly<{
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    expectedRetentionRevision: number;
    proposal: ResultResourceRetentionControlV1;
    receipt: StoredRetentionMutationReceiptV1;
  }>): Promise<Readonly<{
    receipt: StoredRetentionMutationReceiptV1;
    replayed: boolean;
  }>>;
  preparePublishedPurge(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRetentionRevision: number;
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    trigger:
      | Readonly<{ kind: "explicit" }>
      | Readonly<{
          kind: "expired-gc";
          reasonBindingDigest: Sha256Digest;
          gcLease: ResultResourceGcLeaseToken;
        }>
      | Readonly<{
          kind: "session-purge";
          reasonBindingDigest: Sha256Digest;
        }>;
    preparedAtMs: number;
  }>): Promise<Readonly<{
    control: ResultResourceRetentionControlV1;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    replayed: boolean;
  }>>;
  prepareOrphanPurge(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    eligibilityDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
    preparedAtMs: number;
    gcLease: ResultResourceGcLeaseToken;
  }>): Promise<Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    authorityDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    replayed: boolean;
  }>>;
  recordDestruction(input: Readonly<{
    commandFingerprint: Sha256Digest;
    proof: ResultResourceKeyDestructionProof;
    purgedAtMs: number;
  }>): Promise<Readonly<{
    receipt: StoredResourcePurgeReceiptV1;
    replayed: boolean;
  }>>;
  recordDestructionUnknown(input: Readonly<{
    ref: ExactRef<"result-resource">;
    commandFingerprint: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
  }>): Promise<Readonly<{
    control: ResultResourceRetentionControlV1;
    replayed: boolean;
  }>>;
  recordOrphanDestruction(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    commandFingerprint: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    destructionReceiptDigest: Sha256Digest;
    keyDestroyed: true;
    purgedAtMs: number;
  }>): Promise<Readonly<{
    cleanup: "pending" | "complete";
    replayed: boolean;
  }>>;
  recordOrphanDestructionUnknown(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    commandFingerprint: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
  }>): Promise<Readonly<{
    state: "destruction-unknown";
    replayed: boolean;
  }>>;
  recordCleanup(input: Readonly<{
    target:
      | Readonly<{ kind: "published"; ref: ExactRef<"result-resource"> }>
      | Readonly<{ kind: "orphan"; stageRef: ResultResourceOrphanStageRef }>;
    commandFingerprint: Sha256Digest;
    cleanupReceiptDigest: Sha256Digest;
  }>): Promise<Readonly<{ cleanup: "complete"; replayed: boolean }>>;
  listGcCandidates(input: Readonly<{
    scope: ResultResourceGcScope;
    scanAtMs: number;
    limit: number;
    cursor?: ResultResourceGcCursor;
    gcLease: ResultResourceGcLeaseToken;
  }>): Promise<Readonly<{
    candidates: readonly ResultResourceGcCandidate[];
    nextCursor?: ResultResourceGcCursor;
  }>>;
}

export interface ResultResourceDestroyedProof {
  readonly kind: "destroyed";
  readonly ref: ExactRef<"result-resource">;
  readonly manifestDigest: Sha256Digest;
  readonly purgeGuardDigest: Sha256Digest;
  readonly keyDestroyed: true;
  readonly destructionReceiptDigest: Sha256Digest;
  readonly cleanup: "pending" | "complete";
}

export interface ResultResourceOrphanDestroyedProof {
  readonly kind: "destroyed";
  readonly stageRef: ResultResourceOrphanStageRef;
  readonly purgeGuardDigest: Sha256Digest;
  readonly keyDestroyed: true;
  readonly destructionReceiptDigest: Sha256Digest;
  readonly cleanup: "pending" | "complete";
}

export type ResultResourceDestructionInspection =
  | Readonly<{ kind: "active" }>
  | Readonly<{ kind: "unknown" }>
  | Readonly<ResultResourceDestroyedProof>;

export type ResultResourceOrphanDestructionInspection =
  | Readonly<{ kind: "active" }>
  | Readonly<{ kind: "unknown" }>
  | Readonly<ResultResourceOrphanDestroyedProof>;

export interface ResultResourcePurgeEffectsPort {
  destroyContentAuthority(input: Readonly<{
    ref: ExactRef<"result-resource">;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<ResultResourceDestroyedProof>;
  inspectContentDestruction(input: Readonly<{
    ref: ExactRef<"result-resource">;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceDestructionInspection>;
  destroyOrphanAuthority(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    authorityDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceOrphanDestroyedProof>;
  inspectOrphanDestruction(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    authorityDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceOrphanDestructionInspection>;
  cleanupCiphertext(input: Readonly<{
    target:
      | Readonly<{ kind: "published"; ref: ExactRef<"result-resource"> }>
      | Readonly<{ kind: "orphan"; stageRef: ResultResourceOrphanStageRef }>;
    purgeGuardDigest: Sha256Digest;
    destructionReceiptDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<Readonly<{
    cleanup: "pending" | "complete";
    cleanupReceiptDigest: Sha256Digest;
  }>>;
}

export interface ResultResourceGcLeasePort {
  acquire(input: Readonly<{
    scopeDigest: Sha256Digest;
    ttlMs: 30000;
  }>): Promise<ResultResourceGcLeaseToken>;
  renew(input: Readonly<{
    token: ResultResourceGcLeaseToken;
    ttlMs: 30000;
  }>): Promise<ResultResourceGcLeaseToken>;
  assertCurrent(token: ResultResourceGcLeaseToken): Promise<void>;
  release(token: ResultResourceGcLeaseToken): Promise<void>;
}

export interface ResultResourceSessionPurgeImpact {
  readonly sessionRef: ExactRef<"session">;
  readonly publishedCount: number;
  readonly cleanupPendingCount: number;
  readonly releasableOrphanCount: number;
  readonly inUseCount: number;
  readonly truncated: boolean;
  readonly impactDigest: Sha256Digest;
}

export interface ResultResourceGcReceipt {
  readonly inspected: number;
  readonly purged: number;
  readonly skippedInUse: number;
  readonly skippedChanged: number;
  readonly cleanupCompleted: number;
  readonly cleanupPending: number;
  readonly unpublishedOrphansPurged: number;
  readonly nextCursor?: string;
}

export interface ResultResourceSessionPurgePort {
  inspectImpact(input: Readonly<{
    sessionRef: ExactRef<"session">;
    limit: number;
  }>): Promise<ResultResourceSessionPurgeImpact>;
  purgeBatch(input: Readonly<{
    sessionRef: ExactRef<"session">;
    impactDigest: Sha256Digest;
    idempotencyKey: string;
    limit: number;
    cursor?: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourceGcReceipt>;
}

export function brandResultResourceGcCursor(input: string): ResultResourceGcCursor {
  return input as ResultResourceGcCursor;
}

export function brandResultResourceOrphanStageRef(input: string): ResultResourceOrphanStageRef {
  return input as ResultResourceOrphanStageRef;
}

export function brandResultResourceGcLeaseToken(input: Readonly<{
  scopeDigest: Sha256Digest;
  expiresAtMonotonicMs: number;
}>): ResultResourceGcLeaseToken {
  return Object.freeze({
    [resultResourceGcLeaseTokenBrand]: true as const,
    scopeDigest: input.scopeDigest,
    expiresAtMonotonicMs: input.expiresAtMonotonicMs,
  });
}
