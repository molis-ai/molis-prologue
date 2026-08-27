import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { selectBudgetVisibleUsageReceiptsV1 } from "../../src/model/extensions/usage-budget/domain/usage-budget-visibility.js";
import type { UsageDomainError } from "../../src/model/core/domain/usage.js";

type Expected =
  | readonly Readonly<{ kind: "usage-receipt"; id: string; revision: 1 }>[]
  | Readonly<{ code: "MODEL_INPUT_INVALID" }>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-048";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../fixtures/item-03/usage-budget-visibility-v1.json", import.meta.url);
const FIXTURE_TEXT = readFileSync(FIXTURE_URL, "utf8");
const FIXTURE = JSON.parse(FIXTURE_TEXT) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/extensions/usage-budget/domain/usage-budget-visibility.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "empty-ok",
  "orphan-hidden",
  "one-visible",
  "intersection-order",
  "candidate-dup",
  "extra-key",
  "revision-not-one",
  "length-65",
] as const;
const REF_A = Object.freeze({
  kind: "usage-receipt" as const,
  id: "ur-a",
  revision: 1 as const,
});

function expectDomainInvalid(run: () => unknown): void {
  expect(run).toThrowError(
    expect.objectContaining({
      name: "ModelDomainError",
      code: "MODEL_INPUT_INVALID",
      message: "MODEL_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
    }),
  );
  try {
    run();
  } catch (error) {
    const thrown = error as UsageDomainError;
    expect(thrown.message).toBe(thrown.code);
    return;
  }
  expect.fail("expected MODEL_INPUT_INVALID");
}

describe("FX-ITEM-03-048 budget-visible usage receipts", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-048");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(FIXTURE_TEXT).not.toMatch(
      /authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//,
    );
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if ("code" in row.expected) {
      expect(row.expected.code).toBe("MODEL_INPUT_INVALID");
      expectDomainInvalid(() => selectBudgetVisibleUsageReceiptsV1(row.input));
      return;
    }
    const output = selectBudgetVisibleUsageReceiptsV1(row.input);
    expect(output).toEqual(row.expected);
    expect(Object.isFrozen(output)).toBe(true);
    expect(Object.getPrototypeOf(output)).toBe(Array.prototype);
    for (const ref of output) {
      expect(Object.isFrozen(ref)).toBe(true);
      expect(ref.kind).toBe("usage-receipt");
      expect(ref.revision).toBe(1);
    }
  });

  it("root accessor is MODEL_INPUT_INVALID", () => {
    const input: Record<string, unknown> = {
      schemaVersion: 1,
      terminalUsageReceiptRefs: [],
    };
    Object.defineProperty(input, "candidateRefs", {
      enumerable: true,
      get: () => [],
    });
    expectDomainInvalid(() => selectBudgetVisibleUsageReceiptsV1(input));
  });

  it("ref revision=-0 is MODEL_INPUT_INVALID", () => {
    const ref = Object.defineProperties(
      {},
      {
        kind: { enumerable: true, value: "usage-receipt", writable: true, configurable: true },
        id: { enumerable: true, value: "ur-a", writable: true, configurable: true },
        revision: { enumerable: true, value: -0, writable: true, configurable: true },
      },
    );
    expectDomainInvalid(() =>
      selectBudgetVisibleUsageReceiptsV1({
        schemaVersion: 1,
        candidateRefs: [ref],
        terminalUsageReceiptRefs: [REF_A],
      }),
    );
  });

  it("array index accessor is MODEL_INPUT_INVALID", () => {
    const candidateRefs: unknown[] = [];
    Object.defineProperty(candidateRefs, "0", {
      enumerable: true,
      get: () => REF_A,
    });
    expectDomainInvalid(() =>
      selectBudgetVisibleUsageReceiptsV1({
        schemaVersion: 1,
        candidateRefs,
        terminalUsageReceiptRefs: [REF_A],
      }),
    );
  });

  it("source stays extension-only and consumes the checked Kernel ExactRef decoder", () => {
    expect(SOURCE).toContain("selectBudgetVisibleUsageReceiptsV1");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain('decoded.status !== "ok"');
    expect(SOURCE).not.toContain("admin/core/domain/exact-ref");
    expect(SOURCE).not.toContain("canonicalExactRefBytes");
    expect(SOURCE).toContain("createUsageDomainError");
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain('from "../../session');
    expect(SOURCE).not.toContain("new Date");
  });
});
