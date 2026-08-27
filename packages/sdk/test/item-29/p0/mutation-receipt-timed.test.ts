import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliveryMutationReceiptCoreV1 } from "../../../src/delivery/core/domain/mutation-receipt.js";
import { validateDeliveryMutationReceiptTimedV1 } from "../../../src/delivery/core/domain/mutation-receipt-timed.js";
import { validateDeliverySnapshotTimedV1 } from "../../../src/delivery/core/domain/snapshot-timed.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  state?: string;
  createdAt?: string;
  expiresAt?: string;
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
  fixtureId: "FX-ITEM-29-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/mutation-receipt-timed.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/mutation-receipt-timed.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fingerprint",
  "extra-hop",
  "missing-expires",
  "missing-replayed",
  "extra-root",
  "empty-created",
  "extra-dispatch",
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

const LEGAL_SEAL = Object.freeze({
  ...LEGAL_DRAFT,
  createdAt: "created.1",
  expiresAt: "exp.1",
});

const LEGAL_SNAPSHOT = Object.freeze({
  envelope: LEGAL_DRAFT,
  state: "queued",
  revision: 1,
});

const LEGAL_SPAN = Object.freeze({
  envelope: LEGAL_SEAL,
  state: "queued",
  revision: 1,
});

const LEGAL_MUTATION = Object.freeze({
  schemaVersion: 1,
  snapshot: LEGAL_SNAPSHOT,
  replayed: false,
});

const LEGAL_APPLY = Object.freeze({
  schemaVersion: 1,
  snapshot: LEGAL_SPAN,
  replayed: false,
});

describe("FX-ITEM-29-025 Delivery timed mutation receipt", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliveryMutationReceiptTimedV1(row.input);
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
    expect(Object.keys(result.value.snapshot)).toEqual(["envelope", "state", "revision"]);
    expect(Object.keys(result.value.snapshot.envelope)).toEqual([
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
    expect(result.value.replayed).toBe(row.expected.replayed);
    expect(result.value.snapshot.state).toBe(row.expected.state);
    expect(result.value.snapshot.revision).toBe(1);
    expect(result.value.snapshot.envelope.deliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.deliveryId,
      revision: 1,
    });
    expect(result.value.snapshot.envelope.createdAt).toBe(row.expected.createdAt);
    expect(result.value.snapshot.envelope.expiresAt).toBe(row.expected.expiresAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "commandFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "hopCount")).toBe(false);
  });

  it("MUTATION three-key and SPAN three-key are independently illegal here", () => {
    expect(validateDeliveryMutationReceiptCoreV1(LEGAL_MUTATION).status).toBe("ok");
    expect(validateDeliveryMutationReceiptTimedV1(LEGAL_MUTATION)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotTimedV1(LEGAL_SPAN).status).toBe("ok");
    expect(validateDeliveryMutationReceiptTimedV1(LEGAL_SPAN)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliveryMutationReceiptCoreV1(LEGAL_APPLY)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotTimedV1(LEGAL_APPLY)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliveryMutationReceiptTimedV1(LEGAL_APPLY);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.snapshot.envelope.expiresAt).toBe("exp.1");
    expect(result.value.replayed).toBe(false);
  });

  it("source calls SPAN and MUTATION and does not call SNAPSHOT/SEAL/ENVELOPE", () => {
    expect(SOURCE).toContain("validateDeliverySnapshotTimedV1");
    expect(SOURCE).toContain("validateDeliveryMutationReceiptCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeDraftV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeSealV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeTtlV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeTimeV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEndpointV1");
    expect(SOURCE).not.toContain("DELIVERY_RECEIPT_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_MUTATION_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("artifact/domain");
  });
});
