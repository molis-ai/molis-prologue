import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryMutationReceiptCoreV1 } from "../../../src/delivery/core/domain/mutation-receipt.js";
import { validateDeliverySnapshotCoreV1 } from "../../../src/delivery/core/domain/snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  state?: string;
  revision?: number;
  replayed?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/mutation-receipt.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/mutation-receipt.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fingerprint",
  "extra-events",
  "missing-snapshot",
  "missing-replayed",
  "extra-nested",
  "extra-root",
  "wrong-schema",
] as const;

const LEGAL_SNAPSHOT = Object.freeze({
  envelope: Object.freeze({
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
  }),
  state: "queued",
  revision: 1,
});

const LEGAL_MUTATION = Object.freeze({
  schemaVersion: 1,
  snapshot: LEGAL_SNAPSHOT,
  replayed: false,
});

describe("FX-ITEM-29-020 Delivery mutation receipt core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryMutationReceiptCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.snapshot)).toBe(true);
    expect(Object.isFrozen(result.value.snapshot.envelope)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["schemaVersion", "snapshot", "replayed"]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.replayed).toBe(row.expected.replayed);
    expect(result.value.snapshot.state).toBe(row.expected.state);
    expect(result.value.snapshot.revision).toBe(row.expected.revision);
    expect(result.value.snapshot.envelope.deliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.deliveryId,
      revision: 1,
    });
  });

  it("SNAPSHOT three-key envelope is independently illegal here", () => {
    expect(validateDeliverySnapshotCoreV1(LEGAL_SNAPSHOT).status).toBe("ok");
    expect(validateDeliveryMutationReceiptCoreV1(LEGAL_SNAPSHOT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotCoreV1(LEGAL_MUTATION)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliveryMutationReceiptCoreV1(LEGAL_MUTATION);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.snapshot.envelope.deliveryRef.id).toBe("dlv.1");
    expect(result.value.replayed).toBe(false);
  });

  it("snapshot.revision=-0 and replayed=0 are DELIVERY_INVALID", () => {
    expect(
      validateDeliveryMutationReceiptCoreV1({
        ...LEGAL_MUTATION,
        snapshot: { ...LEGAL_SNAPSHOT, revision: -0 },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
    expect(
      validateDeliveryMutationReceiptCoreV1({
        ...LEGAL_MUTATION,
        replayed: 0,
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source calls SNAPSHOT and does not call ENVELOPE/CORE or invent receipt codes", () => {
    expect(SOURCE).toContain("validateDeliverySnapshotCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeDraftV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEndpointV1");
    expect(SOURCE).not.toContain("classifyDeliveryTransitionV1");
    expect(SOURCE).not.toContain("DELIVERY_RECEIPT_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_MUTATION_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
