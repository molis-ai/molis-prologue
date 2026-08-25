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
  type BeginProductFunctionRunInput,
  type FinalizeProductFunctionPreparationBindingObjectInput,
  type RecordProductFunctionPreparationStageInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "product-function-run-begin";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-067";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/product-function-run-begin.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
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
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 2 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 1 }),
  currentStage: "operation_prepared" as const,
  nextStage: "function_frozen" as const,
  fact: Object.freeze({
    kind: "function_bundle" as const,
    ref: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "frb-1", revision: 1 }),
    receiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  }),
  stageIdempotencyKey: "pfp:stage-function:004-ad",
}) satisfies RecordProductFunctionPreparationStageInput;
const CONTRACTS = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 3 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 2 }),
  currentStage: "function_frozen" as const,
  nextStage: "contracts_frozen" as const,
  fact: Object.freeze({
    kind: "contract_bundle" as const,
    ref: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "frb-2", revision: 1 }),
    receiptDigest: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  }),
  stageIdempotencyKey: "pfp:stage-contracts:004-ad",
}) satisfies RecordProductFunctionPreparationStageInput;
const INPUT = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 4 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 3 }),
  currentStage: "contracts_frozen" as const,
  nextStage: "input_persisted" as const,
  fact: Object.freeze({
    kind: "input_resource" as const,
    ref: Object.freeze({ kind: "result-resource" as const, id: "pfin-1", revision: 1 }),
    receiptDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  }),
  stageIdempotencyKey: "pfp:stage-input:004-ad",
}) satisfies RecordProductFunctionPreparationStageInput;
const MODEL = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 5 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 4 }),
  currentStage: "input_persisted" as const,
  nextStage: "model_resolved" as const,
  fact: Object.freeze({
    kind: "model_resolution" as const,
    ref: Object.freeze({ kind: "model-resolution-receipt" as const, id: "mrr-1", revision: 1 }),
    receiptDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
  }),
  stageIdempotencyKey: "pfp:stage-model:004-ad",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const BINDING_OBJECT = Object.freeze({
  schemaVersion: 1 as const,
  bindingKind: "product_function_v1" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
});
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:004-ad",
  bindingObject: BINDING_OBJECT,
}) satisfies FinalizeProductFunctionPreparationBindingObjectInput;
const RUN = Object.freeze({
  schemaVersion: 1 as const,
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 7 }),
  commandFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  idempotencyKey: "pfr:run:004-ad",
}) satisfies BeginProductFunctionRunInput;
const OTHER_DIGEST = "sha256:3333333333333333333333333333333333333333333333333333333333333333" as const;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-ad",
    runtimeInstanceId: "runtime-004-ad",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-ad",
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
          clockFingerprint: "clock-lease-004-ad",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-ad"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> =>
      atomicKernel.get(input),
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
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects: Object.freeze({
      sampleClock: () => {
        clockCalls += 1;
        operationTime += 1;
        return Object.freeze({
          wallTimeMs: operationTime,
          monotonicMs: operationTime,
          clockFingerprint: "clock-operation-004-ad",
        });
      },
    }),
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

async function seedReady(harness: ReturnType<typeof makeHarness>) {
  await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
  await harness.service.recordProductFunctionPreparationStage(STAGE);
  await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
  await harness.service.recordProductFunctionPreparationStage(INPUT);
  await harness.service.recordProductFunctionPreparationStage(MODEL);
  return harness.service.finalizeProductFunctionPreparationBindingObject(FINALIZE);
}

describe("WO-ITEM-04-004-AD beginProductFunctionRun", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-067");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.beginProductFunctionRun(
        FIXTURE.cases[0]?.input as unknown as BeginProductFunctionRunInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("reserves run on the same ready Operation", async () => {
    const harness = makeHarness();
    await seedReady(harness);
    harness.resetCounts();
    const result = await harness.service.beginProductFunctionRun(RUN);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    expect(result.disposition).toBe("applied");
    expect(result.runOutcome).toBe("execute");
    expect(result.commandKind).toBe("begin-product-function-run");
    expect(result.committedOperationRef.id).toBe(LEGAL_BEGIN.operationId);
    expect(result.committedOperationRef.revision).toBe(8);
    expect(result.changedAttemptRef?.revision).toBe(7);
    expect(result.operation.state).toBe("running");
    expect(stored?.record.operation.attempts[0]?.state).toBe("prepared");
    expect(stored?.record.commandFacts).toHaveLength(8);
    expect(stored?.record.commandFacts[7]?.kind).toBe("begin-product-function-run");
    expect(stored?.record.commandFacts[7]?.payload).toEqual({
      runCommandFingerprint: RUN.commandFingerprint,
    });
    const inspected = await harness.service.inspectProductFunctionPreparation({
      operationRef: result.committedOperationRef,
    });
    expect(inspected).toMatchObject({
      outcome: "resume",
      stage: "ready",
      binding: {
        bindingDigest: BINDING_DIGEST,
        preparedFingerprint: PREPARED_FINGERPRINT,
        object: BINDING_OBJECT,
      },
      run: {
        stage: "run_reserved",
        runCommandFingerprint: RUN.commandFingerprint,
      },
    });
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(1);
    const listed = await harness.service.list({
      sessionRef: LEGAL_BEGIN.sessionRef,
      limit: 10,
    });
    expect(listed.items).toHaveLength(1);
  });

  it("joins the same run key while the process-local lease is held", async () => {
    const harness = makeHarness();
    await seedReady(harness);
    const first = await harness.service.beginProductFunctionRun(RUN);
    expect(first.runOutcome).toBe("execute");
    harness.resetCounts();
    const joined = await harness.service.beginProductFunctionRun(RUN);
    expect(joined.disposition).toBe("replayed");
    expect(joined.runOutcome).toBe("join_running");
    expect(joined.commandFingerprint).toBe(first.commandFingerprint);
    expect(joined.committedOperationRef).toEqual(first.committedOperationRef);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("conflicts when the same key carries a different fingerprint", async () => {
    const harness = makeHarness();
    await seedReady(harness);
    await harness.service.beginProductFunctionRun(RUN);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.beginProductFunctionRun({
        ...RUN,
        commandFingerprint: OTHER_DIGEST,
      }),
    );
    expect(error).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("rejects a second run key on the same Operation", async () => {
    const harness = makeHarness();
    await seedReady(harness);
    await harness.service.beginProductFunctionRun(RUN);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.beginProductFunctionRun({
        ...RUN,
        idempotencyKey: "pfr:run:004-ad-other",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_RUN_ALREADY_BOUND" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("does not begin before ready", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.beginProductFunctionRun({
        ...RUN,
        operationRef: Object.freeze({
          kind: "operation" as const,
          id: LEGAL_BEGIN.operationId,
          revision: 2,
        }),
      }),
    );
    expect(error).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(harness.counts().commitCalls).toBe(0);
    const listed = await harness.service.list({
      sessionRef: LEGAL_BEGIN.sessionRef,
      limit: 10,
    });
    expect(listed.items).toHaveLength(1);
  });

  it("source stays in session/kernel and does not import function domain", () => {
    expect(SERVICE_SOURCE).toContain("beginProductFunctionRun");
    expect(SERVICE_SOURCE).toContain("begin-product-function-run");
    expect(SERVICE_SOURCE).toContain("FUNCTION_RUN_ALREADY_BOUND");
    expect(SERVICE_SOURCE).not.toContain("function/domain");
    expect(SERVICE_SOURCE).not.toContain("adapters/");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
    expect(SERVICE_SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
