import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { decodeCanonicalEventRefV1 } from "./event.js";
import { validateAttemptRef } from "./operation-aggregate.js";
import type { AttemptState, OperationState } from "./operation-aggregate.js";
import { validateOperationRef } from "./operation-ref.js";
import {
  validateResultResourcePublishedManifest,
  validateResultResourceRetentionControl,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetentionControlV1,
  type Sha256Digest,
} from "./result-resource.js";

export interface RecoveryCapabilityRequestV1 {
  readonly id: string;
  readonly minMajor: number;
  readonly minMinor: number;
  readonly required: boolean;
}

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
  readonly requiredCapabilities: readonly RecoveryCapabilityRequestV1[];
  readonly dispatchManifestDigest?: Sha256Digest;
  readonly observationDigest: Sha256Digest;
}

export type RecoveryOperationObservationSeedV1 = Omit<
  RecoveryOperationObservationV1,
  "observationDigest"
>;

export type RecoveryStatusScope =
  | Readonly<{ kind: "runtime" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

export type RecoveryCapabilityVerdict = "available" | "missing" | "incompatible";

export interface RecoveryCapabilityTruthV1 {
  readonly schemaVersion: 1;
  readonly manifestDigest: Sha256Digest;
  readonly negotiatedDigest: Sha256Digest;
  readonly verdicts: readonly Readonly<{
    request: RecoveryCapabilityRequestV1;
    verdict: RecoveryCapabilityVerdict;
  }>[];
  readonly truthDigest: Sha256Digest;
}

export type RecoveryCapabilityTruthSeedV1 = Omit<RecoveryCapabilityTruthV1, "truthDigest">;

export type RecoveryResourceReadVerdictV1<T> =
  | Readonly<{ kind: "found"; value: T }>
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "unavailable" }>;

export interface RecoveryResourceProjectionInputV1 {
  readonly sessionRef: ExactRef<"session">;
  readonly expectedRefs: readonly ExactRef<"result-resource">[];
  readonly reads: readonly Readonly<{
    ref: ExactRef<"result-resource">;
    published: RecoveryResourceReadVerdictV1<ResultResourcePublishedManifestV1>;
    control: RecoveryResourceReadVerdictV1<ResultResourceRetentionControlV1>;
  }>[];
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

export interface RecoveryClassifier {
  classify(input: Readonly<{
    observation: RecoveryOperationObservationV1;
    capabilities: RecoveryCapabilityTruthV1;
  }>): RecoveryClassification;
}

const ENCODER = new TextEncoder();
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_ATTEMPTS = 64;
const MAX_RESOURCES = 4_096;
const MAX_REASONS = 8;
const MAX_CAPABILITIES = 16;
const OBSERVATION_DOMAIN = "prologue-recovery-observation-v1";
const CLASSIFICATION_DOMAIN = "prologue-recovery-classification-v1";
const OPERATION_FACT_DOMAIN = "prologue-recovery-operation-fact-v1";
const ATTEMPT_FACT_DOMAIN = "prologue-recovery-attempt-fact-v1";
const ATTEMPT_SET_DOMAIN = "prologue-recovery-attempt-set-v1";
const EVENT_FACT_DOMAIN = "prologue-recovery-event-fact-v1";
const RESOURCE_FACT_DOMAIN = "prologue-recovery-resource-fact-v1";
const EXTERNAL_FACT_DOMAIN = "prologue-recovery-external-outcome-v1";
const COVERAGE_DOMAIN = "prologue-recovery-coverage-v1";
const CAPABILITY_SET_DOMAIN = "prologue-recovery-capability-set-v1";
const TRUTH_DOMAIN = "prologue-recovery-capability-truth-v1";
const RESOURCE_CONTROL_EVIDENCE_DOMAIN = "prologue-recovery-resource-control-evidence-v1";
const RESOURCE_BINDING_SET_DOMAIN = "prologue-recovery-resource-binding-set-v1";
const RESOURCE_STAGE_BINDING_DOMAIN = "prologue-recovery-resource-stage-binding-v1";
const RESOURCE_UNKNOWN_FACT_DOMAIN = "prologue-recovery-resource-unknown-fact-v1";

const REASON_PRIORITY: readonly RecoveryReasonCode[] = [
  "source_projection_incomplete",
  "required_capability_missing",
  "capability_manifest_drift",
  "operation_reconciliation_required",
  "attempt_outcome_unknown",
  "external_outcome_unknown",
  "resource_outcome_unknown",
  "event_gap_detected",
  "terminal_receipt_available",
  "terminal_operation_committed",
  "event_projection_pending",
  "resource_publish_pending",
  "current_runtime_active",
  "dispatch_proved_not_started",
  "attempt_prepared_no_dispatch",
  "operation_prepared_no_attempt",
  "resource_cleanup_pending",
  "orphan_reconciliation_pending",
];

const OPERATION_STATES = [
  "prepared", "running", "completed", "failed", "cancelled", "reconciliation_required",
] as const;
const ATTEMPT_STATES = [
  "prepared", "dispatched", "receiving", "committed", "failed", "cancelled", "unknown",
] as const;
const TERMINAL_OPERATION = new Set(["completed", "failed", "cancelled"]);
const TERMINAL_ATTEMPT = new Set(["committed", "failed", "cancelled"]);

type ErrorCode = "RECOVERY_EVIDENCE_CORRUPT";

class RecoveryClassifierError extends Error {
  declare readonly code: ErrorCode;
  declare readonly retry: "never";
  declare readonly recovery: "repair_storage";

  constructor() {
    super("RECOVERY_EVIDENCE_CORRUPT");
    Object.defineProperties(this, {
      name: { configurable: false, enumerable: false, value: "SessionOperationError", writable: false },
      stack: { configurable: false, enumerable: false, value: undefined, writable: false },
      code: { configurable: false, enumerable: true, value: "RECOVERY_EVIDENCE_CORRUPT", writable: false },
      retry: { configurable: false, enumerable: true, value: "never", writable: false },
      recovery: { configurable: false, enumerable: true, value: "repair_storage", writable: false },
    });
    Object.freeze(this);
  }
}

function corrupt(): never {
  throw new RecoveryClassifierError();
}

function frameBytes(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function frameUtf8(value: string): Uint8Array {
  return frameBytes(ENCODER.encode(value));
}

function concatFrames(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function digestFrames(parts: readonly Uint8Array[]): Sha256Digest {
  return sha256Digest(concatFrames(parts));
}

function decimal(value: number): string {
  if (!Number.isInteger(value) || Object.is(value, -0) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    return corrupt();
  }
  return value.toString(10);
}

function isDigest(value: unknown): value is Sha256Digest {
  return typeof value === "string" && DIGEST.test(value);
}

function isSafeInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && !Object.is(value, -0) && value >= min && value <= max;
}

function readExact(
  input: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > required.length + optional.length) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || (!required.includes(key) && !optional.includes(key))) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    if (required.some((key) => !values.has(key))) return undefined;
    return values;
  } catch {
    return undefined;
  }
}

function copyRef(input: unknown, kind: "operation"): ExactRef<"operation">;
function copyRef(input: unknown, kind: "attempt"): ExactRef<"attempt">;
function copyRef(input: unknown, kind: "session"): ExactRef<"session">;
function copyRef(input: unknown, kind: "event-stream"): ExactRef<"event-stream">;
function copyRef(input: unknown, kind: "result-resource"): ExactRef<"result-resource">;
function copyRef(
  input: unknown,
  kind: "operation" | "attempt" | "session" | "event-stream" | "result-resource",
): ExactRef<"operation" | "attempt" | "session" | "event-stream" | "result-resource"> {
  if (kind === "operation") {
    const verdict = validateOperationRef(input);
    if (verdict.status !== "valid") return corrupt();
    return Object.freeze({ ...verdict.ref });
  }
  if (kind === "attempt") {
    const verdict = validateAttemptRef(input);
    if (verdict.status !== "valid") return corrupt();
    return Object.freeze({ ...verdict.ref });
  }
  if (kind === "session" || kind === "result-resource") {
    const decoded = decodeExactRefV1(input, kind);
    if (decoded.status !== "ok") return corrupt();
    return Object.freeze({ ...decoded.value });
  }
  const decoded = decodeCanonicalEventRefV1(input, "event-stream");
  if (!decoded.ok) return corrupt();
  return Object.freeze({ ...decoded.value });
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function refKey(ref: ExactRef<string>): string {
  return `${ref.kind}\0${ref.id}\0${ref.revision}`;
}

function copyRequest(input: unknown): RecoveryCapabilityRequestV1 {
  const values = readExact(input, ["id", "minMajor", "minMinor", "required"]);
  if (!values) return corrupt();
  const id = values.get("id");
  const minMajor = values.get("minMajor");
  const minMinor = values.get("minMinor");
  const required = values.get("required");
  if (typeof id !== "string" || id.length < 1 || id.length > 128) return corrupt();
  if (!isSafeInteger(minMajor, 0, 1_000_000) || !isSafeInteger(minMinor, 0, 1_000_000)) return corrupt();
  if (typeof required !== "boolean") return corrupt();
  return Object.freeze({ id, minMajor, minMinor, required });
}

function requestKey(request: RecoveryCapabilityRequestV1): string {
  return `${request.id}\0${request.minMajor}\0${request.minMinor}\0${request.required ? "1" : "0"}`;
}

function frameRequest(request: RecoveryCapabilityRequestV1): Uint8Array {
  return concatFrames([
    frameUtf8(request.id),
    frameUtf8(decimal(request.minMajor)),
    frameUtf8(decimal(request.minMinor)),
    frameUtf8(request.required ? "1" : "0"),
  ]);
}

function capabilitySetDigest(requests: readonly RecoveryCapabilityRequestV1[]): Sha256Digest {
  const parts: Uint8Array[] = [frameUtf8(CAPABILITY_SET_DOMAIN)];
  for (const request of requests) parts.push(frameRequest(request));
  return digestFrames(parts);
}

function operationFactDigest(fact: RecoveryOperationFactV1): Sha256Digest {
  return digestFrames([
    frameUtf8(OPERATION_FACT_DOMAIN),
    frameUtf8(fact.ref.kind),
    frameUtf8(fact.ref.id),
    frameUtf8(decimal(fact.ref.revision)),
    frameUtf8(fact.sessionRef.kind),
    frameUtf8(fact.sessionRef.id),
    frameUtf8(decimal(fact.sessionRef.revision)),
    frameUtf8(fact.state),
    frameUtf8(decimal(fact.updatedAtMs)),
    frameUtf8(fact.aggregateDigest),
    frameUtf8(fact.terminalBindingDigest ?? "-"),
  ]);
}

function attemptFactDigest(fact: RecoveryAttemptFactV1): Sha256Digest {
  return digestFrames([
    frameUtf8(ATTEMPT_FACT_DOMAIN),
    frameUtf8(fact.ref.kind),
    frameUtf8(fact.ref.id),
    frameUtf8(decimal(fact.ref.revision)),
    frameUtf8(fact.operationRef.kind),
    frameUtf8(fact.operationRef.id),
    frameUtf8(decimal(fact.operationRef.revision)),
    frameUtf8(fact.state),
    frameUtf8(decimal(fact.ordinal)),
    frameUtf8(fact.aggregateDigest),
    frameUtf8(fact.dispatchFenceDigest ?? "-"),
    frameUtf8(fact.terminalBindingDigest ?? "-"),
  ]);
}

function attemptSetDigest(attempts: readonly RecoveryAttemptFactV1[]): Sha256Digest {
  const parts: Uint8Array[] = [frameUtf8(ATTEMPT_SET_DOMAIN)];
  for (const attempt of attempts) parts.push(frameUtf8(attemptFactDigest(attempt)));
  return digestFrames(parts);
}

function eventFactDigest(event: RecoveryEventSummaryV1): Sha256Digest {
  if (event.kind === "not-required") {
    return digestFrames([frameUtf8(EVENT_FACT_DOMAIN), frameUtf8("not-required")]);
  }
  if (event.kind === "complete") {
    return digestFrames([
      frameUtf8(EVENT_FACT_DOMAIN),
      frameUtf8("complete"),
      frameUtf8(event.streamRef.id),
      frameUtf8(decimal(event.streamRef.revision)),
      frameUtf8(event.lastSequence.toString(10)),
      frameUtf8(event.tailDigest),
      frameUtf8(event.terminalEventBindingDigest ?? "-"),
    ]);
  }
  if (event.kind === "projection-pending") {
    return digestFrames([
      frameUtf8(EVENT_FACT_DOMAIN),
      frameUtf8("projection-pending"),
      frameUtf8(event.streamRef.id),
      frameUtf8(decimal(event.streamRef.revision)),
      frameUtf8(event.intentDigest),
      frameUtf8(event.durableThroughSequence.toString(10)),
    ]);
  }
  return digestFrames([
    frameUtf8(EVENT_FACT_DOMAIN),
    frameUtf8("gap"),
    frameUtf8(event.streamRef.id),
    frameUtf8(decimal(event.streamRef.revision)),
    frameUtf8(event.reliablePrefixDigest),
    frameUtf8(event.gapDigest),
  ]);
}

function resourceFactDigest(resource: RecoveryResourceSummaryV1): Sha256Digest {
  if (resource.kind === "not-required") {
    return digestFrames([frameUtf8(RESOURCE_FACT_DOMAIN), frameUtf8("not-required")]);
  }
  if (resource.kind === "complete") {
    return digestFrames([
      frameUtf8(RESOURCE_FACT_DOMAIN),
      frameUtf8("complete"),
      frameUtf8(decimal(resource.publishedCount)),
      frameUtf8(resource.bindingSetDigest),
      frameUtf8(resource.staging),
    ]);
  }
  if (resource.kind === "publish-pending") {
    return digestFrames([
      frameUtf8(RESOURCE_FACT_DOMAIN),
      frameUtf8("publish-pending"),
      frameUtf8(resource.stageBindingDigest),
      frameUtf8(resource.terminalBindingDigest),
    ]);
  }
  if (resource.kind === "cleanup-pending") {
    return digestFrames([
      frameUtf8(RESOURCE_FACT_DOMAIN),
      frameUtf8("cleanup-pending"),
      frameUtf8(resource.bindingSetDigest),
    ]);
  }
  return digestFrames([
    frameUtf8(RESOURCE_FACT_DOMAIN),
    frameUtf8("outcome-unknown"),
    frameUtf8(resource.stageBindingDigest),
    frameUtf8(resource.unknownFactDigest),
  ]);
}

function externalOutcomeDigest(outcome: RecoveryExternalOutcomeV1): Sha256Digest {
  if (outcome.kind === "not-applicable") {
    return digestFrames([frameUtf8(EXTERNAL_FACT_DOMAIN), frameUtf8("not-applicable")]);
  }
  if (outcome.kind === "current-runtime-active") {
    return digestFrames([
      frameUtf8(EXTERNAL_FACT_DOMAIN),
      frameUtf8("current-runtime-active"),
      frameUtf8(outcome.dispatchFenceDigest),
      frameUtf8(outcome.livenessProofDigest),
    ]);
  }
  if (outcome.kind === "known-not-dispatched") {
    return digestFrames([
      frameUtf8(EXTERNAL_FACT_DOMAIN),
      frameUtf8("known-not-dispatched"),
      frameUtf8(outcome.dispatchFenceDigest),
      frameUtf8(outcome.proofDigest),
    ]);
  }
  if (outcome.kind === "terminal-receipt") {
    return digestFrames([
      frameUtf8(EXTERNAL_FACT_DOMAIN),
      frameUtf8("terminal-receipt"),
      frameUtf8(outcome.terminal),
      frameUtf8(outcome.dispatchFenceDigest),
      frameUtf8(outcome.receiptDigest),
      frameUtf8(outcome.terminalBindingDigest),
    ]);
  }
  return digestFrames([
    frameUtf8(EXTERNAL_FACT_DOMAIN),
    frameUtf8("outcome-unknown"),
    frameUtf8(outcome.dispatchFenceDigest),
    frameUtf8(outcome.unknownFactDigest),
  ]);
}

function coverageDigest(coverage: RecoverySourceCoverage): Sha256Digest {
  return digestFrames([
    frameUtf8(COVERAGE_DOMAIN),
    frameUtf8(coverage.operation),
    frameUtf8(coverage.event),
    frameUtf8(coverage.resource),
    frameUtf8(coverage.externalOutcome),
  ]);
}

function observationDigestOf(observation: RecoveryOperationObservationV1): Sha256Digest {
  const eventDigest = observation.coverage.event === "not-required" || observation.event.kind === "not-required"
    ? "-"
    : eventFactDigest(observation.event);
  const resourceDigest = observation.coverage.resource === "not-required" || observation.resource.kind === "not-required"
    ? "-"
    : resourceFactDigest(observation.resource);
  return digestFrames([
    frameUtf8(OBSERVATION_DOMAIN),
    frameUtf8(operationFactDigest(observation.operation)),
    frameUtf8(attemptSetDigest(observation.attempts)),
    frameUtf8(eventDigest),
    frameUtf8(resourceDigest),
    frameUtf8(externalOutcomeDigest(observation.externalOutcome)),
    frameUtf8(coverageDigest(observation.coverage)),
    frameUtf8(capabilitySetDigest(observation.requiredCapabilities)),
  ]);
}

function truthDigestOf(truth: RecoveryCapabilityTruthV1): Sha256Digest {
  const parts: Uint8Array[] = [
    frameUtf8(TRUTH_DOMAIN),
    frameUtf8(truth.manifestDigest),
    frameUtf8(truth.negotiatedDigest),
  ];
  for (const row of truth.verdicts) {
    parts.push(frameRequest(row.request), frameUtf8(row.verdict));
  }
  return digestFrames(parts);
}

function classificationDigestOf(
  context: RecoveryOperationObservationV1["context"],
  observationDigest: Sha256Digest,
  decision: RecoveryDecision,
  health: RecoveryHealth,
  reasons: readonly RecoveryReasonCode[],
): Sha256Digest {
  const parts: Uint8Array[] = [
    frameUtf8(CLASSIFICATION_DOMAIN),
    frameUtf8(context),
    frameUtf8(observationDigest),
    frameUtf8(decision),
    frameUtf8(health),
  ];
  for (const reason of reasons) parts.push(frameUtf8(reason));
  return digestFrames(parts);
}

function copyOperation(input: unknown): RecoveryOperationFactV1 {
  const values = readExact(
    input,
    ["schemaVersion", "ref", "sessionRef", "state", "updatedAtMs", "aggregateDigest"],
    ["terminalBindingDigest"],
  );
  if (!values || values.get("schemaVersion") !== 1) return corrupt();
  const state = values.get("state");
  const updatedAtMs = values.get("updatedAtMs");
  const aggregateDigest = values.get("aggregateDigest");
  if (!OPERATION_STATES.includes(state as typeof OPERATION_STATES[number])) return corrupt();
  if (!isSafeInteger(updatedAtMs, 0, Number.MAX_SAFE_INTEGER) || !isDigest(aggregateDigest)) return corrupt();
  const terminalBindingDigest = values.get("terminalBindingDigest");
  if (terminalBindingDigest !== undefined && !isDigest(terminalBindingDigest)) return corrupt();
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: copyRef(values.get("ref"), "operation"),
    sessionRef: copyRef(values.get("sessionRef"), "session"),
    state: state as RecoveryOperationFactV1["state"],
    updatedAtMs,
    aggregateDigest,
    ...(terminalBindingDigest === undefined ? {} : { terminalBindingDigest }),
  });
}

function copyAttempt(input: unknown, operationRef: ExactRef<"operation">): RecoveryAttemptFactV1 {
  const values = readExact(
    input,
    ["schemaVersion", "ref", "operationRef", "state", "ordinal", "aggregateDigest"],
    ["dispatchFenceDigest", "terminalBindingDigest"],
  );
  if (!values || values.get("schemaVersion") !== 1) return corrupt();
  const state = values.get("state");
  const ordinal = values.get("ordinal");
  const aggregateDigest = values.get("aggregateDigest");
  if (!ATTEMPT_STATES.includes(state as typeof ATTEMPT_STATES[number])) return corrupt();
  if (!isSafeInteger(ordinal, 1, MAX_ATTEMPTS) || !isDigest(aggregateDigest)) return corrupt();
  const attemptOperation = copyRef(values.get("operationRef"), "operation");
  if (!refsEqual(attemptOperation, operationRef)) return corrupt();
  const dispatchFenceDigest = values.get("dispatchFenceDigest");
  const terminalBindingDigest = values.get("terminalBindingDigest");
  if (dispatchFenceDigest !== undefined && !isDigest(dispatchFenceDigest)) return corrupt();
  if (terminalBindingDigest !== undefined && !isDigest(terminalBindingDigest)) return corrupt();
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: copyRef(values.get("ref"), "attempt"),
    operationRef: attemptOperation,
    state: state as RecoveryAttemptFactV1["state"],
    ordinal,
    aggregateDigest,
    ...(dispatchFenceDigest === undefined ? {} : { dispatchFenceDigest }),
    ...(terminalBindingDigest === undefined ? {} : { terminalBindingDigest }),
  });
}

function copyEvent(input: unknown): RecoveryEventSummaryV1 {
  const values = readExact(
    input,
    ["kind"],
    ["streamRef", "lastSequence", "tailDigest", "terminalEventBindingDigest", "intentDigest", "durableThroughSequence", "reliablePrefixDigest", "gapDigest"],
  );
  if (!values) return corrupt();
  const kind = values.get("kind");
  if (kind === "not-required") {
    if (values.size !== 1) return corrupt();
    return Object.freeze({ kind: "not-required" });
  }
  const streamRef = copyRef(values.get("streamRef"), "event-stream");
  if (kind === "complete") {
    const lastSequence = values.get("lastSequence");
    const tailDigest = values.get("tailDigest");
    const terminalEventBindingDigest = values.get("terminalEventBindingDigest");
    if (typeof lastSequence !== "bigint" || lastSequence < 1n || !isDigest(tailDigest)) return corrupt();
    if (terminalEventBindingDigest !== undefined && !isDigest(terminalEventBindingDigest)) return corrupt();
    return Object.freeze({
      kind: "complete",
      streamRef,
      lastSequence,
      tailDigest,
      ...(terminalEventBindingDigest === undefined ? {} : { terminalEventBindingDigest }),
    });
  }
  if (kind === "projection-pending") {
    const intentDigest = values.get("intentDigest");
    const durableThroughSequence = values.get("durableThroughSequence");
    if (!isDigest(intentDigest) || typeof durableThroughSequence !== "bigint" || durableThroughSequence < 0n) {
      return corrupt();
    }
    return Object.freeze({ kind: "projection-pending", streamRef, intentDigest, durableThroughSequence });
  }
  if (kind === "gap") {
    const reliablePrefixDigest = values.get("reliablePrefixDigest");
    const gapDigest = values.get("gapDigest");
    if (!isDigest(reliablePrefixDigest) || !isDigest(gapDigest)) return corrupt();
    return Object.freeze({ kind: "gap", streamRef, reliablePrefixDigest, gapDigest });
  }
  return corrupt();
}

function copyResource(input: unknown): RecoveryResourceSummaryV1 {
  const values = readExact(
    input,
    ["kind"],
    ["publishedCount", "bindingSetDigest", "staging", "stageBindingDigest", "terminalBindingDigest", "unknownFactDigest"],
  );
  if (!values) return corrupt();
  const kind = values.get("kind");
  if (kind === "not-required") {
    if (values.size !== 1) return corrupt();
    return Object.freeze({ kind: "not-required" });
  }
  if (kind === "complete") {
    const publishedCount = values.get("publishedCount");
    const bindingSetDigest = values.get("bindingSetDigest");
    const staging = values.get("staging");
    if (!isSafeInteger(publishedCount, 0, MAX_RESOURCES) || !isDigest(bindingSetDigest)) return corrupt();
    if (staging !== "none" && staging !== "writing" && staging !== "releasable") return corrupt();
    return Object.freeze({ kind: "complete", publishedCount, bindingSetDigest, staging });
  }
  if (kind === "publish-pending") {
    const stageBindingDigest = values.get("stageBindingDigest");
    const terminalBindingDigest = values.get("terminalBindingDigest");
    if (!isDigest(stageBindingDigest) || !isDigest(terminalBindingDigest)) return corrupt();
    return Object.freeze({ kind: "publish-pending", stageBindingDigest, terminalBindingDigest });
  }
  if (kind === "cleanup-pending") {
    const bindingSetDigest = values.get("bindingSetDigest");
    if (!isDigest(bindingSetDigest)) return corrupt();
    return Object.freeze({ kind: "cleanup-pending", bindingSetDigest });
  }
  if (kind === "outcome-unknown") {
    const stageBindingDigest = values.get("stageBindingDigest");
    const unknownFactDigest = values.get("unknownFactDigest");
    if (!isDigest(stageBindingDigest) || !isDigest(unknownFactDigest)) return corrupt();
    return Object.freeze({ kind: "outcome-unknown", stageBindingDigest, unknownFactDigest });
  }
  return corrupt();
}

function copyExternal(input: unknown): RecoveryExternalOutcomeV1 {
  const values = readExact(
    input,
    ["kind"],
    ["dispatchFenceDigest", "livenessProofDigest", "proofDigest", "terminal", "receiptDigest", "terminalBindingDigest", "unknownFactDigest"],
  );
  if (!values) return corrupt();
  const kind = values.get("kind");
  if (kind === "not-applicable") {
    if (values.size !== 1) return corrupt();
    return Object.freeze({ kind: "not-applicable" });
  }
  const dispatchFenceDigest = values.get("dispatchFenceDigest");
  if (!isDigest(dispatchFenceDigest)) return corrupt();
  if (kind === "current-runtime-active") {
    const livenessProofDigest = values.get("livenessProofDigest");
    if (!isDigest(livenessProofDigest)) return corrupt();
    return Object.freeze({ kind: "current-runtime-active", dispatchFenceDigest, livenessProofDigest });
  }
  if (kind === "known-not-dispatched") {
    const proofDigest = values.get("proofDigest");
    if (!isDigest(proofDigest)) return corrupt();
    return Object.freeze({ kind: "known-not-dispatched", dispatchFenceDigest, proofDigest });
  }
  if (kind === "terminal-receipt") {
    const terminal = values.get("terminal");
    const receiptDigest = values.get("receiptDigest");
    const terminalBindingDigest = values.get("terminalBindingDigest");
    if (terminal !== "completed" && terminal !== "failed" && terminal !== "cancelled") return corrupt();
    if (!isDigest(receiptDigest) || !isDigest(terminalBindingDigest)) return corrupt();
    return Object.freeze({ kind: "terminal-receipt", terminal, dispatchFenceDigest, receiptDigest, terminalBindingDigest });
  }
  if (kind === "outcome-unknown") {
    const unknownFactDigest = values.get("unknownFactDigest");
    if (!isDigest(unknownFactDigest)) return corrupt();
    return Object.freeze({ kind: "outcome-unknown", dispatchFenceDigest, unknownFactDigest });
  }
  return corrupt();
}

function copyCoverage(input: unknown): RecoverySourceCoverage {
  const values = readExact(input, ["operation", "event", "resource", "externalOutcome"]);
  if (!values || values.get("operation") !== "complete") return corrupt();
  const event = values.get("event");
  const resource = values.get("resource");
  const externalOutcome = values.get("externalOutcome");
  if (event !== "complete" && event !== "pending" && event !== "not-required" && event !== "unavailable") {
    return corrupt();
  }
  if (resource !== "complete" && resource !== "not-required" && resource !== "unavailable") return corrupt();
  if (externalOutcome !== "complete" && externalOutcome !== "not-required" && externalOutcome !== "unavailable") {
    return corrupt();
  }
  return Object.freeze({ operation: "complete", event, resource, externalOutcome });
}

function copyObservation(input: unknown): RecoveryOperationObservationV1 {
  const values = readExact(
    input,
    [
      "schemaVersion", "context", "operation", "attempts", "externalOutcome",
      "event", "resource", "coverage", "requiredCapabilities", "observationDigest",
    ],
    ["controllingAttemptRef", "dispatchManifestDigest"],
  );
  if (!values || values.get("schemaVersion") !== 1) return corrupt();
  const context = values.get("context");
  if (context !== "startup" && context !== "live") return corrupt();
  const operation = copyOperation(values.get("operation"));
  const attemptsInput = values.get("attempts");
  if (!Array.isArray(attemptsInput) || attemptsInput.length > MAX_ATTEMPTS) return corrupt();
  const attempts = attemptsInput.map((item) => copyAttempt(item, operation.ref));
  const seen = new Set<string>();
  let previousOrdinal = 0;
  let controllingCount = 0;
  for (const attempt of attempts) {
    if (attempt.ordinal <= previousOrdinal) return corrupt();
    previousOrdinal = attempt.ordinal;
    const key = `${attempt.ref.id}:${attempt.ref.revision}`;
    if (seen.has(key)) return corrupt();
    seen.add(key);
    if (!TERMINAL_ATTEMPT.has(attempt.state)) controllingCount += 1;
  }
  if (controllingCount > 1) return corrupt();
  const controllingAttemptRefRaw = values.get("controllingAttemptRef");
  let controllingAttemptRef: ExactRef<"attempt"> | undefined;
  if (controllingAttemptRefRaw !== undefined) {
    controllingAttemptRef = copyRef(controllingAttemptRefRaw, "attempt");
    if (!attempts.some((attempt) => refsEqual(attempt.ref, controllingAttemptRef!))) return corrupt();
  } else if (controllingCount === 1) {
    return corrupt();
  }
  const requiredRaw = values.get("requiredCapabilities");
  if (!Array.isArray(requiredRaw) || requiredRaw.length > MAX_CAPABILITIES) return corrupt();
  const requiredCapabilities = requiredRaw.map((item) => copyRequest(item));
  for (let index = 1; index < requiredCapabilities.length; index += 1) {
    if (requestKey(requiredCapabilities[index]!) <= requestKey(requiredCapabilities[index - 1]!)) return corrupt();
  }
  const dispatchManifestDigest = values.get("dispatchManifestDigest");
  if (dispatchManifestDigest !== undefined && !isDigest(dispatchManifestDigest)) return corrupt();
  const observationDigest = values.get("observationDigest");
  if (!isDigest(observationDigest)) return corrupt();
  const observation = Object.freeze({
    schemaVersion: 1 as const,
    context,
    operation,
    attempts: Object.freeze(attempts),
    ...(controllingAttemptRef === undefined ? {} : { controllingAttemptRef }),
    externalOutcome: copyExternal(values.get("externalOutcome")),
    event: copyEvent(values.get("event")),
    resource: copyResource(values.get("resource")),
    coverage: copyCoverage(values.get("coverage")),
    requiredCapabilities: Object.freeze(requiredCapabilities),
    ...(dispatchManifestDigest === undefined ? {} : { dispatchManifestDigest }),
    observationDigest,
  });
  if (observationDigestOf(observation) !== observationDigest) return corrupt();
  const eventRequired = observation.coverage.event !== "not-required";
  if (eventRequired === (observation.event.kind === "not-required")) return corrupt();
  if ((observation.coverage.event === "pending") !== (observation.event.kind === "projection-pending")) {
    return corrupt();
  }
  const resourceRequired = observation.coverage.resource !== "not-required";
  if (resourceRequired === (observation.resource.kind === "not-required")) return corrupt();
  if ((observation.coverage.externalOutcome === "not-required") !== (observation.externalOutcome.kind === "not-applicable")) {
    return corrupt();
  }
  return observation;
}

function copyTruth(input: unknown): RecoveryCapabilityTruthV1 {
  const values = readExact(input, ["schemaVersion", "manifestDigest", "negotiatedDigest", "verdicts", "truthDigest"]);
  if (!values || values.get("schemaVersion") !== 1) return corrupt();
  const manifestDigest = values.get("manifestDigest");
  const negotiatedDigest = values.get("negotiatedDigest");
  const truthDigest = values.get("truthDigest");
  const verdictsRaw = values.get("verdicts");
  if (!isDigest(manifestDigest) || !isDigest(negotiatedDigest) || !isDigest(truthDigest)) return corrupt();
  if (!Array.isArray(verdictsRaw) || verdictsRaw.length > MAX_CAPABILITIES) return corrupt();
  const verdicts = verdictsRaw.map((row) => {
    const rowValues = readExact(row, ["request", "verdict"]);
    if (!rowValues) return corrupt();
    const verdict = rowValues.get("verdict");
    if (verdict !== "available" && verdict !== "missing" && verdict !== "incompatible") return corrupt();
    return Object.freeze({ request: copyRequest(rowValues.get("request")), verdict });
  });
  const truth = Object.freeze({
    schemaVersion: 1 as const,
    manifestDigest,
    negotiatedDigest,
    verdicts: Object.freeze(verdicts),
    truthDigest,
  });
  if (truthDigestOf(truth) !== truthDigest) return corrupt();
  return truth;
}

function decide(
  observation: RecoveryOperationObservationV1,
  capabilities: RecoveryCapabilityTruthV1,
): RecoveryClassification {
  if (observation.requiredCapabilities.length !== capabilities.verdicts.length) return corrupt();
  for (let index = 0; index < observation.requiredCapabilities.length; index += 1) {
    if (requestKey(observation.requiredCapabilities[index]!) !== requestKey(capabilities.verdicts[index]!.request)) {
      return corrupt();
    }
  }

  const coverageIncomplete =
    observation.coverage.event === "unavailable" ||
    observation.coverage.resource === "unavailable" ||
    observation.coverage.externalOutcome === "unavailable";
  const capabilityMissing = capabilities.verdicts.some((row) =>
    row.request.required && row.verdict !== "available");
  const manifestDrift = observation.dispatchManifestDigest !== undefined &&
    observation.dispatchManifestDigest !== capabilities.manifestDigest;
  const controlling = observation.controllingAttemptRef
    ? observation.attempts.find((attempt) => refsEqual(attempt.ref, observation.controllingAttemptRef!))
    : undefined;
  if (observation.controllingAttemptRef && !controlling) return corrupt();
  if (TERMINAL_OPERATION.has(observation.operation.state) &&
    observation.attempts.some((attempt) => !TERMINAL_ATTEMPT.has(attempt.state))) {
    return corrupt();
  }
  const outcomeFence = "dispatchFenceDigest" in observation.externalOutcome
    ? observation.externalOutcome.dispatchFenceDigest
    : undefined;
  if (controlling?.dispatchFenceDigest !== undefined && outcomeFence !== undefined &&
    controlling.dispatchFenceDigest !== outcomeFence) {
    return corrupt();
  }

  const operationTerminal = TERMINAL_OPERATION.has(observation.operation.state);
  const attemptTerminal = controlling ? TERMINAL_ATTEMPT.has(controlling.state) : observation.attempts.length === 0 && operationTerminal;
  const terminalReceipt = observation.externalOutcome.kind === "terminal-receipt";
  const retryableFailed = observation.operation.state === "running" && controlling?.state === "failed" &&
    controlling.terminalBindingDigest !== undefined;
  const retryableFailedEvidence = retryableFailed && (
    (controlling.dispatchFenceDigest === undefined && observation.externalOutcome.kind === "not-applicable") ||
    (controlling.dispatchFenceDigest !== undefined && observation.externalOutcome.kind === "terminal-receipt" &&
      observation.externalOutcome.terminal === "failed" &&
      observation.externalOutcome.dispatchFenceDigest === controlling.dispatchFenceDigest &&
      observation.externalOutcome.receiptDigest === controlling.terminalBindingDigest &&
      observation.externalOutcome.terminalBindingDigest === controlling.terminalBindingDigest)
  );
  const terminalLocalComplete = (operationTerminal && (attemptTerminal || observation.attempts.length === 0) &&
    observation.operation.terminalBindingDigest !== undefined &&
    (controlling === undefined || controlling.terminalBindingDigest === observation.operation.terminalBindingDigest ||
      (terminalReceipt && observation.externalOutcome.kind === "terminal-receipt" &&
        observation.externalOutcome.terminalBindingDigest === observation.operation.terminalBindingDigest))) ||
    (!operationTerminal && terminalReceipt &&
      observation.externalOutcome.kind === "terminal-receipt" &&
      observation.operation.terminalBindingDigest === observation.externalOutcome.terminalBindingDigest &&
      observation.resource.kind !== "outcome-unknown");

  const reasons = new Set<RecoveryReasonCode>();
  if (coverageIncomplete) reasons.add("source_projection_incomplete");
  if (capabilityMissing) reasons.add("required_capability_missing");
  if (manifestDrift) reasons.add("capability_manifest_drift");
  if (observation.operation.state === "reconciliation_required") reasons.add("operation_reconciliation_required");
  if (controlling?.state === "unknown") reasons.add("attempt_outcome_unknown");
  if (observation.externalOutcome.kind === "outcome-unknown") reasons.add("external_outcome_unknown");
  if (observation.resource.kind === "outcome-unknown") {
    reasons.add("resource_outcome_unknown");
    reasons.add("orphan_reconciliation_pending");
  }
  if (observation.event.kind === "gap") reasons.add("event_gap_detected");
  if (terminalReceipt) reasons.add("terminal_receipt_available");
  if (operationTerminal && attemptTerminal) reasons.add("terminal_operation_committed");
  if (observation.event.kind === "projection-pending") reasons.add("event_projection_pending");
  if (observation.resource.kind === "publish-pending") reasons.add("resource_publish_pending");
  if (observation.externalOutcome.kind === "current-runtime-active") reasons.add("current_runtime_active");
  if (observation.externalOutcome.kind === "known-not-dispatched") reasons.add("dispatch_proved_not_started");
  if (controlling?.state === "prepared" && controlling.dispatchFenceDigest === undefined &&
    observation.externalOutcome.kind === "not-applicable") {
    reasons.add("attempt_prepared_no_dispatch");
  }
  if (observation.operation.state === "prepared" && observation.attempts.length === 0 &&
    observation.externalOutcome.kind === "not-applicable") {
    reasons.add("operation_prepared_no_attempt");
  }
  if (observation.resource.kind === "cleanup-pending") reasons.add("resource_cleanup_pending");

  let decision: RecoveryDecision;
  if ((coverageIncomplete || capabilityMissing || manifestDrift) && !terminalLocalComplete) {
    decision = "reconciliation_required";
  } else if (observation.operation.state === "reconciliation_required" || controlling?.state === "unknown") {
    decision = "reconciliation_required";
  } else if (
    observation.externalOutcome.kind === "outcome-unknown" ||
    observation.resource.kind === "outcome-unknown" ||
    observation.event.kind === "gap"
  ) {
    decision = "reconciliation_required";
  } else if (retryableFailedEvidence) {
    decision = "resumable";
  } else if (operationTerminal && (attemptTerminal || observation.attempts.length === 0)) {
    if (!terminalLocalComplete) return corrupt();
    decision = "terminal_local";
  } else if (!operationTerminal && terminalReceipt && terminalLocalComplete) {
    decision = "terminal_local";
  } else if (
    observation.context === "live" &&
    observation.externalOutcome.kind === "current-runtime-active"
  ) {
    decision = "resumable";
  } else if (observation.externalOutcome.kind === "known-not-dispatched") {
    decision = "resumable";
  } else if (
    controlling?.state === "prepared" &&
    controlling.dispatchFenceDigest === undefined &&
    observation.externalOutcome.kind === "not-applicable"
  ) {
    decision = "resumable";
  } else if (
    observation.operation.state === "prepared" &&
    observation.attempts.length === 0 &&
    observation.externalOutcome.kind === "not-applicable"
  ) {
    decision = "resumable";
  } else if (controlling?.dispatchFenceDigest !== undefined || observation.externalOutcome.kind !== "not-applicable") {
    decision = "reconciliation_required";
    reasons.add("external_outcome_unknown");
  } else {
    decision = "reconciliation_required";
  }

  const health: RecoveryHealth = coverageIncomplete || capabilityMissing || manifestDrift ? "degraded" : "complete";
  const ordered = REASON_PRIORITY.filter((reason) => reasons.has(reason)).slice(0, MAX_REASONS);
  const observationDigest = observation.observationDigest;
  return Object.freeze({
    operationRef: Object.freeze({ ...observation.operation.ref }),
    ...(controlling === undefined ? {} : { attemptRef: Object.freeze({ ...controlling.ref }) }),
    decision,
    health,
    reasonCodes: Object.freeze(ordered),
    observationDigest,
    classificationDigest: classificationDigestOf(
      observation.context,
      observationDigest,
      decision,
      health,
      ordered,
    ),
  });
}

function copyObservationSeed(input: unknown): RecoveryOperationObservationSeedV1 {
  const values = readExact(
    input,
    [
      "schemaVersion", "context", "operation", "attempts", "externalOutcome",
      "event", "resource", "coverage", "requiredCapabilities",
    ],
    ["controllingAttemptRef", "dispatchManifestDigest"],
  );
  if (!values || values.get("schemaVersion") !== 1) return corrupt();
  const context = values.get("context");
  if (context !== "startup" && context !== "live") return corrupt();
  const operation = copyOperation(values.get("operation"));
  const attemptsRaw = values.get("attempts");
  if (!Array.isArray(attemptsRaw) || attemptsRaw.length > MAX_ATTEMPTS) return corrupt();
  const attempts = attemptsRaw.map((item) => copyAttempt(item, operation.ref));
  const seen = new Set<string>();
  let previousOrdinal = 0;
  const nonterminal: RecoveryAttemptFactV1[] = [];
  for (const attempt of attempts) {
    if (attempt.ordinal <= previousOrdinal || seen.has(refKey(attempt.ref))) return corrupt();
    previousOrdinal = attempt.ordinal;
    seen.add(refKey(attempt.ref));
    if (!TERMINAL_ATTEMPT.has(attempt.state)) nonterminal.push(attempt);
  }
  if (nonterminal.length > 1) return corrupt();
  const controllingRaw = values.get("controllingAttemptRef");
  const expectedControlling = nonterminal[0] ?? attempts.at(-1);
  const controllingAttemptRef = controllingRaw === undefined
    ? undefined
    : copyRef(controllingRaw, "attempt");
  if ((expectedControlling === undefined) !== (controllingAttemptRef === undefined) ||
    (expectedControlling && controllingAttemptRef && !refsEqual(expectedControlling.ref, controllingAttemptRef))) {
    return corrupt();
  }
  if (nonterminal.length === 1 && nonterminal[0] !== attempts.at(-1)) return corrupt();
  const requiredRaw = values.get("requiredCapabilities");
  if (!Array.isArray(requiredRaw) || requiredRaw.length > MAX_CAPABILITIES) return corrupt();
  const requiredCapabilities = requiredRaw.map(copyRequest);
  for (let index = 1; index < requiredCapabilities.length; index += 1) {
    if (requestKey(requiredCapabilities[index]!) <= requestKey(requiredCapabilities[index - 1]!)) return corrupt();
  }
  const dispatchManifestDigest = values.get("dispatchManifestDigest");
  if (dispatchManifestDigest !== undefined && !isDigest(dispatchManifestDigest)) return corrupt();
  const seed = Object.freeze({
    schemaVersion: 1 as const,
    context,
    operation,
    attempts: Object.freeze(attempts),
    ...(controllingAttemptRef === undefined ? {} : { controllingAttemptRef }),
    externalOutcome: copyExternal(values.get("externalOutcome")),
    event: copyEvent(values.get("event")),
    resource: copyResource(values.get("resource")),
    coverage: copyCoverage(values.get("coverage")),
    requiredCapabilities: Object.freeze(requiredCapabilities),
    ...(dispatchManifestDigest === undefined ? {} : { dispatchManifestDigest }),
  });
  const eventRequired = seed.coverage.event !== "not-required";
  if (eventRequired === (seed.event.kind === "not-required") ||
    ((seed.coverage.event === "pending") !== (seed.event.kind === "projection-pending"))) return corrupt();
  const resourceRequired = seed.coverage.resource !== "not-required";
  if (resourceRequired === (seed.resource.kind === "not-required") ||
    ((seed.coverage.externalOutcome === "not-required") !== (seed.externalOutcome.kind === "not-applicable"))) {
    return corrupt();
  }
  return seed;
}

export function buildRecoveryOperationObservationV1(
  input: RecoveryOperationObservationSeedV1,
): RecoveryOperationObservationV1 {
  const seed = copyObservationSeed(input);
  const candidate = Object.freeze({ ...seed, observationDigest: DIGEST_ZERO });
  return Object.freeze({ ...seed, observationDigest: observationDigestOf(candidate) });
}

export function buildRecoveryCapabilityTruthV1(
  input: RecoveryCapabilityTruthSeedV1,
): RecoveryCapabilityTruthV1 {
  const values = readExact(input, ["schemaVersion", "manifestDigest", "negotiatedDigest", "verdicts"]);
  if (!values || values.get("schemaVersion") !== 1) return corrupt();
  const manifestDigest = values.get("manifestDigest");
  const negotiatedDigest = values.get("negotiatedDigest");
  const verdictsRaw = values.get("verdicts");
  if (!isDigest(manifestDigest) || !isDigest(negotiatedDigest) || !Array.isArray(verdictsRaw) ||
    verdictsRaw.length > MAX_CAPABILITIES) return corrupt();
  const verdicts = verdictsRaw.map((row) => {
    const rowValues = readExact(row, ["request", "verdict"]);
    if (!rowValues) return corrupt();
    const verdict = rowValues.get("verdict");
    if (verdict !== "available" && verdict !== "missing" && verdict !== "incompatible") return corrupt();
    return Object.freeze({ request: copyRequest(rowValues.get("request")), verdict });
  });
  const seed = Object.freeze({
    schemaVersion: 1 as const,
    manifestDigest,
    negotiatedDigest,
    verdicts: Object.freeze(verdicts),
  });
  return Object.freeze({ ...seed, truthDigest: truthDigestOf({ ...seed, truthDigest: DIGEST_ZERO }) });
}

const DIGEST_ZERO = "sha256:0000000000000000000000000000000000000000000000000000000000000000" as Sha256Digest;

function controlEvidenceDigest(
  ref: ExactRef<"result-resource">,
  control: RecoveryResourceReadVerdictV1<ResultResourceRetentionControlV1>,
): Sha256Digest | undefined {
  if (control.kind !== "found") return undefined;
  const value = control.value;
  return digestFrames([
    frameUtf8(RESOURCE_CONTROL_EVIDENCE_DOMAIN),
    frameUtf8(ref.kind), frameUtf8(ref.id), frameUtf8(decimal(ref.revision)),
    frameUtf8(value.sessionRef.kind), frameUtf8(value.sessionRef.id), frameUtf8(decimal(value.sessionRef.revision)),
    frameUtf8(value.manifestDigest), frameUtf8(decimal(value.retentionRevision)), frameUtf8(value.retention.kind),
    frameUtf8(value.retention.kind === "until" ? decimal(value.retention.expiresAtMs) : "-"),
    frameUtf8(decimal(value.updatedAtMs)), frameUtf8(value.state),
    frameUtf8(value.state === "available" ? "-" : value.purgeCommandFingerprint),
    frameUtf8(value.state === "available" ? "-" : value.purgeGuardDigest),
    frameUtf8(value.state === "purging" ? decimal(value.preparedAtMs) : "-"),
    frameUtf8(value.state === "purging" ? value.keyDestruction : "-"),
    frameUtf8(value.state === "purged" ? "true" : "-"),
    frameUtf8(value.state === "purged" ? value.cleanup : "-"),
    frameUtf8(value.state === "purged" ? decimal(value.purgedAtMs) : "-"),
  ]);
}

export function buildRecoveryResourceProjectionV1(
  input: RecoveryResourceProjectionInputV1,
): Readonly<{
  resource: RecoveryResourceSummaryV1;
  coverage: "complete" | "not-required" | "unavailable";
}> {
  const values = readExact(input, ["sessionRef", "expectedRefs", "reads"]);
  if (!values) return corrupt();
  const sessionRef = copyRef(values.get("sessionRef"), "session");
  const expectedRaw = values.get("expectedRefs");
  const readsRaw = values.get("reads");
  if (!Array.isArray(expectedRaw) || !Array.isArray(readsRaw) || expectedRaw.length > MAX_RESOURCES ||
    readsRaw.length !== expectedRaw.length) return corrupt();
  const expectedRefs = expectedRaw.map((ref) => copyRef(ref, "result-resource"));
  for (let index = 0; index < expectedRefs.length; index += 1) {
    const current = expectedRefs[index]!;
    const prior = expectedRefs[index - 1];
    if (prior && (prior.id > current.id || (prior.id === current.id && prior.revision >= current.revision))) return corrupt();
  }
  type Row = Readonly<{
    ref: ExactRef<"result-resource">;
    published: RecoveryResourceReadVerdictV1<ResultResourcePublishedManifestV1>;
    control: RecoveryResourceReadVerdictV1<ResultResourceRetentionControlV1>;
    controlDigest?: Sha256Digest;
  }>;
  const rows: Row[] = readsRaw.map((raw, index) => {
    const rowValues = readExact(raw, ["ref", "published", "control"]);
    if (!rowValues) return corrupt();
    const ref = copyRef(rowValues.get("ref"), "result-resource");
    if (!refsEqual(ref, expectedRefs[index]!)) return corrupt();
    const copyVerdict = <T>(value: unknown, validate: (candidate: unknown) => T): RecoveryResourceReadVerdictV1<T> => {
      const verdict = readExact(value, ["kind"], ["value"]);
      const kind = verdict?.get("kind");
      if (kind === "absent" || kind === "unavailable") {
        if (verdict?.size !== 1) return corrupt();
        return Object.freeze({ kind });
      }
      if (kind !== "found" || verdict?.size !== 2) return corrupt();
      try {
        return Object.freeze({ kind: "found", value: validate(verdict.get("value")) });
      } catch {
        return corrupt();
      }
    };
    const published = copyVerdict(rowValues.get("published"), validateResultResourcePublishedManifest);
    const control = copyVerdict(rowValues.get("control"), validateResultResourceRetentionControl);
    if (published.kind === "found" && (!refsEqual(published.value.ref, ref) ||
      !refsEqual(published.value.sessionRef, sessionRef))) return corrupt();
    if (control.kind === "found" && (!refsEqual(control.value.ref, ref) ||
      !refsEqual(control.value.sessionRef, sessionRef))) return corrupt();
    if (published.kind === "found" && control.kind === "found" &&
      published.value.manifestDigest !== control.value.manifestDigest) return corrupt();
    const digest = controlEvidenceDigest(ref, control);
    return Object.freeze({ ref, published, control, ...(digest ? { controlDigest: digest } : {}) });
  });
  const bindingParts: Uint8Array[] = [frameUtf8(RESOURCE_BINDING_SET_DOMAIN), frameUtf8(decimal(rows.length))];
  for (const row of rows) {
    bindingParts.push(
      frameUtf8(row.ref.kind), frameUtf8(row.ref.id), frameUtf8(decimal(row.ref.revision)),
      frameUtf8(row.published.kind),
      frameUtf8(row.published.kind === "found" ? row.published.value.manifestDigest : "-"),
      frameUtf8(row.control.kind), frameUtf8(row.controlDigest ?? "-"),
    );
  }
  const bindingSetDigest = digestFrames(bindingParts);
  const stageBindingDigest = digestFrames([
    frameUtf8(RESOURCE_STAGE_BINDING_DOMAIN),
    frameUtf8(sessionRef.kind), frameUtf8(sessionRef.id), frameUtf8(decimal(sessionRef.revision)),
    frameUtf8(bindingSetDigest),
  ]);
  const unknown: Readonly<{ ref: ExactRef<"result-resource">; reason: string }>[] = [];
  for (const row of rows) {
    if (row.published.kind === "unavailable") unknown.push({ ref: row.ref, reason: "published-unavailable" });
    if (row.control.kind === "unavailable") unknown.push({ ref: row.ref, reason: "control-unavailable" });
    if (row.published.kind === "absent") unknown.push({ ref: row.ref, reason: "published-absent" });
    if (row.control.kind === "absent") unknown.push({ ref: row.ref, reason: "control-absent" });
    if (row.control.kind === "found" && row.control.value.state === "purged" && row.control.value.cleanup === "complete") {
      unknown.push({ ref: row.ref, reason: "purged-complete" });
    }
  }
  if (unknown.length > 0) {
    const parts: Uint8Array[] = [frameUtf8(RESOURCE_UNKNOWN_FACT_DOMAIN), frameUtf8(stageBindingDigest), frameUtf8(decimal(unknown.length))];
    for (const item of unknown) parts.push(
      frameUtf8(item.ref.kind), frameUtf8(item.ref.id), frameUtf8(decimal(item.ref.revision)), frameUtf8(item.reason),
    );
    return Object.freeze({
      resource: Object.freeze({ kind: "outcome-unknown", stageBindingDigest, unknownFactDigest: digestFrames(parts) }),
      coverage: "unavailable",
    });
  }
  if (rows.some((row) => row.control.kind === "found" &&
    (row.control.value.state === "purging" ||
      (row.control.value.state === "purged" && row.control.value.cleanup === "pending")))) {
    return Object.freeze({ resource: Object.freeze({ kind: "cleanup-pending", bindingSetDigest }), coverage: "complete" });
  }
  if (rows.length === 0) return Object.freeze({ resource: Object.freeze({ kind: "not-required" }), coverage: "not-required" });
  if (!rows.every((row) => row.published.kind === "found" && row.control.kind === "found" &&
    row.control.value.state === "available")) return corrupt();
  return Object.freeze({
    resource: Object.freeze({ kind: "complete", publishedCount: rows.length, bindingSetDigest, staging: "none" }),
    coverage: "complete",
  });
}

export function createRecoveryClassifier(): RecoveryClassifier {
  return Object.freeze({
    classify(input: Readonly<{
      observation: RecoveryOperationObservationV1;
      capabilities: RecoveryCapabilityTruthV1;
    }>): RecoveryClassification {
      const values = readExact(input, ["observation", "capabilities"]);
      if (!values) return corrupt();
      const observation = copyObservation(values.get("observation"));
      const capabilities = copyTruth(values.get("capabilities"));
      return Object.freeze(decide(observation, capabilities));
    },
  });
}
