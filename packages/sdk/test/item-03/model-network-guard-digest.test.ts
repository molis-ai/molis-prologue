import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { computeModelNetworkGuardDigestV1 } from "../../src/model/domain/network-guard-digest.js";
import { computeNetworkRequestDigestV1 } from "../../src/model/domain/network-request-digest.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "network-guard-digest";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-guard-digest.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/domain/network-guard-digest.ts", import.meta.url),
  "utf8",
);
const REQUEST_SOURCE = readFileSync(
  new URL("../../src/model/domain/network-request-digest.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-guard",
  "extra-key",
  "origin-forbidden",
]);

const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-model-network-guard-v1\0";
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
    frame(TEXT_ENCODER.encode(String(input.networkRequestDigest))),
    frame(TEXT_ENCODER.encode(String(input.credentialUseTokenRef))),
    frame(TEXT_ENCODER.encode(String(input.credentialAuthorizationReceiptDigest))),
    frameCanonical(input.enforcementLeaseRef),
    frameCanonical(input.policyReceiptRef),
    frameCanonical(input.effectRef),
    frame(TEXT_ENCODER.encode(String(input.targetFingerprint))),
    frame(TEXT_ENCODER.encode(String(input.hostCapabilityDigest))),
    frame(TEXT_ENCODER.encode(String(input.expiresAtMs))),
  ]));
}

describe("WO-ITEM-03-012-L computeModelNetworkGuardDigestV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("network-guard-digest");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = computeModelNetworkGuardDigestV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        guardDigest: expectedDigest(row.input),
      },
    });
  });

  it("012-K output can feed guardDigest and changing it changes the result", () => {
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
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    const first = computeModelNetworkGuardDigestV1({
      ...legal,
      networkRequestDigest: request.value.networkRequestDigest,
    });
    const second = computeModelNetworkGuardDigestV1({
      ...legal,
      networkRequestDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
    });
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status === "ok" && second.status === "ok") {
      expect(first.value.guardDigest).not.toBe(second.value.guardDigest);
    }
  });

  it("source stays Domain-only and 012-K keeps its closed tag", () => {
    expect(SOURCE).toContain("computeModelNetworkGuardDigestV1");
    expect(SOURCE).toContain("prologue-model-network-guard-v1");
    expect(SOURCE).not.toContain("computeNetworkRequestDigestV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(REQUEST_SOURCE).not.toContain("computeModelNetworkGuardDigestV1");
    expect(REQUEST_SOURCE).toContain("prologue-model-network-request-v1");
  });
});
