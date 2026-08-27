import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryEnvelopeDraftV1 } from "../../../src/delivery/core/domain/envelope-draft.js";
import { DELIVERY_INLINE_TEXT_LIMIT_BYTES } from "../../../src/delivery/core/domain/envelope-shape.js";
import { validateDeliverySnapshotCoreV1 } from "../../../src/delivery/core/domain/snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  state?: string;
  revision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/snapshot-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/snapshot-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-attempt",
  "extra-hop",
  "missing-state",
  "missing-envelope",
  "unknown-state",
  "extra-root",
  "empty-id",
] as const;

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

const LEGAL_SNAPSHOT = Object.freeze({
  envelope: LEGAL_DRAFT,
  state: "queued",
  revision: 1,
});

describe("FX-ITEM-29-019 Delivery snapshot core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliverySnapshotCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.envelope)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["envelope", "state", "revision"]);
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.envelope.deliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.deliveryId,
      revision: 1,
    });
    expect(result.value.envelope.kind).toBe("notify");
  });

  it("ENVELOPE rejects the three-key snapshot that this Domain accepts", () => {
    expect(validateDeliveryEnvelopeDraftV1(LEGAL_SNAPSHOT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliverySnapshotCoreV1(LEGAL_SNAPSHOT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.state).toBe("queued");
    expect(result.value.envelope.deliveryRef.id).toBe("dlv.1");
  });

  it("ENVELOPE draft is independently illegal here", () => {
    expect(validateDeliveryEnvelopeDraftV1(LEGAL_DRAFT).status).toBe("ok");
    expect(validateDeliverySnapshotCoreV1(LEGAL_DRAFT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
  });

  it("revision=-0 and inline overflow pass through", () => {
    expect(
      validateDeliverySnapshotCoreV1({
        ...LEGAL_SNAPSHOT,
        revision: -0,
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      validateDeliverySnapshotCoreV1({
        envelope: {
          ...LEGAL_DRAFT,
          body: {
            kind: "inline",
            mediaType: "text/plain",
            text: "a".repeat(DELIVERY_INLINE_TEXT_LIMIT_BYTES + 1),
          },
        },
        state: "queued",
        revision: 1,
      }),
    ).toEqual({ status: "error", code: "DELIVERY_PAYLOAD_TOO_LARGE" });
  });

  it("source calls ENVELOPE and does not wrap 001-B or invent snapshot codes", () => {
    expect(SOURCE).toContain("validateDeliveryEnvelopeDraftV1");
    expect(SOURCE).not.toContain("classifyDeliveryTransitionV1");
    expect(SOURCE).not.toContain("validateDeliveryEndpointV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).not.toContain("classifyDeliveryStateV1");
    expect(SOURCE).not.toContain("DELIVERY_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
