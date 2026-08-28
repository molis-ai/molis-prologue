import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type { AppDataApplicationResult } from "../core/application/errors.js";
import type { AppDataDigest, AppDataRevision } from "../core/domain/errors.js";
import type {
  AppDataSecureCommitLifecycleObserverV1,
  AppDataSecureCommitRecoveryInputV1,
} from "./secure-record-commit-service.js";

export type M2AppDataRecoveryKeyV1 = Readonly<{
  schemaVersion: 1;
  operation: "secure_create" | "secure_replace";
  idempotencyKey: string;
}>;

export type M2AppDataRecoveryTrackerStateV1 =
  | "stage_call"
  | "header_call"
  | "publish_call"
  | "published";

export type M2AppDataOwnerCommittedProofV1 = Readonly<{
  schemaVersion: 1;
  key: M2AppDataRecoveryKeyV1;
  owner: OwnerScope;
  trackerRef: ExactRef<"app-data-secure-commit-recovery">;
  bindingFingerprint: AppDataDigest;
  recoveryFingerprint: AppDataDigest;
  definitionFingerprint: AppDataDigest;
  expectedEnvelopeRef: ExactRef<"app-data-record">;
  commandFingerprint: AppDataDigest;
  stageInputFingerprint: AppDataDigest;
  stageReceiptRef: ExactRef<"secure-content">;
  stageReceiptDigest: AppDataDigest;
  stageState: "active";
  atomicInputFingerprint: AppDataDigest;
  atomicReceiptRef: ExactRef<"app-data-record">;
  atomicPreviousRevision: AppDataRevision;
  atomicRevision: AppDataRevision;
  atomicValueDigest: AppDataDigest;
  publishInputFingerprint: AppDataDigest;
  publishReceiptRef: ExactRef<"secure-content">;
  publishReceiptDigest: AppDataDigest;
}>;

export type M2AppDataRecoveryTrackerRecordV1 =
  | Readonly<{
      schemaVersion: 1;
      key: M2AppDataRecoveryKeyV1;
      state: "stage_call";
      bindingFingerprint: AppDataDigest;
      recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "stage" }>;
      recoveryFingerprint: AppDataDigest;
    }>
  | Readonly<{
      schemaVersion: 1;
      key: M2AppDataRecoveryKeyV1;
      state: "header_call" | "publish_call";
      bindingFingerprint: AppDataDigest;
      recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "header_or_publish" }>;
      recoveryFingerprint: AppDataDigest;
    }>
  | Readonly<{
      schemaVersion: 1;
      key: M2AppDataRecoveryKeyV1;
      state: "published";
      bindingFingerprint: AppDataDigest;
      recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "header_or_publish" }>;
      terminalProofFingerprint: AppDataDigest;
      recoveryFingerprint: AppDataDigest;
    }>;

export type M2AppDataRecoveryTrackerSnapshotV1 = Readonly<{
  schemaVersion: 1;
  ref: ExactRef<"app-data-secure-commit-recovery">;
  record: M2AppDataRecoveryTrackerRecordV1;
}>;

export type M2AppDataRecoveryTrackerLoadV1 =
  | Readonly<{ presence: "absent" }>
  | Readonly<{ presence: "present"; snapshot: M2AppDataRecoveryTrackerSnapshotV1 }>;

export type M2AppDataRecoveryTrackerTerminalizeInputV1 = Readonly<{
  schemaVersion: 1;
  key: M2AppDataRecoveryKeyV1;
  expectedRef: ExactRef<"app-data-secure-commit-recovery">;
  ownerProof: M2AppDataOwnerCommittedProofV1;
}>;

export type M2AppDataRecoveryTerminalizeReceiptV1 = Readonly<{
  schemaVersion: 1;
  state: "published";
  ref: ExactRef<"app-data-secure-commit-recovery">;
  terminalProofFingerprint: AppDataDigest;
}>;

export type M2AppDataRecoveryPruneInputV1 = Readonly<{
  schemaVersion: 1;
  key: M2AppDataRecoveryKeyV1;
  expectedRef: ExactRef<"app-data-secure-commit-recovery">;
  idempotencyKey: string;
}>;

export type M2AppDataRecoveryPruneReceiptV1 = Readonly<{
  schemaVersion: 1;
  ref: ExactRef<"app-data-secure-commit-recovery">;
  pruned: true;
  inputFingerprint: AppDataDigest;
}>;

export interface M2AppDataRecoveryTrackerPortV1
  extends AppDataSecureCommitLifecycleObserverV1 {
  load(
    key: M2AppDataRecoveryKeyV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryTrackerLoadV1>>;
  terminalize(
    input: M2AppDataRecoveryTrackerTerminalizeInputV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryTerminalizeReceiptV1>>;
  prune(
    input: M2AppDataRecoveryPruneInputV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryPruneReceiptV1>>;
}
