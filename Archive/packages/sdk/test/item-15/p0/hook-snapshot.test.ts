import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHookDefinitionP0V1 } from "../../../src/hooks/core/domain/hook-definition.js";
import { validateHookSnapshotCoreV1 } from "../../../src/hooks/core/domain/hook-snapshot.js";
import { classifyHookRegistrationStateV1 } from "../../../src/hooks/core/domain/registration-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  sequence?: number;
  definitionId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-snapshot.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-snapshot.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-timeout",
  "missing-state",
  "missing-definition",
  "wrong-kind",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_DEF = Object.freeze({
  id: "hook.pre-tool",
  version: "1.0.0",
  priority: 10,
  events: Object.freeze(["PreToolUse"]),
  handler: Object.freeze({ kind: "callback", callbackId: "cb.1" }),
  retrySafety: "pure",
});

const LEGAL_STATE = Object.freeze({ state: "active" });

const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "hook", id: "hook.1", revision: 1 }),
  state: "active",
  revision: 1,
  definition: LEGAL_DEF,
  registrationSequence: 0,
});

describe("FX-ITEM-15-022 HookSnapshot core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookSnapshotCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.definition)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "revision",
      "definition",
      "registrationSequence",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "hook",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.registrationSequence).toBe(row.expected.sequence);
    expect(result.value.definition.id).toBe(row.expected.definitionId);
    expect(Object.prototype.hasOwnProperty.call(result.value, "definitionFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "timeoutMs")).toBe(false);
  });

  it("001-F one-key and DEF six-key envelopes are independently illegal here", () => {
    expect(classifyHookRegistrationStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateHookDefinitionP0V1(LEGAL_DEF).status).toBe("ok");
    expect(validateHookSnapshotCoreV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookSnapshotCoreV1(LEGAL_DEF)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(classifyHookRegistrationStateV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookDefinitionP0V1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    const result = validateHookSnapshotCoreV1(LEGAL_SNAP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("hook.1");
    expect(result.value.registrationSequence).toBe(0);
    expect(result.value.definition.id).toBe("hook.pre-tool");
  });

  it("revision=-0 and registrationSequence=-0 are HOOK_OUTPUT_INVALID", () => {
    expect(
      validateHookSnapshotCoreV1({
        ...LEGAL_SNAP,
        revision: -0,
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
    expect(
      validateHookSnapshotCoreV1({
        ...LEGAL_SNAP,
        registrationSequence: -0,
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("revision=2 with ref.revision=1 is ok and schemaVersion string 1 is HOOK_OUTPUT_INVALID", () => {
    const unequal = validateHookSnapshotCoreV1({
      ...LEGAL_SNAP,
      revision: 2,
    });
    expect(unequal.status).toBe("ok");
    if (unequal.status !== "ok") throw new Error("expected ok");
    expect(unequal.value.revision).toBe(2);
    expect(unequal.value.ref.revision).toBe(1);
    expect(
      validateHookSnapshotCoreV1({
        ...LEGAL_SNAP,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("nested definition P1 event is HOOK_EVENT_UNSUPPORTED", () => {
    expect(
      validateHookSnapshotCoreV1({
        ...LEGAL_SNAP,
        definition: {
          ...LEGAL_DEF,
          events: ["UserPromptSubmit"],
        },
      }),
    ).toEqual({ status: "error", code: "HOOK_EVENT_UNSUPPORTED" });
  });

  it("source extracts 001-F and DEF and does not invent snapshot codes", () => {
    expect(SOURCE).toContain("classifyHookRegistrationStateV1");
    expect(SOURCE).toContain("validateHookDefinitionP0V1");
    expect(SOURCE).not.toContain("orderHooksV1");
    expect(SOURCE).not.toContain("HOOK_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
