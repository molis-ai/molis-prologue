import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createAgentMergeError,
  mergeResolutionV1,
  type AgentMergedResolutionV1,
} from "../../../src/agent/core/application/resolution-merge.js";

type Operation = "merge-resolution";

type MergedExpected = Readonly<{
  status: "merged";
  executor: Readonly<{ kind: "default" }> | Readonly<{
    kind: "character";
    ref: Readonly<{ kind: "character"; id: string; revision: number }>;
  }>;
  policySource: Readonly<{ kind: "absent" }> | Readonly<{
    kind: "selected";
    permissionProfile: unknown;
  }>;
  modelResolution?: unknown;
  skillRefs: readonly unknown[];
  skillIntents?: readonly unknown[];
  toolRefs: readonly unknown[];
  mcpServerRefs: readonly unknown[];
  artifactRefs: readonly unknown[];
  contextSourceRefs: readonly unknown[];
  collaboratorCharacterRefs: readonly unknown[];
  memory?: unknown;
  mode: string;
  refinement?: string;
  permissionProfile?: unknown;
  budget?: unknown;
}>;

type RejectedExpected = Readonly<{
  status: "rejected";
  code: string;
  reasonCode: string;
  field: string;
  layer?: string;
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
  fixtureId: "FX-ITEM-07-001-merge";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-07/resolution-merge.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;

const START_MIN = Object.freeze({
  schemaVersion: 1,
  sessionRef: Object.freeze({ kind: "session", id: "session.example", revision: 1 }),
  idempotencyKey: "start-min-key",
  prompt: Object.freeze({ kind: "text", text: "ok" }),
});
const CHAR_REF = Object.freeze({ kind: "character" as const, id: "character.example", revision: 1 });
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const SKILL_A2 = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 2 });
const SKILL_B = Object.freeze({ kind: "skill" as const, id: "skill.b", revision: 1 });
const MODEL_A = Object.freeze({ kind: "model" as const, id: "model.a", revision: 1 });
const MODEL_B = Object.freeze({ kind: "model" as const, id: "model.b", revision: 1 });
const EXEC_DEFAULT = Object.freeze({ kind: "default" as const });
const EXEC_CHAR = Object.freeze({ kind: "character" as const, ref: CHAR_REF });
const POLICY_ABSENT = Object.freeze({ kind: "absent" as const });
const LAYER_EMPTY = Object.freeze({ schemaVersion: 1 as const });

const SECRET_TOKEN = "SECRET_PROMPT_BODY_TOKEN";
const SECRET_CAUSE = "SECRET_CAUSE";

const REQUIRED_IDS = Object.freeze([
  "merge-min-default",
  "runtime-skill-inherit",
  "start-skill-replace",
  "character-then-start-skill",
  "tool-allow-narrow",
  "tool-deny-and-unavailable",
  "artifact-start-introduce",
  "budget-inherit-clip",
  "budget-start-within",
  "profile-selected-ok",
  "mode-start-plan",
  "skill-intents-ok",
  "start-skill-outside-runtime",
  "start-skill-no-runtime-max",
  "start-tool-expand",
  "start-posture-escalate",
  "start-ruleset-escalate",
  "start-budget-escalate",
  "memory-inject-escalate",
  "skill-ambiguous-rev",
  "intent-not-in-set",
  "default-with-character-layer",
  "character-layer-missing",
  "envelope-snapshot-key",
  "command-prompt-not-in-error",
]);

const TEST_LOCAL_IDS = Object.freeze([
  "character-ref-mismatch",
  "model-not-allowed",
  "layer-budget-negative-zero",
  "replay-merge-min",
  "concurrent-skill-replace",
]);

const CATEGORY_BY_CODE: Readonly<Record<string, string>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  RESOLUTION_AMBIGUOUS: "conflict",
  POLICY_ESCALATION_DENIED: "policy",
});

const MERGED_REQUIRED_KEYS = Object.freeze([
  "artifactRefs",
  "collaboratorCharacterRefs",
  "contextSourceRefs",
  "executor",
  "mcpServerRefs",
  "mode",
  "policySource",
  "skillRefs",
  "status",
  "toolRefs",
]);

function env(
  command: unknown,
  extras?: Readonly<{
    executor?: unknown;
    policySource?: unknown;
    layers?: unknown;
    extra?: Readonly<Record<string, unknown>>;
  }>,
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    command,
    executor: extras?.executor ?? EXEC_DEFAULT,
    policySource: extras?.policySource ?? POLICY_ABSENT,
    layers: extras?.layers ?? Object.freeze({ runtime: LAYER_EMPTY, host: LAYER_EMPTY }),
    ...(extras?.extra ?? {}),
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

function assertRejected(actual: AgentMergedResolutionV1, expected: RejectedExpected): void {
  expect(actual.status).toBe("rejected");
  if (actual.status !== "rejected") return;
  expect("executor" in actual).toBe(false);
  expect("policySource" in actual).toBe(false);
  expect("skillRefs" in actual).toBe(false);
  expect("toolRefs" in actual).toBe(false);
  expect("mcpServerRefs" in actual).toBe(false);
  expect("artifactRefs" in actual).toBe(false);
  expect("contextSourceRefs" in actual).toBe(false);
  expect("collaboratorCharacterRefs" in actual).toBe(false);
  expect("mode" in actual).toBe(false);
  expect("error" in actual).toBe(true);
  const error = actual.error;
  expect(error).not.toBeInstanceOf(Error);
  expect(error.name).toBe("AgentMergeError");
  expect(error.code).toBe(expected.code);
  expect(error.category).toBe(CATEGORY_BY_CODE[expected.code]);
  expect(error.retryable).toBe(false);
  expect(error.recovery).toBe("none");
  expect(error.safeContext.field).toBe(expected.field);
  expect(error.safeContext.reasonCode).toBe(expected.reasonCode);
  expect("stack" in error).toBe(false);
  if (expected.layer !== undefined) {
    expect(error.safeContext.layer).toBe(expected.layer);
  } else {
    expect("layer" in error.safeContext).toBe(false);
  }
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
  expect(serialized).not.toContain(SECRET_CAUSE);
  expect(serialized).not.toContain("\u0000");
}

function assertMerged(actual: AgentMergedResolutionV1, expected: MergedExpected): void {
  expect(actual.status).toBe("merged");
  if (actual.status !== "merged") return;
  expect("error" in actual).toBe(false);
  const keys = Object.keys(actual).sort();
  for (const required of MERGED_REQUIRED_KEYS) {
    expect(keys).toContain(required);
  }
  expect(actual.executor).toEqual(expected.executor);
  if (expected.executor.kind === "default") {
    expect("ref" in actual.executor).toBe(false);
  }
  expect(actual.policySource).toEqual(expected.policySource);
  if (expected.policySource.kind === "absent") {
    expect("permissionProfile" in actual.policySource).toBe(false);
  }
  expect(actual.skillRefs).toEqual(expected.skillRefs);
  expect(actual.toolRefs).toEqual(expected.toolRefs);
  expect(actual.mcpServerRefs).toEqual(expected.mcpServerRefs);
  expect(actual.artifactRefs).toEqual(expected.artifactRefs);
  expect(actual.contextSourceRefs).toEqual(expected.contextSourceRefs);
  expect(actual.collaboratorCharacterRefs).toEqual(expected.collaboratorCharacterRefs);
  expect(actual.mode).toBe(expected.mode);
  if (expected.modelResolution !== undefined) {
    expect(actual.modelResolution).toEqual(expected.modelResolution);
  } else {
    expect("modelResolution" in actual).toBe(false);
  }
  if (expected.skillIntents !== undefined) {
    expect(actual.skillIntents).toEqual(expected.skillIntents);
  } else {
    expect("skillIntents" in actual).toBe(false);
  }
  if (expected.memory !== undefined) {
    expect(actual.memory).toEqual(expected.memory);
  } else {
    expect("memory" in actual).toBe(false);
  }
  if (expected.refinement !== undefined) {
    expect(actual.refinement).toBe(expected.refinement);
  } else {
    expect("refinement" in actual).toBe(false);
  }
  if (expected.permissionProfile !== undefined) {
    expect(actual.permissionProfile).toEqual(expected.permissionProfile);
  } else {
    expect("permissionProfile" in actual).toBe(false);
  }
  if (expected.budget !== undefined) {
    expect(actual.budget).toEqual(expected.budget);
  } else {
    expect("budget" in actual).toBe(false);
  }
  assertDeepFrozen(actual);
}

describe("WO-ITEM-07-003 resolution-merge fixture", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(Object.keys(FIXTURE).sort()).toEqual(["cases", "contractVersion", "fixtureId", "schemaVersion"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-001-merge");
    expect(FIXTURE.contractVersion).toBe(1);
    const ids = FIXTURE.cases.map((row) => row.id);
    expect(ids).toEqual([...REQUIRED_IDS]);
    for (const localId of TEST_LOCAL_IDS) {
      expect(ids).not.toContain(localId);
    }
  });

  it("drives every fixture row through the production function", () => {
    for (const row of FIXTURE.cases) {
      expect(row.operation).toBe("merge-resolution");
      const actual = mergeResolutionV1(row.input);
      if (row.expected.status === "merged") {
        assertMerged(actual, row.expected);
      } else {
        assertRejected(actual, row.expected);
      }
    }
  });
});

describe("WO-ITEM-07-003 test-local and hostile inputs", () => {
  it("rejects a character layer whose ref does not match the executor", () => {
    const actual = mergeResolutionV1(env(START_MIN, {
      executor: EXEC_CHAR,
      layers: {
        runtime: LAYER_EMPTY,
        host: LAYER_EMPTY,
        character: {
          schemaVersion: 1,
          ref: { kind: "character", id: "character.other", revision: 1 },
        },
      },
    }));
    assertRejected(actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/layers/character/ref",
    });
  });

  it("reports ambiguous revision at the input-document index, not the sorted index", () => {
    const actual = mergeResolutionV1(env(START_MIN, {
      layers: {
        runtime: {
          schemaVersion: 1,
          skillRefs: [SKILL_A2, SKILL_A],
        },
        host: LAYER_EMPTY,
      },
    }));
    assertRejected(actual, {
      status: "rejected",
      code: "RESOLUTION_AMBIGUOUS",
      reasonCode: "ambiguous_revision",
      field: "/input/layers/runtime/skillRefs/1",
      refKind: "skill",
      refId: "skill.a",
      refRevision: 1,
    });
  });

  it("denies an exact model that is not in the host allowed set", () => {
    const actual = mergeResolutionV1(env(
      { ...START_MIN, modelResolution: { kind: "exact", modelRef: MODEL_A } },
      {
        layers: {
          runtime: LAYER_EMPTY,
          host: { schemaVersion: 1, allowedModelRefs: [MODEL_B] },
        },
      },
    ));
    assertRejected(actual, {
      status: "rejected",
      code: "POLICY_ESCALATION_DENIED",
      reasonCode: "escalation_denied",
      field: "/input/command/modelResolution",
      layer: "start",
      capability: "model",
    });
  });

  it("rejects host budget maxCostMicrounits -0 as invalid_value with limit 0", () => {
    const budget = {
      maxIterations: 1,
      maxInputTokens: 1,
      maxOutputTokens: 1,
      wallTimeMs: 1000,
    };
    Object.defineProperty(budget, "maxCostMicrounits", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: -0,
    });
    const actual = mergeResolutionV1(env(START_MIN, {
      layers: {
        runtime: LAYER_EMPTY,
        host: { schemaVersion: 1, budget },
      },
    }));
    assertRejected(actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_value",
      field: "/input/layers/host/budget/maxCostMicrounits",
      limit: 0,
    });
  });

  it("replays merge-min-default as byte-equivalent detached results", () => {
    const row = FIXTURE.cases.find((item) => item.id === "merge-min-default");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const first = mergeResolutionV1(row.input);
    const second = mergeResolutionV1(row.input);
    expect(first.status).toBe("merged");
    expect(second.status).toBe("merged");
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first).not.toBe(second);
    if (first.status === "merged" && second.status === "merged") {
      expect(first.executor).not.toBe(second.executor);
      expect(first.policySource).not.toBe(second.policySource);
      expect(first.skillRefs).not.toBe(second.skillRefs);
    }
  });

  it("merges concurrent start-skill-replace calls without aliasing", () => {
    const row = FIXTURE.cases.find((item) => item.id === "start-skill-replace");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const first = mergeResolutionV1(row.input);
    const second = mergeResolutionV1(row.input);
    assertMerged(first, {
      status: "merged",
      executor: { kind: "default" },
      policySource: { kind: "absent" },
      skillRefs: [SKILL_B],
      toolRefs: [],
      mcpServerRefs: [],
      artifactRefs: [],
      contextSourceRefs: [],
      collaboratorCharacterRefs: [],
      mode: "build",
    });
    assertMerged(second, {
      status: "merged",
      executor: { kind: "default" },
      policySource: { kind: "absent" },
      skillRefs: [SKILL_B],
      toolRefs: [],
      mcpServerRefs: [],
      artifactRefs: [],
      contextSourceRefs: [],
      collaboratorCharacterRefs: [],
      mode: "build",
    });
    expect(first).not.toBe(second);
    if (first.status === "merged" && second.status === "merged") {
      expect(first.skillRefs).not.toBe(second.skillRefs);
    }
  });

  it("does not invoke getters and rejects accessor, symbol, inherited, and null-prototype nodes", () => {
    let envelopeGets = 0;
    const envelopeWithGetter = {
      schemaVersion: 1,
      command: START_MIN,
      executor: EXEC_DEFAULT,
      policySource: POLICY_ABSENT,
      get layers() {
        envelopeGets += 1;
        return { runtime: LAYER_EMPTY, host: LAYER_EMPTY };
      },
    };
    const envelopeResult = mergeResolutionV1(envelopeWithGetter);
    expect(envelopeGets).toBe(0);
    assertRejected(envelopeResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    let commandGets = 0;
    const commandWithGetter = {
      schemaVersion: 1,
      sessionRef: START_MIN.sessionRef,
      idempotencyKey: "start-min-key",
      prompt: START_MIN.prompt,
      get skillRefs() {
        commandGets += 1;
        return [SKILL_B];
      },
    };
    const commandResult = mergeResolutionV1(env(commandWithGetter));
    expect(commandGets).toBe(0);
    assertRejected(commandResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });

    let layerGets = 0;
    const runtimeWithGetter = {
      schemaVersion: 1,
      get skillRefs() {
        layerGets += 1;
        return [SKILL_B];
      },
    };
    const layerResult = mergeResolutionV1(env(START_MIN, {
      layers: { runtime: runtimeWithGetter, host: LAYER_EMPTY },
    }));
    expect(layerGets).toBe(0);
    assertRejected(layerResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/layers/runtime",
    });

    const commandWithSymbol = { ...START_MIN, [Symbol("extra")]: 1 };
    assertRejected(mergeResolutionV1(env(commandWithSymbol)), {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });

    const inheritedCommand = Object.assign(Object.create({ inherited: 1 }), START_MIN);
    assertRejected(mergeResolutionV1(env(inheritedCommand)), {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });

    const nullProtoCommand = Object.assign(Object.create(null), START_MIN);
    assertRejected(mergeResolutionV1(env(nullProtoCommand)), {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });
  });

  it("does not throw on throwing or revoked proxies", () => {
    const throwingEnvelope = new Proxy(env(START_MIN), {
      ownKeys(): never {
        throw new Error("/Users/secret/path");
      },
    });
    const revokedEnvelope = Proxy.revocable(env(START_MIN), {});
    revokedEnvelope.revoke();
    const throwingResult = mergeResolutionV1(throwingEnvelope);
    const revokedResult = mergeResolutionV1(revokedEnvelope.proxy);
    assertRejected(throwingResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });
    assertRejected(revokedResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });
    expect(JSON.stringify(throwingResult)).not.toContain("/Users/secret/path");

    const throwingCommand = new Proxy(START_MIN, {
      ownKeys(): never {
        throw new Error("/Users/secret/path");
      },
    });
    const revokedCommand = Proxy.revocable({ ...START_MIN }, {});
    revokedCommand.revoke();
    const throwingCommandResult = mergeResolutionV1(env(throwingCommand));
    const revokedCommandResult = mergeResolutionV1(env(revokedCommand.proxy));
    assertRejected(throwingCommandResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });
    assertRejected(revokedCommandResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });
    expect(JSON.stringify(throwingCommandResult)).not.toContain("/Users/secret/path");
  });
});

describe("WO-ITEM-07-003 error factory", () => {
  it("returns a frozen POJO and falls back on illegal factory input", () => {
    const legal = createAgentMergeError({
      code: "POLICY_ESCALATION_DENIED",
      reasonCode: "escalation_denied",
      field: "/input/command/skillRefs",
      layer: "start",
      capability: "skill",
    });
    expect(legal).not.toBeInstanceOf(Error);
    expect(legal.name).toBe("AgentMergeError");
    expect(legal.code).toBe("POLICY_ESCALATION_DENIED");
    expect(legal.category).toBe("policy");
    expect(legal.safeContext.reasonCode).toBe("escalation_denied");
    expect(legal.safeContext.layer).toBe("start");
    expect(legal.safeContext.capability).toBe("skill");
    expect("stack" in legal).toBe(false);
    assertDeepFrozen(legal);

    const ambiguous = createAgentMergeError({
      code: "RESOLUTION_AMBIGUOUS",
      reasonCode: "ambiguous_revision",
      field: "/input/layers/runtime/skillRefs/1",
      refKind: "skill",
      refId: "skill.a",
      refRevision: 2,
    });
    expect(ambiguous.code).toBe("RESOLUTION_AMBIGUOUS");
    expect(ambiguous.category).toBe("conflict");

    const fallbacks = [
      createAgentMergeError(undefined),
      createAgentMergeError({ code: "AGENT_INPUT_INVALID" }),
      createAgentMergeError(new Error("nope")),
      createAgentMergeError({
        code: "POLICY_ESCALATION_DENIED",
        reasonCode: "escalation_denied",
        field: "/input/command/skillRefs",
      }),
      createAgentMergeError({
        code: "RESOLUTION_AMBIGUOUS",
        reasonCode: "ambiguous_revision",
        field: "/input/layers/runtime/skillRefs/1",
      }),
      createAgentMergeError({
        code: "AGENT_INPUT_INVALID",
        reasonCode: "escalation_denied",
        field: "/input/command/skillRefs",
      }),
    ];
    for (const error of fallbacks) {
      expect(error).toEqual({
        name: "AgentMergeError",
        code: "AGENT_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        safeContext: { field: "/input", reasonCode: "invalid_shape" },
      });
    }
  });
});
