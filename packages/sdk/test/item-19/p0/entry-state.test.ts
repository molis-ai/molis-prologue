import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMemoryEntryStateV1 } from "../../../src/memory/core/domain/entry-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/entry-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/entry-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "active",
  "tombstoned",
  "purge_pending",
  "purged",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-19-001-E classifyMemoryEntryStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMemoryEntryStateV1(row.input);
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

  it("rejects missing field, empty string, and forbidden preview/content", () => {
    expect(classifyMemoryEntryStateV1({})).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(classifyMemoryEntryStateV1({ state: "" })).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(
      classifyMemoryEntryStateV1({
        state: "purge_pending",
        preview: "digest",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
    expect(
      classifyMemoryEntryStateV1({
        state: "active",
        content: "body",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMemoryEntryStateV1");
    expect(SOURCE).toContain("purge_pending");
    expect(SOURCE).toContain("MEMORY_INVALID_INPUT");
    expect(SOURCE).not.toContain("MEMORY_ENTRY_STATE_INVALID");
    expect(SOURCE).not.toContain("IDEMPOTENCY_CONFLICT");
    expect(SOURCE).not.toContain("candidate-state");
    expect(SOURCE).not.toContain("query-strategy");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
