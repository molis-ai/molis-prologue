import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryEnvelopeParentV1 } from "../../../src/delivery/core/domain/envelope-parent.js";
import { validateDeliveryEnvelopeTtlV1 } from "../../../src/delivery/core/domain/envelope-ttl.js";
import { validateDeliveryEnvelopeLinkV1 } from "../../../src/delivery/core/domain/envelope-link.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  correlationId?: string;
  createdAt?: string;
  expiresAt?: string;
  parentId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/envelope-parent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/envelope-parent.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hop",
  "extra-reply",
  "missing-parent",
  "missing-expiry",
  "wrong-kind",
  "extra-root",
  "extra-kind",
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

const LEGAL_PARENT = Object.freeze({
  ...LEGAL_TTL,
  parentDeliveryRef: Object.freeze({ kind: "delivery", id: "dlv.0", revision: 1 }),
});

const LEGAL_LINK = Object.freeze({
  ...LEGAL_TTL,
  replyTo: Object.freeze({ kind: "delivery", id: "dlv.2", revision: 1 }),
});

describe("FX-ITEM-29-030 Delivery envelope parentDeliveryRef", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-030");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryEnvelopeParentV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.deliveryRef)).toBe(true);
    expect(Object.isFrozen(result.value.parentDeliveryRef)).toBe(true);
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
      "parentDeliveryRef",
    ]);
    expect(result.value.deliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.deliveryId,
      revision: 1,
    });
    expect(result.value.correlationId).toBe(row.expected.correlationId);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
    expect(result.value.parentDeliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.parentId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "hopCount")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "replyTo")).toBe(false);
  });

  it("TTL eight-key envelope is independently illegal here", () => {
    expect(validateDeliveryEnvelopeTtlV1(LEGAL_TTL).status).toBe("ok");
    expect(validateDeliveryEnvelopeParentV1(LEGAL_TTL)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeTtlV1(LEGAL_PARENT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliveryEnvelopeParentV1(LEGAL_PARENT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.parentDeliveryRef.id).toBe("dlv.0");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("LINK nine-key envelope is independently illegal here", () => {
    expect(validateDeliveryEnvelopeLinkV1(LEGAL_LINK).status).toBe("ok");
    expect(validateDeliveryEnvelopeParentV1(LEGAL_LINK)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeLinkV1(LEGAL_PARENT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
  });

  it("parentDeliveryRef.revision=-0 is DELIVERY_INVALID", () => {
    expect(
      validateDeliveryEnvelopeParentV1({
        ...LEGAL_PARENT,
        parentDeliveryRef: { kind: "delivery", id: "dlv.0", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source calls TTL and does not call LINK/TIME/CORE/SEAL/ENVELOPE/REPLY", () => {
    expect(SOURCE).toContain("validateDeliveryEnvelopeTtlV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeLinkV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeTimeV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeSealV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeDraftV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotReplyV1");
    expect(SOURCE).not.toContain("validateDeliveryEndpointV1");
    expect(SOURCE).not.toContain("DELIVERY_PARENT_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_LINK_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("artifact/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
