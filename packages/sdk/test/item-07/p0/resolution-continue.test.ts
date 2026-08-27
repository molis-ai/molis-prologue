import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createAgentContinueError,
  mergeContinueResolutionV1,
  type AgentContinueMergeResultV1,
} from "../../../src/agent/core/application/resolution-continue.js";

type Operation = "merge-continue";

type MergedExpected = Readonly<{
  status: "merged";
  effectiveSkillRefs: readonly unknown[];
  effectiveToolRefs: readonly unknown[];
  effectiveMcpServerRefs: readonly unknown[];
  effectiveContextSourceRefs: readonly unknown[];
  effectiveMode: string;
  remainingBudgetCeiling: unknown;
  effectiveMemory?: unknown;
  effectiveModelResolution?: unknown;
  modeTransitionReceiptRef?: unknown;
}>;

type RejectedExpected = Readonly<{
  status: "rejected";
  code: string;
  reasonCode: string;
  field: string;
  capability?: string;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: Operation;
  input: unknown;
  expected: MergedExpected | RejectedExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-003";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-07/continue-overrides.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;

const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const SKILL_B = Object.freeze({ kind: "skill" as const, id: "skill.b", revision: 1 });
const TOOL_A = Object.freeze({ kind: "tool" as const, id: "tool.a", revision: 1 });
const TOOL_B = Object.freeze({ kind: "tool" as const, id: "tool.b", revision: 1 });
const BUDGET_8 = Object.freeze({
  maxIterations: 8,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
});
const SECRET_TOKEN = "SECRET";

const REQUIRED_IDS = Object.freeze([
  "continue-min",
  "skill-narrow",
  "skill-expand",
  "tool-allow",
  "model-unprovable",
  "memory-unprovable",
  "budget-ok",
  "budget-up",
  "plan-to-build-deny",
  "plan-to-build-ok",
  "mode-illegal",
  "prompt-not-in-error",
]);

const CATEGORY_BY_CODE: Readonly<Record<string, string>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  OVERRIDE_NOT_ALLOWED: "policy",
  MODE_TRANSITION_REQUIRED: "policy",
});

const MERGED_REQUIRED_KEYS = Object.freeze([
  "effectiveContextSourceRefs",
  "effectiveMcpServerRefs",
  "effectiveMode",
  "effectiveSkillRefs",
  "effectiveToolRefs",
  "remainingBudgetCeiling",
  "status",
]);

const CMD = Object.freeze({
  schemaVersion: 1 as const,
  runRef: Object.freeze({ kind: "agent-run" as const, id: "run.example", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 }),
  expectedRunRevision: 1,
  turnIdempotencyKey: "continue-min-key",
  continuation: Object.freeze({
    kind: "user-input" as const,
    prompt: Object.freeze({ kind: "text" as const, text: "ok" }),
  }),
});

const CEILING_AB = Object.freeze({
  skillRefs: Object.freeze([SKILL_A, SKILL_B]),
  toolRefs: Object.freeze([TOOL_A, TOOL_B]),
  mcpServerRefs: Object.freeze([]),
  contextSourceRefs: Object.freeze([]),
  mode: "plan" as const,
});

function env(command: unknown, ceiling: unknown = CEILING_AB, remainingBudget: unknown = BUDGET_8): Record<string, unknown> {
  return {
    schemaVersion: 1,
    command,
    ceiling,
    remainingBudget,
  };
}

function assertDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      assertDeepFrozen(descriptor.value);
    }
  }
}

function assertRejected(actual: AgentContinueMergeResultV1, expected: RejectedExpected): void {
  expect(actual.status).toBe("rejected");
  if (actual.status !== "rejected") return;
  expect("effectiveSkillRefs" in actual).toBe(false);
  expect("effectiveToolRefs" in actual).toBe(false);
  expect("effectiveMode" in actual).toBe(false);
  expect("remainingBudgetCeiling" in actual).toBe(false);
  const error = actual.error;
  expect(error).not.toBeInstanceOf(Error);
  expect(error.name).toBe("AgentContinueError");
  expect(error.code).toBe(expected.code);
  expect(error.category).toBe(CATEGORY_BY_CODE[expected.code]);
  expect(error.retryable).toBe(false);
  expect(error.recovery).toBe("none");
  expect(error.safeContext.field).toBe(expected.field);
  expect(error.safeContext.reasonCode).toBe(expected.reasonCode);
  expect("stack" in error).toBe(false);
  if (expected.capability !== undefined) {
    expect(error.safeContext.capability).toBe(expected.capability);
  } else {
    expect("capability" in error.safeContext).toBe(false);
  }
  if (expected.limit !== undefined) {
    expect(error.safeContext.limit).toBe(expected.limit);
  } else {
    expect("limit" in error.safeContext).toBe(false);
  }
  if (expected.refKind !== undefined) {
    expect(error.safeContext.refKind).toBe(expected.refKind);
    expect(error.safeContext.refId).toBe(expected.refId);
    expect(error.safeContext.refRevision).toBe(expected.refRevision);
  } else {
    expect("refKind" in error.safeContext).toBe(false);
    expect("refId" in error.safeContext).toBe(false);
    expect("refRevision" in error.safeContext).toBe(false);
  }
  assertDeepFrozen(actual);
  const serialized = JSON.stringify(error);
  expect(serialized).not.toContain(SECRET_TOKEN);
  expect(serialized).not.toContain("\u0000");
}

function assertMerged(actual: AgentContinueMergeResultV1, expected: MergedExpected): void {
  expect(actual.status).toBe("merged");
  if (actual.status !== "merged") return;
  expect("error" in actual).toBe(false);
  const keys = Object.keys(actual).sort();
  for (const required of MERGED_REQUIRED_KEYS) {
    expect(keys).toContain(required);
  }
  expect(actual.effectiveSkillRefs).toEqual(expected.effectiveSkillRefs);
  expect(actual.effectiveToolRefs).toEqual(expected.effectiveToolRefs);
  expect(actual.effectiveMcpServerRefs).toEqual(expected.effectiveMcpServerRefs);
  expect(actual.effectiveContextSourceRefs).toEqual(expected.effectiveContextSourceRefs);
  expect(actual.effectiveMode).toBe(expected.effectiveMode);
  expect(actual.remainingBudgetCeiling).toEqual(expected.remainingBudgetCeiling);
  if (expected.effectiveMemory !== undefined) {
    expect(actual.effectiveMemory).toEqual(expected.effectiveMemory);
  } else {
    expect("effectiveMemory" in actual).toBe(false);
  }
  if (expected.effectiveModelResolution !== undefined) {
    expect(actual.effectiveModelResolution).toEqual(expected.effectiveModelResolution);
  } else {
    expect("effectiveModelResolution" in actual).toBe(false);
  }
  if (expected.modeTransitionReceiptRef !== undefined) {
    expect(actual.modeTransitionReceiptRef).toEqual(expected.modeTransitionReceiptRef);
  } else {
    expect("modeTransitionReceiptRef" in actual).toBe(false);
  }
  expect("operationRef" in actual).toBe(false);
  expect("runBaselineHash" in actual).toBe(false);
  expect("inputFingerprint" in actual).toBe(false);
  expect("effectiveModelReceiptRef" in actual).toBe(false);
  assertDeepFrozen(actual);
}

describe("WO-ITEM-07-006 mergeContinueResolutionV1", () => {
  it("loads FX-ITEM-07-003 with the required case ids", () => {
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-003");
    expect(FIXTURE.contractVersion).toBe(1);
    const ids = FIXTURE.cases.map((item) => item.id);
    expect(ids).toEqual([...REQUIRED_IDS]);
    for (const item of FIXTURE.cases) {
      expect(item.operation).toBe("merge-continue");
    }
  });

  it.each(FIXTURE.cases)("$id", (item) => {
    const actual = mergeContinueResolutionV1(item.input);
    if (item.expected.status === "merged") {
      assertMerged(actual, item.expected);
    } else {
      assertRejected(actual, item.expected);
    }
  });

  it("replays continue-min without aliasing", () => {
    const row = FIXTURE.cases.find((item) => item.id === "continue-min");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const first = mergeContinueResolutionV1(row.input);
    const second = mergeContinueResolutionV1(row.input);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    if (first.status === "merged" && second.status === "merged") {
      expect(first.effectiveSkillRefs).not.toBe(second.effectiveSkillRefs);
    }
  });

  it("runs two concurrent merges without shared aliases", async () => {
    const row = FIXTURE.cases.find((item) => item.id === "skill-narrow");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const [left, right] = await Promise.all([
      Promise.resolve(mergeContinueResolutionV1(row.input)),
      Promise.resolve(mergeContinueResolutionV1(row.input)),
    ]);
    expect(left).toEqual(right);
    expect(left).not.toBe(right);
  });

  it("treats empty overrides as absent", () => {
    const withEmpty = mergeContinueResolutionV1(env({ ...CMD, overrides: {} }));
    const without = mergeContinueResolutionV1(env(CMD));
    expect(withEmpty).toEqual(without);
    expect(withEmpty.status).toBe("merged");
  });

  it("ignores extra tool denylist entries", () => {
    const actual = mergeContinueResolutionV1(env({
      ...CMD,
      overrides: {
        toolDenylist: [
          TOOL_B,
          { kind: "tool", id: "tool.missing", revision: 1 },
        ],
      },
    }));
    expect(actual.status).toBe("merged");
    if (actual.status !== "merged") return;
    expect(actual.effectiveToolRefs).toEqual([TOOL_A]);
  });

  it("does not read continuation prompt on the success path", () => {
    let reads = 0;
    const prompt = {
      kind: "text",
      get text() {
        reads += 1;
        return "ok";
      },
    };
    const command = {
      ...CMD,
      continuation: { kind: "user-input", prompt },
    };
    const actual = mergeContinueResolutionV1(env(command));
    expect(actual.status).toBe("merged");
    expect(reads).toBe(0);
  });

  it("reads hostile getters zero times", () => {
    let hits = 0;
    const input = new Proxy({
      schemaVersion: 1,
      command: CMD,
      ceiling: CEILING_AB,
      remainingBudget: BUDGET_8,
    }, {
      get(target, key, receiver) {
        hits += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    const actual = mergeContinueResolutionV1(input);
    expect(actual.status).toBe("merged");
    expect(hits).toBe(0);
  });

  it("reports memory before context on dual policy failure", () => {
    const actual = mergeContinueResolutionV1(env({
      ...CMD,
      overrides: {
        memory: { schemaVersion: 1, inject: true },
        contextSourceRefs: [{ kind: "context-source", id: "ctx.extra", revision: 1 }],
      },
    }));
    expect(actual.status).toBe("rejected");
    if (actual.status !== "rejected") return;
    expect(actual.error.code).toBe("OVERRIDE_NOT_ALLOWED");
    expect(actual.error.safeContext.field).toBe("/input/command/overrides/memory");
    expect(actual.error.safeContext.capability).toBe("memory");
  });

  it("rejects factory payloads that break the closed extras table", () => {
    const missingRef = createAgentContinueError({
      code: "OVERRIDE_NOT_ALLOWED",
      reasonCode: "override_not_allowed",
      field: "/input/command/overrides/skillRefs/0",
      capability: "skill",
    });
    expect(missingRef.code).toBe("AGENT_INPUT_INVALID");
    expect(missingRef.safeContext.reasonCode).toBe("invalid_shape");
    expect(missingRef.safeContext.field).toBe("/input");

    const invalidRefWithStar = createAgentContinueError({
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_ref",
      field: "/input/command/overrides/skillRefs/0",
      refKind: "skill",
      refId: "skill.a",
      refRevision: 1,
    });
    expect(invalidRefWithStar.code).toBe("AGENT_INPUT_INVALID");
    expect(invalidRefWithStar.safeContext.reasonCode).toBe("invalid_shape");
    expect(invalidRefWithStar.safeContext.field).toBe("/input");
  });

  it("rejects a revoked proxy", () => {
    const target = {
      schemaVersion: 1,
      command: CMD,
      ceiling: CEILING_AB,
      remainingBudget: BUDGET_8,
    };
    const revoke: { value?: () => void } = {};
    const proxy = Proxy.revocable(target, {});
    revoke.value = proxy.revoke;
    revoke.value();
    const actual = mergeContinueResolutionV1(proxy.proxy);
    expect(actual.status).toBe("rejected");
    if (actual.status !== "rejected") return;
    expect(actual.error.code).toBe("AGENT_INPUT_INVALID");
    expect(actual.error.safeContext.reasonCode).toBe("invalid_shape");
  });

  it("falls back to invalid_shape for illegal factory input", () => {
    const error = createAgentContinueError("nope");
    expect(error.code).toBe("AGENT_INPUT_INVALID");
    expect(error.safeContext.reasonCode).toBe("invalid_shape");
    expect(error.safeContext.field).toBe("/input");
    expect(error).not.toBeInstanceOf(Error);
  });
});
