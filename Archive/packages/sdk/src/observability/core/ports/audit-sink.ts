import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateBoundedSafePayload,
  type AuditGate,
  type AuditProjectionV1,
  type CanonicalEventIdentityV1,
  type CriticalAuditKind,
  type ObservabilityErrorCode,
  type PrivacyProfile,
} from "../domain/schemas.js";

type ObservabilityPortVerdict<T, C extends ObservabilityErrorCode> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: C }>;

export type AuditSinkErrorCode =
  | "OBS_EVENT_INVALID"
  | "OBS_PAYLOAD_REDACTED"
  | "OBS_AUDIT_UNAVAILABLE"
  | "OBS_AUDIT_CORRUPT";

export type AuditAppendReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "audit";
  readonly ref: ExactRef<"audit-append">;
  readonly source: CanonicalEventIdentityV1;
  readonly auditKind: CriticalAuditKind;
  readonly auditGate: AuditGate;
  readonly durable: true;
  readonly replayed: boolean;
}>;

export type AuditAppendStatusV1 =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly state: "durable";
      readonly ref: ExactRef<"audit-append">;
      readonly source: CanonicalEventIdentityV1;
      readonly auditKind: CriticalAuditKind;
      readonly auditGate: AuditGate;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly state: "absent";
      readonly ref: ExactRef<"audit-append">;
    }>;

export interface AuditSinkPort {
  append(
    input: AuditProjectionV1,
  ): Promise<ObservabilityPortVerdict<AuditAppendReceiptV1, AuditSinkErrorCode>>;
  status(
    ref: ExactRef<"audit-append">,
  ): Promise<ObservabilityPortVerdict<AuditAppendStatusV1, AuditSinkErrorCode>>;
}

const TEXT_ENCODER = new TextEncoder();
const EVENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const KIND_PATTERN = /^[a-z][a-z0-9]*(?:[._][a-z][a-z0-9]*){0,7}$/;
const CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/;
const DECIMAL_SEQUENCE = /^[1-9][0-9]*$/;
const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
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
const PROJECTION_KEYS = Object.freeze([
  "schemaVersion",
  "projectionKind",
  "privacy",
  "source",
  "kind",
  "cursor",
  "occurredAtMs",
  "auditKind",
  "auditGate",
  "payload",
]);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "projectionKind",
  "ref",
  "source",
  "auditKind",
  "auditGate",
  "durable",
  "replayed",
]);
const STATUS_REQUIRED = Object.freeze(["schemaVersion", "state", "ref"]);
const STATUS_OPTIONAL = Object.freeze(["source", "auditKind", "auditGate"]);

type ClosedSnapshot = ReadonlyMap<string, unknown>;

function invalid<T>(): ObservabilityPortVerdict<T, AuditSinkErrorCode> {
  return Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
}

function ok<T>(value: T): ObservabilityPortVerdict<T, AuditSinkErrorCode> {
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

function isTime(input: unknown): input is number {
  return typeof input === "number"
    && Number.isSafeInteger(input)
    && !Object.is(input, -0)
    && input >= 0;
}

function isCursor(input: unknown): input is string {
  return typeof input === "string" && input.length > 0 && CURSOR_PATTERN.test(input);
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

function copyBoundedPayload(
  privacy: PrivacyProfile,
  payload: unknown,
): ObservabilityPortVerdict<AuditProjectionV1["payload"], AuditSinkErrorCode> {
  const checked = validateBoundedSafePayload(Object.freeze({ privacy, payload }));
  if (checked.status === "error") {
    return Object.freeze({ status: "error", code: checked.code });
  }
  return Object.freeze({ status: "ok", value: checked.value });
}

export function validateAuditProjectionV1(
  input: unknown,
): ObservabilityPortVerdict<AuditProjectionV1, AuditSinkErrorCode> {
  const snapshot = readClosed(input, PROJECTION_KEYS);
  if (!snapshot || snapshot.get("schemaVersion") !== 1 || snapshot.get("projectionKind") !== "audit") {
    return invalid();
  }
  const privacy = snapshot.get("privacy");
  const auditKind = snapshot.get("auditKind");
  const auditGate = snapshot.get("auditGate");
  const kind = snapshot.get("kind");
  const cursor = snapshot.get("cursor");
  const occurredAtMs = snapshot.get("occurredAtMs");
  const source = copyIdentity(snapshot.get("source"));
  if (
    !isPrivacy(privacy)
    || !isAuditKind(auditKind)
    || !isAuditGate(auditGate)
    || !isKind(kind)
    || !isCursor(cursor)
    || !isTime(occurredAtMs)
    || !source
  ) {
    return invalid();
  }
  const payload = copyBoundedPayload(privacy, snapshot.get("payload"));
  if (payload.status === "error") {
    return payload;
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "audit" as const,
    privacy,
    source,
    kind,
    cursor,
    occurredAtMs,
    auditKind,
    auditGate,
    payload: payload.value,
  }));
}

export function validateAuditAppendReceiptV1(
  input: unknown,
): ObservabilityPortVerdict<AuditAppendReceiptV1, AuditSinkErrorCode> {
  const snapshot = readClosed(input, RECEIPT_KEYS);
  if (
    !snapshot
    || snapshot.get("schemaVersion") !== 1
    || snapshot.get("projectionKind") !== "audit"
    || snapshot.get("durable") !== true
  ) {
    return invalid();
  }
  const replayed = snapshot.get("replayed");
  const ref = copyRef(snapshot.get("ref"), "audit-append");
  const source = copyIdentity(snapshot.get("source"));
  const auditKind = snapshot.get("auditKind");
  const auditGate = snapshot.get("auditGate");
  if (
    typeof replayed !== "boolean"
    || !ref
    || !source
    || !isAuditKind(auditKind)
    || !isAuditGate(auditGate)
  ) {
    return invalid();
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "audit" as const,
    ref,
    source,
    auditKind,
    auditGate,
    durable: true as const,
    replayed,
  }));
}

export function validateAuditAppendStatusV1(
  input: unknown,
): ObservabilityPortVerdict<AuditAppendStatusV1, AuditSinkErrorCode> {
  const snapshot = readClosed(input, STATUS_REQUIRED, STATUS_OPTIONAL);
  if (!snapshot || snapshot.get("schemaVersion") !== 1) {
    return invalid();
  }
  const ref = copyRef(snapshot.get("ref"), "audit-append");
  if (!ref) {
    return invalid();
  }
  const state = snapshot.get("state");
  if (state === "absent") {
    if (snapshot.has("source") || snapshot.has("auditKind") || snapshot.has("auditGate")) {
      return invalid();
    }
    return ok(Object.freeze({
      schemaVersion: 1 as const,
      state: "absent" as const,
      ref,
    }));
  }
  if (state !== "durable") {
    return invalid();
  }
  const source = snapshot.has("source") ? copyIdentity(snapshot.get("source")) : undefined;
  const auditKind = snapshot.get("auditKind");
  const auditGate = snapshot.get("auditGate");
  if (!source || !isAuditKind(auditKind) || !isAuditGate(auditGate)) {
    return invalid();
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    state: "durable" as const,
    ref,
    source,
    auditKind,
    auditGate,
  }));
}
