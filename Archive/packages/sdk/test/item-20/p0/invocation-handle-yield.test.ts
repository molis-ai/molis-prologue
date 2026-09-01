import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillExecutionKindV1 } from "../../../src/skill/core/domain/execution-kind.js";
import { classifySkillIntentStateV1 } from "../../../src/skill/core/domain/intent-state.js";
import { validateSkillIntentTurnV1 } from "../../../src/skill/core/domain/intent-turn.js";
import { validateSkillInvocationHandleChildV1 } from "../../../src/skill/core/domain/invocation-handle-child.js";
import { validateSkillInvocationHandleCoreV1 } from "../../../src/skill/core/domain/invocation-handle.js";
import { validateSkillInvocationHandleYieldV1 } from "../../../src/skill/core/domain/invocation-handle-yield.js";
import { validateSkillUpdatePackBlobV1 } from "../../../src/skill/core/domain/update-pack-blob.js";

type Expected = Readonly<{
  status: "ok" | "error";
  invocationId?: string;
  operationId?: string;
  state?: string;
  mode?: string;
  replayed?: boolean;
  childId?: string;
  resultId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-057";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-20/invocation-handle-yield.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/invocation-handle-yield.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-content",
  "missing-result",
  "missing-child",
  "wrong-kind",
  "extra-root",
  "extra-timeout",
] as const;

const LEGAL_KIND = Object.freeze({ kind: "INLINE" as const });

const LEGAL_HEAD = Object.freeze({
  schemaVersion: "1",
  id: "skill.read",
  version: "1.0.0",
  description: "Read files",
  execution: Object.freeze({
    kind: "INLINE",
    contentRef: Object.freeze({ kind: "result-resource", id: "res.skill.1", revision: 1 }),
  }),
  idempotency: "none",
  trigger: Object.freeze({ userInvocable: true, autoInvocable: false }),
});

const LEGAL_PATCH = Object.freeze({
  skillRef: Object.freeze({ kind: "skill", id: "skill.read", revision: 1 }),
  expectedRevision: 1,
  provenance: "local-pack",
  licenseId: "MIT",
  idempotencyKey: "upd.1",
  manifest: LEGAL_HEAD,
  contentRef: Object.freeze({ kind: "result-resource" as const, id: "res.1", revision: 1 }),
});

const LEGAL_TURN = Object.freeze({
  ref: Object.freeze({ kind: "skill-intent", id: "intent.1", revision: 1 }),
  skillRef: Object.freeze({ kind: "skill", id: "skill.1", revision: 1 }),
  expiresAt: "exp.1",
  runRef: Object.freeze({ kind: "agent-run", id: "run.1", revision: 1 }),
  turnRef: Object.freeze({ kind: "turn", id: "turn.1", revision: 1 }),
});

const LEGAL_INTENT_STATE = Object.freeze({ state: "prepared" });

const LEGAL_INVOKE = Object.freeze({
  invocationRef: Object.freeze({ kind: "skill-invocation" as const, id: "inv.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op.1", revision: 1 }),
  state: "prepared",
  mode: "INLINE",
  replayed: false,
});

const LEGAL_CHILD_REF = Object.freeze({
  kind: "subagent-run" as const,
  id: "child.1",
  revision: 1,
});

const LEGAL_CHILD = Object.freeze({
  ...LEGAL_INVOKE,
  childRef: LEGAL_CHILD_REF,
});

const LEGAL_RESULT_REF = Object.freeze({
  kind: "result-resource" as const,
  id: "res.1",
  revision: 1,
});

const LEGAL_YIELD = Object.freeze({
  ...LEGAL_CHILD,
  resultRef: LEGAL_RESULT_REF,
});

describe("FX-ITEM-20-057 SkillInvocationHandle resultRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-057");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillInvocationHandleYieldV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("SKILL_YIELD_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SKILL_CHILD_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SKILL_INVOCATION_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SKILL_HANDLE_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.resultRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "invocationRef",
      "operationRef",
      "state",
      "mode",
      "replayed",
      "childRef",
      "resultRef",
    ]);
    expect(result.value.invocationRef.id).toBe(row.expected.invocationId);
    expect(result.value.operationRef.id).toBe(row.expected.operationId);
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.mode).toBe(row.expected.mode);
    expect(result.value.replayed).toBe(row.expected.replayed);
    expect(result.value.childRef.id).toBe(row.expected.childId);
    expect(result.value.resultRef).toEqual({
      kind: "result-resource",
      id: row.expected.resultId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "timeoutMs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "argsHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "content")).toBe(false);
  });

  it("CHILD six-key, INVOKE five-key, PATCH seven-key, TURN five-key, 001-B and 001-H envelopes are independently illegal here", () => {
    expect(validateSkillInvocationHandleChildV1(LEGAL_CHILD).status).toBe("ok");
    expect(validateSkillInvocationHandleCoreV1(LEGAL_INVOKE).status).toBe("ok");
    expect(validateSkillUpdatePackBlobV1(LEGAL_PATCH).status).toBe("ok");
    expect(validateSkillIntentTurnV1(LEGAL_TURN).status).toBe("ok");
    expect(classifySkillExecutionKindV1(LEGAL_KIND).status).toBe("ok");
    expect(classifySkillIntentStateV1(LEGAL_INTENT_STATE).status).toBe("ok");
    expect(validateSkillInvocationHandleYieldV1(LEGAL_CHILD)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleYieldV1(LEGAL_INVOKE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleYieldV1(LEGAL_PATCH)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleYieldV1(LEGAL_TURN)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleYieldV1(LEGAL_KIND)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleYieldV1(LEGAL_INTENT_STATE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleChildV1(LEGAL_YIELD)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillInvocationHandleYieldV1(LEGAL_YIELD);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.resultRef).toEqual(LEGAL_RESULT_REF);
    expect(result.value.childRef).toEqual(LEGAL_CHILD_REF);
  });

  it("resultRef.revision=-0 is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillInvocationHandleYieldV1({
        ...LEGAL_YIELD,
        resultRef: { kind: "result-resource", id: "res.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source extracts CHILD and does not invent yield codes", () => {
    expect(SOURCE).toContain("validateSkillInvocationHandleChildV1");
    expect(SOURCE).not.toContain("validateSkillInvocationHandleCoreV1");
    expect(SOURCE).not.toContain("classifySkillExecutionKindV1");
    expect(SOURCE).not.toContain("classifySkillIntentStateV1");
    expect(SOURCE).not.toContain("validateSkillUpdatePackBlobV1");
    expect(SOURCE).not.toContain("validateSkillIntentTurnV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("SKILL_YIELD_INVALID");
    expect(SOURCE).not.toContain("SKILL_CHILD_INVALID");
    expect(SOURCE).not.toContain("SKILL_INVOCATION_INVALID");
    expect(SOURCE).not.toContain("SKILL_HANDLE_INVALID");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
