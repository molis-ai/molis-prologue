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
import { createProductFunctionRunFence } from "../../src/function/core/application/run-product-function-fence.js";
import { createProductFunctionRunPromptBuild } from "../../src/function/core/application/run-product-function-prompt-build.js";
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
  new URL("../../src/function/core/application/run-product-function-prompt-build.ts", import.meta.url),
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
  stageIdempotencyKey: "pfp:stage-function:008-build",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-build",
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
  stageIdempotencyKey: "pfp:stage-input:008-build",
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
  stageIdempotencyKey: "pfp:stage-model:008-build",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-build",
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
  idempotencyKey: "pfr:run:008-build",
});
const FENCE_FACT = Object.freeze({
  schemaVersion: 1 as const,
  builderDescriptor: Object.freeze({
    kind: "prompt_builder_v1" as const,
    key: "invoice-v1",
    version: "1",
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
const MESSAGES = Object.freeze([
  Object.freeze({
    role: "user" as const,
    parts: Object.freeze([
      Object.freeze({ kind: "text" as const, text: "hello" }),
    ]),
  }),
]);
const CONTEXT = Object.freeze({
  operationId: LEGAL_BEGIN.operationId,
});
const PROMPT = Object.freeze({
  expectedStage: "builder_invocation_fenced" as const,
  resourceRef: Object.freeze({ kind: "result-resource" as const, id: "pfpi-1", revision: 1 }),
  contentDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555" as const,
  messageIntentFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
  promptFactDigest: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
  stageIdempotencyKey: "pfp:prompt:008-build",
});

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-008-fence",
    runtimeInstanceId: "runtime-008-fence",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-008-fence",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  let buildCalls = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-008-fence",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-008-fence"),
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
          clockFingerprint: "clock-operation-008-fence",
        });
      },
    }),
  });
  const counted = Object.freeze({
    ...operations,
  });
  const builder = Object.freeze({
    build: (input: unknown) => {
      buildCalls += 1;
      void input;
      return Object.freeze({ messages: MESSAGES });
    },
  });
  return Object.freeze({
    begin: createProductFunctionRunBegin({ operation: counted }),
    fence: createProductFunctionRunFence({ operation: counted }),
    build: createProductFunctionRunPromptBuild({
      operation: counted,
      builder,
    }),
    anotherBuild: () => createProductFunctionRunPromptBuild({
      operation: counted,
      builder,
    }),
    operations: counted,
    buildCounts: () => buildCalls,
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

async function seedFenced(harness: ReturnType<typeof makeHarness>) {
  await seedReady(harness.operations);
  const begun = await harness.begin.begin(RUN);
  if (begun.status !== "ok") {
    throw new Error("expected begin ok");
  }
  const fenced = await harness.fence.fence({
    operationRef: begun.value.operationRef,
    expectedStage: "run_reserved",
    fact: FENCE_FACT,
    stageIdempotencyKey: "pfp:fence-builder:008-build",
  });
  if (fenced.status !== "ok") {
    throw new Error("expected fence ok");
  }
  return fenced.value;
}

describe("WO-ITEM-05-008-BUILD createProductFunctionRunPromptBuild", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero build", async () => {
    const harness = makeHarness();
    const result = await harness.build.invoke({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 9,
      }),
      expectedStage: "builder_invocation_fenced",
      context: CONTEXT,
      callback: true,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_NOT_EXECUTABLE",
        retry: "never",
        recovery: "refresh_ref",
      },
    });
    expect(harness.buildCounts()).toBe(0);
  });

  it("invokes builder once after fence and caches on the same factory", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const first = await harness.build.invoke({
      operationRef: fenced.operationRef,
      expectedStage: "builder_invocation_fenced",
      context: CONTEXT,
    });
    const second = await harness.build.invoke({
      operationRef: fenced.operationRef,
      expectedStage: "builder_invocation_fenced",
      context: CONTEXT,
    });
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(first.value).toEqual({
      schemaVersion: 1,
      messages: MESSAGES,
    });
    expect(second.value).toEqual(first.value);
    expect(harness.buildCounts()).toBe(1);
  });

  it.each(["sync", "promise"] as const)(
    "preserves build receiver, original payload and fulfilled value identity for %s delivery",
    async (delivery) => {
      const harness = makeHarness();
      const fenced = await seedFenced(harness);
      const marker = Object.freeze({ role: "user", content: "identity" });
      let receiver: unknown;
      let payload: unknown;
      let calls = 0;
      const builder = {
        build(this: unknown, input: unknown) {
          calls += 1;
          receiver = this;
          payload = input;
          const fulfilled = Object.freeze({ messages: Object.freeze([marker]) });
          return delivery === "sync" ? fulfilled : Promise.resolve(fulfilled);
        },
      };
      const result = await createProductFunctionRunPromptBuild({
        operation: harness.operations,
        builder,
      }).invoke(Object.freeze({
        operationRef: fenced.operationRef,
        expectedStage: "builder_invocation_fenced",
        context: CONTEXT,
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(calls).toBe(1);
      expect(receiver).toBe(builder);
      expect(payload).toBe(CONTEXT);
      expect(result.value.messages[0]).toBe(marker);
    },
  );

  it.each(["throw", "reject"] as const)("maps build %s through the existing coded error path", async (failure) => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    let calls = 0;
    const result = await createProductFunctionRunPromptBuild({
      operation: harness.operations,
      builder: {
        build() {
          calls += 1;
          const error = Object.freeze({ code: "FUNCTION_TIMEOUT" });
          if (failure === "throw") throw error;
          return Promise.reject(error);
        },
      },
    }).invoke(Object.freeze({
      operationRef: fenced.operationRef,
      expectedStage: "builder_invocation_fenced",
      context: CONTEXT,
    }));
    expect(calls).toBe(1);
    expect(result).toEqual({
      status: "error",
      error: { code: "FUNCTION_TIMEOUT", retry: "new_operation", recovery: "retry_as_new" },
    });
  });

  it.each(["throw", "reject"] as const)("maps uncoded build %s to reconciliation", async (failure) => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    let calls = 0;
    const result = await createProductFunctionRunPromptBuild({
      operation: harness.operations,
      builder: {
        build() {
          calls += 1;
          const error = Object.freeze({ reason: "opaque" });
          if (failure === "throw") throw error;
          return Promise.reject(error);
        },
      },
    }).invoke(Object.freeze({
      operationRef: fenced.operationRef,
      expectedStage: "builder_invocation_fenced",
      context: CONTEXT,
    }));
    expect(calls).toBe(1);
    expect(result).toEqual({
      status: "error",
      error: { code: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" },
    });
  });

  it("new factory without prompt is RECONCILIATION_REQUIRED with zero extra build", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const first = await harness.build.invoke({
      operationRef: fenced.operationRef,
      expectedStage: "builder_invocation_fenced",
      context: CONTEXT,
    });
    expect(first.status).toBe("ok");
    const next = harness.anotherBuild();
    const result = await next.invoke({
      operationRef: fenced.operationRef,
      expectedStage: "builder_invocation_fenced",
      context: CONTEXT,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      },
    });
    expect(harness.buildCounts()).toBe(1);
  });

  it("does not invoke builder after prompt_persisted", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    await harness.operations.recordProductFunctionPrompt({
      operationRef: fenced.operationRef,
      ...PROMPT,
    });
    const result = await harness.build.invoke({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 10,
      }),
      expectedStage: "builder_invocation_fenced",
      context: CONTEXT,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      },
    });
    expect(harness.buildCounts()).toBe(0);
    const inspected = await createProductFunctionPrepareInspect({
      operationInspect: harness.operations,
    }).inspectPreparation({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 10,
      }),
    });
    expect(inspected).toMatchObject({
      run: { stage: "prompt_persisted" },
    });
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionRunPromptBuild");
    expect(SOURCE).toContain("builder_invocation_fenced");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("promptBuilder(");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
