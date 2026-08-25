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
import { computeNetworkRequestDigestV1 } from "../../src/model/core/domain/network-request-digest.js";
import { computeModelNetworkGuardDigestV1 } from "../../src/model/core/domain/network-guard-digest.js";
import { computeModelNetworkPreparationReceiptDigestV1 } from "../../src/model/core/domain/network-preparation-receipt-digest.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "network-preparation-receipt-digest";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-preparation-receipt-digest.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/network-preparation-receipt-digest.ts", import.meta.url),
  "utf8",
);
const DISPATCH_SOURCE = readFileSync(
  new URL("../../src/model/core/domain/network-dispatch-fingerprint.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-preparation",
  "extra-key",
  "origin-forbidden",
]);

const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-model-network-preparation-receipt-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 4,
  maxNodes: 64,
  maxObjectProperties: 32,
  maxArrayItems: 8,
  maxStringUtf8Bytes: 256,
  maxCanonicalBytes: 4096,
});
const CANONICAL_KEYS = Object.freeze([
  "schemaVersion",
  "runtimeInstanceRef",
  "operationRef",
  "attemptRef",
  "adapterRef",
  "routeProfileRef",
  "credentialUseTokenRef",
  "credentialAuthorizationReceiptDigest",
  "enforcementLeaseRef",
  "policyReceiptRef",
  "effectRef",
  "targetFingerprint",
  "hostCapabilityDigest",
  "requestBodyDigest",
  "networkRequestDigest",
  "expiresAtMs",
  "guardDigest",
] as const);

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

function expectedDigest(input: Record<string, unknown>): `sha256:${string}` {
  const canonical: Record<string, unknown> = {};
  for (const key of CANONICAL_KEYS) canonical[key] = input[key];
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: Object.freeze(canonical),
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") throw new Error("canonical");
  return sha256Digest(concat([
    TEXT_ENCODER.encode(TAG),
    frame(encoded.bytes),
  ]));
}

describe("WO-ITEM-03-012-N computeModelNetworkPreparationReceiptDigestV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("network-preparation-receipt-digest");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = computeModelNetworkPreparationReceiptDigestV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        receiptDigest: expectedDigest(row.input),
      },
    });
  });

  it("maps Kernel decoder invalid to MODEL_INPUT_INVALID before digest production", () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    const before = { ...DIGEST_CALLS };
    expect(computeModelNetworkPreparationReceiptDigestV1({
      ...legal,
      runtimeInstanceRef: { kind: "attempt", id: "wrong-kind", revision: 1 },
    })).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(DIGEST_CALLS).toEqual(before);
  });

  it("012-K and 012-L outputs can feed preparation receipt digest", () => {
    const request = computeNetworkRequestDigestV1({
      schemaVersion: 1,
      runtimeInstanceRef: { kind: "runtime-instance", id: "rt-1", revision: 1 },
      operationRef: { kind: "operation", id: "op-1", revision: 1 },
      attemptRef: { kind: "attempt", id: "att-1", revision: 1 },
      resolutionUseReceiptDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      adapterRef: { kind: "provider-adapter", id: "adp-1", revision: 1 },
      routeProfileRef: {
        kind: "model-network-route-profile",
        id: "mnrp:openai.chat-completions.v1",
        revision: 1,
      },
      routeKey: "openai.chat-completions.v1",
      headerName: "content-type",
      headerValue: "application/json",
      requestBodyDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      connectTimeoutMs: 1000,
      idleTimeoutMs: 2000,
      totalTimeoutMs: 30000,
    });
    expect(request.status).toBe("ok");
    if (request.status !== "ok") return;
    const guard = computeModelNetworkGuardDigestV1({
      schemaVersion: 1,
      networkRequestDigest: request.value.networkRequestDigest,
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
    const first = computeModelNetworkPreparationReceiptDigestV1({
      ...legal,
      networkRequestDigest: request.value.networkRequestDigest,
      guardDigest: guard.value.guardDigest,
    });
    const second = computeModelNetworkPreparationReceiptDigestV1({
      ...legal,
      networkRequestDigest: request.value.networkRequestDigest,
      guardDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    });
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status === "ok" && second.status === "ok") {
      expect(first.value.receiptDigest).not.toBe(second.value.receiptDigest);
    }
  });

  it("source stays Domain-only and 012-M keeps its closed tag", () => {
    expect(SOURCE).toContain("computeModelNetworkPreparationReceiptDigestV1");
    expect(SOURCE).toContain("prologue-model-network-preparation-receipt-v1");
    expect(SOURCE).not.toContain("computeModelNetworkDispatchFingerprintV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(DISPATCH_SOURCE).not.toContain("computeModelNetworkPreparationReceiptDigestV1");
    expect(DISPATCH_SOURCE).toContain("prologue-model-network-dispatch-v1");
  });
});
