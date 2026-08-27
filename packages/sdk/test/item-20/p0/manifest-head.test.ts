import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillManifestHeadV1 } from "../../../src/skill/core/domain/manifest-head.js";

type Expected = Readonly<{
  status: "ok" | "error";
  id?: string;
  version?: string;
  description?: string;
  kind?: "INLINE" | "FORK" | "finite";
  idempotency?: "none" | "caller_key" | "pure";
  stepCount?: number;
  userInvocable?: boolean;
  autoInvocable?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-035";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/manifest-head.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/manifest-head.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-timeout",
  "extra-secrets",
  "missing-id",
  "extra-root",
  "bad-schema",
  "missing-trigger",
  "extra-description",
] as const;

const LEGAL_IDENTITY = Object.freeze({
  schemaVersion: "1",
  id: "skill.read",
  version: "1.0.0",
  description: "Read files",
});

describe("FX-ITEM-20-035 SkillManifest head envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-035");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillManifestHeadV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.execution)).toBe(true);
    expect(Object.isFrozen(result.value.trigger)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "id",
      "version",
      "description",
      "execution",
      "idempotency",
      "trigger",
    ]);
    expect(result.value.schemaVersion).toBe("1");
    expect(result.value.id).toBe(row.expected.id);
    expect(result.value.version).toBe(row.expected.version);
    expect(result.value.description).toBe(row.expected.description);
    expect(result.value.idempotency).toBe(row.expected.idempotency);
    expect(result.value.trigger.userInvocable).toBe(row.expected.userInvocable);
    expect(result.value.trigger.autoInvocable).toBe(row.expected.autoInvocable);
    expect(result.value.execution.kind).toBe(row.expected.kind);
    if (result.value.execution.kind === "finite") {
      expect("stepCount" in result.value.execution).toBe(false);
      expect(Object.isFrozen(result.value.execution.steps)).toBe(true);
      expect(result.value.execution.steps).toHaveLength(row.expected.stepCount ?? 0);
    }
  });

  it("dummy steps, cycle, and too-many pass BODY errors through", () => {
    expect(
      validateSkillManifestHeadV1({
        ...LEGAL_IDENTITY,
        execution: {
          kind: "finite",
          limits: { totalSteps: 1, modelCalls: 0, capabilityCalls: 0 },
          steps: [{}],
        },
        idempotency: "none",
        trigger: { userInvocable: true, autoInvocable: false },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillManifestHeadV1({
        ...LEGAL_IDENTITY,
        execution: {
          kind: "finite",
          limits: { totalSteps: 2, modelCalls: 0, capabilityCalls: 0 },
          steps: [
            {
              id: "step.1",
              capabilityRef: { kind: "tool", id: "tool.read", revision: 1 },
              dependsOn: ["step.2"],
              inputBindings: [
                {
                  from: { kind: "args" },
                  sourcePointer: "/args/0",
                  targetPointer: "/input/query",
                },
              ],
              outputContractRef: { kind: "app-contract", id: "contract.output", revision: 1 },
              onError: "stop",
              deadlineMs: 1000,
            },
            {
              id: "step.2",
              capabilityRef: { kind: "tool", id: "tool.read", revision: 1 },
              dependsOn: ["step.1"],
              inputBindings: [
                {
                  from: { kind: "args" },
                  sourcePointer: "/args/0",
                  targetPointer: "/input/query",
                },
              ],
              outputContractRef: { kind: "app-contract", id: "contract.output", revision: 1 },
              onError: "stop",
              deadlineMs: 1000,
            },
          ],
        },
        idempotency: "none",
        trigger: { userInvocable: true, autoInvocable: false },
      }),
    ).toEqual({ status: "error", code: "SKILL_DAG_CYCLE" });
    expect(
      validateSkillManifestHeadV1({
        ...LEGAL_IDENTITY,
        execution: {
          kind: "finite",
          limits: { totalSteps: 65, modelCalls: 0, capabilityCalls: 0 },
          steps: [],
        },
        idempotency: "pure",
        trigger: { userInvocable: true, autoInvocable: false },
      }),
    ).toEqual({ status: "error", code: "SKILL_LIMIT_EXCEEDED" });
  });

  it("source calls ID and BODY and does not wrap CORE/TRIGGER/REQ", () => {
    expect(SOURCE).toContain("validateSkillManifestIdentityV1");
    expect(SOURCE).toContain("validateSkillManifestBodyV1");
    expect(SOURCE).not.toContain("validateSkillManifestCoreV1");
    expect(SOURCE).not.toContain("validateSkillTriggerV1");
    expect(SOURCE).not.toContain("validateSkillSecretRequirementV1");
    expect(SOURCE).not.toContain("validateSkillExecutionV1");
    expect(SOURCE).not.toContain("classifySkillIdempotencyV1");
    expect(SOURCE).not.toContain("SKILL_HEAD_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
