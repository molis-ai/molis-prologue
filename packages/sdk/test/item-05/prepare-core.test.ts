import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedCoreV1 } from "../../src/function/core/domain/prepare-core.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-core";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-core.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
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
const BYTE_FIELDS = Object.freeze([
  "preparedInputResourceReceiptCanonicalBytes",
  "promptBuilderDescriptorCanonicalBytes",
  "outputSemanticValidatorDescriptorCanonicalBytes",
] as const);
const INVALID = Object.freeze({ status: "error" as const, code: "FUNCTION_PREPARE_INPUT_INVALID" as const });

function withByteField(field: (typeof BYTE_FIELDS)[number], value: unknown) {
  return Object.freeze({ ...LEGAL, [field]: value });
}

describe("WO-ITEM-05-007-K digestProductFunctionPreparedCoreV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID", () => {
    const result = digestProductFunctionPreparedCoreV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("legal digest is stable and does not return core bytes", () => {
    const first = digestProductFunctionPreparedCoreV1(LEGAL);
    const second = digestProductFunctionPreparedCoreV1(LEGAL);
    expect(first.status).toBe("ok");
    expect(first).toEqual(second);
    if (first.status !== "ok") return;
    expect(Object.keys(first)).toEqual(["status", "value"]);
    expect(Object.keys(first.value)).toEqual(["preparedFingerprint"]);
    expect(first.value.preparedFingerprint).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.value)).toBe(true);
    expect(first).not.toHaveProperty("preparedCoreBytes");
  });

  it("omitted validator equals explicit empty bytes", () => {
    const omitted = digestProductFunctionPreparedCoreV1(LEGAL);
    const explicit = digestProductFunctionPreparedCoreV1({
      ...LEGAL,
      outputSemanticValidatorDescriptorCanonicalBytes: new Uint8Array(0),
    });
    expect(omitted).toEqual(explicit);
    expect(omitted.status).toBe("ok");
  });

  it("rejects append that would exceed 65536", () => {
    const result = digestProductFunctionPreparedCoreV1({
      ...LEGAL,
      preparedInputResourceReceiptCanonicalBytes: new Uint8Array(65536),
    });
    expect(result).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("rejects null validator, missing field, and invalid digest", () => {
    expect(
      digestProductFunctionPreparedCoreV1({
        ...LEGAL,
        outputSemanticValidatorDescriptorCanonicalBytes: null,
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(digestProductFunctionPreparedCoreV1({})).toEqual({
      status: "error",
      code: "FUNCTION_PREPARE_INPUT_INVALID",
    });
    expect(
      digestProductFunctionPreparedCoreV1({
        ...LEGAL,
        functionFingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it.each(BYTE_FIELDS)("rejects SharedArrayBuffer and spoofed byte views at %s", (field) => {
    const shared = new Uint8Array(new SharedArrayBuffer(3));
    shared.set([1, 2, 3]);
    expect(digestProductFunctionPreparedCoreV1(withByteField(field, shared))).toEqual(INVALID);
    expect(digestProductFunctionPreparedCoreV1(withByteField(field, Object.freeze({
      0: 1,
      byteLength: 1,
      [Symbol.toStringTag]: "Uint8Array",
    })))).toEqual(INVALID);
  });

  it("rejects a SharedArrayBuffer-backed view hidden by an own buffer shadow", () => {
    const shared = new Uint8Array(new SharedArrayBuffer(3));
    shared.set([1, 2, 3]);
    Object.defineProperty(shared, "buffer", {
      configurable: true,
      value: new ArrayBuffer(3),
    });
    expect(shared.buffer).toBeInstanceOf(ArrayBuffer);
    expect(
      digestProductFunctionPreparedCoreV1(
        withByteField("preparedInputResourceReceiptCanonicalBytes", shared),
      ),
    ).toEqual(INVALID);
  });

  it.each(BYTE_FIELDS)("fail-closes accessor and hostile Proxy byte views at %s", (field) => {
    const accessor = { ...LEGAL };
    Object.defineProperty(accessor, field, {
      enumerable: true,
      get: () => {
        throw new Error("byte accessor must not run");
      },
    });
    const throwing = new Proxy(new Uint8Array([1]), {
      get() {
        throw new Error("byte get trap");
      },
    });
    const revocable = Proxy.revocable(new Uint8Array([1]), {});
    revocable.revoke();
    for (const value of [accessor, withByteField(field, throwing), withByteField(field, revocable.proxy)]) {
      expect(() => digestProductFunctionPreparedCoreV1(value)).not.toThrow();
      expect(digestProductFunctionPreparedCoreV1(value)).toEqual(INVALID);
    }
  });

  it("fail-closes a Proxy trap that actually violates getPrototypeOf invariants", () => {
    const target = Object.preventExtensions({ ...LEGAL });
    const invariant = new Proxy(target, {
      getPrototypeOf: () => null,
    });
    expect(() => Object.getPrototypeOf(invariant)).toThrow(TypeError);
    expect(() => digestProductFunctionPreparedCoreV1(invariant)).not.toThrow();
    expect(digestProductFunctionPreparedCoreV1(invariant)).toEqual(INVALID);
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("digestProductFunctionPreparedCoreV1");
    expect(SOURCE).toContain("prologue-product-function-prepared-core-v1");
    expect(SOURCE).toContain("prologue-product-function-prepared-fingerprint-v1");
    expect(SOURCE).toContain("65536");
    expect(SOURCE).toContain("FUNCTION_PREPARE_INPUT_INVALID");
    expect(SOURCE).toContain("encodeCanonicalExactRefV1");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("adapters/");
  });
});
