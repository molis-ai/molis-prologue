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
  type FailProductFunctionPreparationInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-fail-cas";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-054";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-fail-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const REPOSITORY_SOURCE = readFileSync(
  new URL("../../src/session/adapters/atomic-operation-repository.ts", import.meta.url),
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
const LEGAL_FAIL = Object.freeze({
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: LEGAL_BEGIN.operationId,
    revision: 2,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_BEGIN.attemptId,
    revision: 1,
  }),
  terminalFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
  errorCode: "FUNCTION_NOT_EXECUTABLE",
  idempotencyKey: "pfp:fail:004-r",
}) satisfies FailProductFunctionPreparationInput;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-r",
    runtimeInstanceId: "runtime-004-r",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-r",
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
          clockFingerprint: "clock-lease-004-r",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-r"),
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
        clockFingerprint: "clock-operation-004-r",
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

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

describe("WO-ITEM-04-004-R failProductFunctionPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-054");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.failProductFunctionPreparation(
        FIXTURE.cases[0]?.input as unknown as FailProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("fails after begin at operation revision 3", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    harness.resetCounts();
    const result = await harness.service.failProductFunctionPreparation(LEGAL_FAIL);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    expect(result.disposition).toBe("applied");
    expect(result.commandKind).toBe("fail-preparation");
    expect(result.operation.state).toBe("failed");
    expect(result.committedOperationRef).toEqual({
      kind: "operation",
      id: LEGAL_BEGIN.operationId,
      revision: 3,
    });
    expect(result.changedAttemptRef).toEqual({
      kind: "attempt",
      id: LEGAL_BEGIN.attemptId,
      revision: 2,
    });
    expect(stored?.record.operation.state).toBe("failed");
    expect(stored?.record.operation.ref.revision).toBe(3);
    expect(stored?.record.operation.attempts[0]?.state).toBe("failed");
    expect(stored?.record.operation.attempts[0]?.revision).toBe(2);
    expect(stored?.record.operation.terminal).toEqual({
      kind: "failed",
      terminalFingerprint: LEGAL_FAIL.terminalFingerprint,
      errorCode: "FUNCTION_NOT_EXECUTABLE",
      retryEligible: false,
    });
    expect(stored?.record.commandFacts.map((fact) => fact.kind)).toEqual([
      "prepare-operation",
      "prepare-attempt",
      "fail-preparation",
    ]);
    expect(stored?.record.commandFacts).toHaveLength(3);
    expect(stored?.record.commandFacts[2]?.eventIntent).toBeUndefined();
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(1);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("replays the same fail key with zero Clock and commit", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const first = await harness.service.failProductFunctionPreparation(LEGAL_FAIL);
    harness.resetCounts();
    const replayed = await harness.service.failProductFunctionPreparation(LEGAL_FAIL);
    expect(replayed.disposition).toBe("replayed");
    expect(replayed.commandFingerprint).toBe(first.commandFingerprint);
    expect(replayed.committedOperationRef).toEqual(first.committedOperationRef);
    expect(replayed.changedAttemptRef).toEqual(first.changedAttemptRef);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("rejects unknown errorCode and same-key fingerprint drift", async () => {
    const unknownHarness = makeHarness();
    const unknown = await captureError(() =>
      unknownHarness.service.failProductFunctionPreparation({
        ...LEGAL_FAIL,
        errorCode: "NOT_A_PREPARE_FAIL_CODE",
      }),
    );
    expect(unknown).toMatchObject({ code: "OPERATION_INVALID" });
    expect(unknownHarness.counts().clockCalls).toBe(0);
    expect(unknownHarness.counts().commitCalls).toBe(0);

    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.failProductFunctionPreparation(LEGAL_FAIL);
    harness.resetCounts();
    const conflict = await captureError(() =>
      harness.service.failProductFunctionPreparation({
        ...LEGAL_FAIL,
        errorCode: "FUNCTION_TIMEOUT",
      }),
    );
    expect(conflict).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("rejects prepared plus zero attempts as INVALID_TRANSITION", async () => {
    const harness = makeHarness();
    await harness.service.prepare({
      kind: "product_function",
      sessionRef: LEGAL_BEGIN.sessionRef,
      operationId: LEGAL_BEGIN.operationId,
      inputFingerprint: LEGAL_BEGIN.inputValueFingerprint,
      idempotencyKey: LEGAL_BEGIN.idempotencyKey,
    });
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.failProductFunctionPreparation({
        ...LEGAL_FAIL,
        operationRef: Object.freeze({
          kind: "operation" as const,
          id: LEGAL_BEGIN.operationId,
          revision: 1,
        }),
      }),
    );
    expect(error).toMatchObject({ code: "INVALID_TRANSITION" });
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source fails without Date, adapters, or fail-validation rewrite", () => {
    expect(SERVICE_SOURCE).toContain("failProductFunctionPreparation");
    expect(SERVICE_SOURCE).toContain("fail-preparation");
    expect(REPOSITORY_SOURCE).toContain("fail-preparation");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
    expect(SERVICE_SOURCE).not.toContain("adapters/");
    expect(SERVICE_SOURCE).not.toContain("function/domain");
    expect(SERVICE_SOURCE).not.toContain("function/application");
    const failValidationNeedle = 'record.state !== "prepared" || record.attempts.length !== 0';
    expect(readFileSync(
      new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
      "utf8",
    )).toContain(failValidationNeedle);
  });
});
