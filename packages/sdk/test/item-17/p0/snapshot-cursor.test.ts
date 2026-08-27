import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentSnapshotCursorV1 } from "../../../src/subagent/core/domain/snapshot-cursor.js";
import { validateSubagentSnapshotHoldV1 } from "../../../src/subagent/core/domain/snapshot-hold.js";
import { validateSubagentSnapshotQuotaV1 } from "../../../src/subagent/core/domain/snapshot-quota.js";

type Expected = Readonly<{
  status: "ok" | "error";
  childId?: string;
  sessionId?: string;
  operationId?: string;
  parentSessionId?: string;
  revision?: number;
  state?: string;
  maxTurns?: number;
  pendingId?: string;
  eventCursor?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/snapshot-cursor.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/snapshot-cursor.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-usage",
  "missing-cursor",
  "missing-pending",
  "extra-root",
  "empty-cursor",
  "extra-replay",
] as const;

const LEGAL_BUDGET = Object.freeze({
  maxTurns: 1,
  maxModelTokens: 1,
  maxToolCalls: 1,
  maxDurationMs: 1,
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

const LEGAL_QUOTA = Object.freeze({
  ...LEGAL_TIE,
  budget: LEGAL_BUDGET,
});

const LEGAL_HOLD = Object.freeze({
  ...LEGAL_QUOTA,
  pendingRef: Object.freeze({ kind: "pending", id: "pend.1", revision: 1 }),
});

const LEGAL_CURSOR = Object.freeze({
  ...LEGAL_HOLD,
  eventCursor: "cursor.1",
});

describe("FX-ITEM-17-033 Subagent snapshot eventCursor envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentSnapshotCursorV1(row.input);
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
    expect(Object.isFrozen(result.value.budget)).toBe(true);
    expect(Object.isFrozen(result.value.pendingRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "revision",
      "state",
      "childSessionRef",
      "childOperationRef",
      "parentLink",
      "budget",
      "pendingRef",
      "eventCursor",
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
    expect(result.value.budget.maxTurns).toBe(row.expected.maxTurns);
    expect(result.value.pendingRef).toEqual({
      kind: "pending",
      id: row.expected.pendingId,
      revision: 1,
    });
    expect(result.value.eventCursor).toBe(row.expected.eventCursor);
    expect(Object.prototype.hasOwnProperty.call(result.value, "reservedUsage")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
  });

  it("HOLD nine-key and QUOTA eight-key envelopes are independently illegal here", () => {
    expect(validateSubagentSnapshotHoldV1(LEGAL_HOLD).status).toBe("ok");
    expect(validateSubagentSnapshotQuotaV1(LEGAL_QUOTA).status).toBe("ok");
    expect(validateSubagentSnapshotCursorV1(LEGAL_HOLD)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSnapshotCursorV1(LEGAL_QUOTA)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSnapshotHoldV1(LEGAL_CURSOR)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentSnapshotCursorV1(LEGAL_CURSOR);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("child.1");
    expect(result.value.eventCursor).toBe("cursor.1");
    expect(result.value.schemaVersion).toBe(1);
  });

  it("eventCursor with NUL is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentSnapshotCursorV1({
        ...LEGAL_CURSOR,
        eventCursor: "cur\0sor",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source calls HOLD and does not call QUOTA/TIE/SNAP/BUDGET/HANDLE/SPAWN or invent cursor codes", () => {
    expect(SOURCE).toContain("validateSubagentSnapshotHoldV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotQuotaV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotTieV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateParentLinkV1");
    expect(SOURCE).not.toContain("validateSubagentBudgetV1");
    expect(SOURCE).not.toContain("validateSubagentHandleCoreV1");
    expect(SOURCE).not.toContain("prepareSubagentSpawnV1");
    expect(SOURCE).not.toContain("SUBAGENT_CURSOR_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_HOLD_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
