import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPrepareDeadlineV1 } from "../../src/function/core/domain/prepare-deadline.js";

type Expected = Readonly<{
  status: "ok" | "error";
  operationDeadlineDigest?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-deadline";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-deadline.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-deadline.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-deadline", "invalid-started", "extra-key"]);

const LEGAL = Object.freeze({
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  startedAtMonotonicMs: 1000,
  expiresAtMonotonicMs: 31000,
  clockFingerprint: "clock-1",
});

describe("WO-ITEM-05-007-D digestProductFunctionPrepareDeadlineV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-deadline");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = digestProductFunctionPrepareDeadlineV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { operationDeadlineDigest: row.expected.operationDeadlineDigest },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["operationDeadlineDigest"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, inverted deadline, negative zero, and forbidden fingerprint extra-key", () => {
    expect(digestProductFunctionPrepareDeadlineV1({})).toEqual({
      status: "error",
      code: "FUNCTION_PREPARE_INPUT_INVALID",
    });
    expect(
      digestProductFunctionPrepareDeadlineV1({
        ...LEGAL,
        startedAtMonotonicMs: 31000,
        expiresAtMonotonicMs: 1000,
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(
      digestProductFunctionPrepareDeadlineV1({
        ...LEGAL,
        startedAtMonotonicMs: -0,
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(
      digestProductFunctionPrepareDeadlineV1({
        ...LEGAL,
        fingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("digestProductFunctionPrepareDeadlineV1");
    expect(SOURCE).toContain("prologue-product-function-operation-deadline-v1");
    expect(SOURCE).toContain("FUNCTION_PREPARE_INPUT_INVALID");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("prepare-key.ts");
    expect(SOURCE).not.toContain("prepare-command.ts");
    expect(SOURCE).not.toContain("prepare-subkey.ts");
    expect(SOURCE).not.toContain("clock.ts");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHash");
  });
});
