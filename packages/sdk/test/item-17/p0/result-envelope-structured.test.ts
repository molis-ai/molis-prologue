import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentResultEnvelopeResourcesV1 } from "../../../src/subagent/core/domain/result-envelope-resources.js";
import { validateSubagentResultEnvelopeStructuredV1 } from "../../../src/subagent/core/domain/result-envelope-structured.js";
import { validateSubagentResultEnvelopeSummaryV1 } from "../../../src/subagent/core/domain/result-envelope-summary.js";

type Expected = Readonly<{
  status: "ok" | "error";
  schemaVersion?: 1;
  childId?: string;
  assignmentId?: string;
  outcome?: string;
  summary?: string;
  structuredId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-049";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-17/result-envelope-structured.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/result-envelope-structured.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-usage",
  "extra-hash",
  "missing-structured",
  "missing-summary",
  "wrong-kind",
  "extra-root",
  "unknown-outcome",
] as const;

const LEGAL_RESOURCES = Object.freeze({
  schemaVersion: 1,
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  outcome: "completed",
  evidenceRefs: Object.freeze([]),
  resourceRefs: Object.freeze([]),
});
const LEGAL_SUMMARY = Object.freeze({
  ...LEGAL_RESOURCES,
  summary: "",
});
const LEGAL_STRUCT_REF = Object.freeze({
  kind: "result-resource" as const,
  id: "rr.1",
  revision: 1,
});
const LEGAL_STRUCT = Object.freeze({
  ...LEGAL_SUMMARY,
  structuredResultRef: LEGAL_STRUCT_REF,
});

describe("FX-ITEM-17-049 Subagent result envelope structuredResultRef", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-049");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentResultEnvelopeStructuredV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_STRUCT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_SUMMARY_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_RESOURCES_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_EVIDENCE_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_RESULT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.structuredResultRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "childRef",
      "assignmentRef",
      "outcome",
      "evidenceRefs",
      "resourceRefs",
      "summary",
      "structuredResultRef",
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
    expect(result.value.summary).toBe(row.expected.summary);
    expect(result.value.structuredResultRef).toEqual({
      kind: "result-resource",
      id: row.expected.structuredId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "usage")).toBe(false);
  });

  it("SUMMARY seven-key, STRUCT eight-key, and RESOURCES six-key envelopes are independently illegal across domains", () => {
    expect(validateSubagentResultEnvelopeSummaryV1(LEGAL_SUMMARY).status).toBe("ok");
    expect(validateSubagentResultEnvelopeResourcesV1(LEGAL_RESOURCES).status).toBe("ok");
    expect(validateSubagentResultEnvelopeStructuredV1(LEGAL_SUMMARY)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultEnvelopeStructuredV1(LEGAL_RESOURCES)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultEnvelopeSummaryV1(LEGAL_STRUCT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentResultEnvelopeStructuredV1(LEGAL_STRUCT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.structuredResultRef).toEqual(LEGAL_STRUCT_REF);
  });

  it("schemaVersion string 1 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentResultEnvelopeStructuredV1({
        ...LEGAL_STRUCT,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source extracts SUMMARY and does not invent structured codes", () => {
    expect(SOURCE).toContain("validateSubagentResultEnvelopeSummaryV1");
    expect(SOURCE).not.toContain("validateSubagentResultEnvelopeResourcesV1");
    expect(SOURCE).not.toContain("validateSubagentResultEnvelopeEvidenceV1");
    expect(SOURCE).not.toContain("validateSubagentResultEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateSubagentResultCommitCoreV1");
    expect(SOURCE).not.toContain("classifySubagentResultOutcomeV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("SUBAGENT_STRUCT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_SUMMARY_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("memory/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
