import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentHandleCoreV1 } from "../../../src/subagent/core/domain/handle-core.js";
import { validateSubagentResultCommitCoreV1 } from "../../../src/subagent/core/domain/result-commit.js";

type Expected = Readonly<{
  status: "ok" | "error";
  childId?: string;
  sessionId?: string;
  assignmentId?: string;
  state?: string;
  replayed?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/handle-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/handle-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-envelope",
  "extra-hash",
  "missing-child",
  "missing-state",
  "wrong-kind",
  "extra-root",
  "unknown-state",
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

const LEGAL_HANDLE = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  childSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  state: "running",
  replayed: false,
});

describe("FX-ITEM-17-027 Subagent handle core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentHandleCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.childRef)).toBe(true);
    expect(Object.isFrozen(result.value.childSessionRef)).toBe(true);
    expect(Object.isFrozen(result.value.assignmentRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "childRef",
      "childSessionRef",
      "assignmentRef",
      "state",
      "replayed",
    ]);
    expect(result.value.childRef).toEqual({
      kind: "subagent-run",
      id: row.expected.childId,
      revision: 1,
    });
    expect(result.value.childSessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.assignmentRef).toEqual({
      kind: "task-assignment",
      id: row.expected.assignmentId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.replayed).toBe(row.expected.replayed);
    expect(Object.prototype.hasOwnProperty.call(result.value, "envelope")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "budget")).toBe(false);
  });

  it("COMMIT three-key envelope is independently illegal here", () => {
    expect(validateSubagentResultCommitCoreV1(LEGAL_COMMIT).status).toBe("ok");
    expect(validateSubagentHandleCoreV1(LEGAL_COMMIT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentResultCommitCoreV1(LEGAL_HANDLE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentHandleCoreV1(LEGAL_HANDLE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.childRef.id).toBe("child.1");
    expect(result.value.state).toBe("running");
    expect(result.value.replayed).toBe(false);
  });

  it("childRef.revision=-0 and replayed=1 are SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentHandleCoreV1({
        ...LEGAL_HANDLE,
        childRef: { kind: "subagent-run", id: "child.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
    expect(
      validateSubagentHandleCoreV1({
        ...LEGAL_HANDLE,
        replayed: 1,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source does not call COMMIT/RESULT/SPAWN/CHAR or invent handle codes", () => {
    expect(SOURCE).not.toContain("validateSubagentResultCommitCoreV1");
    expect(SOURCE).not.toContain("validateSubagentResultEnvelopeCoreV1");
    expect(SOURCE).not.toContain("classifySubagentResultOutcomeV1");
    expect(SOURCE).not.toContain("prepareSubagentSpawnV1");
    expect(SOURCE).not.toContain("validateSubagentSpawnCharacterV1");
    expect(SOURCE).not.toContain("SUBAGENT_HANDLE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
