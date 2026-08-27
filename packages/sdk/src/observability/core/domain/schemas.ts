import type { ExactRef } from "../../../kernel/identity.js";

export type PrivacyProfile = "standard" | "private";
export type ObservabilityProjectionKind =
  | "safe_event" | "audit" | "telemetry" | "unknown_envelope";
export type CriticalAuditKind =
  | "host_handshake" | "credential_lifecycle"
  | "policy_deny" | "policy_grant" | "approval_decision"
  | "effect_prepare" | "effect_dispatch" | "effect_terminal" | "effect_reconcile"
  | "secret_scan_decision" | "secret_scan_override"
  | "secure_delete" | "key_destroy" | "migration_cutover" | "release_verdict";
export type AuditGate = "auditBeforeCommit" | "auditAfterCommitRecoverable";
export type RedactionDenyClass =
  | "secret" | "credential" | "raw_prompt" | "reasoning"
  | "memory_body" | "artifact_body" | "mcp_body"
  | "local_path" | "http_auth" | "query_token";
export type RedactedMarkerV1 = Readonly<{
  readonly redacted: true;
  readonly class: RedactionDenyClass | "unknown_payload";
}>;
export type CanonicalEventIdentityV1 = Readonly<{
  readonly eventId: string;
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
}>;
export type BoundedSafePayloadV1 =
  | null | boolean | number | string
  | readonly BoundedSafePayloadV1[]
  | Readonly<{ readonly [key: string]: BoundedSafePayloadV1 }>;
export type SafeEventProjectionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "safe_event";
  readonly privacy: PrivacyProfile;
  readonly source: CanonicalEventIdentityV1;
  readonly kind: string;
  readonly cursor: string;
  readonly occurredAtMs: number;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly payload: BoundedSafePayloadV1;
  readonly payloadSchemaVersion: number;
  readonly digest: `sha256:${string}`;
  readonly prevDigest: `sha256:${string}` | null;
}>;
export type AuditProjectionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "audit";
  readonly privacy: PrivacyProfile;
  readonly source: CanonicalEventIdentityV1;
  readonly kind: string;
  readonly cursor: string;
  readonly occurredAtMs: number;
  readonly auditKind: CriticalAuditKind;
  readonly auditGate: AuditGate;
  readonly payload: BoundedSafePayloadV1;
}>;
export type UnknownEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "unknown_envelope";
  readonly privacy: PrivacyProfile;
  readonly source: CanonicalEventIdentityV1;
  readonly kind: string;
  readonly cursor: string;
  readonly occurredAtMs: number;
  readonly payload: RedactedMarkerV1;
}>;
export type TelemetryProjectionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "telemetry";
  readonly privacy: PrivacyProfile;
  readonly source: CanonicalEventIdentityV1;
  readonly kind: string;
  readonly health: "ok" | "degraded" | "gap";
}>;
export type ObservabilityErrorCode =
  | "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED" | "OBS_SINK_BACKPRESSURE"
  | "OBS_AUDIT_UNAVAILABLE" | "OBS_AUDIT_CORRUPT" | "OBS_EXPORT_DENIED"
  | "OBS_FIXTURE_INCOMPATIBLE" | "OBS_REPLAY_EXTERNAL_EFFECT_DENIED"
  | "OBS_CARD_ACTION_INVALID" | "OBS_EVIDENCE_INCOMPLETE";
export type ErrorCatalogEntryV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly code: string;
  readonly ownerItem: string;
  readonly retry: string;
  readonly recovery: string;
  readonly reconcile: "none" | "fail_closed" | "reconciliation_required" | "unresolved";
  readonly safeMessageKind: "code-equals-message";
}>;
export type ErrorCatalogIndexV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly byCode: { readonly [code: string]: ErrorCatalogEntryV1 };
}>;
export type ObservabilityDomainVerdict<T> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED" }>;

const TEXT_ENCODER = new TextEncoder();
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const EVENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const KIND_PATTERN = /^[a-z][a-z0-9]*(?:[._][a-z][a-z0-9]*){0,7}$/;
const CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/;
const DECIMAL_SEQUENCE = /^[1-9][0-9]*$/;
const CATALOG_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;
const OWNER_ITEM_PATTERN = /^ITEM-(?:0[1-9]|[12][0-9]|3[0-6])$/;
const TOKEN_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const MAX_FRAME_BYTES = 16_384;
const MAX_DEPTH = 8;
const MAX_NODES = 512;
const MAX_ARRAY_ITEMS = 256;
const MAX_OBJECT_KEYS = 128;
const EVENT_REQUIRED = Object.freeze([
  "schemaVersion",
  "eventId",
  "streamRef",
  "sequence",
  "occurredAtMs",
  "kind",
  "safePayload",
  "payloadSchemaVersion",
  "prevDigest",
  "digest",
  "cursor",
]);
const EVENT_OPTIONAL = Object.freeze(["operationRef", "attemptRef"]);
const STANDARD_DENY_KEYS = Object.freeze([
  "secret",
  "credential",
  "password",
  "authorization",
  "apiKey",
  "api_key",
  "accessToken",
  "refreshToken",
  "rawPrompt",
  "reasoning",
  "absolutePath",
  "filePath",
  "cookie",
]);
const PRIVATE_EXTRA_DENY_KEYS = Object.freeze([
  "toolArguments",
  "toolArgumentPreview",
  "providerDiagnostics",
]);
const STANDARD_DENY_SET: ReadonlySet<string> = new Set(STANDARD_DENY_KEYS);
const PRIVATE_DENY_SET: ReadonlySet<string> = new Set([
  ...STANDARD_DENY_KEYS,
  ...PRIVATE_EXTRA_DENY_KEYS,
]);
const MARKER_CLASSES: ReadonlySet<string> = new Set([
  "secret",
  "credential",
  "raw_prompt",
  "reasoning",
  "memory_body",
  "artifact_body",
  "mcp_body",
  "local_path",
  "http_auth",
  "query_token",
  "unknown_payload",
]);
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
const RECONCILE_VALUES: ReadonlySet<string> = new Set([
  "none",
  "fail_closed",
  "reconciliation_required",
  "unresolved",
]);
const CATALOG_KEYS = Object.freeze([
  "schemaVersion",
  "code",
  "ownerItem",
  "retry",
  "recovery",
  "reconcile",
  "safeMessageKind",
]);
const OWNED_CATALOG_V1: readonly ErrorCatalogEntryV1[] = Object.freeze([
  freezeCatalogEntry("OBS_EVENT_INVALID", "never", "fix_input", "none"),
  freezeCatalogEntry("OBS_PAYLOAD_REDACTED", "never", "fix_input", "none"),
  freezeCatalogEntry("OBS_SINK_BACKPRESSURE", "same_input", "retry_with_current_state", "none"),
  freezeCatalogEntry("OBS_AUDIT_UNAVAILABLE", "after_restart", "reopen_runtime", "fail_closed"),
  freezeCatalogEntry("OBS_AUDIT_CORRUPT", "never", "manual_storage_repair", "fail_closed"),
  freezeCatalogEntry("OBS_EXPORT_DENIED", "never", "fix_input", "none"),
  freezeCatalogEntry("OBS_FIXTURE_INCOMPATIBLE", "never", "fix_input", "none"),
  freezeCatalogEntry("OBS_REPLAY_EXTERNAL_EFFECT_DENIED", "never", "fix_input", "none"),
  freezeCatalogEntry("OBS_CARD_ACTION_INVALID", "never", "fix_input", "none"),
  freezeCatalogEntry("OBS_EVIDENCE_INCOMPLETE", "never", "retry_with_current_state", "unresolved"),
]);

type ClosedSnapshot = ReadonlyMap<string, unknown>;
type CopiedEvent = Readonly<{
  readonly eventId: string;
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: BoundedSafePayloadV1;
  readonly payloadSchemaVersion: number;
  readonly prevDigest: `sha256:${string}` | null;
  readonly digest: `sha256:${string}`;
  readonly cursor: string;
}>;

function freezeCatalogEntry(
  code: ObservabilityErrorCode,
  retry: string,
  recovery: string,
  reconcile: ErrorCatalogEntryV1["reconcile"],
): ErrorCatalogEntryV1 {
  return Object.freeze({
    schemaVersion: 1,
    code,
    ownerItem: "ITEM-24",
    retry,
    recovery,
    reconcile,
    safeMessageKind: "code-equals-message",
  });
}

function invalid<T>(): ObservabilityDomainVerdict<T> {
  return Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
}

function redacted<T>(): ObservabilityDomainVerdict<T> {
  return Object.freeze({ status: "error", code: "OBS_PAYLOAD_REDACTED" });
}

function ok<T>(value: T): ObservabilityDomainVerdict<T> {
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

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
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

function isReconcile(input: unknown): input is ErrorCatalogEntryV1["reconcile"] {
  return typeof input === "string" && RECONCILE_VALUES.has(input);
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

function copySafeValue(
  input: unknown,
  depth: number,
  count: { value: number },
): BoundedSafePayloadV1 | undefined {
  count.value += 1;
  if (count.value > MAX_NODES || depth > MAX_DEPTH) {
    return undefined;
  }
  if (input === null || typeof input === "boolean" || typeof input === "string") {
    if (typeof input === "string" && !utf8Within(input, 0, 4_096)) {
      return undefined;
    }
    return input;
  }
  if (typeof input === "number") {
    if (!Number.isSafeInteger(input)) {
      return undefined;
    }
    return Object.is(input, -0) ? 0 : input;
  }
  try {
    if (Array.isArray(input)) {
      if (Object.getPrototypeOf(input) !== Array.prototype || input.length > MAX_ARRAY_ITEMS) {
        return undefined;
      }
      const keys = Reflect.ownKeys(input);
      const expected = Array.from({ length: input.length }, (_, index) => String(index)).concat("length");
      if (keys.length !== expected.length || keys.some((key) => !expected.includes(String(key)))) {
        return undefined;
      }
      const output: BoundedSafePayloadV1[] = [];
      for (let index = 0; index < input.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
        if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
          return undefined;
        }
        const copied = copySafeValue(descriptor.value, depth + 1, count);
        if (copied === undefined) {
          return undefined;
        }
        output.push(copied);
      }
      return Object.freeze(output);
    }
  } catch {
    return undefined;
  }
  try {
    if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length > MAX_OBJECT_KEYS || keys.some((key) => typeof key !== "string")) {
      return undefined;
    }
    const entries: Array<Readonly<{ key: string; value: unknown }>> = [];
    for (const key of keys) {
      if (typeof key !== "string" || !utf8Within(key, 1, 128)) {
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
      entries.push(Object.freeze({ key, value: descriptor.value }));
    }
    const output: { [key: string]: BoundedSafePayloadV1 } = {};
    for (const entry of entries.sort((left, right) => (
      left.key < right.key ? -1 : left.key > right.key ? 1 : 0
    ))) {
      const copied = copySafeValue(entry.value, depth + 1, count);
      if (copied === undefined) {
        return undefined;
      }
      output[entry.key] = copied;
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function copyPayload(input: unknown): BoundedSafePayloadV1 | undefined {
  const copied = copySafeValue(input, 0, { value: 0 });
  if (copied === undefined) {
    return undefined;
  }
  try {
    const encoded = TEXT_ENCODER.encode(JSON.stringify(copied));
    return encoded.byteLength <= MAX_FRAME_BYTES ? copied : undefined;
  } catch {
    return undefined;
  }
}

function isPayloadRecord(
  value: Exclude<BoundedSafePayloadV1, null | boolean | number | string>,
): value is Readonly<{ readonly [key: string]: BoundedSafePayloadV1 }> {
  return !Array.isArray(value);
}

function scanDenied(value: BoundedSafePayloadV1, denied: ReadonlySet<string>): boolean {
  if (value === null || typeof value !== "object") {
    return false;
  }
  if (!isPayloadRecord(value)) {
    for (const item of value) {
      if (scanDenied(item, denied)) {
        return true;
      }
    }
    return false;
  }
  const record = value;
  const keys = Object.keys(record);
  for (const key of keys) {
    if (denied.has(key)) {
      return true;
    }
  }
  if (keys.length === 2 && keys.includes("redacted") && keys.includes("class")) {
    const markerClass = record["class"];
    return !(record["redacted"] === true
      && typeof markerClass === "string"
      && MARKER_CLASSES.has(markerClass));
  }
  for (const key of keys) {
    const child = record[key];
    if (child !== undefined && scanDenied(child, denied)) {
      return true;
    }
  }
  return false;
}

function denyKeys(privacy: PrivacyProfile): ReadonlySet<string> {
  return privacy === "private" ? PRIVATE_DENY_SET : STANDARD_DENY_SET;
}

function rejectDenied<T>(
  payload: BoundedSafePayloadV1,
  privacy: PrivacyProfile,
): ObservabilityDomainVerdict<T> | undefined {
  return scanDenied(payload, denyKeys(privacy)) ? redacted() : undefined;
}

function parseEvent(input: unknown): CopiedEvent | undefined {
  const snapshot = readClosed(input, EVENT_REQUIRED, EVENT_OPTIONAL);
  if (!snapshot || snapshot.get("schemaVersion") !== 1) {
    return undefined;
  }
  const sequence = coerceSequence(snapshot.get("sequence"));
  const streamRef = copyRef(snapshot.get("streamRef"), "event-stream");
  const eventId = snapshot.get("eventId");
  const occurredAtMs = snapshot.get("occurredAtMs");
  const kind = snapshot.get("kind");
  const payloadSchemaVersion = snapshot.get("payloadSchemaVersion");
  const prevDigest = snapshot.get("prevDigest");
  const digest = snapshot.get("digest");
  const cursor = snapshot.get("cursor");
  const safePayload = copyPayload(snapshot.get("safePayload"));
  const operationRef = snapshot.has("operationRef")
    ? copyRef(snapshot.get("operationRef"), "operation")
    : undefined;
  const attemptRef = snapshot.has("attemptRef")
    ? copyRef(snapshot.get("attemptRef"), "attempt")
    : undefined;
  if (
    !isEventId(eventId)
    || !streamRef
    || sequence === undefined
    || !isTime(occurredAtMs)
    || !isKind(kind)
    || !isVersion(payloadSchemaVersion)
    || safePayload === undefined
    || (prevDigest !== null && !isDigest(prevDigest))
    || !isDigest(digest)
    || !isCursor(cursor)
    || (sequence === 1n) !== (prevDigest === null)
    || (snapshot.has("operationRef") && !operationRef)
    || (snapshot.has("attemptRef") && !attemptRef)
  ) {
    return undefined;
  }
  return Object.freeze({
    eventId,
    streamRef,
    sequence,
    occurredAtMs,
    kind,
    ...(operationRef ? { operationRef } : {}),
    ...(attemptRef ? { attemptRef } : {}),
    safePayload,
    payloadSchemaVersion,
    prevDigest,
    digest,
    cursor,
  });
}

function copyIdentity(event: CopiedEvent): CanonicalEventIdentityV1 {
  return Object.freeze({
    eventId: event.eventId,
    streamRef: event.streamRef,
    sequence: event.sequence,
  });
}

function copyCatalogRow(entry: ErrorCatalogEntryV1): ErrorCatalogEntryV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    code: entry.code,
    ownerItem: entry.ownerItem,
    retry: entry.retry,
    recovery: entry.recovery,
    reconcile: entry.reconcile,
    safeMessageKind: "code-equals-message" as const,
  });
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

export function projectSafeEvent(input: unknown): ObservabilityDomainVerdict<SafeEventProjectionV1> {
  const snapshot = readClosed(input, ["privacy", "event"]);
  if (!snapshot) {
    return invalid();
  }
  const privacy = snapshot.get("privacy");
  if (!isPrivacy(privacy)) {
    return invalid();
  }
  const event = parseEvent(snapshot.get("event"));
  if (!event) {
    return invalid();
  }
  const denied = rejectDenied<SafeEventProjectionV1>(event.safePayload, privacy);
  if (denied) {
    return denied;
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "safe_event" as const,
    privacy,
    source: copyIdentity(event),
    kind: event.kind,
    cursor: event.cursor,
    occurredAtMs: event.occurredAtMs,
    ...(event.operationRef ? { operationRef: event.operationRef } : {}),
    ...(event.attemptRef ? { attemptRef: event.attemptRef } : {}),
    payload: event.safePayload,
    payloadSchemaVersion: event.payloadSchemaVersion,
    digest: event.digest,
    prevDigest: event.prevDigest,
  }));
}

export function projectAudit(input: unknown): ObservabilityDomainVerdict<AuditProjectionV1> {
  const snapshot = readClosed(input, ["privacy", "event", "auditKind", "auditGate"]);
  if (!snapshot) {
    return invalid();
  }
  const privacy = snapshot.get("privacy");
  const auditKind = snapshot.get("auditKind");
  const auditGate = snapshot.get("auditGate");
  if (!isPrivacy(privacy) || !isAuditKind(auditKind) || !isAuditGate(auditGate)) {
    return invalid();
  }
  const event = parseEvent(snapshot.get("event"));
  if (!event) {
    return invalid();
  }
  const denied = rejectDenied<AuditProjectionV1>(event.safePayload, privacy);
  if (denied) {
    return denied;
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "audit" as const,
    privacy,
    source: copyIdentity(event),
    kind: event.kind,
    cursor: event.cursor,
    occurredAtMs: event.occurredAtMs,
    auditKind,
    auditGate,
    payload: event.safePayload,
  }));
}

export function projectUnknownEnvelope(
  input: unknown,
): ObservabilityDomainVerdict<UnknownEnvelopeV1> {
  const snapshot = readClosed(input, ["privacy", "event"]);
  if (!snapshot) {
    return invalid();
  }
  const privacy = snapshot.get("privacy");
  if (!isPrivacy(privacy)) {
    return invalid();
  }
  const event = parseEvent(snapshot.get("event"));
  if (!event) {
    return invalid();
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "unknown_envelope" as const,
    privacy,
    source: copyIdentity(event),
    kind: event.kind,
    cursor: event.cursor,
    occurredAtMs: event.occurredAtMs,
    payload: Object.freeze({ redacted: true as const, class: "unknown_payload" as const }),
  }));
}

export function validateBoundedSafePayload(
  input: unknown,
): ObservabilityDomainVerdict<BoundedSafePayloadV1> {
  const snapshot = readClosed(input, ["privacy", "payload"]);
  if (!snapshot) {
    return invalid();
  }
  const privacy = snapshot.get("privacy");
  if (!isPrivacy(privacy)) {
    return invalid();
  }
  const payload = copyPayload(snapshot.get("payload"));
  if (payload === undefined) {
    return invalid();
  }
  const denied = rejectDenied<BoundedSafePayloadV1>(payload, privacy);
  if (denied) {
    return denied;
  }
  return ok(payload);
}

export function validateErrorCatalogEntry(
  input: unknown,
): ObservabilityDomainVerdict<ErrorCatalogEntryV1> {
  const snapshot = readClosed(input, CATALOG_KEYS);
  if (!snapshot || snapshot.get("schemaVersion") !== 1) {
    return invalid();
  }
  const code = snapshot.get("code");
  const ownerItem = snapshot.get("ownerItem");
  const retry = snapshot.get("retry");
  const recovery = snapshot.get("recovery");
  const reconcile = snapshot.get("reconcile");
  const safeMessageKind = snapshot.get("safeMessageKind");
  if (
    typeof code !== "string"
    || !CATALOG_CODE_PATTERN.test(code)
    || typeof ownerItem !== "string"
    || !OWNER_ITEM_PATTERN.test(ownerItem)
    || typeof retry !== "string"
    || !TOKEN_PATTERN.test(retry)
    || typeof recovery !== "string"
    || !TOKEN_PATTERN.test(recovery)
    || !isReconcile(reconcile)
    || safeMessageKind !== "code-equals-message"
  ) {
    return invalid();
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    code,
    ownerItem,
    retry,
    recovery,
    reconcile,
    safeMessageKind: "code-equals-message" as const,
  }));
}

export function indexErrorCatalog(input: unknown): ObservabilityDomainVerdict<ErrorCatalogIndexV1> {
  const rows = asDenseArray(input);
  if (!rows) {
    return invalid();
  }
  const byCode: { [code: string]: ErrorCatalogEntryV1 } = {};
  for (const row of rows) {
    const parsed = validateErrorCatalogEntry(row);
    if (parsed.status === "error") {
      return invalid();
    }
    if (Object.hasOwn(byCode, parsed.value.code)) {
      return invalid();
    }
    byCode[parsed.value.code] = parsed.value;
  }
  return ok(Object.freeze({
    schemaVersion: 1 as const,
    byCode: Object.freeze(byCode),
  }));
}

export function listOwnedErrorCatalogEntries(): ObservabilityDomainVerdict<readonly ErrorCatalogEntryV1[]> {
  return ok(Object.freeze(OWNED_CATALOG_V1.map(copyCatalogRow)));
}
