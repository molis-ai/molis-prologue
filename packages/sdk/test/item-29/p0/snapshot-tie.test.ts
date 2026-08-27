import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDeliverySnapshotAckV1 } from "../../../src/delivery/core/domain/snapshot-ack.js";
import { validateDeliverySnapshotAttemptV1 } from "../../../src/delivery/core/domain/snapshot-attempt.js";
import { validateDeliverySnapshotClaimV1 } from "../../../src/delivery/core/domain/snapshot-claim.js";
import { validateDeliverySnapshotReplyV1 } from "../../../src/delivery/core/domain/snapshot-reply.js";
import { validateDeliverySnapshotTieV1 } from "../../../src/delivery/core/domain/snapshot-tie.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deliveryId?: string;
  state?: string;
  createdAt?: string;
  expiresAt?: string;
  dispatchAttempt?: number;
  responseId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-29-035";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-29/snapshot-tie.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/delivery/core/domain/snapshot-tie.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-term",
  "extra-hash",
  "missing-reply",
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

const LEGAL_ACK = Object.freeze({
  ...LEGAL_CLAIM,
  responseRef: Object.freeze({ kind: "delivery", id: "dlv.2", revision: 1 }),
});

const LEGAL_TIE = Object.freeze({
  ...LEGAL_ATTEMPT,
  responseRef: Object.freeze({ kind: "delivery", id: "dlv.2", revision: 1 }),
});

describe("FX-ITEM-29-035 Delivery timed snapshot ATTEMPT+responseRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-29-035");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDeliverySnapshotTieV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_TIE_INVALID");
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_ACK_INVALID");
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_CLAIM_INVALID");
      expect(result.status === "error" && result.code).not.toBe("DELIVERY_REPLY_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.envelope)).toBe(true);
    expect(Object.isFrozen(result.value.responseRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "envelope",
      "state",
      "revision",
      "dispatchAttempt",
      "responseRef",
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
    expect(result.value.responseRef).toEqual({
      kind: "delivery",
      id: row.expected.responseId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "terminalReceiptRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "hopCount")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "context")).toBe(false);
  });

  it("ATTEMPT four-key, ACK six-key, CLAIM five-key and REPLY five-key envelopes are independently illegal here", () => {
    expect(validateDeliverySnapshotAttemptV1(LEGAL_ATTEMPT).status).toBe("ok");
    expect(validateDeliverySnapshotAckV1(LEGAL_ACK).status).toBe("ok");
    expect(validateDeliverySnapshotClaimV1(LEGAL_CLAIM).status).toBe("ok");
    expect(validateDeliverySnapshotReplyV1(LEGAL_REPLY).status).toBe("ok");
    expect(validateDeliverySnapshotTieV1(LEGAL_ATTEMPT)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotTieV1(LEGAL_ACK)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotTieV1(LEGAL_CLAIM)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotTieV1(LEGAL_REPLY)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    expect(validateDeliverySnapshotAttemptV1(LEGAL_TIE)).toEqual({
      status: "error",
      code: "DELIVERY_INVALID",
    });
    const result = validateDeliverySnapshotTieV1(LEGAL_TIE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.envelope.deliveryRef.id).toBe("dlv.1");
    expect(result.value.responseRef.id).toBe("dlv.2");
    expect(result.value.dispatchAttempt).toBe(0);
  });

  it("responseRef.revision=-0 is DELIVERY_INVALID", () => {
    expect(
      validateDeliverySnapshotTieV1({
        ...LEGAL_TIE,
        responseRef: { kind: "delivery", id: "dlv.2", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "DELIVERY_INVALID" });
  });

  it("source extracts ATTEMPT and does not invent tie codes", () => {
    expect(SOURCE).toContain("validateDeliverySnapshotAttemptV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotAckV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotClaimV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotReplyV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotTerminalV1");
    expect(SOURCE).not.toContain("validateDeliverySnapshotTimedV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeTimeV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateDeliveryEnvelopeJoinV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("DELIVERY_TIE_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_ACK_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_CLAIM_INVALID");
    expect(SOURCE).not.toContain("DELIVERY_REPLY_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
