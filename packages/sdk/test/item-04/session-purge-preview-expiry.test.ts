import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  SESSION_PURGE_PREVIEW_TTL_MS,
  classifySessionPurgePreviewExpiryV1,
  compileSessionPurgePreviewExpiryV1,
} from "../../src/session/extensions/directory/domain/purge-preview.js";

type Expected = Readonly<{
  status: "ok" | "error";
  expiresAtMs?: number;
  stale?: false;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "compile" | "classify";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-081";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-purge-preview-expiry.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/domain/purge-preview.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "compile-zero",
  "compile-overflow",
  "fresh",
  "equal-stale",
  "after-stale",
  "extra-key",
  "schema-version",
]);

describe("WO-ITEM-04-012-D purge-preview expiry", () => {
  it("fixture root, TTL literal, and forbidden clock", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-081");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SESSION_PURGE_PREVIEW_TTL_MS).toBe(300000);
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("setTimeout");
    expect(SOURCE).not.toContain("setInterval");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result =
      row.operation === "compile"
        ? compileSessionPurgePreviewExpiryV1(row.input)
        : classifySessionPurgePreviewExpiryV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    if (row.operation === "compile") {
      expect(result).toEqual({
        status: "ok",
        value: { schemaVersion: 1, expiresAtMs: row.expected.expiresAtMs },
      });
      if (typeof row.input.nowMs === "number") {
        expect(row.expected.expiresAtMs).toBe(row.input.nowMs + 300000);
      }
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { schemaVersion: 1, stale: false },
    });
  });
});
