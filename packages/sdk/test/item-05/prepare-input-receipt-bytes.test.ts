import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  digestProductFunctionPreparedInputResourceReceiptV1,
  encodeProductFunctionPreparedInputResourceReceiptV1,
} from "../../src/function/core/domain/prepare-input-receipt.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-input-receipt-bytes";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-046";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-input-receipt-bytes.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-input-receipt.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  resourceRef: Object.freeze({ kind: "result-resource" as const, id: "res-1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 }),
  canonicalJsonUtf8Bytes: 12,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  contentDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
});
const LEGAL_DIGEST = "sha256:d4966756ffd024242787b89dcfb395ec50cd6ea6fc714b83087e776d260ce184";

function frameUtf8(value: string): Uint8Array {
  const encoded = new TextEncoder().encode(value);
  const out = new Uint8Array(4 + encoded.byteLength);
  new DataView(out.buffer).setUint32(0, encoded.byteLength, false);
  out.set(encoded, 4);
  return out;
}

describe("WO-ITEM-05-007-E2 encodeProductFunctionPreparedInputResourceReceiptV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-046");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID", () => {
    const result = encodeProductFunctionPreparedInputResourceReceiptV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("appends FRAME(UTF8(digest)) after the 007-E core", () => {
    const digested = digestProductFunctionPreparedInputResourceReceiptV1(LEGAL);
    expect(digested).toEqual({
      status: "ok",
      value: { preparedInputResourceReceiptDigest: LEGAL_DIGEST },
    });
    const encoded = encodeProductFunctionPreparedInputResourceReceiptV1(LEGAL);
    expect(encoded.status).toBe("ok");
    if (encoded.status !== "ok") return;
    const bytes = encoded.value.preparedInputResourceReceiptCanonicalBytes;
    expect(bytes).toBeInstanceOf(Uint8Array);
    const suffix = frameUtf8(LEGAL_DIGEST);
    expect(bytes.subarray(bytes.byteLength - suffix.byteLength)).toEqual(suffix);
    expect(Object.keys(encoded)).toEqual(["status", "value"]);
    expect(Object.keys(encoded.value)).toEqual(["preparedInputResourceReceiptCanonicalBytes"]);
    expect(Object.isFrozen(encoded)).toBe(true);
    expect(Object.isFrozen(encoded.value)).toBe(true);
  });

  it("keeps the 007-E digest function returning only the digest", () => {
    const digested = digestProductFunctionPreparedInputResourceReceiptV1(LEGAL);
    expect(digested.status).toBe("ok");
    if (digested.status !== "ok") return;
    expect(Object.keys(digested.value)).toEqual(["preparedInputResourceReceiptDigest"]);
    expect(digested.value).not.toHaveProperty("preparedInputResourceReceiptCanonicalBytes");
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("encodeProductFunctionPreparedInputResourceReceiptV1");
    expect(SOURCE).toContain("preparedInputResourceReceiptCanonicalBytes");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("adapters/");
  });
});
