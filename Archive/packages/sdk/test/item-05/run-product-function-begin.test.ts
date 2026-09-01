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
import { createProductFunctionRunBegin } from "../../src/function/core/application/run-product-function-begin.js";
import { createProductFunctionPrepareInspect } from "../../src/function/core/application/prepare-inspect.js";
import {
  createOperationApplicationService,
  type BeginProductFunctionPreparationInput,
  type FinalizeProductFunctionPreparationBindingObjectInput,
  type RecordProductFunctionPreparationStageInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const SOURCE = readFileSync(
  new URL("../../src/function/core/application/run-product-function-begin.ts", import.meta.url),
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
  stageIdempotencyKey: "pfp:stage-function:008-begin",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-begin",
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
  stageIdempotencyKey: "pfp:stage-input:008-begin",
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
  stageIdempotencyKey: "pfp:stage-model:008-begin",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-begin",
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
  idempotencyKey: "pfr:run:008-begin",
});

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-008-begin",
    runtimeInstanceId: "runtime-008-begin",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-008-begin",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  let beginCalls = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-008-begin",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-008-begin"),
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
  const operations = createOperationApplicationService({
    runtimeIdentity,
    repository: createOperationRepository({ runtimeIdentity, atomicStore, leaseStore }),
    effects: Object.freeze({
      sampleClock: () => {
        operationTime += 1;
        return Object.freeze({
          wallTimeMs: operationTime,
          monotonicMs: operationTime,
          clockFingerprint: "clock-operation-008-begin",
        });
      },
    }),
  });
  const counted = Object.freeze({
    ...operations,
    beginProductFunctionRun: async (input: unknown) => {
      beginCalls += 1;
      return operations.beginProductFunctionRun(input as never);
    },
  });
  const api = createProductFunctionRunBegin({ operation: counted });
  return Object.freeze({
    api,
    operations: counted,
    beginCounts: () => beginCalls,
  });
}

async function seedReady(operations: ReturnType<typeof makeHarness>["operations"]) {
  await operations.beginProductFunctionPreparation(LEGAL_BEGIN);
  await operations.recordProductFunctionPreparationStage(STAGE);
  await operations.recordProductFunctionPreparationStage(CONTRACTS);
  await operations.recordProductFunctionPreparationStage(INPUT);
  await operations.recordProductFunctionPreparationStage(MODEL);
  return operations.finalizeProductFunctionPreparationBindingObject(FINALIZE);
}

function hostileExactRefs(kind: string, id: string, revision: number): readonly (readonly [string, unknown])[] {
  const symbol = { kind, id, revision };
  Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
  const accessor = { kind, revision } as Record<string, unknown>;
  Object.defineProperty(accessor, "id", { enumerable: true, get: () => id });
  const hidden = { kind, id, revision };
  Object.defineProperty(hidden, "revision", { enumerable: false, value: revision });
  return Object.freeze([
    ["wrong-kind", { kind: `${kind}-wrong`, id, revision }],
    ["extra", { kind, id, revision, extra: true }],
    ["symbol", symbol],
    ["accessor", accessor],
    ["hidden", hidden],
    ["empty", { kind, id: "", revision }],
    ["illegal", { kind, id: " bad", revision }],
    ["overlong", { kind, id: "a".repeat(257), revision }],
    ["surrogate", { kind, id: "bad\ud800", revision }],
    ["revision-zero", { kind, id, revision: 0 }],
    ["revision-fraction", { kind, id, revision: 1.5 }],
  ]);
}

const RECONCILE = Object.freeze({
  status: "error" as const,
  error: Object.freeze({
    code: "RECONCILIATION_REQUIRED" as const,
    retry: "never" as const,
    recovery: "reconcile" as const,
  }),
});

describe("WO-ITEM-05-008-BEGIN createProductFunctionRunBegin", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero begin", async () => {
    const harness = makeHarness();
    const result = await harness.api.begin({
      ...RUN,
      execute: true,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_NOT_EXECUTABLE",
        retry: "never",
        recovery: "refresh_ref",
      },
    });
    expect(harness.beginCounts()).toBe(0);
  });

  it("begins execute then join then release then resume", async () => {
    const harness = makeHarness();
    await seedReady(harness.operations);
    const first = await harness.api.begin(RUN);
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.value).toMatchObject({
      schemaVersion: 1,
      runOutcome: "execute",
      stage: "run_reserved",
    });
    expect(first.value.operationRef.id).toBe(LEGAL_BEGIN.operationId);
    const inspected = await createProductFunctionPrepareInspect({
      operationInspect: harness.operations,
    }).inspectPreparation({
      operationRef: first.value.operationRef,
    });
    expect(inspected).toMatchObject({
      outcome: "resume",
      stage: "ready",
      run: { stage: "run_reserved" },
    });
    const joined = await harness.api.begin(RUN);
    expect(joined).toMatchObject({
      status: "ok",
      value: { runOutcome: "join_running", stage: "run_reserved" },
    });
    const released = await harness.api.release({
      operationRef: first.value.operationRef,
    });
    expect(released).toEqual({
      status: "ok",
      value: { released: true },
    });
    const resumed = await harness.api.begin(RUN);
    expect(resumed).toMatchObject({
      status: "ok",
      value: { runOutcome: "resume", stage: "run_reserved" },
    });
  });

  it("rejects a second run key as FUNCTION_RUN_ALREADY_BOUND", async () => {
    const harness = makeHarness();
    await seedReady(harness.operations);
    await harness.api.begin(RUN);
    const result = await harness.api.begin({
      ...RUN,
      idempotencyKey: "pfr:run:008-begin-other",
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_RUN_ALREADY_BOUND",
        retry: "never",
        recovery: "refresh_ref",
      },
    });
  });

  it("not-ready begin is RECONCILIATION_REQUIRED", async () => {
    const harness = makeHarness();
    await harness.operations.beginProductFunctionPreparation(LEGAL_BEGIN);
    const result = await harness.api.begin({
      ...RUN,
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 2,
      }),
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      },
    });
  });

  it("mutates once then rejects hostile returned operation/attempt refs before inspect", async () => {
    const legalOperation = { kind: "operation", id: LEGAL_BEGIN.operationId, revision: 8 };
    const legalAttempt = { kind: "attempt", id: LEGAL_BEGIN.attemptId, revision: 6 };
    for (const [site, kind, base] of [
      ["committedOperationRef", "operation", legalOperation],
      ["changedAttemptRef", "attempt", legalAttempt],
    ] as const) {
      for (const [variant, hostile] of hostileExactRefs(kind, base.id, base.revision)) {
        let mutationCalls = 0;
        let inspectCalls = 0;
        const operation = Object.freeze({
          beginProductFunctionRun() {
            mutationCalls += 1;
            return {
              runOutcome: "execute",
              committedOperationRef: site === "committedOperationRef" ? hostile : legalOperation,
              changedAttemptRef: site === "changedAttemptRef" ? hostile : legalAttempt,
            };
          },
          releaseProductFunctionRunLease() { return undefined; },
          inspectProductFunctionPreparation() {
            inspectCalls += 1;
            return { run: { stage: "run_reserved" } };
          },
        });
        const result = await createProductFunctionRunBegin({ operation } as never).begin(RUN);
        expect(result, `${site}:${variant}`).toEqual(RECONCILE);
        expect(mutationCalls, `${site}:${variant}:mutation`).toBe(1);
        expect(inspectCalls, `${site}:${variant}:inspect`).toBe(0);
      }
    }
  });

  it("keeps begin/release own receivers, exact frozen payloads, sync success, and fresh refs", async () => {
    const returnedOperation = { kind: "operation", id: LEGAL_BEGIN.operationId, revision: 8 };
    const returnedAttempt = { kind: "attempt", id: LEGAL_BEGIN.attemptId, revision: 6 };
    const callerOperation = { ...RUN.operationRef };
    const calls: Array<Readonly<{ method: string; receiver: unknown; payload: unknown }>> = [];
    const operation = {
      beginProductFunctionRun(this: unknown, payload: unknown) {
        calls.push({ method: "begin", receiver: this, payload });
        return { runOutcome: "execute", committedOperationRef: returnedOperation, changedAttemptRef: returnedAttempt };
      },
      releaseProductFunctionRunLease(this: unknown, payload: unknown) {
        calls.push({ method: "release", receiver: this, payload });
        return { identity: "ignored" };
      },
      inspectProductFunctionPreparation(this: unknown, payload: unknown) {
        calls.push({ method: "inspect", receiver: this, payload });
        return { run: { stage: "run_reserved" } };
      },
    };
    const api = createProductFunctionRunBegin({ operation } as never);
    const begun = await api.begin({ ...RUN, operationRef: callerOperation });
    expect(begun.status).toBe("ok");
    if (begun.status !== "ok") return;
    expect(calls.map((call) => call.method)).toEqual(["begin", "inspect"]);
    expect(calls.every((call) => call.receiver === operation)).toBe(true);
    expect(Reflect.ownKeys(calls[0]!.payload as object)).toEqual([
      "schemaVersion", "operationRef", "commandFingerprint", "idempotencyKey",
    ]);
    expect(Object.isFrozen(calls[0]!.payload)).toBe(true);
    expect((calls[0]!.payload as { operationRef: unknown }).operationRef).toBe(callerOperation);
    expect(Reflect.ownKeys(calls[1]!.payload as object)).toEqual(["operationRef"]);
    expect(Object.isFrozen(calls[1]!.payload)).toBe(true);
    expect(begun.value.operationRef).not.toBe(returnedOperation);
    expect(begun.value.attemptRef).not.toBe(returnedAttempt);
    expect(Object.isFrozen(begun.value.operationRef)).toBe(true);
    expect(Object.isFrozen(begun.value.attemptRef)).toBe(true);
    const released = await api.release({ operationRef: callerOperation });
    expect(released).toEqual({ status: "ok", value: { released: true } });
    expect(calls[2]!.method).toBe("release");
    expect(calls[2]!.receiver).toBe(operation);
    expect(Reflect.ownKeys(calls[2]!.payload as object)).toEqual(["operationRef"]);
    expect(Object.isFrozen(calls[2]!.payload)).toBe(true);
    expect((calls[2]!.payload as { operationRef: unknown }).operationRef).toBe(callerOperation);
  });

  it("isolates own-data grammar for begin/release/inspect and maps begin/release sync/async faults", async () => {
    const valid = {
      beginProductFunctionRun() { return {}; },
      releaseProductFunctionRunLease() { return undefined; },
      inspectProductFunctionPreparation() { return {}; },
    };
    for (const seam of [
      "beginProductFunctionRun",
      "releaseProductFunctionRunLease",
      "inspectProductFunctionPreparation",
    ] as const) {
      for (const grammar of ["inherited", "accessor"] as const) {
        const operation = { ...valid };
        const method = operation[seam];
        delete (operation as Partial<typeof operation>)[seam];
        if (grammar === "inherited") {
          Object.setPrototypeOf(operation, { [seam]: method });
        } else {
          Object.defineProperty(operation, seam, { configurable: true, get: () => method });
        }
        expect(() => createProductFunctionRunBegin({ operation } as never), `${seam}:${grammar}`)
          .toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
      }
    }
    const faults = Object.freeze([
      ["coded-sync", () => { throw Object.freeze({ code: "FUNCTION_NOT_EXECUTABLE" }); }, "FUNCTION_NOT_EXECUTABLE"],
      ["uncoded-sync", () => { throw new Error("secret"); }, "RECONCILIATION_REQUIRED"],
      ["coded-reject", () => Promise.reject(Object.freeze({ code: "FUNCTION_NOT_EXECUTABLE" })), "FUNCTION_NOT_EXECUTABLE"],
      ["uncoded-reject", () => Promise.reject(new Error("secret")), "RECONCILIATION_REQUIRED"],
    ] as const);
    for (const method of ["beginProductFunctionRun", "releaseProductFunctionRunLease"] as const) {
      for (const [caseId, fault, code] of faults) {
        const operation = Object.freeze({
          beginProductFunctionRun: method === "beginProductFunctionRun" ? fault : valid.beginProductFunctionRun,
          releaseProductFunctionRunLease: method === "releaseProductFunctionRunLease" ? fault : valid.releaseProductFunctionRunLease,
          inspectProductFunctionPreparation: valid.inspectProductFunctionPreparation,
        });
        const api = createProductFunctionRunBegin({ operation } as never);
        const result = method === "beginProductFunctionRun" ? await api.begin(RUN) : await api.release({ operationRef: RUN.operationRef });
        expect(result, `${method}:${caseId}`).toMatchObject({ status: "error", error: { code } });
      }
    }
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionRunBegin");
    expect(SOURCE).toContain("FUNCTION_RUN_ALREADY_BOUND");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
