import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryEnvelopeCoreV1 } from "../../../src/delivery/core/domain/envelope-core.js";
import { validateDeliveryEnvelopeTimeV1 } from "../../../src/delivery/core/domain/envelope-time.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  correlationId?: string;
  createdAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/envelope-time.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/envelope-time.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hop",
  "extra-expires",
  "missing-created",
  "missing-ref",
  "extra-kind",
  "extra-root",
  "empty-created",
] as const;

const LEGAL_CORE = Object.freeze({
  schemaVersion: 1,
  deliveryRef: Object.freeze({ kind: "delivery", id: "dlv.1", revision: 1 }),
  owner: Object.freeze({ appId: "app.1", ownerSubjectId: "owner.1" }),
  source: Object.freeze({
    kind: "session",
    ref: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  }),
  recipient: Object.freeze({
    kind: "session",
    ref: Object.freeze({ kind: "session", id: "sess.2", revision: 1 }),
  }),
  correlationId: "corr.1",
});

const LEGAL_TIME = Object.freeze({
  ...LEGAL_CORE,
  createdAt: "created.1",
});

describe("FX-ITEM-29-021 Delivery envelope createdAt", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryEnvelopeTimeV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.deliveryRef)).toBe(true);
    expect(Object.isFrozen(result.value.owner)).toBe(true);
    expect(Object.isFrozen(result.value.source)).toBe(true);
    expect(Object.isFrozen(result.value.recipient)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "deliveryRef",
      "owner",
      "source",
      "recipient",
      "correlationId",
      "createdAt",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.deliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.deliveryId,
      revision: 1,
    });
    expect(result.value.correlationId).toBe(row.expected.correlationId);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.source.kind).toBe("session");
    expect(result.value.recipient.kind).toBe("session");
  });

  it("CORE six-key envelope is independently illegal here", () => {
    expect(validateDeliveryEnvelopeCoreV1(LEGAL_CORE).status).toBe("ok");
    expect(validateDeliveryEnvelopeTimeV1(LEGAL_CORE)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeCoreV1(LEGAL_TIME)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliveryEnvelopeTimeV1(LEGAL_TIME);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.deliveryRef.id).toBe("dlv.1");
    expect(result.value.createdAt).toBe("created.1");
  });

  it("createdAt with NUL is DELIVERY_INVALID", () => {
    expect(
      validateDeliveryEnvelopeTimeV1({
        ...LEGAL_TIME,
        createdAt: "created\0.1",
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source calls CORE and does not call ENVELOPE/ENDPOINT or invent time codes", () => {
    expect(SOURCE).toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeDraftV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEndpointV1");
    expect(SOURCE).not.toContain("DELIVERY_TIME_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_ENVELOPE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
  });
});
