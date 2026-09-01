import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySubagentResultOutcomeV1 } from "../../../src/subagent/core/domain/result-outcome.js";
import { validateSubagentResultEnvelopeCoreV1 } from "../../../src/subagent/core/domain/result-envelope.js";

type Expected = Readonly<{
  status: "ok" | "error";
  schemaVersion?: 1;
  childId?: string;
  assignmentId?: string;
  outcome?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/result-envelope.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/result-envelope.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-usage",
  "extra-refs",
  "missing-child",
  "missing-outcome",
  "wrong-kind",
  "extra-root",
  "string-version",
] as const;

const LEGAL_OUTCOME = Object.freeze({ outcome: "completed" });

const LEGAL_RESULT = Object.freeze({
  schemaVersion: 1,
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  outcome: "completed",
});

describe("FX-ITEM-17-025 Subagent result envelope core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentResultEnvelopeCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.childRef)).toBe(true);
    expect(Object.isFrozen(result.value.assignmentRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "childRef",
      "assignmentRef",
      "outcome",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.childRef).toEqual({
      kind: "subagent-run",
      id: row.expected.childId,
      revision: 1,
    });
    expect(result.value.assignmentRef).toEqual({
      kind: "task-assignment",
      id: row.expected.assignmentId,
      revision: 1,
    });
    expect(result.value.outcome).toBe(row.expected.outcome);
    expect(Object.prototype.hasOwnProperty.call(result.value, "evidenceRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "usage")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "summary")).toBe(false);
  });

  it("001-F one-key envelope is independently illegal here", () => {
    expect(classifySubagentResultOutcomeV1(LEGAL_OUTCOME).status).toBe("ok");
    expect(validateSubagentResultEnvelopeCoreV1(LEGAL_OUTCOME)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifySubagentResultOutcomeV1(LEGAL_RESULT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentResultEnvelopeCoreV1(LEGAL_RESULT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.childRef.id).toBe("child.1");
    expect(result.value.outcome).toBe("completed");
  });

  it("childRef.revision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentResultEnvelopeCoreV1({
        ...LEGAL_RESULT,
        childRef: { kind: "subagent-run", id: "child.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source calls 001-F and does not call SPAWN/CHAR or invent result codes", () => {
    expect(SOURCE).toContain("classifySubagentResultOutcomeV1");
    expect(SOURCE).not.toContain("prepareSubagentSpawnV1");
    expect(SOURCE).not.toContain("validateSubagentSpawnCharacterV1");
    expect(SOURCE).not.toContain("validateParentLinkV1");
    expect(SOURCE).not.toContain("SUBAGENT_RESULT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
