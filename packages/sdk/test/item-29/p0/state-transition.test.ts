import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyDeliveryTransitionV1 } from "../../../src/delivery/core/domain/state-transition.js";

type Expected = Readonly<{
  status: "ok" | "error";
  from?: string;
  to?: string;
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "transition";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/state-transition.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/state-transition.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "notify-queued-dispatching",
  "request-delivered-accepted",
  "notify-delivered-accepted",
  "rejected-delivered",
  "extra-key",
]);

describe("WO-ITEM-29-001-B classifyDeliveryTransitionV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("transition");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyDeliveryTransitionV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { from: row.expected.from, to: row.expected.to, kind: row.expected.kind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["from", "to", "kind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("allows inject_items dispatching → delivered without a receipt fact", () => {
    expect(
      classifyDeliveryTransitionV1({
        from: "dispatching",
        to: "delivered",
        kind: "inject_items",
      }),
    ).toEqual({
      status: "ok",
      value: { from: "dispatching", to: "delivered", kind: "inject_items" },
    });
  });

  it("rejects same-state, occupancy, and unknown decode", () => {
    expect(
      classifyDeliveryTransitionV1({ from: "queued", to: "queued", kind: "notify" }),
    ).toEqual({ status: "error", code: "DELIVERY_TRANSITION_INVALID" });
    expect(
      classifyDeliveryTransitionV1({
        from: "accepted",
        to: "cancelled",
        kind: "notify",
      }),
    ).toEqual({ status: "error", code: "DELIVERY_TRANSITION_INVALID" });
    expect(
      classifyDeliveryTransitionV1({ from: "queued", to: "dispatching" }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      classifyDeliveryTransitionV1({
        from: "queued",
        to: "dispatching",
        kind: "notify",
        hopCount: 0,
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyDeliveryTransitionV1");
    expect(SOURCE).toContain("DELIVERY_TRANSITION_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_HOP_LIMIT_EXCEEDED");
    expect(SOURCE).not.toContain("DELIVERY_TTL_INVALID");
    expect(SOURCE).not.toContain("envelope-shape");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
