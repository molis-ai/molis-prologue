import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { assemblePreparedEffectRecordV1 } from "../../../src/agent/core/domain/prepare-effect-record.js";
import { compilePrepareEffectInputV1 } from "../../../src/agent/core/domain/prepare-effect-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-effect-record";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-007";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/prepare-effect-record.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/prepare-effect-record.ts", import.meta.url),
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
  const compiled = compilePrepareEffectInputV1(input.prepare);
  if (compiled.status !== "ok") throw new Error("compile");
  return {
    schemaVersion: 1 as const,
    ref: input.effectRef,
    sessionRef: compiled.value.sessionRef,
    operationRef: compiled.value.operationRef,
    capability: compiled.value.capability,
    implementationRef: compiled.value.implementationRef,
    effectClass: compiled.value.effectClass,
    state: "prepared" as const,
    inputHash: compiled.value.inputHash,
    permissionSnapshotRef: compiled.value.permissionSnapshotRef,
    ...(compiled.value.expiresAt !== undefined ? { expiresAt: compiled.value.expiresAt } : {}),
  };
}

describe("WO-ITEM-10-003-C assemblePreparedEffectRecordV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-007");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-effect-record");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = assemblePreparedEffectRecordV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: expectedValue(row.input),
    });
    if (result.status === "ok") {
      expect(result.value).not.toHaveProperty("idempotencyKey");
      expect(result.value).not.toHaveProperty("canonicalInput");
    }
  });

  it("revision 2, hyphen class, and fence extra-key stay invalid", () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    expect(assemblePreparedEffectRecordV1({
      ...legal,
      effectRef: { kind: "effect", id: "effect-1", revision: 2 },
    })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
    expect(assemblePreparedEffectRecordV1({
      schemaVersion: 1,
      prepare: {
        ...(legal.prepare as Record<string, unknown>),
        effectClass: "safe-read",
      },
      effectRef: legal.effectRef,
    })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
    expect(assemblePreparedEffectRecordV1({
      ...legal,
      fence: "x",
    })).toEqual({
      status: "error",
      code: "EFFECT_INVALID",
    });
  });

  it("source consumes 003-B and 10-001 decode and stays off identity", () => {
    expect(SOURCE).toContain("assemblePreparedEffectRecordV1");
    expect(SOURCE).toContain("compilePrepareEffectInputV1");
    expect(SOURCE).toContain("decodeEffectRecordV1");
    expect(SOURCE).not.toContain("prologue-effect-identity-v1");
    expect(SOURCE).not.toContain("prologue-effect-request-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });
});
