import { encodeCanonicalJsonValueV1 } from "./canonical-json.js";
import { decodeExactRefV1, encodeCanonicalExactRefV1 } from "./core/index.js";
import type { ExactRef } from "./identity.js";
import { deriveOwnerNamespaceDigest } from "./identity.js";
import { sha256Digest } from "./sha256.js";

export type EffectCanonicalInputHashValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly inputHash: `sha256:${string}`;
}>;

export type EffectCanonicalInputHashResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: EffectCanonicalInputHashValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EFFECT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "canonicalInput"] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshotHash",
  "owner",
  "identityFingerprint",
  "requestFingerprint",
  "execute",
  "path",
  "origin",
  "fetch",
] as const);
const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-effect-canonical-input-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 64,
  maxNodes: 100000,
  maxObjectProperties: 100000,
  maxArrayItems: 100000,
  maxStringUtf8Bytes: 1048576,
  maxCanonicalBytes: 1048576,
});

function invalid(): EffectCanonicalInputHashResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EFFECT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

export type EffectIdentityFingerprintValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly capability: Readonly<{ readonly kind: string; readonly operation: string }>;
  readonly implementationRef: ExactRef<string>;
  readonly inputHash: `sha256:${string}`;
  readonly permissionSnapshotHash: `sha256:${string}`;
  readonly fingerprint: `sha256:${string}`;
}>;

export type EffectIdentityFingerprintResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: EffectIdentityFingerprintValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EFFECT_INVALID" }>;

export type EffectRequestFingerprintValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly effectIdentityFingerprint: `sha256:${string}`;
  readonly effectRef: ExactRef<"effect">;
  readonly effectClass: string;
  readonly expiresAt: string | null;
  readonly fingerprint: `sha256:${string}`;
}>;

export type EffectRequestFingerprintResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: EffectRequestFingerprintValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EFFECT_INVALID" }>;

const IDENTITY_KEYS = Object.freeze([
  "schemaVersion",
  "owner",
  "sessionRef",
  "operationRef",
  "capability",
  "implementationRef",
  "canonicalInput",
  "permissionSnapshotHash",
] as const);
const IDENTITY_FORBIDDEN = Object.freeze([
  "permissionSnapshotRef",
  "publication",
  "policyReceiptRef",
  "inputHash",
  "ownerNamespaceDigest",
  "identityFingerprint",
  "requestFingerprint",
  "execute",
  "path",
  "origin",
  "fetch",
  "Date",
] as const);
const REQUEST_KEYS = Object.freeze([
  "schemaVersion",
  "identityFingerprint",
  "effectRef",
  "effectClass",
  "expiresAt",
] as const);
const REQUEST_FORBIDDEN = Object.freeze([
  "owner",
  "canonicalInput",
  "permissionSnapshotHash",
  "permissionSnapshotRef",
  "publication",
  "execute",
  "path",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const CAPABILITY_KEYS = Object.freeze(["kind", "operation"] as const);
const IMPLEMENTATION_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const IMPLEMENTATION_KINDS = Object.freeze([
  "tool",
  "mcp-tool",
  "hook",
  "artifact-driver",
  "data-source-driver",
  "command",
  "script",
] as const);
const EFFECT_CLASSES = Object.freeze([
  "safe_read",
  "mutating_local",
  "mutating_external",
  "user_visible_effect",
  "unknown",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const EXPIRES_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const IDENTITY_TAG = "prologue-effect-identity-v1\0";
const REQUEST_TAG = "prologue-effect-request-v1\0";

function identityInvalid(): EffectIdentityFingerprintResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
}

function requestInvalid(): EffectRequestFingerprintResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function readClosedOwnKeys(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = [],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readExact<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const result = decodeExactRefV1(input, kind);
  return result.status === "ok" ? result.value : undefined;
}

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function digestTagged(tag: string, frames: readonly Uint8Array[]): `sha256:${string}` {
  return sha256Digest(concat([utf8(tag), ...frames]));
}

function optionalUtf8(value: string | null): Uint8Array {
  if (value === null) return new Uint8Array([0]);
  return concat([new Uint8Array([1]), frame(utf8(value))]);
}

function readCapability(
  input: unknown,
): Readonly<{ readonly kind: string; readonly operation: string }> | undefined {
  const values = readClosedOwnKeys(input, CAPABILITY_KEYS);
  if (!values || values.size !== 2) return undefined;
  const kind = values.get("kind");
  const operation = values.get("operation");
  if (kind === "path") {
    if (
      operation === "read" ||
      operation === "list" ||
      operation === "search" ||
      operation === "create" ||
      operation === "write" ||
      operation === "delete"
    ) {
      return Object.freeze({ kind, operation });
    }
    return undefined;
  }
  if (kind === "process" && operation === "execute") return Object.freeze({ kind, operation });
  if (kind === "network" && operation === "connect") return Object.freeze({ kind, operation });
  if (kind === "tool" && operation === "invoke") return Object.freeze({ kind, operation });
  return undefined;
}

function readImplementationRef(input: unknown): ExactRef<string> | undefined {
  const values = readClosedOwnKeys(input, IMPLEMENTATION_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  if (typeof kind !== "string" || !(IMPLEMENTATION_KINDS as readonly string[]).includes(kind)) {
    return undefined;
  }
  return readExact(input, kind);
}

function encodeCapability(
  capability: Readonly<{ readonly kind: string; readonly operation: string }>,
): Uint8Array | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: capability,
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") return undefined;
  return encoded.bytes;
}

export function computeEffectIdentityFingerprintV1(
  input: unknown,
): EffectIdentityFingerprintResultV1 {
  const root = readClosedOwnKeys(input, IDENTITY_KEYS, IDENTITY_FORBIDDEN);
  if (!root || root.size !== IDENTITY_KEYS.length || root.get("schemaVersion") !== 1) {
    return identityInvalid();
  }
  const ownerValues = readClosedOwnKeys(root.get("owner"), OWNER_KEYS);
  if (!ownerValues || ownerValues.size !== 2) return identityInvalid();
  let ownerNamespaceDigest: `sha256:${string}`;
  try {
    ownerNamespaceDigest = deriveOwnerNamespaceDigest({
      appId: ownerValues.get("appId") as string,
      ownerSubjectId: ownerValues.get("ownerSubjectId") as string,
    });
  } catch {
    return identityInvalid();
  }
  const sessionRef = readExact(root.get("sessionRef"), "session");
  const operationRef = readExact(root.get("operationRef"), "operation");
  const capability = readCapability(root.get("capability"));
  const implementationRef = readImplementationRef(root.get("implementationRef"));
  const permissionSnapshotHash = root.get("permissionSnapshotHash");
  if (
    !sessionRef ||
    !operationRef ||
    !capability ||
    !implementationRef ||
    !isDigest(permissionSnapshotHash)
  ) {
    return identityInvalid();
  }
  const inputHashResult = computeEffectCanonicalInputHashV1(Object.freeze({
    schemaVersion: 1 as const,
    canonicalInput: root.get("canonicalInput"),
  }));
  if (inputHashResult.status !== "ok") return identityInvalid();
  const capabilityBytes = encodeCapability(capability);
  if (!capabilityBytes) return identityInvalid();
  const sessionEncoded = encodeCanonicalExactRefV1(sessionRef, "session");
  const operationEncoded = encodeCanonicalExactRefV1(operationRef, "operation");
  const implementationEncoded = encodeCanonicalExactRefV1(implementationRef, implementationRef.kind);
  if (
    sessionEncoded.status !== "ok" ||
    operationEncoded.status !== "ok" ||
    implementationEncoded.status !== "ok"
  ) {
    return identityInvalid();
  }
  const fingerprint = digestTagged(IDENTITY_TAG, [
    frame(utf8(ownerNamespaceDigest)),
    frame(sessionEncoded.bytes),
    frame(operationEncoded.bytes),
    frame(capabilityBytes),
    frame(implementationEncoded.bytes),
    frame(utf8(inputHashResult.value.inputHash)),
    frame(utf8(permissionSnapshotHash)),
  ]);
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      ownerNamespaceDigest,
      sessionRef,
      operationRef,
      capability,
      implementationRef,
      inputHash: inputHashResult.value.inputHash,
      permissionSnapshotHash,
      fingerprint,
    }),
  });
}

export function computeEffectRequestFingerprintV1(
  input: unknown,
): EffectRequestFingerprintResultV1 {
  const root = readClosedOwnKeys(input, REQUEST_KEYS, REQUEST_FORBIDDEN);
  if (!root || root.get("schemaVersion") !== 1) return requestInvalid();
  if (root.size !== 4 && root.size !== 5) return requestInvalid();
  if (root.size === 5 && !root.has("expiresAt")) return requestInvalid();
  if (root.size === 4 && root.has("expiresAt")) return requestInvalid();
  const identityFingerprint = root.get("identityFingerprint");
  const effectClass = root.get("effectClass");
  if (!isDigest(identityFingerprint)) return requestInvalid();
  if (typeof effectClass !== "string" || !(EFFECT_CLASSES as readonly string[]).includes(effectClass)) {
    return requestInvalid();
  }
  const effectRef = readExact(root.get("effectRef"), "effect");
  if (!effectRef) return requestInvalid();
  let expiresAt: string | null = null;
  if (root.has("expiresAt")) {
    const raw = root.get("expiresAt");
    if (typeof raw !== "string" || !EXPIRES_AT_PATTERN.test(raw)) return requestInvalid();
    expiresAt = raw;
  }
  const effectEncoded = encodeCanonicalExactRefV1(effectRef, "effect");
  if (effectEncoded.status !== "ok") {
    return requestInvalid();
  }
  const fingerprint = digestTagged(REQUEST_TAG, [
    frame(utf8(identityFingerprint)),
    frame(effectEncoded.bytes),
    frame(utf8(effectClass)),
    optionalUtf8(expiresAt),
  ]);
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      effectIdentityFingerprint: identityFingerprint,
      effectRef,
      effectClass,
      expiresAt,
      fingerprint,
    }),
  });
}

export function computeEffectCanonicalInputHashV1(
  input: unknown,
): EffectCanonicalInputHashResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 2 || root.get("schemaVersion") !== 1) return invalid();
  if (!root.has("canonicalInput")) return invalid();
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: root.get("canonicalInput"),
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") return invalid();
  const tagBytes = TEXT_ENCODER.encode(TAG);
  const framed = frame(encoded.bytes);
  const preimage = new Uint8Array(tagBytes.byteLength + framed.byteLength);
  preimage.set(tagBytes, 0);
  preimage.set(framed, tagBytes.byteLength);
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      inputHash: sha256Digest(preimage),
    }),
  });
}
