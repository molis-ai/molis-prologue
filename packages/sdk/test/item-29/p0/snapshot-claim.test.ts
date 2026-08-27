import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliverySnapshotAttemptV1 } from "../../../src/delivery/core/domain/snapshot-attempt.js";
import { validateDeliverySnapshotClaimV1 } from "../../../src/delivery/core/domain/snapshot-claim.js";
import { validateDeliverySnapshotReplyV1 } from "../../../src/delivery/core/domain/snapshot-reply.js";
import { validateDeliverySnapshotTerminalV1 } from "../../../src/delivery/core/domain/snapshot-terminal.js";
import { validateDeliverySnapshotTimedV1 } from "../../../src/delivery/core/domain/snapshot-timed.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  state?: string;
  createdAt?: string;
  expiresAt?: string;
  dispatchAttempt?: number;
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
  fixtureId: "FX-ITEM-29-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/snapshot-claim.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/snapshot-claim.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-reply",
  "extra-hash",
  "missing-term",
  "missing-attempt",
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

const LEGAL_REPLY = Object.freeze({
  ...LEGAL_TERM,
  responseRef: Object.freeze({ kind: "delivery", id: "dlv.2", revision: 1 }),
});

const LEGAL_ATTEMPT = Object.freeze({
  ...LEGAL_SPAN,
  dispatchAttempt: 0,
});

const LEGAL_CLAIM = Object.freeze({
  ...LEGAL_ATTEMPT,
  terminalReceiptRef: Object.freeze({ kind: "delivery-receipt", id: "dlv.rcpt.1", revision: 1 }),
});

describe("FX-ITEM-29-032 Delivery timed snapshot ATTEMPT+terminalReceiptRef", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliverySnapshotClaimV1(row.input);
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
    expect(Object.keys(result.value)).toEqual([
      "envelope",
      "state",
      "revision",
      "dispatchAttempt",
      "terminalReceiptRef",
    ]);
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.revision).toBe(1);
    expect(result.value.dispatchAttempt).toBe(row.expected.dispatchAttempt);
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
    expect(Object.prototype.hasOwnProperty.call(result.value, "responseRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "hopCount")).toBe(false);
  });

  it("ATTEMPT four-key, TERM four-key, SPAN three-key and REPLY five-key envelopes are independently illegal here", () => {
    expect(validateDeliverySnapshotAttemptV1(LEGAL_ATTEMPT).status).toBe("ok");
    expect(validateDeliverySnapshotTerminalV1(LEGAL_TERM).status).toBe("ok");
    expect(validateDeliverySnapshotTimedV1(LEGAL_SPAN).status).toBe("ok");
    expect(validateDeliverySnapshotReplyV1(LEGAL_REPLY).status).toBe("ok");
    expect(validateDeliverySnapshotClaimV1(LEGAL_ATTEMPT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotClaimV1(LEGAL_TERM)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotClaimV1(LEGAL_SPAN)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotClaimV1(LEGAL_REPLY)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotAttemptV1(LEGAL_CLAIM)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliverySnapshotClaimV1(LEGAL_CLAIM);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.envelope.deliveryRef.id).toBe("dlv.1");
    expect(result.value.terminalReceiptRef.id).toBe("dlv.rcpt.1");
    expect(result.value.dispatchAttempt).toBe(0);
    expect(result.value.state).toBe("queued");
  });

  it("terminalReceiptRef.revision=-0 is DELIVERY_INVALID", () => {
    expect(
      validateDeliverySnapshotClaimV1({
        ...LEGAL_CLAIM,
        terminalReceiptRef: Object.freeze({
          kind: "delivery-receipt",
          id: "dlv.rcpt.1",
          revision: -0,
        }),
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source calls ATTEMPT and does not call TERM/REPLY/SPAN/SEAL/SNAPSHOT or invent claim codes", () => {
    expect(SOURCE).toContain("validateDeliverySnapshotAttemptV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotTerminalV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotReplyV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotTimedV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeSealV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotCoreV1");
    expect(SOURCE).not.toContain("DELIVERY_CLAIM_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_ATTEMPT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
    expect(SOURCE).not.toContain("subagent/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
