import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { verifyProductFunctionPrepareFreezeEntriesV1 } from "../../src/function/core/domain/prepare-freeze-entries.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-freeze-entries";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-06-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-06/prepare-freeze-entries.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-freeze-entries.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  functionRef: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 2 }),
  functionFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  inputContractRef: Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 }),
  inputContractFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  outputContractRef: Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 }),
  outputContractFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
  functionEntries: Object.freeze([
    Object.freeze({
      ref: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 2 }),
      expectedFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
    }),
  ]),
  contractEntries: Object.freeze([
    Object.freeze({
      ref: Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 }),
      expectedFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
    }),
    Object.freeze({
      ref: Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 }),
      expectedFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
    }),
  ]),
});

describe("WO-ITEM-06-005-C verifyProductFunctionPrepareFreezeEntriesV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-06-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is ADMIN_INPUT_INVALID", () => {
    const result = verifyProductFunctionPrepareFreezeEntriesV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "ADMIN_INPUT_INVALID" });
  });

  it("accepts claimed 1+2 entries that match the 005-A plan", () => {
    const result = verifyProductFunctionPrepareFreezeEntriesV1(LEGAL);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.functionResources).toEqual(LEGAL.functionEntries);
    expect(result.value.contractResources).toEqual(LEGAL.contractEntries);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.functionResources)).toBe(true);
    expect(Object.isFrozen(result.value.contractResources)).toBe(true);
  });

  it("rejects a fingerprint mismatch", () => {
    const result = verifyProductFunctionPrepareFreezeEntriesV1({
      ...LEGAL,
      functionEntries: [
        {
          ref: LEGAL.functionRef,
          expectedFingerprint: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
        },
      ],
    });
    expect(result).toEqual({ status: "error", code: "ADMIN_INPUT_INVALID" });
  });

  it("source consumes 005-A and does not open freeze-service", () => {
    expect(SOURCE).toContain("verifyProductFunctionPrepareFreezeEntriesV1");
    expect(SOURCE).toContain("compileProductFunctionPrepareFreezePlanV1");
    expect(SOURCE).toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("freeze-service");
    expect(SOURCE).not.toContain("createAdminFreezeService");
    expect(SOURCE).not.toContain("FrozenResourceReceipt");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
