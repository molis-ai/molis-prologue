import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  decodeUsageBudgetAccountingStoredV1,
  encodeUsageBudgetAccountingStoredV1,
} from "../../src/model/extensions/usage-budget/domain/usage-budget-accounting.js";
import type { UsageDomainError } from "../../src/model/core/domain/usage.js";

type Expected = Readonly<{
  costMicros?: string;
  totalTokens?: number;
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
  fixtureId: "FX-ITEM-03-052";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/usage-budget-accounting-v1.json", import.meta.url), "utf8"),
) as Fixture;
const FIXTURE_TEXT = readFileSync(
  new URL("../fixtures/item-03/usage-budget-accounting-v1.json", import.meta.url),
  "utf8",
);
const SOURCE = readFileSync(
  new URL("../../src/model/extensions/usage-budget/domain/usage-budget-accounting.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "known-zero",
  "known-canonical",
  "known-max-cost",
  "empty-object",
  "extra-key",
  "negative-count",
  "decode-null-cost",
  "decode-leading-zero",
  "decode-bad-digest",
  "decode-extra",
] as const;

function asLive(input: Record<string, unknown>): Record<string, unknown> {
  if (input.costMicros === undefined || input.costMicros === null) return input;
  return { ...input, costMicros: BigInt(input.costMicros as string) };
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
    expect((error as UsageDomainError).message).toBe((error as UsageDomainError).code);
    return;
  }
  expect.fail("expected domain error");
}

describe("FX-ITEM-03-052 usage budget accounting envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-052");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(FIXTURE_TEXT).not.toMatch(
      /authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//,
    );
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.path === "encode") {
      expectDomainCode(() => encodeUsageBudgetAccountingStoredV1(asLive(row.input)), "MODEL_INPUT_INVALID");
      return;
    }
    if (row.path === "decode") {
      expectDomainCode(() => decodeUsageBudgetAccountingStoredV1(row.input), "STORAGE_CORRUPT");
      return;
    }
    const live = asLive(row.input);
    const encoded = encodeUsageBudgetAccountingStoredV1(live);
    const encodedAgain = encodeUsageBudgetAccountingStoredV1(live);
    expect(Object.isFrozen(encoded)).toBe(true);
    expect(encoded).toEqual(encodedAgain);
    expect(encoded.costMicros).toBe(row.expected.costMicros);
    if (row.expected.totalTokens !== undefined) {
      expect(encoded.totalTokens).toBe(row.expected.totalTokens);
    }
    const decoded = decodeUsageBudgetAccountingStoredV1(encoded);
    expect(Object.isFrozen(decoded)).toBe(true);
    expect(decoded.costMicros).toBe(BigInt(row.expected.costMicros as string));
    const reencoded = encodeUsageBudgetAccountingStoredV1(decoded);
    expect(reencoded).toEqual(encoded);
  });

  it("root accessors fail closed", () => {
    const encodeInput: Record<string, unknown> = {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      costMicros: 0n,
      tokenUnknownCount: 0,
      costUnknownCount: 0,
      settledReceiptCount: 0,
      activeReservationCount: 0,
      accountingDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    };
    Object.defineProperty(encodeInput, "inputTokens", { enumerable: true, get: () => 0 });
    expectDomainCode(() => encodeUsageBudgetAccountingStoredV1(encodeInput), "MODEL_INPUT_INVALID");
  });

  it("Proxy get trap is not used", () => {
    let gets = 0;
    const live = new Proxy(
      {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        costMicros: 0n,
        tokenUnknownCount: 0,
        costUnknownCount: 0,
        settledReceiptCount: 0,
        activeReservationCount: 0,
        accountingDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    encodeUsageBudgetAccountingStoredV1(live);
    expect(gets).toBe(0);
  });

  it("source calls 017-A and does not compute SHA", () => {
    expect(SOURCE).toContain("encodeUsageBudgetAccountingStoredV1");
    expect(SOURCE).toContain("decodeUsageBudgetAccountingStoredV1");
    expect(SOURCE).toContain("encodeUsageBudgetLimitStoredRecordV1");
    expect(SOURCE).toContain("decodeUsageBudgetLimitStoredRecordV1");
    expect(SOURCE).toContain("9007199254740991");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("reserveEffective");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("accounting.v1");
    expect(SOURCE).not.toMatch(/_\d/);
  });
});
