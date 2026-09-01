import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { assembleProductFunctionPreparationBindingDigestV1 } from "../../src/function/core/domain/prepare-binding-assemble.js";
import { digestProductFunctionPreparationBindingV1 } from "../../src/function/core/domain/prepare-binding.js";
import { encodeProductFunctionPreparedCoreV1 } from "../../src/function/core/domain/prepare-core.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding-assemble";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-048";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding-assemble.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding-assemble.ts", import.meta.url),
  "utf8",
);
const COMMAND = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const LEGAL_CORE = Object.freeze({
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

describe("WO-ITEM-05-007-L2 assembleProductFunctionPreparationBindingDigestV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-048");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID", () => {
    const result = assembleProductFunctionPreparationBindingDigestV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("rejects illegal command fingerprint before assembling", () => {
    const result = assembleProductFunctionPreparationBindingDigestV1({
      ...LEGAL_CORE,
      prepareCommandFingerprint: "sha256:00",
    });
    expect(result).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("matches 007-K2 fingerprint and 007-L digest", () => {
    const encoded = encodeProductFunctionPreparedCoreV1(LEGAL_CORE);
    expect(encoded.status).toBe("ok");
    if (encoded.status !== "ok") return;
    const assembled = assembleProductFunctionPreparationBindingDigestV1({
      ...LEGAL_CORE,
      prepareCommandFingerprint: COMMAND,
    });
    expect(assembled.status).toBe("ok");
    if (assembled.status !== "ok") return;
    expect(assembled.value.preparedFingerprint).toBe(encoded.value.preparedFingerprint);
    expect(assembled.value.preparedCoreBytes).toEqual(encoded.value.preparedCoreBytes);
    const bound = digestProductFunctionPreparationBindingV1({
      prepareCommandFingerprint: COMMAND,
      preparedFingerprint: assembled.value.preparedFingerprint,
      preparedCoreBytes: assembled.value.preparedCoreBytes,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(assembled.value.bindingDigest).toBe(bound.value.bindingDigest);
    expect(Object.keys(assembled.value)).toEqual([
      "preparedCoreBytes",
      "preparedFingerprint",
      "bindingDigest",
    ]);
    expect(Object.isFrozen(assembled)).toBe(true);
    expect(Object.isFrozen(assembled.value)).toBe(true);
  });

  it("source stays a pure domain assemble", () => {
    expect(SOURCE).toContain("assembleProductFunctionPreparationBindingDigestV1");
    expect(SOURCE).toContain("encodeProductFunctionPreparedCoreV1");
    expect(SOURCE).toContain("digestProductFunctionPreparationBindingV1");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("createOperationApplicationService");
  });
});
