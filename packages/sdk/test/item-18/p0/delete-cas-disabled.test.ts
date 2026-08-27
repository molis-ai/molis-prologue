import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { intersectAndPrepareCharacterDeleteV1 } from "../../../src/character/core/domain/delete-cas.js";

type Expected = Readonly<{
  status: "accepted" | "error";
  revision?: number;
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "character-delete-cas";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/delete-cas-disabled.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/delete-cas.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "delete-disabled",
  "tombstoned-stale",
  "extra-key",
]);

describe("WO-ITEM-18-001-DELETE-B intersectAndPrepareCharacterDeleteV1 disabled source", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("character-delete-cas");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = intersectAndPrepareCharacterDeleteV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted") return;
    expect(result.revision).toBe(row.expected.revision);
    expect(result.state).toBe("tombstoned");
    expect(result.persistIntent.state).toBe("tombstoned");
    expect(result.persistIntent.command).toBe("delete");
    expect(result.inputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("source stays one delete function and one delete tag", () => {
    expect(SOURCE).toContain("intersectAndPrepareCharacterDeleteV1");
    expect(SOURCE).toContain("prologue.character.delete.v1");
    expect(SOURCE).not.toContain("prologue.character.tombstone.v1");
    expect(SOURCE).not.toContain("intersectAndPrepareCharacterTombstone");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("new Date");
  });
});
