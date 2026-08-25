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
  type CancelOperationInput,
  type FailProductFunctionPreparationInput,
  type InspectProductFunctionPreparationInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-live-signal";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-065";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-live-signal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const REGISTRY_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const CORE_INDEX_SOURCE = readFileSync(
  new URL("../../src/session/core/index.ts", import.meta.url),
  "utf8",
);
const PUBLIC_SOURCE = readFileSync(
  new URL("../../src/session/public/preparation-receipts.ts", import.meta.url),
  "utf8",
);
const LEGAL_BEGIN = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628",
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
}) satisfies BeginProductFunctionPreparationInput;
const LEGAL_CANCEL = Object.freeze({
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
  terminalFingerprint: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as const,
  idempotencyKey: "pfp:cancel:004-ab",
}) satisfies CancelOperationInput;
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
  idempotencyKey: "pfp:fail:004-ab",
}) satisfies FailProductFunctionPreparationInput;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-ab",
    runtimeInstanceId: "runtime-004-ab",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-ab",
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
          clockFingerprint: "clock-lease-004-ab",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-ab"),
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
        clockFingerprint: "clock-operation-004-ab",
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
    counts: () => Object.freeze({ clockCalls, commitCalls }),
    resetCounts: () => {
      clockCalls = 0;
      commitCalls = 0;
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

describe("WO-ITEM-04-004-AB live signal registry", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-065");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.readProductFunctionPreparationLiveSignal(
        FIXTURE.cases[0]?.input as unknown as InspectProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("returns the same live signal twice after begin", async () => {
    const harness = makeHarness();
    const begun = await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    harness.resetCounts();
    const first = await harness.service.readProductFunctionPreparationLiveSignal({
      operationRef: begun.committedOperationRef,
    });
    const second = await harness.service.readProductFunctionPreparationLiveSignal({
      operationRef: begun.committedOperationRef,
    });
    expect(first.signal.aborted).toBe(false);
    expect(second.signal).toBe(first.signal);
    expect(Object.isFrozen(first)).toBe(true);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("aborts the live signal after cancel applies", async () => {
    const harness = makeHarness();
    const begun = await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const live = await harness.service.readProductFunctionPreparationLiveSignal({
      operationRef: begun.committedOperationRef,
    });
    expect(live.signal.aborted).toBe(false);
    const cancelled = await harness.service.cancel(LEGAL_CANCEL);
    expect(cancelled.disposition).toBe("applied");
    expect(live.signal.aborted).toBe(true);
    expect(live.signal.reason).not.toBe("FUNCTION_CANCELLED");
  });

  it("rejects live read after cancel or fail", async () => {
    const cancelledHarness = makeHarness();
    await cancelledHarness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await cancelledHarness.service.cancel(LEGAL_CANCEL);
    const cancelledError = await captureError(() =>
      cancelledHarness.service.readProductFunctionPreparationLiveSignal({
        operationRef: {
          kind: "operation",
          id: LEGAL_BEGIN.operationId,
          revision: 3,
        },
      }),
    );
    expect(cancelledError).toMatchObject({ code: "RECONCILIATION_REQUIRED" });

    const failedHarness = makeHarness();
    await failedHarness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const failed = await failedHarness.service.failProductFunctionPreparation(LEGAL_FAIL);
    const failedError = await captureError(() =>
      failedHarness.service.readProductFunctionPreparationLiveSignal({
        operationRef: failed.committedOperationRef,
      }),
    );
    expect(failedError).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
  });

  it("keeps the live registry source-private and free of foreign dependencies", () => {
    expect(SERVICE_SOURCE).toContain("readProductFunctionPreparationLiveSignal");
    expect(SERVICE_SOURCE).toContain("liveSignals.abort");
    expect(REGISTRY_SOURCE).toContain("interface PreparationLiveSignalRegistry");
    expect(REGISTRY_SOURCE).not.toContain("export interface PreparationLiveSignalRegistry");
    expect(REGISTRY_SOURCE).toContain("function createPreparationLiveSignalRegistry");
    expect(REGISTRY_SOURCE).not.toContain("export function createPreparationLiveSignalRegistry");
    expect(REGISTRY_SOURCE).toContain("new AbortController");
    expect(REGISTRY_SOURCE).not.toContain("callContext");
    expect(REGISTRY_SOURCE).not.toContain("Date.now");
    expect(REGISTRY_SOURCE).not.toContain("adapters/");
    expect(CORE_INDEX_SOURCE).not.toContain("PreparationLiveSignalRegistry");
    expect(CORE_INDEX_SOURCE).not.toContain("createPreparationLiveSignalRegistry");
    expect(PUBLIC_SOURCE).not.toContain("PreparationLiveSignalRegistry");
    expect(PUBLIC_SOURCE).not.toContain("createPreparationLiveSignalRegistry");
  });
});
