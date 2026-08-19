import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryCursorLogicalV1 } from "../../src/session/domain/session-directory-cursor-logical.js";
import { compileSessionDirectoryCursorWindowV1 } from "../../src/session/domain/session-directory-cursor-window.js";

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
  fixtureId: "FX-ITEM-04-092";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-cursor-window.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-cursor-window.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "in-window",
  "equal-bound",
  "over-bound",
  "bad-cursor",
]);

describe("WO-ITEM-04-012-P directory cursor window", () => {
  it("fixture root, 012-I import, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-092");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryCursorLogicalV1");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("base64");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const logical = compileSessionDirectoryCursorLogicalV1(row.input);
    if (row.expected.status === "ok") {
      expect(logical.status).toBe("ok");
    }
    const result = compileSessionDirectoryCursorWindowV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "CURSOR_INVALID" });
      expect(result).not.toEqual({ status: "error", code: "SESSION_INVALID" });
      if (row.id === "over-bound") expect(logical.status).toBe("ok");
      if (row.id === "bad-cursor") {
        expect(logical.status).toBe("error");
        if (logical.status === "error") expect(logical.code).toBe("SESSION_INVALID");
      }
      return;
    }
    expect(logical.status).toBe("ok");
    if (logical.status !== "ok") return;
    expect(result).toEqual({
      status: "ok",
      value: logical.value,
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result.value)).toEqual(Object.keys(logical.value));
    expect(Object.isFrozen(result.value)).toBe(true);
  });
});
