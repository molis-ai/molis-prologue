import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const ACCEPTED_CALLS = vi.hoisted(() => ({
  classification: vi.fn(),
  provenance: vi.fn(),
  tokenCount: vi.fn(),
  reducer: vi.fn(),
  order: [] as string[],
}));

vi.mock("../../../src/agent/core/domain/classification.js", async () => {
  const actual = await vi.importActual<
    typeof import("../../../src/agent/core/domain/classification.js")
  >("../../../src/agent/core/domain/classification.js");
  return {
    ...actual,
    classifyContextClassificationV1: (
      ...args: Parameters<typeof actual.classifyContextClassificationV1>
    ) => {
      ACCEPTED_CALLS.classification(...args);
      ACCEPTED_CALLS.order.push("classification");
      return actual.classifyContextClassificationV1(...args);
    },
  };
});

vi.mock("../../../src/agent/core/domain/provenance-kind.js", async () => {
  const actual = await vi.importActual<
    typeof import("../../../src/agent/core/domain/provenance-kind.js")
  >("../../../src/agent/core/domain/provenance-kind.js");
  return {
    ...actual,
    classifyContextProvenanceKindV1: (
      ...args: Parameters<typeof actual.classifyContextProvenanceKindV1>
    ) => {
      ACCEPTED_CALLS.provenance(...args);
      ACCEPTED_CALLS.order.push("provenance");
      return actual.classifyContextProvenanceKindV1(...args);
    },
  };
});

vi.mock("../../../src/agent/core/domain/token-count-result.js", async () => {
  const actual = await vi.importActual<
    typeof import("../../../src/agent/core/domain/token-count-result.js")
  >("../../../src/agent/core/domain/token-count-result.js");
  return {
    ...actual,
    validateTokenCountResultV1: (
      ...args: Parameters<typeof actual.validateTokenCountResultV1>
    ) => {
      ACCEPTED_CALLS.tokenCount(...args);
      ACCEPTED_CALLS.order.push("token-count");
      return actual.validateTokenCountResultV1(...args);
    },
  };
});

vi.mock("../../../src/agent/core/domain/context-pack.js", async () => {
  const actual = await vi.importActual<typeof import("../../../src/agent/core/domain/context-pack.js")>(
    "../../../src/agent/core/domain/context-pack.js",
  );
  return {
    ...actual,
    reduceContextPackV1: (...args: Parameters<typeof actual.reduceContextPackV1>) => {
      ACCEPTED_CALLS.reducer(...args);
      ACCEPTED_CALLS.order.push("reducer");
      return actual.reduceContextPackV1(...args);
    },
  };
});

import { buildPreparedContextPackV1 } from "../../../src/agent/core/application/context-pack-builder.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "build";
  input: Record<string, unknown>;
  expected?: Record<string, unknown>;
  expectedSameAs?: string;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-11-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-11/context-pack-builder.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/context-pack-builder.ts", import.meta.url),
  "utf8",
);

const CASE_IDS = Object.freeze([
  "mixed-candidates-golden",
  "mixed-candidates-reversed",
  "required-single-overflow",
  "required-sum-overflow",
  "invalid-exact-ref",
  "invalid-classification",
  "invalid-provenance",
  "invalid-token-count",
  "duplicate-candidate",
]);

function resetAcceptedCalls(): void {
  ACCEPTED_CALLS.classification.mockClear();
  ACCEPTED_CALLS.provenance.mockClear();
  ACCEPTED_CALLS.tokenCount.mockClear();
  ACCEPTED_CALLS.reducer.mockClear();
  ACCEPTED_CALLS.order.length = 0;
}

function fixtureExpected(row: FixtureCase): Record<string, unknown> {
  if (row.expected !== undefined) return row.expected;
  const target = FIXTURE.cases.find((candidate) => candidate.id === row.expectedSameAs);
  if (target?.expected === undefined) throw new Error(`missing expected fixture: ${row.id}`);
  return target.expected;
}

function validCandidate(): Record<string, unknown> {
  return {
    sourceRef: { kind: "context-source", id: "source:valid", revision: 1 },
    resourceRef: { kind: "result-resource", id: "resource:valid", revision: 1 },
    tier: 4,
    required: false,
    priority: 0,
    provenanceKind: "rule",
    provenanceCode: "valid",
    classification: "public",
    tokenCount: { tokens: 1, quality: "exact", tokenizerFingerprint: "tok-v1" },
  };
}

function validInput(candidates: unknown[] = [validCandidate()]): Record<string, unknown> {
  return {
    schemaVersion: 1,
    candidates,
    budget: { maxTokens: 100, reservedOutputTokens: 10 },
  };
}

function expectInputInvalid(input: unknown): void {
  expect(buildPreparedContextPackV1(input as never)).toEqual({
    status: "error",
    code: "CONTEXT_PACK_INPUT_INVALID",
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

describe("WO-ITEM-11-001-E buildPreparedContextPackV1", () => {
  it("uses the closed FX-ITEM-11-013 fixture and literal golden", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-11-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    for (const row of FIXTURE.cases) {
      expect(row.operation).toBe("build");
      expect(Object.keys(row)).toEqual(
        row.expected === undefined
          ? ["id", "operation", "input", "expectedSameAs"]
          : ["id", "operation", "input", "expected"],
      );
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    resetAcceptedCalls();
    const result = buildPreparedContextPackV1(structuredClone(row.input) as never);
    expect(result).toEqual(fixtureExpected(row));
    expect(Object.isFrozen(result)).toBe(true);
    if (result.status === "ok") expectDeepFrozen(result);
  });

  it("calls all accepted validators per input index and the reducer exactly once", () => {
    resetAcceptedCalls();
    const row = FIXTURE.cases[0];
    if (row === undefined) throw new Error("missing golden fixture");
    const result = buildPreparedContextPackV1(structuredClone(row.input) as never);
    expect(result.status).toBe("ok");
    expect(ACCEPTED_CALLS.classification).toHaveBeenCalledTimes(3);
    expect(ACCEPTED_CALLS.provenance).toHaveBeenCalledTimes(3);
    expect(ACCEPTED_CALLS.tokenCount).toHaveBeenCalledTimes(3);
    expect(ACCEPTED_CALLS.reducer).toHaveBeenCalledTimes(1);
    expect(ACCEPTED_CALLS.order).toEqual([
      "classification",
      "provenance",
      "token-count",
      "classification",
      "provenance",
      "token-count",
      "classification",
      "provenance",
      "token-count",
      "reducer",
    ]);
  });

  it("is reorder-invariant and preserves estimated token metadata", () => {
    const golden = FIXTURE.cases[0];
    const reversed = FIXTURE.cases[1];
    if (golden === undefined || reversed === undefined) throw new Error("missing reorder fixtures");
    const first = buildPreparedContextPackV1(structuredClone(golden.input) as never);
    const second = buildPreparedContextPackV1(structuredClone(reversed.input) as never);
    expect(second).toEqual(first);
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.value.entries[1]?.tokenCount).toEqual({
      tokens: 30,
      quality: "estimated",
      tokenizerFingerprint: "tok-est-v1",
    });
    expect(first.value.omitted).toEqual([
      { tier: 4, reasonCode: "budget", count: 1, tokens: 60 },
    ]);
  });

  it("returns detached deeply frozen prepared metadata, never a final ContextPack", () => {
    const row = FIXTURE.cases[0];
    if (row === undefined) throw new Error("missing golden fixture");
    const input = structuredClone(row.input);
    const result = buildPreparedContextPackV1(input as never);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "entries",
      "omitted",
      "totalTokens",
      "inputFingerprint",
      "preparedPackFingerprint",
    ]);
    expect(result.value).not.toHaveProperty("ref");
    expect(result.value).not.toHaveProperty("packFingerprint");
    expectDeepFrozen(result);

    const candidates = input.candidates as Record<string, unknown>[];
    const firstCandidate = candidates[0];
    if (firstCandidate === undefined) throw new Error("missing input candidate");
    (firstCandidate.sourceRef as Record<string, unknown>).id = "source:mutated";
    (firstCandidate.tokenCount as Record<string, unknown>).tokens = 999;
    candidates.reverse();
    (input.budget as Record<string, unknown>).maxTokens = 1;
    expect(result).toEqual(fixtureExpected(row));
  });

  it("rejects the 513-candidate cap before accepted validators", () => {
    resetAcceptedCalls();
    expectInputInvalid(validInput(Array.from({ length: 513 }, validCandidate)));
    expect(ACCEPTED_CALLS.classification).not.toHaveBeenCalled();
    expect(ACCEPTED_CALLS.provenance).not.toHaveBeenCalled();
    expect(ACCEPTED_CALLS.tokenCount).not.toHaveBeenCalled();
    expect(ACCEPTED_CALLS.reducer).not.toHaveBeenCalled();
  });

  it("descriptor-safely rejects root, array, candidate, ref, token, and budget accessors", () => {
    const getter = vi.fn(() => validCandidate());
    const rootGetter = vi.fn(() => [validCandidate()]);
    const root = {
      schemaVersion: 1,
      get candidates() {
        return rootGetter();
      },
      budget: { maxTokens: 100, reservedOutputTokens: 10 },
    };

    const array = [validCandidate()];
    Object.defineProperty(array, "0", { enumerable: true, get: getter });

    const candidate = validCandidate();
    Object.defineProperty(candidate, "priority", { enumerable: true, get: getter });

    const refCandidate = validCandidate();
    Object.defineProperty(refCandidate.sourceRef, "id", { enumerable: true, get: getter });

    const tokenCandidate = validCandidate();
    Object.defineProperty(tokenCandidate.tokenCount, "tokens", { enumerable: true, get: getter });

    const budget = { maxTokens: 100, reservedOutputTokens: 10 };
    Object.defineProperty(budget, "maxTokens", { enumerable: true, get: getter });

    for (const input of [
      root,
      validInput(array),
      validInput([candidate]),
      validInput([refCandidate]),
      validInput([tokenCandidate]),
      { schemaVersion: 1, candidates: [validCandidate()], budget },
    ]) {
      resetAcceptedCalls();
      expectInputInvalid(input);
      expect(ACCEPTED_CALLS.classification).not.toHaveBeenCalled();
      expect(ACCEPTED_CALLS.reducer).not.toHaveBeenCalled();
    }
    expect(rootGetter).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it("rejects holey, custom-prototype, named-key, and symbol-key arrays", () => {
    const holey = new Array(1);
    const customArray = [validCandidate()];
    Object.setPrototypeOf(customArray, null);
    const namedArray = [validCandidate()];
    Object.defineProperty(namedArray, "extra", {
      value: true,
      enumerable: true,
      configurable: true,
    });
    const symbolArray = [validCandidate()];
    Object.defineProperty(symbolArray, Symbol("extra"), {
      value: true,
      enumerable: true,
      configurable: true,
    });

    for (const candidates of [holey, customArray, namedArray, symbolArray]) {
      resetAcceptedCalls();
      expectInputInvalid(validInput(candidates));
      expect(ACCEPTED_CALLS.classification).not.toHaveBeenCalled();
      expect(ACCEPTED_CALLS.reducer).not.toHaveBeenCalled();
    }

    const customCandidate = Object.assign(Object.create(null) as object, validCandidate());
    resetAcceptedCalls();
    expectInputInvalid(validInput([customCandidate]));
    expect(ACCEPTED_CALLS.classification).not.toHaveBeenCalled();
  });

  it("stops at the first accepted-validator failure without inspecting a later candidate", () => {
    const first = validCandidate();
    first.classification = "secret";
    const second = validCandidate();
    const laterGetter = vi.fn(() => "public");
    Object.defineProperty(second, "classification", { enumerable: true, get: laterGetter });

    resetAcceptedCalls();
    expectInputInvalid(validInput([first, second]));
    expect(ACCEPTED_CALLS.classification).toHaveBeenCalledTimes(1);
    expect(ACCEPTED_CALLS.provenance).not.toHaveBeenCalled();
    expect(ACCEPTED_CALLS.tokenCount).not.toHaveBeenCalled();
    expect(ACCEPTED_CALLS.reducer).not.toHaveBeenCalled();
    expect(laterGetter).not.toHaveBeenCalled();
  });

  it("validates bounded UTF-8 provenanceCode and safe integer fields", () => {
    const nul = validCandidate();
    nul.provenanceCode = "bad\u0000code";
    const unpaired = validCandidate();
    unpaired.provenanceCode = "\ud800";
    const tooLong = validCandidate();
    tooLong.provenanceCode = "x".repeat(257);
    const negativeZero = validCandidate();
    negativeZero.priority = -0;
    const optionalTierOne = validCandidate();
    optionalTierOne.tier = 1;

    for (const candidate of [nul, unpaired, tooLong, negativeZero, optionalTierOne]) {
      resetAcceptedCalls();
      expectInputInvalid(validInput([candidate]));
      expect(ACCEPTED_CALLS.classification).not.toHaveBeenCalled();
      expect(ACCEPTED_CALLS.reducer).not.toHaveBeenCalled();
    }
  });

  it("preserves reducer budget and overflow errors", () => {
    resetAcceptedCalls();
    expect(buildPreparedContextPackV1(validInput([]) as never)).toEqual({
      status: "ok",
      value: expect.objectContaining({ totalTokens: 0 }),
    });

    expect(
      buildPreparedContextPackV1({
        schemaVersion: 1,
        candidates: [],
        budget: { maxTokens: 10, reservedOutputTokens: 10 },
      }),
    ).toEqual({ status: "error", code: "CONTEXT_BUDGET_INVALID" });

    const first = validCandidate();
    first.required = true;
    first.tier = 1;
    first.tokenCount = {
      tokens: Number.MAX_SAFE_INTEGER,
      quality: "exact",
      tokenizerFingerprint: "tok-v1",
    };
    const second = structuredClone(first);
    (second.sourceRef as Record<string, unknown>).id = "source:second";
    (second.resourceRef as Record<string, unknown>).id = "resource:second";
    expect(
      buildPreparedContextPackV1({
        schemaVersion: 1,
        candidates: [first, second],
        budget: { maxTokens: Number.MAX_SAFE_INTEGER, reservedOutputTokens: 0 },
      } as never),
    ).toEqual({ status: "error", code: "TOKEN_COUNT_OVERFLOW" });
  });

  it("stays a pure internal prepared builder with no foreign I/O surface", () => {
    expect(SOURCE).toContain("classifyContextClassificationV1");
    expect(SOURCE).toContain("classifyContextProvenanceKindV1");
    expect(SOURCE).toContain("validateTokenCountResultV1");
    expect(SOURCE).toContain("reduceContextPackV1");
    for (const forbidden of [
      "AtomicStore",
      "Date",
      "Clock",
      "TokenizerPort",
      "session/",
      "model/",
      "host/",
      "public/",
      "packFingerprint:",
    ]) {
      expect(SOURCE).not.toContain(forbidden);
    }
  });
});
