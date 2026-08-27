import { validateClockReading } from "../../../kernel/clock.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type {
  RecoveryCapabilityRequestV1,
  RecoveryCapabilityTruthV1,
  RecoveryClassifier,
  RecoveryDecision,
  RecoveryHealth,
  RecoveryInspectionContext,
  RecoveryReasonCode,
  RecoveryStatusScope,
} from "../domain/recovery.js";
import type { Sha256Digest } from "../domain/result-resource.js";
import type {
  RecoveryCapabilityTruthPort,
  RecoveryStatusClockPort,
  RecoveryStatusSourcePort,
  RecoveryStatusWindowV1,
} from "../ports/recovery-status.js";

export type RecoveryStatusKind = "idle" | "running" | "attention_required" | "degraded";

export interface RecoveryStatusItem {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly decision: RecoveryDecision;
  readonly health: RecoveryHealth;
  readonly reasonCodes: readonly RecoveryReasonCode[];
  readonly classificationDigest: Sha256Digest;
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

export interface RecoveryStatusApi {
  inspect(input: Readonly<{
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusSnapshot>;
}

export type RecoveryStatusWindowSeedV1 = Omit<RecoveryStatusWindowV1, "windowDigest">;

const ENCODER = new TextEncoder();
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_LIMIT = 64;
const STATE_DOMAIN = "prologue-recovery-status-state-v1";
const SCOPE_DOMAIN = "prologue-recovery-scope-v1";
const WINDOW_DOMAIN = "prologue-recovery-window-v1";

type StatusErrorCode =
  | "RECOVERY_STATUS_INVALID"
  | "RECOVERY_STATUS_CANCELLED"
  | "SESSION_NOT_FOUND"
  | "RECOVERY_CAPABILITY_MISSING"
  | "RECOVERY_EVIDENCE_CORRUPT"
  | "CLOCK_UNSAFE"
  | "HOST_RESPONSE_INVALID";

class RecoveryStatusError extends Error {
  declare readonly code: StatusErrorCode;
  declare readonly retry: "never" | "same_input";
  declare readonly recovery: "fix_input" | "refresh_ref" | "repair_storage";

  constructor(code: StatusErrorCode) {
    super(code);
    const retry = code === "RECOVERY_STATUS_CANCELLED" || code === "CLOCK_UNSAFE"
      ? "same_input" as const
      : "never" as const;
    const recovery = code === "SESSION_NOT_FOUND"
      ? "refresh_ref" as const
      : code === "RECOVERY_EVIDENCE_CORRUPT" || code === "RECOVERY_CAPABILITY_MISSING" ||
          code === "CLOCK_UNSAFE" || code === "HOST_RESPONSE_INVALID"
        ? "repair_storage" as const
        : "fix_input" as const;
    Object.defineProperties(this, {
      name: { configurable: false, enumerable: false, value: "SessionOperationError", writable: false },
      stack: { configurable: false, enumerable: false, value: undefined, writable: false },
      code: { configurable: false, enumerable: true, value: code, writable: false },
      retry: { configurable: false, enumerable: true, value: retry, writable: false },
      recovery: { configurable: false, enumerable: true, value: recovery, writable: false },
    });
    Object.freeze(this);
  }
}

function fault(code: StatusErrorCode): never {
  throw new RecoveryStatusError(code);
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
    return fault("RECOVERY_EVIDENCE_CORRUPT");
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

function captureMethod<T extends (...args: never[]) => unknown>(input: unknown, name: string): T {
  const values = readExact(input, [name]);
  if (!values) return fault("RECOVERY_STATUS_INVALID");
  const method = values.get(name);
  if (typeof method !== "function") return fault("RECOVERY_STATUS_INVALID");
  return Function.prototype.bind.call(method, input) as T;
}

function copySessionRef(input: unknown): ExactRef<"session"> {
  const decoded = decodeExactRefV1(input, "session");
  if (decoded.status !== "ok") return fault("RECOVERY_STATUS_INVALID");
  return Object.freeze({ ...decoded.value });
}

function copyScope(input: unknown): RecoveryStatusScope {
  const values = readExact(input, ["kind"], ["sessionRef"]);
  if (!values) return fault("RECOVERY_STATUS_INVALID");
  const kind = values.get("kind");
  if (kind === "runtime") {
    if (values.size !== 1) return fault("RECOVERY_STATUS_INVALID");
    return Object.freeze({ kind: "runtime" });
  }
  if (kind === "session") {
    return Object.freeze({ kind: "session", sessionRef: copySessionRef(values.get("sessionRef")) });
  }
  return fault("RECOVERY_STATUS_INVALID");
}

function scopeDigestOf(scope: RecoveryStatusScope): Sha256Digest {
  if (scope.kind === "runtime") {
    return digestFrames([frameUtf8(SCOPE_DOMAIN), frameUtf8("runtime")]);
  }
  return digestFrames([
    frameUtf8(SCOPE_DOMAIN),
    frameUtf8("session"),
    frameUtf8(scope.sessionRef.id),
    frameUtf8(decimal(scope.sessionRef.revision)),
  ]);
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
  const parts: Uint8Array[] = [frameUtf8("prologue-recovery-capability-set-v1")];
  for (const request of requests) parts.push(frameRequest(request));
  return digestFrames(parts);
}

function windowDigestOf(window: RecoveryStatusWindowV1): Sha256Digest {
  const parts: Uint8Array[] = [
    frameUtf8(WINDOW_DOMAIN),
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

function stateDigestOf(input: Readonly<{
  scope: RecoveryStatusScope;
  windowDigest: Sha256Digest;
  capabilityTruthDigest: Sha256Digest;
  status: RecoveryStatusKind;
  counts: RecoveryStatusWindowV1["counts"];
  truncated: boolean;
  classificationDigests: readonly Sha256Digest[];
}>): Sha256Digest {
  const parts: Uint8Array[] = [
    frameUtf8(STATE_DOMAIN),
    frameUtf8(scopeDigestOf(input.scope)),
    frameUtf8(input.windowDigest),
    frameUtf8(input.capabilityTruthDigest),
    frameUtf8(input.status),
    frameUtf8(decimal(input.counts.runningOperationCount)),
    frameUtf8(decimal(input.counts.terminalLocalPendingCount)),
    frameUtf8(decimal(input.counts.reconciliationRequiredCount)),
    frameUtf8(decimal(input.counts.degradedOperationCount)),
    frameUtf8(decimal(input.counts.cleanupPendingCount)),
    frameUtf8(decimal(input.counts.resourceReconciliationRequiredCount)),
    frameUtf8(input.truncated ? "1" : "0"),
  ];
  for (const digest of input.classificationDigests) parts.push(frameUtf8(digest));
  return digestFrames(parts);
}

function mapPortError(error: unknown): never {
  if (typeof error === "object" && error !== null) {
    const code = Reflect.get(error, "code");
    if (code === "SESSION_NOT_FOUND") return fault("SESSION_NOT_FOUND");
    if (code === "RECOVERY_CAPABILITY_MISSING") return fault("RECOVERY_CAPABILITY_MISSING");
    if (code === "RECOVERY_STATUS_CANCELLED") return fault("RECOVERY_STATUS_CANCELLED");
    if (code === "RECOVERY_EVIDENCE_CORRUPT") return fault("RECOVERY_EVIDENCE_CORRUPT");
  }
  return fault("RECOVERY_EVIDENCE_CORRUPT");
}

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && Reflect.get(error, "name") === "AbortError";
}

function aborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function validateWindow(window: RecoveryStatusWindowV1, scope: RecoveryStatusScope, itemLimit: number): void {
  const decoded = readExact(window, [
    "schemaVersion", "scope", "snapshotGenerationDigest", "sourceHealth",
    "counts", "observations", "requiredCapabilities", "windowDigest",
  ]);
  if (!decoded || decoded.get("schemaVersion") !== 1) return fault("RECOVERY_EVIDENCE_CORRUPT");
  if (window.scope.kind !== scope.kind) return fault("RECOVERY_EVIDENCE_CORRUPT");
  if (scope.kind === "session" && window.scope.kind === "session") {
    if (window.scope.sessionRef.id !== scope.sessionRef.id ||
      window.scope.sessionRef.revision !== scope.sessionRef.revision) {
      return fault("RECOVERY_EVIDENCE_CORRUPT");
    }
  }
  if (!isDigest(window.snapshotGenerationDigest) || !isDigest(window.windowDigest)) {
    return fault("RECOVERY_EVIDENCE_CORRUPT");
  }
  const health = window.sourceHealth;
  if (
    health !== "complete" && health !== "event-degraded" &&
    health !== "resource-degraded" && health !== "external-outcome-degraded"
  ) {
    return fault("RECOVERY_EVIDENCE_CORRUPT");
  }
  const countsValues = readExact(window.counts, [
    "relevantOperationCount", "runningOperationCount", "terminalLocalPendingCount",
    "reconciliationRequiredCount", "degradedOperationCount", "cleanupPendingCount",
    "resourceReconciliationRequiredCount",
  ]);
  if (!countsValues) return fault("RECOVERY_EVIDENCE_CORRUPT");
  const counts = window.counts;
  const fields = [
    counts.relevantOperationCount, counts.runningOperationCount, counts.terminalLocalPendingCount,
    counts.reconciliationRequiredCount, counts.degradedOperationCount, counts.cleanupPendingCount,
    counts.resourceReconciliationRequiredCount,
  ];
  if (fields.some((value) => !isSafeInteger(value, 0, Number.MAX_SAFE_INTEGER))) {
    return fault("RECOVERY_EVIDENCE_CORRUPT");
  }
  if (counts.degradedOperationCount > counts.relevantOperationCount) return fault("RECOVERY_EVIDENCE_CORRUPT");
  if (counts.runningOperationCount > counts.relevantOperationCount) return fault("RECOVERY_EVIDENCE_CORRUPT");
  if (counts.reconciliationRequiredCount > counts.relevantOperationCount) return fault("RECOVERY_EVIDENCE_CORRUPT");
  if (counts.terminalLocalPendingCount > counts.relevantOperationCount) return fault("RECOVERY_EVIDENCE_CORRUPT");
  if (!Array.isArray(window.observations) || !Array.isArray(window.requiredCapabilities)) {
    return fault("RECOVERY_EVIDENCE_CORRUPT");
  }
  const expectedLength = Math.min(counts.relevantOperationCount, itemLimit);
  if (window.observations.length !== expectedLength) return fault("RECOVERY_EVIDENCE_CORRUPT");
  if (window.requiredCapabilities.length > 32) return fault("RECOVERY_EVIDENCE_CORRUPT");
  for (let index = 1; index < window.requiredCapabilities.length; index += 1) {
    if (requestKey(window.requiredCapabilities[index]!) <= requestKey(window.requiredCapabilities[index - 1]!)) {
      return fault("RECOVERY_EVIDENCE_CORRUPT");
    }
  }
  const seen = new Set<string>();
  let previous: RecoveryStatusWindowV1["observations"][number] | undefined;
  for (const observation of window.observations) {
    if (observation.context !== "live") return fault("RECOVERY_EVIDENCE_CORRUPT");
    if (scope.kind === "session") {
      if (observation.operation.sessionRef.id !== scope.sessionRef.id) return fault("RECOVERY_EVIDENCE_CORRUPT");
    }
    const key = `${observation.operation.ref.id}:${observation.operation.ref.revision}`;
    if (seen.has(key)) return fault("RECOVERY_EVIDENCE_CORRUPT");
    seen.add(key);
    if (previous) {
      const prevOp = previous.operation;
      const currOp = observation.operation;
      if (prevOp.updatedAtMs < currOp.updatedAtMs) return fault("RECOVERY_EVIDENCE_CORRUPT");
      if (prevOp.updatedAtMs === currOp.updatedAtMs && prevOp.ref.id > currOp.ref.id) {
        return fault("RECOVERY_EVIDENCE_CORRUPT");
      }
      if (
        prevOp.updatedAtMs === currOp.updatedAtMs &&
        prevOp.ref.id === currOp.ref.id &&
        prevOp.ref.revision < currOp.ref.revision
      ) {
        return fault("RECOVERY_EVIDENCE_CORRUPT");
      }
    }
    previous = observation;
  }
  if (windowDigestOf(window) !== window.windowDigest) return fault("RECOVERY_EVIDENCE_CORRUPT");
}

function statusKind(input: Readonly<{
  sourceHealth: RecoveryStatusWindowV1["sourceHealth"];
  counts: RecoveryStatusWindowV1["counts"];
  capabilityDegraded: boolean;
}>): RecoveryStatusKind {
  if (
    input.capabilityDegraded ||
    input.sourceHealth !== "complete" ||
    input.counts.degradedOperationCount > 0
  ) {
    return "degraded";
  }
  if (input.counts.reconciliationRequiredCount > 0 || input.counts.resourceReconciliationRequiredCount > 0) {
    return "attention_required";
  }
  if (
    input.counts.runningOperationCount > 0 ||
    input.counts.terminalLocalPendingCount > 0 ||
    input.counts.cleanupPendingCount > 0
  ) {
    return "running";
  }
  return "idle";
}

function truthDigestOf(truth: {
  readonly manifestDigest: Sha256Digest;
  readonly negotiatedDigest: Sha256Digest;
  readonly verdicts: readonly Readonly<{ request: RecoveryCapabilityRequestV1; verdict: string }>[];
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

function projectTruth(
  union: RecoveryCapabilityTruthV1,
  requests: readonly RecoveryCapabilityRequestV1[],
): RecoveryCapabilityTruthV1 {
  const byKey = new Map(union.verdicts.map((row) => [requestKey(row.request), row]));
  const verdicts = requests.map((request) => {
    const row = byKey.get(requestKey(request));
    if (!row) return fault("RECOVERY_EVIDENCE_CORRUPT");
    return Object.freeze({ request, verdict: row.verdict });
  });
  const projected = Object.freeze({
    schemaVersion: 1 as const,
    manifestDigest: union.manifestDigest,
    negotiatedDigest: union.negotiatedDigest,
    verdicts: Object.freeze(verdicts),
    truthDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000" as Sha256Digest,
  });
  return Object.freeze({ ...projected, truthDigest: truthDigestOf(projected) });
}

export function buildRecoveryStatusWindowV1(
  input: RecoveryStatusWindowSeedV1,
): RecoveryStatusWindowV1 {
  const values = readExact(input, [
    "schemaVersion", "scope", "snapshotGenerationDigest", "sourceHealth",
    "counts", "observations", "requiredCapabilities",
  ]);
  if (!values || values.get("schemaVersion") !== 1) return fault("RECOVERY_EVIDENCE_CORRUPT");
  const scopeRaw = values.get("scope");
  const scopeValues = readExact(scopeRaw, ["kind"], ["sessionRef"]);
  if (!scopeValues) return fault("RECOVERY_EVIDENCE_CORRUPT");
  let scope: RecoveryStatusScope;
  if (scopeValues.get("kind") === "runtime" && scopeValues.size === 1) {
    scope = Object.freeze({ kind: "runtime" });
  } else if (scopeValues.get("kind") === "session") {
    const ref = decodeExactRefV1(scopeValues.get("sessionRef"), "session");
    if (ref.status !== "ok") return fault("RECOVERY_EVIDENCE_CORRUPT");
    scope = Object.freeze({ kind: "session", sessionRef: Object.freeze({ ...ref.value }) });
  } else {
    return fault("RECOVERY_EVIDENCE_CORRUPT");
  }
  const snapshotGenerationDigest = values.get("snapshotGenerationDigest");
  const sourceHealth = values.get("sourceHealth");
  if (!isDigest(snapshotGenerationDigest) ||
    (sourceHealth !== "complete" && sourceHealth !== "event-degraded" &&
      sourceHealth !== "resource-degraded" && sourceHealth !== "external-outcome-degraded")) {
    return fault("RECOVERY_EVIDENCE_CORRUPT");
  }
  const countsRaw = values.get("counts");
  const countsValues = readExact(countsRaw, [
    "relevantOperationCount", "runningOperationCount", "terminalLocalPendingCount",
    "reconciliationRequiredCount", "degradedOperationCount", "cleanupPendingCount",
    "resourceReconciliationRequiredCount",
  ]);
  if (!countsValues) return fault("RECOVERY_EVIDENCE_CORRUPT");
  const readCount = (key: string): number => {
    const value = countsValues.get(key);
    if (!isSafeInteger(value, 0, Number.MAX_SAFE_INTEGER)) return fault("RECOVERY_EVIDENCE_CORRUPT");
    return value;
  };
  const counts = Object.freeze({
    relevantOperationCount: readCount("relevantOperationCount"),
    runningOperationCount: readCount("runningOperationCount"),
    terminalLocalPendingCount: readCount("terminalLocalPendingCount"),
    reconciliationRequiredCount: readCount("reconciliationRequiredCount"),
    degradedOperationCount: readCount("degradedOperationCount"),
    cleanupPendingCount: readCount("cleanupPendingCount"),
    resourceReconciliationRequiredCount: readCount("resourceReconciliationRequiredCount"),
  });
  const observationsRaw = values.get("observations");
  const requiredCapabilitiesRaw = values.get("requiredCapabilities");
  if (!Array.isArray(observationsRaw) || !Array.isArray(requiredCapabilitiesRaw)) {
    return fault("RECOVERY_EVIDENCE_CORRUPT");
  }
  const observations = Object.freeze([...observationsRaw]) as RecoveryStatusWindowV1["observations"];
  const requiredCapabilities = Object.freeze(requiredCapabilitiesRaw.map((request) => {
    const requestValues = readExact(request, ["id", "minMajor", "minMinor", "required"]);
    const id = requestValues?.get("id");
    const minMajor = requestValues?.get("minMajor");
    const minMinor = requestValues?.get("minMinor");
    const required = requestValues?.get("required");
    if (!requestValues || typeof id !== "string" || new TextEncoder().encode(id).byteLength < 1 ||
      new TextEncoder().encode(id).byteLength > 128 || !isSafeInteger(minMajor, 0, 1_000_000) ||
      !isSafeInteger(minMinor, 0, 1_000_000) || typeof required !== "boolean") {
      return fault("RECOVERY_EVIDENCE_CORRUPT");
    }
    return Object.freeze({ id, minMajor, minMinor, required });
  }));
  const seed = Object.freeze({
    schemaVersion: 1 as const,
    scope,
    snapshotGenerationDigest,
    sourceHealth,
    counts,
    observations,
    requiredCapabilities,
  });
  const candidate = Object.freeze({
    ...seed,
    windowDigest: windowDigestOf({
      ...seed,
      windowDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    } as RecoveryStatusWindowV1),
  });
  validateWindow(candidate, scope, observations.length);
  return candidate;
}

export function createRecoveryStatusApi(input: Readonly<{
  source: RecoveryStatusSourcePort;
  capabilities: RecoveryCapabilityTruthPort;
  clock: RecoveryStatusClockPort;
  classifier: RecoveryClassifier;
}>): RecoveryStatusApi {
  const values = readExact(input, ["source", "capabilities", "clock", "classifier"]);
  if (!values) return fault("RECOVERY_STATUS_INVALID");
  const readWindow = captureMethod<RecoveryStatusSourcePort["readWindow"]>(values.get("source"), "readWindow");
  const inspectRequired = captureMethod<RecoveryCapabilityTruthPort["inspectRequired"]>(
    values.get("capabilities"),
    "inspectRequired",
  );
  const now = captureMethod<RecoveryStatusClockPort["now"]>(values.get("clock"), "now");
  const classify = captureMethod<RecoveryClassifier["classify"]>(values.get("classifier"), "classify");

  return Object.freeze({
    async inspect(request: Readonly<{
      scope: RecoveryStatusScope;
      itemLimit: number;
      signal?: AbortSignal;
    }>): Promise<RecoveryStatusSnapshot> {
      const requestValues = readExact(request, ["scope", "itemLimit"], ["signal"]);
      if (!requestValues) return fault("RECOVERY_STATUS_INVALID");
      const scope = copyScope(requestValues.get("scope"));
      const itemLimit = requestValues.get("itemLimit");
      if (!isSafeInteger(itemLimit, 0, MAX_LIMIT)) return fault("RECOVERY_STATUS_INVALID");
      const signal = requestValues.get("signal");
      if (signal !== undefined && !(signal instanceof AbortSignal)) return fault("RECOVERY_STATUS_INVALID");
      if (aborted(signal)) return fault("RECOVERY_STATUS_CANCELLED");

      let window: RecoveryStatusWindowV1;
      try {
        window = await readWindow(Object.freeze({
          context: "live" as RecoveryInspectionContext,
          scope,
          itemLimit,
          ...(signal === undefined ? {} : { signal }),
        }));
      } catch (error) {
        if (aborted(signal) || isAbortError(error)) return fault("RECOVERY_STATUS_CANCELLED");
        return mapPortError(error);
      }
      if (aborted(signal)) return fault("RECOVERY_STATUS_CANCELLED");
      try {
        validateWindow(window, scope, itemLimit);
      } catch (error) {
        if (error instanceof RecoveryStatusError) throw error;
        return fault("RECOVERY_EVIDENCE_CORRUPT");
      }

      let truth: RecoveryCapabilityTruthV1;
      try {
        truth = await inspectRequired(Object.freeze({
          requests: window.requiredCapabilities,
          ...(signal === undefined ? {} : { signal }),
        }));
      } catch (error) {
        if (aborted(signal) || isAbortError(error)) return fault("RECOVERY_STATUS_CANCELLED");
        return mapPortError(error);
      }
      if (aborted(signal)) return fault("RECOVERY_STATUS_CANCELLED");
      const truthShape = readExact(truth, [
        "schemaVersion", "manifestDigest", "negotiatedDigest", "verdicts", "truthDigest",
      ]);
      if (!truthShape || truth.schemaVersion !== 1 || !isDigest(truth.manifestDigest) ||
        !isDigest(truth.negotiatedDigest) || !isDigest(truth.truthDigest) || !Array.isArray(truth.verdicts)) {
        return fault("RECOVERY_EVIDENCE_CORRUPT");
      }
      if (truth.verdicts.length !== window.requiredCapabilities.length) return fault("RECOVERY_EVIDENCE_CORRUPT");
      for (let index = 0; index < window.requiredCapabilities.length; index += 1) {
        if (requestKey(window.requiredCapabilities[index]!) !== requestKey(truth.verdicts[index]!.request)) {
          return fault("RECOVERY_EVIDENCE_CORRUPT");
        }
      }
      if (truthDigestOf(truth) !== truth.truthDigest) return fault("RECOVERY_EVIDENCE_CORRUPT");
      const capabilityDegraded = truth.verdicts.some((row) =>
        row.request.required && row.verdict !== "available");

      let reading;
      try {
        reading = validateClockReading(now());
      } catch (error) {
        if (aborted(signal) || isAbortError(error)) return fault("RECOVERY_STATUS_CANCELLED");
        const code = typeof error === "object" && error !== null ? Reflect.get(error, "code") : undefined;
        if (code === "CLOCK_UNSAFE") return fault("CLOCK_UNSAFE");
        if (code === "HOST_RESPONSE_INVALID") return fault("HOST_RESPONSE_INVALID");
        return fault("HOST_RESPONSE_INVALID");
      }
      if (aborted(signal)) return fault("RECOVERY_STATUS_CANCELLED");

      const items = [];
      const classificationDigests: Sha256Digest[] = [];
      for (const observation of window.observations) {
        const projected = projectTruth(truth, observation.requiredCapabilities);
        const classification = classify(Object.freeze({ observation, capabilities: projected }));
        items.push(Object.freeze({
          operationRef: classification.operationRef,
          ...(classification.attemptRef === undefined ? {} : { attemptRef: classification.attemptRef }),
          decision: classification.decision,
          health: classification.health,
          reasonCodes: classification.reasonCodes,
          classificationDigest: classification.classificationDigest,
        }));
        classificationDigests.push(classification.classificationDigest);
      }

      const status = statusKind({
        sourceHealth: window.sourceHealth,
        counts: window.counts,
        capabilityDegraded,
      });
      const truncated = window.counts.relevantOperationCount > items.length;
      return Object.freeze({
        scope,
        status,
        runningOperationCount: window.counts.runningOperationCount,
        terminalLocalPendingCount: window.counts.terminalLocalPendingCount,
        reconciliationRequiredCount: window.counts.reconciliationRequiredCount,
        degradedOperationCount: window.counts.degradedOperationCount,
        cleanupPendingCount: window.counts.cleanupPendingCount,
        resourceReconciliationRequiredCount: window.counts.resourceReconciliationRequiredCount,
        items: Object.freeze(items),
        truncated,
        checkedAtMs: reading.wallTimeMs,
        sourceSnapshotDigest: window.snapshotGenerationDigest,
        stateDigest: stateDigestOf({
          scope,
          windowDigest: window.windowDigest,
          capabilityTruthDigest: truth.truthDigest,
          status,
          counts: window.counts,
          truncated,
          classificationDigests,
        }),
      });
    },
  });
}
