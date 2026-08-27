import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyAppDataCollectionStateV1 } from "../../src/app-data/core/domain/collection-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  collectionState?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "collection-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-27-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/collection-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/app-data/core/domain/collection-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "registered",
  "migration_required",
  "migrating",
  "ready",
  "ready_with_quarantine",
  "failed",
  "purging",
  "reconciliation_required",
  "purged",
  "unknown-literal",
  "hyphen-literal",
  "extra-key",
]);

describe("WO-ITEM-27-001-D classifyAppDataCollectionStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-27-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("collection-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyAppDataCollectionStateV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { collectionState: row.expected.collectionState },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["collectionState"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, deleted literal, and forbidden schema extra-key", () => {
    expect(classifyAppDataCollectionStateV1({})).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(classifyAppDataCollectionStateV1({ collectionState: "" })).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(classifyAppDataCollectionStateV1({ collectionState: "deleted" })).toEqual({
      status: "error",
      code: "APP_DATA_COLLECTION_INVALID",
    });
    expect(
      classifyAppDataCollectionStateV1({
        collectionState: "ready",
        schema: {},
      }),
    ).toEqual({ status: "error", code: "APP_DATA_COLLECTION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyAppDataCollectionStateV1");
    expect(SOURCE).toContain("registered");
    expect(SOURCE).toContain("ready_with_quarantine");
    expect(SOURCE).toContain("reconciliation_required");
    expect(SOURCE).toContain("APP_DATA_COLLECTION_INVALID");
    expect(SOURCE).not.toContain("APP_DATA_COLLECTION_STATE_INVALID");
    expect(SOURCE).not.toContain("record-state");
    expect(SOURCE).not.toContain("data-class");
    expect(SOURCE).not.toContain("collection.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
