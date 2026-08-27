import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryEnvelopeDraftV1 } from "../../../src/delivery/core/domain/envelope-draft.js";
import { validateDeliveryEnvelopeSealV1 } from "../../../src/delivery/core/domain/envelope-seal.js";
import { validateDeliveryEnvelopeShapeV1 } from "../../../src/delivery/core/domain/envelope-shape.js";
import { validateDeliveryEnvelopeTtlV1 } from "../../../src/delivery/core/domain/envelope-ttl.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  kind?: string;
  correlationId?: string;
  createdAt?: string;
  expiresAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/envelope-seal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/envelope-seal.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hop",
  "missing-kind",
  "missing-expires",
  "extra-root",
  "empty-expires",
  "extra-context",
  "extra-labels",
] as const;

const LEGAL_TTL = Object.freeze({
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
  createdAt: "created.1",
  expiresAt: "exp.1",
});

const LEGAL_SHAPE = Object.freeze({
  kind: "notify",
  body: Object.freeze({ kind: "inline", mediaType: "text/plain", text: "hello" }),
});

const LEGAL_DRAFT = Object.freeze({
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
  kind: "notify",
  body: Object.freeze({ kind: "inline", mediaType: "text/plain", text: "hello" }),
});

const LEGAL_SEAL = Object.freeze({
  ...LEGAL_TTL,
  ...LEGAL_SHAPE,
});

describe("FX-ITEM-29-023 Delivery timed shape", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryEnvelopeSealV1(row.input);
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
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "deliveryRef",
      "owner",
      "source",
      "recipient",
      "correlationId",
      "createdAt",
      "expiresAt",
      "kind",
      "body",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.deliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.deliveryId,
      revision: 1,
    });
    expect(result.value.kind).toBe(row.expected.kind);
    expect(result.value.correlationId).toBe(row.expected.correlationId);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "labels")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "injectedItems")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "hopCount")).toBe(false);
  });

  it("TTL eight-key and ENVELOPE draft are independently illegal here", () => {
    expect(validateDeliveryEnvelopeTtlV1(LEGAL_TTL).status).toBe("ok");
    expect(validateDeliveryEnvelopeSealV1(LEGAL_TTL)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeDraftV1(LEGAL_DRAFT).status).toBe("ok");
    expect(validateDeliveryEnvelopeSealV1(LEGAL_DRAFT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeShapeV1(LEGAL_SHAPE).status).toBe("ok");
    expect(validateDeliveryEnvelopeTtlV1(LEGAL_SEAL)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeDraftV1(LEGAL_SEAL)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliveryEnvelopeSealV1(LEGAL_SEAL);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.kind).toBe("notify");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("source calls TTL and 001-A and does not call CORE/TIME/ENVELOPE", () => {
    expect(SOURCE).toContain("validateDeliveryEnvelopeTtlV1");
    expect(SOURCE).toContain("validateDeliveryEnvelopeShapeV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeTimeV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeDraftV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEndpointV1");
    expect(SOURCE).not.toContain("DELIVERY_TTL_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_ENVELOPE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("artifact/domain");
  });
});
