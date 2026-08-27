import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentHandleCoreV1 } from "../../../src/subagent/core/domain/handle-core.js";
import { validateWorkerLeaseReceiptCoreV1 } from "../../../src/subagent/core/domain/lease-receipt.js";
import { classifyWorkerLeaseStateV1 } from "../../../src/subagent/core/domain/lease-state.js";
import { validateSubagentSnapshotCursorV1 } from "../../../src/subagent/core/domain/snapshot-cursor.js";

type Expected = Readonly<{
  status: "ok" | "error";
  leaseId?: string;
  childId?: string;
  workerId?: string;
  fence?: number;
  expiresAt?: string;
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
  fixtureId: "FX-ITEM-17-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/lease-receipt.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/lease-receipt.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-ms",
  "missing-fence",
  "missing-state",
  "wrong-kind",
  "extra-root",
  "extra-usage",
] as const;

const LEGAL_STATE = Object.freeze({ state: "active" });

const LEGAL_LEASE = Object.freeze({
  leaseRef: Object.freeze({ kind: "worker-lease", id: "lease.1", revision: 1 }),
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  workerRef: Object.freeze({ kind: "worker", id: "w.1", revision: 1 }),
  fence: 0,
  expiresAt: "exp.1",
  state: "active",
  replayed: false,
});

const LEGAL_HANDLE = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  childSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  state: "running",
  replayed: false,
});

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

const LEGAL_CURSOR = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  revision: 1,
  state: "running",
  childSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  childOperationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  parentLink: LEGAL_LINK,
  budget: LEGAL_BUDGET,
  pendingRef: Object.freeze({ kind: "pending", id: "pend.1", revision: 1 }),
  eventCursor: "cursor.1",
});

describe("FX-ITEM-17-034 Worker lease receipt core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateWorkerLeaseReceiptCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.leaseRef)).toBe(true);
    expect(Object.isFrozen(result.value.childRef)).toBe(true);
    expect(Object.isFrozen(result.value.workerRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "leaseRef",
      "childRef",
      "workerRef",
      "fence",
      "expiresAt",
      "state",
      "replayed",
    ]);
    expect(result.value.leaseRef).toEqual({
      kind: "worker-lease",
      id: row.expected.leaseId,
      revision: 1,
    });
    expect(result.value.childRef).toEqual({
      kind: "subagent-run",
      id: row.expected.childId,
      revision: 1,
    });
    expect(result.value.workerRef).toEqual({
      kind: "worker",
      id: row.expected.workerId,
      revision: 1,
    });
    expect(result.value.fence).toBe(row.expected.fence);
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.replayed).toBe(row.expected.replayed);
    expect(Object.prototype.hasOwnProperty.call(result.value, "leaseMs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
  });

  it("001-A one-key, HANDLE five-key and CURSOR ten-key envelopes are independently illegal here", () => {
    expect(classifyWorkerLeaseStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateSubagentHandleCoreV1(LEGAL_HANDLE).status).toBe("ok");
    expect(validateSubagentSnapshotCursorV1(LEGAL_CURSOR).status).toBe("ok");
    expect(validateWorkerLeaseReceiptCoreV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWorkerLeaseReceiptCoreV1(LEGAL_HANDLE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWorkerLeaseReceiptCoreV1(LEGAL_CURSOR)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifyWorkerLeaseStateV1(LEGAL_LEASE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateWorkerLeaseReceiptCoreV1(LEGAL_LEASE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.leaseRef.id).toBe("lease.1");
    expect(result.value.fence).toBe(0);
    expect(result.value.state).toBe("active");
    expect(result.value.replayed).toBe(false);
  });

  it("fence=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateWorkerLeaseReceiptCoreV1({
        ...LEGAL_LEASE,
        fence: -0,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("fence=1 is ok", () => {
    const result = validateWorkerLeaseReceiptCoreV1({
      ...LEGAL_LEASE,
      fence: 1,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.fence).toBe(1);
  });

  it("replayed=true is ok", () => {
    const result = validateWorkerLeaseReceiptCoreV1({
      ...LEGAL_LEASE,
      replayed: true,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.replayed).toBe(true);
  });

  it("source calls 001-A and does not call HANDLE/CURSOR/HOLD/QUOTA/SNAP or invent lease codes", () => {
    expect(SOURCE).toContain("classifyWorkerLeaseStateV1");
    expect(SOURCE).not.toContain("validateSubagentHandleCoreV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotCursorV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotHoldV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotQuotaV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotCoreV1");
    expect(SOURCE).not.toContain("SUBAGENT_LEASE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
