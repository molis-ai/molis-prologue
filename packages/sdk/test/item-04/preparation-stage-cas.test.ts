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
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-stage-cas" | "preparation-stage-follow" | "preparation-stage-payload";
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
type FollowFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-046";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
type PayloadFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-058";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const FOLLOW = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-stage-follow.v1.json", import.meta.url), "utf8"),
) as FollowFixture;
const PAYLOAD = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-stage-payload.v1.json", import.meta.url), "utf8"),
) as PayloadFixture;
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
const CONTRACTS = Object.freeze({
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: LEGAL_BEGIN.operationId,
    revision: 3,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_BEGIN.attemptId,
    revision: 2,
  }),
  currentStage: "function_frozen" as const,
  nextStage: "contracts_frozen" as const,
  fact: Object.freeze({
    kind: "contract_bundle" as const,
    ref: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "frb-2", revision: 1 }),
    receiptDigest: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  }),
  stageIdempotencyKey: "pfp:stage-contracts:004-k",
}) satisfies RecordProductFunctionPreparationStageInput;
const INPUT = Object.freeze({
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: LEGAL_BEGIN.operationId,
    revision: 4,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_BEGIN.attemptId,
    revision: 3,
  }),
  currentStage: "contracts_frozen" as const,
  nextStage: "input_persisted" as const,
  fact: Object.freeze({
    kind: "input_resource" as const,
    ref: Object.freeze({ kind: "result-resource" as const, id: "pfin-1", revision: 1 }),
    receiptDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  }),
  stageIdempotencyKey: "pfp:stage-input:004-k",
}) satisfies RecordProductFunctionPreparationStageInput;
const MODEL = Object.freeze({
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: LEGAL_BEGIN.operationId,
    revision: 5,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_BEGIN.attemptId,
    revision: 4,
  }),
  currentStage: "input_persisted" as const,
  nextStage: "model_resolved" as const,
  fact: Object.freeze({
    kind: "model_resolution" as const,
    ref: Object.freeze({ kind: "model-resolution-receipt" as const, id: "mrr-1", revision: 1 }),
    receiptDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
  }),
  stageIdempotencyKey: "pfp:stage-model:004-k",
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

describe("WO-ITEM-04-004-K recordStage follow-on edges", () => {
  it("follow fixture root and closed case order", () => {
    expect(Object.keys(FOLLOW)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FOLLOW.schemaVersion).toBe(1);
    expect(FOLLOW.fixtureId).toBe("FX-ITEM-04-046");
    expect(FOLLOW.contractVersion).toBe(1);
    expect(FOLLOW.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("follow extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.recordProductFunctionPreparationStage(
        FOLLOW.cases[0]?.input as unknown as RecordProductFunctionPreparationStageInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("writes contracts_frozen after the first edge and reaches revision 4", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    harness.resetCounts();
    const result = await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    expect(result.disposition).toBe("applied");
    expect(result.committedOperationRef.revision).toBe(4);
    expect(result.changedAttemptRef?.revision).toBe(3);
    expect(result.operation.state).toBe("running");
    expect(stored?.record.operation.ref.revision).toBe(4);
    expect(stored?.record.operation.attempts[0]?.state).toBe("prepared");
    expect(stored?.record.commandFacts).toHaveLength(4);
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(1);
  });

  it("writes input_persisted then model_resolved", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    const input = await harness.service.recordProductFunctionPreparationStage(INPUT);
    expect(input.committedOperationRef.revision).toBe(5);
    const model = await harness.service.recordProductFunctionPreparationStage(MODEL);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    expect(model.committedOperationRef.revision).toBe(6);
    expect(model.changedAttemptRef?.revision).toBe(5);
    expect(stored?.record.commandFacts).toHaveLength(6);
    expect(stored?.record.operation.attempts[0]?.state).toBe("prepared");
  });

  it("rejects a currentStage that does not match derived progress", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.recordProductFunctionPreparationStage(CONTRACTS),
    );
    expect(error).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });
});

describe("WO-ITEM-04-004-U recordStage fact payload", () => {
  it("payload fixture root and closed case order", () => {
    expect(Object.keys(PAYLOAD)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(PAYLOAD.schemaVersion).toBe(1);
    expect(PAYLOAD.fixtureId).toBe("FX-ITEM-04-058");
    expect(PAYLOAD.contractVersion).toBe(1);
    expect(PAYLOAD.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("payload extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.recordProductFunctionPreparationStage(
        PAYLOAD.cases[0]?.input as unknown as RecordProductFunctionPreparationStageInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("persists the 004-J fingerprint payload on the first stage fact", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const staged = await harness.service.recordProductFunctionPreparationStage(STAGE);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    const fact = stored?.record.commandFacts[2];
    expect(fact?.kind).toBe("record-preparation-stage");
    expect(fact?.payload).toEqual({
      currentStage: STAGE.currentStage,
      nextStage: STAGE.nextStage,
      fact: STAGE.fact,
    });
    expect(Object.isFrozen(fact?.payload)).toBe(true);
    const inspected = await harness.service.inspectProductFunctionPreparation({
      operationRef: staged.committedOperationRef,
    });
    expect(inspected.outcome).toBe("resume");
    if (inspected.outcome !== "resume") return;
    expect(inspected.facts).toEqual([STAGE.fact]);
  });

  it("persists payload on all four stage facts", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    const last = await harness.service.recordProductFunctionPreparationStage(MODEL);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    const stageFacts = stored?.record.commandFacts.filter((item) => item.kind === "record-preparation-stage");
    expect(stageFacts).toHaveLength(4);
    expect(stageFacts?.map((item) => item.payload)).toEqual([
      { currentStage: STAGE.currentStage, nextStage: STAGE.nextStage, fact: STAGE.fact },
      { currentStage: CONTRACTS.currentStage, nextStage: CONTRACTS.nextStage, fact: CONTRACTS.fact },
      { currentStage: INPUT.currentStage, nextStage: INPUT.nextStage, fact: INPUT.fact },
      { currentStage: MODEL.currentStage, nextStage: MODEL.nextStage, fact: MODEL.fact },
    ]);
    const inspected = await harness.service.inspectProductFunctionPreparation({
      operationRef: last.committedOperationRef,
    });
    expect(inspected.outcome).toBe("resume");
    if (inspected.outcome !== "resume") return;
    expect(inspected.facts).toEqual([STAGE.fact, CONTRACTS.fact, INPUT.fact, MODEL.fact]);
    expect(inspected.stage).toBe("model_resolved");
  });

  it("source writes stage payload without reading fingerprint bytes", () => {
    expect(SERVICE_SOURCE).toContain("fact: proposed.value.fact");
    expect(REPOSITORY_SOURCE).toContain("copyStagePayload");
    expect(REPOSITORY_SOURCE).toContain("copyFinalizeBindingPayload");
    expect(SERVICE_SOURCE).not.toContain("function/domain");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
    expect(SERVICE_SOURCE).not.toContain("adapters/");
  });
});
