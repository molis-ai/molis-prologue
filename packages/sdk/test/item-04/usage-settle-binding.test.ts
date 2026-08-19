import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileUsageSettleBindingV1 } from "../../src/session/domain/usage-settle-binding.js";

type Expected = Readonly<{
  status: "ok" | "error";
  usageReceiptRefs?: readonly Readonly<{
    kind: string;
    id: string;
    revision: number;
  }>[];
  usageReceiptDigests?: readonly string[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "usage-settle-binding";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-109";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/usage-settle-binding.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/usage-settle-binding.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "empty-ok",
  "one-pair-ok",
  "length-mismatch",
  "extra-key",
  "kind-wrong",
  "revision-not-one",
  "digest-not-sha256",
  "length-65",
]);

const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "usageReceiptRefs",
  "usageReceiptDigests",
]);

const DIGEST_OK = `sha256:${"0123456789abcdef".repeat(4)}`;

function invalid(): Readonly<{ status: "error"; code: "OPERATION_INVALID" }> {
  return { status: "error", code: "OPERATION_INVALID" };
}

describe("WO-ITEM-04-004-AQ compileUsageSettleBindingV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-109");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("usage-settle-binding");
    }
    expect(SOURCE).toContain("compileUsageSettleBindingV1");
    expect(SOURCE).toContain("copyExactRefArrayForDomain");
    expect(SOURCE).toContain("isDomainFingerprint");
    expect(SOURCE).not.toContain("settleAttempt");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain('from "../../model');
    expect(SOURCE).not.toContain("new Date");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compileUsageSettleBindingV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        usageReceiptRefs: row.expected.usageReceiptRefs,
        usageReceiptDigests: row.expected.usageReceiptDigests,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.usageReceiptRefs)).toBe(true);
    expect(Object.isFrozen(result.value.usageReceiptDigests)).toBe(true);
    const firstRef = result.value.usageReceiptRefs[0];
    if (firstRef !== undefined) {
      expect(Object.isFrozen(firstRef)).toBe(true);
    }
  });

  it("rejects root accessor, ref revision=-0, and digest index accessor", () => {
    const accessor = {};
    Object.defineProperty(accessor, "schemaVersion", {
      get: () => 1,
      enumerable: true,
    });
    Object.defineProperty(accessor, "usageReceiptRefs", {
      value: [],
      enumerable: true,
    });
    Object.defineProperty(accessor, "usageReceiptDigests", {
      value: [],
      enumerable: true,
    });
    expect(compileUsageSettleBindingV1(accessor)).toEqual(invalid());

    expect(
      compileUsageSettleBindingV1({
        schemaVersion: 1,
        usageReceiptRefs: [
          { kind: "usage-receipt", id: "receipt1", revision: -0 },
        ],
        usageReceiptDigests: [DIGEST_OK],
      }),
    ).toEqual(invalid());

    const digests: string[] = [];
    Object.defineProperty(digests, "0", {
      get: () => DIGEST_OK,
      enumerable: true,
    });
    expect(
      compileUsageSettleBindingV1({
        schemaVersion: 1,
        usageReceiptRefs: [
          { kind: "usage-receipt", id: "receipt1", revision: 1 },
        ],
        usageReceiptDigests: digests,
      }),
    ).toEqual(invalid());
  });
});
