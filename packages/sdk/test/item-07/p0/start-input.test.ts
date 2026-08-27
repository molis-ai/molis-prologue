import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  canonicalizeAgentContinueInput,
  canonicalizeAgentStartInput,
  createAgentStartInputError,
  type AgentContinueInputResultV1,
  type AgentStartInputResultV1,
} from "../../../src/agent/core/domain/start-input.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";

type Operation = "canonicalize-start" | "canonicalize-continue";

type ValidExpected = Readonly<{ status: "valid" }>;

type InvalidExpected = Readonly<{
  status: "invalid";
  code: string;
  reasonCode: string;
  field: string;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: Operation;
  input: unknown;
  context?: unknown;
  expected: ValidExpected | InvalidExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-001-schema";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-07/start-input.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;

const CTX_MIN = Object.freeze({
  schemaVersion: 1,
  owner: Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" }),
});
const BUDGET_MIN = Object.freeze({
  maxIterations: 1,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
});
const START_MIN = Object.freeze({
  schemaVersion: 1,
  sessionRef: Object.freeze({ kind: "session", id: "session.example", revision: 1 }),
  idempotencyKey: "start-min-key",
  prompt: Object.freeze({ kind: "text", text: "ok" }),
});
const CONTINUE_MIN = Object.freeze({
  schemaVersion: 1,
  runRef: Object.freeze({ kind: "agent-run", id: "run.example", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session", id: "session.example", revision: 1 }),
  expectedRunRevision: 1,
  turnIdempotencyKey: "continue-min-key",
  continuation: Object.freeze({
    kind: "user-input",
    prompt: Object.freeze({ kind: "text", text: "ok" }),
  }),
});
const SKILL_ALPHA = Object.freeze({ kind: "skill", id: "skill.alpha", revision: 1 });
const SKILL_BETA = Object.freeze({ kind: "skill", id: "skill.beta", revision: 1 });
const SECRET_TOKEN = "SECRET_PROMPT_BODY_TOKEN";

const REQUIRED_IDS = Object.freeze([
  "start-min",
  "start-all-optional",
  "start-mode-explicit-build",
  "start-refinement-explicit-on",
  "start-list-sorted",
  "start-list-unsorted",
  "continue-user-input",
  "continue-committed-observations",
  "continue-retry-boundary",
  "continue-with-overrides",
  "start-budget-absent-host-present",
  "start-budget-onesided-cost-input-only",
  "start-budget-onesided-cost-host-only",
  "start-duplicate-exact-ref",
  "start-list-overflow",
  "start-collaborator-overflow",
  "start-budget-invalid-range",
  "start-budget-exceeds-host",
  "start-budget-onesided-cost-exceeds-host",
  "start-context-invalid-host-budget",
  "start-prompt-missing-kind",
  "start-prompt-invalid-kind",
  "start-prompt-unknown-variant-key",
  "continue-missing-variant-field",
  "start-forbidden-owner-key",
  "start-forbidden-owner-on-ref",
  "start-forbidden-owner-on-list-item",
  "start-list-overflow-with-owner-item",
  "start-forbidden-snapshot-key",
  "start-forbidden-hash-key",
  "start-forbidden-composition-key",
  "start-prompt-not-in-error",
  "continue-forbidden-owner-in-overrides",
  "start-expires-at-invalid",
  "start-expires-at-hostile",
  "start-missing-prompt",
]);

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const FORBIDDEN_VALUE_KEYS = Object.freeze([
  "inputFingerprint",
  "owner",
  "appId",
  "ownerSubjectId",
  "permissionSnapshotRef",
  "compositionRef",
  "effectivePermissionHash",
]);

function runCase(operation: Operation, input: unknown, context: unknown): AgentStartInputResultV1 | AgentContinueInputResultV1 {
  return operation === "canonicalize-start"
    ? canonicalizeAgentStartInput(input, context)
    : canonicalizeAgentContinueInput(input, context);
}

function independentFingerprint(kind: "start" | "continue", command: unknown): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: command,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    throw new Error("independent fingerprint encode failed");
  }
  const prefix = kind === "start" ? "prologue-agent-start-input-v1\0" : "prologue-agent-continue-input-v1\0";
  const prefixBytes = new TextEncoder().encode(prefix);
  const bytes = new Uint8Array(prefixBytes.byteLength + encoded.bytes.byteLength);
  bytes.set(prefixBytes, 0);
  bytes.set(encoded.bytes, prefixBytes.byteLength);
  return sha256Digest(bytes);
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

function assertInvalidError(actual: AgentStartInputResultV1 | AgentContinueInputResultV1, expected: InvalidExpected): void {
  expect(actual.status).toBe("invalid");
  if (actual.status !== "invalid") return;
  expect("value" in actual).toBe(false);
  expect("inputFingerprint" in actual).toBe(false);
  const error = actual.error;
  expect(error).not.toBeInstanceOf(Error);
  expect(error.name).toBe("AgentStartInputError");
  expect(error.code).toBe(expected.code);
  expect(error.category).toBe("validation");
  expect(error.retryable).toBe(false);
  expect(error.recovery).toBe("none");
  expect(error.safeContext.field).toBe(expected.field);
  expect(error.safeContext.reasonCode).toBe(expected.reasonCode);
  expect("stack" in error).toBe(false);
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

describe("WO-ITEM-07-001 start-input fixture", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(Object.keys(FIXTURE).sort()).toEqual(["cases", "contractVersion", "fixtureId", "schemaVersion"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-001-schema");
    expect(FIXTURE.contractVersion).toBe(1);
    const ids = FIXTURE.cases.map((row) => row.id);
    expect(ids).toEqual([...REQUIRED_IDS]);
    expect(ids).not.toContain("start-budget-negative-zero-cost");
  });

  it("drives every fixture row through the production functions", () => {
    for (const row of FIXTURE.cases) {
      expect(row.operation === "canonicalize-start" || row.operation === "canonicalize-continue").toBe(true);
      const context = row.context ?? CTX_MIN;
      const actual = runCase(row.operation, row.input, context);
      if (row.expected.status === "valid") {
        expect(actual.status).toBe("valid");
        if (actual.status !== "valid") continue;
        expect("error" in actual).toBe(false);
        expect(actual.inputFingerprint.startsWith("sha256:")).toBe(true);
        expect(Object.keys(actual).sort()).toEqual(["inputFingerprint", "status", "value"]);
        for (const key of FORBIDDEN_VALUE_KEYS) {
          expect(Object.prototype.hasOwnProperty.call(actual.value, key)).toBe(false);
        }
        assertDeepFrozen(actual);
      } else {
        assertInvalidError(actual, row.expected);
      }
    }
  });

  it("matches independent fingerprints for omit vs explicit and sorted lists", () => {
    const min = canonicalizeAgentStartInput(START_MIN, CTX_MIN);
    const build = canonicalizeAgentStartInput({ ...START_MIN, mode: "build" }, CTX_MIN);
    const refinement = canonicalizeAgentStartInput({ ...START_MIN, refinement: "on" }, CTX_MIN);
    const sorted = canonicalizeAgentStartInput({ ...START_MIN, skillRefs: [SKILL_ALPHA, SKILL_BETA] }, CTX_MIN);
    const unsorted = canonicalizeAgentStartInput({ ...START_MIN, skillRefs: [SKILL_BETA, SKILL_ALPHA] }, CTX_MIN);
    const continued = canonicalizeAgentContinueInput(CONTINUE_MIN, CTX_MIN);
    expect(min.status).toBe("valid");
    expect(build.status).toBe("valid");
    expect(refinement.status).toBe("valid");
    expect(sorted.status).toBe("valid");
    expect(unsorted.status).toBe("valid");
    expect(continued.status).toBe("valid");
    if (min.status !== "valid" || build.status !== "valid" || refinement.status !== "valid") return;
    if (sorted.status !== "valid" || unsorted.status !== "valid" || continued.status !== "valid") return;
    expect(min.inputFingerprint).toBe(independentFingerprint("start", START_MIN));
    expect(build.inputFingerprint).toBe(independentFingerprint("start", { ...START_MIN, mode: "build" }));
    expect(refinement.inputFingerprint).toBe(independentFingerprint("start", { ...START_MIN, refinement: "on" }));
    expect(continued.inputFingerprint).toBe(independentFingerprint("continue", CONTINUE_MIN));
    expect(build.inputFingerprint).not.toBe(min.inputFingerprint);
    expect(refinement.inputFingerprint).not.toBe(min.inputFingerprint);
    const sortedCommand = { ...START_MIN, skillRefs: [SKILL_ALPHA, SKILL_BETA] };
    expect(sorted.inputFingerprint).toBe(independentFingerprint("start", sortedCommand));
    expect(unsorted.inputFingerprint).toBe(sorted.inputFingerprint);
    expect(unsorted.value.skillRefs).toEqual([SKILL_ALPHA, SKILL_BETA]);
  });

  it("keeps input budget keys and does not copy host-only dimensions", () => {
    const hostPresent = canonicalizeAgentStartInput(START_MIN, {
      ...CTX_MIN,
      hostLimits: {
        schemaVersion: 1,
        budget: { maxIterations: 8, maxInputTokens: 1, maxOutputTokens: 1, wallTimeMs: 1000, maxCostMicrounits: 1 },
      },
    });
    const inputOnly = canonicalizeAgentStartInput(
      { ...START_MIN, budget: { ...BUDGET_MIN, maxCostMicrounits: 10 } },
      { ...CTX_MIN, hostLimits: { schemaVersion: 1, budget: BUDGET_MIN } },
    );
    const hostOnly = canonicalizeAgentStartInput(
      { ...START_MIN, budget: BUDGET_MIN },
      { ...CTX_MIN, hostLimits: { schemaVersion: 1, budget: { ...BUDGET_MIN, maxCostMicrounits: 10 } } },
    );
    expect(hostPresent.status).toBe("valid");
    expect(inputOnly.status).toBe("valid");
    expect(hostOnly.status).toBe("valid");
    if (hostPresent.status !== "valid" || inputOnly.status !== "valid" || hostOnly.status !== "valid") return;
    expect("budget" in hostPresent.value).toBe(false);
    expect(inputOnly.value.budget).toEqual({ ...BUDGET_MIN, maxCostMicrounits: 10 });
    expect(hostOnly.value.budget).toEqual(BUDGET_MIN);
    expect(hostOnly.value.budget && "maxCostMicrounits" in hostOnly.value.budget).toBe(false);
  });
});

describe("WO-ITEM-07-001 test-local and hostile inputs", () => {
  it("rejects budget maxCostMicrounits -0 as out of range with limit 0", () => {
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
    const actual = canonicalizeAgentStartInput({ ...START_MIN, budget }, CTX_MIN);
    assertInvalidError(actual, {
      status: "invalid",
      code: "BUDGET_INVALID",
      reasonCode: "budget_out_of_range",
      field: "/input/budget/maxCostMicrounits",
      limit: 0,
    });
  });

  it("does not invoke getters and rejects accessor, symbol, inherited, null-prototype, and sparse inputs", () => {
    let getterCalls = 0;
    const withGetter = {
      schemaVersion: 1,
      sessionRef: START_MIN.sessionRef,
      idempotencyKey: "start-min-key",
      prompt: START_MIN.prompt,
      get mode() {
        getterCalls += 1;
        return "build";
      },
    };
    const getterResult = canonicalizeAgentStartInput(withGetter, CTX_MIN);
    expect(getterCalls).toBe(0);
    assertInvalidError(getterResult, {
      status: "invalid",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const withSymbol = { ...START_MIN, [Symbol("extra")]: 1 };
    assertInvalidError(canonicalizeAgentStartInput(withSymbol, CTX_MIN), {
      status: "invalid",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const inherited = Object.assign(Object.create({ inherited: 1 }), START_MIN);
    assertInvalidError(canonicalizeAgentStartInput(inherited, CTX_MIN), {
      status: "invalid",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const nullProto = Object.assign(Object.create(null), START_MIN);
    assertInvalidError(canonicalizeAgentStartInput(nullProto, CTX_MIN), {
      status: "invalid",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const sparse: unknown[] = [];
    sparse[1] = SKILL_ALPHA;
    sparse.length = 2;
    assertInvalidError(canonicalizeAgentStartInput({ ...START_MIN, skillRefs: sparse }, CTX_MIN), {
      status: "invalid",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/skillRefs",
    });
  });

  it("does not throw on throwing or revoked proxies", () => {
    const throwing = new Proxy(START_MIN, {
      ownKeys(): never {
        throw new Error("/Users/secret/path");
      },
    });
    const revoked = Proxy.revocable({ ...START_MIN }, {});
    revoked.revoke();
    const throwingResult = canonicalizeAgentStartInput(throwing, CTX_MIN);
    const revokedResult = canonicalizeAgentStartInput(revoked.proxy, CTX_MIN);
    assertInvalidError(throwingResult, {
      status: "invalid",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });
    assertInvalidError(revokedResult, {
      status: "invalid",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });
    expect(JSON.stringify(throwingResult)).not.toContain("/Users/secret/path");
  });

  it("isolates aliases after caller mutation and returns equivalent detached results", () => {
    const prompt = { kind: "text" as const, text: "ok" };
    const sessionRef = { kind: "session" as const, id: "session.example", revision: 1 };
    const input = {
      schemaVersion: 1 as const,
      sessionRef,
      idempotencyKey: "start-min-key",
      prompt,
    };
    const first = canonicalizeAgentStartInput(input, CTX_MIN);
    prompt.text = "changed";
    sessionRef.id = "mutated.example";
    input.idempotencyKey = "changed-key";
    expect(first.status).toBe("valid");
    if (first.status !== "valid") return;
    expect(first.value.prompt).toEqual({ kind: "text", text: "ok" });
    expect(first.value.sessionRef).toEqual({ kind: "session", id: "session.example", revision: 1 });
    expect(first.value.idempotencyKey).toBe("start-min-key");

    const second = canonicalizeAgentStartInput(START_MIN, CTX_MIN);
    const third = canonicalizeAgentStartInput(START_MIN, CTX_MIN);
    expect(second.status).toBe("valid");
    expect(third.status).toBe("valid");
    if (second.status !== "valid" || third.status !== "valid") return;
    expect(second).toEqual(first);
    expect(second).toEqual(third);
    expect(second).not.toBe(third);
    expect(second.value).not.toBe(third.value);
    expect(second.inputFingerprint).toBe(third.inputFingerprint);
    expect(JSON.stringify(second)).toBe(JSON.stringify(third));
  });
});

describe("WO-ITEM-07-001 error factory", () => {
  it("returns a frozen POJO and falls back on illegal factory input", () => {
    const legal = createAgentStartInputError({
      code: "SESSION_REF_STALE",
      reasonCode: "session_ref_stale",
      field: "/input/sessionRef",
    });
    expect(legal).not.toBeInstanceOf(Error);
    expect(legal.name).toBe("AgentStartInputError");
    expect(legal.code).toBe("SESSION_REF_STALE");
    expect(legal.safeContext.reasonCode).toBe("session_ref_stale");
    expect(legal.safeContext.field).toBe("/input/sessionRef");
    expect("stack" in legal).toBe(false);
    assertDeepFrozen(legal);

    const staleRun = createAgentStartInputError({
      code: "RUN_REF_STALE",
      reasonCode: "run_ref_stale",
      field: "/input/runRef",
    });
    expect(staleRun.code).toBe("RUN_REF_STALE");

    const fallbacks = [
      createAgentStartInputError(undefined),
      createAgentStartInputError({ code: "AGENT_INPUT_INVALID" }),
      createAgentStartInputError(new Error("nope")),
      createAgentStartInputError({
        code: "LIST_LIMIT_EXCEEDED",
        reasonCode: "list_limit_exceeded",
        field: "/input/skillRefs",
      }),
    ];
    for (const error of fallbacks) {
      expect(error).toEqual({
        name: "AgentStartInputError",
        code: "AGENT_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        safeContext: { field: "/input", reasonCode: "invalid_shape" },
      });
    }
  });
});
