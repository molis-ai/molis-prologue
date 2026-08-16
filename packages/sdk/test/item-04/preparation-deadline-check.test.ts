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
import { deriveOwnerNamespaceDigest, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  createOperationApplicationService,
  type BeginProductFunctionPreparationInput,
  type CheckProductFunctionPreparationDeadlineInput,
} from "../../src/session/application/operation-service.js";
import { createOperationRepository } from "../../src/session/ports/operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-deadline-check";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-042";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-deadline-check.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/application/operation-service.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL_BEGIN = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628",
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
}) satisfies BeginProductFunctionPreparationInput;
const OPERATION = Object.freeze({
  kind: "operation" as const,
  id: LEGAL_BEGIN.operationId,
  revision: 2,
});
const ATTEMPT = Object.freeze({
  kind: "attempt" as const,
  id: LEGAL_BEGIN.attemptId,
  revision: 1,
});

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-g",
    runtimeInstanceId: "runtime-004-g",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-g",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  let clockCalls = 0;
  let commitCalls = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-004-g",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-g"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => {
      return atomicKernel.get(input);
    },
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      commitCalls += 1;
      return atomicKernel.commit(input);
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => leaseKernel.acquire(input),
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => leaseKernel.release(input),
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const effects = Object.freeze({
    sampleClock: () => {
      clockCalls += 1;
      operationTime += 1;
      return Object.freeze({
        wallTimeMs: operationTime,
        monotonicMs: operationTime,
        clockFingerprint: "clock-operation-004-g",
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
    counts: () => Object.freeze({ clockCalls, commitCalls }),
    resetCounts: () => {
      clockCalls = 0;
      commitCalls = 0;
    },
    advanceOperationTime: (next: number) => {
      operationTime = next;
    },
  });
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

async function begin(harness: ReturnType<typeof makeHarness>) {
  return harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
}

describe("WO-ITEM-04-004-G checkProductFunctionPreparationDeadline", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-042");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline(
        FIXTURE.cases[0]?.input as unknown as CheckProductFunctionPreparationDeadlineInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("returns active after 004-F begin when now is before expires", async () => {
    const harness = makeHarness();
    await begin(harness);
    harness.resetCounts();
    const result = await harness.service.checkProductFunctionPreparationDeadline({
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(result).toEqual({ outcome: "active" });
    expect(Object.isFrozen(result)).toBe(true);
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("returns expired after the same begin when now reaches expires", async () => {
    const harness = makeHarness();
    await begin(harness);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    const started = stored?.record.lastAcceptedClock.monotonicMs ?? 0;
    harness.advanceOperationTime(started + LEGAL_BEGIN.operationTotalMs - 1);
    harness.resetCounts();
    const result = await harness.service.checkProductFunctionPreparationDeadline({
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(result).toEqual({ outcome: "expired" });
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("absent operation is OPERATION_NOT_FOUND with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline({
        operationRef: OPERATION,
        attemptRef: ATTEMPT,
        operationTotalMs: LEGAL_BEGIN.operationTotalMs,
      }),
    );
    expect(error).toMatchObject({ code: "OPERATION_NOT_FOUND" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source uses 004-E after get and does not import function domain", () => {
    expect(SOURCE).toContain("checkProductFunctionPreparationDeadline");
    expect(SOURCE).toContain("classifyProductFunctionPreparationDeadlineV1");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("adapters/");
  });
});
