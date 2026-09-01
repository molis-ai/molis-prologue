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
  type RecordProductFunctionDispatchAuthInput,
  type RecordProductFunctionDispatchHeaderInput,
  type RecordProductFunctionDispatchProfileInput,
  type RecordProductFunctionDispatchPrepareInput,
  type RecordProductFunctionDispatchRouteInput,
  type RecordProductFunctionExecuteIntentInput,
  type RecordProductFunctionPromptInput,
  type FinalizeProductFunctionPreparationBindingObjectInput,
  type RecordProductFunctionPreparationStageInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "product-function-execute-intent";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-079";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/product-function-execute-intent.v1.json", import.meta.url), "utf8"),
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
  stageIdempotencyKey: "pfp:stage-function:004-ap",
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
  stageIdempotencyKey: "pfp:stage-contracts:004-ap",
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
  stageIdempotencyKey: "pfp:stage-input:004-ap",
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
  stageIdempotencyKey: "pfp:stage-model:004-ap",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:004-ap",
  bindingObject: Object.freeze({
    schemaVersion: 1 as const,
    bindingKind: "product_function_v1" as const,
    bindingDigest: BINDING_DIGEST,
    preparedFingerprint: PREPARED_FINGERPRINT,
  }),
}) satisfies FinalizeProductFunctionPreparationBindingObjectInput;
const RUN = Object.freeze({
  schemaVersion: 1 as const,
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 7 }),
  commandFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  idempotencyKey: "pfr:run:004-ap",
}) satisfies BeginProductFunctionRunInput;
const FENCE_FACT = Object.freeze({
  schemaVersion: 1 as const,
  builderDescriptor: Object.freeze({
    kind: "prompt_builder_v1" as const,
    fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  }),
  attachmentReceiptDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  attachmentLeaseDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
  functionUseDecisionDigest: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as const,
  inputContractUseDecisionDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as const,
  outputContractUseDecisionDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" as const,
  modelUseDecisionDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const,
  builderDeadlineDigest: "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const,
  invocationFingerprint: "sha256:3333333333333333333333333333333333333333333333333333333333333333" as const,
});
const PROMPT = Object.freeze({
  expectedStage: "builder_invocation_fenced" as const,
  resourceRef: Object.freeze({ kind: "result-resource" as const, id: "pfpi-1", revision: 1 }),
  contentDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555" as const,
  messageIntentFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
  promptFactDigest: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
  stageIdempotencyKey: "pfp:prompt:004-ap",
}) satisfies Omit<RecordProductFunctionPromptInput, "operationRef">;
const ATTEMPT = Object.freeze({
  expectedStage: "prompt_persisted" as const,
  disposition: "existing_attempt" as const,
  newOperationCount: 0 as const,
  newAttemptCount: 0 as const,
  stageIdempotencyKey: "pfp:attempt:004-ap",
});
const REQUEST = Object.freeze({
  expectedStage: "prompt_persisted" as const,
  requestBodyDigest: "sha256:9999999999999999999999999999999999999999999999999999999999999999" as const,
  providerEffect: 0 as const,
  stageIdempotencyKey: "pfp:request:004-ap",
});
const DISPATCH = Object.freeze({
  expectedStage: "prompt_persisted" as const,
  phase: "prepare" as const,
  providerEffect: 0 as const,
  stageIdempotencyKey: "pfp:dispatch-prepare:004-ap",
}) satisfies Omit<RecordProductFunctionDispatchPrepareInput, "operationRef">;
const ROUTE = Object.freeze({
  expectedStage: "prompt_persisted" as const,
  routeKey: "openai.chat-completions.v1" as const,
  providerEffect: 0 as const,
  stageIdempotencyKey: "pfp:dispatch-route:004-ap",
}) satisfies Omit<RecordProductFunctionDispatchRouteInput, "operationRef">;
const AUTH = Object.freeze({
  expectedStage: "prompt_persisted" as const,
  method: "POST" as const,
  authScheme: "bearer" as const,
  providerEffect: 0 as const,
  stageIdempotencyKey: "pfp:dispatch-auth:004-ap",
}) satisfies Omit<RecordProductFunctionDispatchAuthInput, "operationRef">;
const HEADER = Object.freeze({
  expectedStage: "prompt_persisted" as const,
  headerName: "content-type" as const,
  headerValue: "application/json" as const,
  providerEffect: 0 as const,
  stageIdempotencyKey: "pfp:dispatch-header:004-ap",
}) satisfies Omit<RecordProductFunctionDispatchHeaderInput, "operationRef">;
const PROFILE = Object.freeze({
  expectedStage: "prompt_persisted" as const,
  routeKey: "openai.chat-completions.v1" as const,
  authScheme: "bearer" as const,
  providerEffect: 0 as const,
  stageIdempotencyKey: "pfp:dispatch-profile:004-ap",
}) satisfies Omit<RecordProductFunctionDispatchProfileInput, "operationRef">;
const EXECUTE = Object.freeze({
  expectedStage: "prompt_persisted" as const,
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_BEGIN.attemptId,
    revision: 16,
  }),
  connectTimeoutMs: 1000,
  idleTimeoutMs: 2000,
  totalTimeoutMs: 30000,
  stageIdempotencyKey: "pfp:execute-intent:004-ap",
}) satisfies Omit<RecordProductFunctionExecuteIntentInput, "operationRef">;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-ap",
    runtimeInstanceId: "runtime-004-ap",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-ap",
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
          clockFingerprint: "clock-lease-004-ap",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-ap"),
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
          clockFingerprint: "clock-operation-004-ap",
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

async function seedPrompted(harness: ReturnType<typeof makeHarness>) {
  await harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
  await harness.service.recordProductFunctionPreparationStage(STAGE);
  await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
  await harness.service.recordProductFunctionPreparationStage(INPUT);
  await harness.service.recordProductFunctionPreparationStage(MODEL);
  await harness.service.finalizeProductFunctionPreparationBindingObject(FINALIZE);
  const begun = await harness.service.beginProductFunctionRun(RUN);
  const fenced = await harness.service.fenceProductFunctionBuilderInvocation({
    operationRef: begun.committedOperationRef,
    expectedStage: "run_reserved",
    fact: FENCE_FACT,
    stageIdempotencyKey: "pfp:fence-builder:004-ap",
  });
  return harness.service.recordProductFunctionPrompt({
    ...PROMPT,
    operationRef: fenced.committedOperationRef,
  });
}

async function seedAttempted(harness: ReturnType<typeof makeHarness>) {
  const prompted = await seedPrompted(harness);
  return harness.service.recordProductFunctionPreparedAttempt({
    ...ATTEMPT,
    operationRef: prompted.committedOperationRef,
  });
}

async function seedRequested(harness: ReturnType<typeof makeHarness>) {
  const attempted = await seedAttempted(harness);
  return harness.service.recordProductFunctionPreparedRequest({
    ...REQUEST,
    operationRef: attempted.committedOperationRef,
  });
}

async function seedPrepared(harness: ReturnType<typeof makeHarness>) {
  const requested = await seedRequested(harness);
  return harness.service.recordProductFunctionDispatchPrepare({
    ...DISPATCH,
    operationRef: requested.committedOperationRef,
  });
}

async function seedRouted(harness: ReturnType<typeof makeHarness>) {
  const prepared = await seedPrepared(harness);
  return harness.service.recordProductFunctionDispatchRoute({
    ...ROUTE,
    operationRef: prepared.committedOperationRef,
  });
}

async function seedAuthed(harness: ReturnType<typeof makeHarness>) {
  const routed = await seedRouted(harness);
  return harness.service.recordProductFunctionDispatchAuth({
    ...AUTH,
    operationRef: routed.committedOperationRef,
  });
}

async function seedHeadered(harness: ReturnType<typeof makeHarness>) {
  const authed = await seedAuthed(harness);
  return harness.service.recordProductFunctionDispatchHeader({
    ...HEADER,
    operationRef: authed.committedOperationRef,
  });
}

async function seedProfiled(harness: ReturnType<typeof makeHarness>) {
  const headered = await seedHeadered(harness);
  return harness.service.recordProductFunctionDispatchProfile({
    ...PROFILE,
    operationRef: headered.committedOperationRef,
  });
}

describe("WO-ITEM-04-004-AP recordProductFunctionExecuteIntent", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-079");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.recordProductFunctionExecuteIntent(
        FIXTURE.cases[0]?.input as unknown as RecordProductFunctionExecuteIntentInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("illegal timeout is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const profiled = await seedProfiled(harness);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.recordProductFunctionExecuteIntent({
        ...EXECUTE,
        operationRef: profiled.committedOperationRef,
        connectTimeoutMs: -0,
      }),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("records execute-intent after profile without changing run.stage", async () => {
    const harness = makeHarness();
    const profiled = await seedProfiled(harness);
    harness.resetCounts();
    const result = await harness.service.recordProductFunctionExecuteIntent({
      ...EXECUTE,
      operationRef: profiled.committedOperationRef,
    });
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    expect(result.disposition).toBe("applied");
    expect(result.commandKind).toBe("record-product-function-execute-intent");
    expect(result.committedOperationRef.revision).toBe(18);
    expect(result.changedAttemptRef?.revision).toBe(17);
    expect(stored?.record.operation.attempts[0]?.state).toBe("prepared");
    expect(stored?.record.commandFacts).toHaveLength(18);
    const inspected = await harness.service.inspectProductFunctionPreparation({
      operationRef: result.committedOperationRef,
    });
    expect(inspected).toMatchObject({
      outcome: "resume",
      stage: "ready",
      run: {
        stage: "prompt_persisted",
        runCommandFingerprint: RUN.commandFingerprint,
        invocationFingerprint: FENCE_FACT.invocationFingerprint,
        attempt: {
          disposition: "existing_attempt",
          newOperationCount: 0,
          newAttemptCount: 0,
        },
        request: {
          requestBodyDigest: REQUEST.requestBodyDigest,
          providerEffect: 0,
        },
        profile: {
          phase: "prepare",
          routeKey: "openai.chat-completions.v1",
          method: "POST",
          authScheme: "bearer",
          headerName: "content-type",
          headerValue: "application/json",
          providerEffect: 0,
        },
        executeIntent: {
          phase: "execute",
          operationRef: profiled.committedOperationRef,
          attemptRef: EXECUTE.attemptRef,
          connectTimeoutMs: 1000,
          idleTimeoutMs: 2000,
          totalTimeoutMs: 30000,
        },
      },
    });
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(1);
  });

  it("replays the same execute-intent key and payload with zero Clock and commit", async () => {
    const harness = makeHarness();
    const profiled = await seedProfiled(harness);
    const input = Object.freeze({
      ...EXECUTE,
      operationRef: profiled.committedOperationRef,
    });
    const first = await harness.service.recordProductFunctionExecuteIntent(input);
    harness.resetCounts();
    const replayed = await harness.service.recordProductFunctionExecuteIntent(input);
    expect(replayed.disposition).toBe("replayed");
    expect(replayed.commandFingerprint).toBe(first.commandFingerprint);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("does not persist before dispatch-profile", async () => {
    const harness = makeHarness();
    const headered = await seedHeadered(harness);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.recordProductFunctionExecuteIntent({
        ...EXECUTE,
        operationRef: headered.committedOperationRef,
        attemptRef: Object.freeze({
          kind: "attempt" as const,
          id: LEGAL_BEGIN.attemptId,
          revision: 15,
        }),
      }),
    );
    expect(error).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("mismatched attempt identity is OPERATION_INVALID", async () => {
    const harness = makeHarness();
    const profiled = await seedProfiled(harness);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.recordProductFunctionExecuteIntent({
        ...EXECUTE,
        operationRef: profiled.committedOperationRef,
        attemptRef: Object.freeze({
          kind: "attempt" as const,
          id: LEGAL_BEGIN.attemptId,
          revision: 15,
        }),
      }),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source stays in session/kernel and does not invent origin or import function", () => {
    expect(SERVICE_SOURCE).toContain("recordProductFunctionExecuteIntent");
    expect(SERVICE_SOURCE).toContain("record-product-function-execute-intent");
    expect(SERVICE_SOURCE).toContain("connectTimeoutMs");
    expect(SERVICE_SOURCE).not.toContain("function/domain");
    expect(SERVICE_SOURCE).not.toContain("model/domain");
    expect(SERVICE_SOURCE).not.toContain("model/application");
    expect(SERVICE_SOURCE).not.toContain("model_call_active");
    expect(SERVICE_SOURCE).not.toContain("https://");
    expect(SERVICE_SOURCE).not.toContain("adapters/");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
  });
});
