import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySessionDirectoryP0FilterV1 } from "../../src/session/domain/session-directory-p0-filter.js";

type Expected = Readonly<{
  status: "ok" | "error";
  unsupported?: false;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: unknown;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-084";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-p0-filter.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-p0-filter.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "absent",
  "favorite-false",
  "tags-empty",
  "both",
  "not-object",
  "not-array",
]);

describe("WO-ITEM-04-012-G directory P0 filter", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-084");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("SESSION_FILTER_UNSUPPORTED");
    expect(SOURCE).not.toContain("Date.now");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySessionDirectoryP0FilterV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { schemaVersion: 1, unsupported: false },
    });
  });

  it("rejects accessor favorite as invalid, not unsupported", () => {
    const input = {};
    Object.defineProperty(input, "favorite", {
      get() {
        return false;
      },
      enumerable: true,
    });
    expect(classifySessionDirectoryP0FilterV1(input)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
  });
});
