import { requireExactRef, requireCanonicalExactRefBytes } from "./exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type GrantResponseChannelProofV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly proofVersion: "grant-response-channel-v1";
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly pendingIssuanceRef: ExactRef<"pending">;
  readonly respondedPendingRevision: number;
  readonly digest: `sha256:${string}`;
}>;

export type GrantResponseChannelExpectedV1 = Readonly<{
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly pendingIssuanceRef: ExactRef<"pending">;
  readonly respondedPendingRevision: number;
}>;

export type GrantChannelErrorCodeV1 = "GRANT_INPUT_INVALID" | "GRANT_MISMATCH";

export type ComputeGrantResponseChannelProofResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: GrantResponseChannelProofV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "GRANT_INPUT_INVALID" }>;

export type CheckGrantResponseChannelProofResultV1 =
  | Readonly<{ readonly status: "ok" }>
  | Readonly<{ readonly status: "error"; readonly code: GrantChannelErrorCodeV1 }>;

const COMPUTE_KEYS = Object.freeze([
  "schemaVersion",
  "ownerNamespaceDigest",
  "sessionRef",
  "operationRef",
  "pendingIssuanceRef",
  "respondedPendingRevision",
] as const);
const CHECK_KEYS = Object.freeze(["schemaVersion", "proof", "expected"] as const);
const EXPECTED_KEYS = Object.freeze([
  "ownerNamespaceDigest",
  "sessionRef",
  "operationRef",
  "pendingIssuanceRef",
  "respondedPendingRevision",
] as const);
const PROOF_KEYS = Object.freeze([
  "schemaVersion",
  "proofVersion",
  "ownerNamespaceDigest",
  "sessionRef",
  "operationRef",
  "pendingIssuanceRef",
  "respondedPendingRevision",
  "digest",
] as const);
const FORBIDDEN = Object.freeze([
  "digest",
  "callback",
  "receipt",
  "event",
  "ref",
  "pendingRef",
  "responseRevision",
  "outcome",
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "nonce",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REVISION_MIN = 1;
const REVISION_MAX = 2147483647;
const TAG = "prologue-grant-response-channel-v1\0";
const ALLOW = "allow";
const TEXT_ENCODER = new TextEncoder();

function invalidCompute(): ComputeGrantResponseChannelProofResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "GRANT_INPUT_INVALID" as const,
  });
}

function invalidCheck(code: GrantChannelErrorCodeV1): CheckGrantResponseChannelProofResultV1 {
  return Object.freeze({ status: "error" as const, code });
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
  forbidden: readonly string[] = FORBIDDEN,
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= REVISION_MIN &&
    value <= REVISION_MAX
  );
}

function readRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return requireExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  new DataView(out.buffer).setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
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

function readExpected(
  input: unknown,
  allowDigestKey: boolean,
): GrantResponseChannelExpectedV1 | undefined {
  const forbidden = allowDigestKey
    ? FORBIDDEN.filter((key) => key !== "digest")
    : FORBIDDEN;
  const root = readClosedOwn(input, allowDigestKey ? COMPUTE_KEYS : EXPECTED_KEYS, forbidden);
  const expectedSize = allowDigestKey ? COMPUTE_KEYS.length : EXPECTED_KEYS.length;
  if (!root || root.size !== expectedSize) return undefined;
  if (allowDigestKey && root.get("schemaVersion") !== 1) return undefined;
  const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
  const sessionRef = readRef(root.get("sessionRef"), "session");
  const operationRef = readRef(root.get("operationRef"), "operation");
  const pendingIssuanceRef = readRef(root.get("pendingIssuanceRef"), "pending");
  const respondedPendingRevision = root.get("respondedPendingRevision");
  if (
    !isDigest(ownerNamespaceDigest) ||
    !sessionRef ||
    !operationRef ||
    !pendingIssuanceRef ||
    pendingIssuanceRef.revision !== 1 ||
    !isRevision(respondedPendingRevision)
  ) {
    return undefined;
  }
  return Object.freeze({
    ownerNamespaceDigest,
    sessionRef,
    operationRef,
    pendingIssuanceRef,
    respondedPendingRevision,
  });
}

function digestOf(expected: GrantResponseChannelExpectedV1): `sha256:${string}` | undefined {
  const revisionBytes = canonicalSafeIntegerDecimalBytes(expected.respondedPendingRevision);
  if (revisionBytes === undefined) return undefined;
  return sha256Digest(
    concat([
      TEXT_ENCODER.encode(TAG),
      frame(TEXT_ENCODER.encode(expected.ownerNamespaceDigest)),
      frame(requireCanonicalExactRefBytes(expected.sessionRef, "session")),
      frame(requireCanonicalExactRefBytes(expected.operationRef, "operation")),
      frame(requireCanonicalExactRefBytes(expected.pendingIssuanceRef, "pending")),
      frame(revisionBytes),
      frame(TEXT_ENCODER.encode(ALLOW)),
    ]),
  );
}

function readProof(input: unknown): GrantResponseChannelProofV1 | undefined {
  const root = readClosedOwn(input, PROOF_KEYS, FORBIDDEN.filter((key) => key !== "digest"));
  if (!root || root.size !== PROOF_KEYS.length || root.get("schemaVersion") !== 1) {
    return undefined;
  }
  if (root.get("proofVersion") !== "grant-response-channel-v1") return undefined;
  const expected = readExpected(
    Object.freeze({
      ownerNamespaceDigest: root.get("ownerNamespaceDigest"),
      sessionRef: root.get("sessionRef"),
      operationRef: root.get("operationRef"),
      pendingIssuanceRef: root.get("pendingIssuanceRef"),
      respondedPendingRevision: root.get("respondedPendingRevision"),
    }),
    false,
  );
  const digest = root.get("digest");
  if (!expected || !isDigest(digest)) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    proofVersion: "grant-response-channel-v1" as const,
    ownerNamespaceDigest: expected.ownerNamespaceDigest,
    sessionRef: expected.sessionRef,
    operationRef: expected.operationRef,
    pendingIssuanceRef: expected.pendingIssuanceRef,
    respondedPendingRevision: expected.respondedPendingRevision,
    digest,
  });
}

export function computeGrantResponseChannelProofV1(
  input: unknown,
): ComputeGrantResponseChannelProofResultV1 {
  const expected = readExpected(input, true);
  if (!expected) return invalidCompute();
  const digest = digestOf(expected);
  if (digest === undefined) return invalidCompute();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      proofVersion: "grant-response-channel-v1" as const,
      ownerNamespaceDigest: expected.ownerNamespaceDigest,
      sessionRef: expected.sessionRef,
      operationRef: expected.operationRef,
      pendingIssuanceRef: expected.pendingIssuanceRef,
      respondedPendingRevision: expected.respondedPendingRevision,
      digest,
    }),
  });
}

export function checkGrantResponseChannelProofV1(
  input: unknown,
): CheckGrantResponseChannelProofResultV1 {
  const root = readClosedOwn(input, CHECK_KEYS, FORBIDDEN.filter((key) => key !== "digest"));
  if (!root || root.size !== 3 || root.get("schemaVersion") !== 1) {
    return invalidCheck("GRANT_INPUT_INVALID");
  }
  const proof = readProof(root.get("proof"));
  const expected = readExpected(root.get("expected"), false);
  if (!proof || !expected) return invalidCheck("GRANT_INPUT_INVALID");
  const digest = digestOf(expected);
  if (digest === undefined) return invalidCheck("GRANT_INPUT_INVALID");
  if (
    proof.ownerNamespaceDigest !== expected.ownerNamespaceDigest ||
    !sameRef(proof.sessionRef, expected.sessionRef) ||
    !sameRef(proof.operationRef, expected.operationRef) ||
    !sameRef(proof.pendingIssuanceRef, expected.pendingIssuanceRef) ||
    proof.respondedPendingRevision !== expected.respondedPendingRevision ||
    proof.digest !== digest
  ) {
    return invalidCheck("GRANT_MISMATCH");
  }
  return Object.freeze({ status: "ok" as const });
}
