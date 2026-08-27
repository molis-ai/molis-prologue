import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  DELIVERY_INLINE_TEXT_LIMIT_BYTES,
  validateDeliveryEnvelopeShapeV1,
} from "../../../src/delivery/core/domain/envelope-shape.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "shape";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/envelope-shape.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/envelope-shape.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "notify-inline",
  "inline-16384",
  "inline-16385",
  "inject-ok",
  "inject-65",
  "owner-extra-key",
]);

describe("WO-ITEM-29-001-A validateDeliveryEnvelopeShapeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("shape");
    }
    expect(DELIVERY_INLINE_TEXT_LIMIT_BYTES).toBe(16384);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryEnvelopeShapeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.kind).toBe(row.expected.kind);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result.value, "labels")).toBe(false);
  });

  it("rejects inject empty list and keeps labels only when present", () => {
    expect(
      validateDeliveryEnvelopeShapeV1({
        kind: "inject_items",
        injectedItems: [],
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INJECTION_TOO_LARGE" });
    expect(
      validateDeliveryEnvelopeShapeV1({
        kind: "notify",
        body: { kind: "resource" },
        injectedItems: [
          { kind: "text", text: "x", provenanceCode: "p", instructionRole: "data" },
        ],
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    const labeled = validateDeliveryEnvelopeShapeV1({
      kind: "status",
      body: { kind: "inline", mediaType: "application/json", text: "{}" },
      labels: { a: "b" },
    });
    expect(labeled.status).toBe("ok");
    if (labeled.status !== "ok") return;
    expect(labeled.value.labels).toEqual({ a: "b" });
    expect(Object.prototype.hasOwnProperty.call(labeled.value, "injectedItems")).toBe(false);
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateDeliveryEnvelopeShapeV1");
    expect(SOURCE).toContain("16384");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("session-injection");
    expect(SOURCE).not.toContain("sha256");
  });
});
