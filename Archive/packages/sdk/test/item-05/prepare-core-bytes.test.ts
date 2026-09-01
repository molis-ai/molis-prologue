import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  digestProductFunctionPreparedCoreV1,
  encodeProductFunctionPreparedCoreV1,
} from "../../src/function/core/domain/prepare-core.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-core-bytes";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-047";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-core-bytes.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-core.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  functionRef: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 }),
  functionFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  functionBundleRef: Object.freeze({
    kind: "frozen-resource-bundle" as const,
    id: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    revision: 1,
  }),
  functionBundleReceiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  inputContractRef: Object.freeze({ kind: "contract" as const, id: "ctr-in", revision: 1 }),
  inputContractFingerprint: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  outputContractRef: Object.freeze({ kind: "contract" as const, id: "ctr-out", revision: 1 }),
  outputContractFingerprint: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  contractBundleRef: Object.freeze({
    kind: "frozen-resource-bundle" as const,
    id: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    revision: 1,
  }),
  contractBundleReceiptDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
  preparedInputResourceReceiptCanonicalBytes: new Uint8Array([4, 5, 6]),
  inputValidationReceiptDigest: "sha256:2222222222222222222222222222222222222222222222222222222222222222",
  modelResolutionRef: Object.freeze({
    kind: "model-resolution-receipt" as const,
    id: "sha256:3333333333333333333333333333333333333333333333333333333333333333",
    revision: 1,
  }),
  modelResolutionReceiptDigest: "sha256:4444444444444444444444444444444444444444444444444444444444444444",
  promptBuilderDescriptorCanonicalBytes: new Uint8Array([7, 8, 9]),
  operationDeadlineDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555",
});

describe("WO-ITEM-05-007-K2 encodeProductFunctionPreparedCoreV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-047");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID", () => {
    const result = encodeProductFunctionPreparedCoreV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("returns the same fingerprint as 007-K plus core bytes", () => {
    const digested = digestProductFunctionPreparedCoreV1(LEGAL);
    const encoded = encodeProductFunctionPreparedCoreV1(LEGAL);
    expect(digested.status).toBe("ok");
    expect(encoded.status).toBe("ok");
    if (digested.status !== "ok" || encoded.status !== "ok") return;
    expect(encoded.value.preparedFingerprint).toBe(digested.value.preparedFingerprint);
    expect(encoded.value.preparedCoreBytes).toBeInstanceOf(Uint8Array);
    expect(encoded.value.preparedCoreBytes.byteLength).toBeGreaterThan(0);
    expect(encoded.value.preparedCoreBytes.byteLength).toBeLessThanOrEqual(65536);
    expect(Object.keys(encoded.value)).toEqual(["preparedCoreBytes", "preparedFingerprint"]);
    expect(Object.isFrozen(encoded)).toBe(true);
    expect(Object.isFrozen(encoded.value)).toBe(true);
  });

  it("keeps the 007-K digest function returning only the fingerprint", () => {
    const digested = digestProductFunctionPreparedCoreV1(LEGAL);
    expect(digested.status).toBe("ok");
    if (digested.status !== "ok") return;
    expect(Object.keys(digested.value)).toEqual(["preparedFingerprint"]);
    expect(digested.value).not.toHaveProperty("preparedCoreBytes");
  });

  it("copies all ordinary byte inputs before returning core bytes and fingerprint", () => {
    const receipt = new Uint8Array([4, 5, 6]);
    const prompt = new Uint8Array([7, 8, 9]);
    const validator = new Uint8Array([10, 11, 12]);
    const encoded = encodeProductFunctionPreparedCoreV1({
      ...LEGAL,
      preparedInputResourceReceiptCanonicalBytes: receipt,
      promptBuilderDescriptorCanonicalBytes: prompt,
      outputSemanticValidatorDescriptorCanonicalBytes: validator,
    });
    expect(encoded.status).toBe("ok");
    if (encoded.status !== "ok") return;
    const before = new Uint8Array(encoded.value.preparedCoreBytes);
    const fingerprint = encoded.value.preparedFingerprint;
    receipt.fill(90);
    prompt.fill(91);
    validator.fill(92);
    expect(encoded.value.preparedCoreBytes).toEqual(before);
    expect(encoded.value.preparedFingerprint).toBe(fingerprint);
    expect(encoded.value.preparedCoreBytes.buffer).toBeInstanceOf(ArrayBuffer);
    expect(encoded.value.preparedCoreBytes.buffer).not.toBe(receipt.buffer);
    expect(encoded.value.preparedCoreBytes.buffer).not.toBe(prompt.buffer);
    expect(encoded.value.preparedCoreBytes.buffer).not.toBe(validator.buffer);
  });

  it("rejects a prototype-spoofed byte value at the encode entry", () => {
    const spoof = Object.create(Uint8Array.prototype);
    Object.defineProperties(spoof, {
      0: { configurable: true, enumerable: true, value: 7 },
      buffer: { configurable: true, value: new ArrayBuffer(1) },
      length: { configurable: true, value: 1 },
      [Symbol.iterator]: {
        configurable: true,
        value: Array.prototype[Symbol.iterator],
      },
    });
    expect(spoof).toBeInstanceOf(Uint8Array);
    expect(
      encodeProductFunctionPreparedCoreV1({
        ...LEGAL,
        promptBuilderDescriptorCanonicalBytes: spoof,
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("encodeProductFunctionPreparedCoreV1");
    expect(SOURCE).toContain("preparedCoreBytes");
    expect(SOURCE).toContain("65536");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("adapters/");
  });
});
