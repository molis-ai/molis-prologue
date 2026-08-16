import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { copyOperationRecordForDomain } from "../../src/session/domain/operation.js";
import { proposeProductFunctionPreparationFinalizeV1 } from "../../src/session/domain/preparation-finalize-proposal.js";

type Expected = Readonly<{
  status: "ok" | "error";
  operationRef?: Readonly<{ kind: string; id: string; revision: number }>;
  attemptRef?: Readonly<{ kind: string; id: string; revision: number }>;
  sessionRef?: Readonly<{ kind: string; id: string; revision: number }>;
  operationState?: string;
  attemptState?: string;
  attemptOrdinal?: number;
  preparationStage?: string;
  updatedAtMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-finalize-proposal";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-048";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-finalize-proposal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/preparation-finalize-proposal.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["legal-ready", "invalid-now", "extra-key"]);

describe("WO-ITEM-04-004-M proposeProductFunctionPreparationFinalizeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-048");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("preparation-finalize-proposal");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = proposeProductFunctionPreparationFinalizeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.operationRef).toEqual(row.expected.operationRef);
    expect(result.value.attemptRef).toEqual(row.expected.attemptRef);
    expect(result.value.sessionRef).toEqual(row.expected.sessionRef);
    expect(result.value.operationState).toBe(row.expected.operationState);
    expect(result.value.attemptState).toBe(row.expected.attemptState);
    expect(result.value.attemptOrdinal).toBe(row.expected.attemptOrdinal);
    expect(result.value.preparationStage).toBe("ready");
    expect(result.value.updatedAtMs).toBe(row.expected.updatedAtMs);
    expect(result.value.after.state).toBe("running");
    expect(result.value.after.attempts[0]?.state).toBe("prepared");
    expect(result.value.after.ref.revision).toBe(7);
    expect(result.value.after.attempts[0]?.revision).toBe(6);
    expect(copyOperationRecordForDomain(result.value.after)).toEqual(result.value.after);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("source does not expand transitions or import application", () => {
    expect(SOURCE).toContain("proposeProductFunctionPreparationFinalizeV1");
    expect(SOURCE).toContain("copyOperationRecordForDomain");
    expect(SOURCE).not.toContain("transitions.js");
    expect(SOURCE).not.toContain("preparation-stage-edge");
    expect(SOURCE).not.toContain("operation-service");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("function/domain");
  });
});
