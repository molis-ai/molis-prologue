import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CONTEXT_SOURCE_REDIRECT_LIMIT_MAX,
  CONTEXT_SOURCE_REDIRECT_LIMIT_MIN,
  validateContextSourceRedirectLimitV1,
} from "../../../src/context-source/domain/redirect-limit.js";

type Expected = Readonly<{
  status: "ok" | "error";
  redirectLimit?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "redirect-limit";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-32-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/redirect-limit.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/context-source/domain/redirect-limit.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "redirectLimit-0",
  "redirectLimit-10",
  "redirectLimit-11",
  "extra-key",
]);

describe("WO-ITEM-32-001-D validateContextSourceRedirectLimitV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-32-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("redirect-limit");
    }
    expect(CONTEXT_SOURCE_REDIRECT_LIMIT_MIN).toBe(0);
    expect(CONTEXT_SOURCE_REDIRECT_LIMIT_MAX).toBe(10);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateContextSourceRedirectLimitV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { redirectLimit: row.expected.redirectLimit },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["redirectLimit"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects -0, negative, missing field, and forbidden locator", () => {
    expect(validateContextSourceRedirectLimitV1({ redirectLimit: -0 })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(validateContextSourceRedirectLimitV1({ redirectLimit: -1 })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(validateContextSourceRedirectLimitV1({})).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(
      validateContextSourceRedirectLimitV1({
        redirectLimit: 0,
        locator: "https://example.test",
      }),
    ).toEqual({ status: "error", code: "SOURCE_INPUT_DENIED" });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateContextSourceRedirectLimitV1");
    expect(SOURCE).toContain("10");
    expect(SOURCE).toContain("SOURCE_INPUT_DENIED");
    expect(SOURCE).not.toContain("SOURCE_REDIRECT_INVALID");
    expect(SOURCE).not.toContain("SOURCE_FETCH_TIMEOUT");
    expect(SOURCE).not.toContain("provider-kind");
    expect(SOURCE).not.toContain("max-files");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
