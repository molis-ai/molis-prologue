import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateTokenCountResultV1 } from "../../../src/agent/core/domain/token-count-result.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-11-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-11/token-count-result.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/token-count-result.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-exact-zero",
  "legal-estimated",
  "extra-key",
  "negative-tokens",
  "unknown-quality",
] as const;

describe("FX-ITEM-11-012 TokenCountResult Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-11-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateTokenCountResultV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.quality === "exact" || result.value.quality === "estimated").toBe(true);
    expect(result.value.tokens).toBe(row.input.tokens);
    expect(result.value.tokenizerFingerprint).toBe(row.input.tokenizerFingerprint);
  });

  it("negative zero tokens is TOKEN_COUNT_OVERFLOW", () => {
    const result = validateTokenCountResultV1({
      tokens: -0,
      quality: "exact",
      tokenizerFingerprint: "tok-v1",
    });
    expect(result).toEqual({ status: "error", code: "TOKEN_COUNT_OVERFLOW" });
  });

  it("empty tokenizerFingerprint is CONTEXT_PACK_INPUT_INVALID", () => {
    const result = validateTokenCountResultV1({
      tokens: 0,
      quality: "exact",
      tokenizerFingerprint: "",
    });
    expect(result).toEqual({ status: "error", code: "CONTEXT_PACK_INPUT_INVALID" });
  });

  it("source does not call Port or persist", () => {
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("from \"../../model");
  });
});
