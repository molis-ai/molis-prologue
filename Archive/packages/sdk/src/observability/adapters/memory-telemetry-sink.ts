import type { CanonicalEventIdentityV1 } from "../core/domain/schemas.js";
import {
  validateTelemetryHealthV1,
  validateTelemetryProjectionV1,
  type TelemetryEmitReceiptV1,
  type TelemetryHealthV1,
  type TelemetrySinkErrorCode,
  type TelemetrySinkPort,
} from "../core/ports/telemetry-sink.js";

export type MemoryTelemetrySinkModeV1 = "accept" | "gap" | "degraded";

type ObservabilityPortVerdict<T, C extends TelemetrySinkErrorCode> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: C }>;

type ClosedSnapshot = ReadonlyMap<string, unknown>;
type TelemetryHealthState = "ok" | "degraded" | "gap";

type ParsedCreate =
  | Readonly<{ readonly valid: true; readonly mode: MemoryTelemetrySinkModeV1 }>
  | Readonly<{ readonly valid: false }>;

const CREATE_KEYS = Object.freeze(["mode"]);
const MODES: ReadonlySet<string> = new Set(["accept", "gap", "degraded"]);

function freezeDeep<T>(value: T, seen: Set<object> = new Set()): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      freezeDeep(item, seen);
    }
    return Object.freeze(value);
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      freezeDeep(descriptor.value, seen);
    }
  }
  return Object.freeze(value);
}

function invalid<T>(): ObservabilityPortVerdict<T, "OBS_EVENT_INVALID"> {
  return freezeDeep({ status: "error", code: "OBS_EVENT_INVALID" });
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

function isMode(input: unknown): input is MemoryTelemetrySinkModeV1 {
  return typeof input === "string" && MODES.has(input);
}

function copySource(input: CanonicalEventIdentityV1): CanonicalEventIdentityV1 {
  return Object.freeze({
    eventId: input.eventId,
    streamRef: Object.freeze({
      kind: input.streamRef.kind,
      id: input.streamRef.id,
      revision: input.streamRef.revision,
    }),
    sequence: input.sequence,
  });
}

function modeHealth(mode: MemoryTelemetrySinkModeV1): TelemetryHealthState {
  return mode === "accept" ? "ok" : mode;
}

function emitShape(
  mode: MemoryTelemetrySinkModeV1,
): Readonly<{ readonly health: TelemetryHealthState; readonly accepted: boolean }> {
  if (mode === "accept") {
    return Object.freeze({ health: "ok" as const, accepted: true });
  }
  return Object.freeze({ health: mode, accepted: false });
}

function parseCreate(input: unknown): ParsedCreate {
  if (input === undefined) {
    return Object.freeze({ valid: true, mode: "accept" });
  }
  const snapshot = readClosed(input, [], CREATE_KEYS);
  if (!snapshot) {
    return Object.freeze({ valid: false });
  }
  if (!snapshot.has("mode")) {
    return Object.freeze({ valid: true, mode: "accept" });
  }
  const raw = snapshot.get("mode");
  if (!isMode(raw)) {
    return Object.freeze({ valid: false });
  }
  return Object.freeze({ valid: true, mode: raw });
}

function closedSink(
  emit: TelemetrySinkPort["emit"],
  health: TelemetrySinkPort["health"],
): TelemetrySinkPort {
  return Object.freeze({ emit, health });
}

function emitReceipt(
  source: CanonicalEventIdentityV1,
  shape: Readonly<{ readonly health: TelemetryHealthState; readonly accepted: boolean }>,
): ObservabilityPortVerdict<TelemetryEmitReceiptV1, TelemetrySinkErrorCode> {
  return freezeDeep({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      projectionKind: "telemetry" as const,
      source: copySource(source),
      health: shape.health,
      accepted: shape.accepted,
    }),
  });
}

function healthReceipt(
  health: TelemetryHealthState,
): ObservabilityPortVerdict<TelemetryHealthV1, TelemetrySinkErrorCode> {
  return freezeDeep(validateTelemetryHealthV1({
    schemaVersion: 1,
    health,
  }));
}

export function createMemoryTelemetrySinkV1(input?: unknown): TelemetrySinkPort {
  const parsed = parseCreate(input);
  if (!parsed.valid) {
    return closedSink(
      async () => invalid(),
      async () => invalid(),
    );
  }
  const { mode } = parsed;
  return closedSink(
    async (raw) => {
      const projection = validateTelemetryProjectionV1(raw);
      if (projection.status === "error") {
        return freezeDeep(projection);
      }
      return emitReceipt(projection.value.source, emitShape(mode));
    },
    async () => healthReceipt(modeHealth(mode)),
  );
}
