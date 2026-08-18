import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { computeNetworkRequestDigestV1 } from "../../src/model/domain/network-request-digest.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "network-request-digest";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-request-digest.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/domain/network-request-digest.ts", import.meta.url),
  "utf8",
);
const PREPARE_SOURCE = readFileSync(
  new URL("../../src/model/ports/network-host.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-openai",
  "extra-key",
  "origin-forbidden",
]);

const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-model-network-request-v1\0";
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
    frameCanonical(input.runtimeInstanceRef),
    frameCanonical(input.operationRef),
    frameCanonical(input.attemptRef),
    frame(TEXT_ENCODER.encode(String(input.resolutionUseReceiptDigest))),
    frameCanonical(input.adapterRef),
    frameCanonical(input.routeProfileRef),
    frame(TEXT_ENCODER.encode(String(input.routeKey))),
    frame(TEXT_ENCODER.encode("POST")),
    frameCanonical(Object.freeze([
      Object.freeze({
        headerName: "content-type",
        headerValue: "application/json",
      }),
    ])),
    frame(TEXT_ENCODER.encode(String(input.requestBodyDigest))),
    frame(TEXT_ENCODER.encode(String(input.connectTimeoutMs))),
    frame(TEXT_ENCODER.encode(String(input.idleTimeoutMs))),
    frame(TEXT_ENCODER.encode(String(input.totalTimeoutMs))),
  ]));
}

describe("WO-ITEM-03-012-K computeNetworkRequestDigestV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-030");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("network-request-digest");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = computeNetworkRequestDigestV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        networkRequestDigest: expectedDigest(row.input),
      },
    });
  });

  it("010-C timeout failure and profileRef mismatch stay invalid", () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    expect(computeNetworkRequestDigestV1({
      ...legal,
      connectTimeoutMs: 1,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(computeNetworkRequestDigestV1({
      ...legal,
      routeProfileRef: {
        kind: "model-network-route-profile",
        id: "mnrp:anthropic.messages.v1",
        revision: 1,
      },
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    const changed = computeNetworkRequestDigestV1({
      ...legal,
      totalTimeoutMs: 31000,
    });
    const baseline = computeNetworkRequestDigestV1(legal);
    expect(changed.status).toBe("ok");
    expect(baseline.status).toBe("ok");
    if (changed.status === "ok" && baseline.status === "ok") {
      expect(changed.value.networkRequestDigest).not.toBe(baseline.value.networkRequestDigest);
    }
  });

  it("source stays Domain-only and 012-H keeps closed literals", () => {
    expect(SOURCE).toContain("computeNetworkRequestDigestV1");
    expect(SOURCE).toContain("classifyModelCallTimeoutsV1");
    expect(SOURCE).toContain("prologue-model-network-request-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(PREPARE_SOURCE).not.toContain("computeNetworkRequestDigestV1");
    expect(PREPARE_SOURCE).not.toContain("known_not_dispatched");
  });
});
