import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { canonicalSafeIntegerDecimalBytes } from "../../src/kernel/canonical-integer.js";

type Expected = Readonly<{
  status: "ok" | "undefined";
  hex?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "canonical-integer";
  input: unknown;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-02/canonical-integer.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/kernel/canonical-integer.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["zero", "one", "ten", "max-safe", "negative-one"]);

function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

describe("WO-ITEM-02-017 canonicalSafeIntegerDecimalBytes", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-02-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("canonical-integer");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = canonicalSafeIntegerDecimalBytes(row.input);
    if (row.expected.status === "undefined") {
      expect(result).toBeUndefined();
      return;
    }
    expect(result).toBeInstanceOf(Uint8Array);
    if (result === undefined) return;
    expect(toHex(result)).toBe(row.expected.hex);
    expect(new TextDecoder().decode(result)).toBe(String(row.input));
  });

  it("rejects negative zero, fractions, non-numbers, and unsafe magnitudes", () => {
    expect(canonicalSafeIntegerDecimalBytes(-0)).toBeUndefined();
    expect(canonicalSafeIntegerDecimalBytes(1.5)).toBeUndefined();
    expect(canonicalSafeIntegerDecimalBytes(Number.NaN)).toBeUndefined();
    expect(canonicalSafeIntegerDecimalBytes(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(canonicalSafeIntegerDecimalBytes("0")).toBeUndefined();
    expect(canonicalSafeIntegerDecimalBytes({ value: 1 })).toBeUndefined();
    expect(canonicalSafeIntegerDecimalBytes(9007199254740992)).toBeUndefined();
  });

  it("source stays a pure kernel encoder", () => {
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).toContain("9007199254740991");
    expect(SOURCE).not.toContain("CANONICAL_INTEGER_INVALID");
    expect(SOURCE).not.toContain("throw");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("FRAME");
    expect(SOURCE).not.toContain("operationDeadline");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("9_007");
  });
});
