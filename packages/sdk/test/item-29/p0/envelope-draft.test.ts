import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryEnvelopeCoreV1 } from "../../../src/delivery/core/domain/envelope-core.js";
import { validateDeliveryEnvelopeDraftV1 } from "../../../src/delivery/core/domain/envelope-draft.js";
import {
  DELIVERY_INLINE_TEXT_LIMIT_BYTES,
  validateDeliveryEnvelopeShapeV1,
} from "../../../src/delivery/core/domain/envelope-shape.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  kind?: string;
  correlationId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/envelope-draft.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/envelope-draft.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hop",
  "extra-created",
  "missing-kind",
  "missing-core",
  "extra-inject",
  "extra-root",
  "empty-id",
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

const LEGAL_SHAPE = Object.freeze({
  kind: "notify",
  body: Object.freeze({ kind: "inline", mediaType: "text/plain", text: "hello" }),
});

const LEGAL_DRAFT = Object.freeze({
  ...LEGAL_CORE,
  ...LEGAL_SHAPE,
});

describe("FX-ITEM-29-018 Delivery envelope draft", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryEnvelopeDraftV1(row.input);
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
    expect(Object.prototype.hasOwnProperty.call(result.value, "labels")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "injectedItems")).toBe(false);
  });

  it("CORE and 001-A reject the eight-key draft that this Domain accepts", () => {
    expect(validateDeliveryEnvelopeCoreV1(LEGAL_DRAFT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeShapeV1(LEGAL_DRAFT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliveryEnvelopeDraftV1(LEGAL_DRAFT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.kind).toBe("notify");
    expect(result.value.deliveryRef.id).toBe("dlv.1");
  });

  it("CORE six keys and 001-A shape are independently illegal here", () => {
    expect(validateDeliveryEnvelopeCoreV1(LEGAL_CORE).status).toBe("ok");
    expect(validateDeliveryEnvelopeDraftV1(LEGAL_CORE)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeShapeV1(LEGAL_SHAPE).status).toBe("ok");
    expect(validateDeliveryEnvelopeDraftV1(LEGAL_SHAPE)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
  });

  it("inline overflow and -0 revision pass through CORE/001-A codes", () => {
    expect(
      validateDeliveryEnvelopeDraftV1({
        ...LEGAL_DRAFT,
        body: {
          kind: "inline",
          mediaType: "text/plain",
          text: "a".repeat(DELIVERY_INLINE_TEXT_LIMIT_BYTES + 1),
        },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_PAYLOAD_TOO_LARGE" });
    expect(
      validateDeliveryEnvelopeDraftV1({
        ...LEGAL_DRAFT,
        deliveryRef: { kind: "delivery", id: "dlv.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      validateDeliveryEnvelopeDraftV1({
        ...LEGAL_DRAFT,
        source: { kind: "session", ref: { kind: "session", id: "", revision: 1 } },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_REF_INVALID" });
  });

  it("source calls CORE and 001-A and does not wrap ENDPOINT or invent envelope codes", () => {
    expect(SOURCE).toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).toContain("validateDeliveryEnvelopeShapeV1");
    expect(SOURCE).not.toContain("classifyDeliveryTransitionV1");
    expect(SOURCE).not.toContain("validateDeliveryEndpointV1");
    expect(SOURCE).not.toContain("DELIVERY_ENVELOPE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
