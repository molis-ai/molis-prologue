import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryEnvelopeJoinV1 } from "../../../src/delivery/core/domain/envelope-join.js";
import { validateDeliveryEnvelopeLinkV1 } from "../../../src/delivery/core/domain/envelope-link.js";
import { validateDeliveryEnvelopeParentV1 } from "../../../src/delivery/core/domain/envelope-parent.js";
import { validateDeliveryEnvelopeSealV1 } from "../../../src/delivery/core/domain/envelope-seal.js";
import { validateDeliveryEnvelopeTtlV1 } from "../../../src/delivery/core/domain/envelope-ttl.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  correlationId?: string;
  createdAt?: string;
  expiresAt?: string;
  replyToId?: string;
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
  fixtureId: "FX-ITEM-29-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/envelope-join.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/envelope-join.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hop",
  "extra-hash",
  "missing-parent",
  "missing-reply",
  "wrong-kind",
  "extra-root",
  "extra-kind",
] as const;

const LEGAL_TTL = Object.freeze({
  schemaVersion: 1,
  deliveryRef: Object.freeze({ kind: "delivery" as const, id: "dlv.1", revision: 1 }),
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

const LEGAL_REPLY_TO = Object.freeze({ kind: "delivery" as const, id: "dlv.2", revision: 1 });
const LEGAL_PARENT_REF = Object.freeze({ kind: "delivery" as const, id: "dlv.0", revision: 1 });

const LEGAL_LINK = Object.freeze({
  ...LEGAL_TTL,
  replyTo: LEGAL_REPLY_TO,
});

const LEGAL_PARENT = Object.freeze({
  ...LEGAL_TTL,
  parentDeliveryRef: LEGAL_PARENT_REF,
});

const LEGAL_JOIN = Object.freeze({
  ...LEGAL_LINK,
  parentDeliveryRef: LEGAL_PARENT_REF,
});

const LEGAL_SEAL = Object.freeze({
  ...LEGAL_TTL,
  kind: "notify",
  body: Object.freeze({ kind: "inline", mediaType: "text/plain", text: "hello" }),
});

describe("FX-ITEM-29-034 Delivery envelope LINK+parentDeliveryRef", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryEnvelopeJoinV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_JOIN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_PARENT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_LINK_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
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
      "replyTo",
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
    expect(result.value.replyTo).toEqual({
      kind: "delivery",
      id: row.expected.replyToId,
      revision: 1,
    });
    expect(result.value.parentDeliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.parentId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "hopCount")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("LINK nine-key, PARENT nine-key, SEAL timed shape and TTL eight-key envelopes are independently illegal here", () => {
    expect(validateDeliveryEnvelopeLinkV1(LEGAL_LINK).status).toBe("ok");
    expect(validateDeliveryEnvelopeParentV1(LEGAL_PARENT).status).toBe("ok");
    expect(validateDeliveryEnvelopeSealV1(LEGAL_SEAL).status).toBe("ok");
    expect(validateDeliveryEnvelopeTtlV1(LEGAL_TTL).status).toBe("ok");
    expect(validateDeliveryEnvelopeJoinV1(LEGAL_LINK)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeJoinV1(LEGAL_PARENT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeJoinV1(LEGAL_SEAL)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeJoinV1(LEGAL_TTL)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryEnvelopeLinkV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliveryEnvelopeJoinV1(LEGAL_JOIN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.parentDeliveryRef).toEqual(LEGAL_PARENT_REF);
    expect(result.value.replyTo).toEqual(LEGAL_REPLY_TO);
  });

  it("parentDeliveryRef.revision=-0 is DELIVERY_INVALID", () => {
    expect(
      validateDeliveryEnvelopeJoinV1({
        ...LEGAL_JOIN,
        parentDeliveryRef: { kind: "delivery", id: "dlv.0", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source extracts LINK and does not invent join codes", () => {
    expect(SOURCE).toContain("validateDeliveryEnvelopeLinkV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeParentV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeTtlV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeSealV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeTimeV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("DELIVERY_JOIN_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_PARENT_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_LINK_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("skill/domain");
  });
});
