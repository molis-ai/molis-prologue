import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  TOOL_OUTPUT_INLINE_LIMIT_BYTES,
  classifyToolOutputPlacementV1,
} from "../../../src/tool/core/domain/output-placement.js";

type Expected = Readonly<{
  status: "ok" | "error";
  placement?: "inline" | "resource";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "placement";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/output-placement.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/core/domain/output-placement.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "json-32kib-inline",
  "json-over-limit-resource",
  "binary-resource",
  "schema-fail",
  "redacted-false",
  "extra-key",
]);

describe("WO-ITEM-14-007-A classifyToolOutputPlacementV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("placement");
    }
    expect(TOOL_OUTPUT_INLINE_LIMIT_BYTES).toBe(32768);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyToolOutputPlacementV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.placement).toBe(row.expected.placement);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["placement"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("treats multimodal as resource and does not inline unredacted text", () => {
    expect(
      classifyToolOutputPlacementV1({
        kind: "multimodal",
        bytes: 8,
        schemaOk: false,
        redacted: false,
      }),
    ).toEqual({ status: "ok", value: { placement: "resource" } });
    expect(
      classifyToolOutputPlacementV1({
        kind: "text",
        bytes: 8,
        schemaOk: true,
        redacted: false,
      }),
    ).toEqual({ status: "error", code: "TOOL_OUTPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyToolOutputPlacementV1");
    expect(SOURCE).toContain("32768");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("ask-user");
    expect(SOURCE).not.toContain("Pending");
    expect(SOURCE).not.toContain("output-projector");
  });
});
