import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentResultEnvelopeEvidenceV1 } from "../../../src/subagent/core/domain/result-envelope-evidence.js";
import { validateSubagentResultEnvelopeResourcesV1 } from "../../../src/subagent/core/domain/result-envelope-resources.js";
import { validateSubagentResultEnvelopeSummaryV1 } from "../../../src/subagent/core/domain/result-envelope-summary.js";

type Expected = Readonly<{
  status: "ok" | "error";
  schemaVersion?: 1;
  childId?: string;
  assignmentId?: string;
  outcome?: string;
  summary?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-048";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-17/result-envelope-summary.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/result-envelope-summary.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-usage",
  "extra-structured",
  "missing-summary",
  "missing-resource",
  "nul-summary",
  "extra-root",
  "unknown-outcome",
] as const;

const LEGAL_EVIDENCE = Object.freeze({
  schemaVersion: 1,
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  outcome: "completed",
  evidenceRefs: Object.freeze([]),
});
const LEGAL_RESOURCES = Object.freeze({
  ...LEGAL_EVIDENCE,
  resourceRefs: Object.freeze([]),
});
const LEGAL_SUMMARY = Object.freeze({
  ...LEGAL_RESOURCES,
  summary: "",
});

describe("FX-ITEM-17-048 Subagent result envelope summary", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-048");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentResultEnvelopeSummaryV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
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
    expect(Object.isFrozen(result.value.evidenceRefs)).toBe(true);
    expect(Object.isFrozen(result.value.resourceRefs)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "childRef",
      "assignmentRef",
      "outcome",
      "evidenceRefs",
      "resourceRefs",
      "summary",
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
    expect(Object.prototype.hasOwnProperty.call(result.value, "usage")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "structuredResultRef")).toBe(false);
  });

  it("RESOURCES six-key, SUMMARY seven-key, and EVIDENCE five-key envelopes are independently illegal across domains", () => {
    expect(validateSubagentResultEnvelopeResourcesV1(LEGAL_RESOURCES).status).toBe("ok");
    expect(validateSubagentResultEnvelopeEvidenceV1(LEGAL_EVIDENCE).status).toBe("ok");
    expect(validateSubagentResultEnvelopeSummaryV1(LEGAL_RESOURCES)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultEnvelopeSummaryV1(LEGAL_EVIDENCE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultEnvelopeResourcesV1(LEGAL_SUMMARY)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentResultEnvelopeSummaryV1(LEGAL_SUMMARY);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.summary).toBe("");
  });

  it("schemaVersion string 1 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentResultEnvelopeSummaryV1({
        ...LEGAL_SUMMARY,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("8192-byte summary is legal and 8193 is illegal", () => {
    const max = "a".repeat(8192);
    const over = "a".repeat(8193);
    const ok = validateSubagentResultEnvelopeSummaryV1({
      ...LEGAL_RESOURCES,
      summary: max,
    });
    expect(ok.status).toBe("ok");
    if (ok.status !== "ok") throw new Error("expected ok");
    expect(ok.value.summary).toBe(max);
    expect(
      validateSubagentResultEnvelopeSummaryV1({
        ...LEGAL_RESOURCES,
        summary: over,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source extracts RESOURCES and does not invent summary codes", () => {
    expect(SOURCE).toContain("validateSubagentResultEnvelopeResourcesV1");
    expect(SOURCE).not.toContain("validateSubagentResultEnvelopeEvidenceV1");
    expect(SOURCE).not.toContain("validateSubagentResultEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateSubagentResultCommitCoreV1");
    expect(SOURCE).not.toContain("classifySubagentResultOutcomeV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("SUBAGENT_SUMMARY_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_RESOURCES_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("memory/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
