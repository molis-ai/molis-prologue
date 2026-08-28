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
import { sha256Digest } from "../../src/kernel/sha256.js";
import { deriveOwnerNamespaceDigest, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { createProductFunctionPrepareBindPersist } from "../../src/function/core/application/prepare-product-function-bind-persist.js";
import { createProductFunctionPrepareHalt } from "../../src/function/core/application/prepare-product-function-halt.js";
import { createProductFunctionPrepareOutcome } from "../../src/function/core/application/prepare-product-function-outcome.js";
import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";
import { computeResolutionReceiptDigest } from "../../src/model/core/index.js";
import { createProductFunctionPrepareBegin } from "../../src/function/core/application/prepare-begin.js";
import { createProductFunctionPrepareRecordStage } from "../../src/function/core/application/prepare-record-stage.js";
import { createProductFunctionPrepareFunctionFreeze } from "../../src/function/core/application/prepare-function-freeze.js";
import { createProductFunctionPrepareInspect } from "../../src/function/core/application/prepare-inspect.js";
import { createOperationApplicationService } from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-product-function-outcome.ts", import.meta.url),
  "utf8",
);
const CONTEXT = sha256Digest(new TextEncoder().encode("capability-007-pipe"));
const BEGIN = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628" as const,
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
});
const LEGAL = Object.freeze({
  sessionRef: BEGIN.sessionRef,
  functionRef: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 }),
  functionFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
  inputContractRef: Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 }),
  inputContractFingerprint: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
  outputContractRef: Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 }),
  outputContractFingerprint: "sha256:8888888888888888888888888888888888888888888888888888888888888888" as const,
  resourceId: "pfin-resume",
  sourceHex: "7b7d",
  canonicalJsonUtf8Bytes: 2,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  selection: Object.freeze({
    kind: "exact" as const,
    modelRef: Object.freeze({ kind: "model" as const, id: "mdl-1", revision: 1 }),
  }),
  requiredCapabilities: Object.freeze({ schemaVersion: 1 as const }),
  operationTotalMs: 30000,
  prepareCommandFingerprint: BEGIN.commandFingerprint,
  preparedInputResourceReceiptCanonicalBytes: new Uint8Array([4, 5, 6]),
  inputValidationReceiptDigest: "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const,
  promptBuilderDescriptorCanonicalBytes: new Uint8Array([7, 8, 9]),
  operationDeadlineDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555" as const,
});
const HANDLE_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "sessionRef",
  "functionRef",
  "functionFingerprint",
  "functionBundleRef",
  "functionBundleReceiptDigest",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "contractBundleRef",
  "contractBundleReceiptDigest",
  "inputResource",
  "inputValidationReceipt",
  "modelResolution",
  "promptBuilder",
  "operationDeadlineDigest",
  "preparedFingerprint",
]);

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function createSharedStore() {
  let leaseTime = 1000;
  let operationTime = 2000;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-pipe",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-007-pipe"),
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
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-007-pipe",
    runtimeInstanceId: "runtime-007-pipe",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-007-pipe",
    }),
  });
  const createService = () => createOperationApplicationService({
    runtimeIdentity,
    repository: createOperationRepository({ runtimeIdentity, atomicStore, leaseStore }),
    effects: Object.freeze({
      sampleClock: () => {
        operationTime += 1;
        return Object.freeze({
          wallTimeMs: operationTime,
          monotonicMs: operationTime,
          clockFingerprint: "clock-operation-pipe",
        });
      },
    }),
  });
  return Object.freeze({ createService });
}

function createDurableFreeze(label: string) {
  const bundles = new Map<string, Readonly<Record<string, unknown>>>();
  let freezeCalls = 0;
  const host = Object.freeze({
    freeze: async (input: unknown) => {
      freezeCalls += 1;
      const payload = input as {
        readonly idempotencyKey: string;
        readonly resources: readonly unknown[];
        readonly capabilityContextDigest: string;
      };
      const prior = bundles.get(`write:${payload.idempotencyKey}`);
      if (prior) return prior;
      const bundleRef = Object.freeze({
        kind: "frozen-resource-bundle" as const,
        id: `${label}-${payload.idempotencyKey}`,
        revision: 1,
      });
      const receipt = Object.freeze({
        replayed: false,
        bundleRef,
        resources: payload.resources,
        capabilityContextDigest: payload.capabilityContextDigest,
        receiptDigest: digest(`${label}:${payload.idempotencyKey}`),
      });
      bundles.set(`write:${payload.idempotencyKey}`, receipt);
      bundles.set(`read:${bundleRef.id}:${receipt.receiptDigest}`, receipt);
      return receipt;
    },
    readBundle: async (input: unknown) => {
      const payload = input as {
        readonly bundleRef: { readonly id: string };
        readonly expectedReceiptDigest: string;
      };
      const receipt = bundles.get(`read:${payload.bundleRef.id}:${payload.expectedReceiptDigest}`);
      if (receipt === undefined) throw Object.freeze({ code: "RESOLUTION_DENIED" });
      return receipt;
    },
  });
  return Object.freeze({
    host,
    counts: () => Object.freeze({ freeze: freezeCalls }),
  });
}

function createDurableInput() {
  const rows = new Map<string, Readonly<Record<string, unknown>>>();
  let writeCalls = 0;
  const host = Object.freeze({
    writePreparedInput: async (input: unknown) => {
      writeCalls += 1;
      const payload = input as {
        readonly resourceId: string;
        readonly sessionRef: unknown;
        readonly operationRef: unknown;
        readonly attemptRef: unknown;
        readonly sourceHex: string;
        readonly canonicalJsonUtf8Bytes: number;
        readonly valueFingerprint: string;
        readonly idempotencyKey: string;
      };
      const prior = rows.get(`write:${payload.idempotencyKey}`);
      if (prior) return prior;
      const contentDigest = digest(`body:${payload.sourceHex}`);
      const receipt = Object.freeze({
        resourceRef: Object.freeze({
          kind: "result-resource" as const,
          id: payload.resourceId,
          revision: 1,
        }),
        sessionRef: payload.sessionRef,
        operationRef: payload.operationRef,
        attemptRef: payload.attemptRef,
        role: "preparation_input" as const,
        mediaType: "application/json" as const,
        canonicalJsonUtf8Bytes: payload.canonicalJsonUtf8Bytes,
        valueFingerprint: payload.valueFingerprint,
        contentDigest,
      });
      rows.set(`write:${payload.idempotencyKey}`, receipt);
      rows.set(`read:${payload.resourceId}:${contentDigest}`, receipt);
      return receipt;
    },
    recoverPreparedInput: async (input: unknown) => {
      const payload = input as {
        readonly resourceRef: { readonly id: string };
        readonly expectedContentDigest: string;
      };
      const receipt = rows.get(`read:${payload.resourceRef.id}:${payload.expectedContentDigest}`);
      if (receipt === undefined) throw Object.freeze({ code: "RESOURCE_NOT_FOUND" });
      const { valueFingerprint: _ignored, ...rest } = receipt;
      return Object.freeze(rest);
    },
  });
  return Object.freeze({
    host,
    counts: () => Object.freeze({ write: writeCalls }),
  });
}

function createModelHost() {
  let resolveCalls = 0;
  const host = Object.freeze({
    resolve: async (input: unknown) => {
      resolveCalls += 1;
      const payload = input as {
        readonly operationRef: unknown;
        readonly schemaVersion: number;
      };
      return Object.freeze({
        schemaVersion: payload.schemaVersion,
        operationRef: payload.operationRef,
        receiptDigest: digest("model-pipe"),
      });
    },
  });
  return Object.freeze({
    host,
    counts: () => Object.freeze({ resolve: resolveCalls }),
  });
}

async function seedFunctionFrozen(params: Readonly<{
  operations: ReturnType<ReturnType<typeof createSharedStore>["createService"]>;
  functionHost: { freeze: (input: unknown) => Promise<unknown> };
}>) {
  const begin = createProductFunctionPrepareBegin({ operationBegin: params.operations });
  const recordStage = createProductFunctionPrepareRecordStage({
    operationRecordStage: params.operations,
  });
  const freezeFunction = createProductFunctionPrepareFunctionFreeze({
    functionFreeze: params.functionHost,
    capabilityContextDigest: CONTEXT,
  });
  const begun = await begin.beginPreparation(BEGIN);
  const operationRef = Object.freeze({
    kind: "operation" as const,
    id: BEGIN.operationId,
    revision: (begun as { readonly committedOperationRef: { readonly revision: number } })
      .committedOperationRef.revision,
  });
  const attemptRef = Object.freeze({
    kind: "attempt" as const,
    id: BEGIN.attemptId,
    revision: (begun as { readonly changedAttemptRef?: { readonly revision: number } })
      .changedAttemptRef?.revision ?? 1,
  });
  const functionReceipt = await freezeFunction.freezeFunction({
    sessionRef: BEGIN.sessionRef,
    operationRef,
    functionRef: LEGAL.functionRef,
    expectedFingerprint: LEGAL.functionFingerprint,
    idempotencyKey: "pfp:function:setup",
  });
  await recordStage.recordStage({
    operationRef,
    attemptRef,
    currentStage: "operation_prepared",
    nextStage: "function_frozen",
    fact: Object.freeze({
      kind: "function_bundle",
      ref: (functionReceipt as { readonly bundleRef: unknown }).bundleRef,
      receiptDigest: (functionReceipt as { readonly receiptDigest: `sha256:${string}` }).receiptDigest,
    }),
    stageIdempotencyKey: "pfp:stage-function:setup",
  });
  return createProductFunctionPrepareInspect({
    operationInspect: params.operations,
  }).inspectPreparation({
    operationRef: Object.freeze({
      kind: "operation" as const,
      id: BEGIN.operationId,
      revision: 3,
    }),
  });
}

function createBindHarness() {
  const store = createSharedStore();
  const operations = store.createService();
  let inspectCalls = 0;
  const counted = Object.freeze({
    ...operations,
    inspectProductFunctionPreparation: async (input: unknown) => {
      inspectCalls += 1;
      return operations.inspectProductFunctionPreparation(input as never);
    },
  });
  const functionFreeze = createDurableFreeze("fn");
  const contractFreeze = createDurableFreeze("ct");
  const inputs = createDurableInput();
  const model = createModelHost();
  const persist = createProductFunctionPrepareBindPersist({
    operation: counted,
    functionFreeze: functionFreeze.host,
    contractFreeze: contractFreeze.host,
    inputResourceWrite: inputs.host,
    inputResourceRecover: inputs.host,
    modelResolve: model.host,
    capabilityContextDigest: CONTEXT,
  });
  return Object.freeze({
    persist,
    store,
    operations: counted,
    functionFreeze,
    contractFreeze,
    inputs,
    model,
    inspectCounts: () => inspectCalls,
  });
}

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;

function legalModelResolution(sessionRef: unknown, operationRef: unknown) {
  const base = Object.freeze({
    schemaVersion: 1 as const,
    sessionRef,
    operationRef,
    source: "exact" as const,
    modelRef: Object.freeze({ kind: "model" as const, id: "model:invoice", revision: 1 }),
    modelFingerprint: DIGEST,
    providerId: "openai",
    credentialRef: Object.freeze({ kind: "credential" as const, id: "cred-1", revision: 1 }),
    adapterRef: Object.freeze({ kind: "provider-adapter" as const, id: "adapter-1", revision: 1 }),
    adapterDescriptorDigest: DIGEST,
    providerModelName: "gpt-4",
    capabilityRequirementDigest: DIGEST,
    capabilityFingerprint: DIGEST,
    frozenBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "model-bundle-1", revision: 1 }),
    frozenBundleReceiptDigest: DIGEST,
  });
  return Object.freeze({
    ...base,
    receiptDigest: computeResolutionReceiptDigest(base as never),
  });
}

function persistInput(params: Readonly<{
  operationRef: unknown;
  sessionRef: unknown;
  attemptRef: unknown;
}>) {
  const resourceRef = Object.freeze({
    kind: "result-resource" as const,
    id: LEGAL.resourceId,
    revision: 1,
  });
  const core = Object.freeze({
    resourceRef,
    sessionRef: params.sessionRef,
    operationRef: params.operationRef,
    attemptRef: params.attemptRef,
    canonicalJsonUtf8Bytes: LEGAL.canonicalJsonUtf8Bytes,
    valueFingerprint: LEGAL.valueFingerprint,
    contentDigest: digest(`body:${LEGAL.sourceHex}`),
  });
  const digested = digestProductFunctionPreparedInputResourceReceiptV1(core);
  if (digested.status !== "ok") throw new Error("007-E legal digest");
  return Object.freeze({
    ...LEGAL,
    operationRef: params.operationRef,
    inputResource: Object.freeze({
      schemaVersion: 1 as const,
      resourceRef,
      sessionRef: params.sessionRef,
      operationRef: params.operationRef,
      attemptRef: params.attemptRef,
      role: "preparation_input" as const,
      mediaType: "application/json" as const,
      canonicalJsonUtf8Bytes: LEGAL.canonicalJsonUtf8Bytes,
      valueFingerprint: LEGAL.valueFingerprint,
      contentDigest: core.contentDigest,
      receiptDigest: digested.value.preparedInputResourceReceiptDigest,
    }),
    inputValidationReceipt: Object.freeze({
      schemaVersion: 1 as const,
      outcome: "valid" as const,
      completedStage: "schema" as const,
      definitionFingerprint: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const,
      schemaFingerprint: "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const,
      limitsFingerprint: "sha256:3333333333333333333333333333333333333333333333333333333333333333" as const,
      canonicalJsonUtf8Bytes: LEGAL.canonicalJsonUtf8Bytes,
      valueFingerprint: LEGAL.valueFingerprint,
      issues: Object.freeze([]),
      issuesTruncated: false as const,
      issuesDigest: "sha256:4444444444444444444444444444444444444444444444444444444444444444" as const,
      receiptDigest: LEGAL.inputValidationReceiptDigest,
    }),
    promptBuilder: Object.freeze({
      kind: "prompt_builder_v1" as const,
      key: "invoice-v1",
      version: "1",
      fingerprint: DIGEST,
    }),
    modelResolution: legalModelResolution(params.sessionRef, params.operationRef),
  });
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected record fixture");
  }
  return value as Readonly<Record<string, unknown>>;
}

function replace(value: unknown, key: string, replacement: unknown): Readonly<Record<string, unknown>> {
  return Object.freeze({ ...record(value), [key]: replacement });
}

function omit(value: unknown, omitted: string): Readonly<Record<string, unknown>> {
  return Object.freeze(Object.fromEntries(
    Object.entries(record(value)).filter(([key]) => key !== omitted),
  ));
}

function withAccessor(value: unknown, key: string): object {
  const copy = { ...record(value) };
  Object.defineProperty(copy, key, {
    enumerable: true,
    get: () => {
      throw new Error("foreign accessor must not run");
    },
  });
  return copy;
}

function withSymbol(value: unknown): object {
  const copy = { ...record(value) };
  Object.defineProperty(copy, Symbol("foreign"), { enumerable: true, value: true });
  return copy;
}

function throwingProxy(value: unknown): object {
  return new Proxy(record(value), {
    ownKeys() {
      throw new Error("foreign ownKeys trap");
    },
  });
}

function revokedProxy(value: unknown): object {
  const revocable = Proxy.revocable(record(value), {});
  revocable.revoke();
  return revocable.proxy;
}

function descriptorInvariantProxy(): object {
  const target = Object.defineProperty({}, "locked", {
    configurable: false,
    enumerable: true,
    value: true,
  });
  return new Proxy(target, {
    ownKeys: () => [],
  });
}

async function readyFixture() {
  const harness = createBindHarness();
  const seeded = await seedFunctionFrozen({
    operations: harness.operations,
    functionHost: harness.functionFreeze.host,
  });
  const ready = await harness.persist.persist(persistInput({
    operationRef: record(seeded).operationRef,
    sessionRef: BEGIN.sessionRef,
    attemptRef: record(seeded).attemptRef,
  }));
  if (ready.status !== "ok") throw new Error("expected ready fixture");
  return record(ready.value);
}

async function projectForeign(inspected: unknown) {
  let inspectCalls = 0;
  let mutationCalls = 0;
  const operation = Object.freeze({
    inspectProductFunctionPreparation: async () => {
      inspectCalls += 1;
      return inspected;
    },
    mutate: async () => {
      mutationCalls += 1;
    },
  });
  const result = await createProductFunctionPrepareOutcome({ operation }).project({
    operationRef: Object.freeze({ kind: "operation" as const, id: BEGIN.operationId, revision: 7 }),
  });
  return Object.freeze({ result, inspectCalls, mutationCalls });
}

describe("WO-ITEM-05-007-PIPE createProductFunctionPrepareOutcome", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero inspect", async () => {
    const harness = createBindHarness();
    const api = createProductFunctionPrepareOutcome({ operation: harness.operations });
    const result = await api.project({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 3,
      }),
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
    expect(harness.inspectCounts()).toBe(0);
    expect(harness.functionFreeze.counts().freeze).toBe(0);
  });

  it("projects a reconstructable handle after PUT and restart", async () => {
    const harness = createBindHarness();
    const seeded = await seedFunctionFrozen({
      operations: harness.operations,
      functionHost: harness.functionFreeze.host,
    });
    const ready = await harness.persist.persist(persistInput({
      operationRef: (seeded as { readonly operationRef: unknown }).operationRef,
      sessionRef: BEGIN.sessionRef,
      attemptRef: (seeded as { readonly attemptRef: unknown }).attemptRef,
    }));
    expect(ready.status).toBe("ok");
    if (ready.status !== "ok") return;
    const inspected = ready.value as {
      readonly operationRef: unknown;
      readonly binding?: {
        readonly bindingDigest: string;
        readonly preparedFingerprint: string;
        readonly object?: { readonly bindingKind: string };
      };
    };
    const api = createProductFunctionPrepareOutcome({ operation: harness.operations });
    const projected = await api.project({
      operationRef: inspected.operationRef,
    });
    expect(projected.status).toBe("ok");
    if (projected.status !== "ok") return;
    expect(Object.keys(projected.value).sort()).toEqual([...HANDLE_KEYS].sort());
    expect(projected.value).not.toHaveProperty("bindingKind");
    expect(projected.value).not.toHaveProperty("bindingDigest");
    expect(projected.value).not.toHaveProperty("commandFingerprint");
    expect(projected.value.schemaVersion).toBe(1);
    expect(projected.value.preparedFingerprint).toBe(inspected.binding?.preparedFingerprint);
    expect(projected.value.sessionRef).toEqual(BEGIN.sessionRef);
    const live = record(ready.value);
    const liveOperationRef = record(live.operationRef);
    const liveAttemptRef = record(live.attemptRef);
    const bindingObject = record(record(live.binding).object);
    const snapshotResource = record(bindingObject.inputResource);
    const snapshotOperationRef = record(snapshotResource.operationRef);
    const snapshotAttemptRef = record(snapshotResource.attemptRef);
    expect(snapshotOperationRef.id).toBe(liveOperationRef.id);
    expect(snapshotAttemptRef.id).toBe(liveAttemptRef.id);
    expect(snapshotOperationRef.revision).not.toBe(liveOperationRef.revision);
    expect(snapshotAttemptRef.revision).not.toBe(liveAttemptRef.revision);
    expect(projected.value.operationRef).toEqual(live.operationRef);
    expect(projected.value.attemptRef).toEqual(live.attemptRef);
    expect(harness.functionFreeze.counts().freeze).toBe(1);
    const restarted = createProductFunctionPrepareOutcome({
      operation: harness.store.createService(),
    });
    const recovered = await restarted.project({
      operationRef: inspected.operationRef,
    });
    expect(recovered).toEqual(projected);
    expect(harness.functionFreeze.counts().freeze).toBe(1);
    expect(harness.inputs.counts().write).toBe(1);
  });

  it("function_frozen without object is RECONCILIATION_REQUIRED", async () => {
    const harness = createBindHarness();
    const seeded = await seedFunctionFrozen({
      operations: harness.operations,
      functionHost: harness.functionFreeze.host,
    });
    const api = createProductFunctionPrepareOutcome({ operation: harness.operations });
    const result = await api.project({
      operationRef: (seeded as { readonly operationRef: unknown }).operationRef,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      },
    });
    const live = await createProductFunctionPrepareInspect({
      operationInspect: harness.operations,
    }).inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 3,
      }),
    });
    expect(live).toMatchObject({
      outcome: "resume",
      stage: "function_frozen",
    });
    expect(harness.functionFreeze.counts().freeze).toBe(1);
  });

  it("halted prepare cannot project a handle", async () => {
    const harness = createBindHarness();
    const seeded = await seedFunctionFrozen({
      operations: harness.operations,
      functionHost: harness.functionFreeze.host,
    });
    const halt = createProductFunctionPrepareHalt({ operation: harness.operations });
    const halted = await halt.halt({
      operationRef: (seeded as { readonly operationRef: unknown }).operationRef,
    });
    expect(halted).toMatchObject({
      status: "error",
      error: { code: "FUNCTION_CANCELLED" },
    });
    const api = createProductFunctionPrepareOutcome({ operation: harness.operations });
    const result = await api.project({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 4,
      }),
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_CANCELLED",
        retry: "new_operation",
        recovery: "retry_as_new",
      },
    });
    expect(harness.functionFreeze.counts().freeze).toBe(1);
    expect(harness.inputs.counts().write).toBe(0);
  });

  it("fail-closes every ready outcome ownership boundary before returning a handle", async () => {
    const canonical = await readyFixture();
    const binding = record(canonical.binding);
    const object = record(binding.object);
    const inputResource = record(object.inputResource);
    const wrongRef = (kind: string) => Object.freeze({ kind, id: "wrong", revision: 1 });
    const cases: readonly Readonly<{ readonly name: string; readonly value: unknown }>[] = Object.freeze([
      { name: "top-extra", value: Object.freeze({ ...canonical, extra: true }) },
      { name: "top-missing", value: omit(canonical, "facts") },
      { name: "top-accessor", value: withAccessor(canonical, "facts") },
      { name: "top-symbol", value: withSymbol(canonical) },
      { name: "top-throwing-proxy", value: throwingProxy(canonical) },
      { name: "top-revoked-proxy", value: revokedProxy(canonical) },
      { name: "top-descriptor-proxy", value: descriptorInvariantProxy() },
      { name: "binding-extra", value: replace(canonical, "binding", { ...binding, extra: true }) },
      { name: "binding-missing", value: replace(canonical, "binding", omit(binding, "object")) },
      { name: "binding-accessor", value: replace(canonical, "binding", withAccessor(binding, "object")) },
      { name: "binding-symbol", value: replace(canonical, "binding", withSymbol(binding)) },
      { name: "binding-throwing-proxy", value: replace(canonical, "binding", throwingProxy(binding)) },
      { name: "binding-revoked-proxy", value: replace(canonical, "binding", revokedProxy(binding)) },
      { name: "binding-descriptor-proxy", value: replace(canonical, "binding", descriptorInvariantProxy()) },
      { name: "object-extra", value: replace(canonical, "binding", replace(binding, "object", { ...object, extra: true })) },
      { name: "object-missing", value: replace(canonical, "binding", replace(binding, "object", omit(object, "promptBuilder"))) },
      { name: "object-accessor", value: replace(canonical, "binding", replace(binding, "object", withAccessor(object, "promptBuilder"))) },
      { name: "object-symbol", value: replace(canonical, "binding", replace(binding, "object", withSymbol(object))) },
      { name: "object-descriptor-proxy", value: replace(canonical, "binding", replace(binding, "object", descriptorInvariantProxy())) },
      { name: "operation-kind", value: replace(canonical, "operationRef", wrongRef("attempt")) },
      { name: "attempt-kind", value: replace(canonical, "attemptRef", wrongRef("operation")) },
      { name: "session-kind", value: replace(canonical, "binding", replace(binding, "object", replace(object, "inputResource", replace(inputResource, "sessionRef", wrongRef("operation"))))) },
      { name: "function-kind", value: replace(canonical, "binding", replace(binding, "object", replace(object, "functionRef", wrongRef("contract")))) },
      { name: "function-bundle-kind", value: replace(canonical, "binding", replace(binding, "object", replace(object, "functionBundleRef", wrongRef("contract")))) },
      { name: "input-contract-kind", value: replace(canonical, "binding", replace(binding, "object", replace(object, "inputContractRef", wrongRef("product-function")))) },
      { name: "output-contract-kind", value: replace(canonical, "binding", replace(binding, "object", replace(object, "outputContractRef", wrongRef("product-function")))) },
      { name: "contract-bundle-kind", value: replace(canonical, "binding", replace(binding, "object", replace(object, "contractBundleRef", wrongRef("contract")))) },
      { name: "nested-operation-drift", value: replace(canonical, "binding", replace(binding, "object", replace(object, "inputResource", replace(inputResource, "operationRef", Object.freeze({ ...record(canonical.operationRef), id: "other" }))))) },
      { name: "nested-attempt-drift", value: replace(canonical, "binding", replace(binding, "object", replace(object, "inputResource", replace(inputResource, "attemptRef", Object.freeze({ ...record(canonical.attemptRef), id: "other" }))))) },
      ...[
        "preparedFingerprint",
        "operationDeadlineDigest",
        "functionFingerprint",
        "inputContractFingerprint",
        "outputContractFingerprint",
        "functionBundleReceiptDigest",
        "contractBundleReceiptDigest",
      ].map((key) => Object.freeze({
        name: `digest-${key}`,
        value: replace(canonical, "binding", replace(binding, "object", replace(object, key, "sha256:x"))),
      })),
      { name: "binding-claim", value: replace(canonical, "binding", replace(binding, "bindingDigest", digest("other-binding"))) },
      { name: "prepared-claim", value: replace(canonical, "binding", replace(binding, "preparedFingerprint", digest("other-prepared"))) },
      { name: "compiled-command", value: replace(canonical, "binding", replace(binding, "object", replace(object, "commandFingerprint", "sha256:x"))) },
      { name: "compiled-resources", value: replace(canonical, "binding", replace(binding, "object", replace(object, "functionResources", Object.freeze([])))) },
    ]);
    for (const entry of cases) {
      const projected = await projectForeign(entry.value);
      expect(projected.result, entry.name).toEqual({
        status: "error",
        error: { code: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" },
      });
      expect(projected.inspectCalls, entry.name).toBe(1);
      expect(projected.mutationCalls, entry.name).toBe(0);
    }
  });

  it("preserves run and semantic-validator presence independently in frozen typed projections", async () => {
    const canonical = await readyFixture();
    const binding = record(canonical.binding);
    const object = record(binding.object);
    for (const runPresent of [false, true]) {
      for (const validatorPresent of [false, true]) {
        const nextObject = validatorPresent
          ? Object.freeze({
              ...object,
              outputSemanticValidator: Object.freeze({
                kind: "output_only_v1" as const,
                key: "invoice-v1",
                version: "1",
                fingerprint: DIGEST,
              }),
            })
          : omit(object, "outputSemanticValidator");
        const withoutRun = omit(canonical, "run");
        const next = Object.freeze({
          ...withoutRun,
          ...(runPresent ? { run: Object.freeze({ stage: "run_reserved" }) } : {}),
          binding: Object.freeze({ ...binding, object: nextObject }),
        });
        const projected = await projectForeign(next);
        expect(projected.result.status).toBe("ok");
        if (projected.result.status !== "ok") continue;
        expect(Object.isFrozen(projected.result.value)).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(
          projected.result.value,
          "outputSemanticValidator",
        )).toBe(validatorPresent);
        expect(projected.inspectCalls).toBe(1);
        expect(projected.mutationCalls).toBe(0);
      }
    }
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareOutcome");
    expect(SOURCE).toContain("PreparedProductFunctionRunV1");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
