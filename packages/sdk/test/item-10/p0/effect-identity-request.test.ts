import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { encodeCanonicalExactRefV1 } from "../../../src/kernel/core/index.js";
import {
  computeEffectCanonicalInputHashV1,
  computeEffectIdentityFingerprintV1,
  computeEffectRequestFingerprintV1,
} from "../../../src/kernel/effect-identity.js";
import { deriveOwnerNamespaceDigest } from "../../../src/kernel/identity.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/effect-identity-request.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/kernel/effect-identity.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-identity",
  "identity-extra-key",
  "snapshot-hash-not-digest",
  "snapshot-ref-extra",
  "legal-request-no-expiry",
  "legal-request-with-expiry",
  "request-extra-key",
  "request-identity-not-digest",
]);
const LIMITS = Object.freeze({
  maxDepth: 64,
  maxNodes: 100000,
  maxObjectProperties: 100000,
  maxArrayItems: 100000,
  maxStringUtf8Bytes: 1048576,
  maxCanonicalBytes: 1048576,
});
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const OWNER = Object.freeze({ appId: "app.demo", ownerSubjectId: "owner-1" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 });
const IMPLEMENTATION_REF = Object.freeze({ kind: "tool" as const, id: "impl-1", revision: 1 });
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const CAPABILITY = Object.freeze({ kind: "path" as const, operation: "write" as const });
const CANONICAL_INPUT = Object.freeze({ text: "hello" });
const EXPIRES_AT = "2026-08-19T00:00:00.000Z";
const TEXT_ENCODER = new TextEncoder();

function exactRefBytes<K extends string>(
  ref: Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }>,
  kind: K,
): Uint8Array {
  const result = encodeCanonicalExactRefV1(ref, kind);
  if (result.status !== "ok") throw new Error("exact-ref");
  return result.bytes;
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

function legalIdentity(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    owner: OWNER,
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    capability: CAPABILITY,
    implementationRef: IMPLEMENTATION_REF,
    canonicalInput: CANONICAL_INPUT,
    permissionSnapshotHash: DIGEST,
    ...overrides,
  });
}

function expectedIdentityFingerprint(): `sha256:${string}` {
  const ownerDigest = deriveOwnerNamespaceDigest(OWNER);
  const inputHash = computeEffectCanonicalInputHashV1({
    schemaVersion: 1,
    canonicalInput: CANONICAL_INPUT,
  });
  if (inputHash.status !== "ok") throw new Error("input-hash");
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: CAPABILITY,
    limits: LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("jcs");
  const tag = TEXT_ENCODER.encode("prologue-effect-identity-v1\0");
  const preimage = concat([
    tag,
    frame(TEXT_ENCODER.encode(ownerDigest)),
    frame(exactRefBytes(SESSION_REF, "session")),
    frame(exactRefBytes(OPERATION_REF, "operation")),
    frame(encoded.bytes),
    frame(exactRefBytes(IMPLEMENTATION_REF, "tool")),
    frame(TEXT_ENCODER.encode(inputHash.value.inputHash)),
    frame(TEXT_ENCODER.encode(DIGEST)),
  ]);
  return sha256Digest(preimage);
}

function expectedRequestFingerprint(
  identityFingerprint: `sha256:${string}`,
  effectRef: { kind: "effect"; id: string; revision: number },
  effectClass: string,
  expiresAt: string | null,
): `sha256:${string}` {
  const optional = expiresAt === null
    ? new Uint8Array([0])
    : concat([new Uint8Array([1]), frame(TEXT_ENCODER.encode(expiresAt))]);
  const tag = TEXT_ENCODER.encode("prologue-effect-request-v1\0");
  const preimage = concat([
    tag,
    frame(TEXT_ENCODER.encode(identityFingerprint)),
    frame(exactRefBytes(effectRef, "effect")),
    frame(TEXT_ENCODER.encode(effectClass)),
    optional,
  ]);
  return sha256Digest(preimage);
}

describe("WO-ITEM-10-002-B identity and request fingerprints", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("computeEffectIdentityFingerprintV1");
    expect(SOURCE).toContain("computeEffectRequestFingerprintV1");
    expect(SOURCE).toContain("computeEffectCanonicalInputHashV1");
    expect(SOURCE).not.toContain("computePermissionSnapshotContentHashV1");
    expect(SOURCE).not.toContain("PublishedPermissionSnapshotV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("2_147_483_647");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation.startsWith("identity-")) {
      let input: unknown = legalIdentity();
      if (row.operation === "identity-extra") input = legalIdentity({ execute: true });
      if (row.operation === "identity-bad-hash") {
        input = legalIdentity({ permissionSnapshotHash: "sha256:zz" });
      }
      if (row.operation === "identity-snapshot-ref") {
        input = legalIdentity({
          permissionSnapshotRef: { kind: "permission-snapshot", id: "snap-1", revision: 1 },
        });
      }
      const result = computeEffectIdentityFingerprintV1(input);
      if (row.expected.status === "error") {
        expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
        return;
      }
      const inputHash = computeEffectCanonicalInputHashV1({
        schemaVersion: 1,
        canonicalInput: CANONICAL_INPUT,
      });
      expect(inputHash.status).toBe("ok");
      expect(result.status).toBe("ok");
      if (result.status === "ok" && inputHash.status === "ok") {
        expect(result.value.inputHash).toBe(inputHash.value.inputHash);
        expect(result.value.permissionSnapshotHash).toBe(DIGEST);
        expect(result.value.fingerprint).toBe(expectedIdentityFingerprint());
        expect(result.value.sessionRef).not.toBe(SESSION_REF);
        expect(result.value).not.toBe(input);
      }
      return;
    }
    const identity = computeEffectIdentityFingerprintV1(legalIdentity());
    expect(identity.status).toBe("ok");
    if (identity.status !== "ok") return;
    let input: unknown = Object.freeze({
      schemaVersion: 1 as const,
      identityFingerprint: identity.value.fingerprint,
      effectRef: EFFECT_REF,
      effectClass: "mutating_local",
    });
    if (row.operation === "request-expiry") {
      input = Object.freeze({
        schemaVersion: 1 as const,
        identityFingerprint: identity.value.fingerprint,
        effectRef: EFFECT_REF,
        effectClass: "mutating_local",
        expiresAt: EXPIRES_AT,
      });
    } else if (row.operation === "request-extra") {
      input = Object.freeze({
        schemaVersion: 1 as const,
        identityFingerprint: identity.value.fingerprint,
        effectRef: EFFECT_REF,
        effectClass: "mutating_local",
        execute: true,
      });
    } else if (row.operation === "request-bad-hash") {
      input = Object.freeze({
        schemaVersion: 1 as const,
        identityFingerprint: "sha256:zz",
        effectRef: EFFECT_REF,
        effectClass: "mutating_local",
      });
    }
    const result = computeEffectRequestFingerprintV1(input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      const expiresAt = row.operation === "request-expiry" ? EXPIRES_AT : null;
      expect(result.value.expiresAt).toBe(expiresAt);
      expect(result.value.fingerprint).toBe(
        expectedRequestFingerprint(identity.value.fingerprint, EFFECT_REF, "mutating_local", expiresAt),
      );
    }
  });

  it("request fingerprint changes when effect revision or expiry changes", () => {
    const identity = computeEffectIdentityFingerprintV1(legalIdentity());
    expect(identity.status).toBe("ok");
    if (identity.status !== "ok") return;
    const base = computeEffectRequestFingerprintV1({
      schemaVersion: 1,
      identityFingerprint: identity.value.fingerprint,
      effectRef: EFFECT_REF,
      effectClass: "mutating_local",
    });
    const nextRevision = computeEffectRequestFingerprintV1({
      schemaVersion: 1,
      identityFingerprint: identity.value.fingerprint,
      effectRef: { kind: "effect", id: "effect-1", revision: 2 },
      effectClass: "mutating_local",
    });
    const withExpiry = computeEffectRequestFingerprintV1({
      schemaVersion: 1,
      identityFingerprint: identity.value.fingerprint,
      effectRef: EFFECT_REF,
      effectClass: "mutating_local",
      expiresAt: EXPIRES_AT,
    });
    expect(base.status).toBe("ok");
    expect(nextRevision.status).toBe("ok");
    expect(withExpiry.status).toBe("ok");
    if (base.status === "ok" && nextRevision.status === "ok" && withExpiry.status === "ok") {
      expect(nextRevision.value.fingerprint).not.toBe(base.value.fingerprint);
      expect(withExpiry.value.fingerprint).not.toBe(base.value.fingerprint);
    }
    expect(computeEffectIdentityFingerprintV1(legalIdentity({
      permissionSnapshotHash: OTHER_DIGEST,
    })).status).toBe("ok");
  });
});
