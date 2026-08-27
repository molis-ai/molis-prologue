import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentResultCommitCoreV1 } from "../../../src/subagent/core/domain/result-commit.js";
import { validateSubagentResultEnvelopeCoreV1 } from "../../../src/subagent/core/domain/result-envelope.js";
import { validateSubagentResultEnvelopeEvidenceV1 } from "../../../src/subagent/core/domain/result-envelope-evidence.js";
import { classifySubagentResultOutcomeV1 } from "../../../src/subagent/core/domain/result-outcome.js";

type Expected = Readonly<{
  status: "ok" | "error";
  schemaVersion?: 1;
  childId?: string;
  assignmentId?: string;
  outcome?: string;
  evidenceCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-046";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-17/result-envelope-evidence.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/result-envelope-evidence.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-usage",
  "extra-resource",
  "missing-evidence",
  "missing-outcome",
  "too-many",
  "extra-root",
  "unknown-outcome",
] as const;

const LEGAL_OUTCOME = Object.freeze({ outcome: "completed" });
const LEGAL_RESULT = Object.freeze({
  schemaVersion: 1,
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  outcome: "completed",
});
const LEGAL_EVIDENCE = Object.freeze({
  ...LEGAL_RESULT,
  evidenceRefs: Object.freeze([]),
});
const LEGAL_COMMIT = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  expectedRevision: 1,
  envelope: LEGAL_RESULT,
});
const EVIDENCE_REF = Object.freeze({ kind: "evidence", id: "ev.1", revision: 1 });

describe("FX-ITEM-17-046 Subagent result envelope evidenceRefs", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-046");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentResultEnvelopeEvidenceV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_EVIDENCE_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_RESULT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.evidenceRefs)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "childRef",
      "assignmentRef",
      "outcome",
      "evidenceRefs",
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
    expect(result.value.evidenceRefs).toHaveLength(row.expected.evidenceCount ?? 0);
    expect(Object.prototype.hasOwnProperty.call(result.value, "resourceRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "usage")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "summary")).toBe(false);
  });

  it("RESULT four-key, EVIDENCE five-key, 001-F, and COMMIT envelopes are independently illegal across domains", () => {
    expect(validateSubagentResultEnvelopeCoreV1(LEGAL_RESULT).status).toBe("ok");
    expect(classifySubagentResultOutcomeV1(LEGAL_OUTCOME).status).toBe("ok");
    expect(validateSubagentResultCommitCoreV1(LEGAL_COMMIT).status).toBe("ok");
    expect(validateSubagentResultEnvelopeEvidenceV1(LEGAL_RESULT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultEnvelopeEvidenceV1(LEGAL_OUTCOME)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultEnvelopeEvidenceV1(LEGAL_COMMIT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultEnvelopeCoreV1(LEGAL_EVIDENCE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentResultEnvelopeEvidenceV1(LEGAL_EVIDENCE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.evidenceRefs).toEqual([]);
  });

  it("64 evidence refs are legal and duplicate ids are legal", () => {
    const refs64 = Array.from({ length: 64 }, (_, index) =>
      Object.freeze({ kind: "evidence", id: `ev.${index}`, revision: 1 }),
    );
    const full = validateSubagentResultEnvelopeEvidenceV1({
      ...LEGAL_RESULT,
      evidenceRefs: refs64,
    });
    expect(full.status).toBe("ok");
    if (full.status !== "ok") throw new Error("expected ok");
    expect(full.value.evidenceRefs).toHaveLength(64);
    const dup = validateSubagentResultEnvelopeEvidenceV1({
      ...LEGAL_RESULT,
      evidenceRefs: [EVIDENCE_REF, EVIDENCE_REF],
    });
    expect(dup.status).toBe("ok");
    if (dup.status !== "ok") throw new Error("expected ok");
    expect(dup.value.evidenceRefs).toHaveLength(2);
  });

  it("schemaVersion string 1 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentResultEnvelopeEvidenceV1({
        ...LEGAL_EVIDENCE,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source extracts RESULT and does not invent evidence codes", () => {
    expect(SOURCE).toContain("validateSubagentResultEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateSubagentResultCommitCoreV1");
    expect(SOURCE).not.toContain("classifySubagentResultOutcomeV1");
    expect(SOURCE).not.toContain("validateWaitInputTargetsV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("SUBAGENT_EVIDENCE_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_RESULT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("memory/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
