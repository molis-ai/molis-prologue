import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const ACCEPTED_CALLS = vi.hoisted(() => ({
  mode: vi.fn(),
}));

vi.mock("../../../src/agent/core/domain/rule-mode.js", async () => {
  const actual = await vi.importActual<typeof import("../../../src/agent/core/domain/rule-mode.js")>(
    "../../../src/agent/core/domain/rule-mode.js",
  );
  return {
    ...actual,
    classifyContextRuleModeV1: (
      ...args: Parameters<typeof actual.classifyContextRuleModeV1>
    ) => {
      ACCEPTED_CALLS.mode(...args);
      return actual.classifyContextRuleModeV1(...args);
    },
  };
});

import { resolveContextRulesV1 } from "../../../src/agent/core/application/rule-resolver.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "resolve";
  input: Record<string, unknown>;
  expected?: Record<string, unknown>;
  expectedSameAs?: string;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-11-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-11/rule-resolver.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/rule-resolver.ts", import.meta.url),
  "utf8",
);

const CASE_IDS = Object.freeze([
  "mixed-modes-golden",
  "mixed-modes-reversed",
  "nested-override",
  "same-directory-conflict",
  "manual-not-requested",
  "glob-false",
  "auto-false",
  "root-scope",
  "malformed-dotdot",
  "malformed-absolute",
  "malformed-empty-segment",
  "extra-key",
  "invalid-exact-ref",
]);

function resetAcceptedCalls(): void {
  ACCEPTED_CALLS.mode.mockClear();
}

function fixtureExpected(row: FixtureCase): Record<string, unknown> {
  if (row.expected !== undefined) return row.expected;
  const target = FIXTURE.cases.find((candidate) => candidate.id === row.expectedSameAs);
  if (target?.expected === undefined) throw new Error(`missing expected fixture: ${row.id}`);
  return target.expected;
}

function validRef(id = "rule:valid", revision = 1): Record<string, unknown> {
  return { kind: "context-rule", id, revision };
}

function validAlways(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ref: validRef(),
    identity: "agents",
    scopeDisplayPath: "",
    mode: "always",
    ...overrides,
  };
}

function validInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    rules: [validAlways()],
    targetDisplayPath: "pkg/file.ts",
    explicitlyRequestedRuleRefs: [],
    ...overrides,
  };
}

function expectSyntax(input: unknown): void {
  expect(resolveContextRulesV1(input)).toEqual({
    status: "error",
    code: "RULE_SYNTAX_INVALID",
  });
}

function expectScope(input: unknown): void {
  expect(resolveContextRulesV1(input)).toEqual({
    status: "error",
    code: "RULE_SCOPE_OUTSIDE_ROOT",
  });
}

function expectDeepFrozen(value: unknown, seen = new Set<object>()): void {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) return;
  if (seen.has(value)) return;
  seen.add(value);
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    expectDeepFrozen(Reflect.get(value, key), seen);
  }
}

describe("WO-ITEM-11-002-B resolveContextRulesV1", () => {
  it("uses the closed FX-ITEM-11-014 fixture and literal golden", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-11-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    for (const row of FIXTURE.cases) {
      expect(row.operation).toBe("resolve");
      expect(Object.keys(row)).toEqual(
        row.expected === undefined
          ? ["id", "operation", "input", "expectedSameAs"]
          : ["id", "operation", "input", "expected"],
      );
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    resetAcceptedCalls();
    const result = resolveContextRulesV1(structuredClone(row.input));
    expect(result).toEqual(fixtureExpected(row));
    expect(Object.isFrozen(result)).toBe(true);
    if (result.status === "ok") expectDeepFrozen(result);
  });

  it("calls classifyContextRuleModeV1 once per snapshot in input order", () => {
    resetAcceptedCalls();
    const row = FIXTURE.cases[0];
    if (row === undefined) throw new Error("missing golden fixture");
    const result = resolveContextRulesV1(structuredClone(row.input));
    expect(result.status).toBe("ok");
    expect(ACCEPTED_CALLS.mode).toHaveBeenCalledTimes(9);
    expect(ACCEPTED_CALLS.mode.mock.calls.map((call) => call[0])).toEqual([
      { mode: "glob" },
      { mode: "always" },
      { mode: "auto" },
      { mode: "always" },
      { mode: "manual" },
      { mode: "glob" },
      { mode: "always" },
      { mode: "auto" },
      { mode: "manual" },
    ]);
    for (const args of ACCEPTED_CALLS.mode.mock.calls) {
      expect(Object.keys(args[0] as object)).toEqual(["mode"]);
    }
  });

  it("is reorder-invariant for mixed modes, nested override, and fingerprints", () => {
    const golden = FIXTURE.cases[0];
    const reversed = FIXTURE.cases[1];
    if (golden === undefined || reversed === undefined) throw new Error("missing reorder fixtures");
    const first = resolveContextRulesV1(structuredClone(golden.input));
    const second = resolveContextRulesV1(structuredClone(reversed.input));
    expect(second).toEqual(first);
    expect(first).toEqual(fixtureExpected(golden));
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.value.rules.map((rule) => rule.identity)).toEqual([
      "auto-hit",
      "agents",
      "glob-src",
      "manual-req",
      "style",
    ]);
    expect(first.value.inputFingerprint.startsWith("sha256:")).toBe(true);
    expect(first.value.resolvedFingerprint.startsWith("sha256:")).toBe(true);
    expect(first.value.inputFingerprint).not.toBe(first.value.resolvedFingerprint);
  });

  it("returns detached deeply frozen winning rules, never a receipt or pack fingerprint", () => {
    const row = FIXTURE.cases[0];
    if (row === undefined) throw new Error("missing golden fixture");
    const input = structuredClone(row.input);
    const result = resolveContextRulesV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "rules",
      "inputFingerprint",
      "resolvedFingerprint",
    ]);
    expect(result.value).not.toHaveProperty("ref");
    expect(result.value).not.toHaveProperty("packFingerprint");
    expectDeepFrozen(result);

    const rules = input.rules as Record<string, unknown>[];
    const firstRule = rules[0];
    if (firstRule === undefined) throw new Error("missing input snapshot");
    (firstRule.ref as Record<string, unknown>).id = "rule:mutated";
    firstRule.identity = "mutated";
    rules.reverse();
    (input.explicitlyRequestedRuleRefs as unknown[]).reverse();
    input.targetDisplayPath = "mutated";
    expect(result).toEqual(fixtureExpected(row));
  });

  it("rejects the 257-rule and 257-explicit-ref caps before 002-A", () => {
    resetAcceptedCalls();
    expectSyntax(validInput({ rules: Array.from({ length: 257 }, validAlways) }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();

    resetAcceptedCalls();
    expectSyntax(
      validInput({
        explicitlyRequestedRuleRefs: Array.from({ length: 257 }, () => validRef()),
      }),
    );
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();
  });

  it("accepts the inclusive 256-rule cap with unique refs", () => {
    resetAcceptedCalls();
    const rules = Array.from({ length: 256 }, (_, index) =>
      validAlways({
        ref: validRef(`rule:${String(index)}`),
        identity: `id-${String(index)}`,
      }),
    );
    const result = resolveContextRulesV1(validInput({ rules, targetDisplayPath: "" }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.rules).toHaveLength(256);
    expect(ACCEPTED_CALLS.mode).toHaveBeenCalledTimes(256);
  });

  it("descriptor-safely rejects root, array, snapshot, and ref accessors before 002-A", () => {
    const getter = vi.fn(() => validAlways());
    const rootGetter = vi.fn(() => [validAlways()]);
    const root = {
      schemaVersion: 1,
      get rules() {
        return rootGetter();
      },
      targetDisplayPath: "pkg/file.ts",
      explicitlyRequestedRuleRefs: [],
    };

    const array = [validAlways()];
    Object.defineProperty(array, "0", { enumerable: true, get: getter });

    const snapshot = validAlways();
    Object.defineProperty(snapshot, "identity", { enumerable: true, get: getter });

    const refSnapshot = validAlways();
    Object.defineProperty(refSnapshot.ref, "id", { enumerable: true, get: getter });

    const explicit = [validRef()];
    Object.defineProperty(explicit, "0", { enumerable: true, get: getter });

    const target = validInput();
    Object.defineProperty(target, "targetDisplayPath", { enumerable: true, get: getter });

    for (const input of [
      root,
      validInput({ rules: array }),
      validInput({ rules: [snapshot] }),
      validInput({ rules: [refSnapshot] }),
      validInput({ explicitlyRequestedRuleRefs: explicit }),
      target,
    ]) {
      resetAcceptedCalls();
      expectSyntax(input);
      expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();
    }
    expect(rootGetter).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it("rejects holey, custom-prototype, named-key, and symbol-key arrays", () => {
    const holey = new Array(1);
    const customArray = [validAlways()];
    Object.setPrototypeOf(customArray, null);
    const namedArray = [validAlways()];
    Object.defineProperty(namedArray, "extra", {
      value: true,
      enumerable: true,
      configurable: true,
    });
    const symbolArray = [validAlways()];
    Object.defineProperty(symbolArray, Symbol("extra"), {
      value: true,
      enumerable: true,
      configurable: true,
    });

    for (const rules of [holey, customArray, namedArray, symbolArray]) {
      resetAcceptedCalls();
      expectSyntax(validInput({ rules }));
      expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();
    }

    const customSnapshot = Object.assign(Object.create(null) as object, validAlways());
    resetAcceptedCalls();
    expectSyntax(validInput({ rules: [customSnapshot] }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();
  });

  it("does not call 002-A when the target display path is outside root", () => {
    resetAcceptedCalls();
    expectScope(validInput({ targetDisplayPath: ".." }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();

    resetAcceptedCalls();
    expectScope(validInput({ targetDisplayPath: "/pkg" }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();

    resetAcceptedCalls();
    expectScope(validInput({ targetDisplayPath: "pkg//src" }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();

    resetAcceptedCalls();
    expectScope(validInput({ targetDisplayPath: "pkg/../src" }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();

    resetAcceptedCalls();
    expectScope(validInput({ targetDisplayPath: "pkg/." }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();

    resetAcceptedCalls();
    expectScope(validInput({ targetDisplayPath: "pkg\\" }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();

    resetAcceptedCalls();
    expectScope(validInput({ targetDisplayPath: "a".repeat(4352) }));
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();
  });

  it("calls 002-A before rejecting a malformed snapshot scope path", () => {
    resetAcceptedCalls();
    expectScope(validInput({ rules: [validAlways({ scopeDisplayPath: ".." })] }));
    expect(ACCEPTED_CALLS.mode).toHaveBeenCalledTimes(1);
    expect(ACCEPTED_CALLS.mode).toHaveBeenCalledWith({ mode: "always" });
  });

  it("stops at the first 002-A failure without inspecting a later snapshot", () => {
    const first = validAlways({ mode: "never" });
    const second = validAlways({ ref: validRef("rule:second") });
    const laterGetter = vi.fn(() => "always");
    Object.defineProperty(second, "mode", { enumerable: true, get: laterGetter });

    resetAcceptedCalls();
    expectSyntax(validInput({ rules: [first, second] }));
    expect(ACCEPTED_CALLS.mode).toHaveBeenCalledTimes(1);
    expect(laterGetter).not.toHaveBeenCalled();
  });

  it("rejects duplicate snapshot refs and duplicate explicit refs", () => {
    resetAcceptedCalls();
    expectSyntax(
      validInput({
        rules: [validAlways(), validAlways({ identity: "other" })],
      }),
    );
    expect(ACCEPTED_CALLS.mode).toHaveBeenCalledTimes(2);

    resetAcceptedCalls();
    expectSyntax(
      validInput({
        explicitlyRequestedRuleRefs: [validRef("rule:dup"), validRef("rule:dup")],
      }),
    );
    expect(ACCEPTED_CALLS.mode).not.toHaveBeenCalled();
  });

  it("skips explicit refs that are absent from snapshots", () => {
    resetAcceptedCalls();
    const result = resolveContextRulesV1(
      validInput({
        rules: [validAlways()],
        targetDisplayPath: "",
        explicitlyRequestedRuleRefs: [validRef("rule:missing")],
      }),
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.rules).toEqual([
      {
        ref: validRef(),
        identity: "agents",
        scopeDisplayPath: "",
        mode: "always",
      },
    ]);
  });

  it("rejects invalid identity, boolean stand-ins, and extra mode keys after 002-A", () => {
    const nul = validAlways({ identity: "bad\u0000id" });
    const unpaired = validAlways({ identity: "\ud800" });
    const tooLong = validAlways({ identity: "x".repeat(257) });
    const empty = validAlways({ identity: "" });
    const globOne = validAlways({
      mode: "glob",
      globMatches: 1,
    });
    const autoZero = validAlways({
      mode: "auto",
      autoApplies: 0,
    });
    const alwaysAuto = validAlways({ autoApplies: true });

    for (const snapshot of [nul, unpaired, tooLong, empty, globOne, autoZero, alwaysAuto]) {
      resetAcceptedCalls();
      expectSyntax(validInput({ rules: [snapshot] }));
      expect(ACCEPTED_CALLS.mode).toHaveBeenCalledTimes(1);
    }
  });

  it("stays a pure internal resolver with no foreign I/O surface", () => {
    expect(SOURCE).toContain("classifyContextRuleModeV1");
    expect(SOURCE).toContain("requireCanonicalExactRefBytes");
    expect(SOURCE).toContain("resolveContextRulesV1");
    expect(SOURCE).not.toContain("RULE_MODE_INVALID");
    for (const forbidden of [
      "AtomicStore",
      "Date",
      "Clock",
      "TokenizerPort",
      "session/",
      "model/",
      "host/",
      "policy/",
      "context-source/",
      "public/",
    ]) {
      expect(SOURCE).not.toContain(forbidden);
    }
  });
});
