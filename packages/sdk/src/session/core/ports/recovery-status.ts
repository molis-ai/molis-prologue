import type {
  RecoveryCapabilityRequestV1,
  RecoveryCapabilityTruthV1,
  RecoveryInspectionContext,
  RecoveryOperationObservationV1,
  RecoveryStatusScope,
} from "../domain/recovery.js";
import type { Sha256Digest } from "../domain/result-resource.js";

export interface RecoveryWindowCountsV1 {
  readonly relevantOperationCount: number;
  readonly runningOperationCount: number;
  readonly terminalLocalPendingCount: number;
  readonly reconciliationRequiredCount: number;
  readonly degradedOperationCount: number;
  readonly cleanupPendingCount: number;
  readonly resourceReconciliationRequiredCount: number;
}

export interface RecoveryStatusWindowV1 {
  readonly schemaVersion: 1;
  readonly scope: RecoveryStatusScope;
  readonly snapshotGenerationDigest: Sha256Digest;
  readonly sourceHealth:
    | "complete"
    | "event-degraded"
    | "resource-degraded"
    | "external-outcome-degraded";
  readonly counts: RecoveryWindowCountsV1;
  readonly observations: readonly RecoveryOperationObservationV1[];
  readonly requiredCapabilities: readonly RecoveryCapabilityRequestV1[];
  readonly windowDigest: Sha256Digest;
}

export interface RecoveryStatusSourcePort {
  readWindow(input: Readonly<{
    context: RecoveryInspectionContext;
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusWindowV1>;
}

export interface RecoveryCapabilityTruthPort {
  inspectRequired(input: Readonly<{
    requests: readonly RecoveryCapabilityRequestV1[];
    signal?: AbortSignal;
  }>): Promise<RecoveryCapabilityTruthV1>;
}

export interface RecoveryStatusClockReadingV1 {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
  readonly clockFingerprint: string;
}

export interface RecoveryStatusClockPort {
  now(): RecoveryStatusClockReadingV1;
}
