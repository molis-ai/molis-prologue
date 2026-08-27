import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePendingResponseReceiptCoreV1 } from "../../../src/agent/core/domain/pending-response-receipt.js";
import { validatePendingResponseReceiptTimedV1 } from "../../../src/agent/core/domain/pending-response-receipt-timed.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  pendingId?: string;
  operationId?: string;
  responseRevision?: number;
  outcome?: string;
  respondedAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-037";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/pending-response-receipt-timed.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/pending-response-receipt-timed.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-decision",
  "missing-responded",
  "missing-outcome",
  "empty-responded",
  "extra-root",
  "unknown-outcome",
] as const;

const LEGAL_RECEIPT = Object.freeze({
  ref: Object.freeze({
    kind: "pending-response-receipt",
    id: "pending-response-receipt-1",
    revision: 1,
  }),
  pendingRef: Object.freeze({ kind: "pending", id: "pending-text", revision: 1 }),
  responseRevision: 1,
  outcome: "accepted",
  operationRef: Object.freeze({ kind: "operation", id: "operation-1", revision: 1 }),
});
const LEGAL_TIMED = Object.freeze({
  ...LEGAL_RECEIPT,
  respondedAt: "responded.1",
});

describe("FX-ITEM-10-037 PendingResponseReceipt respondedAt envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-037");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePendingResponseReceiptTimedV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("PENDING_RECEIPT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PENDING_TIME_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "pendingRef",
      "responseRevision",
      "outcome",
      "operationRef",
      "respondedAt",
    ]);
    expect(result.value.ref).toEqual({
      kind: "pending-response-receipt",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.pendingRef).toEqual({
      kind: "pending",
      id: row.expected.pendingId,
      revision: 1,
    });
    expect(result.value.operationRef).toEqual({
      kind: "operation",
      id: row.expected.operationId,
      revision: 1,
    });
    expect(result.value.responseRevision).toBe(row.expected.responseRevision);
    expect(result.value.outcome).toBe(row.expected.outcome);
    expect(result.value.respondedAt).toBe(row.expected.respondedAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "decision")).toBe(false);
  });

  it("005-D five-key and TIME six-key envelopes are independently illegal across domains", () => {
    expect(validatePendingResponseReceiptCoreV1(LEGAL_RECEIPT).status).toBe("ok");
    expect(validatePendingResponseReceiptTimedV1(LEGAL_RECEIPT)).toEqual({
      status: "error",
      code: "PENDING_INVALID",
    });
    expect(validatePendingResponseReceiptCoreV1(LEGAL_TIMED)).toEqual({
      status: "error",
      code: "PENDING_INVALID",
    });
    const result = validatePendingResponseReceiptTimedV1(LEGAL_TIMED);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.respondedAt).toBe("responded.1");
  });

  it("responseRevision -0 is PENDING_INVALID", () => {
    expect(
      validatePendingResponseReceiptTimedV1({
        ...LEGAL_TIMED,
        responseRevision: -0,
      }),
    ).toEqual({ status: "error", code: "PENDING_INVALID" });
  });

  it("source extracts 005-D and does not invent timed codes", () => {
    expect(SOURCE).toContain("validatePendingResponseReceiptCoreV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("projectPendingSnapshotV1");
    expect(SOURCE).not.toContain("getPendingRecoveryViewV1");
    expect(SOURCE).not.toContain("PENDING_RECEIPT_INVALID");
    expect(SOURCE).not.toContain("PENDING_TIME_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
