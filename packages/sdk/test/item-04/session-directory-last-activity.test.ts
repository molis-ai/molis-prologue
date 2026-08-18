import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectoryLastActivityV1 } from "../../src/session/domain/session-directory-last-activity.js";

type Expected = Readonly<{
  status: "ok" | "error";
  lastActivityAtMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-083";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-last-activity.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-last-activity.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "session-only",
  "ops-max",
  "event-max",
  "session-max",
  "equal",
  "bad-time",
  "extra-key",
]);

function independentMax(input: Record<string, unknown>): number {
  const session = input.sessionUpdatedAtMs;
  const operations = input.operationUpdatedAtMs;
  const events = input.eventOccurredAtMs;
  if (typeof session !== "number" || !Array.isArray(operations) || !Array.isArray(events)) {
    throw new Error("oracle input");
  }
  return Math.max(session, ...operations, ...events);
}

describe("WO-ITEM-04-012-F directory lastActivity", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-083");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("from \"./event.js\"");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compileSessionDirectoryLastActivityV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(row.expected.lastActivityAtMs).toBe(independentMax(row.input));
    expect(result).toEqual({
      status: "ok",
      value: { schemaVersion: 1, lastActivityAtMs: row.expected.lastActivityAtMs },
    });
  });
});
