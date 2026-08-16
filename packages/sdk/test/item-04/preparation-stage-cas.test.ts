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
  type RecordProductFunctionPreparationStageInput,
} from "../../src/session/application/operation-service.js";
import { createOperationRepository } from "../../src/session/ports/operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-stage-cas";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-045";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-stage-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/application/operation-service.ts", import.meta.url),
  "utf8",
);
const REPOSITORY_SOURCE = readFileSync(
  new URL("../../src/session/ports/operation-repository.ts", import.meta.url),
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
const STAGE = Object.freeze({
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
  currentStage: "operation_prepared" as const,
  nextStage: "function_frozen" as const,
  fact: Object.freeze({
    kind: "function_bundle" as const,
    ref: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "frb-1", revision: 1 }),
    receiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  }),
  stageIdempotencyKey: "pfp:stage-function:004-j",
}) satisfies RecordProductFunctionPreparationStageInput;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-j",
    runtimeInstanceId: "runtime-004-j",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-j",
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
          clockFingerprint: "clock-lease-004-j",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-j"),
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
        clockFingerprint: "clock-operation-004-j",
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

describe("WO-ITEM-04-004-J recordProductFunctionPreparationStage", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-045");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.recordProductFunctionPreparationStage(
        FIXTURE.cases[0]?.input as unknown as RecordProductFunctionPreparationStageInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("applies the 004-I after-record on a 004-F begin", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    harness.resetCounts();
    const result = await harness.service.recordProductFunctionPreparationStage(STAGE);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    expect(result.disposition).toBe("applied");
    expect(result.commandKind).toBe("record-preparation-stage");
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
    expect(result.operation.state).toBe("running");
    expect(result.operation.attemptRefs[0]).toEqual({
      kind: "attempt",
      id: LEGAL_BEGIN.attemptId,
      revision: 2,
    });
    expect(stored?.record.operation.attempts[0]?.state).toBe("prepared");
    expect(stored?.ref.revision).toBe(2);
    expect(stored?.record.operation.ref.revision).toBe(3);
    expect(stored?.record.commandFacts).toHaveLength(3);
    expect(stored?.record.commandFacts[2]?.kind).toBe("record-preparation-stage");
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(1);
  });

  it("replays the same stage key with zero Clock and commit", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const first = await harness.service.recordProductFunctionPreparationStage(STAGE);
    harness.resetCounts();
    const replayed = await harness.service.recordProductFunctionPreparationStage(STAGE);
    expect(replayed.disposition).toBe("replayed");
    expect(replayed.commandFingerprint).toBe(first.commandFingerprint);
    expect(replayed.committedOperationRef).toEqual(first.committedOperationRef);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source records the stage without transitionOperation", () => {
    expect(SERVICE_SOURCE).toContain("recordProductFunctionPreparationStage");
    expect(SERVICE_SOURCE).toContain("proposeProductFunctionPreparationStageV1");
    expect(REPOSITORY_SOURCE).toContain("record-preparation-stage");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
    expect(SERVICE_SOURCE).not.toContain("function/domain");
  });
});
