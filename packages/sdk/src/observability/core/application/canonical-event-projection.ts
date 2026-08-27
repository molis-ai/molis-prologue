import {
  projectAudit,
  projectSafeEvent,
  projectUnknownEnvelope,
  type AuditGate,
  type AuditProjectionV1,
  type CanonicalEventIdentityV1,
  type CriticalAuditKind,
  type PrivacyProfile,
  type SafeEventProjectionV1,
  type UnknownEnvelopeV1,
} from "../domain/schemas.js";
import {
  validateAuditAppendReceiptV1,
  type AuditAppendReceiptV1,
  type AuditSinkPort,
} from "../ports/audit-sink.js";
import {
  validateTelemetryEmitReceiptV1,
  validateTelemetryProjectionV1,
  type TelemetryEmitReceiptV1,
  type TelemetrySinkPort,
} from "../ports/telemetry-sink.js";

export const TELEMETRY_INFLIGHT_BOUND_V1 = 1 as const;

export type ProjectionServiceErrorCode =
  | "OBS_EVENT_INVALID"
  | "OBS_PAYLOAD_REDACTED"
  | "OBS_AUDIT_UNAVAILABLE"
  | "OBS_AUDIT_CORRUPT";

export type ObservabilityApplicationVerdict<T, C extends ProjectionServiceErrorCode> =
  | { readonly status: "ok"; readonly value: T }
  | { readonly status: "error"; readonly code: C };

export type ProjectRouteV1 =
  | { readonly projectionKind: "safe_event" }
  | { readonly projectionKind: "unknown_envelope" }
  | { readonly projectionKind: "telemetry" }
  | {
      readonly projectionKind: "audit";
      readonly auditKind: CriticalAuditKind;
      readonly auditGate: AuditGate;
    };

export type AuditDispatchV1 =
  | {
      readonly auditKind: CriticalAuditKind;
      readonly auditGate: AuditGate;
      readonly outcome: "durable";
      readonly receipt: AuditAppendReceiptV1;
    }
  | {
      readonly auditKind: CriticalAuditKind;
      readonly auditGate: AuditGate;
      readonly outcome: "retryable";
      readonly code: "OBS_AUDIT_UNAVAILABLE" | "OBS_AUDIT_CORRUPT";
    };

export type ProjectionDispatchV1 = {
  readonly schemaVersion: 1;
  readonly source: CanonicalEventIdentityV1;
  readonly cursor: string;
  readonly privacy: PrivacyProfile;
  readonly auditCommitGate: "passed" | "not_required";
  readonly safeEvent?: SafeEventProjectionV1;
  readonly unknown?: UnknownEnvelopeV1;
  readonly audit?: AuditDispatchV1;
  readonly telemetry?: TelemetryEmitReceiptV1;
};

export interface CanonicalEventProjectionServiceV1 {
  project(
    input: unknown,
  ): Promise<ObservabilityApplicationVerdict<ProjectionDispatchV1, ProjectionServiceErrorCode>>;
}

const AUDIT_KINDS: ReadonlySet<string> = new Set([
  "host_handshake",
  "credential_lifecycle",
  "policy_deny",
  "policy_grant",
  "approval_decision",
  "effect_prepare",
  "effect_dispatch",
  "effect_terminal",
  "effect_reconcile",
  "secret_scan_decision",
  "secret_scan_override",
  "secure_delete",
  "key_destroy",
  "migration_cutover",
  "release_verdict",
]);
const AUDIT_GATES: ReadonlySet<string> = new Set([
  "auditBeforeCommit",
  "auditAfterCommitRecoverable",
]);

type ClosedSnapshot = ReadonlyMap<string, unknown>;
type ParsedRoutes = Readonly<{
  readonly wantSafeEvent: boolean;
  readonly wantUnknown: boolean;
  readonly wantTelemetry: boolean;
  readonly audit?: Readonly<{
    readonly auditKind: CriticalAuditKind;
    readonly auditGate: AuditGate;
  }>;
}>;
type AuditAttempt =
  | { readonly kind: "durable"; readonly receipt: AuditAppendReceiptV1 }
  | { readonly kind: "retryable"; readonly code: "OBS_AUDIT_UNAVAILABLE" | "OBS_AUDIT_CORRUPT" }
  | { readonly kind: "error"; readonly code: ProjectionServiceErrorCode };

function invalid<C extends ProjectionServiceErrorCode = "OBS_EVENT_INVALID">(
  code: C = "OBS_EVENT_INVALID" as C,
): { readonly status: "error"; readonly code: C } {
  return Object.freeze({ status: "error", code });
}

function ok<T>(value: T): { readonly status: "ok"; readonly value: T } {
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

function asDenseArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    const expected = Array.from({ length: input.length }, (_, index) => String(index)).concat("length");
    if (keys.length !== expected.length || keys.some((key) => !expected.includes(String(key)))) {
      return undefined;
    }
    const output: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      output.push(descriptor.value);
    }
    return output;
  } catch {
    return undefined;
  }
}

function isPrivacy(input: unknown): input is PrivacyProfile {
  return input === "standard" || input === "private";
}

function isAuditKind(input: unknown): input is CriticalAuditKind {
  return typeof input === "string" && AUDIT_KINDS.has(input);
}

function isAuditGate(input: unknown): input is AuditGate {
  return typeof input === "string" && AUDIT_GATES.has(input);
}

function hasFunction(target: unknown, name: string): boolean {
  if (target === null || (typeof target !== "object" && typeof target !== "function")) {
    return false;
  }
  try {
    return typeof Reflect.get(target, name) === "function";
  } catch {
    return false;
  }
}

function parseRoute(input: unknown): ProjectRouteV1 | undefined {
  const kindOnly = readClosed(input, ["projectionKind"]);
  if (kindOnly) {
    const projectionKind = kindOnly.get("projectionKind");
    if (
      projectionKind === "safe_event"
      || projectionKind === "unknown_envelope"
      || projectionKind === "telemetry"
    ) {
      return Object.freeze({ projectionKind });
    }
    return undefined;
  }
  const audit = readClosed(input, ["projectionKind", "auditKind", "auditGate"]);
  if (!audit || audit.get("projectionKind") !== "audit") {
    return undefined;
  }
  const auditKind = audit.get("auditKind");
  const auditGate = audit.get("auditGate");
  if (!isAuditKind(auditKind) || !isAuditGate(auditGate)) {
    return undefined;
  }
  return Object.freeze({
    projectionKind: "audit" as const,
    auditKind,
    auditGate,
  });
}

function parseRoutes(input: unknown): ParsedRoutes | undefined {
  const rows = asDenseArray(input);
  if (!rows || rows.length < 1 || rows.length > 4) {
    return undefined;
  }
  const seen = new Set<string>();
  let wantSafeEvent = false;
  let wantUnknown = false;
  let wantTelemetry = false;
  let audit: ParsedRoutes["audit"];
  for (const row of rows) {
    const route = parseRoute(row);
    if (!route || seen.has(route.projectionKind)) {
      return undefined;
    }
    seen.add(route.projectionKind);
    if (route.projectionKind === "safe_event") {
      wantSafeEvent = true;
    } else if (route.projectionKind === "unknown_envelope") {
      wantUnknown = true;
    } else if (route.projectionKind === "telemetry") {
      wantTelemetry = true;
    } else {
      audit = Object.freeze({
        auditKind: route.auditKind,
        auditGate: route.auditGate,
      });
    }
  }
  if (wantSafeEvent && wantUnknown) {
    return undefined;
  }
  return Object.freeze({
    wantSafeEvent,
    wantUnknown,
    wantTelemetry,
    ...(audit ? { audit } : {}),
  });
}

function identitiesEqual(
  left: CanonicalEventIdentityV1,
  right: CanonicalEventIdentityV1,
): boolean {
  return left.eventId === right.eventId
    && left.streamRef.kind === right.streamRef.kind
    && left.streamRef.id === right.streamRef.id
    && left.streamRef.revision === right.streamRef.revision
    && left.sequence === right.sequence;
}

function verdictStatus(input: unknown): "ok" | "error" | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    const status = Reflect.get(input, "status");
    return status === "ok" || status === "error" ? status : undefined;
  } catch {
    return undefined;
  }
}

function verdictCode(input: unknown): unknown {
  try {
    return Reflect.get(input as object, "code");
  } catch {
    return undefined;
  }
}

function verdictValue(input: unknown): unknown {
  try {
    return Reflect.get(input as object, "value");
  } catch {
    return undefined;
  }
}

function gapReceipt(source: CanonicalEventIdentityV1): TelemetryEmitReceiptV1 {
  const checked = validateTelemetryEmitReceiptV1(Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "telemetry" as const,
    source,
    health: "gap" as const,
    accepted: false,
  }));
  if (checked.status === "ok") {
    return checked.value;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "telemetry" as const,
    source,
    health: "gap" as const,
    accepted: false,
  });
}

function classifyAuditSinkError(code: unknown): AuditAttempt {
  if (code === "OBS_EVENT_INVALID" || code === "OBS_PAYLOAD_REDACTED") {
    return { kind: "error", code };
  }
  if (code === "OBS_AUDIT_UNAVAILABLE" || code === "OBS_AUDIT_CORRUPT") {
    return { kind: "retryable", code };
  }
  return { kind: "retryable", code: "OBS_AUDIT_CORRUPT" };
}

async function appendAudit(
  sink: AuditSinkPort,
  projection: AuditProjectionV1,
): Promise<AuditAttempt> {
  try {
    const result = await sink.append(projection);
    const status = verdictStatus(result);
    if (status === "error") {
      return classifyAuditSinkError(verdictCode(result));
    }
    if (status !== "ok") {
      return { kind: "retryable", code: "OBS_AUDIT_CORRUPT" };
    }
    const checked = validateAuditAppendReceiptV1(verdictValue(result));
    if (
      checked.status === "error"
      || checked.value.durable !== true
      || checked.value.auditKind !== projection.auditKind
      || checked.value.auditGate !== projection.auditGate
      || !identitiesEqual(checked.value.source, projection.source)
    ) {
      return { kind: "retryable", code: "OBS_AUDIT_CORRUPT" };
    }
    return { kind: "durable", receipt: checked.value };
  } catch {
    return { kind: "retryable", code: "OBS_AUDIT_UNAVAILABLE" };
  }
}

function freezeDispatch(input: {
  readonly source: CanonicalEventIdentityV1;
  readonly cursor: string;
  readonly privacy: PrivacyProfile;
  readonly auditCommitGate: "passed" | "not_required";
  readonly safeEvent?: SafeEventProjectionV1;
  readonly unknown?: UnknownEnvelopeV1;
  readonly audit?: AuditDispatchV1;
  readonly telemetry?: TelemetryEmitReceiptV1;
}): ProjectionDispatchV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    source: input.source,
    cursor: input.cursor,
    privacy: input.privacy,
    auditCommitGate: input.auditCommitGate,
    ...(input.safeEvent ? { safeEvent: input.safeEvent } : {}),
    ...(input.unknown ? { unknown: input.unknown } : {}),
    ...(input.audit ? { audit: input.audit } : {}),
    ...(input.telemetry ? { telemetry: input.telemetry } : {}),
  });
}

export function createCanonicalEventProjectionService(
  input: unknown,
): ObservabilityApplicationVerdict<CanonicalEventProjectionServiceV1, "OBS_EVENT_INVALID"> {
  const snapshot = readClosed(input, ["auditSink", "telemetrySink"]);
  if (!snapshot) {
    return invalid();
  }
  const auditSink = snapshot.get("auditSink");
  const telemetrySink = snapshot.get("telemetrySink");
  if (
    !hasFunction(auditSink, "append")
    || !hasFunction(auditSink, "status")
    || !hasFunction(telemetrySink, "emit")
    || !hasFunction(telemetrySink, "health")
  ) {
    return invalid();
  }
  const auditPort = auditSink as AuditSinkPort;
  const telemetryPort = telemetrySink as TelemetrySinkPort;
  let inflight = 0;

  const service: CanonicalEventProjectionServiceV1 = Object.freeze({
    async project(raw: unknown) {
      const request = readClosed(raw, ["privacy", "event", "routes"]);
      if (!request) {
        return invalid();
      }
      const privacy = request.get("privacy");
      const event = request.get("event");
      const routes = parseRoutes(request.get("routes"));
      if (!isPrivacy(privacy) || event === undefined || !routes) {
        return invalid();
      }

      const envelope = projectUnknownEnvelope(Object.freeze({ privacy, event }));
      if (envelope.status === "error") {
        return invalid(envelope.code);
      }
      const source = envelope.value.source;
      const cursor = envelope.value.cursor;
      const kind = envelope.value.kind;

      let safeEvent: SafeEventProjectionV1 | undefined;
      if (routes.wantSafeEvent) {
        const projected = projectSafeEvent(Object.freeze({ privacy, event }));
        if (projected.status === "error") {
          return invalid(projected.code);
        }
        safeEvent = projected.value;
      }

      let auditProjection: AuditProjectionV1 | undefined;
      if (routes.audit) {
        const projected = projectAudit(Object.freeze({
          privacy,
          event,
          auditKind: routes.audit.auditKind,
          auditGate: routes.audit.auditGate,
        }));
        if (projected.status === "error") {
          return invalid(projected.code);
        }
        auditProjection = projected.value;
      }

      let telemetryReady: ReturnType<typeof validateTelemetryProjectionV1> | undefined;
      if (routes.wantTelemetry) {
        telemetryReady = validateTelemetryProjectionV1(Object.freeze({
          schemaVersion: 1 as const,
          projectionKind: "telemetry" as const,
          privacy,
          source,
          kind,
          health: "ok" as const,
        }));
        if (telemetryReady.status === "error") {
          return invalid();
        }
      }

      let auditDispatch: AuditDispatchV1 | undefined;
      const auditRoute = routes.audit;
      if (auditRoute && auditProjection) {
        const attempt = await appendAudit(auditPort, auditProjection);
        if (attempt.kind === "error") {
          return invalid(attempt.code);
        }
        if (attempt.kind === "retryable") {
          if (auditRoute.auditGate === "auditBeforeCommit") {
            return invalid(attempt.code);
          }
          auditDispatch = Object.freeze({
            auditKind: auditRoute.auditKind,
            auditGate: auditRoute.auditGate,
            outcome: "retryable" as const,
            code: attempt.code,
          });
        } else {
          auditDispatch = Object.freeze({
            auditKind: auditRoute.auditKind,
            auditGate: auditRoute.auditGate,
            outcome: "durable" as const,
            receipt: attempt.receipt,
          });
        }
      }

      let telemetry: TelemetryEmitReceiptV1 | undefined;
      if (routes.wantTelemetry && telemetryReady && telemetryReady.status === "ok") {
        if (inflight >= TELEMETRY_INFLIGHT_BOUND_V1) {
          telemetry = gapReceipt(source);
        } else {
          // Bound is observed by concurrent project() only if increment happens before emit.
          inflight += 1;
          try {
            const result = await telemetryPort.emit(telemetryReady.value);
            const status = verdictStatus(result);
            if (status === "ok") {
              const checked = validateTelemetryEmitReceiptV1(verdictValue(result));
              telemetry = checked.status === "ok" && identitiesEqual(checked.value.source, source)
                ? checked.value
                : gapReceipt(source);
            } else {
              telemetry = gapReceipt(source);
            }
          } catch {
            telemetry = gapReceipt(source);
          } finally {
            inflight -= 1;
          }
        }
      }

      return ok(freezeDispatch({
        source,
        cursor,
        privacy,
        auditCommitGate: auditDispatch?.outcome === "durable" ? "passed" : "not_required",
        ...(safeEvent ? { safeEvent } : {}),
        ...(routes.wantUnknown ? { unknown: envelope.value } : {}),
        ...(auditDispatch ? { audit: auditDispatch } : {}),
        ...(telemetry ? { telemetry } : {}),
      }));
    },
  });
  return ok(service);
}
