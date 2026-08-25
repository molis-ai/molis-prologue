import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  AtomicStorePort,
  CanonicalStoreData,
  LeaseStorePort,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  createOperationApplicationService,
  type SettleAttemptInput,
} from "../../src/session/core/application/operation-service.js";
import {
  copyAttemptRecordForDomain,
  projectAttemptSnapshot,
} from "../../src/session/core/index.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  disposition?: "applied";
  usageReceiptRefs?: readonly Readonly<{
    kind: string;
    id: string;
    revision: number;
  }>[];
  usageReceiptDigests?: readonly string[];
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "settle-attempt-usage-digests" | "copy-attempt-record";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-111";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/attempt-usage-receipt-digests.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const TRANSITIONS_SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
  "utf8",
);
const ATTEMPT_SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
  "utf8",
);
const BINDING_SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "empty-omit-ok",
  "empty-array-ok",
  "one-pair-ok",
  "copy-omit-empty",
  "copy-nonempty-omit",
  "copy-illegal-digest",
  "copy-sparse",
]);
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-004-as", revision: 1 });
const DIGEST_A = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" as const;
const DIGEST_PLAIN = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-as",
    runtimeInstanceId: "runtime-004-as",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-as",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-004-as",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-as"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> =>
      atomicKernel.get(input),
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> =>
      atomicKernel.commit(input),
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => leaseKernel.acquire(input),
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => leaseKernel.release(input),
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects: Object.freeze({
      sampleClock: () => {
        operationTime += 1;
        return Object.freeze({
          wallTimeMs: operationTime,
          monotonicMs: operationTime,
          clockFingerprint: "clock-operation-004-as",
        });
      },
    }),
  });
  return Object.freeze({ service, repository });
}

async function seedDispatched(harness: ReturnType<typeof makeHarness>, label: string) {
  const prepared = await harness.service.prepare({
    kind: "model_call",
    sessionRef: SESSION_REF,
    operationId: `operation-${label}`,
    inputFingerprint: digest(`${label}:input`),
    idempotencyKey: `${label}:prepare`,
  });
  const attempted = await harness.service.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: `attempt-${label}`,
    idempotencyKey: `${label}:attempt`,
  });
  return harness.service.markDispatched({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
    dispatchFingerprint: digest(`${label}:dispatch`),
    idempotencyKey: `${label}:dispatch`,
  });
}

function settleInput(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  row: FixtureCase,
  label: string,
): SettleAttemptInput {
  const input: Record<string, unknown> = {
    operationRef,
    attemptRef,
    outcome: row.input.outcome,
    usageReceiptRefs: row.input.usageReceiptRefs,
    resultResourceRefs: row.input.resultResourceRefs,
    terminalFingerprint: digest(`${label}:terminal`),
    idempotencyKey: `${label}:settle`,
  };
  if (Object.hasOwn(row.input, "usageReceiptDigests")) {
    input.usageReceiptDigests = row.input.usageReceiptDigests;
  }
  return Object.freeze(input) as unknown as SettleAttemptInput;
}

function copyInput(row: FixtureCase): unknown {
  if (row.id !== "copy-sparse") {
    return row.input;
  }
  const sparse: unknown[] = [DIGEST_A];
  delete sparse[0];
  return Object.freeze({
    ...row.input,
    usageReceiptDigests: sparse,
  });
}

describe("WO-ITEM-04-004-AS attempt usageReceiptDigests", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-111");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation === "settle-attempt-usage-digests" || row.operation === "copy-attempt-record").toBe(true);
    }
    expect(TRANSITIONS_SOURCE).toContain("usageReceiptDigests: command.usageReceiptDigests");
    expect(TRANSITIONS_SOURCE).toContain("usageReceiptDigests: Object.freeze([])");
    expect(SERVICE_SOURCE).toContain("compileUsageSettleBindingV1");
    expect(BINDING_SOURCE).toContain("expectedLength");
    expect(ATTEMPT_SOURCE).toContain("compileUsageSettleBindingV1");
    expect(BINDING_SOURCE).toContain("copyExactFingerprintArrayForUsageBinding");
    expect(ATTEMPT_SOURCE).not.toContain('from "../../model');
    expect(TRANSITIONS_SOURCE).not.toContain('from "../../model');
    expect(SERVICE_SOURCE).not.toContain('from "../../model');
    expect(ATTEMPT_SOURCE).not.toContain("HMAC");
    expect(TRANSITIONS_SOURCE).not.toContain("HMAC");
    expect(SERVICE_SOURCE).not.toContain("HMAC");
    expect(ATTEMPT_SOURCE).not.toContain("queryDigest");
    expect(TRANSITIONS_SOURCE).not.toContain("queryDigest");
    expect(SERVICE_SOURCE).not.toContain("queryDigest");
    expect(ATTEMPT_SOURCE).not.toContain("new Date");
    expect(TRANSITIONS_SOURCE).not.toContain("new Date");
    expect(SERVICE_SOURCE).not.toContain("new Date");
    expect(ATTEMPT_SOURCE).not.toContain("AtomicStore");
    expect(TRANSITIONS_SOURCE).not.toContain("AtomicStore");
    expect(SERVICE_SOURCE).not.toContain("AtomicStore");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "copy-attempt-record") {
      const copied = copyAttemptRecordForDomain(copyInput(row));
      if (row.expected.status === "error") {
        expect(copied).toBeUndefined();
        return;
      }
      expect(copied).toBeDefined();
      expect(copied?.usageReceiptRefs).toEqual(row.expected.usageReceiptRefs);
      expect(copied?.usageReceiptDigests).toEqual(row.expected.usageReceiptDigests);
      expect(Reflect.ownKeys(copied ?? {})).toContain("usageReceiptDigests");
      expect(Object.isFrozen(copied?.usageReceiptDigests)).toBe(true);
      return;
    }

    const harness = makeHarness();
    const seeded = await seedDispatched(harness, row.id);
    const input = settleInput(
      seeded.committedOperationRef,
      seeded.changedAttemptRef as ExactRef<"attempt">,
      row,
      row.id,
    );
    const result = await harness.service.settleAttempt(input);
    expect(result.disposition).toBe(row.expected.disposition);
    expect(result.commandKind).toBe("settle-attempt");
    expect(Object.isFrozen(result)).toBe(true);

    const stored = await harness.repository.get(result.committedOperationRef.id);
    const attempt = stored?.record.operation.attempts[0];
    expect(attempt?.usageReceiptRefs).toEqual(row.expected.usageReceiptRefs);
    expect(attempt?.usageReceiptDigests).toEqual(row.expected.usageReceiptDigests);
    expect(Reflect.ownKeys(attempt ?? {})).toContain("usageReceiptDigests");
    expect(Object.isFrozen(attempt?.usageReceiptDigests)).toBe(true);

    const projected = projectAttemptSnapshot({
      record: stored?.record.operation,
      attemptRef: result.changedAttemptRef,
    });
    expect(projected.status).toBe("ok");
    if (projected.status !== "ok") return;
    expect(projected.value.usageReceiptRefs).toEqual(row.expected.usageReceiptRefs);
    expect(projected.value.usageReceiptDigests).toEqual(row.expected.usageReceiptDigests);
    expect(Reflect.ownKeys(projected.value)).toContain("usageReceiptDigests");

    const terminal = await harness.service.replayTerminal(result.committedOperationRef);
    expect(terminal).toMatchObject({
      state: "completed",
      usageReceiptRefs: row.expected.usageReceiptRefs,
      usageReceiptDigests: row.expected.usageReceiptDigests,
    });
    expect(Reflect.ownKeys(terminal)).toContain("usageReceiptDigests");

    if (row.id !== "one-pair-ok") return;
    const snapshot = await harness.service.get(result.committedOperationRef);
    expect(JSON.stringify(snapshot)).not.toContain("usageReceiptDigests");
    expect(JSON.stringify(snapshot)).not.toContain(DIGEST_PLAIN);
  });

  it("copy rejects digest without sha256 prefix", () => {
    expect(copyAttemptRecordForDomain({
      schemaVersion: 1,
      id: "attempt-1",
      revision: 3,
      ordinal: 1,
      state: "committed",
      dispatchFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      usageReceiptRefs: [{ kind: "usage-receipt", id: "receipt1", revision: 1 }],
      usageReceiptDigests: [DIGEST_PLAIN],
      resultResourceRefs: [],
      terminal: {
        kind: "committed",
        terminalFingerprint: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      },
    })).toBeUndefined();
  });
});
