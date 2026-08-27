import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentControlReceiptCoreV1 } from "../../../src/subagent/core/domain/control-receipt.js";
import { validateSubagentHandleCoreV1 } from "../../../src/subagent/core/domain/handle-core.js";
import { validateInterventionPrepareCoreV1 } from "../../../src/subagent/core/domain/intervene-core.js";
import { validateInterventionIntentCoreV1 } from "../../../src/subagent/core/domain/intervene-intent.js";
import { validateInterventionReceiptCoreV1 } from "../../../src/subagent/core/domain/intervene-receipt.js";
import { classifyInterventionPermissionImpactV1 } from "../../../src/subagent/core/domain/permission-impact.js";
import { validateWorkerClaimV1 } from "../../../src/subagent/core/domain/lease-claim.js";
import { validateSubagentMutationV1 } from "../../../src/subagent/core/domain/mutation-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  childId?: string;
  expectedRevision?: number;
  anchorId?: string;
  permissionImpact?: string;
  expiresAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-043";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/intervene-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/intervene-intent.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-key",
  "missing-impact",
  "missing-expires",
  "wrong-kind",
  "extra-root",
  "unknown-impact",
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

describe("FX-ITEM-17-043 Intervention intent core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-043");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateInterventionIntentCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.childRef)).toBe(true);
    expect(Object.isFrozen(result.value.anchorEventRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "childRef",
      "expectedRevision",
      "anchorEventRef",
      "permissionImpact",
      "expiresAt",
    ]);
    expect(result.value.ref).toEqual({
      kind: "intervention-intent",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.childRef).toEqual({
      kind: "subagent-run",
      id: row.expected.childId,
      revision: 1,
    });
    expect(result.value.expectedRevision).toBe(row.expected.expectedRevision);
    expect(result.value.anchorEventRef).toEqual({
      kind: "event",
      id: row.expected.anchorId,
      revision: 1,
    });
    expect(result.value.permissionImpact).toBe(row.expected.permissionImpact);
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "actionFingerprint")).toBe(false);
  });

  it("001-D one-key, INTERVENE four-key and RECEIPT six-key envelopes are independently illegal here", () => {
    expect(classifyInterventionPermissionImpactV1(LEGAL_IMPACT).status).toBe("ok");
    expect(validateInterventionPrepareCoreV1(LEGAL_INTERVENE).status).toBe("ok");
    expect(validateInterventionReceiptCoreV1(LEGAL_RECEIPT).status).toBe("ok");
    expect(validateSubagentControlReceiptCoreV1(LEGAL_CONTROL).status).toBe("ok");
    expect(validateSubagentMutationV1(LEGAL_SHIFT).status).toBe("ok");
    expect(validateSubagentHandleCoreV1(LEGAL_HANDLE).status).toBe("ok");
    expect(validateWorkerClaimV1(LEGAL_CLAIM).status).toBe("ok");
    expect(validateInterventionIntentCoreV1(LEGAL_IMPACT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateInterventionIntentCoreV1(LEGAL_INTERVENE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateInterventionIntentCoreV1(LEGAL_RECEIPT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifyInterventionPermissionImpactV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateInterventionPrepareCoreV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateInterventionReceiptCoreV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateInterventionIntentCoreV1(LEGAL_INTENT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("ii.1");
    expect(result.value.childRef.id).toBe("child.1");
    expect(result.value.expectedRevision).toBe(1);
    expect(result.value.anchorEventRef.id).toBe("ev.1");
    expect(result.value.permissionImpact).toBe("none");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("expectedRevision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateInterventionIntentCoreV1({
        ...LEGAL_INTENT,
        expectedRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("expectedRevision=2 and permissionImpact=narrowing are ok", () => {
    const revised = validateInterventionIntentCoreV1({
      ...LEGAL_INTENT,
      expectedRevision: 2,
    });
    expect(revised.status).toBe("ok");
    if (revised.status !== "ok") throw new Error("expected ok");
    expect(revised.value.expectedRevision).toBe(2);
    const narrowing = validateInterventionIntentCoreV1({
      ...LEGAL_INTENT,
      permissionImpact: "narrowing",
    });
    expect(narrowing.status).toBe("ok");
    if (narrowing.status !== "ok") throw new Error("expected ok");
    expect(narrowing.value.permissionImpact).toBe("narrowing");
  });

  it("source extracts 001-D and does not call INTERVENE/RECEIPT/CONTROL/SHIFT/HANDLE/CLAIM or invent intent codes", () => {
    expect(SOURCE).toContain("classifyInterventionPermissionImpactV1");
    expect(SOURCE).not.toContain("validateInterventionPrepareCoreV1");
    expect(SOURCE).not.toContain("validateInterventionReceiptCoreV1");
    expect(SOURCE).not.toContain("validateSubagentControlReceiptCoreV1");
    expect(SOURCE).not.toContain("validateSubagentMutationV1");
    expect(SOURCE).not.toContain("validateSubagentHandleCoreV1");
    expect(SOURCE).not.toContain("validateWorkerClaimV1");
    expect(SOURCE).not.toContain("SUBAGENT_INTENT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
