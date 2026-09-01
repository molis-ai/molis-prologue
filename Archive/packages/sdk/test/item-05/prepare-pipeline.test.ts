import { createHash } from "node:crypto";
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

const CONTEXT = sha256Digest(new TextEncoder().encode("capability-prepare-pipeline"));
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
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;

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
          clockFingerprint: "clock-lease-pipeline",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-prepare-pipeline"),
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
    ownerSubjectId: "owner-prepare-pipeline",
    runtimeInstanceId: "runtime-prepare-pipeline",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-prepare-pipeline",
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
          clockFingerprint: "clock-operation-pipeline",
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
  const host = Object.freeze({
    writePreparedInput: async (input: unknown) => {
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
  return host;
}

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

describe("ITEM-05 prepare parent pipeline", () => {
  it("begin → stage → Store/CAS → freeze persist → binding → recovery", async () => {
    const store = createSharedStore();
    const operations = store.createService();
    const functionFreeze = createDurableFreeze("fn");
    const contractFreeze = createDurableFreeze("ct");
    const inputs = createDurableInput();
    const persist = createProductFunctionPrepareBindPersist({
      operation: operations,
      functionFreeze: functionFreeze.host,
      contractFreeze: contractFreeze.host,
      inputResourceWrite: inputs,
      inputResourceRecover: inputs,
      modelResolve: Object.freeze({
        resolve: async (input: unknown) => {
          const payload = input as {
            readonly operationRef: unknown;
            readonly schemaVersion: number;
          };
          return Object.freeze({
            schemaVersion: payload.schemaVersion,
            operationRef: payload.operationRef,
            receiptDigest: digest("model-pipeline"),
          });
        },
      }),
      capabilityContextDigest: CONTEXT,
    });
    const begin = createProductFunctionPrepareBegin({ operationBegin: operations });
    const recordStage = createProductFunctionPrepareRecordStage({
      operationRecordStage: operations,
    });
    const freezeFunction = createProductFunctionPrepareFunctionFreeze({
      functionFreeze: functionFreeze.host,
      capabilityContextDigest: CONTEXT,
    });
    const begun = await begin.beginPreparation(BEGIN);
    expect(begun).toMatchObject({ disposition: "applied" });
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
      idempotencyKey: "pfp:function:pipeline",
    });
    const afterFunction = await recordStage.recordStage({
      operationRef,
      attemptRef,
      currentStage: "operation_prepared",
      nextStage: "function_frozen",
      fact: Object.freeze({
        kind: "function_bundle",
        ref: (functionReceipt as { readonly bundleRef: unknown }).bundleRef,
        receiptDigest: (functionReceipt as { readonly receiptDigest: `sha256:${string}` }).receiptDigest,
      }),
      stageIdempotencyKey: "pfp:stage-function:pipeline",
    });
    expect(afterFunction).toMatchObject({ disposition: "applied" });
    const live = await createProductFunctionPrepareInspect({
      operationInspect: operations,
    }).inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: BEGIN.operationId,
        revision: 3,
      }),
    });
    const ready = await persist.persist(persistInput({
      operationRef: (live as { readonly operationRef: unknown }).operationRef,
      sessionRef: BEGIN.sessionRef,
      attemptRef: (live as { readonly attemptRef: unknown }).attemptRef,
    }));
    expect(ready.status).toBe("ok");
    if (ready.status !== "ok") return;
    expect(ready.value).toMatchObject({
      outcome: "resume",
      stage: "ready",
    });
    expect((ready.value as { readonly binding?: { readonly object?: unknown } }).binding?.object)
      .toMatchObject({ bindingKind: "product_function_v1" });
    expect(functionFreeze.counts().freeze).toBe(1);
    const handle = await createProductFunctionPrepareOutcome({
      operation: store.createService(),
    }).project({
      operationRef: (ready.value as { readonly operationRef: unknown }).operationRef,
    });
    expect(handle.status).toBe("ok");
    if (handle.status !== "ok") return;
    expect(handle.value).not.toHaveProperty("bindingKind");
    expect(handle.value.functionRef).toEqual(LEGAL.functionRef);
    expect(handle.value.sessionRef).toEqual(BEGIN.sessionRef);
    const again = await createProductFunctionPrepareOutcome({
      operation: store.createService(),
    }).project({
      operationRef: (ready.value as { readonly operationRef: unknown }).operationRef,
    });
    expect(again).toEqual(handle);
    expect(functionFreeze.counts().freeze).toBe(1);
    expect(contractFreeze.counts().freeze).toBe(1);
  });
});
