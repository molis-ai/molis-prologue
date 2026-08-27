import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateParentLinkV1 } from "../../../src/subagent/core/domain/parent-link.js";
import { validateSubagentHandleCoreV1 } from "../../../src/subagent/core/domain/handle-core.js";
import { validateSubagentSnapshotCoreV1 } from "../../../src/subagent/core/domain/snapshot-core.js";
import { validateSubagentSnapshotTieV1 } from "../../../src/subagent/core/domain/snapshot-tie.js";

type Expected = Readonly<{
  status: "ok" | "error";
  childId?: string;
  sessionId?: string;
  operationId?: string;
  parentSessionId?: string;
  revision?: number;
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/snapshot-tie.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/snapshot-tie.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-budget",
  "extra-hash",
  "missing-link",
  "missing-ref",
  "wrong-kind",
  "extra-root",
  "extra-cursor",
] as const;

const LEGAL_HANDLE = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  childSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  state: "running",
  replayed: false,
});

const LEGAL_LINK = Object.freeze({
  parentSessionRef: Object.freeze({ kind: "session", id: "s1", revision: 1 }),
  parentOperationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
});

const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  revision: 1,
  state: "running",
  childSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  childOperationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
});

const LEGAL_TIE = Object.freeze({
  ...LEGAL_SNAP,
  parentLink: LEGAL_LINK,
});

describe("FX-ITEM-17-030 Subagent snapshot parentLink envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-030");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentSnapshotTieV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.parentLink)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "revision",
      "state",
      "childSessionRef",
      "childOperationRef",
      "parentLink",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "subagent-run",
      id: row.expected.childId,
      revision: 1,
    });
    expect(result.value.childSessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.childOperationRef).toEqual({
      kind: "operation",
      id: row.expected.operationId,
      revision: 1,
    });
    expect(result.value.parentLink.parentSessionRef).toEqual({
      kind: "session",
      id: row.expected.parentSessionId,
      revision: 1,
    });
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.state).toBe(row.expected.state);
    expect(Object.prototype.hasOwnProperty.call(result.value, "budget")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "replayed")).toBe(false);
  });

  it("SNAP six-key, HANDLE five-key, and LINK three-key envelopes are independently illegal here", () => {
    expect(validateSubagentSnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(validateSubagentHandleCoreV1(LEGAL_HANDLE).status).toBe("ok");
    expect(validateParentLinkV1(LEGAL_LINK).status).toBe("ok");
    expect(validateSubagentSnapshotTieV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSnapshotTieV1(LEGAL_HANDLE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSnapshotTieV1(LEGAL_LINK)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSnapshotCoreV1(LEGAL_TIE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentSnapshotTieV1(LEGAL_TIE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("child.1");
    expect(result.value.parentLink.parentSessionRef.id).toBe("s1");
    expect(result.value.schemaVersion).toBe(1);
  });

  it("revision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentSnapshotTieV1({
        ...LEGAL_TIE,
        revision: -0,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source calls SNAP and LINK and does not call HANDLE/BUDGET/SPAWN or invent tie codes", () => {
    expect(SOURCE).toContain("validateSubagentSnapshotCoreV1");
    expect(SOURCE).toContain("validateParentLinkV1");
    expect(SOURCE).not.toContain("validateSubagentHandleCoreV1");
    expect(SOURCE).not.toContain("validateSubagentBudgetV1");
    expect(SOURCE).not.toContain("prepareSubagentSpawnV1");
    expect(SOURCE).not.toContain("SUBAGENT_TIE_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
