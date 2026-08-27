import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compilePrepareEffectInputV1 } from "../../../src/agent/core/domain/prepare-effect-input.js";
import { computeEffectCanonicalInputHashV1 } from "../../../src/kernel/effect-identity.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-effect-input";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-006";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/prepare-effect-input.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/prepare-effect-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-object",
  "legal-expires-at",
  "extra-key",
  "snapshot-hash-forbidden",
  "identity-forbidden",
]);

function expectedValue(input: Record<string, unknown>) {
  const hashed = computeEffectCanonicalInputHashV1({
    schemaVersion: 1,
    canonicalInput: input.canonicalInput,
  });
  if (hashed.status !== "ok") throw new Error("hash");
  return {
    schemaVersion: 1 as const,
    sessionRef: input.sessionRef,
    operationRef: input.operationRef,
    capability: input.capability,
    implementationRef: input.implementationRef,
    effectClass: input.effectClass,
    permissionSnapshotRef: input.permissionSnapshotRef,
    idempotencyKey: input.idempotencyKey,
    inputHash: hashed.value.inputHash,
    ...("expiresAt" in input ? { expiresAt: input.expiresAt } : {}),
  };
}

describe("WO-ITEM-10-003-B compilePrepareEffectInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-006");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-effect-input");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compilePrepareEffectInputV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: expectedValue(row.input),
    });
  });

  it("unsafe input, hyphen class, and request fingerprint stay invalid", () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    expect(compilePrepareEffectInputV1({
      ...legal,
      canonicalInput: Number.NaN,
    })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
    expect(compilePrepareEffectInputV1({
      ...legal,
      effectClass: "safe-read",
    })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
    expect(compilePrepareEffectInputV1({
      ...legal,
      requestFingerprint: "x",
    })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
  });

  it("source consumes 002-A and stays off identity/request", () => {
    expect(SOURCE).toContain("compilePrepareEffectInputV1");
    expect(SOURCE).toContain("computeEffectCanonicalInputHashV1");
    expect(SOURCE).toContain("requireExactRef");
    expect(SOURCE).not.toContain("prologue-effect-identity-v1");
    expect(SOURCE).not.toContain("prologue-effect-request-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });
});
