import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { orderHooksV1 } from "../../../src/hooks/core/domain/hook-order.js";

type Expected = Readonly<{
  status: "ok" | "error";
  ids?: readonly string[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "order";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-order.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-order.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "priority-asc",
  "same-priority-sequence",
  "same-priority-sequence-id",
  "duplicate-triple",
  "empty-list",
  "extra-key",
]);

describe("WO-ITEM-15-001-B orderHooksV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("order");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = orderHooksV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.hooks.map((hook) => hook.id)).toEqual([...row.expected.ids ?? []]);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["hooks"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.hooks)).toBe(true);
    for (const hook of result.value.hooks) {
      expect(Object.keys(hook)).toEqual(["priority", "registrationSequence", "id"]);
      expect(Object.isFrozen(hook)).toBe(true);
    }
  });

  it("does not import 001-A and rejects minus-zero priority", () => {
    expect(
      orderHooksV1({
        hooks: [{ priority: -0, registrationSequence: 1, id: "a" }],
      }),
    ).toEqual({ status: "error", code: "HOOK_ORDER_INPUT_INVALID" });
    expect(
      orderHooksV1({
        hooks: [
          { priority: 2, registrationSequence: 1, id: "b" },
          { priority: -3, registrationSequence: 0, id: "a" },
        ],
      }),
    ).toEqual({
      status: "ok",
      value: {
        hooks: [
          { priority: -3, registrationSequence: 0, id: "a" },
          { priority: 2, registrationSequence: 1, id: "b" },
        ],
      },
    });
  });

  it("source stays a pure domain sorter", () => {
    expect(SOURCE).toContain("orderHooksV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("hook-outcome");
    expect(SOURCE).not.toContain("hook-bus");
    expect(SOURCE).not.toContain("classifyHookOutcomeV1");
  });
});
