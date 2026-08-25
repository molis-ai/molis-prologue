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
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  disposition?: "applied";
  code?: string;
  clockCalls?: number;
  commitCalls?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "settle-attempt-usage-binding";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-110";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/settle-attempt-usage-binding.v1.json", import.meta.url),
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
const REQUIRED_IDS = Object.freeze([
  "empty-omit-ok",
  "empty-array-ok",
  "one-pair-ok",
  "nonempty-omit",
  "length-mismatch",
  "digest-not-sha256",
  "revision-not-one",
  "extra-key",
]);
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-004-ar", revision: 1 });
const USAGE_ONE = Object.freeze({ kind: "usage-receipt" as const, id: "receipt1", revision: 1 });
const DIGEST_A = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" as const;
const DIGEST_B = "sha256:fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210" as const;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-ar",
    runtimeInstanceId: "runtime-004-ar",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-ar",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  let atomicCalls = 0;
  let commitCalls = 0;
  let clockCalls = 0;
  let leaseCalls = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-004-ar",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-ar"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => {
      atomicCalls += 1;
      return atomicKernel.get(input);
    },
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => {
      atomicCalls += 1;
      return atomicKernel.list(input);
    },
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      atomicCalls += 1;
      commitCalls += 1;
      return atomicKernel.commit(input);
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => {
      leaseCalls += 1;
      return leaseKernel.acquire(input);
    },
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => {
      leaseCalls += 1;
      return leaseKernel.release(input);
    },
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const effects = Object.freeze({
    sampleClock: () => {
      clockCalls += 1;
      operationTime += 1;
      return Object.freeze({
        wallTimeMs: operationTime,
        monotonicMs: operationTime,
        clockFingerprint: "clock-operation-004-ar",
      });
    },
  });
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects,
  });
  return Object.freeze({
    service,
    repository,
    counts: (): Readonly<{
      atomicCalls: number;
      clockCalls: number;
      leaseCalls: number;
      commitCalls: number;
    }> => Object.freeze({ atomicCalls, clockCalls, leaseCalls, commitCalls }),
    resetCounts: () => {
      atomicCalls = 0;
      commitCalls = 0;
      clockCalls = 0;
      leaseCalls = 0;
    },
  });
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
): SettleAttemptInput & Record<string, unknown> {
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
  if (Object.hasOwn(row.input, "store")) {
    input.store = row.input.store;
  }
  return Object.freeze(input) as SettleAttemptInput & Record<string, unknown>;
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

describe("WO-ITEM-04-004-AR settleAttempt usage binding", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-110");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("settle-attempt-usage-binding");
    }
    expect(SERVICE_SOURCE).toContain("compileUsageSettleBindingV1");
    expect(TRANSITIONS_SOURCE).toContain("usageReceiptDigests");
    expect(TRANSITIONS_SOURCE).toContain("compileUsageSettleBindingV1");
    expect(TRANSITIONS_SOURCE).not.toContain("usage-settle-binding");
    expect(SERVICE_SOURCE).not.toContain('from "../../model');
    expect(TRANSITIONS_SOURCE).not.toContain('from "../../model');
    expect(SERVICE_SOURCE).not.toContain("HMAC");
    expect(TRANSITIONS_SOURCE).not.toContain("HMAC");
    expect(SERVICE_SOURCE).not.toContain("queryDigest");
    expect(TRANSITIONS_SOURCE).not.toContain("queryDigest");
    expect(SERVICE_SOURCE).not.toContain("new Date");
    expect(TRANSITIONS_SOURCE).not.toContain("new Date");
    expect(SERVICE_SOURCE).not.toContain("AtomicStore");
    expect(TRANSITIONS_SOURCE).not.toContain("AtomicStore");
    expect(ATTEMPT_SOURCE).toContain("usageReceiptDigests");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const harness = makeHarness();
    const seeded = await seedDispatched(harness, row.id);
    harness.resetCounts();
    const input = settleInput(
      seeded.committedOperationRef,
      seeded.changedAttemptRef as ExactRef<"attempt">,
      row,
      row.id,
    );
    if (row.expected.status === "error") {
      const error = await captureError(() => harness.service.settleAttempt(input as SettleAttemptInput));
      expect(error).toMatchObject({ code: row.expected.code });
      expect(harness.counts().clockCalls).toBe(row.expected.clockCalls);
      expect(harness.counts().commitCalls).toBe(row.expected.commitCalls);
      return;
    }
    const result = await harness.service.settleAttempt(input as SettleAttemptInput);
    expect(result.disposition).toBe(row.expected.disposition);
    expect(result.commandKind).toBe("settle-attempt");
    expect(Object.isFrozen(result)).toBe(true);
    if (row.id !== "one-pair-ok") return;
    const stored = await harness.repository.get(result.committedOperationRef.id);
    const attempt = stored?.record.operation.attempts[0];
    expect(attempt?.usageReceiptRefs).toEqual([USAGE_ONE]);
    expect(attempt?.usageReceiptDigests).toEqual([DIGEST_A]);
    expect(Reflect.ownKeys(attempt ?? {})).toContain("usageReceiptDigests");
    const snapshot = await harness.service.get(result.committedOperationRef);
    expect(JSON.stringify(snapshot)).not.toContain("usageReceiptDigests");
    const terminal = await harness.service.replayTerminal(result.committedOperationRef);
    expect(Object.keys(terminal)).toContain("usageReceiptDigests");
    expect(terminal).toMatchObject({
      state: "completed",
      usageReceiptRefs: [USAGE_ONE],
      usageReceiptDigests: [DIGEST_A],
    });
  });

  it("same key different digest is IDEMPOTENCY_CONFLICT", async () => {
    const harness = makeHarness();
    const seeded = await seedDispatched(harness, "idemp-digest");
    const first = await harness.service.settleAttempt({
      operationRef: seeded.committedOperationRef,
      attemptRef: seeded.changedAttemptRef as ExactRef<"attempt">,
      outcome: Object.freeze({ kind: "completed" }),
      usageReceiptRefs: [USAGE_ONE],
      usageReceiptDigests: [DIGEST_A],
      resultResourceRefs: [],
      terminalFingerprint: digest("idemp-digest:terminal"),
      idempotencyKey: "idemp-digest:settle",
    });
    expect(first.disposition).toBe("applied");
    harness.resetCounts();
    const error = await captureError(() => harness.service.settleAttempt({
      operationRef: seeded.committedOperationRef,
      attemptRef: seeded.changedAttemptRef as ExactRef<"attempt">,
      outcome: Object.freeze({ kind: "completed" }),
      usageReceiptRefs: [USAGE_ONE],
      usageReceiptDigests: [DIGEST_B],
      resultResourceRefs: [],
      terminalFingerprint: digest("idemp-digest:terminal"),
      idempotencyKey: "idemp-digest:settle",
    }));
    expect(error).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });
});
