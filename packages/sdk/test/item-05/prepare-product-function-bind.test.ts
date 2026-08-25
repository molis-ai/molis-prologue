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
import { createProductFunctionPrepareBind } from "../../src/function/core/application/prepare-product-function-bind.js";
import { assembleProductFunctionPreparationBindingDigestV1 } from "../../src/function/core/domain/prepare-binding-assemble.js";
import { createProductFunctionPrepareBegin } from "../../src/function/core/application/prepare-begin.js";
import { createProductFunctionPrepareRecordStage } from "../../src/function/core/application/prepare-record-stage.js";
import { createProductFunctionPrepareFunctionFreeze } from "../../src/function/core/application/prepare-function-freeze.js";
import { createProductFunctionPrepareInspect } from "../../src/function/core/application/prepare-inspect.js";
import { createOperationApplicationService } from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-product-function-bind.ts", import.meta.url),
  "utf8",
);
const CONTEXT = sha256Digest(new TextEncoder().encode("capability-007-bind"));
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
          clockFingerprint: "clock-lease-bind",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-007-bind"),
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
    ownerSubjectId: "owner-007-bind",
    runtimeInstanceId: "runtime-007-bind",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-007-bind",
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
          clockFingerprint: "clock-operation-bind",
        });
      },
    }),
  });
  return Object.freeze({ createService });
}

function createDurableFreeze(label: string) {
  const bundles = new Map<string, Readonly<Record<string, unknown>>>();
  let freezeCalls = 0;
  let readCalls = 0;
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
      readCalls += 1;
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
    counts: () => Object.freeze({ freeze: freezeCalls, readBundle: readCalls }),
  });
}

function createDurableInput() {
  const rows = new Map<string, Readonly<Record<string, unknown>>>();
  let writeCalls = 0;
  let recoverCalls = 0;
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
      recoverCalls += 1;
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
    counts: () => Object.freeze({ write: writeCalls, recover: recoverCalls }),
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
        receiptDigest: digest("model-bind"),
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
  begin?: typeof BEGIN;
}>) {
  const beginInput = params.begin ?? BEGIN;
  const begin = createProductFunctionPrepareBegin({ operationBegin: params.operations });
  const recordStage = createProductFunctionPrepareRecordStage({
    operationRecordStage: params.operations,
  });
  const freezeFunction = createProductFunctionPrepareFunctionFreeze({
    functionFreeze: params.functionHost,
    capabilityContextDigest: CONTEXT,
  });
  const begun = await begin.beginPreparation(beginInput);
  const operationRef = Object.freeze({
    kind: "operation" as const,
    id: beginInput.operationId,
    revision: (begun as { readonly committedOperationRef: { readonly revision: number } })
      .committedOperationRef.revision,
  });
  const attemptRef = Object.freeze({
    kind: "attempt" as const,
    id: beginInput.attemptId,
    revision: (begun as { readonly changedAttemptRef?: { readonly revision: number } })
      .changedAttemptRef?.revision ?? 1,
  });
  const functionReceipt = await freezeFunction.freezeFunction({
    sessionRef: beginInput.sessionRef,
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
  const inspect = createProductFunctionPrepareInspect({
    operationInspect: params.operations,
  });
  return inspect.inspectPreparation({
    operationRef: Object.freeze({
      kind: "operation" as const,
      id: beginInput.operationId,
      revision: 3,
    }),
  });
}

function createBindHarness() {
  const store = createSharedStore();
  const operations = store.createService();
  let deadlineCalls = 0;
  const counted = Object.freeze({
    ...operations,
    checkProductFunctionPreparationDeadline: async (input: unknown) => {
      deadlineCalls += 1;
      return operations.checkProductFunctionPreparationDeadline(input as never);
    },
  });
  const functionFreeze = createDurableFreeze("fn");
  const contractFreeze = createDurableFreeze("ct");
  const inputs = createDurableInput();
  const model = createModelHost();
  const api = createProductFunctionPrepareBind({
    operation: counted,
    functionFreeze: functionFreeze.host,
    contractFreeze: contractFreeze.host,
    inputResourceWrite: inputs.host,
    inputResourceRecover: inputs.host,
    modelResolve: model.host,
    capabilityContextDigest: CONTEXT,
  });
  return Object.freeze({
    api,
    store,
    operations: counted,
    functionFreeze,
    contractFreeze,
    inputs,
    model,
    deadlineCounts: () => deadlineCalls,
  });
}

describe("WO-ITEM-05-007-BIND createProductFunctionPrepareBind", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero writes", async () => {
    const harness = createBindHarness();
    const result = await harness.api.resume({
      ...LEGAL,
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 3,
      }),
      bindingDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_NOT_EXECUTABLE",
        retry: "never",
        recovery: "refresh_ref",
      },
    });
    expect(harness.deadlineCounts()).toBe(0);
    expect(harness.functionFreeze.counts().freeze).toBe(0);
    expect(harness.contractFreeze.counts().freeze).toBe(0);
    expect(harness.inputs.counts().write).toBe(0);
    expect(harness.model.counts().resolve).toBe(0);
  });

  it("resumes from function_frozen without a second function freeze", async () => {
    const harness = createBindHarness();
    const seeded = await seedFunctionFrozen({
      operations: harness.operations,
      functionHost: harness.functionFreeze.host,
    });
    expect(seeded).toMatchObject({
      outcome: "resume",
      stage: "function_frozen",
    });
    expect(harness.functionFreeze.counts().freeze).toBe(1);
    const result = await harness.api.resume({
      ...LEGAL,
      operationRef: (seeded as { readonly operationRef: unknown }).operationRef,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const assembled = assembleProductFunctionPreparationBindingDigestV1({
      prepareCommandFingerprint: LEGAL.prepareCommandFingerprint,
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 6,
      }),
      attemptRef: Object.freeze({
        kind: "attempt" as const,
        id: BEGIN.attemptId,
        revision: 5,
      }),
      sessionRef: LEGAL.sessionRef,
      functionRef: LEGAL.functionRef,
      functionFingerprint: LEGAL.functionFingerprint,
      functionBundleRef: Object.freeze({
        kind: "frozen-resource-bundle" as const,
        id: "fn-pfp:function:setup",
        revision: 1,
      }),
      functionBundleReceiptDigest: digest("fn:pfp:function:setup"),
      inputContractRef: LEGAL.inputContractRef,
      inputContractFingerprint: LEGAL.inputContractFingerprint,
      outputContractRef: LEGAL.outputContractRef,
      outputContractFingerprint: LEGAL.outputContractFingerprint,
      contractBundleRef: Object.freeze({
        kind: "frozen-resource-bundle" as const,
        id: "ct-pfp:contracts:orch",
        revision: 1,
      }),
      contractBundleReceiptDigest: digest("ct:pfp:contracts:orch"),
      preparedInputResourceReceiptCanonicalBytes: LEGAL.preparedInputResourceReceiptCanonicalBytes,
      inputValidationReceiptDigest: LEGAL.inputValidationReceiptDigest,
      modelResolutionRef: Object.freeze({
        kind: "model-resolution-receipt" as const,
        id: "mrr-orch",
        revision: 1,
      }),
      modelResolutionReceiptDigest: digest("model-bind"),
      promptBuilderDescriptorCanonicalBytes: LEGAL.promptBuilderDescriptorCanonicalBytes,
      operationDeadlineDigest: LEGAL.operationDeadlineDigest,
    });
    expect(assembled.status).toBe("ok");
    if (assembled.status !== "ok") return;
    expect(result.value).toMatchObject({
      outcome: "resume",
      stage: "ready",
      binding: {
        bindingDigest: assembled.value.bindingDigest,
        preparedFingerprint: assembled.value.preparedFingerprint,
      },
    });
    expect(harness.functionFreeze.counts().freeze).toBe(1);
    expect(harness.functionFreeze.counts().readBundle).toBe(1);
    expect(harness.contractFreeze.counts().freeze).toBe(1);
    expect(harness.inputs.counts().write).toBe(1);
    expect(harness.model.counts().resolve).toBe(1);
    const inspectAfterRestart = createProductFunctionPrepareInspect({
      operationInspect: harness.store.createService(),
    });
    const recovered = await inspectAfterRestart.inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: (result.value as { readonly operationRef: { readonly revision: number } }).operationRef.revision,
      }),
    });
    expect(recovered).toEqual(result.value);
    const again = await harness.api.resume({
      ...LEGAL,
      operationRef: (result.value as { readonly operationRef: unknown }).operationRef,
    });
    expect(again).toEqual(result);
    expect(harness.functionFreeze.counts().freeze).toBe(1);
    expect(harness.functionFreeze.counts().readBundle).toBe(1);
    expect(harness.contractFreeze.counts().freeze).toBe(1);
    expect(harness.inputs.counts().write).toBe(1);
    expect(harness.model.counts().resolve).toBe(1);
  });

  it("recover mismatch is RECONCILIATION_REQUIRED and does not fail", async () => {
    const store = createSharedStore();
    const operations = store.createService();
    const functionFreeze = createDurableFreeze("fn");
    await seedFunctionFrozen({
      operations,
      functionHost: functionFreeze.host,
    });
    const failingRecover = Object.freeze({
      freeze: functionFreeze.host.freeze,
      readBundle: async () => {
        throw Object.freeze({ code: "RESOURCE_NOT_FOUND" });
      },
    });
    const api = createProductFunctionPrepareBind({
      operation: operations,
      functionFreeze: failingRecover,
      contractFreeze: createDurableFreeze("ct").host,
      inputResourceWrite: createDurableInput().host,
      inputResourceRecover: createDurableInput().host,
      modelResolve: createModelHost().host,
      capabilityContextDigest: CONTEXT,
    });
    const result = await api.resume({
      ...LEGAL,
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 3,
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
    const inspectLive = createProductFunctionPrepareInspect({
      operationInspect: operations,
    });
    const inspected = await inspectLive.inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 3,
      }),
    });
    expect(inspected).toMatchObject({
      outcome: "resume",
      stage: "function_frozen",
    });
  });

  it("expired deadline fails without a second function freeze", async () => {
    const harness = createBindHarness();
    const expiredBegin = Object.freeze({
      ...BEGIN,
      operationTotalMs: 1,
    });
    const seeded = await seedFunctionFrozen({
      operations: harness.operations,
      functionHost: harness.functionFreeze.host,
      begin: expiredBegin,
    });
    expect(seeded).toMatchObject({
      outcome: "resume",
      stage: "function_frozen",
    });
    expect(harness.functionFreeze.counts().freeze).toBe(1);
    const result = await harness.api.resume({
      ...LEGAL,
      operationTotalMs: 1,
      operationRef: (seeded as { readonly operationRef: unknown }).operationRef,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_TIMEOUT",
        retry: "new_operation",
        recovery: "retry_as_new",
      },
    });
    expect(harness.functionFreeze.counts().freeze).toBe(1);
    expect(harness.contractFreeze.counts().freeze).toBe(0);
    expect(harness.inputs.counts().write).toBe(0);
    expect(harness.model.counts().resolve).toBe(0);
    const failed = await createProductFunctionPrepareInspect({
      operationInspect: harness.operations,
    }).inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 4,
      }),
    });
    expect(failed).toMatchObject({
      outcome: "failed",
      errorCode: "FUNCTION_TIMEOUT",
    });
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareBind");
    expect(SOURCE).toContain("finalizePreparationBindingAssembled");
    expect(SOURCE).toContain("createProductFunctionPrepareFinalizeBindingAssemble");
    expect(SOURCE).not.toContain("root.get(\"bindingDigest\")");
    expect(SOURCE).toContain("recoverFunction");
    expect(SOURCE).toContain("mapProductFunctionPrepareSourceErrorV1");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
