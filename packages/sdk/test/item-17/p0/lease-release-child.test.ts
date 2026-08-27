import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentHandleCoreV1 } from "../../../src/subagent/core/domain/handle-core.js";
import { validateWorkerLeaseReceiptCoreV1 } from "../../../src/subagent/core/domain/lease-receipt.js";
import { validateWorkerReleaseChildV1 } from "../../../src/subagent/core/domain/lease-release-child.js";
import { validateWorkerReleaseCommandV1 } from "../../../src/subagent/core/domain/lease-release.js";
import { validateWorkerRenewCommandV1 } from "../../../src/subagent/core/domain/lease-renew.js";
import { classifyWorkerLeaseStateV1 } from "../../../src/subagent/core/domain/lease-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  leaseId?: string;
  fence?: number;
  idempotencyKey?: string;
  terminalChildRevision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-037";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/lease-release-child.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/lease-release-child.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-ms",
  "missing-term",
  "missing-fence",
  "wrong-kind",
  "extra-root",
  "extra-state",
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

const LEGAL_RENEW = Object.freeze({
  leaseRef: Object.freeze({ kind: "worker-lease", id: "lease.1", revision: 1 }),
  fence: 0,
  leaseMs: 1000,
  idempotencyKey: "key.1",
});

const LEGAL_RELEASE = Object.freeze({
  leaseRef: Object.freeze({ kind: "worker-lease", id: "lease.1", revision: 1 }),
  fence: 0,
  idempotencyKey: "key.1",
});

const LEGAL_CHILD = Object.freeze({
  ...LEGAL_RELEASE,
  terminalChildRevision: 1,
});

describe("FX-ITEM-17-037 Worker release terminalChildRevision envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-037");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateWorkerReleaseChildV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.leaseRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "leaseRef",
      "fence",
      "idempotencyKey",
      "terminalChildRevision",
    ]);
    expect(result.value.leaseRef).toEqual({
      kind: "worker-lease",
      id: row.expected.leaseId,
      revision: 1,
    });
    expect(result.value.fence).toBe(row.expected.fence);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(result.value.terminalChildRevision).toBe(row.expected.terminalChildRevision);
    expect(Object.prototype.hasOwnProperty.call(result.value, "leaseMs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
  });

  it("RELEASE three-key, RENEW four-key, LEASE seven-key and 001-A one-key envelopes are independently illegal here", () => {
    expect(validateWorkerReleaseCommandV1(LEGAL_RELEASE).status).toBe("ok");
    expect(validateWorkerRenewCommandV1(LEGAL_RENEW).status).toBe("ok");
    expect(validateWorkerLeaseReceiptCoreV1(LEGAL_LEASE).status).toBe("ok");
    expect(classifyWorkerLeaseStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateSubagentHandleCoreV1(LEGAL_HANDLE).status).toBe("ok");
    expect(validateWorkerReleaseChildV1(LEGAL_RELEASE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWorkerReleaseChildV1(LEGAL_RENEW)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWorkerReleaseChildV1(LEGAL_LEASE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWorkerReleaseChildV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWorkerReleaseCommandV1(LEGAL_CHILD)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateWorkerReleaseChildV1(LEGAL_CHILD);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.leaseRef.id).toBe("lease.1");
    expect(result.value.fence).toBe(0);
    expect(result.value.idempotencyKey).toBe("key.1");
    expect(result.value.terminalChildRevision).toBe(1);
  });

  it("terminalChildRevision=-0 and terminalChildRevision=0 are SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateWorkerReleaseChildV1({
        ...LEGAL_CHILD,
        terminalChildRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
    expect(
      validateWorkerReleaseChildV1({
        ...LEGAL_CHILD,
        terminalChildRevision: 0,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("terminalChildRevision=2 is ok", () => {
    const revised = validateWorkerReleaseChildV1({
      ...LEGAL_CHILD,
      terminalChildRevision: 2,
    });
    expect(revised.status).toBe("ok");
    if (revised.status !== "ok") throw new Error("expected ok");
    expect(revised.value.terminalChildRevision).toBe(2);
  });

  it("source calls RELEASE and does not call RENEW/LEASE/001-A/HANDLE/CURSOR or invent child codes", () => {
    expect(SOURCE).toContain("validateWorkerReleaseCommandV1");
    expect(SOURCE).not.toContain("validateWorkerRenewCommandV1");
    expect(SOURCE).not.toContain("validateWorkerLeaseReceiptCoreV1");
    expect(SOURCE).not.toContain("classifyWorkerLeaseStateV1");
    expect(SOURCE).not.toContain("validateSubagentHandleCoreV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotCursorV1");
    expect(SOURCE).not.toContain("SUBAGENT_CHILD_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_RELEASE_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_RENEW_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
