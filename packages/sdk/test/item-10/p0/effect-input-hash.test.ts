import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { computeEffectCanonicalInputHashV1 } from "../../../src/kernel/effect-identity.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "effect-input-hash";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-005";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/effect-input-hash.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/kernel/effect-identity.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-object",
  "extra-key",
  "snapshot-hash-forbidden",
]);
const LIMITS = Object.freeze({
  maxDepth: 64,
  maxNodes: 100000,
  maxObjectProperties: 100000,
  maxArrayItems: 100000,
  maxStringUtf8Bytes: 1048576,
  maxCanonicalBytes: 1048576,
});

function expectedHash(canonicalInput: unknown): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: canonicalInput,
    limits: LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("encode");
  const framed = new Uint8Array(4 + encoded.bytes.byteLength);
  new DataView(framed.buffer).setUint32(0, encoded.bytes.byteLength, false);
  framed.set(encoded.bytes, 4);
  const tag = new TextEncoder().encode("prologue-effect-canonical-input-v1\0");
  const preimage = new Uint8Array(tag.byteLength + framed.byteLength);
  preimage.set(tag, 0);
  preimage.set(framed, tag.byteLength);
  return sha256Digest(preimage);
}

describe("WO-ITEM-10-002-A computeEffectCanonicalInputHashV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-005");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("effect-input-hash");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = computeEffectCanonicalInputHashV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        inputHash: expectedHash(row.input.canonicalInput),
      },
    });
  });

  it("unsafe number stays invalid and does not invent a hash", () => {
    expect(computeEffectCanonicalInputHashV1({
      schemaVersion: 1,
      canonicalInput: Number.NaN,
    })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
  });

  it("source uses the written tag and stays off identity/request", () => {
    expect(SOURCE).toContain("computeEffectCanonicalInputHashV1");
    expect(SOURCE).toContain("encodeCanonicalJsonValueV1");
    expect(SOURCE).toContain("prologue-effect-canonical-input-v1");
    expect(SOURCE).not.toContain("prologue-effect-identity-v1");
    expect(SOURCE).not.toContain("prologue-effect-request-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });
});
