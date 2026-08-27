import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillInvocationHandleChildV1 } from "../../../src/skill/core/domain/invocation-handle-child.js";
import { validateSkillInvocationHandleCoreV1 } from "../../../src/skill/core/domain/invocation-handle.js";
import { validateSkillInvocationHandleJoinV1 } from "../../../src/skill/core/domain/invocation-handle-join.js";
import { validateSkillInvocationHandleYieldV1 } from "../../../src/skill/core/domain/invocation-handle-yield.js";

type Expected = Readonly<{
  status: "ok" | "error";
  invocationId?: string;
  operationId?: string;
  state?: string;
  mode?: string;
  replayed?: boolean;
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
  fixtureId: "FX-ITEM-20-058";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-20/invocation-handle-join.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/invocation-handle-join.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-content",
  "missing-result",
  "missing-mode",
  "wrong-kind",
  "extra-root",
  "extra-child",
] as const;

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

const LEGAL_JOIN = Object.freeze({
  ...LEGAL_INVOKE,
  resultRef: LEGAL_RESULT_REF,
});

const LEGAL_YIELD = Object.freeze({
  ...LEGAL_CHILD,
  resultRef: LEGAL_RESULT_REF,
});

describe("FX-ITEM-20-058 SkillInvocationHandle INVOKE+resultRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-058");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillInvocationHandleJoinV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("SKILL_JOIN_INVALID");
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
      "resultRef",
    ]);
    expect(result.value.invocationRef.id).toBe(row.expected.invocationId);
    expect(result.value.operationRef.id).toBe(row.expected.operationId);
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.mode).toBe(row.expected.mode);
    expect(result.value.replayed).toBe(row.expected.replayed);
    expect(result.value.resultRef).toEqual({
      kind: "result-resource",
      id: row.expected.resultId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "childRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "timeoutMs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "content")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("INVOKE five-key, CHILD six-key and YIELD seven-key envelopes are independently illegal here", () => {
    expect(validateSkillInvocationHandleCoreV1(LEGAL_INVOKE).status).toBe("ok");
    expect(validateSkillInvocationHandleChildV1(LEGAL_CHILD).status).toBe("ok");
    expect(validateSkillInvocationHandleYieldV1(LEGAL_YIELD).status).toBe("ok");
    expect(validateSkillInvocationHandleJoinV1(LEGAL_INVOKE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleJoinV1(LEGAL_CHILD)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleJoinV1(LEGAL_YIELD)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillInvocationHandleCoreV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillInvocationHandleJoinV1(LEGAL_JOIN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.invocationRef.id).toBe("inv.1");
    expect(result.value.resultRef).toEqual(LEGAL_RESULT_REF);
    expect(result.value.replayed).toBe(false);
  });

  it("resultRef.revision=-0 is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillInvocationHandleJoinV1({
        ...LEGAL_JOIN,
        resultRef: { kind: "result-resource", id: "res.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source extracts INVOKE and does not invent join codes", () => {
    expect(SOURCE).toContain("validateSkillInvocationHandleCoreV1");
    expect(SOURCE).not.toContain("validateSkillInvocationHandleChildV1");
    expect(SOURCE).not.toContain("validateSkillInvocationHandleYieldV1");
    expect(SOURCE).not.toContain("classifySkillExecutionKindV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("SKILL_JOIN_INVALID");
    expect(SOURCE).not.toContain("SKILL_YIELD_INVALID");
    expect(SOURCE).not.toContain("SKILL_CHILD_INVALID");
    expect(SOURCE).not.toContain("SKILL_INVOCATION_INVALID");
    expect(SOURCE).not.toContain("SKILL_HANDLE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
