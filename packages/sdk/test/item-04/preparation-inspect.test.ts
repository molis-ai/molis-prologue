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
  type FinalizeProductFunctionPreparationBindingInput,
  type FinalizeProductFunctionPreparationInput,
  type InspectProductFunctionPreparationInput,
  type RecordProductFunctionPreparationStageInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation:
    | "preparation-inspect"
    | "preparation-inspect-follow"
    | "preparation-inspect-ready"
    | "preparation-inspect-binding"
    | "preparation-inspect-fail"
    | "preparation-inspect-facts"
    | "preparation-inspect-cancel";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-043";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-inspect.v1.json", import.meta.url), "utf8"),
) as Fixture;
type FollowFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-047";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const FOLLOW = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-inspect-follow.v1.json", import.meta.url), "utf8"),
) as FollowFixture;
type ReadyFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-050";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const READY = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-inspect-ready.v1.json", import.meta.url), "utf8"),
) as ReadyFixture;
type BindingFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-052";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const BINDING = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-inspect-binding.v1.json", import.meta.url), "utf8"),
) as BindingFixture;
type FailFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-056";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const FAIL = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-inspect-fail.v1.json", import.meta.url), "utf8"),
) as FailFixture;
type FactsFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-059";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const FACTS = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-inspect-facts.v1.json", import.meta.url), "utf8"),
) as FactsFixture;
type CancelFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-063";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const CANCEL = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-inspect-cancel.v1.json", import.meta.url), "utf8"),
) as CancelFixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const SOURCE = SERVICE_SOURCE.slice(SERVICE_SOURCE.indexOf("export interface PrepareOperationInput"));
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
  stageIdempotencyKey: "pfp:stage-function:004-l",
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
  stageIdempotencyKey: "pfp:stage-contracts:004-l",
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
  stageIdempotencyKey: "pfp:stage-input:004-l",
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
  stageIdempotencyKey: "pfp:stage-model:004-l",
}) satisfies RecordProductFunctionPreparationStageInput;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: LEGAL_BEGIN.operationId,
    revision: 6,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_BEGIN.attemptId,
    revision: 5,
  }),
  expectedStage: "model_resolved" as const,
  stageIdempotencyKey: "pfp:finalize:004-o",
}) satisfies FinalizeProductFunctionPreparationInput;
const FINALIZE_BINDING = Object.freeze({
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: LEGAL_BEGIN.operationId,
    revision: 6,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_BEGIN.attemptId,
    revision: 5,
  }),
  expectedStage: "model_resolved" as const,
  bindingDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
  preparedFingerprint: "sha256:2222222222222222222222222222222222222222222222222222222222222222",
  stageIdempotencyKey: "pfp:finalize:004-q",
}) satisfies FinalizeProductFunctionPreparationBindingInput;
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
  idempotencyKey: "pfp:fail:004-s",
}) satisfies FailProductFunctionPreparationInput;
const LEGAL_FAIL_CANCELLED = Object.freeze({
  ...LEGAL_FAIL,
  errorCode: "FUNCTION_CANCELLED",
  idempotencyKey: "pfp:fail:004-z-cancelled-code",
}) satisfies FailProductFunctionPreparationInput;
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
  idempotencyKey: "pfp:cancel:004-z",
}) satisfies CancelOperationInput;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-h",
    runtimeInstanceId: "runtime-004-h",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-h",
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
          clockFingerprint: "clock-lease-004-h",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-h"),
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
        clockFingerprint: "clock-operation-004-h",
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

describe("WO-ITEM-04-004-H inspectProductFunctionPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-043");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.inspectProductFunctionPreparation(
        FIXTURE.cases[0]?.input as unknown as InspectProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("resumes operation_prepared with empty facts after 004-F begin", async () => {
    const harness = makeHarness();
    const begun = await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    harness.resetCounts();
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: OPERATION,
    });
    expect(result).toEqual({
      outcome: "resume",
      stage: "operation_prepared",
      facts: [],
      operationRef: begun.committedOperationRef,
      attemptRef: begun.changedAttemptRef,
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.facts)).toBe(true);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("absent operation is OPERATION_NOT_FOUND with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.inspectProductFunctionPreparation({ operationRef: OPERATION }),
    );
    expect(error).toMatchObject({ code: "OPERATION_NOT_FOUND" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source inspects without Clock, Date, or function domain", () => {
    expect(SOURCE).toContain("inspectProductFunctionPreparation");
    expect(SOURCE).toContain("PREPARATION_INSPECT_STAGE_BY_FACTS");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("adapters/");
  });
});

describe("WO-ITEM-04-004-L inspect multi-stage projection", () => {
  it("follow fixture root and closed case order", () => {
    expect(Object.keys(FOLLOW)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FOLLOW.schemaVersion).toBe(1);
    expect(FOLLOW.fixtureId).toBe("FX-ITEM-04-047");
    expect(FOLLOW.contractVersion).toBe(1);
    expect(FOLLOW.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("follow extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.inspectProductFunctionPreparation(
        FOLLOW.cases[0]?.input as unknown as InspectProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("inspects function_frozen after the first recordStage", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const staged = await harness.service.recordProductFunctionPreparationStage(STAGE);
    harness.resetCounts();
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: staged.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "resume",
      stage: "function_frozen",
      facts: [STAGE.fact],
      operationRef: staged.committedOperationRef,
      attemptRef: staged.changedAttemptRef,
    });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("inspects model_resolved after all four recordStage edges", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    const last = await harness.service.recordProductFunctionPreparationStage(MODEL);
    harness.resetCounts();
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: last.committedOperationRef,
    });
    expect(result.outcome).toBe("resume");
    if (result.outcome !== "resume") return;
    expect(result.stage).toBe("model_resolved");
    expect(result.facts).toEqual([STAGE.fact, CONTRACTS.fact, INPUT.fact, MODEL.fact]);
    expect(result.operationRef.revision).toBe(6);
    expect(result.attemptRef.revision).toBe(5);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });
});

describe("WO-ITEM-04-004-O inspect ready after finalize", () => {
  it("ready fixture root and closed case order", () => {
    expect(Object.keys(READY)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(READY.schemaVersion).toBe(1);
    expect(READY.fixtureId).toBe("FX-ITEM-04-050");
    expect(READY.contractVersion).toBe(1);
    expect(READY.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("ready extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.inspectProductFunctionPreparation(
        READY.cases[0]?.input as unknown as InspectProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("inspects ready after finalize at revision 7", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    await harness.service.recordProductFunctionPreparationStage(MODEL);
    const finalized = await harness.service.finalizeProductFunctionPreparation(FINALIZE);
    harness.resetCounts();
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: finalized.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "resume",
      stage: "ready",
      facts: [STAGE.fact, CONTRACTS.fact, INPUT.fact, MODEL.fact],
      operationRef: finalized.committedOperationRef,
      attemptRef: finalized.changedAttemptRef,
    });
    expect(result.operationRef.revision).toBe(7);
    expect(result.attemptRef.revision).toBe(6);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("still inspects model_resolved when finalize has not run", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    const last = await harness.service.recordProductFunctionPreparationStage(MODEL);
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: last.committedOperationRef,
    });
    expect(result.outcome).toBe("resume");
    if (result.outcome !== "resume") return;
    expect(result.stage).toBe("model_resolved");
    expect(result.facts).toEqual([STAGE.fact, CONTRACTS.fact, INPUT.fact, MODEL.fact]);
  });
});

describe("WO-ITEM-04-004-Q inspect binding after 004-P finalize", () => {
  it("binding fixture root and closed case order", () => {
    expect(Object.keys(BINDING)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(BINDING.schemaVersion).toBe(1);
    expect(BINDING.fixtureId).toBe("FX-ITEM-04-052");
    expect(BINDING.contractVersion).toBe(1);
    expect(BINDING.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("binding extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.inspectProductFunctionPreparation(
        BINDING.cases[0]?.input as unknown as InspectProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("inspects ready with two digests after 004-P finalize", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    await harness.service.recordProductFunctionPreparationStage(MODEL);
    const finalized = await harness.service.finalizeProductFunctionPreparationBinding(FINALIZE_BINDING);
    harness.resetCounts();
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: finalized.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "resume",
      stage: "ready",
      facts: [STAGE.fact, CONTRACTS.fact, INPUT.fact, MODEL.fact],
      operationRef: finalized.committedOperationRef,
      attemptRef: finalized.changedAttemptRef,
      binding: {
        bindingDigest: FINALIZE_BINDING.bindingDigest,
        preparedFingerprint: FINALIZE_BINDING.preparedFingerprint,
      },
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(result.outcome).toBe("resume");
    if (result.outcome !== "resume") return;
    expect(Object.isFrozen(result.binding)).toBe(true);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("keeps 004-N finalize inspect without a binding key", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    await harness.service.recordProductFunctionPreparationStage(MODEL);
    const finalized = await harness.service.finalizeProductFunctionPreparation(FINALIZE);
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: finalized.committedOperationRef,
    });
    expect(result.outcome).toBe("resume");
    if (result.outcome !== "resume") return;
    expect(result.stage).toBe("ready");
    expect(result).not.toHaveProperty("binding");
    expect(Object.keys(result)).toEqual([
      "outcome",
      "stage",
      "facts",
      "operationRef",
      "attemptRef",
    ]);
  });
});

describe("WO-ITEM-04-004-S inspect fail after fail-preparation", () => {
  it("fail fixture root and closed case order", () => {
    expect(Object.keys(FAIL)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FAIL.schemaVersion).toBe(1);
    expect(FAIL.fixtureId).toBe("FX-ITEM-04-056");
    expect(FAIL.contractVersion).toBe(1);
    expect(FAIL.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("fail extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.inspectProductFunctionPreparation(
        FAIL.cases[0]?.input as unknown as InspectProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("inspects failed with original errorCode after 004-R", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const failed = await harness.service.failProductFunctionPreparation(LEGAL_FAIL);
    harness.resetCounts();
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: failed.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "failed",
      facts: [],
      operationRef: failed.committedOperationRef,
      attemptRef: failed.changedAttemptRef,
      errorCode: "FUNCTION_NOT_EXECUTABLE",
    });
    expect(result).not.toHaveProperty("stage");
    expect(result).not.toHaveProperty("binding");
    expect(Object.isFrozen(result)).toBe(true);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("still resumes operation_prepared before fail", async () => {
    const harness = makeHarness();
    const begun = await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: begun.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "resume",
      stage: "operation_prepared",
      facts: [],
      operationRef: begun.committedOperationRef,
      attemptRef: begun.changedAttemptRef,
    });
  });
});

describe("WO-ITEM-04-004-V inspect facts prefix", () => {
  it("facts fixture root and closed case order", () => {
    expect(Object.keys(FACTS)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FACTS.schemaVersion).toBe(1);
    expect(FACTS.fixtureId).toBe("FX-ITEM-04-059");
    expect(FACTS.contractVersion).toBe(1);
    expect(FACTS.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("facts extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.inspectProductFunctionPreparation(
        FACTS.cases[0]?.input as unknown as InspectProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("keeps empty facts after begin and fail", async () => {
    const harness = makeHarness();
    const begun = await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const before = await harness.service.inspectProductFunctionPreparation({
      operationRef: begun.committedOperationRef,
    });
    expect(before.outcome).toBe("resume");
    if (before.outcome !== "resume") return;
    expect(before.facts).toEqual([]);
    const failed = await harness.service.failProductFunctionPreparation(LEGAL_FAIL);
    const after = await harness.service.inspectProductFunctionPreparation({
      operationRef: failed.committedOperationRef,
    });
    expect(after).toMatchObject({ outcome: "failed", facts: [], errorCode: "FUNCTION_NOT_EXECUTABLE" });
  });

  it("projects one function_bundle after the first recordStage", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const staged = await harness.service.recordProductFunctionPreparationStage(STAGE);
    harness.resetCounts();
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: staged.committedOperationRef,
    });
    expect(result.outcome).toBe("resume");
    if (result.outcome !== "resume") return;
    expect(result.facts).toEqual([STAGE.fact]);
    expect(Object.isFrozen(result.facts)).toBe(true);
    expect(Object.isFrozen(result.facts[0])).toBe(true);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("projects four facts after four stages and after finalize", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    const last = await harness.service.recordProductFunctionPreparationStage(MODEL);
    const prefix = [STAGE.fact, CONTRACTS.fact, INPUT.fact, MODEL.fact];
    const resolved = await harness.service.inspectProductFunctionPreparation({
      operationRef: last.committedOperationRef,
    });
    expect(resolved.outcome).toBe("resume");
    if (resolved.outcome !== "resume") return;
    expect(resolved.stage).toBe("model_resolved");
    expect(resolved.facts).toEqual(prefix);
    const finalized = await harness.service.finalizeProductFunctionPreparation(FINALIZE);
    harness.resetCounts();
    const ready = await harness.service.inspectProductFunctionPreparation({
      operationRef: finalized.committedOperationRef,
    });
    expect(ready.outcome).toBe("resume");
    if (ready.outcome !== "resume") return;
    expect(ready.stage).toBe("ready");
    expect(ready.facts).toEqual(prefix);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source projects payload.fact without reading fingerprint bytes", () => {
    expect(SOURCE).toContain("PREPARATION_FACT_KIND_BY_INDEX");
    expect(SOURCE).toContain("stagePayload.fact");
    expect(SOURCE).not.toContain("commandFingerprint.decode");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("adapters/");
  });
});

describe("WO-ITEM-04-004-Z inspect cancel after cancel-operation", () => {
  it("cancel fixture root and closed case order", () => {
    expect(Object.keys(CANCEL)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(CANCEL.schemaVersion).toBe(1);
    expect(CANCEL.fixtureId).toBe("FX-ITEM-04-063");
    expect(CANCEL.contractVersion).toBe(1);
    expect(CANCEL.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("cancel extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.inspectProductFunctionPreparation(
        CANCEL.cases[0]?.input as unknown as InspectProductFunctionPreparationInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("inspects cancelled with FUNCTION_CANCELLED after cancel", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const cancelled = await harness.service.cancel(LEGAL_CANCEL);
    harness.resetCounts();
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: cancelled.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "cancelled",
      facts: [],
      operationRef: cancelled.committedOperationRef,
      attemptRef: cancelled.changedAttemptRef,
      errorCode: "FUNCTION_CANCELLED",
    });
    expect(result).not.toHaveProperty("stage");
    expect(result).not.toHaveProperty("binding");
    expect(result).not.toHaveProperty("reasonCode");
    expect(result).not.toHaveProperty("terminalFingerprint");
    expect(Object.isFrozen(result)).toBe(true);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
    expect(cancelled.committedOperationRef.revision).toBe(3);
    expect(cancelled.changedAttemptRef?.revision).toBe(2);
  });

  it("still inspects failed after fail-preparation", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const failed = await harness.service.failProductFunctionPreparation(LEGAL_FAIL);
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: failed.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "failed",
      facts: [],
      operationRef: failed.committedOperationRef,
      attemptRef: failed.changedAttemptRef,
      errorCode: "FUNCTION_NOT_EXECUTABLE",
    });
  });

  it("does not project fail-preparation FUNCTION_CANCELLED as cancelled", async () => {
    const harness = makeHarness();
    await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const failed = await harness.service.failProductFunctionPreparation(LEGAL_FAIL_CANCELLED);
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: failed.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "failed",
      facts: [],
      operationRef: failed.committedOperationRef,
      attemptRef: failed.changedAttemptRef,
      errorCode: "FUNCTION_CANCELLED",
    });
  });

  it("still resumes operation_prepared before cancel", async () => {
    const harness = makeHarness();
    const begun = await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
    const result = await harness.service.inspectProductFunctionPreparation({
      operationRef: begun.committedOperationRef,
    });
    expect(result).toEqual({
      outcome: "resume",
      stage: "operation_prepared",
      facts: [],
      operationRef: begun.committedOperationRef,
      attemptRef: begun.changedAttemptRef,
    });
  });

  it("source inspects cancel without AbortSignal or Clock", () => {
    expect(SOURCE).toContain("cancel-operation");
    expect(SOURCE).toContain("FUNCTION_CANCELLED");
    expect(SOURCE).toContain('outcome: "cancelled"');
    expect(SOURCE).not.toContain("AbortSignal");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("adapters/");
  });
});
