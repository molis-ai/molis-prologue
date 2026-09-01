import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliverySnapshotTerminalV1 } from "../../../src/delivery/core/domain/snapshot-terminal.js";
import { validateDeliverySnapshotTimedV1 } from "../../../src/delivery/core/domain/snapshot-timed.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  state?: string;
  createdAt?: string;
  expiresAt?: string;
  receiptId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/snapshot-terminal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/snapshot-terminal.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-dispatch",
  "extra-response",
  "missing-terminal",
  "missing-state",
  "wrong-kind",
  "extra-root",
  "extra-hop",
] as const;

const LEGAL_SEAL = Object.freeze({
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
  kind: "notify",
  body: Object.freeze({ kind: "inline", mediaType: "text/plain", text: "hello" }),
});

const LEGAL_SPAN = Object.freeze({
  envelope: LEGAL_SEAL,
  state: "queued",
  revision: 1,
});

const LEGAL_TERM = Object.freeze({
  ...LEGAL_SPAN,
  terminalReceiptRef: Object.freeze({ kind: "delivery-receipt", id: "dlv.rcpt.1", revision: 1 }),
});

describe("FX-ITEM-29-027 Delivery timed snapshot terminalReceiptRef", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliverySnapshotTerminalV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.envelope)).toBe(true);
    expect(Object.isFrozen(result.value.terminalReceiptRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["envelope", "state", "revision", "terminalReceiptRef"]);
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.revision).toBe(1);
    expect(result.value.envelope.deliveryRef).toEqual({
      kind: "delivery",
      id: row.expected.deliveryId,
      revision: 1,
    });
    expect(result.value.envelope.createdAt).toBe(row.expected.createdAt);
    expect(result.value.envelope.expiresAt).toBe(row.expected.expiresAt);
    expect(result.value.terminalReceiptRef).toEqual({
      kind: "delivery-receipt",
      id: row.expected.receiptId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "dispatchAttempt")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "hopCount")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "responseRef")).toBe(false);
  });

  it("SPAN three-key envelope is independently illegal here", () => {
    expect(validateDeliverySnapshotTimedV1(LEGAL_SPAN).status).toBe("ok");
    expect(validateDeliverySnapshotTerminalV1(LEGAL_SPAN)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotTimedV1(LEGAL_TERM)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliverySnapshotTerminalV1(LEGAL_TERM);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.envelope.expiresAt).toBe("exp.1");
    expect(result.value.terminalReceiptRef.id).toBe("dlv.rcpt.1");
  });

  it("terminalReceiptRef.revision=-0 is DELIVERY_INVALID", () => {
    expect(
      validateDeliverySnapshotTerminalV1({
        ...LEGAL_TERM,
        terminalReceiptRef: { kind: "delivery-receipt", id: "dlv.rcpt.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source calls SPAN and does not call SNAPSHOT/SEAL/ENVELOPE/APPLY/CAS", () => {
    expect(SOURCE).toContain("validateDeliverySnapshotTimedV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeSealV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeDraftV1");
    expect(SOURCE).not.toContain("validateDeliveryMutationReceiptTimedV1");
    expect(SOURCE).not.toContain("validateDeliveryMutationReceiptCasV1");
    expect(SOURCE).not.toContain("DELIVERY_TERMINAL_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_RECEIPT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("artifact/domain");
  });
});
