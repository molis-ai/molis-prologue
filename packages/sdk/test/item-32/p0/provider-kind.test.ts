import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyContextSourceProviderKindV1 } from "../../../src/context-source/domain/provider-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-32-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/provider-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/context-source/domain/provider-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "local-file",
  "local-folder",
  "public-web",
  "connector",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-32-001-A classifyContextSourceProviderKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-32-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyContextSourceProviderKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { kind: row.expected.kind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden path/url", () => {
    expect(classifyContextSourceProviderKindV1({})).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(classifyContextSourceProviderKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(
      classifyContextSourceProviderKindV1({
        kind: "local-file",
        path: "/tmp/file",
      }),
    ).toEqual({ status: "error", code: "SOURCE_INPUT_DENIED" });
    expect(
      classifyContextSourceProviderKindV1({
        kind: "public-web",
        url: "https://example.com",
      }),
    ).toEqual({ status: "error", code: "SOURCE_INPUT_DENIED" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyContextSourceProviderKindV1");
    expect(SOURCE).toContain("local-folder");
    expect(SOURCE).toContain("SOURCE_INPUT_DENIED");
    expect(SOURCE).not.toContain("SOURCE_KIND_INVALID");
    expect(SOURCE).not.toContain("SOURCE_PROVIDER_NOT_FOUND");
    expect(SOURCE).not.toContain("SOURCE_CAPABILITY_UNAVAILABLE");
    expect(SOURCE).not.toContain("tool/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
