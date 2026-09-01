import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryEnvelopeContextV1 } from "../../../src/delivery/core/domain/envelope-context.js";
import { validateDeliveryEnvelopeJoinV1 } from "../../../src/delivery/core/domain/envelope-join.js";
import { validateDeliverySnapshotTieV1 } from "../../../src/delivery/core/domain/snapshot-tie.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  correlationId?: string;
  createdAt?: string;
  expiresAt?: string;
  replyToId?: string;
  parentId?: string;
  label?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/envelope-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/envelope-context.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hop",
  "extra-hash",
  "missing-context",
  "missing-parent",
  "extra-refs",
  "extra-root",
  "extra-labels",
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
const LEGAL_JOIN = Object.freeze({
  ...LEGAL_TTL,
  replyTo: LEGAL_REPLY_TO,
  parentDeliveryRef: LEGAL_PARENT_REF,
});
const LEGAL_CTX = Object.freeze({
  ...LEGAL_JOIN,
  context: Object.freeze({ labels: Object.freeze({ "lab.1": "val.1" }) }),
});
const LEGAL_TIE = Object.freeze({
  envelope: Object.freeze({
    ...LEGAL_TTL,
    kind: "notify",
    body: Object.freeze({ kind: "inline", mediaType: "text/plain", text: "hello" }),
  }),
  state: "queued",
  revision: 1,
  dispatchAttempt: 0,
  responseRef: Object.freeze({ kind: "delivery" as const, id: "dlv.9", revision: 1 }),
});

describe("FX-ITEM-29-036 Delivery envelope JOIN+context nested labels", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryEnvelopeContextV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("DELIVERY_INVALID");
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_CONTEXT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_LABEL_INVALID");
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_JOIN_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.context)).toBe(true);
    expect(Object.isFrozen(result.value.context.labels)).toBe(true);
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
      "context",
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
    expect(result.value.context.labels).toEqual({ "lab.1": row.expected.label });
    expect(Object.prototype.hasOwnProperty.call(result.value, "hopCount")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value.context, "operationRefs")).toBe(false);
  });

  it("JOIN ten-key and CTX eleven-key envelopes are independently illegal across siblings", () => {
    const joined = validateDeliveryEnvelopeJoinV1(LEGAL_JOIN);
    expect(joined.status).toBe("ok");
    expect(validateDeliveryEnvelopeContextV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const contextual = validateDeliveryEnvelopeContextV1(LEGAL_CTX);
    expect(contextual.status).toBe("ok");
    if (contextual.status !== "ok") throw new Error("expected ok");
    expect(contextual.value.context.labels).toEqual({ "lab.1": "val.1" });
    expect(Object.keys(contextual.value)).toEqual([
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
      "context",
    ]);
    expect(validateDeliveryEnvelopeJoinV1(LEGAL_CTX)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
  });

  it("TIE five-key envelope is DELIVERY_INVALID", () => {
    const tied = validateDeliverySnapshotTieV1(LEGAL_TIE);
    expect(tied.status).toBe("ok");
    expect(validateDeliveryEnvelopeContextV1(LEGAL_TIE)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
  });

  it("empty labels object is ok; missing nested labels is DELIVERY_INVALID", () => {
    const empty = validateDeliveryEnvelopeContextV1({
      ...LEGAL_JOIN,
      context: { labels: {} },
    });
    expect(empty.status).toBe("ok");
    if (empty.status !== "ok") throw new Error("expected ok");
    expect(empty.value.context.labels).toEqual({});
    expect(
      validateDeliveryEnvelopeContextV1({
        ...LEGAL_JOIN,
        context: {},
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("overlong label set, empty key, overlong key/value, NUL and unpaired surrogate are DELIVERY_INVALID", () => {
    const seventeen: Record<string, string> = {};
    for (let index = 0; index < 17; index += 1) {
      seventeen[`k.${index}`] = "v.1";
    }
    expect(
      validateDeliveryEnvelopeContextV1({
        ...LEGAL_JOIN,
        context: { labels: seventeen },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      validateDeliveryEnvelopeContextV1({
        ...LEGAL_JOIN,
        context: { labels: { "": "val.1" } },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      validateDeliveryEnvelopeContextV1({
        ...LEGAL_JOIN,
        context: { labels: { ["k".repeat(65)]: "val.1" } },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      validateDeliveryEnvelopeContextV1({
        ...LEGAL_JOIN,
        context: { labels: { "lab.1": "v".repeat(257) } },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      validateDeliveryEnvelopeContextV1({
        ...LEGAL_JOIN,
        context: { labels: { "lab.1": "va\0l" } },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      validateDeliveryEnvelopeContextV1({
        ...LEGAL_JOIN,
        context: { labels: { "lab.1": "va\uD800l" } },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source extracts JOIN and does not invent context codes", () => {
    expect(SOURCE).toContain("validateDeliveryEnvelopeJoinV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeLinkV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeParentV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeTtlV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotTieV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("DELIVERY_CONTEXT_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_LABEL_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
  });
});
