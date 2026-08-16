import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CONTEXT_SOURCE_MAX_DEPTH_MAX,
  CONTEXT_SOURCE_MAX_DEPTH_MIN,
  validateContextSourceMaxDepthV1,
} from "../../../src/context-source/domain/max-depth.js";

type Expected = Readonly<{
  status: "ok" | "error";
  maxDepth?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "max-depth";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-32-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/max-depth.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/context-source/domain/max-depth.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["maxDepth-0", "maxDepth-64", "maxDepth-65", "extra-key"]);

describe("WO-ITEM-32-001-B validateContextSourceMaxDepthV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-32-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("max-depth");
    }
    expect(CONTEXT_SOURCE_MAX_DEPTH_MIN).toBe(0);
    expect(CONTEXT_SOURCE_MAX_DEPTH_MAX).toBe(64);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateContextSourceMaxDepthV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { maxDepth: row.expected.maxDepth },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["maxDepth"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects -0, negative, missing field, and forbidden glob", () => {
    expect(validateContextSourceMaxDepthV1({ maxDepth: -0 })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(validateContextSourceMaxDepthV1({ maxDepth: -1 })).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(validateContextSourceMaxDepthV1({})).toEqual({
      status: "error",
      code: "SOURCE_INPUT_DENIED",
    });
    expect(
      validateContextSourceMaxDepthV1({
        maxDepth: 0,
        glob: "**/*",
      }),
    ).toEqual({ status: "error", code: "SOURCE_INPUT_DENIED" });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateContextSourceMaxDepthV1");
    expect(SOURCE).toContain("64");
    expect(SOURCE).toContain("SOURCE_INPUT_DENIED");
    expect(SOURCE).not.toContain("SOURCE_DEPTH_INVALID");
    expect(SOURCE).not.toContain("SOURCE_TOO_LARGE");
    expect(SOURCE).not.toContain("provider-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
