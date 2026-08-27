import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePendingResponseReceiptCoreV1 } from "../../../src/agent/core/domain/pending-response-receipt.js";
import {
  decodePendingRecordV1,
  projectPendingSnapshotV1,
} from "../../../src/agent/core/domain/pending.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  pendingId?: string;
  operationId?: string;
  responseRevision?: number;
  outcome?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/pending-response-receipt.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/pending-response-receipt.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-time",
  "missing-outcome",
  "missing-operation",
  "wrong-kind",
  "extra-root",
  "unknown-outcome",
] as const;

const LEGAL_PENDING = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "pending", id: "pending-text", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session", id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "operation-1", revision: 1 }),
  state: "open",
  kind: "text",
  safePromptSummary: "ask text",
  expiresAt: "2026-08-13T00:00:00.000Z",
  textMaxUtf8Bytes: 64,
});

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

describe("FX-ITEM-10-036 PendingResponseReceipt core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePendingResponseReceiptCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("PENDING_RECEIPT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.pendingRef)).toBe(true);
    expect(Object.isFrozen(result.value.operationRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "pendingRef",
      "responseRevision",
      "outcome",
      "operationRef",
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
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "respondedAt")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "decision")).toBe(false);
  });

  it("001 record and 005-A snapshot envelopes are independently illegal here", () => {
    expect(decodePendingRecordV1(LEGAL_PENDING).status).toBe("ok");
    const snapshot = projectPendingSnapshotV1(LEGAL_PENDING);
    expect(snapshot.status).toBe("ok");
    expect(validatePendingResponseReceiptCoreV1(LEGAL_PENDING)).toEqual({
      status: "error",
      code: "PENDING_INVALID",
    });
    if (snapshot.status === "ok") {
      expect(validatePendingResponseReceiptCoreV1(snapshot.value)).toEqual({
        status: "error",
        code: "PENDING_INVALID",
      });
    }
    expect(decodePendingRecordV1(LEGAL_RECEIPT)).toEqual({
      status: "error",
      code: "PENDING_INVALID",
    });
    const result = validatePendingResponseReceiptCoreV1(LEGAL_RECEIPT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("pending-response-receipt-1");
    expect(result.value.responseRevision).toBe(1);
    expect(result.value.outcome).toBe("accepted");
  });

  it("responseRevision=-0 is PENDING_INVALID", () => {
    expect(
      validatePendingResponseReceiptCoreV1({
        ...LEGAL_RECEIPT,
        responseRevision: -0,
      }),
    ).toEqual({ status: "error", code: "PENDING_INVALID" });
  });

  it("responseRevision=2 with ref.revision=1 is ok", () => {
    const unequal = validatePendingResponseReceiptCoreV1({
      ...LEGAL_RECEIPT,
      responseRevision: 2,
    });
    expect(unequal.status).toBe("ok");
    if (unequal.status !== "ok") throw new Error("expected ok");
    expect(unequal.value.responseRevision).toBe(2);
    expect(unequal.value.ref.revision).toBe(1);
  });

  it("source calls requireExactRef and does not invent receipt codes", () => {
    expect(SOURCE).toContain("requireExactRef");
    expect(SOURCE).not.toContain("projectPendingSnapshotV1");
    expect(SOURCE).not.toContain("getPendingRecoveryViewV1");
    expect(SOURCE).not.toContain("PENDING_RECEIPT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
