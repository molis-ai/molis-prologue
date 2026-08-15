import type { ClockPort, HostCapabilityRequest } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { AttemptState } from "../domain/attempt.js";
import type { OperationState } from "../domain/operation.js";
import type { Sha256Digest } from "../domain/result-resource.js";

export type { ClockPort, HostCapabilityRequest };

export type RecoveryInspectionContext = "startup" | "live";

export type RecoverySourceCoverage = Readonly<{
  operation: "complete";
  event: "complete" | "pending" | "not-required" | "unavailable";
  resource: "complete" | "not-required" | "unavailable";
  externalOutcome: "complete" | "not-required" | "unavailable";
}>;

export interface RecoveryOperationFactV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"operation">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: OperationState;
  readonly updatedAtMs: number;
  readonly aggregateDigest: Sha256Digest;
  readonly terminalBindingDigest?: Sha256Digest;
}

export type RecoveryExternalOutcomeV1 =
  | Readonly<{ kind: "not-applicable" }>
  | Readonly<{
      kind: "current-runtime-active";
      dispatchFenceDigest: Sha256Digest;
      livenessProofDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "known-not-dispatched";
      dispatchFenceDigest: Sha256Digest;
      proofDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "terminal-receipt";
      terminal: "completed" | "failed" | "cancelled";
      dispatchFenceDigest: Sha256Digest;
      receiptDigest: Sha256Digest;
      terminalBindingDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "outcome-unknown";
      dispatchFenceDigest: Sha256Digest;
      unknownFactDigest: Sha256Digest;
    }>;

export interface RecoveryAttemptFactV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: AttemptState;
  readonly ordinal: number;
  readonly aggregateDigest: Sha256Digest;
  readonly dispatchFenceDigest?: Sha256Digest;
  readonly terminalBindingDigest?: Sha256Digest;
}

export type RecoveryEventSummaryV1 =
  | Readonly<{ kind: "not-required" }>
  | Readonly<{
      kind: "complete";
      streamRef: ExactRef<"event-stream">;
      lastSequence: bigint;
      tailDigest: Sha256Digest;
      terminalEventBindingDigest?: Sha256Digest;
    }>
  | Readonly<{
      kind: "projection-pending";
      streamRef: ExactRef<"event-stream">;
      intentDigest: Sha256Digest;
      durableThroughSequence: bigint;
    }>
  | Readonly<{
      kind: "gap";
      streamRef: ExactRef<"event-stream">;
      reliablePrefixDigest: Sha256Digest;
      gapDigest: Sha256Digest;
    }>;

export type RecoveryResourceSummaryV1 =
  | Readonly<{ kind: "not-required" }>
  | Readonly<{
      kind: "complete";
      publishedCount: number;
      bindingSetDigest: Sha256Digest;
      staging: "none" | "writing" | "releasable";
    }>
  | Readonly<{
      kind: "publish-pending";
      stageBindingDigest: Sha256Digest;
      terminalBindingDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "outcome-unknown";
      stageBindingDigest: Sha256Digest;
      unknownFactDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "cleanup-pending";
      bindingSetDigest: Sha256Digest;
    }>;

export interface RecoveryOperationObservationV1 {
  readonly schemaVersion: 1;
  readonly context: RecoveryInspectionContext;
  readonly operation: RecoveryOperationFactV1;
  readonly attempts: readonly RecoveryAttemptFactV1[];
  readonly controllingAttemptRef?: ExactRef<"attempt">;
  readonly externalOutcome: RecoveryExternalOutcomeV1;
  readonly event: RecoveryEventSummaryV1;
  readonly resource: RecoveryResourceSummaryV1;
  readonly coverage: RecoverySourceCoverage;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  readonly dispatchManifestDigest?: Sha256Digest;
  readonly observationDigest: Sha256Digest;
}

export type RecoveryStatusScope =
  | Readonly<{ kind: "runtime" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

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
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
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

export type RecoveryCapabilityVerdict = "available" | "missing" | "incompatible";

export interface RecoveryCapabilityTruthV1 {
  readonly schemaVersion: 1;
  readonly manifestDigest: Sha256Digest;
  readonly negotiatedDigest: Sha256Digest;
  readonly verdicts: readonly Readonly<{
    request: HostCapabilityRequest;
    verdict: RecoveryCapabilityVerdict;
  }>[];
  readonly truthDigest: Sha256Digest;
}

export interface RecoveryCapabilityTruthPort {
  inspectRequired(input: Readonly<{
    requests: readonly HostCapabilityRequest[];
    signal?: AbortSignal;
  }>): Promise<RecoveryCapabilityTruthV1>;
}

export type RecoveryDecision =
  | "resumable"
  | "terminal_local"
  | "reconciliation_required";

export type RecoveryHealth = "complete" | "degraded";

export type RecoveryReasonCode =
  | "source_projection_incomplete"
  | "required_capability_missing"
  | "capability_manifest_drift"
  | "operation_reconciliation_required"
  | "attempt_outcome_unknown"
  | "external_outcome_unknown"
  | "resource_outcome_unknown"
  | "event_gap_detected"
  | "terminal_receipt_available"
  | "terminal_operation_committed"
  | "event_projection_pending"
  | "resource_publish_pending"
  | "current_runtime_active"
  | "dispatch_proved_not_started"
  | "attempt_prepared_no_dispatch"
  | "operation_prepared_no_attempt"
  | "resource_cleanup_pending"
  | "orphan_reconciliation_pending";

export interface RecoveryClassification {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly decision: RecoveryDecision;
  readonly health: RecoveryHealth;
  readonly reasonCodes: readonly RecoveryReasonCode[];
  readonly observationDigest: Sha256Digest;
  readonly classificationDigest: Sha256Digest;
}

export type RecoveryStatusKind = "idle" | "running" | "attention_required" | "degraded";

export interface RecoveryStatusItem {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly decision: RecoveryDecision;
  readonly health: RecoveryHealth;
  readonly reasonCodes: readonly RecoveryReasonCode[];
  readonly classificationDigest: Sha256Digest;
}

export interface RecoveryClassifier {
  classify(input: Readonly<{
    observation: RecoveryOperationObservationV1;
    capabilities: RecoveryCapabilityTruthV1;
  }>): RecoveryClassification;
}

export interface RecoveryStatusApi {
  inspect(input: Readonly<{
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusSnapshot>;
}

export interface RecoveryStatusSnapshot {
  readonly scope: RecoveryStatusScope;
  readonly status: RecoveryStatusKind;
  readonly runningOperationCount: number;
  readonly terminalLocalPendingCount: number;
  readonly reconciliationRequiredCount: number;
  readonly degradedOperationCount: number;
  readonly cleanupPendingCount: number;
  readonly resourceReconciliationRequiredCount: number;
  readonly items: readonly RecoveryStatusItem[];
  readonly truncated: boolean;
  readonly checkedAtMs: number;
  readonly sourceSnapshotDigest: Sha256Digest;
  readonly stateDigest: Sha256Digest;
}
