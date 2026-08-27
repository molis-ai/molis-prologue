import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentHandleCoreV1 } from "../../../src/subagent/core/domain/handle-core.js";
import { validateWorkerClaimV1 } from "../../../src/subagent/core/domain/lease-claim.js";
import { validateWorkerLeaseReceiptCoreV1 } from "../../../src/subagent/core/domain/lease-receipt.js";
import { validateWorkerReleaseChildV1 } from "../../../src/subagent/core/domain/lease-release-child.js";
import { validateWorkerReleaseCommandV1 } from "../../../src/subagent/core/domain/lease-release.js";
import { validateWorkerRenewCommandV1 } from "../../../src/subagent/core/domain/lease-renew.js";
import { classifyWorkerLeaseStateV1 } from "../../../src/subagent/core/domain/lease-state.js";
import { validateSubagentMutationV1 } from "../../../src/subagent/core/domain/mutation-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  childId?: string;
  expectedRevision?: number;
  from?: string;
  to?: string;
  reasonCode?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-039";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/mutation-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/mutation-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-ms",
  "missing-from",
  "missing-to",
  "wrong-kind",
  "extra-root",
  "unknown-from",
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

const LEGAL_CLAIM = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  expectedRevision: 1,
  workerRef: Object.freeze({ kind: "worker", id: "w.1", revision: 1 }),
  leaseMs: 1000,
  idempotencyKey: "key.1",
});

const LEGAL_SHIFT = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  expectedRevision: 1,
  from: "running",
  to: "paused",
  reasonCode: "r.1",
});

describe("FX-ITEM-17-039 Subagent mutation envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-039");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentMutationV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.childRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "childRef",
      "expectedRevision",
      "from",
      "to",
      "reasonCode",
    ]);
    expect(result.value.childRef).toEqual({
      kind: "subagent-run",
      id: row.expected.childId,
      revision: 1,
    });
    expect(result.value.expectedRevision).toBe(row.expected.expectedRevision);
    expect(result.value.from).toBe(row.expected.from);
    expect(result.value.to).toBe(row.expected.to);
    expect(result.value.reasonCode).toBe(row.expected.reasonCode);
    expect(Object.prototype.hasOwnProperty.call(result.value, "leaseMs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "replayed")).toBe(false);
  });

  it("CLAIM five-key, HANDLE five-key and CHILD four-key envelopes are independently illegal here", () => {
    expect(validateWorkerClaimV1(LEGAL_CLAIM).status).toBe("ok");
    expect(validateSubagentHandleCoreV1(LEGAL_HANDLE).status).toBe("ok");
    expect(validateWorkerReleaseChildV1(LEGAL_CHILD).status).toBe("ok");
    expect(validateWorkerReleaseCommandV1(LEGAL_RELEASE).status).toBe("ok");
    expect(validateWorkerRenewCommandV1(LEGAL_RENEW).status).toBe("ok");
    expect(validateWorkerLeaseReceiptCoreV1(LEGAL_LEASE).status).toBe("ok");
    expect(classifyWorkerLeaseStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateSubagentMutationV1(LEGAL_CLAIM)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentMutationV1(LEGAL_HANDLE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentMutationV1(LEGAL_CHILD)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWorkerClaimV1(LEGAL_SHIFT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentMutationV1(LEGAL_SHIFT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.childRef.id).toBe("child.1");
    expect(result.value.expectedRevision).toBe(1);
    expect(result.value.from).toBe("running");
    expect(result.value.to).toBe("paused");
    expect(result.value.reasonCode).toBe("r.1");
  });

  it("expectedRevision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentMutationV1({
        ...LEGAL_SHIFT,
        expectedRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("expectedRevision=2 and from=queued to=queued are ok", () => {
    const revised = validateSubagentMutationV1({
      ...LEGAL_SHIFT,
      expectedRevision: 2,
    });
    expect(revised.status).toBe("ok");
    if (revised.status !== "ok") throw new Error("expected ok");
    expect(revised.value.expectedRevision).toBe(2);
    const same = validateSubagentMutationV1({
      ...LEGAL_SHIFT,
      from: "queued",
      to: "queued",
    });
    expect(same.status).toBe("ok");
    if (same.status !== "ok") throw new Error("expected ok");
    expect(same.value.from).toBe("queued");
    expect(same.value.to).toBe("queued");
  });

  it("to=active is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentMutationV1({
        ...LEGAL_SHIFT,
        to: "active",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source does not call CLAIM/HANDLE/CHILD/RELEASE/RENEW/LEASE/001-A/CURSOR or invent shift codes", () => {
    expect(SOURCE).not.toContain("validateWorkerClaimV1");
    expect(SOURCE).not.toContain("validateSubagentHandleCoreV1");
    expect(SOURCE).not.toContain("validateWorkerReleaseChildV1");
    expect(SOURCE).not.toContain("validateWorkerReleaseCommandV1");
    expect(SOURCE).not.toContain("validateWorkerRenewCommandV1");
    expect(SOURCE).not.toContain("validateWorkerLeaseReceiptCoreV1");
    expect(SOURCE).not.toContain("classifyWorkerLeaseStateV1");
    expect(SOURCE).not.toContain("validateSubagentSnapshotCursorV1");
    expect(SOURCE).not.toContain("SUBAGENT_SHIFT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_CLAIM_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_HANDLE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
