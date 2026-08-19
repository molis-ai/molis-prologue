import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryEntryV1 } from "../../src/session/domain/session-directory-entry.js";
import { compileSessionDirectoryGetEntryV1 } from "../../src/session/domain/session-directory-get-entry.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: {
    schemaVersion: 1;
    ref: Record<string, unknown>;
    observation: Record<string, unknown>;
    title?: unknown;
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-091";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-get-entry.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-get-entry.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "ref-match",
  "ref-mismatch",
  "bad-observation",
  "extra-key",
]);

describe("WO-ITEM-04-012-O directory get-entry bind", () => {
  it("fixture root, 012-L import, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-091");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryEntryV1");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("listDirectory");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const observationGate = compileSessionDirectoryEntryV1(row.input.observation);
    if (row.expected.status === "ok") {
      expect(observationGate.status).toBe("ok");
    }
    const result = compileSessionDirectoryGetEntryV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(result, "observation")).toBe(false);
      if (row.id === "bad-observation") expect(observationGate.status).toBe("error");
      if (row.id === "ref-mismatch") expect(observationGate.status).toBe("ok");
      return;
    }
    expect(observationGate.status).toBe("ok");
    if (observationGate.status !== "ok") return;
    expect(result).toEqual({
      status: "ok",
      value: observationGate.value,
    });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.ref).toEqual(row.input.ref);
  });
});
