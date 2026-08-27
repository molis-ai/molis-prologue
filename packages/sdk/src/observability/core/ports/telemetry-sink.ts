import type { ExactRef } from "../../../kernel/identity.js";
import type {
  CanonicalEventIdentityV1,
  ObservabilityErrorCode,
  PrivacyProfile,
  TelemetryProjectionV1,
} from "../domain/schemas.js";

type ObservabilityPortVerdict<T, C extends ObservabilityErrorCode> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: C }>;

export type TelemetrySinkErrorCode = "OBS_EVENT_INVALID" | "OBS_SINK_BACKPRESSURE";
type TelemetryHealthState = "ok" | "degraded" | "gap";

export type TelemetryEmitReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "telemetry";
  readonly source: CanonicalEventIdentityV1;
  readonly health: "ok" | "degraded" | "gap";
  readonly accepted: boolean;
}>;

export type TelemetryHealthV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly health: "ok" | "degraded" | "gap";
}>;

export interface TelemetrySinkPort {
  emit(
    input: TelemetryProjectionV1,
  ): Promise<ObservabilityPortVerdict<TelemetryEmitReceiptV1, TelemetrySinkErrorCode>>;
  health(): Promise<ObservabilityPortVerdict<TelemetryHealthV1, TelemetrySinkErrorCode>>;
}

const TEXT_ENCODER = new TextEncoder();
const EVENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const KIND_PATTERN = /^[a-z][a-z0-9]*(?:[._][a-z][a-z0-9]*){0,7}$/;
const DECIMAL_SEQUENCE = /^[1-9][0-9]*$/;
const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const PROJECTION_KEYS = Object.freeze([
  "schemaVersion",
  "projectionKind",
  "privacy",
  "source",
  "kind",
  "health",
]);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "projectionKind",
  "source",
  "health",
  "accepted",
]);
const HEALTH_KEYS = Object.freeze(["schemaVersion", "health"]);

type ClosedSnapshot = ReadonlyMap<string, unknown>;

function invalid<T>(): ObservabilityPortVerdict<T, TelemetrySinkErrorCode> {
  return Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
}

function ok<T>(value: T): ObservabilityPortVerdict<T, TelemetrySinkErrorCode> {
  return Object.freeze({ status: "ok", value });
}

function readClosed(
  input: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): ClosedSnapshot | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const allowed = new Set([...required, ...optional]);
    const keys = Reflect.ownKeys(input);
    if (
      keys.length < required.length
      || keys.length > allowed.size
      || keys.some((key) => typeof key !== "string" || !allowed.has(key))
    ) {
      return undefined;
    }
    const output = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string") {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor
        || !("value" in descriptor)
        || descriptor.enumerable !== true
        || descriptor.value === undefined
      ) {
        return undefined;
      }
      output.set(key, descriptor.value);
    }
    if (required.some((key) => !output.has(key))) {
      return undefined;
    }
    return output;
  } catch {
    return undefined;
  }
}

function utf8Within(input: string, minimum: number, maximum: number): boolean {
  const length = TEXT_ENCODER.encode(input).byteLength;
  return length >= minimum && length <= maximum;
}

function isEventId(input: unknown): input is string {
  return typeof input === "string" && utf8Within(input, 1, 128) && EVENT_ID_PATTERN.test(input);
}

function isKind(input: unknown): input is string {
  return typeof input === "string" && utf8Within(input, 1, 128) && KIND_PATTERN.test(input);
}

function isVersion(input: unknown): input is number {
  return typeof input === "number"
    && Number.isInteger(input)
    && !Object.is(input, -0)
    && input >= 1
    && input <= 2_147_483_647;
}

function isPrivacy(input: unknown): input is PrivacyProfile {
  return input === "standard" || input === "private";
}

function isHealth(input: unknown): input is TelemetryHealthState {
  return input === "ok" || input === "degraded" || input === "gap";
}

function coerceSequence(input: unknown): bigint | undefined {
  if (typeof input === "bigint") {
    return input >= 1n && input <= MAX_SEQUENCE ? input : undefined;
  }
  if (typeof input === "string" && DECIMAL_SEQUENCE.test(input)) {
    try {
      const value = BigInt(input);
      return value >= 1n && value <= MAX_SEQUENCE ? value : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const snapshot = readClosed(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const id = snapshot.get("id");
  const revision = snapshot.get("revision");
  if (
    snapshot.get("kind") !== kind
    || typeof id !== "string"
    || !utf8Within(id, 1, 256)
    || !ID_PATTERN.test(id)
    || !isVersion(revision)
  ) {
    return undefined;
  }
  return Object.freeze({ kind, id, revision });
}

function copyIdentity(input: unknown): CanonicalEventIdentityV1 | undefined {
  const snapshot = readClosed(input, ["eventId", "streamRef", "sequence"]);
  if (!snapshot) {
    return undefined;
  }
  const eventId = snapshot.get("eventId");
  const streamRef = copyRef(snapshot.get("streamRef"), "event-stream");
  const sequence = coerceSequence(snapshot.get("sequence"));
  if (!isEventId(eventId) || !streamRef || sequence === undefined) {
    return undefined;
  }
  return Object.freeze({ eventId, streamRef, sequence });
}

function isAcceptedHealth(
  accepted: boolean,
  health: TelemetryHealthState,
): boolean {
  return accepted ? health === "ok" || health === "degraded" : health === "gap";
}

export function validateTelemetryProjectionV1(
  input: unknown,
): ObservabilityPortVerdict<TelemetryProjectionV1, TelemetrySinkErrorCode> {
  const snapshot = readClosed(input, PROJECTION_KEYS);
  if (
    !snapshot
    || snapshot.get("schemaVersion") !== 1
    || snapshot.get("projectionKind") !== "telemetry"
  ) {
    return invalid();
  }
  const privacy = snapshot.get("privacy");
  const kind = snapshot.get("kind");
  const health = snapshot.get("health");
  const source = copyIdentity(snapshot.get("source"));
  if (!isPrivacy(privacy) || !isKind(kind) || !isHealth(health) || !source) {
    return invalid();
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "telemetry" as const,
    privacy,
    source,
    kind,
    health,
  }));
}

export function validateTelemetryEmitReceiptV1(
  input: unknown,
): ObservabilityPortVerdict<TelemetryEmitReceiptV1, TelemetrySinkErrorCode> {
  const snapshot = readClosed(input, RECEIPT_KEYS);
  if (
    !snapshot
    || snapshot.get("schemaVersion") !== 1
    || snapshot.get("projectionKind") !== "telemetry"
  ) {
    return invalid();
  }
  const accepted = snapshot.get("accepted");
  const health = snapshot.get("health");
  const source = copyIdentity(snapshot.get("source"));
  if (
    !source
    || typeof accepted !== "boolean"
    || !isHealth(health)
    || !isAcceptedHealth(accepted, health)
  ) {
    return invalid();
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "telemetry" as const,
    source,
    health,
    accepted,
  }));
}

export function validateTelemetryHealthV1(
  input: unknown,
): ObservabilityPortVerdict<TelemetryHealthV1, TelemetrySinkErrorCode> {
  const snapshot = readClosed(input, HEALTH_KEYS);
  if (!snapshot || snapshot.get("schemaVersion") !== 1) {
    return invalid();
  }
  const health = snapshot.get("health");
  if (!isHealth(health)) {
    return invalid();
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    health,
  }));
}
