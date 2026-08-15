import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../host/errors.js";
import { deriveOwnerNamespaceDigest, validateAppIdentity } from "../../kernel/identity.js";
import type { ClockPort, HostCapabilityRequest } from "../../host/contract.js";
import type { ExactRef, RuntimeIdentity } from "../../kernel/identity.js";
import type { OperationStoredRecordV1 } from "../../session/ports/operation-repository.js";
import type { ResultResourcePublishedManifestV1, Sha256Digest } from "../../session/domain/result-resource.js";
import type { ResultResourceRetentionControlV1 } from "../../session/domain/result-resource.js";
import type {
  RecoveryAttemptFactV1,
  RecoveryCapabilityTruthV1,
  RecoveryEventSummaryV1,
  RecoveryExternalOutcomeV1,
  RecoveryInspectionContext,
  RecoveryOperationFactV1,
  RecoveryOperationObservationV1,
  RecoveryResourceSummaryV1,
  RecoverySourceCoverage,
  RecoveryStatusScope,
  RecoveryStatusWindowV1,
} from "../../session/ports/recovery-status-source.js";

export type MemoryPointId =
  | "session.effects.provision"
  | "session.repository.commit"
  | "session.effects.destroy"
  | "operation.repository.commit"
  | "operation.lease.acquire"
  | "event.store.append"
  | "event.wake.wait"
  | "resource.store.begin-stage"
  | "resource.store.append-chunk"
  | "resource.store.finalize-stage"
  | "resource.store.publish"
  | "retention.store.commit"
  | "retention.effects.destroy-authority"
  | "retention.effects.cleanup"
  | "retention.gc-lease.acquire"
  | "recovery.source.read-window";

export type MemoryFaultPhase = "before_call" | "after_commit_before_receipt";

export interface MemoryFaultPlan {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: MemoryPointId;
  readonly phase: MemoryFaultPhase;
  readonly occurrence: number;
}

export interface MemoryFaultObservation {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: MemoryPointId;
  readonly phase: MemoryFaultPhase;
  readonly state: "armed" | "fired";
  readonly reached: number;
}

export interface MemoryInspection {
  readonly schemaVersion: 1;
  readonly viewState: "open" | "closed";
  readonly generation: number;
  readonly sessionCount: number;
  readonly operationCount: number;
  readonly attemptCount: number;
  readonly physicalEventCount: number;
  readonly publishedResourceCount: number;
  readonly stagedResourceCount: number;
  readonly resourceByteCount: number;
  readonly activeSubscriptionCount: number;
  readonly cleanupPendingCount: number;
  readonly stateDigest: `sha256:${string}`;
  readonly fault: MemoryFaultObservation | null;
}

export interface MemorySessionSnapshot {
  readonly id: string;
  readonly revision: number;
  readonly state: string;
  readonly valueDigest: Sha256Digest;
  readonly persistence: string;
}

export interface MemoryOperationSnapshot {
  readonly id: string;
  readonly revision: number;
  readonly record: OperationStoredRecordV1;
  readonly valueDigest: Sha256Digest;
}

export interface MemoryEventTail {
  readonly streamId: string;
  readonly streamRevision: number;
  readonly count: number;
  readonly lastSequence: bigint;
  readonly tailDigest: Sha256Digest;
}

export interface MemoryResourceSnapshot {
  readonly key: string;
  readonly manifest: ResultResourcePublishedManifestV1;
  readonly byteLength: number;
}

const ENCODER = new TextEncoder();
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const FAULT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const AFTER_FORBIDDEN = new Set<MemoryPointId>([
  "event.wake.wait",
  "recovery.source.read-window",
]);
const POINT_IDS = Object.freeze([
  "session.effects.provision",
  "session.repository.commit",
  "session.effects.destroy",
  "operation.repository.commit",
  "operation.lease.acquire",
  "event.store.append",
  "event.wake.wait",
  "resource.store.begin-stage",
  "resource.store.append-chunk",
  "resource.store.finalize-stage",
  "resource.store.publish",
  "retention.store.commit",
  "retention.effects.destroy-authority",
  "retention.effects.cleanup",
  "retention.gc-lease.acquire",
  "recovery.source.read-window",
] as const);

const ATOMIC_CAPABILITY: HostCapabilityRequest = Object.freeze({
  id: "atomic-store",
  minMajor: 1,
  minMinor: 0,
  required: true,
});

export const ITEM04_MEMORY_MAX_SESSION_RECORDS = 128;
export const ITEM04_MEMORY_MAX_OPERATION_AGGREGATES = 256;
export const ITEM04_MEMORY_MAX_PHYSICAL_EVENTS = 8192;
export const ITEM04_MEMORY_MAX_RESOURCE_RECORDS = 256;
export const ITEM04_MEMORY_MAX_RESOURCE_BYTES = 67_108_864;
export const ITEM04_MEMORY_MAX_ACTIVE_SUBSCRIPTIONS = 64;

export interface MemoryCoordinator {
  readonly identity: RuntimeIdentity;
  readonly seed: `sha256:${string}`;
  readonly factoryDigest: Sha256Digest;
  readonly owner: Readonly<{ appId: string; ownerSubjectId: string }>;
  inspect(): MemoryInspection;
  withBarrier<T>(task: () => Promise<T>): Promise<T>;
  runPoint<T>(
    pointId: MemoryPointId,
    phase: MemoryFaultPhase,
    task: () => Promise<T>,
  ): Promise<T>;
  assertOpen(): void;
  closeView(): void;
  cancelWaiters(): void;
  addWaiter(cancel: () => void): void;
  recordSession(input: MemorySessionSnapshot): void;
  recordOperation(input: MemoryOperationSnapshot): void;
  recordEvent(input: MemoryEventTail): void;
  recordPublishedResource(input: MemoryResourceSnapshot): void;
  recordStagedResource(input: Readonly<{ key: string; byteLength: number; add: boolean }>): void;
  setSubscriptionCount(count: number): void;
  setCleanupPendingCount(count: number): void;
  incrementGeneration(): void;
  readWindow(input: Readonly<{
    context: RecoveryInspectionContext;
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusWindowV1>;
  inspectRequired(input: Readonly<{
    requests: readonly HostCapabilityRequest[];
    signal?: AbortSignal;
  }>): Promise<RecoveryCapabilityTruthV1>;
  snapshotSessions(): readonly MemorySessionSnapshot[];
  snapshotOperations(): readonly MemoryOperationSnapshot[];
  snapshotEvents(): readonly MemoryEventTail[];
  snapshotResources(): readonly MemoryResourceSnapshot[];
  publishedResourceCount(): number;
  stagedResourceCount(): number;
  resourceByteCount(): number;
  copyFault(): MemoryFaultObservation | null;
}

export interface CreateMemoryCoordinatorInput {
  readonly identity: RuntimeIdentity;
  readonly seed: `sha256:${string}`;
  readonly factoryDigest: Sha256Digest;
  readonly faultPlan: MemoryFaultPlan | null;
  readonly shared?: MemoryCoordinator | undefined;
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
  return value.toString(10);
}

function emptySafe(domain: string): Sha256Digest {
  return digestFrames([frameUtf8(domain), frameUtf8("0")]);
}

function sortedDigest(domain: string, values: readonly string[]): Sha256Digest {
  const unique = values.slice();
  unique.sort();
  const parts: Uint8Array[] = [frameUtf8(domain), frameUtf8(decimal(unique.length))];
  for (const value of unique) parts.push(frameUtf8(value));
  return digestFrames(parts);
}

function requestKey(request: HostCapabilityRequest): string {
  return `${request.id}\0${request.minMajor}\0${request.minMinor}\0${request.required ? "1" : "0"}`;
}

function frameRequest(request: HostCapabilityRequest): Uint8Array {
  return concatFrames([
    frameUtf8(request.id),
    frameUtf8(decimal(request.minMajor)),
    frameUtf8(decimal(request.minMinor)),
    frameUtf8(request.required ? "1" : "0"),
  ]);
}

function capabilitySetDigest(requests: readonly HostCapabilityRequest[]): Sha256Digest {
  const parts: Uint8Array[] = [frameUtf8("prologue-recovery-capability-set-v1")];
  for (const request of requests) parts.push(frameRequest(request));
  return digestFrames(parts);
}

function scopeDigestOf(scope: RecoveryStatusScope): Sha256Digest {
  if (scope.kind === "runtime") {
    return digestFrames([frameUtf8("prologue-recovery-scope-v1"), frameUtf8("runtime")]);
  }
  return digestFrames([
    frameUtf8("prologue-recovery-scope-v1"),
    frameUtf8("session"),
    frameUtf8(scope.sessionRef.id),
    frameUtf8(decimal(scope.sessionRef.revision)),
  ]);
}

function operationFactDigest(fact: RecoveryOperationFactV1): Sha256Digest {
  return digestFrames([
    frameUtf8("prologue-recovery-operation-fact-v1"),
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
    frameUtf8("prologue-recovery-attempt-fact-v1"),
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
  const parts: Uint8Array[] = [frameUtf8("prologue-recovery-attempt-set-v1")];
  for (const attempt of attempts) parts.push(frameUtf8(attemptFactDigest(attempt)));
  return digestFrames(parts);
}

function eventFactDigest(event: RecoveryEventSummaryV1): Sha256Digest {
  if (event.kind === "not-required") {
    return digestFrames([frameUtf8("prologue-recovery-event-fact-v1"), frameUtf8("not-required")]);
  }
  if (event.kind === "complete") {
    return digestFrames([
      frameUtf8("prologue-recovery-event-fact-v1"),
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
      frameUtf8("prologue-recovery-event-fact-v1"),
      frameUtf8("projection-pending"),
      frameUtf8(event.streamRef.id),
      frameUtf8(decimal(event.streamRef.revision)),
      frameUtf8(event.intentDigest),
      frameUtf8(event.durableThroughSequence.toString(10)),
    ]);
  }
  return digestFrames([
    frameUtf8("prologue-recovery-event-fact-v1"),
    frameUtf8("gap"),
    frameUtf8(event.streamRef.id),
    frameUtf8(decimal(event.streamRef.revision)),
    frameUtf8(event.reliablePrefixDigest),
    frameUtf8(event.gapDigest),
  ]);
}

function resourceFactDigest(resource: RecoveryResourceSummaryV1): Sha256Digest {
  if (resource.kind === "not-required") {
    return digestFrames([frameUtf8("prologue-recovery-resource-fact-v1"), frameUtf8("not-required")]);
  }
  if (resource.kind === "complete") {
    return digestFrames([
      frameUtf8("prologue-recovery-resource-fact-v1"),
      frameUtf8("complete"),
      frameUtf8(decimal(resource.publishedCount)),
      frameUtf8(resource.bindingSetDigest),
      frameUtf8(resource.staging),
    ]);
  }
  if (resource.kind === "publish-pending") {
    return digestFrames([
      frameUtf8("prologue-recovery-resource-fact-v1"),
      frameUtf8("publish-pending"),
      frameUtf8(resource.stageBindingDigest),
      frameUtf8(resource.terminalBindingDigest),
    ]);
  }
  if (resource.kind === "cleanup-pending") {
    return digestFrames([
      frameUtf8("prologue-recovery-resource-fact-v1"),
      frameUtf8("cleanup-pending"),
      frameUtf8(resource.bindingSetDigest),
    ]);
  }
  return digestFrames([
    frameUtf8("prologue-recovery-resource-fact-v1"),
    frameUtf8("outcome-unknown"),
    frameUtf8(resource.stageBindingDigest),
    frameUtf8(resource.unknownFactDigest),
  ]);
}

function externalOutcomeDigest(outcome: RecoveryExternalOutcomeV1): Sha256Digest {
  if (outcome.kind === "not-applicable") {
    return digestFrames([frameUtf8("prologue-recovery-external-outcome-v1"), frameUtf8("not-applicable")]);
  }
  if (outcome.kind === "current-runtime-active") {
    return digestFrames([
      frameUtf8("prologue-recovery-external-outcome-v1"),
      frameUtf8("current-runtime-active"),
      frameUtf8(outcome.dispatchFenceDigest),
      frameUtf8(outcome.livenessProofDigest),
    ]);
  }
  if (outcome.kind === "known-not-dispatched") {
    return digestFrames([
      frameUtf8("prologue-recovery-external-outcome-v1"),
      frameUtf8("known-not-dispatched"),
      frameUtf8(outcome.dispatchFenceDigest),
      frameUtf8(outcome.proofDigest),
    ]);
  }
  if (outcome.kind === "terminal-receipt") {
    return digestFrames([
      frameUtf8("prologue-recovery-external-outcome-v1"),
      frameUtf8("terminal-receipt"),
      frameUtf8(outcome.terminal),
      frameUtf8(outcome.dispatchFenceDigest),
      frameUtf8(outcome.receiptDigest),
      frameUtf8(outcome.terminalBindingDigest),
    ]);
  }
  return digestFrames([
    frameUtf8("prologue-recovery-external-outcome-v1"),
    frameUtf8("outcome-unknown"),
    frameUtf8(outcome.dispatchFenceDigest),
    frameUtf8(outcome.unknownFactDigest),
  ]);
}

function coverageDigest(coverage: RecoverySourceCoverage): Sha256Digest {
  return digestFrames([
    frameUtf8("prologue-recovery-coverage-v1"),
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
    frameUtf8("prologue-recovery-observation-v1"),
    frameUtf8(operationFactDigest(observation.operation)),
    frameUtf8(attemptSetDigest(observation.attempts)),
    frameUtf8(eventDigest),
    frameUtf8(resourceDigest),
    frameUtf8(externalOutcomeDigest(observation.externalOutcome)),
    frameUtf8(coverageDigest(observation.coverage)),
    frameUtf8(capabilitySetDigest(observation.requiredCapabilities)),
  ]);
}

function windowDigestOf(window: RecoveryStatusWindowV1): Sha256Digest {
  const parts: Uint8Array[] = [
    frameUtf8("prologue-recovery-window-v1"),
    frameUtf8(scopeDigestOf(window.scope)),
    frameUtf8(window.snapshotGenerationDigest),
    frameUtf8(window.sourceHealth),
    frameUtf8(decimal(window.counts.relevantOperationCount)),
    frameUtf8(decimal(window.counts.runningOperationCount)),
    frameUtf8(decimal(window.counts.terminalLocalPendingCount)),
    frameUtf8(decimal(window.counts.reconciliationRequiredCount)),
    frameUtf8(decimal(window.counts.degradedOperationCount)),
    frameUtf8(decimal(window.counts.cleanupPendingCount)),
    frameUtf8(decimal(window.counts.resourceReconciliationRequiredCount)),
  ];
  for (const observation of window.observations) parts.push(frameUtf8(observation.observationDigest));
  parts.push(frameUtf8(capabilitySetDigest(window.requiredCapabilities)));
  return digestFrames(parts);
}

function truthDigestOf(truth: {
  readonly manifestDigest: Sha256Digest;
  readonly negotiatedDigest: Sha256Digest;
  readonly verdicts: readonly Readonly<{ request: HostCapabilityRequest; verdict: string }>[];
}): Sha256Digest {
  const parts: Uint8Array[] = [
    frameUtf8("prologue-recovery-capability-truth-v1"),
    frameUtf8(truth.manifestDigest),
    frameUtf8(truth.negotiatedDigest),
  ];
  for (const row of truth.verdicts) {
    parts.push(frameRequest(row.request), frameUtf8(row.verdict));
  }
  return digestFrames(parts);
}

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function compareOperations(left: MemoryOperationSnapshot, right: MemoryOperationSnapshot): number {
  const leftMs = left.record.lastAcceptedClock.wallTimeMs;
  const rightMs = right.record.lastAcceptedClock.wallTimeMs;
  if (leftMs !== rightMs) return rightMs - leftMs;
  if (left.id < right.id) return 1;
  if (left.id > right.id) return -1;
  return right.revision - left.revision;
}

function isHostLike(id: string): boolean {
  return id === "host" || id === "host-process" || id === "tauri" ||
    id === "keychain" || id === "secure-content" || id === "process-restart" ||
    id === "os-sandbox" || id === "filesystem";
}

function verdictFor(request: HostCapabilityRequest): "available" | "missing" | "incompatible" {
  if (request.minMajor > 1) return "incompatible";
  if (
    request.id === "atomic-store" ||
    request.id === "journal-store" ||
    request.id === "lease-store" ||
    request.id === "clock"
  ) {
    return "available";
  }
  if (isHostLike(request.id)) return "missing";
  return request.required ? "missing" : "missing";
}

export function isMemoryPointId(value: unknown): value is MemoryPointId {
  return typeof value === "string" && (POINT_IDS as readonly string[]).includes(value);
}

export function isMemoryFaultPhase(value: unknown): value is MemoryFaultPhase {
  return value === "before_call" || value === "after_commit_before_receipt";
}

export function validateFaultPlan(input: unknown): MemoryFaultPlan | null {
  if (input === null) return null;
  if (typeof input !== "object") {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const names = Object.getOwnPropertyNames(input);
  const symbols = Object.getOwnPropertySymbols(input);
  if (symbols.length !== 0 || names.length !== 5) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const expected = ["schemaVersion", "faultId", "pointId", "phase", "occurrence"];
  for (const key of expected) {
    if (!names.includes(key)) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    }
  }
  const record = input as {
    schemaVersion: unknown;
    faultId: unknown;
    pointId: unknown;
    phase: unknown;
    occurrence: unknown;
  };
  if (record.schemaVersion !== 1) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  if (typeof record.faultId !== "string" || !FAULT_ID.test(record.faultId)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  if (ENCODER.encode(record.faultId).byteLength < 1 || ENCODER.encode(record.faultId).byteLength > 128) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  if (!isMemoryPointId(record.pointId) || !isMemoryFaultPhase(record.phase)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  if (
    typeof record.occurrence !== "number" ||
    !Number.isInteger(record.occurrence) ||
    Object.is(record.occurrence, -0) ||
    record.occurrence < 1 ||
    record.occurrence > 32
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  if (record.phase === "after_commit_before_receipt" && AFTER_FORBIDDEN.has(record.pointId)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    faultId: record.faultId,
    pointId: record.pointId,
    phase: record.phase,
    occurrence: record.occurrence,
  });
}

export function faultPlanDigest(plan: MemoryFaultPlan | null): string {
  if (plan === null) return "null";
  return digestFrames([
    frameUtf8("prologue:item04-memory-fault:v1"),
    frameUtf8(plan.faultId),
    frameUtf8(plan.pointId),
    frameUtf8(plan.phase),
    frameUtf8(decimal(plan.occurrence)),
  ]);
}

export function identityDigest(identity: RuntimeIdentity): Sha256Digest {
  return digestFrames([
    frameUtf8("prologue:item04-memory-identity:v1"),
    frameUtf8(identity.app.appId),
    frameUtf8(identity.app.appVersion),
    frameUtf8(decimal(identity.app.dataCompatibilityVersion)),
    frameUtf8(identity.ownerSubjectId),
    frameUtf8(identity.runtimeInstanceId),
    frameUtf8(identity.namespaceDigest),
  ]);
}

export function computeFactoryDigest(
  seed: `sha256:${string}`,
  identity: RuntimeIdentity,
  plan: MemoryFaultPlan | null,
): Sha256Digest {
  const prefix = ENCODER.encode("prologue:item04-memory-factory:v1");
  const body = concatFrames([
    frameUtf8(seed),
    frameUtf8(identityDigest(identity)),
    frameUtf8(faultPlanDigest(plan)),
  ]);
  const output = new Uint8Array(prefix.byteLength + 1 + body.byteLength);
  output.set(prefix, 0);
  output[prefix.byteLength] = 0;
  output.set(body, prefix.byteLength + 1);
  return sha256Digest(output);
}

export function copyRuntimeIdentity(input: unknown): RuntimeIdentity {
  if (typeof input !== "object" || input === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const names = Object.getOwnPropertyNames(input);
  const symbols = Object.getOwnPropertySymbols(input);
  if (symbols.length !== 0) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  const expected = ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"];
  if (names.length !== expected.length) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  for (const key of expected) {
    if (!names.includes(key)) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    }
  }
  const record = input as {
    app: unknown;
    ownerSubjectId: unknown;
    runtimeInstanceId: unknown;
    namespaceDigest: unknown;
  };
  let app;
  try {
    app = validateAppIdentity(record.app);
  } catch {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  if (typeof record.ownerSubjectId !== "string" || typeof record.runtimeInstanceId !== "string") {
    throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
  }
  if (typeof record.namespaceDigest !== "string" || !DIGEST.test(record.namespaceDigest)) {
    throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
  }
  let namespace: `sha256:${string}`;
  try {
    namespace = deriveOwnerNamespaceDigest({
      appId: app.appId,
      ownerSubjectId: record.ownerSubjectId,
    });
  } catch {
    throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
  }
  if (namespace !== record.namespaceDigest) {
    throw createRuntimeHostError("RUNTIME_IDENTITY_REJECTED");
  }
  return Object.freeze({
    app: Object.freeze({
      appId: app.appId,
      appVersion: app.appVersion,
      dataCompatibilityVersion: app.dataCompatibilityVersion,
    }),
    ownerSubjectId: record.ownerSubjectId,
    runtimeInstanceId: record.runtimeInstanceId,
    namespaceDigest: namespace,
  });
}

export function createMemoryCoordinator(input: CreateMemoryCoordinatorInput): MemoryCoordinator {
  const identity = input.identity;
  const owner = Object.freeze({
    appId: identity.app.appId,
    ownerSubjectId: identity.ownerSubjectId,
  });
  const sessions = input.shared
    ? new Map(input.shared.snapshotSessions().map((row) => [row.id, row]))
    : new Map<string, MemorySessionSnapshot>();
  const operations = input.shared
    ? new Map(input.shared.snapshotOperations().map((row) => [row.id, row]))
    : new Map<string, MemoryOperationSnapshot>();
  const events = input.shared
    ? new Map(input.shared.snapshotEvents().map((row) => [`${row.streamId}\0${row.streamRevision}`, row]))
    : new Map<string, MemoryEventTail>();
  const published = input.shared
    ? new Map(input.shared.snapshotResources().map((row) => [row.key, row]))
    : new Map<string, MemoryResourceSnapshot>();
  let stagedCount = input.shared ? input.shared.stagedResourceCount() : 0;
  let stagedBytes = input.shared ? input.shared.resourceByteCount() : 0;
  for (const row of published.values()) stagedBytes = Math.max(stagedBytes, 0);
  let resourceBytes = 0;
  for (const row of published.values()) resourceBytes += row.byteLength;
  let subscriptionCount = 0;
  let cleanupPending = input.shared ? 0 : 0;
  if (input.shared) {
    const inspection = input.shared.inspect();
    stagedCount = inspection.stagedResourceCount;
    resourceBytes = inspection.resourceByteCount;
    cleanupPending = inspection.cleanupPendingCount;
  }
  let generation = input.shared ? input.shared.inspect().generation : 1;
  let viewState: "open" | "closed" = "open";
  const waiters = new Set<() => void>();
  let tail: Promise<void> = Promise.resolve();
  let barrierDepth = 0;
  type MutableFault = {
    schemaVersion: 1;
    faultId: string;
    pointId: MemoryPointId;
    phase: MemoryFaultPhase;
    state: "armed" | "fired";
    reached: number;
    occurrence: number;
  };

  const fault: MutableFault | null = input.shared
    ? copyMutableFault(input.shared.copyFault(), input.faultPlan)
    : input.faultPlan
      ? {
          schemaVersion: 1 as const,
          faultId: input.faultPlan.faultId,
          pointId: input.faultPlan.pointId,
          phase: input.faultPlan.phase,
          state: "armed" as const,
          reached: 0,
          occurrence: input.faultPlan.occurrence,
        }
      : null;

  function copyMutableFault(
    value: MemoryFaultObservation | null,
    plan: MemoryFaultPlan | null,
  ): MutableFault | null {
    if (!value) return null;
    return {
      schemaVersion: 1,
      faultId: value.faultId,
      pointId: value.pointId,
      phase: value.phase,
      state: value.state,
      reached: value.reached,
      occurrence: plan?.occurrence ?? value.reached + 1,
    };
  }

  function freezeFault(): MemoryFaultObservation | null {
    if (!fault) return null;
    return Object.freeze({
      schemaVersion: 1 as const,
      faultId: fault.faultId,
      pointId: fault.pointId,
      phase: fault.phase,
      state: fault.state,
      reached: fault.reached,
    });
  }

  function attemptCount(): number {
    let total = 0;
    for (const row of operations.values()) {
      total += row.record.operation.attempts.length;
    }
    return total;
  }

  function stateDigest(): Sha256Digest {
    const sessionSafe = sortedDigest(
      "prologue:item04-memory-session-safe:v1",
      [...sessions.values()].map((row) => row.valueDigest),
    );
    const operationSafe = sortedDigest(
      "prologue:item04-memory-operation-safe:v1",
      [...operations.values()].map((row) => row.valueDigest),
    );
    const eventSafe = sortedDigest(
      "prologue:item04-memory-event-safe:v1",
      [...events.values()].map((row) => `${row.streamId}:${row.count}:${row.tailDigest}`),
    );
    const resourceSafe = sortedDigest(
      "prologue:item04-memory-resource-safe:v1",
      [...published.values()].map((row) => row.manifest.manifestDigest),
    );
    const retentionSafe = emptySafe("prologue:item04-memory-retention-safe:v1");
    const recoverySafe = digestFrames([
      frameUtf8("prologue:item04-memory-recovery-window:v1"),
      frameUtf8(decimal(generation)),
      frameUtf8(decimal(operations.size)),
    ]);
    const prefix = ENCODER.encode("prologue:item04-memory-state:v1");
    const body = concatFrames([
      frameUtf8(decimal(generation)),
      frameUtf8(sessionSafe),
      frameUtf8(operationSafe),
      frameUtf8(eventSafe),
      frameUtf8(resourceSafe),
      frameUtf8(retentionSafe),
      frameUtf8(recoverySafe),
    ]);
    const output = new Uint8Array(prefix.byteLength + 1 + body.byteLength);
    output.set(prefix, 0);
    output[prefix.byteLength] = 0;
    output.set(body, prefix.byteLength + 1);
    return sha256Digest(output);
  }

  function inspect(): MemoryInspection {
    return Object.freeze({
      schemaVersion: 1 as const,
      viewState,
      generation,
      sessionCount: sessions.size,
      operationCount: operations.size,
      attemptCount: attemptCount(),
      physicalEventCount: [...events.values()].reduce((sum, row) => sum + row.count, 0),
      publishedResourceCount: published.size,
      stagedResourceCount: stagedCount,
      resourceByteCount: resourceBytes,
      activeSubscriptionCount: subscriptionCount,
      cleanupPendingCount: cleanupPending,
      stateDigest: stateDigest(),
      fault: freezeFault(),
    });
  }

  function assertOpen(): void {
    if (viewState !== "open") {
      throw createRuntimeHostError("RUNTIME_NOT_READY");
    }
  }

  function fireUnavailable(phase: MemoryFaultPhase): never {
    if (phase === "after_commit_before_receipt") {
      throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
    }
    throw createRuntimeHostError("STORAGE_UNAVAILABLE");
  }

  async function runPoint<T>(
    pointId: MemoryPointId,
    phase: MemoryFaultPhase,
    task: () => Promise<T>,
  ): Promise<T> {
    assertOpen();
    const matches = fault !== null &&
      fault.state === "armed" &&
      fault.pointId === pointId &&
      fault.phase === phase;
    if (matches && phase === "before_call" && fault.reached + 1 === fault.occurrence) {
      fault.reached += 1;
      fault.state = "fired";
      return fireUnavailable(phase);
    }
    try {
      const result = await task();
      if (matches && phase === "after_commit_before_receipt" && fault.reached + 1 === fault.occurrence) {
        fault.reached += 1;
        fault.state = "fired";
        return fireUnavailable(phase);
      }
      if (matches) {
        fault.reached += 1;
      }
      return result;
    } catch (error) {
      throw error;
    }
  }

  function withBarrier<T>(task: () => Promise<T>): Promise<T> {
    if (barrierDepth > 0) {
      return task();
    }
    const previous = tail;
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    tail = current;
    return previous.then(async () => {
      barrierDepth += 1;
      try {
        return await task();
      } finally {
        barrierDepth -= 1;
      }
    }, async () => {
      barrierDepth += 1;
      try {
        return await task();
      } finally {
        barrierDepth -= 1;
      }
    }).finally(() => {
      release();
    });
  }

  function buildObservation(row: MemoryOperationSnapshot): RecoveryOperationObservationV1 {
    const operation = row.record.operation;
    const attempts: RecoveryAttemptFactV1[] = operation.attempts.map((attempt) => {
      const fact: RecoveryAttemptFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        ref: Object.freeze({ kind: "attempt" as const, id: attempt.id, revision: attempt.revision }),
        operationRef: copyRef(operation.ref),
        state: attempt.state,
        ordinal: attempt.ordinal,
        aggregateDigest: row.valueDigest,
        ...(attempt.dispatchFingerprint ? { dispatchFenceDigest: attempt.dispatchFingerprint } : {}),
        ...(attempt.terminal ? { terminalBindingDigest: attempt.terminal.terminalFingerprint } : {}),
      });
      return fact;
    });
    const controlling = attempts.length > 0 ? attempts[attempts.length - 1] : undefined;
    const last = operation.attempts.length > 0
      ? operation.attempts[operation.attempts.length - 1]
      : undefined;
    let externalOutcome: RecoveryExternalOutcomeV1;
    if (!last || last.state === "prepared") {
      externalOutcome = Object.freeze({ kind: "not-applicable" });
    } else if (last.state === "dispatched" || last.state === "receiving") {
      const fence = last.dispatchFingerprint ?? row.valueDigest;
      externalOutcome = Object.freeze({
        kind: "current-runtime-active",
        dispatchFenceDigest: fence,
        livenessProofDigest: row.valueDigest,
      });
    } else if (last.state === "unknown") {
      const fence = last.dispatchFingerprint ?? row.valueDigest;
      externalOutcome = Object.freeze({
        kind: "outcome-unknown",
        dispatchFenceDigest: fence,
        unknownFactDigest: last.evidenceDigest ?? row.valueDigest,
      });
    } else if (last.terminal && (last.state === "committed" || last.state === "failed" || last.state === "cancelled")) {
      const terminal = last.terminal.kind === "committed"
        ? "completed" as const
        : last.terminal.kind === "failed"
          ? "failed" as const
          : "cancelled" as const;
      const fence = last.dispatchFingerprint ?? row.valueDigest;
      externalOutcome = Object.freeze({
        kind: "terminal-receipt",
        terminal,
        dispatchFenceDigest: fence,
        receiptDigest: last.terminal.terminalFingerprint,
        terminalBindingDigest: last.terminal.terminalFingerprint,
      });
    } else {
      externalOutcome = Object.freeze({ kind: "not-applicable" });
    }
    const streamRef = Object.freeze({
      kind: "event-stream" as const,
      id: operation.sessionRef.id,
      revision: 1,
    });
    const eventTail = events.get(`${streamRef.id}\0${streamRef.revision}`);
    const lastFact = row.record.commandFacts[row.record.commandFacts.length - 1];
    let event: RecoveryEventSummaryV1;
    let eventCoverage: RecoverySourceCoverage["event"];
    if (!lastFact?.eventIntent) {
      event = Object.freeze({ kind: "not-required" });
      eventCoverage = "not-required";
    } else if (eventTail && eventTail.count > 0) {
      event = Object.freeze({
        kind: "complete",
        streamRef,
        lastSequence: eventTail.lastSequence,
        tailDigest: eventTail.tailDigest,
      });
      eventCoverage = "complete";
    } else {
      event = Object.freeze({
        kind: "projection-pending",
        streamRef,
        intentDigest: lastFact.eventIntent ? row.valueDigest : row.valueDigest,
        durableThroughSequence: 0n,
      });
      eventCoverage = "pending";
    }
    const sessionResources = [...published.values()].filter((item) =>
      item.manifest.sessionRef.id === operation.sessionRef.id
    );
    const produced = last?.resultResourceRefs.length ?? 0;
    let resource: RecoveryResourceSummaryV1;
    let resourceCoverage: RecoverySourceCoverage["resource"];
    if (produced === 0 && sessionResources.length === 0) {
      resource = Object.freeze({ kind: "not-required" });
      resourceCoverage = "not-required";
    } else {
      const bindingSetDigest = sortedDigest(
        "prologue:item04-memory-resource-bind-set:v1",
        sessionResources.map((item) => item.manifest.manifestDigest),
      );
      resource = Object.freeze({
        kind: "complete",
        publishedCount: sessionResources.length,
        bindingSetDigest,
        staging: stagedCount > 0 ? "writing" as const : "none" as const,
      });
      resourceCoverage = "complete";
    }
    const required = Object.freeze([ATOMIC_CAPABILITY]);
    const coverage: RecoverySourceCoverage = Object.freeze({
      operation: "complete",
      event: eventCoverage,
      resource: resourceCoverage,
      externalOutcome: externalOutcome.kind === "not-applicable" ? "not-required" : "complete",
    });
    const draft = Object.freeze({
      schemaVersion: 1 as const,
      context: "live" as const,
      operation: Object.freeze({
        schemaVersion: 1 as const,
        ref: copyRef(operation.ref),
        sessionRef: copyRef(operation.sessionRef),
        state: operation.state,
        updatedAtMs: row.record.lastAcceptedClock.wallTimeMs,
        aggregateDigest: row.valueDigest,
        ...(operation.terminal ? { terminalBindingDigest: operation.terminal.terminalFingerprint } : {}),
      }),
      attempts: Object.freeze(attempts),
      ...(controlling ? { controllingAttemptRef: copyRef(controlling.ref) } : {}),
      externalOutcome,
      event,
      resource,
      coverage,
      requiredCapabilities: required,
      observationDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000" as Sha256Digest,
    });
    return Object.freeze({
      ...draft,
      observationDigest: observationDigestOf(draft),
    });
  }

  async function readWindow(input: Readonly<{
    context: RecoveryInspectionContext;
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusWindowV1> {
    return withBarrier(async () => runPoint("recovery.source.read-window", "before_call", async () => {
      if (input.signal?.aborted === true) {
        const error = new Error("aborted");
        error.name = "AbortError";
        throw error;
      }
      if (input.scope.kind === "session") {
        const session = sessions.get(input.scope.sessionRef.id);
        if (!session) {
          throw Object.freeze({ code: "SESSION_NOT_FOUND" });
        }
      }
      const all = [...operations.values()].filter((row) => {
        if (input.scope.kind === "session") {
          return row.record.operation.sessionRef.id === input.scope.sessionRef.id;
        }
        return true;
      });
      all.sort(compareOperations);
      const relevant = all.length;
      const selected = all.slice(0, input.itemLimit);
      const observations = Object.freeze(selected.map(buildObservation));
      let running = 0;
      let terminalLocal = 0;
      let reconciliation = 0;
      let degraded = 0;
      let cleanup = cleanupPending;
      let resourceReconciliation = 0;
      for (const row of all) {
        const state = row.record.operation.state;
        if (state === "running" || state === "prepared") running += 1;
        if (state === "reconciliation_required") reconciliation += 1;
        const last = row.record.operation.attempts[row.record.operation.attempts.length - 1];
        if (last?.state === "unknown") terminalLocal += 1;
      }
      let sourceHealth: RecoveryStatusWindowV1["sourceHealth"] = "complete";
      for (const observation of observations) {
        if (observation.coverage.event === "pending" || observation.coverage.event === "unavailable") {
          sourceHealth = "event-degraded";
        }
        if (observation.coverage.resource === "unavailable") {
          sourceHealth = "resource-degraded";
        }
      }
      const required = relevant > 0 ? Object.freeze([ATOMIC_CAPABILITY]) : Object.freeze([]);
      const snapshotGenerationDigest = digestFrames([
        frameUtf8("prologue:item04-memory-generation:v1"),
        frameUtf8(decimal(generation)),
      ]);
      const window: RecoveryStatusWindowV1 = {
        schemaVersion: 1,
        scope: input.scope.kind === "runtime"
          ? Object.freeze({ kind: "runtime" as const })
          : Object.freeze({
              kind: "session" as const,
              sessionRef: copyRef(input.scope.sessionRef),
            }),
        snapshotGenerationDigest,
        sourceHealth,
        counts: Object.freeze({
          relevantOperationCount: relevant,
          runningOperationCount: running,
          terminalLocalPendingCount: terminalLocal,
          reconciliationRequiredCount: reconciliation,
          degradedOperationCount: degraded,
          cleanupPendingCount: cleanup,
          resourceReconciliationRequiredCount: resourceReconciliation,
        }),
        observations,
        requiredCapabilities: required,
        windowDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000" as Sha256Digest,
      };
      return Object.freeze({
        ...window,
        windowDigest: windowDigestOf(window),
      });
    }));
  }

  async function inspectRequired(input: Readonly<{
    requests: readonly HostCapabilityRequest[];
    signal?: AbortSignal;
  }>): Promise<RecoveryCapabilityTruthV1> {
    if (input.signal?.aborted === true) {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    }
    const verdicts = input.requests.map((request) => Object.freeze({
      request: Object.freeze({
        id: request.id,
        minMajor: request.minMajor,
        minMinor: request.minMinor,
        required: request.required,
      }),
      verdict: verdictFor(request),
    }));
    const projected = Object.freeze({
      schemaVersion: 1 as const,
      manifestDigest: digestFrames([
        frameUtf8("prologue:item04-memory-capability-manifest:v1"),
        frameUtf8("memory"),
      ]),
      negotiatedDigest: digestFrames([
        frameUtf8("prologue:item04-memory-capability-negotiated:v1"),
        frameUtf8("memory"),
      ]),
      verdicts: Object.freeze(verdicts),
      truthDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000" as Sha256Digest,
    });
    return Object.freeze({
      ...projected,
      truthDigest: truthDigestOf(projected),
    });
  }

  return {
    identity,
    seed: input.seed,
    factoryDigest: input.factoryDigest,
    owner,
    inspect,
    withBarrier,
    runPoint,
    assertOpen,
    closeView() {
      viewState = "closed";
    },
    cancelWaiters() {
      for (const cancel of waiters) {
        try {
          cancel();
        } catch {
          /* waiter teardown is best effort */
        }
      }
      waiters.clear();
    },
    addWaiter(cancel) {
      waiters.add(cancel);
    },
    recordSession(row) {
      sessions.set(row.id, row);
    },
    recordOperation(row) {
      operations.set(row.id, row);
    },
    recordEvent(row) {
      events.set(`${row.streamId}\0${row.streamRevision}`, row);
    },
    recordPublishedResource(row) {
      published.set(row.key, row);
      resourceBytes = 0;
      for (const item of published.values()) resourceBytes += item.byteLength;
    },
    recordStagedResource(row) {
      if (row.add) {
        stagedCount += 1;
        resourceBytes += row.byteLength;
      } else {
        stagedCount = Math.max(0, stagedCount - 1);
      }
    },
    setSubscriptionCount(count) {
      subscriptionCount = count;
    },
    setCleanupPendingCount(count) {
      cleanupPending = count;
    },
    incrementGeneration() {
      generation += 1;
    },
    readWindow,
    inspectRequired,
    snapshotSessions() {
      return [...sessions.values()];
    },
    snapshotOperations() {
      return [...operations.values()];
    },
    snapshotEvents() {
      return [...events.values()];
    },
    snapshotResources() {
      return [...published.values()];
    },
    publishedResourceCount() {
      return published.size;
    },
    stagedResourceCount() {
      return stagedCount;
    },
    resourceByteCount() {
      return resourceBytes;
    },
    copyFault() {
      return freezeFault();
    },
  };
}

export function capabilityContractDigest(): Sha256Digest {
  return digestFrames([
    frameUtf8("prologue:item04-memory-capability:v1"),
    frameUtf8("memory"),
    frameUtf8("none"),
    frameUtf8("process_memory_only"),
    frameUtf8("0"),
    frameUtf8("0"),
    frameUtf8("0"),
    frameUtf8("plaintext_process_memory"),
    frameUtf8("opaque_test_fact_only"),
    frameUtf8("128"),
    frameUtf8("256"),
    frameUtf8("8192"),
    frameUtf8("256"),
    frameUtf8("67108864"),
    frameUtf8("64"),
  ]);
}


