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
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createProductFunctionRunBegin } from "../../src/function/core/application/run-product-function-begin.js";
import { createProductFunctionRunFence } from "../../src/function/core/application/run-product-function-fence.js";
import { createProductFunctionRunPromptParse } from "../../src/function/core/application/run-product-function-prompt-parse.js";
import { createProductFunctionRunPromptPackage } from "../../src/function/core/application/run-product-function-prompt-package.js";
import { createModelInputService } from "../../src/model/core/application/resolve-model-input.js";
import {
  compileModelInputIntentV1,
  parseModelInputIntentV1,
} from "../../src/model/core/domain/model-input-intent.js";
import {
  createPromptIntentResourceWriter,
} from "../../src/session/core/index.js";
import {
  createOperationApplicationService,
  type BeginProductFunctionPreparationInput,
  type FinalizeProductFunctionPreparationBindingObjectInput,
  type RecordProductFunctionPreparationStageInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import type {
  PreparedAttemptBindingPort,
  ResultResourceSessionBindingPort,
} from "../../src/session/core/index.js";
import type {
  ResultResourceStageRef,
  ResultResourceStorePort,
  ResultResourceWriteInspection,
} from "../../src/session/core/index.js";
import {
  RESULT_RESOURCE_CHUNK_BYTES,
  computeResultResourceManifestDigest,
  validateResultResourcePublishedManifest,
  validateResultResourceRetentionControl,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetentionControlV1,
  type Sha256Digest,
} from "../../src/session/core/index.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const SOURCE = readFileSync(
  new URL("../../src/function/core/application/run-product-function-prompt-package.ts", import.meta.url),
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
  stageIdempotencyKey: "pfp:stage-function:008-package",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-package",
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
  stageIdempotencyKey: "pfp:stage-input:008-package",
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
  stageIdempotencyKey: "pfp:stage-model:008-package",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-package",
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
  idempotencyKey: "pfr:run:008-package",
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
const COMPILED = compileModelInputIntentV1({
  schemaVersion: 1,
  messages: MESSAGES,
});
if (COMPILED.status !== "ok") {
  throw new Error("expected 009-D compile");
}
const CONTEXT = Object.freeze({
  operationId: LEGAL_BEGIN.operationId,
});
const ASSEMBLE = Object.freeze({
  expectedStage: "builder_invocation_fenced" as const,
  sessionRef: LEGAL_BEGIN.sessionRef,
  resourceId: "pfprompt:c4edcfa52c3cf6ecaf695409a6c5e45c1140d21a83b97e0c149e3fc2b4b3b2b0",
  context: CONTEXT,
  promptFactDigest: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
  writeIdempotencyKey: "pfr:prompt-write:008-package",
  stageIdempotencyKey: "pfp:prompt:008-package",
});
const RESOURCE_OWNER = Object.freeze({
  appId: "prologue.prompt.write.008",
  ownerSubjectId: "owner-008-write",
}) satisfies OwnerScope;
const RESOURCE_CLOCK = Object.freeze({
  wallTimeMs: 1700000001000,
  monotonicMs: 1000,
  clockFingerprint: "clock-008-write-resource",
});
const RESOURCE_FENCE = sha256Digest(new TextEncoder().encode("prepare-attempt-fact"));

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function digestBytes(domain: string, index: number, bytes: Uint8Array): Sha256Digest {
  const prefix = new TextEncoder().encode(`${domain}\0`);
  const indexBytes = new Uint8Array(8);
  new DataView(indexBytes.buffer).setBigUint64(0, BigInt(index), false);
  const input = new Uint8Array(prefix.byteLength + indexBytes.byteLength + bytes.byteLength);
  input.set(prefix);
  input.set(indexBytes, prefix.byteLength);
  input.set(bytes, prefix.byteLength + indexBytes.byteLength);
  return sha256Digest(input);
}

function makeResourceStore() {
  const stages = new Map<string, { fingerprint: Sha256Digest; chunks: Uint8Array[] }>();
  const published = new Map<string, { manifest: ResultResourcePublishedManifestV1; bytes: Uint8Array }>();
  const controls = new Map<string, ResultResourceRetentionControlV1>();
  const commands = new Map<string, ResultResourceWriteInspection>();
  const store: ResultResourceStorePort = Object.freeze({
    async capabilities() {
      return Object.freeze({ schemaVersion: 1 as const, maxResourceBytes: 16777216, maxOpenStages: 8 });
    },
    async inspectWrite(input) {
      const retained = commands.get(input.idempotencyKey);
      if (retained && retained.kind !== "absent" && retained.commandFingerprint !== input.commandFingerprint) {
        throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT" });
      }
      return retained ?? Object.freeze({ kind: "absent" as const });
    },
    async beginStage(input) {
      const stageRef = `stage:${input.resourceId}` as ResultResourceStageRef;
      stages.set(stageRef, { fingerprint: input.commandFingerprint, chunks: [] });
      commands.set(input.idempotencyKey, Object.freeze({
        kind: "staging" as const,
        commandFingerprint: input.commandFingerprint,
        stageRef,
        nextChunkIndex: 0,
        durableBytes: 0,
        acceptedClock: RESOURCE_CLOCK,
      }));
      return Object.freeze({
        stageRef,
        nextChunkIndex: 0 as const,
        acceptedClock: RESOURCE_CLOCK,
        replayed: false,
      });
    },
    async appendChunk(input) {
      const stage = stages.get(input.stageRef);
      if (!stage) throw Object.freeze({ code: "STORAGE_UNAVAILABLE" });
      stage.chunks.push(new Uint8Array(input.bytes));
      return Object.freeze({
        chunkIndex: input.chunkIndex,
        chunkDigest: digestBytes("prologue.resource.chunk.v1", input.chunkIndex, input.bytes),
        durableBytes: stage.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0),
        replayed: false,
      });
    },
    async finalizeIndex(input) {
      const stage = stages.get(input.stageRef);
      if (!stage) throw Object.freeze({ code: "STORAGE_UNAVAILABLE" });
      const body = new Uint8Array(stage.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
      let offset = 0;
      for (const chunk of stage.chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return Object.freeze({
        chunkIndexRootDigest: sha256Digest(new TextEncoder().encode(`index:${stage.chunks.length}`)),
        contentDigest: sha256Digest(body),
        indexPageCount: 1,
        replayed: false,
      });
    },
    async publish(input) {
      const stage = stages.get(input.stageRef);
      const body = new Uint8Array((stage?.chunks ?? []).reduce((sum, chunk) => sum + chunk.byteLength, 0));
      let offset = 0;
      for (const chunk of stage?.chunks ?? []) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const manifestDigest = computeResultResourceManifestDigest(input.manifest);
      const manifest = validateResultResourcePublishedManifest(Object.freeze({
        ...input.manifest,
        manifestDigest,
      }));
      published.set(manifest.ref.id, { manifest, bytes: body });
      controls.set(manifest.ref.id, validateResultResourceRetentionControl(Object.freeze({
        schemaVersion: 1 as const,
        ref: manifest.ref,
        sessionRef: manifest.sessionRef,
        manifestDigest: manifest.manifestDigest,
        retentionRevision: 1,
        retention: manifest.retention,
        updatedAtMs: RESOURCE_CLOCK.wallTimeMs,
        state: "available" as const,
      })));
      commands.set(input.idempotencyKey, Object.freeze({
        kind: "published" as const,
        commandFingerprint: input.commandFingerprint,
        manifest,
        replayed: true as const,
      }));
      return Object.freeze({ manifest, replayed: false });
    },
    async getPublished(ref: ExactRef<"result-resource">) {
      return published.get(ref.id)?.manifest ?? null;
    },
    async getControl(ref: ExactRef<"result-resource">) {
      return controls.get(ref.id) ?? null;
    },
    async listPublished() {
      return Object.freeze({ manifests: Object.freeze([]), snapshotDigest: sha256Digest(new Uint8Array()) });
    },
    openVerifiedRead(request) {
      const stored = published.get(request.manifest.ref.id);
      const selected = stored
        ? stored.bytes.slice(request.offset, request.offset + request.length)
        : new Uint8Array(0);
      const chunks: Uint8Array[] = [];
      let cursor = 0;
      while (cursor < selected.byteLength) {
        const end = Math.min(selected.byteLength, cursor + RESULT_RESOURCE_CHUNK_BYTES);
        chunks.push(selected.slice(cursor, end));
        cursor = end;
      }
      let index = 0;
      let absolute = request.offset;
      const iterator = {
        async next() {
          const chunk = chunks[index];
          if (!chunk) return Object.freeze({ done: true as const });
          const current = index;
          index += 1;
          const start = absolute;
          absolute += chunk.byteLength;
          return Object.freeze({
            done: false as const,
            value: Object.freeze({
              chunkIndex: current,
              absoluteOffset: start,
              bytes: new Uint8Array(chunk),
              chunkDigest: digestBytes("prologue.resource.chunk.v1", current, chunk),
              chunkIndexRootDigest: request.manifest.chunkIndexRootDigest,
            }),
          });
        },
        async return() {
          index = chunks.length;
          return Object.freeze({ done: true as const });
        },
        [Symbol.asyncIterator]() {
          return iterator;
        },
      };
      return iterator;
    },
  });
  return store;
}

function sessionBindings(): ResultResourceSessionBindingPort {
  return Object.freeze({
    async bindForResource(input) {
      return Object.freeze({
        sessionRef: input.sessionRef,
        stateAtFence: "active" as const,
        resourceFenceDigest: sha256Digest(new TextEncoder().encode("session-fence")),
      });
    },
  });
}

function preparedBindings(): PreparedAttemptBindingPort {
  return Object.freeze({
    async bindPreparedAttempt(input) {
      return Object.freeze({
        attemptRef: input.attemptRef,
        operationRef: input.operationRef,
        sessionRef: input.sessionRef,
        preparationFenceDigest: RESOURCE_FENCE,
      });
    },
  });
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-008-write",
    runtimeInstanceId: "runtime-008-write",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-008-write",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  let writeCalls = 0;
  let resolveCalls = 0;
  let bindCalls = 0;
  let buildCalls = 0;
  let recoverCalls = 0;
  let readCalls = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-008-write",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-008-write"),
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
          clockFingerprint: "clock-operation-008-write",
        });
      },
    }),
  });
  const writer = createPromptIntentResourceWriter({
    store: makeResourceStore(),
    sessionBindings: sessionBindings(),
    preparedAttemptBindings: preparedBindings(),
    clock: { sampleClock: () => RESOURCE_CLOCK },
    ownerScope: RESOURCE_OWNER,
  });
  const counted = Object.freeze({
    writePromptIntent: async (input: unknown) => {
      writeCalls += 1;
      return writer.writePromptIntent(input as never);
    },
    recoverPromptIntent: async (input: unknown) => {
      recoverCalls += 1;
      return writer.recoverPromptIntent(input as never);
    },
    readPromptIntent: async (input: unknown) => {
      readCalls += 1;
      return writer.readPromptIntent(input as never);
    },
  });
  const builder = Object.freeze({
    build: (input: unknown) => {
      buildCalls += 1;
      void input;
      return Object.freeze({ messages: MESSAGES });
    },
  });
  const intent = Object.freeze({
    compileModelInputIntent: compileModelInputIntentV1,
    parseModelInputIntent: parseModelInputIntentV1,
  });
  const service = createModelInputService({
    resourceUse: Object.freeze({
      bindForUse: async (input: unknown) => {
        bindCalls += 1;
        void input;
        throw Object.freeze({ code: "RECONCILIATION_REQUIRED" });
      },
    }),
  });
  const modelInput = Object.freeze({
    resolve: async (input: unknown) => {
      resolveCalls += 1;
      return service.resolve(input as never);
    },
  });
  return Object.freeze({
    begin: createProductFunctionRunBegin({ operation: operations }),
    fence: createProductFunctionRunFence({ operation: operations }),
    persist: createProductFunctionRunPromptPackage({
      operation: operations,
      resource: counted,
      intent,
      builder,
      modelInput,
    }),
    anotherPersist: () => createProductFunctionRunPromptPackage({
      operation: operations,
      resource: counted,
      intent,
      builder,
      modelInput,
    }),
    parse: createProductFunctionRunPromptParse({
      operation: operations,
      resource: counted,
      intent,
    }),
    operations,
    resource: counted,
    intent,
    builder,
    modelInput,
    writeCounts: () => writeCalls,
    resolveCounts: () => resolveCalls,
    bindCounts: () => bindCalls,
    buildCounts: () => buildCalls,
    recoverCounts: () => recoverCalls,
    readCounts: () => readCalls,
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
    stageIdempotencyKey: "pfp:fence-builder:008-package",
  });
  if (fenced.status !== "ok") {
    throw new Error("expected fence ok");
  }
  return fenced.value;
}

function hostilePackageRefs(
  kind: string,
  validId = "ref-1",
): readonly Readonly<{ readonly label: string; readonly value: unknown }>[] {
  const symbol = { kind, id: validId, revision: 1 } as Record<PropertyKey, unknown>;
  symbol[Symbol("extra")] = true;
  const accessor = { kind, revision: 1 } as Record<PropertyKey, unknown>;
  Object.defineProperty(accessor, "id", { enumerable: true, get: () => validId });
  const hidden = { kind, id: validId } as Record<PropertyKey, unknown>;
  Object.defineProperty(hidden, "revision", { enumerable: false, value: 1 });
  return [
    { label: "wrong-kind", value: { kind: "wrong", id: validId, revision: 1 } },
    { label: "extra", value: { kind, id: validId, revision: 1, extra: true } },
    { label: "symbol", value: symbol },
    { label: "accessor", value: accessor },
    { label: "hidden", value: hidden },
    { label: "empty-id", value: { kind, id: "", revision: 1 } },
    { label: "illegal-id", value: { kind, id: "bad id", revision: 1 } },
    { label: "overlong-id", value: { kind, id: "a".repeat(257), revision: 1 } },
    { label: "surrogate-id", value: { kind, id: "bad\ud800", revision: 1 } },
    { label: "bad-revision", value: { kind, id: validId, revision: 0 } },
  ];
}

describe("WO-ITEM-05-008-PACKAGE createProductFunctionRunPromptPackage", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero build", async () => {
    const harness = makeHarness();
    const result = await harness.persist.persist({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 9,
      }),
      ...ASSEMBLE,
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
    expect(harness.writeCounts()).toBe(0);
    expect(harness.resolveCounts()).toBe(0);
  });

  it.each(hostilePackageRefs("operation"))(
    "rejects hostile caller operation $label before inspect and assemble",
    async ({ value: operationRef }) => {
    const harness = makeHarness();
    let inspectCalls = 0;
    const operation = {
      ...harness.operations,
      inspectProductFunctionPreparation(input: unknown) {
        inspectCalls += 1;
        return harness.operations.inspectProductFunctionPreparation(input as never);
      },
    };
    const persist = createProductFunctionRunPromptPackage({
      operation,
      resource: harness.resource,
      intent: harness.intent,
      builder: harness.builder,
      modelInput: harness.modelInput,
    });
    const result = await persist.persist({ operationRef, ...ASSEMBLE });
    expect(result).toEqual({
      status: "error",
      error: { code: "FUNCTION_NOT_EXECUTABLE", retry: "never", recovery: "refresh_ref" },
    });
    expect(inspectCalls).toBe(0);
    expect(harness.buildCounts()).toBe(0);
    expect(harness.writeCounts()).toBe(0);
    expect(harness.resolveCounts()).toBe(0);
  });

  it("preserves assemble error priority over a hostile inspected attempt", async () => {
    const attemptRef = { kind: "wrong", id: "ref-1", revision: 1 };
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    let inspectCalls = 0;
    const operation = Object.freeze({
      ...harness.operations,
      inspectProductFunctionPreparation(input: unknown) {
        inspectCalls += 1;
        if (inspectCalls === 1) {
          return Promise.resolve(Object.freeze({
            run: Object.freeze({ stage: "builder_invocation_fenced" }),
            attemptRef,
          }));
        }
        return harness.operations.inspectProductFunctionPreparation(input as never);
      },
    });
    const expected = Object.freeze({ code: "FUNCTION_TIMEOUT" });
    const persist = createProductFunctionRunPromptPackage({
      operation,
      resource: harness.resource,
      intent: harness.intent,
      builder: { build: () => { throw expected; } },
      modelInput: harness.modelInput,
    });
    expect(await persist.persist({ operationRef: fenced.operationRef, ...ASSEMBLE })).toEqual({
      status: "error",
      error: { code: "FUNCTION_TIMEOUT", retry: "new_operation", recovery: "retry_as_new" },
    });
    expect(inspectCalls).toBe(2);
    expect(harness.writeCounts()).toBe(0);
    expect(harness.resolveCounts()).toBe(0);
  });

  it.each(hostilePackageRefs("attempt", LEGAL_BEGIN.attemptId))(
    "reconciles after assemble succeeds for hostile inspected attempt $label",
    async ({ value: attemptRef }) => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    let inspectCalls = 0;
    const operation = Object.freeze({
      ...harness.operations,
      inspectProductFunctionPreparation(input: unknown) {
        inspectCalls += 1;
        if (inspectCalls === 1) {
          return Promise.resolve(Object.freeze({
            run: Object.freeze({ stage: "builder_invocation_fenced" }),
            attemptRef,
          }));
        }
        return harness.operations.inspectProductFunctionPreparation(input as never);
      },
    });
    const phaseCalls = { receipt: 0, fact: 0 };
    let afterResolveRecovery = 0;
    const resource = Object.freeze({
      ...harness.resource,
      recoverPromptIntent(input: unknown) {
        if (harness.resolveCounts() > 0) {
          afterResolveRecovery += 1;
          if (afterResolveRecovery === 1) phaseCalls.receipt += 1;
          if (afterResolveRecovery === 2) phaseCalls.fact += 1;
        }
        return harness.resource.recoverPromptIntent(input as never);
      },
    });
    const persist = createProductFunctionRunPromptPackage({
      operation,
      resource,
      intent: harness.intent,
      builder: harness.builder,
      modelInput: harness.modelInput,
    });
    expect(await persist.persist({ operationRef: fenced.operationRef, ...ASSEMBLE })).toEqual({
      status: "error",
      error: { code: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" },
    });
    expect({
      inspect: inspectCalls,
      build: harness.buildCounts(),
      write: harness.writeCounts(),
      resolve: harness.resolveCounts(),
      receipt: phaseCalls.receipt,
      fact: phaseCalls.fact,
      recover: harness.recoverCounts(),
      read: harness.readCounts(),
    }).toEqual({
      inspect: 4,
      build: 1,
      write: 1,
      resolve: 0,
      receipt: 0,
      fact: 0,
      recover: 0,
      read: 0,
    });
    expect(harness.bindCounts()).toBe(0);
  });

  it("packages after fence and PARSE reads the same messages", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const packaged = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    const replayed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(packaged.status).toBe("ok");
    expect(replayed.status).toBe("ok");
    if (packaged.status !== "ok" || replayed.status !== "ok") return;
    expect(packaged.value.stage).toBe("prompt_persisted");
    expect(packaged.value.messages).toEqual(MESSAGES);
    expect(packaged.value.resolved.messages).toEqual(MESSAGES);
    expect(packaged.value.receiptDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(packaged.value.promptFactDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(packaged.value.promptFactDigest).not.toBe(ASSEMBLE.promptFactDigest);
    expect(replayed.value.receiptDigest).toBe(packaged.value.receiptDigest);
    expect(replayed.value.promptFactDigest).toBe(packaged.value.promptFactDigest);
    const parsed = await harness.parse.parse({
      operationRef: packaged.value.operationRef,
      sessionRef: LEGAL_BEGIN.sessionRef,
      attemptRef: fenced.attemptRef,
      expectedContentDigest: packaged.value.contentDigest,
    });
    expect(parsed.status).toBe("ok");
    if (parsed.status !== "ok") return;
    expect(parsed.value.messages).toEqual(MESSAGES);
    expect(harness.buildCounts()).toBe(1);
    expect(harness.writeCounts()).toBe(1);
    expect(harness.bindCounts()).toBe(0);
  });

  it("accepts legal unfrozen caller/inspected refs and returns fresh frozen projections", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const operationRef = { ...fenced.operationRef };
    const inspected = await harness.operations.inspectProductFunctionPreparation({ operationRef: fenced.operationRef });
    const attemptRef = { ...inspected.attemptRef };
    let inspectCalls = 0;
    const operation = {
      ...harness.operations,
      inspectProductFunctionPreparation(input: unknown) {
        inspectCalls += 1;
        if (inspectCalls === 1) {
          return Promise.resolve({ ...inspected, attemptRef, run: { ...inspected.run } });
        }
        return harness.operations.inspectProductFunctionPreparation(input as never);
      },
    };
    const result = await createProductFunctionRunPromptPackage({
      operation,
      resource: harness.resource,
      intent: harness.intent,
      builder: harness.builder,
      modelInput: harness.modelInput,
    }).persist(Object.freeze({ operationRef, ...ASSEMBLE }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.operationRef).not.toBe(operationRef);
    expect(result.value.attemptRef).not.toBe(attemptRef);
    expect(Object.isFrozen(result.value.operationRef)).toBe(true);
    expect(Object.isFrozen(result.value.attemptRef)).toBe(true);
    expect(inspectCalls).toBeGreaterThan(1);
  });

  it("new factory without a second build is RECONCILIATION_REQUIRED", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const first = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    const next = harness.anotherPersist();
    const result = await next.persist({
      operationRef: first.value.operationRef,
      ...ASSEMBLE,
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
    expect(harness.writeCounts()).toBe(1);
  });

  it("not-fenced persist is RECONCILIATION_REQUIRED with zero build", async () => {
    const harness = makeHarness();
    await seedReady(harness.operations);
    const result = await harness.persist.persist({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 7,
      }),
      ...ASSEMBLE,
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
    expect(harness.writeCounts()).toBe(0);
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionRunPromptPackage");
    expect(SOURCE).toContain("createProductFunctionRunPromptAssemble");
    expect(SOURCE).toContain("createProductFunctionRunPromptResolve");
    expect(SOURCE).toContain("createProductFunctionRunPromptReceipt");
    expect(SOURCE).toContain("createProductFunctionRunPromptFact");
    expect(SOURCE).toContain("prompt_persisted");
    expect(SOURCE).toContain("sourceHex");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("promptBuilder(");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
