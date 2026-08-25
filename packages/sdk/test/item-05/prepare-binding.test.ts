import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparationBindingV1 } from "../../src/function/core/domain/prepare-binding.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL = Object.freeze({
  prepareCommandFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  preparedFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  preparedCoreBytes: new Uint8Array([1, 2, 3, 4]),
});

describe("WO-ITEM-05-007-L digestProductFunctionPreparationBindingV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID", () => {
    const result = digestProductFunctionPreparationBindingV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("legal digest is stable and does not return core bytes", () => {
    const first = digestProductFunctionPreparationBindingV1(LEGAL);
    const second = digestProductFunctionPreparationBindingV1(LEGAL);
    expect(first.status).toBe("ok");
    expect(first).toEqual(second);
    if (first.status !== "ok") return;
    expect(Object.keys(first)).toEqual(["status", "value"]);
    expect(Object.keys(first.value)).toEqual(["bindingDigest"]);
    expect(first.value.bindingDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.value)).toBe(true);
    expect(first).not.toHaveProperty("preparedCoreBytes");
  });

  it("accepts core bytes of exactly 65536 and rejects 65537", () => {
    const atLimit = digestProductFunctionPreparationBindingV1({
      ...LEGAL,
      preparedCoreBytes: new Uint8Array(65536),
    });
    expect(atLimit.status).toBe("ok");
    const over = digestProductFunctionPreparationBindingV1({
      ...LEGAL,
      preparedCoreBytes: new Uint8Array(65537),
    });
    expect(over).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("rejects missing field and invalid digest", () => {
    expect(digestProductFunctionPreparationBindingV1({})).toEqual({
      status: "error",
      code: "FUNCTION_PREPARE_INPUT_INVALID",
    });
    expect(
      digestProductFunctionPreparationBindingV1({
        ...LEGAL,
        prepareCommandFingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("digestProductFunctionPreparationBindingV1");
    expect(SOURCE).toContain("prologue-product-function-preparation-binding-v1");
    expect(SOURCE).toContain("product_function_v1");
    expect(SOURCE).toContain("65536");
    expect(SOURCE).toContain("FUNCTION_PREPARE_INPUT_INVALID");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("digestProductFunctionPreparedCoreV1");
  });
});
