import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryEndpointV1 } from "../../../src/delivery/core/domain/endpoint.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/endpoint.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/endpoint.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-session",
  "legal-run",
  "unknown-kind",
  "extra-key",
  "empty-id",
  "wrong-ref-kind",
  "extra-root",
  "missing-sessionRef",
] as const;

describe("FX-ITEM-29-016 DeliveryEndpoint envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryEndpointV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(result.value.kind).toBe(row.expected.kind);
    if (result.value.kind === "agent-run") {
      expect(Object.isFrozen(result.value.sessionRef)).toBe(true);
      expect(Object.keys(result.value)).toEqual(["kind", "ref", "sessionRef"]);
      return;
    }
    expect(Object.keys(result.value)).toEqual(["kind", "ref"]);
  });

  it("revision -0 is DELIVERY_REF_INVALID", () => {
    const result = validateDeliveryEndpointV1({
      endpoint: {
        kind: "session",
        ref: { kind: "session", id: "sess.1", revision: -0 },
      },
    });
    expect(result).toEqual({ status: "error", code: "DELIVERY_REF_INVALID" });
  });

  it("source does not wrap 001-A/B or invent hop/fingerprint", () => {
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeShapeV1");
    expect(SOURCE).not.toContain("classifyDeliveryTransitionV1");
    expect(SOURCE).not.toContain("DELIVERY_ENDPOINT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
