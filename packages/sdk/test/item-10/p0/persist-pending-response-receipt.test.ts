import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  getPendingResponseReceiptV1,
  persistPendingResponseReceiptV1,
  type PersistPendingResponseReceiptResultV1,
} from "../../../src/agent/core/application/persist-pending-response-receipt.js";
import { validatePendingResponseReceiptTimedV1 } from "../../../src/agent/core/domain/pending-response-receipt-timed.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  outcome?: string;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  receiptId: string;
  key: string;
  fingerprint?: boolean;
  origin?: boolean;
  omitRespondedAt?: boolean;
  seed?: boolean;
  latest?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist" | "get";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-042";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/pending-response-receipt-ledger.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/persist-pending-response-receipt.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "persist-ok",
  "extra-fingerprint",
  "extra-origin",
  "missing-responded",
  "get-after-persist",
  "get-missing",
  "get-extra-key",
]);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;

function legalReceipt(id: string, respondedAt = "responded.1"): Record<string, unknown> {
  return {
    ref: { kind: "pending-response-receipt", id, revision: 1 },
    pendingRef: { kind: "pending", id: "pending-text", revision: 1 },
    responseRevision: 1,
    outcome: "accepted",
    operationRef: { kind: "operation", id: "operation-1", revision: 1 },
    respondedAt,
  };
}

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number },
) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      if (request.kind === "pending-response-receipt") counts.commit += 1;
      return store.commit(request);
    },
  };
}

async function runCase(row: FixtureCase): Promise<{
  result: PersistPendingResponseReceiptResultV1;
  counts: { commit: number };
}> {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const counts = { commit: 0 };
  const wrapped = wrapStore(store, counts);
  const receipt = legalReceipt(row.input.receiptId);
  if (row.input.omitRespondedAt === true) {
    delete receipt.respondedAt;
  }
  if (row.input.seed === true || row.operation === "get") {
    if (row.input.seed === true) {
      const seeded = await persistPendingResponseReceiptV1({
        store: wrapped,
        owner: OWNER,
        receipt,
        idempotencyKey: row.input.key,
      });
      if (row.operation === "get" && seeded.status !== "ok" && row.expected.status === "ok") {
        return { result: seeded, counts };
      }
    }
  }
  if (row.operation === "get") {
    const envelope: Record<string, unknown> = {
      store: wrapped,
      owner: OWNER,
      receiptRef: { kind: "pending-response-receipt", id: row.input.receiptId, revision: 1 },
    };
    if (row.input.latest === true) envelope.latest = true;
    return { result: await getPendingResponseReceiptV1(envelope), counts };
  }
  const envelope: Record<string, unknown> = {
    store: wrapped,
    owner: OWNER,
    receipt,
    idempotencyKey: row.input.key,
  };
  if (row.input.fingerprint === true) envelope.fingerprint = "x";
  if (row.input.origin === true) envelope.origin = "https://example.invalid";
  return { result: await persistPendingResponseReceiptV1(envelope), counts };
}

describe("WO-ITEM-10-005 leftover PendingResponseReceipt persist", () => {
  it("loads closed FX-ITEM-10-042", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-042");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("keeps Clock, public facade, and digest off the production path", () => {
    expect(SOURCE).toContain("persistPendingResponseReceiptV1");
    expect(SOURCE).toContain("getPendingResponseReceiptV1");
    expect(SOURCE).toContain("validatePendingResponseReceiptTimedV1");
    expect(SOURCE).toContain("pending-response-receipt-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("FX-ITEM-10-002");
    expect(SOURCE).not.toContain("persistOrdinaryPendingRespondV1");
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const { result, counts } = await runCase(row);
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      expect(result.status).toBe(row.expected.status);
      if (row.expected.status === "error") {
        if (result.status !== "error") return;
        expect(result.code).toBe(row.expected.code);
        return;
      }
      if (result.status !== "ok") return;
      expect(result.value.receipt.outcome).toBe(row.expected.outcome);
      expect(result.value.receiptRef.id).toBe(row.input.receiptId);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(result.value.receipt, "fingerprint")).toBe(false);
    });
  }

  it("same-key replay writes zero and conflict/exists stay fail-closed", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const receipt = legalReceipt("receipt.replay");
    const first = await persistPendingResponseReceiptV1({
      store: wrapped,
      owner: OWNER,
      receipt,
      idempotencyKey: "same-key",
    });
    expect(first.status).toBe("ok");
    const afterFirst = counts.commit;
    const replay = await persistPendingResponseReceiptV1({
      store: wrapped,
      owner: OWNER,
      receipt,
      idempotencyKey: "same-key",
    });
    expect(replay.status).toBe("ok");
    expect(counts.commit).toBe(afterFirst);
    expect(
      await persistPendingResponseReceiptV1({
        store: wrapped,
        owner: OWNER,
        receipt: legalReceipt("receipt.replay", "responded.2"),
        idempotencyKey: "same-key",
      }),
    ).toEqual({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
    expect(
      await persistPendingResponseReceiptV1({
        store: wrapped,
        owner: OWNER,
        receipt,
        idempotencyKey: "other-key",
      }),
    ).toEqual({ status: "error", code: "PENDING_ALREADY_EXISTS" });
    expect(counts.commit).toBe(afterFirst);
    expect(
      await getPendingResponseReceiptV1({
        store: wrapped,
        owner: OWNER,
        receiptRef: { kind: "pending-response-receipt", id: "receipt.replay", revision: 2 },
      }),
    ).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
    const timed = validatePendingResponseReceiptTimedV1(receipt);
    expect(timed.status).toBe("ok");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(computeAtomicCommitFingerprint).toEqual(expect.any(Function));
  });
});
