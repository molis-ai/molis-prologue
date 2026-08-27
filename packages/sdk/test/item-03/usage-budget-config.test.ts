import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  decodeUsageBudgetConfigStoredV1,
  encodeUsageBudgetConfigStoredV1,
} from "../../src/model/extensions/usage-budget/domain/usage-budget-config.js";
import type { UsageDomainError } from "../../src/model/core/domain/usage.js";

type Expected = Readonly<{
  budgetId?: string;
  revision?: number;
  enabled?: boolean;
  unknownUsagePolicy?: string;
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
  fixtureId: "FX-ITEM-03-051";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/usage-budget-config-v1.json", import.meta.url), "utf8"),
) as Fixture;
const FIXTURE_TEXT = readFileSync(
  new URL("../fixtures/item-03/usage-budget-config-v1.json", import.meta.url),
  "utf8",
);
const SOURCE = readFileSync(
  new URL("../../src/model/extensions/usage-budget/domain/usage-budget-config.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "runtime-min",
  "session-scope",
  "allow-warning",
  "empty-limits",
  "extra-key",
  "bad-budget-id",
  "revision-zero",
  "decode-empty",
  "decode-bad-digest",
  "decode-extra",
] as const;

function asLive(input: Record<string, unknown>): Record<string, unknown> {
  if (input.limits === undefined || typeof input.limits !== "object" || input.limits === null) {
    return input;
  }
  const limits = { ...(input.limits as Record<string, unknown>) };
  if (typeof limits.maxCostMicros === "string") {
    limits.maxCostMicros = BigInt(limits.maxCostMicros);
  }
  return { ...input, limits };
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

describe("FX-ITEM-03-051 usage budget config envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-051");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(FIXTURE_TEXT).not.toMatch(
      /authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//,
    );
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.path === "encode") {
      expectDomainCode(() => encodeUsageBudgetConfigStoredV1(asLive(row.input)), "MODEL_INPUT_INVALID");
      return;
    }
    if (row.path === "decode") {
      expectDomainCode(() => decodeUsageBudgetConfigStoredV1(row.input), "STORAGE_CORRUPT");
      return;
    }
    const live = asLive(row.input);
    const encoded = encodeUsageBudgetConfigStoredV1(live);
    const encodedAgain = encodeUsageBudgetConfigStoredV1(live);
    expect(Object.isFrozen(encoded)).toBe(true);
    expect(encoded).toEqual(encodedAgain);
    expect(encoded.budgetId).toBe(row.expected.budgetId);
    if (row.expected.revision !== undefined) expect(encoded.revision).toBe(row.expected.revision);
    if (row.expected.enabled !== undefined) expect(encoded.enabled).toBe(row.expected.enabled);
    if (row.expected.unknownUsagePolicy !== undefined) {
      expect(encoded.unknownUsagePolicy).toBe(row.expected.unknownUsagePolicy);
    }
    const decoded = decodeUsageBudgetConfigStoredV1(encoded);
    expect(Object.isFrozen(decoded)).toBe(true);
    const reencoded = encodeUsageBudgetConfigStoredV1(decoded);
    expect(reencoded).toEqual(encoded);
  });

  it("root accessors fail closed", () => {
    const encodeInput: Record<string, unknown> = {
      schemaVersion: 1,
      budgetId: "a",
      scope: { kind: "runtime" },
      revision: 1,
      limits: { maxInputTokens: 1 },
      enabled: true,
      unknownUsagePolicy: "fail_closed",
      configDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      activeIndexDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    };
    Object.defineProperty(encodeInput, "budgetId", { enumerable: true, get: () => "a" });
    expectDomainCode(() => encodeUsageBudgetConfigStoredV1(encodeInput), "MODEL_INPUT_INVALID");
  });

  it("Proxy get trap is not used", () => {
    let gets = 0;
    const live = new Proxy(
      {
        schemaVersion: 1,
        budgetId: "a",
        scope: { kind: "runtime" },
        revision: 1,
        limits: { maxInputTokens: 1 },
        enabled: true,
        unknownUsagePolicy: "fail_closed",
        configDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        activeIndexDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    encodeUsageBudgetConfigStoredV1(live);
    expect(gets).toBe(0);
  });

  it("source calls 017-B and does not compute SHA", () => {
    expect(SOURCE).toContain("encodeUsageBudgetConfigStoredV1");
    expect(SOURCE).toContain("decodeUsageBudgetConfigStoredV1");
    expect(SOURCE).toContain("encodeUsageBudgetLimitsStoredV1");
    expect(SOURCE).toContain("decodeUsageBudgetLimitsStoredV1");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain('decoded.status !== "ok"');
    expect(SOURCE).not.toContain("admin/core/domain/exact-ref");
    expect(SOURCE).toContain("2147483646");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("node:crypto");
    expect(SOURCE).not.toContain("reserveEffective");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("accountingStored");
    expect(SOURCE).not.toMatch(/_\d/);
  });
});
