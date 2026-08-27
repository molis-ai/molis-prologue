import type { ExactRef } from "../../kernel/identity.js";
import { sha256Hex } from "../../kernel/sha256.js";
import type {
  AuditGate,
  AuditProjectionV1,
  BoundedSafePayloadV1,
  CanonicalEventIdentityV1,
  CriticalAuditKind,
} from "../core/domain/schemas.js";
import {
  validateAuditAppendReceiptV1,
  validateAuditAppendStatusV1,
  validateAuditProjectionV1,
  type AuditSinkErrorCode,
  type AuditSinkPort,
} from "../core/ports/audit-sink.js";

export type MemoryAuditSinkModeV1 = "ok" | "unavailable" | "corrupt";

type ObservabilityPortVerdict<T, C extends AuditSinkErrorCode> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: C }>;

type ClosedSnapshot = ReadonlyMap<string, unknown>;

type MemoryAuditRowV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "audit";
  readonly key: string;
  readonly ref: ExactRef<"audit-append">;
  readonly source: CanonicalEventIdentityV1;
  readonly auditKind: CriticalAuditKind;
  readonly auditGate: AuditGate;
  readonly payloadDigest: string;
}>;

type ParsedCreate =
  | Readonly<{
      readonly valid: true;
      readonly mode: MemoryAuditSinkModeV1;
      readonly entries: unknown[];
    }>
  | Readonly<{ readonly valid: false }>;

const TEXT_ENCODER = new TextEncoder();
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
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
const CREATE_KEYS = Object.freeze(["mode", "entries"]);
const ROW_KEYS = Object.freeze([
  "schemaVersion",
  "projectionKind",
  "key",
  "ref",
  "source",
  "auditKind",
  "auditGate",
  "payloadDigest",
]);
const MODES: ReadonlySet<string> = new Set(["ok", "unavailable", "corrupt"]);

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

function fail<T, C extends AuditSinkErrorCode>(
  code: C,
): ObservabilityPortVerdict<T, C> {
  return freezeDeep({ status: "error", code });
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
  return TEXT_ENCODER.encode(input).byteLength >= minimum
    && TEXT_ENCODER.encode(input).byteLength <= maximum;
}

function isVersion(input: unknown): input is number {
  return typeof input === "number"
    && Number.isInteger(input)
    && !Object.is(input, -0)
    && input >= 1
    && input <= 2_147_483_647;
}

function isAuditKind(input: unknown): input is CriticalAuditKind {
  return typeof input === "string" && AUDIT_KINDS.has(input);
}

function isAuditGate(input: unknown): input is AuditGate {
  return typeof input === "string" && AUDIT_GATES.has(input);
}

function isMode(input: unknown): input is MemoryAuditSinkModeV1 {
  return typeof input === "string" && MODES.has(input);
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

function payloadDigest(payload: BoundedSafePayloadV1): string {
  return sha256Hex(TEXT_ENCODER.encode(JSON.stringify(payload)));
}

function idempotencyKey(source: CanonicalEventIdentityV1, schemaVersion: 1): string {
  return [
    source.eventId,
    source.streamRef.kind,
    source.streamRef.id,
    String(source.streamRef.revision),
    source.sequence.toString(10),
    "audit",
    String(schemaVersion),
  ].join("\0");
}

function allocateRef(projection: AuditProjectionV1): ExactRef<"audit-append"> {
  const preimage = [
    "prologue-audit-append-v1",
    projection.source.eventId,
    projection.source.streamRef.kind,
    projection.source.streamRef.id,
    String(projection.source.streamRef.revision),
    projection.source.sequence.toString(10),
    projection.auditKind,
    projection.auditGate,
  ].join("\0");
  return Object.freeze({
    kind: "audit-append" as const,
    id: `aud-${sha256Hex(TEXT_ENCODER.encode(preimage)).slice(0, 32)}`,
    revision: 1,
  });
}

function asAuditRow(input: unknown): MemoryAuditRowV1 | undefined {
  const snapshot = readClosed(input, ROW_KEYS);
  if (
    !snapshot
    || snapshot.get("schemaVersion") !== 1
    || snapshot.get("projectionKind") !== "audit"
  ) {
    return undefined;
  }
  const key = snapshot.get("key");
  const payloadHash = snapshot.get("payloadDigest");
  const ref = copyRef(snapshot.get("ref"), "audit-append");
  const sourceSnapshot = readClosed(snapshot.get("source"), ["eventId", "streamRef", "sequence"]);
  const auditKind = snapshot.get("auditKind");
  const auditGate = snapshot.get("auditGate");
  if (
    typeof key !== "string"
    || typeof payloadHash !== "string"
    || !ref
    || !sourceSnapshot
    || !isAuditKind(auditKind)
    || !isAuditGate(auditGate)
  ) {
    return undefined;
  }
  const eventId = sourceSnapshot.get("eventId");
  const streamRef = copyRef(sourceSnapshot.get("streamRef"), "event-stream");
  const sequence = sourceSnapshot.get("sequence");
  if (
    typeof eventId !== "string"
    || !streamRef
    || typeof sequence !== "bigint"
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "audit" as const,
    key,
    ref,
    source: Object.freeze({ eventId, streamRef, sequence }),
    auditKind,
    auditGate,
    payloadDigest: payloadHash,
  });
}

function findByKey(entries: readonly unknown[], key: string): MemoryAuditRowV1 | undefined {
  for (const item of entries) {
    const row = asAuditRow(item);
    if (row && row.key === key) {
      return row;
    }
  }
  return undefined;
}

function findByRefId(entries: readonly unknown[], id: string): MemoryAuditRowV1 | undefined {
  for (const item of entries) {
    const row = asAuditRow(item);
    if (row && row.ref.id === id) {
      return row;
    }
  }
  return undefined;
}

function sameFingerprint(row: MemoryAuditRowV1, projection: AuditProjectionV1): boolean {
  return row.auditKind === projection.auditKind
    && row.auditGate === projection.auditGate
    && row.payloadDigest === payloadDigest(projection.payload);
}

function parseCreate(input: unknown): ParsedCreate {
  if (input === undefined) {
    return Object.freeze({ valid: true, mode: "ok", entries: [] });
  }
  const snapshot = readClosed(input, [], CREATE_KEYS);
  if (!snapshot) {
    return Object.freeze({ valid: false });
  }
  let mode: MemoryAuditSinkModeV1 = "ok";
  if (snapshot.has("mode")) {
    const raw = snapshot.get("mode");
    if (!isMode(raw)) {
      return Object.freeze({ valid: false });
    }
    mode = raw;
  }
  let entries: unknown[] = [];
  if (snapshot.has("entries")) {
    const raw = snapshot.get("entries");
    if (!Array.isArray(raw)) {
      return Object.freeze({ valid: false });
    }
    entries = raw;
  }
  return Object.freeze({ valid: true, mode, entries });
}

function closedSink(
  append: AuditSinkPort["append"],
  status: AuditSinkPort["status"],
): AuditSinkPort {
  return Object.freeze({ append, status });
}

export function createMemoryAuditSinkV1(input?: unknown): AuditSinkPort {
  const parsed = parseCreate(input);
  if (!parsed.valid) {
    return closedSink(
      async () => invalid(),
      async () => invalid(),
    );
  }
  const { mode, entries } = parsed;

  return closedSink(
    async (raw) => {
      const projection = validateAuditProjectionV1(raw);
      if (projection.status === "error") {
        return freezeDeep(projection);
      }
      if (mode === "unavailable") {
        return fail("OBS_AUDIT_UNAVAILABLE");
      }
      if (mode === "corrupt") {
        return fail("OBS_AUDIT_CORRUPT");
      }
      const value = projection.value;
      const key = idempotencyKey(value.source, value.schemaVersion);
      const existing = findByKey(entries, key);
      if (existing) {
        if (!sameFingerprint(existing, value)) {
          return invalid();
        }
        const replayed = validateAuditAppendReceiptV1({
          schemaVersion: 1,
          projectionKind: "audit",
          ref: {
            kind: existing.ref.kind,
            id: existing.ref.id,
            revision: existing.ref.revision,
          },
          source: copySource(existing.source),
          auditKind: existing.auditKind,
          auditGate: existing.auditGate,
          durable: true,
          replayed: true,
        });
        return freezeDeep(replayed);
      }
      const ref = allocateRef(value);
      const row = freezeDeep({
        schemaVersion: 1 as const,
        projectionKind: "audit" as const,
        key,
        ref,
        source: copySource(value.source),
        auditKind: value.auditKind,
        auditGate: value.auditGate,
        payloadDigest: payloadDigest(value.payload),
      });
      entries.push(row);
      const created = validateAuditAppendReceiptV1({
        schemaVersion: 1,
        projectionKind: "audit",
        ref: { kind: ref.kind, id: ref.id, revision: ref.revision },
        source: copySource(value.source),
        auditKind: value.auditKind,
        auditGate: value.auditGate,
        durable: true,
        replayed: false,
      });
      return freezeDeep(created);
    },
    async (raw) => {
      if (mode === "unavailable") {
        return fail("OBS_AUDIT_UNAVAILABLE");
      }
      if (mode === "corrupt") {
        return fail("OBS_AUDIT_CORRUPT");
      }
      const ref = copyRef(raw, "audit-append");
      if (!ref) {
        return invalid();
      }
      const existing = findByRefId(entries, ref.id);
      if (!existing) {
        const absent = validateAuditAppendStatusV1({
          schemaVersion: 1,
          state: "absent",
          ref: { kind: ref.kind, id: ref.id, revision: ref.revision },
        });
        return freezeDeep(absent);
      }
      const durable = validateAuditAppendStatusV1({
        schemaVersion: 1,
        state: "durable",
        ref: {
          kind: existing.ref.kind,
          id: existing.ref.id,
          revision: existing.ref.revision,
        },
        source: copySource(existing.source),
        auditKind: existing.auditKind,
        auditGate: existing.auditGate,
      });
      return freezeDeep(durable);
    },
  );
}
