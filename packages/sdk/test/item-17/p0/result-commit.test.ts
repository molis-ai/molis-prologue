import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentResultCommitCoreV1 } from "../../../src/subagent/core/domain/result-commit.js";
import { validateSubagentResultEnvelopeCoreV1 } from "../../../src/subagent/core/domain/result-envelope.js";

type Expected = Readonly<{
  status: "ok" | "error";
  childId?: string;
  expectedRevision?: number;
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
  fixtureId: "FX-ITEM-17-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/result-commit.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/result-commit.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fingerprint",
  "extra-usage",
  "missing-child",
  "missing-envelope",
  "wrong-kind",
  "extra-root",
  "zero-revision",
] as const;

const LEGAL_RESULT = Object.freeze({
  schemaVersion: 1,
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  outcome: "completed",
});

const LEGAL_COMMIT = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  expectedRevision: 1,
  envelope: LEGAL_RESULT,
});

describe("FX-ITEM-17-026 Subagent result commit envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentResultCommitCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.childRef)).toBe(true);
    expect(Object.isFrozen(result.value.envelope)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["childRef", "expectedRevision", "envelope"]);
    expect(result.value.childRef).toEqual({
      kind: "subagent-run",
      id: row.expected.childId,
      revision: 1,
    });
    expect(result.value.expectedRevision).toBe(row.expected.expectedRevision);
    expect(result.value.envelope.outcome).toBe(row.expected.outcome);
    expect(Object.keys(result.value.envelope)).toEqual([
      "schemaVersion",
      "childRef",
      "assignmentRef",
      "outcome",
    ]);
    expect(Object.prototype.hasOwnProperty.call(result.value, "envelopeFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "usage")).toBe(false);
  });

  it("RESULT four-key envelope is independently illegal here", () => {
    expect(validateSubagentResultEnvelopeCoreV1(LEGAL_RESULT).status).toBe("ok");
    expect(validateSubagentResultCommitCoreV1(LEGAL_RESULT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultEnvelopeCoreV1(LEGAL_COMMIT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentResultCommitCoreV1(LEGAL_COMMIT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.childRef.id).toBe("child.1");
    expect(result.value.envelope.outcome).toBe("completed");
  });

  it("expectedRevision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentResultCommitCoreV1({
        ...LEGAL_COMMIT,
        expectedRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source calls RESULT and does not call 001-F/SPAWN/CHAR or invent commit codes", () => {
    expect(SOURCE).toContain("validateSubagentResultEnvelopeCoreV1");
    expect(SOURCE).not.toContain("classifySubagentResultOutcomeV1");
    expect(SOURCE).not.toContain("prepareSubagentSpawnV1");
    expect(SOURCE).not.toContain("validateSubagentSpawnCharacterV1");
    expect(SOURCE).not.toContain("validateParentLinkV1");
    expect(SOURCE).not.toContain("SUBAGENT_COMMIT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_RESULT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
