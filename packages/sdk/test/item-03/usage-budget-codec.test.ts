import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  decodeUsageBudgetLimitStoredRecordV1,
  encodeUsageBudgetLimitStoredRecordV1,
  type UsageBudgetLimitLiveV1,
  type UsageBudgetLimitStoredRecordV1,
} from "../../src/model/extensions/usage-budget/domain/usage-budget-codec.js";
import type { UsageDomainError } from "../../src/model/core/domain/usage.js";

type Expected = Readonly<{
  maxCostMicros?: string | null;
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
  fixtureId: "FX-ITEM-03-049";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../fixtures/item-03/usage-budget-codec-v1.json", import.meta.url);
const FIXTURE_TEXT = readFileSync(FIXTURE_URL, "utf8");
const FIXTURE = JSON.parse(FIXTURE_TEXT) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/extensions/usage-budget/domain/usage-budget-codec.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "known-zero",
  "known-canonical",
  "known-max",
  "unknown-null",
  "leading-zero",
  "signed-plus",
  "decimal-point",
  "exponent",
  "twenty-one-digits",
  "bigint-live",
  "unknown-with-zero-string",
  "encode-extra-key",
] as const;
const CANONICAL_DECIMAL = /^(0|[1-9][0-9]{0,19})$/;

function asLive(input: Record<string, unknown>): UsageBudgetLimitLiveV1 {
  if (input.maxCostMicros === null) return Object.freeze({ maxCostMicros: null });
  return Object.freeze({ maxCostMicros: BigInt(input.maxCostMicros as string) });
}

function asDecodeInput(row: FixtureCase): unknown {
  if (row.amountMicrosAs !== "bigint") return row.input;
  return { maxCostMicros: BigInt(row.input.maxCostMicros as string) };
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

describe("FX-ITEM-03-049 usage budget limit stored-record", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-049");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(FIXTURE_TEXT).not.toMatch(
      /authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//,
    );
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.path === "encode") {
      expect(row.expected.code).toBe("MODEL_INPUT_INVALID");
      expectDomainCode(() => encodeUsageBudgetLimitStoredRecordV1(row.input), "MODEL_INPUT_INVALID");
      return;
    }
    if (row.path === "decode") {
      expect(row.expected.code).toBe("STORAGE_CORRUPT");
      expectDomainCode(() => decodeUsageBudgetLimitStoredRecordV1(asDecodeInput(row)), "STORAGE_CORRUPT");
      return;
    }
    const live = asLive(row.input);
    const encoded = encodeUsageBudgetLimitStoredRecordV1(live);
    const encodedAgain = encodeUsageBudgetLimitStoredRecordV1(live);
    expect(Object.isFrozen(encoded)).toBe(true);
    expect(encoded).toEqual(encodedAgain);
    expect(encoded.maxCostMicros).toBe(encodedAgain.maxCostMicros);
    const decoded = decodeUsageBudgetLimitStoredRecordV1(encoded);
    expect(Object.isFrozen(decoded)).toBe(true);
    const reencoded = encodeUsageBudgetLimitStoredRecordV1(decoded);
    expect(reencoded.maxCostMicros).toBe(encoded.maxCostMicros);
    const fromStored = decodeUsageBudgetLimitStoredRecordV1(row.input);
    expect(encodeUsageBudgetLimitStoredRecordV1(fromStored).maxCostMicros).toBe(row.input.maxCostMicros);
    if (row.expected.maxCostMicros === null) {
      expect(encoded.maxCostMicros).toBeNull();
      expect(decoded.maxCostMicros).toBeNull();
      expect(JSON.stringify(encoded)).toContain('"maxCostMicros":null');
      expect(JSON.stringify(encoded)).not.toContain('"maxCostMicros":"0"');
      return;
    }
    const amountText = row.expected.maxCostMicros as string;
    expect(CANONICAL_DECIMAL.test(amountText)).toBe(true);
    expect((encoded as UsageBudgetLimitStoredRecordV1).maxCostMicros).toBe(amountText);
    expect((decoded as UsageBudgetLimitLiveV1).maxCostMicros).toBe(BigInt(amountText));
  });

  it("decode extra-key is STORAGE_CORRUPT", () => {
    expectDomainCode(
      () => decodeUsageBudgetLimitStoredRecordV1({ maxCostMicros: "1", ledger: true }),
      "STORAGE_CORRUPT",
    );
  });

  it("root accessors fail closed", () => {
    const encodeInput: Record<string, unknown> = {};
    Object.defineProperty(encodeInput, "maxCostMicros", {
      enumerable: true,
      get: () => 1n,
    });
    expectDomainCode(() => encodeUsageBudgetLimitStoredRecordV1(encodeInput), "MODEL_INPUT_INVALID");
    const decodeInput: Record<string, unknown> = {};
    Object.defineProperty(decodeInput, "maxCostMicros", {
      enumerable: true,
      get: () => "1",
    });
    expectDomainCode(() => decodeUsageBudgetLimitStoredRecordV1(decodeInput), "STORAGE_CORRUPT");
  });

  it("Proxy get trap is not used", () => {
    let gets = 0;
    const live = new Proxy(
      { maxCostMicros: 1n },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    encodeUsageBudgetLimitStoredRecordV1(live);
    expect(gets).toBe(0);
  });

  it("unknown number/bigint zero is STORAGE_CORRUPT on decode", () => {
    expectDomainCode(() => decodeUsageBudgetLimitStoredRecordV1({ maxCostMicros: 0 }), "STORAGE_CORRUPT");
    expectDomainCode(() => decodeUsageBudgetLimitStoredRecordV1({ maxCostMicros: 0n }), "STORAGE_CORRUPT");
  });

  it("encode live string/number is MODEL_INPUT_INVALID", () => {
    expectDomainCode(() => encodeUsageBudgetLimitStoredRecordV1({ maxCostMicros: "1" }), "MODEL_INPUT_INVALID");
    expectDomainCode(() => encodeUsageBudgetLimitStoredRecordV1({ maxCostMicros: 1 }), "MODEL_INPUT_INVALID");
  });

  it("signed-minus decode is STORAGE_CORRUPT", () => {
    expectDomainCode(() => decodeUsageBudgetLimitStoredRecordV1({ maxCostMicros: "-1" }), "STORAGE_CORRUPT");
  });

  it("source copies 013-C grammar and stays domain-only", () => {
    expect(SOURCE).toContain("encodeUsageBudgetLimitStoredRecordV1");
    expect(SOURCE).toContain("decodeUsageBudgetLimitStoredRecordV1");
    expect(SOURCE).toContain("/^(0|[1-9][0-9]{0,19})$/");
    expect(SOURCE).toContain("99999999999999999999n");
    expect(SOURCE).toContain('import { createUsageDomainError } from "../../../core/domain/usage.js"');
    expect(SOURCE).not.toContain("appendOnce");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("reserveEffective");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("new Date");
  });
});
