import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  classifySessionDirectoryOperationBucketV1,
  compileSessionDirectoryOperationCountsV1,
} from "../../src/session/domain/session-directory-operation-counts.js";

type Expected = Readonly<{
  status: "ok" | "error";
  bucket?: string;
  active?: number;
  terminal?: number;
  reconciliationRequired?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "classify" | "compile";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-082";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-operation-counts.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-operation-counts.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "prepared",
  "running",
  "completed",
  "failed",
  "cancelled",
  "reconciliation-required",
  "counts-mix",
  "counts-empty",
  "unknown-state",
  "extra-key",
]);

describe("WO-ITEM-04-012-E directory operation counts", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-082");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("transitions.ts");
    expect(SOURCE).not.toContain("from \"./operation.js\"");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result =
      row.operation === "classify"
        ? classifySessionDirectoryOperationBucketV1(row.input)
        : compileSessionDirectoryOperationCountsV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    if (row.operation === "classify") {
      expect(result).toEqual({
        status: "ok",
        value: { schemaVersion: 1, bucket: row.expected.bucket },
      });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        active: row.expected.active,
        terminal: row.expected.terminal,
        reconciliationRequired: row.expected.reconciliationRequired,
      },
    });
  });
});
