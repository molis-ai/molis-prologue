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
import { createProductFunctionRunPrompt } from "../../src/function/core/application/run-product-function-prompt.js";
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
  new URL("../../src/function/core/application/run-product-function-prompt.ts", import.meta.url),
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
  stageIdempotencyKey: "pfp:stage-function:008-prompt",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-prompt",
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
  stageIdempotencyKey: "pfp:stage-input:008-prompt",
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
  stageIdempotencyKey: "pfp:stage-model:008-prompt",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-prompt",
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
  idempotencyKey: "pfr:run:008-prompt",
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
const PROMPT = Object.freeze({
  expectedStage: "builder_invocation_fenced" as const,
  resourceRef: Object.freeze({ kind: "result-resource" as const, id: "pfpi-1", revision: 1 }),
  contentDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555" as const,
  messageIntentFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
  promptFactDigest: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
  stageIdempotencyKey: "pfp:prompt:008-prompt",
});

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-008-prompt",
    runtimeInstanceId: "runtime-008-prompt",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-008-prompt",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  let persistCalls = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-008-prompt",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-008-prompt"),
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
          clockFingerprint: "clock-operation-008-prompt",
        });
      },
    }),
  });
  const counted = Object.freeze({
    ...operations,
    recordProductFunctionPrompt: async (input: unknown) => {
      persistCalls += 1;
      return operations.recordProductFunctionPrompt(input as never);
    },
  });
  return Object.freeze({
    begin: createProductFunctionRunBegin({ operation: counted }),
    fence: createProductFunctionRunFence({ operation: counted }),
    persist: createProductFunctionRunPrompt({ operation: counted }),
    operations: counted,
    persistCounts: () => persistCalls,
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
    stageIdempotencyKey: "pfp:fence-builder:008-prompt",
  });
  if (fenced.status !== "ok") {
    throw new Error("expected fence ok");
  }
  return fenced.value;
}

type PromptRefSite = "caller-resource" | "record-operation" | "record-attempt" | "post-resource";

const PROMPT_PROBE_REFS = Object.freeze({
  operation: { kind: "operation", id: "operation-prompt-probe", revision: 2 },
  attempt: { kind: "attempt", id: "attempt-prompt-probe", revision: 1 },
  resource: { kind: "result-resource", id: "resource-prompt-probe", revision: 1 },
});

function hostilePromptRefs(kind: string): readonly Readonly<{ readonly label: string; readonly value: unknown }>[] {
  const symbol = { kind, id: "ref-1", revision: 1 } as Record<PropertyKey, unknown>;
  symbol[Symbol("extra")] = true;
  const accessor = { kind, revision: 1 } as Record<PropertyKey, unknown>;
  Object.defineProperty(accessor, "id", { enumerable: true, get: () => "ref-1" });
  const hidden = { kind, id: "ref-1" } as Record<PropertyKey, unknown>;
  Object.defineProperty(hidden, "revision", { enumerable: false, value: 1 });
  return [
    { label: "wrong-kind", value: { kind: "wrong", id: "ref-1", revision: 1 } },
    { label: "extra", value: { kind, id: "ref-1", revision: 1, extra: true } },
    { label: "symbol", value: symbol },
    { label: "accessor", value: accessor },
    { label: "hidden", value: hidden },
    { label: "empty-id", value: { kind, id: "", revision: 1 } },
    { label: "illegal-id", value: { kind, id: "bad id", revision: 1 } },
    { label: "overlong-id", value: { kind, id: "a".repeat(257), revision: 1 } },
    { label: "surrogate-id", value: { kind, id: "bad\ud800", revision: 1 } },
    { label: "bad-revision", value: { kind, id: "ref-1", revision: 0 } },
  ];
}

function makePromptProbe(site?: PromptRefSite, hostileRef?: unknown) {
  const counts = { record: 0, inspect: 0 };
  const expectedResource = site === "caller-resource" ? hostileRef : PROMPT_PROBE_REFS.resource;
  const postResource = site === "post-resource" ? hostileRef : PROMPT_PROBE_REFS.resource;
  const operation = {
    recordProductFunctionPrompt() {
      counts.record += 1;
      return {
        committedOperationRef: site === "record-operation" ? hostileRef : PROMPT_PROBE_REFS.operation,
        changedAttemptRef: site === "record-attempt" ? hostileRef : PROMPT_PROBE_REFS.attempt,
      };
    },
    async inspectProductFunctionPreparation() {
      counts.inspect += 1;
      return {
        run: {
          stage: "prompt_persisted",
          prompt: {
            expectedStage: "builder_invocation_fenced",
            resourceRef: postResource,
            contentDigest: PROMPT.contentDigest,
            messageIntentFingerprint: PROMPT.messageIntentFingerprint,
            promptFactDigest: PROMPT.promptFactDigest,
          },
        },
      };
    },
  };
  const input = Object.freeze({
    operationRef: PROMPT_PROBE_REFS.operation,
    ...PROMPT,
    resourceRef: expectedResource,
  });
  return { operation, input, counts };
}

describe("WO-ITEM-05-008-PROMPT createProductFunctionRunPrompt", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero persist", async () => {
    const harness = makeHarness();
    const result = await harness.persist.persist({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 9,
      }),
      ...PROMPT,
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
    expect(harness.persistCounts()).toBe(0);
  });

  it("persists after 008-FENCE and inspects prompt_persisted", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const result = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...PROMPT,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value).toMatchObject({
      schemaVersion: 1,
      stage: "prompt_persisted",
      prompt: {
        expectedStage: "builder_invocation_fenced",
        resourceRef: PROMPT.resourceRef,
        contentDigest: PROMPT.contentDigest,
        messageIntentFingerprint: PROMPT.messageIntentFingerprint,
        promptFactDigest: PROMPT.promptFactDigest,
      },
    });
    const inspected = await createProductFunctionPrepareInspect({
      operationInspect: harness.operations,
    }).inspectPreparation({
      operationRef: result.value.operationRef,
    });
    expect(inspected).toMatchObject({
      outcome: "resume",
      stage: "ready",
      run: {
        stage: "prompt_persisted",
        prompt: {
          resourceRef: PROMPT.resourceRef,
          contentDigest: PROMPT.contentDigest,
          messageIntentFingerprint: PROMPT.messageIntentFingerprint,
          promptFactDigest: PROMPT.promptFactDigest,
        },
      },
    });
    expect(harness.persistCounts()).toBe(1);
  });

  it.each(([
    ["caller-resource", "result-resource"],
    ["record-operation", "operation"],
    ["record-attempt", "attempt"],
    ["post-resource", "result-resource"],
  ] as const).flatMap(([site, kind]) => hostilePromptRefs(kind).map(({ label, value }) => [site, label, value] as const)))(
    "rejects hostile ExactRef at base prompt position %s (%s) with stable call counts",
    async (site, _label, hostileRef) => {
      const probe = makePromptProbe(site, hostileRef);
      const result = await createProductFunctionRunPrompt({ operation: probe.operation }).persist(probe.input);
      expect(result).toEqual(site === "caller-resource"
        ? { status: "error", error: { code: "FUNCTION_NOT_EXECUTABLE", retry: "never", recovery: "refresh_ref" } }
        : { status: "error", error: { code: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" } });
      expect(probe.counts).toEqual(site === "caller-resource"
        ? { record: 0, inspect: 0 }
        : site === "post-resource"
          ? { record: 1, inspect: 1 }
          : { record: 1, inspect: 0 });
    },
  );

  it("projects legal unfrozen record and prompt refs as fresh frozen refs", async () => {
    const probe = makePromptProbe();
    const result = await createProductFunctionRunPrompt({ operation: probe.operation }).persist(probe.input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.operationRef).not.toBe(PROMPT_PROBE_REFS.operation);
    expect(result.value.attemptRef).not.toBe(PROMPT_PROBE_REFS.attempt);
    expect(result.value.prompt.resourceRef).not.toBe(PROMPT_PROBE_REFS.resource);
    expect(Object.isFrozen(result.value.operationRef)).toBe(true);
    expect(Object.isFrozen(result.value.attemptRef)).toBe(true);
    expect(Object.isFrozen(result.value.prompt.resourceRef)).toBe(true);
  });

  it("replays the same prompt key as prompt_persisted", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const input = Object.freeze({
      operationRef: fenced.operationRef,
      ...PROMPT,
    });
    const first = await harness.persist.persist(input);
    const replayed = await harness.persist.persist(input);
    expect(first.status).toBe("ok");
    expect(replayed.status).toBe("ok");
    if (first.status !== "ok" || replayed.status !== "ok") return;
    expect(replayed.value).toEqual(first.value);
    expect(harness.persistCounts()).toBe(2);
  });

  it("not-fenced persist is RECONCILIATION_REQUIRED", async () => {
    const harness = makeHarness();
    await seedReady(harness.operations);
    const result = await harness.persist.persist({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 7,
      }),
      ...PROMPT,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      },
    });
    expect(harness.persistCounts()).toBe(1);
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionRunPrompt");
    expect(SOURCE).toContain("prompt_persisted");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("promptBuilder(");
    expect(SOURCE).toContain("sourceHex");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
