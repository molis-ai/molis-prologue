import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSessionForkCommandCoreV1 } from "../../../src/subagent/core/domain/fork-core.js";
import { validateInterventionPrepareCoreV1 } from "../../../src/subagent/core/domain/intervene-core.js";
import { validateInterventionIntentCoreV1 } from "../../../src/subagent/core/domain/intervene-intent.js";
import { validateInterventionReceiptCoreV1 } from "../../../src/subagent/core/domain/intervene-receipt.js";
import { classifyInterventionPermissionImpactV1 } from "../../../src/subagent/core/domain/permission-impact.js";
import { validateSubagentControlReceiptCoreV1 } from "../../../src/subagent/core/domain/control-receipt.js";
import { validateSubagentHandleCoreV1 } from "../../../src/subagent/core/domain/handle-core.js";
import { validateWorkerClaimV1 } from "../../../src/subagent/core/domain/lease-claim.js";
import { validateSubagentMutationV1 } from "../../../src/subagent/core/domain/mutation-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sessionId?: string;
  contextInheritance?: string;
  idempotencyKey?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-044";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/fork-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/fork-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-anchor",
  "missing-inherit",
  "missing-key",
  "wrong-kind",
  "extra-root",
  "unknown-inherit",
] as const;

const LEGAL_IMPACT = Object.freeze({ permissionImpact: "none" });

const LEGAL_HANDLE = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  childSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  state: "running",
  replayed: false,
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

const LEGAL_CONTROL = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  previousState: "running",
  state: "paused",
  revision: 1,
  replayed: false,
});

const LEGAL_INTERVENE = Object.freeze({
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  anchorEventRef: Object.freeze({ kind: "event", id: "ev.1", revision: 1 }),
  expectedRevision: 1,
  idempotencyKey: "key.1",
});

const LEGAL_RECEIPT = Object.freeze({
  ref: Object.freeze({ kind: "intervention-receipt", id: "ir.1", revision: 1 }),
  intentRef: Object.freeze({ kind: "intervention-intent", id: "ii.1", revision: 1 }),
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  revision: 1,
  state: "paused",
  replayed: false,
});

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "intervention-intent", id: "ii.1", revision: 1 }),
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  expectedRevision: 1,
  anchorEventRef: Object.freeze({ kind: "event", id: "ev.1", revision: 1 }),
  permissionImpact: "none",
  expiresAt: "exp.1",
});

const LEGAL_FORK = Object.freeze({
  sourceSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  contextInheritance: "none",
  idempotencyKey: "key.1",
});

describe("FX-ITEM-17-044 Session fork core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-044");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSessionForkCommandCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.sourceSessionRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "sourceSessionRef",
      "contextInheritance",
      "idempotencyKey",
    ]);
    expect(result.value.sourceSessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.contextInheritance).toBe(row.expected.contextInheritance);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(Object.prototype.hasOwnProperty.call(result.value, "anchorEventRef")).toBe(false);
  });

  it("INTENT six-key, INTERVENE four-key and RECEIPT six-key envelopes are independently illegal here", () => {
    expect(validateInterventionIntentCoreV1(LEGAL_INTENT).status).toBe("ok");
    expect(validateInterventionPrepareCoreV1(LEGAL_INTERVENE).status).toBe("ok");
    expect(validateInterventionReceiptCoreV1(LEGAL_RECEIPT).status).toBe("ok");
    expect(classifyInterventionPermissionImpactV1(LEGAL_IMPACT).status).toBe("ok");
    expect(validateSubagentControlReceiptCoreV1(LEGAL_CONTROL).status).toBe("ok");
    expect(validateSubagentMutationV1(LEGAL_SHIFT).status).toBe("ok");
    expect(validateSubagentHandleCoreV1(LEGAL_HANDLE).status).toBe("ok");
    expect(validateWorkerClaimV1(LEGAL_CLAIM).status).toBe("ok");
    expect(validateSessionForkCommandCoreV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSessionForkCommandCoreV1(LEGAL_INTERVENE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSessionForkCommandCoreV1(LEGAL_RECEIPT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateInterventionIntentCoreV1(LEGAL_FORK)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSessionForkCommandCoreV1(LEGAL_FORK);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.sourceSessionRef.id).toBe("sess.1");
    expect(result.value.contextInheritance).toBe("none");
    expect(result.value.idempotencyKey).toBe("key.1");
  });

  it("sourceSessionRef.revision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSessionForkCommandCoreV1({
        ...LEGAL_FORK,
        sourceSessionRef: { kind: "session", id: "sess.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("sourceSessionRef.revision=2 is ok and contextInheritance=anchored is illegal", () => {
    const revised = validateSessionForkCommandCoreV1({
      ...LEGAL_FORK,
      sourceSessionRef: { kind: "session", id: "sess.1", revision: 2 },
    });
    expect(revised.status).toBe("ok");
    if (revised.status !== "ok") throw new Error("expected ok");
    expect(revised.value.sourceSessionRef.revision).toBe(2);
    expect(
      validateSessionForkCommandCoreV1({
        ...LEGAL_FORK,
        contextInheritance: "anchored",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source does not call INTENT/001-D/INTERVENE/RECEIPT/CONTROL/SHIFT/HANDLE/CLAIM or invent fork codes", () => {
    expect(SOURCE).not.toContain("validateInterventionIntentCoreV1");
    expect(SOURCE).not.toContain("classifyInterventionPermissionImpactV1");
    expect(SOURCE).not.toContain("validateInterventionPrepareCoreV1");
    expect(SOURCE).not.toContain("validateInterventionReceiptCoreV1");
    expect(SOURCE).not.toContain("validateSubagentControlReceiptCoreV1");
    expect(SOURCE).not.toContain("validateSubagentMutationV1");
    expect(SOURCE).not.toContain("validateSubagentHandleCoreV1");
    expect(SOURCE).not.toContain("validateWorkerClaimV1");
    expect(SOURCE).not.toContain("SUBAGENT_FORK_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
