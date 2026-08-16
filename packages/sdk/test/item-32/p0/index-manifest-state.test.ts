import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyContextSourceIndexManifestStateV1 } from "../../../src/context-source/domain/index-manifest-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "index-manifest-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-32-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/index-manifest-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/context-source/domain/index-manifest-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "staging",
  "ready",
  "quarantined",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-32-001-F classifyContextSourceIndexManifestStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-32-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("index-manifest-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyContextSourceIndexManifestStateV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { state: row.expected.state },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["state"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden digest", () => {
    expect(classifyContextSourceIndexManifestStateV1({})).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(classifyContextSourceIndexManifestStateV1({ state: "" })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(
      classifyContextSourceIndexManifestStateV1({
        state: "ready",
        digest: "opaque",
      }),
    ).toEqual({ status: "error", code: "SOURCE_INPUT_DENIED" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyContextSourceIndexManifestStateV1");
    expect(SOURCE).toContain("staging");
    expect(SOURCE).toContain("ready");
    expect(SOURCE).toContain("quarantined");
    expect(SOURCE).toContain("SOURCE_INPUT_DENIED");
    expect(SOURCE).not.toContain("SOURCE_MANIFEST_STATE_INVALID");
    expect(SOURCE).not.toContain("SOURCE_MANIFEST_CORRUPT");
    expect(SOURCE).not.toContain("SOURCE_INDEX_INCOMPLETE");
    expect(SOURCE).not.toContain("search-limit");
    expect(SOURCE).not.toContain("provider-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
    expect(SOURCE).not.toContain("parsing");
    expect(SOURCE).not.toContain("degraded");
  });
});
