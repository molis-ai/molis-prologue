import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionDirectorySourceEntryV1 } from "../../src/session/application/session-directory-source-entry.js";
import { compileSessionDirectorySourceObservationV1 } from "../../src/session/ports/session-directory-source.js";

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
  fixtureId: "FX-ITEM-04-100";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-source-entry.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/application/session-directory-source-entry.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "ref-match",
  "ref-mismatch",
  "purged-state",
  "bad-observation",
  "extra-key",
]);

const ENTRY_KEYS = Object.freeze([
  "ref",
  "state",
  "persistence",
  "tags",
  "favorite",
  "createdAtMs",
  "updatedAtMs",
  "lastActivityAtMs",
  "operationCounts",
]);

describe("WO-ITEM-04-012-X directory source→entry", () => {
  it("fixture root, 012-W import, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-100");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectorySourceObservationV1");
    expect(SOURCE).not.toContain("compileSessionDirectoryEntryV1");
    expect(SOURCE).not.toContain("compileSessionDirectoryLastActivityV1");
    expect(SOURCE).not.toContain("compileSessionDirectoryOperationCountsV1");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("safeTitle");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const observationGate = compileSessionDirectorySourceObservationV1(row.input.observation);
    if (row.expected.status === "ok") {
      expect(observationGate.status).toBe("ok");
    }
    const result = compileSessionDirectorySourceEntryV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(result, "observation")).toBe(false);
      if (row.id === "bad-observation") expect(observationGate.status).toBe("error");
      if (row.id === "ref-mismatch" || row.id === "purged-state") {
        expect(observationGate.status).toBe("ok");
      }
      return;
    }
    expect(observationGate.status).toBe("ok");
    if (observationGate.status !== "ok") return;
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.value)).toEqual([...ENTRY_KEYS]);
    expect(Object.prototype.hasOwnProperty.call(result.value, "safeTitle")).toBe(false);
    expect(result.value).toEqual({
      ref: observationGate.value.session.ref,
      state: observationGate.value.session.state,
      persistence: observationGate.value.session.persistence,
      tags: [],
      favorite: false,
      createdAtMs: observationGate.value.session.createdAtMs,
      updatedAtMs: observationGate.value.session.updatedAtMs,
      lastActivityAtMs: observationGate.value.lastActivityAtMs,
      operationCounts: observationGate.value.operationCounts,
    });
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.tags)).toBe(true);
    expect(result.value.ref).toEqual(row.input.ref);
  });
});
