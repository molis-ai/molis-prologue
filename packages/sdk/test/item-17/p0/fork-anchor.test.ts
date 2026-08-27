import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSessionForkCommandAnchorV1 } from "../../../src/subagent/core/domain/fork-anchor.js";
import { validateSessionForkCommandCoreV1 } from "../../../src/subagent/core/domain/fork-core.js";
import { validateInterventionIntentCoreV1 } from "../../../src/subagent/core/domain/intervene-intent.js";
import { validateWaitInputTargetsV1 } from "../../../src/subagent/core/domain/wait-targets.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sessionId?: string;
  contextInheritance?: string;
  idempotencyKey?: string;
  anchorId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-050";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/fork-anchor.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/fork-anchor.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-all",
  "missing-anchor",
  "missing-inherit",
  "wrong-kind",
  "extra-root",
  "unknown-inherit",
] as const;

const LEGAL_FORK = Object.freeze({
  sourceSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  contextInheritance: "none",
  idempotencyKey: "key.1",
});

const LEGAL_WAIT = Object.freeze({
  targets: Object.freeze([Object.freeze({ kind: "session", id: "sess.1", revision: 1 })]),
});

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "intervention-intent", id: "ii.1", revision: 1 }),
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  expectedRevision: 1,
  anchorEventRef: Object.freeze({ kind: "event", id: "ev.1", revision: 1 }),
  permissionImpact: "none",
  expiresAt: "exp.1",
});

const LEGAL_ANCHOR_REF = Object.freeze({
  kind: "event" as const,
  id: "ev.1",
  revision: 1,
});

const LEGAL_ANCHOR = Object.freeze({
  ...LEGAL_FORK,
  anchorEventRef: LEGAL_ANCHOR_REF,
});

describe("FX-ITEM-17-050 Session fork anchorEventRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-050");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSessionForkCommandAnchorV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_ANCHOR_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_FORK_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_WAIT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.anchorEventRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "sourceSessionRef",
      "contextInheritance",
      "idempotencyKey",
      "anchorEventRef",
    ]);
    expect(result.value.sourceSessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.contextInheritance).toBe("none");
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(result.value.anchorEventRef).toEqual({
      kind: "event",
      id: row.expected.anchorId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "all")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "anchored")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "wait")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("FORK three-key, WAIT one-key and INTENT six-key envelopes are independently illegal here", () => {
    expect(validateSessionForkCommandCoreV1(LEGAL_FORK).status).toBe("ok");
    expect(validateWaitInputTargetsV1(LEGAL_WAIT).status).toBe("ok");
    expect(validateInterventionIntentCoreV1(LEGAL_INTENT).status).toBe("ok");
    expect(validateSessionForkCommandAnchorV1(LEGAL_FORK)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSessionForkCommandAnchorV1(LEGAL_WAIT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSessionForkCommandAnchorV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSessionForkCommandCoreV1(LEGAL_ANCHOR)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSessionForkCommandAnchorV1(LEGAL_ANCHOR);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.anchorEventRef).toEqual(LEGAL_ANCHOR_REF);
    expect(result.value.contextInheritance).toBe("none");
  });

  it("anchored inherit, extra wait/anchored, and revision=-0 are illegal; revision=2 is ok", () => {
    expect(
      validateSessionForkCommandAnchorV1({
        ...LEGAL_ANCHOR,
        contextInheritance: "anchored",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
    expect(
      validateSessionForkCommandAnchorV1({
        ...LEGAL_ANCHOR,
        wait: true,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
    expect(
      validateSessionForkCommandAnchorV1({
        ...LEGAL_ANCHOR,
        anchored: true,
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
    expect(
      validateSessionForkCommandAnchorV1({
        ...LEGAL_ANCHOR,
        anchorEventRef: { kind: "event", id: "ev.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
    const bumped = validateSessionForkCommandAnchorV1({
      ...LEGAL_ANCHOR,
      anchorEventRef: { kind: "event", id: "ev.1", revision: 2 },
    });
    expect(bumped.status).toBe("ok");
    if (bumped.status !== "ok") throw new Error("expected ok");
    expect(bumped.value.anchorEventRef.revision).toBe(2);
  });

  it("source extracts FORK and does not invent anchor codes", () => {
    expect(SOURCE).toContain("validateSessionForkCommandCoreV1");
    expect(SOURCE).not.toContain("validateWaitInputTargetsV1");
    expect(SOURCE).not.toContain("validateInterventionIntentCoreV1");
    expect(SOURCE).not.toContain("classifyInterventionPermissionImpactV1");
    expect(SOURCE).not.toContain("validateInterventionPrepareCoreV1");
    expect(SOURCE).not.toContain("validateInterventionReceiptCoreV1");
    expect(SOURCE).not.toContain("validateSubagentControlReceiptCoreV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("SUBAGENT_ANCHOR_INVALID");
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
