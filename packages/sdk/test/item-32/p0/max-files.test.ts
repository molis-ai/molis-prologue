import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CONTEXT_SOURCE_MAX_FILES_MAX,
  CONTEXT_SOURCE_MAX_FILES_MIN,
  validateContextSourceMaxFilesV1,
} from "../../../src/context-source/domain/max-files.js";

type Expected = Readonly<{
  status: "ok" | "error";
  maxFiles?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "max-files";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-32-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/max-files.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/context-source/domain/max-files.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["maxFiles-1", "maxFiles-10000", "maxFiles-10001", "extra-key"]);

describe("WO-ITEM-32-001-C validateContextSourceMaxFilesV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-32-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("max-files");
    }
    expect(CONTEXT_SOURCE_MAX_FILES_MIN).toBe(1);
    expect(CONTEXT_SOURCE_MAX_FILES_MAX).toBe(10000);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateContextSourceMaxFilesV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { maxFiles: row.expected.maxFiles },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["maxFiles"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects -0, zero, missing field, and forbidden maxDepth", () => {
    expect(validateContextSourceMaxFilesV1({ maxFiles: -0 })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(validateContextSourceMaxFilesV1({ maxFiles: 0 })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(validateContextSourceMaxFilesV1({})).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(
      validateContextSourceMaxFilesV1({
        maxFiles: 1,
        maxDepth: 0,
      }),
    ).toEqual({ status: "error", code: "SOURCE_INPUT_DENIED" });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateContextSourceMaxFilesV1");
    expect(SOURCE).toContain("10000");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).toContain("SOURCE_INPUT_DENIED");
    expect(SOURCE).not.toContain("SOURCE_FILES_INVALID");
    expect(SOURCE).not.toContain("SOURCE_TOO_LARGE");
    expect(SOURCE).not.toContain("provider-kind");
    expect(SOURCE).not.toContain("max-depth");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
