import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  decodeUsageBudgetLimitsStoredV1,
  encodeUsageBudgetLimitsStoredV1,
  validateUsageBudgetLimitsV1,
  type UsageBudgetLimitsLiveV1,
  type UsageBudgetLimitsStoredV1,
} from "../../src/model/extensions/usage-budget/domain/usage-budget-limits.js";
import type { UsageDomainError } from "../../src/model/core/domain/usage.js";

type Expected = Readonly<{
  maxInputTokens?: number;
  maxOutputTokens?: number;
  maxTotalTokens?: number;
  maxCostMicros?: string;
  code?: "MODEL_INPUT_INVALID" | "STORAGE_CORRUPT";
}>;

type FixtureCase = Readonly<{
  id: string;
  path: "round-trip" | "decode" | "encode";
  amountMicrosAs?: "bigint";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-050";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../fixtures/item-03/usage-budget-limits-v1.json", import.meta.url);
const FIXTURE_TEXT = readFileSync(FIXTURE_URL, "utf8");
const FIXTURE = JSON.parse(FIXTURE_TEXT) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/extensions/usage-budget/domain/usage-budget-limits.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "input-only-min",
  "output-only-max",
  "total-only",
  "cost-only-min",
  "four-keys",
  "total-tighter-than-sum",
  "empty-limits",
  "extra-key",
  "cost-zero-live",
  "token-zero",
  "overflow-input-output",
  "total-lt-input",
  "decode-empty",
  "decode-cost-zero",
] as const;

function asLive(input: Record<string, unknown>): UsageBudgetLimitsLiveV1 {
  const live: {
    maxInputTokens?: number;
    maxOutputTokens?: number;
    maxTotalTokens?: number;
    maxCostMicros?: bigint;
  } = {};
  if (input.maxInputTokens !== undefined) live.maxInputTokens = input.maxInputTokens as number;
  if (input.maxOutputTokens !== undefined) live.maxOutputTokens = input.maxOutputTokens as number;
  if (input.maxTotalTokens !== undefined) live.maxTotalTokens = input.maxTotalTokens as number;
  if (input.maxCostMicros !== undefined) live.maxCostMicros = BigInt(input.maxCostMicros as string);
  return Object.freeze(live);
}

function asEncodeInput(row: FixtureCase): unknown {
  if (row.amountMicrosAs !== "bigint") return row.input;
  const live: Record<string, unknown> = { ...row.input };
  live.maxCostMicros = BigInt(row.input.maxCostMicros as string);
  return live;
}

function expectDomainCode(
  run: () => unknown,
  code: "MODEL_INPUT_INVALID" | "STORAGE_CORRUPT",
): void {
  expect(run).toThrowError(
    expect.objectContaining({
      name: "ModelDomainError",
      code,
      message: code,
      retry: "never",
      recovery: code === "STORAGE_CORRUPT" ? "manual_storage_repair" : "fix_input",
    }),
  );
  try {
    run();
  } catch (error) {
    const thrown = error as UsageDomainError;
    expect(thrown.message).toBe(thrown.code);
    return;
  }
  expect.fail("expected domain error");
}

function expectFrozenEqual(
  actual: UsageBudgetLimitsStoredV1 | UsageBudgetLimitsLiveV1,
  expected: Expected,
): void {
  expect(Object.isFrozen(actual)).toBe(true);
  expect(Object.keys(actual)).toEqual(
    ["maxInputTokens", "maxOutputTokens", "maxTotalTokens", "maxCostMicros"].filter(
      (key) => expected[key as keyof Expected] !== undefined,
    ),
  );
  if (expected.maxInputTokens !== undefined) {
    expect((actual as UsageBudgetLimitsStoredV1).maxInputTokens).toBe(expected.maxInputTokens);
  }
  if (expected.maxOutputTokens !== undefined) {
    expect((actual as UsageBudgetLimitsStoredV1).maxOutputTokens).toBe(expected.maxOutputTokens);
  }
  if (expected.maxTotalTokens !== undefined) {
    expect((actual as UsageBudgetLimitsStoredV1).maxTotalTokens).toBe(expected.maxTotalTokens);
  }
}

describe("FX-ITEM-03-050 usage budget limits envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-050");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(FIXTURE_TEXT).not.toMatch(
      /authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//,
    );
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.path === "encode") {
      expect(row.expected.code).toBe("MODEL_INPUT_INVALID");
      expectDomainCode(() => encodeUsageBudgetLimitsStoredV1(asEncodeInput(row)), "MODEL_INPUT_INVALID");
      expectDomainCode(() => validateUsageBudgetLimitsV1(asEncodeInput(row)), "MODEL_INPUT_INVALID");
      return;
    }
    if (row.path === "decode") {
      expect(row.expected.code).toBe("STORAGE_CORRUPT");
      expectDomainCode(() => decodeUsageBudgetLimitsStoredV1(row.input), "STORAGE_CORRUPT");
      return;
    }
    const live = asLive(row.input);
    const validated = validateUsageBudgetLimitsV1(live);
    expect(Object.isFrozen(validated)).toBe(true);
    const encoded = encodeUsageBudgetLimitsStoredV1(live);
    const encodedAgain = encodeUsageBudgetLimitsStoredV1(live);
    expect(Object.isFrozen(encoded)).toBe(true);
    expect(encoded).toEqual(encodedAgain);
    expectFrozenEqual(encoded, row.expected);
    if (row.expected.maxCostMicros !== undefined) {
      expect(encoded.maxCostMicros).toBe(row.expected.maxCostMicros);
      expect(encoded.maxCostMicros).toBe(encodedAgain.maxCostMicros);
    }
    const decoded = decodeUsageBudgetLimitsStoredV1(encoded);
    expect(Object.isFrozen(decoded)).toBe(true);
    const reencoded = encodeUsageBudgetLimitsStoredV1(decoded);
    expect(reencoded).toEqual(encoded);
    if (row.expected.maxCostMicros !== undefined) {
      expect(decoded.maxCostMicros).toBe(BigInt(row.expected.maxCostMicros));
      expect(reencoded.maxCostMicros).toBe(encoded.maxCostMicros);
    }
    const fromStored = decodeUsageBudgetLimitsStoredV1(row.input);
    expect(encodeUsageBudgetLimitsStoredV1(fromStored)).toEqual(encoded);
  });

  it("decode extra-key is STORAGE_CORRUPT", () => {
    expectDomainCode(
      () => decodeUsageBudgetLimitsStoredV1({ maxInputTokens: 1, ledger: true }),
      "STORAGE_CORRUPT",
    );
  });

  it("root accessors fail closed", () => {
    const encodeInput: Record<string, unknown> = {};
    Object.defineProperty(encodeInput, "maxInputTokens", {
      enumerable: true,
      get: () => 1,
    });
    expectDomainCode(() => encodeUsageBudgetLimitsStoredV1(encodeInput), "MODEL_INPUT_INVALID");
    const decodeInput: Record<string, unknown> = {};
    Object.defineProperty(decodeInput, "maxInputTokens", {
      enumerable: true,
      get: () => 1,
    });
    expectDomainCode(() => decodeUsageBudgetLimitsStoredV1(decodeInput), "STORAGE_CORRUPT");
  });

  it("Proxy get trap is not used", () => {
    let gets = 0;
    const live = new Proxy(
      { maxInputTokens: 1 },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    encodeUsageBudgetLimitsStoredV1(live);
    expect(gets).toBe(0);
  });

  it("undefined-as-field is rejected", () => {
    const live: Record<string, unknown> = {};
    Object.defineProperty(live, "maxInputTokens", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: undefined,
    });
    expectDomainCode(() => encodeUsageBudgetLimitsStoredV1(live), "MODEL_INPUT_INVALID");
    expectDomainCode(() => decodeUsageBudgetLimitsStoredV1(live), "STORAGE_CORRUPT");
  });

  it("token -0 / float / string is MODEL_INPUT_INVALID", () => {
    expectDomainCode(() => encodeUsageBudgetLimitsStoredV1({ maxInputTokens: -0 }), "MODEL_INPUT_INVALID");
    expectDomainCode(() => encodeUsageBudgetLimitsStoredV1({ maxInputTokens: 1.5 }), "MODEL_INPUT_INVALID");
    expectDomainCode(() => encodeUsageBudgetLimitsStoredV1({ maxInputTokens: "1" }), "MODEL_INPUT_INVALID");
  });

  it("live cost null is MODEL_INPUT_INVALID; stored cost null is STORAGE_CORRUPT", () => {
    expectDomainCode(() => encodeUsageBudgetLimitsStoredV1({ maxCostMicros: null }), "MODEL_INPUT_INVALID");
    expectDomainCode(() => decodeUsageBudgetLimitsStoredV1({ maxCostMicros: null }), "STORAGE_CORRUPT");
  });

  it("decode leading-zero cost goes through 017-A as STORAGE_CORRUPT", () => {
    expectDomainCode(() => decodeUsageBudgetLimitsStoredV1({ maxCostMicros: "01" }), "STORAGE_CORRUPT");
  });

  it("total less than output is MODEL_INPUT_INVALID", () => {
    expectDomainCode(
      () => encodeUsageBudgetLimitsStoredV1({ maxOutputTokens: 5, maxTotalTokens: 4 }),
      "MODEL_INPUT_INVALID",
    );
  });

  it("source calls 017-A and stays domain-only", () => {
    expect(SOURCE).toContain("validateUsageBudgetLimitsV1");
    expect(SOURCE).toContain("encodeUsageBudgetLimitsStoredV1");
    expect(SOURCE).toContain("decodeUsageBudgetLimitsStoredV1");
    expect(SOURCE).toContain("encodeUsageBudgetLimitStoredRecordV1");
    expect(SOURCE).toContain("decodeUsageBudgetLimitStoredRecordV1");
    expect(SOURCE).toContain('from "./usage-budget-codec.js"');
    expect(SOURCE).toContain('import { createUsageDomainError } from "../../../core/domain/usage.js"');
    expect(SOURCE).toContain("9007199254740991");
    expect(SOURCE).toContain("99999999999999999999n");
    expect(SOURCE).not.toContain("appendOnce");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("reserveEffective");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toMatch(/_\d/);
  });
});
