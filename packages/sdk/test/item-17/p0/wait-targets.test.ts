import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSessionForkCommandCoreV1 } from "../../../src/subagent/core/domain/fork-core.js";
import { validateInterventionIntentCoreV1 } from "../../../src/subagent/core/domain/intervene-intent.js";
import { classifyWaitTargetStateV1 } from "../../../src/subagent/core/domain/wait-target-state.js";
import { validateWaitInputTargetsV1 } from "../../../src/subagent/core/domain/wait-targets.js";

type Expected = Readonly<{
  status: "ok" | "error";
  ids?: readonly string[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-045";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/wait-targets.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/wait-targets.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-timeout",
  "missing-targets",
  "empty-targets",
  "wrong-kind",
  "extra-root",
  "duplicate-id",
] as const;

const LEGAL_STATE = Object.freeze({ state: "running" });

const LEGAL_FORK = Object.freeze({
  sourceSessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  contextInheritance: "none",
  idempotencyKey: "key.1",
});

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "intervention-intent", id: "ii.1", revision: 1 }),
  childRef: Object.freeze({ kind: "subagent-run", id: "child.1", revision: 1 }),
  expectedRevision: 1,
  anchorEventRef: Object.freeze({ kind: "event", id: "ev.1", revision: 1 }),
  permissionImpact: "none",
  expiresAt: "exp.1",
});

const LEGAL_WAIT = Object.freeze({
  targets: Object.freeze([
    Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  ]),
});

function eightTargets(): { targets: readonly { kind: string; id: string; revision: number }[] } {
  return {
    targets: Array.from({ length: 8 }, (_, index) => ({
      kind: "session",
      id: `sess.${index + 1}`,
      revision: 1,
    })),
  };
}

describe("FX-ITEM-17-045 WaitInput targets envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-045");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateWaitInputTargetsV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.targets)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["targets"]);
    expect(result.value.targets.map((item) => item.id)).toEqual(row.expected.ids);
    expect(result.value.targets[0]).toEqual({
      kind: "session",
      id: row.expected.ids?.[0],
      revision: 1,
    });
    expect(Object.isFrozen(result.value.targets[0])).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result.value, "timeoutMs")).toBe(false);
  });

  it("001-B one-key, FORK three-key and INTENT six-key envelopes are independently illegal here", () => {
    expect(classifyWaitTargetStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateSessionForkCommandCoreV1(LEGAL_FORK).status).toBe("ok");
    expect(validateInterventionIntentCoreV1(LEGAL_INTENT).status).toBe("ok");
    expect(validateWaitInputTargetsV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWaitInputTargetsV1(LEGAL_FORK)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateWaitInputTargetsV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifyWaitTargetStateV1(LEGAL_WAIT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSessionForkCommandCoreV1(LEGAL_WAIT)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateWaitInputTargetsV1(LEGAL_WAIT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.targets[0]?.id).toBe("sess.1");
  });

  it("member revision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateWaitInputTargetsV1({
        targets: [{ kind: "session", id: "sess.1", revision: -0 }],
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("length=8 is ok and length=9 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    const eight = validateWaitInputTargetsV1(eightTargets());
    expect(eight.status).toBe("ok");
    if (eight.status !== "ok") throw new Error("expected ok");
    expect(eight.value.targets).toHaveLength(8);
    const nine = {
      targets: [
        ...eightTargets().targets,
        { kind: "session", id: "sess.9", revision: 1 },
      ],
    };
    expect(validateWaitInputTargetsV1(nine)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
  });

  it("source does not call FORK/001-B/INTENT or invent wait codes", () => {
    expect(SOURCE).not.toContain("classifyWaitTargetStateV1");
    expect(SOURCE).not.toContain("validateSessionForkCommandCoreV1");
    expect(SOURCE).not.toContain("validateInterventionIntentCoreV1");
    expect(SOURCE).not.toContain("SUBAGENT_WAIT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
