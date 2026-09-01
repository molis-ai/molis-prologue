import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const DIGEST_CALLS = vi.hoisted(() => ({ canonical: 0, sha256: 0 }));

vi.mock("../../src/kernel/canonical-json.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/kernel/canonical-json.js")>();
  const encodeCanonicalJsonValueV1: typeof actual.encodeCanonicalJsonValueV1 = (input) => {
    DIGEST_CALLS.canonical += 1;
    return actual.encodeCanonicalJsonValueV1(input);
  };
  return { ...actual, encodeCanonicalJsonValueV1 };
});

vi.mock("../../src/kernel/sha256.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/kernel/sha256.js")>();
  const sha256Digest: typeof actual.sha256Digest = (input) => {
    DIGEST_CALLS.sha256 += 1;
    return actual.sha256Digest(input);
  };
  return { ...actual, sha256Digest };
});

import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { computeModelNetworkDispatchFingerprintV1 } from "../../src/model/core/domain/network-dispatch-fingerprint.js";
import { computeModelNetworkGuardDigestV1 } from "../../src/model/core/domain/network-guard-digest.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "network-dispatch-fingerprint";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-dispatch-fingerprint.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/network-dispatch-fingerprint.ts", import.meta.url),
  "utf8",
);
const GUARD_SOURCE = readFileSync(
  new URL("../../src/model/core/domain/network-guard-digest.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-dispatch",
  "extra-key",
  "origin-forbidden",
]);

const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-model-network-dispatch-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 4,
  maxNodes: 16,
  maxObjectProperties: 8,
  maxArrayItems: 8,
  maxStringUtf8Bytes: 256,
  maxCanonicalBytes: 1024,
});

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  new DataView(out.buffer).setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function frameCanonical(value: unknown): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value,
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") throw new Error("canonical");
  return frame(encoded.bytes);
}

function expectedDigest(input: Record<string, unknown>): `sha256:${string}` {
  return sha256Digest(concat([
    TEXT_ENCODER.encode(TAG),
    frameCanonical(input.attemptRef),
    frameCanonical(input.dispatchFenceRef),
    frame(TEXT_ENCODER.encode(String(input.networkRequestDigest))),
    frame(TEXT_ENCODER.encode(String(input.guardDigest))),
  ]));
}

describe("WO-ITEM-03-012-M computeModelNetworkDispatchFingerprintV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("network-dispatch-fingerprint");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = computeModelNetworkDispatchFingerprintV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        dispatchFingerprint: expectedDigest(row.input),
      },
    });
  });

  it("maps Kernel decoder invalid to MODEL_INPUT_INVALID before digest production", () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    const before = { ...DIGEST_CALLS };
    expect(computeModelNetworkDispatchFingerprintV1({
      ...legal,
      attemptRef: { kind: "session", id: "wrong-kind", revision: 1 },
    })).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(DIGEST_CALLS).toEqual(before);
  });

  it("012-L output can feed dispatchFingerprint and changing it changes the result", () => {
    const guard = computeModelNetworkGuardDigestV1({
      schemaVersion: 1,
      networkRequestDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      credentialUseTokenRef: "tok-1",
      credentialAuthorizationReceiptDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      enforcementLeaseRef: { kind: "sandbox-lease", id: "lease-1", revision: 1 },
      policyReceiptRef: { kind: "policy-receipt", id: "pol-1", revision: 1 },
      effectRef: { kind: "effect", id: "eff-1", revision: 1 },
      targetFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      hostCapabilityDigest: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      expiresAtMs: 1000,
    });
    expect(guard.status).toBe("ok");
    if (guard.status !== "ok") return;
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    const first = computeModelNetworkDispatchFingerprintV1({
      ...legal,
      guardDigest: guard.value.guardDigest,
    });
    const second = computeModelNetworkDispatchFingerprintV1({
      ...legal,
      guardDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
    });
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status === "ok" && second.status === "ok") {
      expect(first.value.dispatchFingerprint).not.toBe(second.value.dispatchFingerprint);
    }
  });

  it("source stays Domain-only and 012-L keeps its closed tag", () => {
    expect(SOURCE).toContain("computeModelNetworkDispatchFingerprintV1");
    expect(SOURCE).toContain("prologue-model-network-dispatch-v1");
    expect(SOURCE).not.toContain("computeModelNetworkGuardDigestV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(GUARD_SOURCE).not.toContain("computeModelNetworkDispatchFingerprintV1");
    expect(GUARD_SOURCE).toContain("prologue-model-network-guard-v1");
  });
});
