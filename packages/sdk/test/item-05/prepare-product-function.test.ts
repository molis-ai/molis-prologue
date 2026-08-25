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
import { createProductFunctionPrepare } from "../../src/function/core/application/prepare-product-function.js";
import { createProductFunctionPrepareInspect } from "../../src/function/core/application/prepare-inspect.js";
import { createOperationApplicationService } from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-product-function.ts", import.meta.url),
  "utf8",
);
const CONTEXT = sha256Digest(new TextEncoder().encode("capability-007-orch"));
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628" as const,
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
  functionRef: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 }),
  functionFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
  inputContractRef: Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 }),
  inputContractFingerprint: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
  outputContractRef: Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 }),
  outputContractFingerprint: "sha256:8888888888888888888888888888888888888888888888888888888888888888" as const,
  resourceId: "pfin-orch",
  sourceHex: "7b7d",
  canonicalJsonUtf8Bytes: 2,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  selection: Object.freeze({
    kind: "exact" as const,
    modelRef: Object.freeze({ kind: "model" as const, id: "mdl-1", revision: 1 }),
  }),
  requiredCapabilities: Object.freeze({ schemaVersion: 1 as const }),
  bindingDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const,
  preparedFingerprint: "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const,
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
          clockFingerprint: "clock-lease-orch",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-007-orch"),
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
    ownerSubjectId: "owner-007-orch",
    runtimeInstanceId: "runtime-007-orch",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-007-orch",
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
          clockFingerprint: "clock-operation-orch",
        });
      },
    }),
  });
  return Object.freeze({ createService });
}

function createFreezeHost(label: string) {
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
      const prior = bundles.get(payload.idempotencyKey);
      if (prior) return prior;
      const receipt = Object.freeze({
        replayed: false,
        bundleRef: Object.freeze({
          kind: "frozen-resource-bundle" as const,
          id: `${label}-${payload.idempotencyKey}`,
          revision: 1,
        }),
        resources: payload.resources,
        capabilityContextDigest: payload.capabilityContextDigest,
        receiptDigest: digest(`${label}:${payload.idempotencyKey}`),
      });
      bundles.set(payload.idempotencyKey, receipt);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    counts: () => Object.freeze({ freeze: freezeCalls }),
  });
}

function createInputHost() {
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
      };
      return Object.freeze({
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
        contentDigest: digest(`body:${payload.sourceHex}`),
      });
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
        receiptDigest: digest("model-orch"),
      });
    },
  });
  return Object.freeze({
    host,
    counts: () => Object.freeze({ resolve: resolveCalls }),
  });
}

function createPrepare(overrides?: Readonly<{ functionFreeze?: { freeze: (input: unknown) => Promise<unknown> } }>) {
  const store = createSharedStore();
  const operations = store.createService();
  const functionFreeze = overrides?.functionFreeze ?? createFreezeHost("fn").host;
  const contractFreeze = createFreezeHost("ct").host;
  const inputs = createInputHost();
  const model = createModelHost();
  const api = createProductFunctionPrepare({
    operation: operations,
    functionFreeze,
    contractFreeze,
    inputResourceWrite: inputs.host,
    modelResolve: model.host,
    capabilityContextDigest: CONTEXT,
  });
  return Object.freeze({ api, store, operations, inputs, model });
}

describe("WO-ITEM-05-007-ORCH createProductFunctionPrepare", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero writes", async () => {
    const harness = createPrepare();
    const result = await harness.api.prepare({
      ...LEGAL,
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
    expect(harness.inputs.counts().write).toBe(0);
    expect(harness.model.counts().resolve).toBe(0);
  });

  it("prepare reaches ready binding and survives Store restart", async () => {
    const harness = createPrepare();
    const result = await harness.api.prepare(LEGAL);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value).toMatchObject({
      outcome: "resume",
      stage: "ready",
      binding: {
        bindingDigest: LEGAL.bindingDigest,
        preparedFingerprint: LEGAL.preparedFingerprint,
      },
    });
    const inspectAfterRestart = createProductFunctionPrepareInspect({
      operationInspect: harness.store.createService(),
    });
    const recovered = await inspectAfterRestart.inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL.operationId,
        revision: (result.value as { readonly operationRef: { readonly revision: number } }).operationRef.revision,
      }),
    });
    expect(recovered).toEqual(result.value);
  });

  it("maps freeze REF_STALE before later stages", async () => {
    let freezeCalls = 0;
    const harness = createPrepare({
      functionFreeze: Object.freeze({
        freeze: async () => {
          freezeCalls += 1;
          throw Object.freeze({ code: "REF_STALE" });
        },
      }),
    });
    const result = await harness.api.prepare(LEGAL);
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_REVISION_UNAVAILABLE",
        retry: "never",
        recovery: "refresh_ref",
      },
    });
    expect(freezeCalls).toBe(1);
    expect(harness.inputs.counts().write).toBe(0);
    expect(harness.model.counts().resolve).toBe(0);
    const inspectAfterFail = createProductFunctionPrepareInspect({
      operationInspect: harness.operations,
    });
    const failed = await inspectAfterFail.inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL.operationId,
        revision: 3,
      }),
    });
    expect(failed).toMatchObject({
      outcome: "failed",
      errorCode: "FUNCTION_REVISION_UNAVAILABLE",
    });
    const inspectAfterRestart = createProductFunctionPrepareInspect({
      operationInspect: harness.store.createService(),
    });
    expect(await inspectAfterRestart.inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL.operationId,
        revision: 3,
      }),
    })).toEqual(failed);
  });

  it("unknown freeze code stays prepared and does not fail", async () => {
    const harness = createPrepare({
      functionFreeze: Object.freeze({
        freeze: async () => {
          throw Object.freeze({ code: "NOT_A_PORT_CODE" });
        },
      }),
    });
    const result = await harness.api.prepare(LEGAL);
    expect(result).toEqual({
      status: "error",
      error: {
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      },
    });
    const inspectLive = createProductFunctionPrepareInspect({
      operationInspect: harness.operations,
    });
    const inspected = await inspectLive.inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL.operationId,
        revision: 2,
      }),
    });
    expect(inspected).toMatchObject({
      outcome: "resume",
      stage: "operation_prepared",
    });
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionPrepare");
    expect(SOURCE).toContain("mapProductFunctionPrepareSourceErrorV1");
    expect(SOURCE).toContain("failPreparation");
    expect(SOURCE).toContain("digestProductFunctionPrepareFailureV1");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
