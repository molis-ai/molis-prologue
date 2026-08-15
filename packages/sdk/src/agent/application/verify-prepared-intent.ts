import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type { ClockPort } from "../../host/contract.js";
import type { PreparedSkillIntent } from "../domain/start-input.js";

const UTF8 = new TextEncoder();
const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});
const ARGS_PREFIX = "prologue-agent-prepared-intent-args-v1\0";
const INTENT_PREFIX = "prologue-agent-verified-intent-v1\0";
const ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z$/;
const MONTH_DAYS = Object.freeze([0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
const ENVELOPE_ALLOW = Object.freeze([
  "schemaVersion",
  "kind",
  "intent",
  "args",
  "frozenRefs",
  "expectedOwner",
  "owner",
  "clock",
  "expectedRunRef",
  "runRef",
]);
const ENVELOPE_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "intent",
  "args",
  "frozenRefs",
  "expectedOwner",
  "owner",
  "clock",
]);
const SNAPSHOT_PREFIXES = Object.freeze(["permissionSnapshot", "current", "composition"]);
const INTENT_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "intentRef",
  "implementationRef",
  "canonicalArgsHash",
  "expiresAt",
]);

export type AgentIntentErrorCode =
  | "AGENT_INPUT_INVALID"
  | "INTENT_EXPIRED"
  | "INTENT_HASH_MISMATCH"
  | "INTENT_REF_STALE"
  | "INTENT_OWNER_MISMATCH"
  | "INTENT_RUN_MISMATCH";

export type AgentIntentReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "expires_at_invalid"
  | "canonical_encode_failed"
  | "intent_hash_mismatch"
  | "intent_expired"
  | "intent_ref_stale"
  | "intent_owner_mismatch"
  | "intent_run_mismatch";

export type AgentIntentSafeContext = Readonly<{
  field: string;
  reasonCode: AgentIntentReasonCode;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

export type AgentIntentError = Readonly<{
  name: "AgentIntentError";
  code: AgentIntentErrorCode;
  category: "validation" | "conflict";
  retryable: false;
  recovery: "none";
  safeContext: AgentIntentSafeContext;
}>;

export type PreparedToolIntent = Readonly<{
  schemaVersion: 1;
  kind: "tool";
  intentRef: ExactRef<"tool-intent">;
  implementationRef: ExactRef<"tool">;
  canonicalArgsHash: `sha256:${string}`;
  expiresAt: string;
}>;

export type VerifiedPreparedIntentV1 = Readonly<{
  kind: "skill" | "tool";
  implementationRef: ExactRef<"skill"> | ExactRef<"tool">;
  canonicalArgsHash: `sha256:${string}`;
  preparedIntentFingerprint: `sha256:${string}`;
  expiresAt: string;
}>;

export type AgentVerifyIntentResultV1 =
  | Readonly<{ status: "verified"; intent: VerifiedPreparedIntentV1 }>
  | Readonly<{ status: "rejected"; error: AgentIntentError }>;

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

class DecodeFailure {
  readonly error: AgentIntentError;
  constructor(error: AgentIntentError) {
    this.error = error;
  }
}

export function createAgentIntentError(input: Readonly<{
  code: AgentIntentErrorCode;
  reasonCode: AgentIntentReasonCode;
  field: string;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>): AgentIntentError {
  if (
    typeof input !== "object" ||
    input === null ||
    (input.code !== "AGENT_INPUT_INVALID" &&
      input.code !== "INTENT_EXPIRED" &&
      input.code !== "INTENT_HASH_MISMATCH" &&
      input.code !== "INTENT_REF_STALE" &&
      input.code !== "INTENT_OWNER_MISMATCH" &&
      input.code !== "INTENT_RUN_MISMATCH") ||
    typeof input.reasonCode !== "string" ||
    typeof input.field !== "string" ||
    !/^\/(input)(\/[A-Za-z0-9._:-]+)*$/.test(input.field)
  ) {
    return Object.freeze({
      name: "AgentIntentError",
      code: "AGENT_INPUT_INVALID",
      category: "validation",
      retryable: false,
      recovery: "none",
      safeContext: Object.freeze({ field: "/input", reasonCode: "invalid_shape" as const }),
    });
  }
  const safeContext: {
    field: string;
    reasonCode: AgentIntentReasonCode;
    refKind?: string;
    refId?: string;
    refRevision?: number;
  } = {
    field: input.field,
    reasonCode: input.reasonCode,
  };
  if (input.refKind !== undefined) safeContext.refKind = input.refKind;
  if (input.refId !== undefined) safeContext.refId = input.refId;
  if (input.refRevision !== undefined) safeContext.refRevision = input.refRevision;
  return Object.freeze({
    name: "AgentIntentError",
    code: input.code,
    category: input.code === "AGENT_INPUT_INVALID" ? "validation" : "conflict",
    retryable: false,
    recovery: "none",
    safeContext: Object.freeze(safeContext),
  });
}

function fail(
  code: AgentIntentErrorCode,
  reasonCode: AgentIntentReasonCode,
  field: string,
  extra?: Readonly<{ refKind?: string; refId?: string; refRevision?: number }>,
): never {
  throw new DecodeFailure(createAgentIntentError({
    code,
    reasonCode,
    field,
    ...extra,
  }));
}

function failShape(field: string): never {
  fail("AGENT_INPUT_INVALID", "invalid_shape", field);
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function minUtf16(keys: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const key of keys) {
    if (best === undefined || key < best) best = key;
  }
  return best;
}

function extraKey(keys: readonly string[], allow: ReadonlySet<string>): string | undefined {
  const unknown: string[] = [];
  for (const key of keys) {
    if (!allow.has(key)) unknown.push(key);
  }
  return minUtf16(unknown);
}

function firstMissing(values: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const key of required) {
    if (!values.has(key)) return key;
  }
  return undefined;
}

function childPointer(parent: string, token: string): string {
  return `${parent}/${token.replace(/~/g, "~0").replace(/\//g, "~1")}`;
}

function isSnapshotKey(key: string): boolean {
  for (const prefix of SNAPSHOT_PREFIXES) {
    if (key === prefix || key.startsWith(`${prefix}`)) return true;
  }
  return key.includes("permissionSnapshot") || key === "current" || key === "composition";
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(value);
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return Object.freeze({ keys: Object.freeze(keys), values });
  } catch {
    return undefined;
  }
}

function requireObject(value: unknown, field: string): ClosedObject {
  const object = readClosedObject(value);
  if (!object) failShape(field);
  return object;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function parseIsoUtcMs(value: string): number | null {
  const match = ISO_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const millis = Number(match[7]);
  if (
    year < 0 || year > 9999 ||
    month < 1 || month > 12 ||
    hour > 23 || minute > 59 || second > 59 || millis > 999
  ) {
    return null;
  }
  const monthMax = month === 2 && isLeapYear(year) ? 29 : MONTH_DAYS[month];
  if (monthMax === undefined || day < 1 || day > monthMax) return null;
  const shiftedYear = year - (month <= 2 ? 1 : 0);
  const era = Math.trunc(shiftedYear / 400);
  const yoe = shiftedYear - era * 400;
  const doy = Math.trunc((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.trunc(yoe / 4) - Math.trunc(yoe / 100) + doy;
  const days = era * 146097 + doe - 719468;
  return days * 86400000 + hour * 3600000 + minute * 60000 + second * 1000 + millis;
}

function prefixedDigest(prefix: string, bytes: Uint8Array): `sha256:${string}` {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

export function hashPreparedIntentArgs(args: unknown): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: args,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    fail("AGENT_INPUT_INVALID", "canonical_encode_failed", "/input/args");
  }
  return prefixedDigest(ARGS_PREFIX, encoded.bytes);
}

function hashVerifiedIntent(input: Readonly<{
  kind: "skill" | "tool";
  implementationRef: ExactRef<"skill"> | ExactRef<"tool">;
  canonicalArgsHash: `sha256:${string}`;
  expiresAt: string;
  owner: OwnerScope;
}>): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      kind: input.kind,
      implementationRef: {
        kind: input.implementationRef.kind,
        id: input.implementationRef.id,
        revision: input.implementationRef.revision,
      },
      canonicalArgsHash: input.canonicalArgsHash,
      expiresAt: input.expiresAt,
      owner: {
        appId: input.owner.appId,
        ownerSubjectId: input.owner.ownerSubjectId,
      },
    },
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    fail("AGENT_INPUT_INVALID", "canonical_encode_failed", "/input");
  }
  return prefixedDigest(INTENT_PREFIX, encoded.bytes);
}

function decodeOwner(value: unknown, field: string): OwnerScope {
  const object = requireObject(value, field);
  if (extraKey(object.keys, new Set(["appId", "ownerSubjectId"])) !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(field, extraKey(object.keys, new Set(["appId", "ownerSubjectId"]))!));
  }
  if (!object.values.has("appId")) fail("AGENT_INPUT_INVALID", "missing_field", childPointer(field, "appId"));
  if (!object.values.has("ownerSubjectId")) fail("AGENT_INPUT_INVALID", "missing_field", childPointer(field, "ownerSubjectId"));
  const appId = object.values.get("appId");
  const ownerSubjectId = object.values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") failShape(field);
  return Object.freeze({ appId, ownerSubjectId });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function decodeDigest(value: unknown, field: string): `sha256:${string}` {
  if (typeof value !== "string" || !/^sha256:[0-9a-f]{64}$/.test(value)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", field);
  }
  return value as `sha256:${string}`;
}

function decodeIntent(
  value: unknown,
  kind: "skill" | "tool",
): PreparedSkillIntent | PreparedToolIntent {
  const object = requireObject(value, "/input/intent");
  const unknown = extraKey(object.keys, new Set(INTENT_KEYS));
  if (unknown !== undefined) fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/intent", unknown));
  const missing = firstMissing(object.values, INTENT_KEYS);
  if (missing !== undefined) fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/intent", missing));
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/intent/schemaVersion");
  }
  if (object.values.get("kind") !== kind) {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/intent/kind");
  }
  const expiresAt = object.values.get("expiresAt");
  if (typeof expiresAt !== "string" || parseIsoUtcMs(expiresAt) === null) {
    fail("AGENT_INPUT_INVALID", "expires_at_invalid", "/input/intent/expiresAt");
  }
  try {
    if (kind === "skill") {
      return Object.freeze({
        schemaVersion: 1 as const,
        kind: "skill" as const,
        intentRef: validateExactRef(object.values.get("intentRef"), "skill-intent"),
        implementationRef: validateExactRef(object.values.get("implementationRef"), "skill"),
        canonicalArgsHash: decodeDigest(object.values.get("canonicalArgsHash"), "/input/intent/canonicalArgsHash"),
        expiresAt,
      });
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      kind: "tool" as const,
      intentRef: validateExactRef(object.values.get("intentRef"), "tool-intent"),
      implementationRef: validateExactRef(object.values.get("implementationRef"), "tool"),
      canonicalArgsHash: decodeDigest(object.values.get("canonicalArgsHash"), "/input/intent/canonicalArgsHash"),
      expiresAt,
    });
  } catch {
    failShape("/input/intent/implementationRef");
  }
}

function decodeFrozenRefs(value: unknown, kind: "skill" | "tool"): readonly ExactRef<"skill" | "tool">[] {
  if (!Array.isArray(value)) failShape("/input/frozenRefs");
  const refs: ExactRef<"skill" | "tool">[] = [];
  for (let index = 0; index < value.length; index += 1) {
    try {
      refs.push(validateExactRef(value[index], kind));
    } catch {
      failShape(childPointer("/input/frozenRefs", String(index)));
    }
  }
  return Object.freeze(refs);
}

function decodeClock(value: unknown): ClockPort {
  if (typeof value !== "object" || value === null) failShape("/input/clock");
  const now = Reflect.get(value, "now");
  if (typeof now !== "function") failShape("/input/clock");
  return value as ClockPort;
}

function sampleClock(clock: ClockPort): number {
  let reading: unknown;
  try {
    reading = clock.now();
  } catch {
    failShape("/input/clock");
  }
  if (typeof reading !== "object" || reading === null) failShape("/input/clock");
  const wallTimeMs = Reflect.get(reading, "wallTimeMs");
  if (typeof wallTimeMs !== "number" || !Number.isInteger(wallTimeMs) || !Number.isSafeInteger(wallTimeMs)) {
    failShape("/input/clock");
  }
  return wallTimeMs;
}

function verifyInner(raw: unknown): AgentVerifyIntentResultV1 {
  const object = requireObject(raw, "/input");
  for (const key of object.keys) {
    if (isSnapshotKey(key) || extraKey([key], new Set(ENVELOPE_ALLOW)) !== undefined) {
      fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", key));
    }
  }
  const missing = firstMissing(object.values, ENVELOPE_REQUIRED);
  if (missing !== undefined) fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/schemaVersion");
  }
  const kind = object.values.get("kind");
  if (kind !== "skill" && kind !== "tool") {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/kind");
  }
  const intent = decodeIntent(object.values.get("intent"), kind);
  const frozenRefs = decodeFrozenRefs(object.values.get("frozenRefs"), kind);
  const expectedOwner = decodeOwner(object.values.get("expectedOwner"), "/input/expectedOwner");
  const owner = decodeOwner(object.values.get("owner"), "/input/owner");
  const clock = decodeClock(object.values.get("clock"));
  const implementationRef = intent.implementationRef;
  if (implementationRef.kind !== kind) {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/intent/implementationRef");
  }
  if (!frozenRefs.some((ref) => sameRef(ref, implementationRef))) {
    fail("INTENT_REF_STALE", "intent_ref_stale", "/input/intent/implementationRef", {
      refKind: implementationRef.kind,
      refId: implementationRef.id,
      refRevision: implementationRef.revision,
    });
  }
  if (!sameOwner(owner, expectedOwner)) {
    fail("INTENT_OWNER_MISMATCH", "intent_owner_mismatch", "/input/owner");
  }
  if (object.values.has("expectedRunRef")) {
    let expectedRun: ExactRef<"agent-run">;
    let actualRun: ExactRef<"agent-run"> | undefined;
    try {
      expectedRun = validateExactRef(object.values.get("expectedRunRef"), "agent-run");
    } catch {
      failShape("/input/expectedRunRef");
    }
    if (!object.values.has("runRef")) {
      fail("INTENT_RUN_MISMATCH", "intent_run_mismatch", "/input/runRef", {
        refKind: expectedRun.kind,
        refId: expectedRun.id,
        refRevision: expectedRun.revision,
      });
    }
    try {
      actualRun = validateExactRef(object.values.get("runRef"), "agent-run");
    } catch {
      failShape("/input/runRef");
    }
    if (!sameRef(expectedRun, actualRun)) {
      fail("INTENT_RUN_MISMATCH", "intent_run_mismatch", "/input/runRef", {
        refKind: actualRun.kind,
        refId: actualRun.id,
        refRevision: actualRun.revision,
      });
    }
  }
  const computedHash = hashPreparedIntentArgs(object.values.get("args"));
  if (computedHash !== intent.canonicalArgsHash) {
    fail("INTENT_HASH_MISMATCH", "intent_hash_mismatch", "/input/intent/canonicalArgsHash");
  }
  const nowMs = sampleClock(clock);
  const expiresAtMs = parseIsoUtcMs(intent.expiresAt);
  if (expiresAtMs === null) {
    fail("AGENT_INPUT_INVALID", "expires_at_invalid", "/input/intent/expiresAt");
  }
  if (nowMs >= expiresAtMs) {
    fail("INTENT_EXPIRED", "intent_expired", "/input/intent/expiresAt");
  }
  const verified = Object.freeze({
    kind,
    implementationRef,
    canonicalArgsHash: intent.canonicalArgsHash,
    preparedIntentFingerprint: hashVerifiedIntent({
      kind,
      implementationRef,
      canonicalArgsHash: intent.canonicalArgsHash,
      expiresAt: intent.expiresAt,
      owner,
    }),
    expiresAt: intent.expiresAt,
  });
  return Object.freeze({ status: "verified", intent: verified });
}

export function verifyPreparedIntentV1(input: unknown): AgentVerifyIntentResultV1 {
  try {
    return verifyInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) {
      return Object.freeze({ status: "rejected", error: caught.error });
    }
    return Object.freeze({
      status: "rejected",
      error: createAgentIntentError({
        code: "AGENT_INPUT_INVALID",
        reasonCode: "invalid_shape",
        field: "/input",
      }),
    });
  }
}
