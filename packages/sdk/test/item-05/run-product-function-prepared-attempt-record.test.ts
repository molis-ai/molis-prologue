import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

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
import { createProductFunctionRunPreparedAttemptRecord } from "../../src/function/core/application/run-product-function-prepared-attempt-record.js";
import { createModelInputService } from "../../src/model/core/application/resolve-model-input.js";
import { classifyModelCallTimeoutsV1 } from "../../src/model/core/domain/timeouts.js";
import { compilePreparedAttemptModelCallIntentV1 } from "../../src/model/core/domain/prepared-attempt-model-call.js";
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
  new URL("../../src/function/core/application/run-product-function-prepared-attempt-record.ts", import.meta.url),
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
  stageIdempotencyKey: "pfp:stage-function:008-record",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-record",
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
  stageIdempotencyKey: "pfp:stage-input:008-record",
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
  stageIdempotencyKey: "pfp:stage-model:008-record",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-record",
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
  idempotencyKey: "pfr:run:008-record",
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
  writeIdempotencyKey: "pfr:prompt-write:008-record",
  stageIdempotencyKey: "pfp:prompt:008-record",
  structuredMode: Object.freeze({ kind: "none" as const }),
  connectMs: 1000,
  idleMs: 2000,
  totalMs: 30000,
  attemptIdempotencyKey: "pfp:attempt:008-record",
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
  let classifyCalls = 0;
  let compileCalls = 0;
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
    recoverPromptIntent: writer.recoverPromptIntent,
    readPromptIntent: writer.readPromptIntent,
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
  const timeouts = Object.freeze({
    classifyModelCallTimeouts: (input: unknown) => {
      classifyCalls += 1;
      return classifyModelCallTimeoutsV1(input);
    },
  });
  return Object.freeze({
    begin: createProductFunctionRunBegin({ operation: operations }),
    fence: createProductFunctionRunFence({ operation: operations }),
    persist: createProductFunctionRunPreparedAttemptRecord({
      operation: instrumentSessionPort(operations),
      resource: counted,
      intent,
      builder,
      modelInput,
      timeouts,
      attemptIntent: Object.freeze({
        compilePreparedAttemptModelCall: (input: unknown) => {
          compileCalls += 1;
          return compilePreparedAttemptModelCallIntentV1(input);
        },
      }),
    }),
    anotherPersist: () => createProductFunctionRunPreparedAttemptRecord({
      operation: operations,
      resource: counted,
      intent,
      builder,
      modelInput,
      timeouts,
      attemptIntent: Object.freeze({
        compilePreparedAttemptModelCall: (input: unknown) => {
          compileCalls += 1;
          return compilePreparedAttemptModelCallIntentV1(input);
        },
      }),
    }),
    parse: createProductFunctionRunPromptParse({
      operation: operations,
      resource: counted,
      intent,
    }),
    operations,
    writeCounts: () => writeCalls,
    resolveCounts: () => resolveCalls,
    bindCounts: () => bindCalls,
    buildCounts: () => buildCalls,
    classifyCounts: () => classifyCalls,
    compileCounts: () => compileCalls,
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
    stageIdempotencyKey: "pfp:fence-builder:008-record",
  });
  if (fenced.status !== "ok") {
    throw new Error("expected fence ok");
  }
  return fenced.value;
}

const REF_FAULT = vi.hoisted(() => ({
  active: false,
  site: 0,
  calls: 0,
  injected: 0,
  variant: "",
  capturedInput: undefined as unknown,
  capturedValue: undefined as unknown,
}));

function hostileRef(kind: string, variant: string): unknown {
  const otherKind = kind === "operation" ? "attempt" : "operation";
  const base = { kind, id: `${kind}-hostile`, revision: 1 };
  if (variant === "wrong-kind") return Object.freeze({ ...base, kind: otherKind });
  if (variant === "extra") return Object.freeze({ ...base, extra: true });
  if (variant === "symbol") {
    Object.defineProperty(base, Symbol("extra"), { enumerable: true, value: true });
    return Object.freeze(base);
  }
  if (variant === "accessor") return Object.freeze(Object.defineProperty(
    { kind, id: `${kind}-hostile` },
    "revision",
    { enumerable: true, get: () => { throw new Error("ref accessor must not run"); } },
  ));
  if (variant === "hidden") return Object.freeze(Object.defineProperty(
    { kind, id: `${kind}-hostile` },
    "revision",
    { enumerable: false, value: 1 },
  ));
  if (variant === "empty") return Object.freeze({ ...base, id: "" });
  if (variant === "illegal") return Object.freeze({ ...base, id: "illegal id" });
  if (variant === "overlong") return Object.freeze({ ...base, id: "r".repeat(257) });
  if (variant === "surrogate") return Object.freeze({ ...base, id: "ref-\ud800" });
  if (variant === "revision-zero") return Object.freeze({ ...base, revision: 0 });
  if (variant === "revision-fraction") return Object.freeze({ ...base, revision: 1.5 });
  throw new Error(`unknown ref variant ${variant}`);
}

vi.mock("../../src/kernel/core/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/kernel/core/index.js")>();
  return {
    ...actual,
    decodeExactRefV1(input: unknown, kind: string) {
      const immediateCaller = (new Error().stack ?? "").split("\n")[2] ?? "";
      const owner = immediateCaller
        .match(/src\/function\/core\/application\/run-product-function-prepared-attempt-([a-z]+)\.ts/)?.[1];
      const owned = REF_FAULT.active && owner === "record";
      if (!owned) return actual.decodeExactRefV1(input, kind);
      REF_FAULT.calls += 1;
      if (REF_FAULT.calls !== REF_FAULT.site) return actual.decodeExactRefV1(input, kind);
      if (REF_FAULT.variant === "capture") {
        const result = actual.decodeExactRefV1(input, kind);
        REF_FAULT.capturedInput = input;
        REF_FAULT.capturedValue = result.status === "ok" ? result.value : undefined;
        return result;
      }
      REF_FAULT.injected += 1;
      return actual.decodeExactRefV1(hostileRef(kind, REF_FAULT.variant), kind);
    },
  };
});

const HOSTILE_VARIANTS = Object.freeze([
  "wrong-kind", "extra", "symbol", "accessor", "hidden", "empty", "illegal", "overlong",
  "surrogate", "revision-zero", "revision-fraction",
] as const);
const REF_SITE_CASES = Object.freeze([1, 2, 3].flatMap((site) =>
  HOSTILE_VARIANTS.map((variant) => Object.freeze({ site, variant })),
));

const SESSION_PROBE = {
  active: false,
  mode: "fulfil" as "fulfil" | "coded-reject" | "uncoded-reject",
  count: 0,
  receiver: undefined as unknown,
  expectedReceiver: undefined as unknown,
  payload: undefined as unknown,
  promise: undefined as unknown,
  fulfilled: undefined as unknown,
};

function instrumentSessionPort<T extends object>(receiver: T): T {
  if (!SESSION_PROBE.active) return receiver;
  const method = "recordProductFunctionPreparedAttempt";
  const original = Object.getOwnPropertyDescriptor(receiver, method)?.value;
  if (typeof original !== "function") throw new Error(`missing Session method ${method}`);
  const wrapper = { ...receiver } as Record<string, unknown>;
  wrapper[method] = function (payload: unknown) {
    SESSION_PROBE.count += 1;
    SESSION_PROBE.receiver = this;
    SESSION_PROBE.payload = payload;
    if (SESSION_PROBE.mode === "coded-reject") return Promise.reject(Object.freeze({ code: "MODEL_RESOLUTION_FAILED" }));
    if (SESSION_PROBE.mode === "uncoded-reject") return Promise.reject(new Error("session reject"));
    const promise = Promise.resolve(Reflect.apply(original, receiver, [payload]));
    SESSION_PROBE.promise = promise;
    void promise.then((value) => { SESSION_PROBE.fulfilled = value; });
    return promise;
  };
  const frozen = Object.freeze(wrapper) as T;
  SESSION_PROBE.expectedReceiver = frozen;
  return frozen;
}

describe("WO-ITEM-05-008-RECORD createProductFunctionRunPreparedAttemptRecord", () => {
  it.each(["fulfil", "coded-reject", "uncoded-reject"] as const)("keeps Session Port parity: %s", async (mode) => {
    Object.assign(SESSION_PROBE, {
      active: true, mode, count: 0, receiver: undefined, expectedReceiver: undefined,
      payload: undefined, promise: undefined, fulfilled: undefined,
    });
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const result = await harness.persist.persist({ operationRef: fenced.operationRef, ...ASSEMBLE });
    const coded = { status: "error", error: { code: "MODEL_RESOLUTION_FAILED", retry: "new_operation", recovery: "refresh_ref" } };
    expect(result).toEqual(mode === "fulfil" ? expect.objectContaining({ status: "ok" }) : mode === "coded-reject" ? coded : {
      status: "error", error: { code: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" },
    });
    expect(SESSION_PROBE.count).toBe(1);
    expect(SESSION_PROBE.receiver).toBe(SESSION_PROBE.expectedReceiver);
    expect(Object.isFrozen(SESSION_PROBE.payload)).toBe(true);
    if (mode === "fulfil") {
      expect(SESSION_PROBE.promise).toBeInstanceOf(Promise);
      expect(SESSION_PROBE.fulfilled).toBeDefined();
    }
    SESSION_PROBE.active = false;
  });

  it.each(REF_SITE_CASES)("rejects hostile ref at site $site: $variant", async ({ site, variant }) => {
    REF_FAULT.active = true;
    REF_FAULT.site = site;
    REF_FAULT.calls = 0;
    REF_FAULT.injected = 0;
    REF_FAULT.variant = variant;
    const harness = makeHarness();
    let operationRef: unknown = {
      kind: "operation" as const,
      id: LEGAL_BEGIN.operationId,
      revision: 9,
    };
    if (site > 1) operationRef = (await seedFenced(harness)).operationRef;
    const result = await harness.persist.persist({ operationRef, ...ASSEMBLE });
    expect(result).toEqual(site === 1 ? {
      status: "error",
      error: {
        code: "FUNCTION_NOT_EXECUTABLE",
        retry: "never",
        recovery: "refresh_ref",
      },
    } : {
      status: "error",
      error: {
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      },
    });
    expect(REF_FAULT.calls).toBe(site === 2 ? 3 : site);
    expect(REF_FAULT.injected).toBe(1);
    expect(harness.buildCounts()).toBe(site === 1 ? 0 : 1);
    expect(harness.writeCounts()).toBe(site === 1 ? 0 : 1);
    expect(harness.compileCounts()).toBe(site === 1 ? 0 : 1);
    REF_FAULT.active = false;
  });

  it("canonicalizes a legal unfrozen caller ref to a fresh frozen value", async () => {
    REF_FAULT.active = true;
    REF_FAULT.site = 1;
    REF_FAULT.calls = 0;
    REF_FAULT.injected = 0;
    REF_FAULT.variant = "capture";
    const inputRef = { kind: "operation", id: LEGAL_BEGIN.operationId, revision: 9 };
    const harness = makeHarness();
    await harness.persist.persist({ operationRef: inputRef, ...ASSEMBLE });
    expect(REF_FAULT.capturedInput).toBe(inputRef);
    expect(REF_FAULT.capturedValue).not.toBe(inputRef);
    expect(Object.isFrozen(REF_FAULT.capturedValue)).toBe(true);
    REF_FAULT.active = false;
  });

  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero build and compile", async () => {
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
    expect(harness.compileCounts()).toBe(0);
  });

  it("records existing-attempt after ready persist", async () => {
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
    expect(packaged.value.operationRef.revision).toBe(11);
    expect(packaged.value.attemptRef.revision).toBe(10);
    expect(packaged.value.messages).toEqual(MESSAGES);
    expect(packaged.value.attempt).toEqual({
      schemaVersion: 1,
      disposition: "existing_attempt",
      newOperationCount: 0,
      newAttemptCount: 0,
    });
    expect(replayed.value.attempt).toEqual(packaged.value.attempt);
    expect(replayed.value.operationRef.revision).toBe(11);
    const inspected = await harness.operations.inspectProductFunctionPreparation({
      operationRef: packaged.value.operationRef,
    });
    expect(inspected).toMatchObject({
      outcome: "resume",
      stage: "ready",
      run: {
        stage: "prompt_persisted",
        attempt: {
          disposition: "existing_attempt",
          newOperationCount: 0,
          newAttemptCount: 0,
        },
      },
    });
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
    expect(harness.compileCounts()).toBe(1);
  });

  it("invalid timeouts keep the persisted prompt and do not dispatch", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const result = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
      totalMs: 1000,
      connectMs: 2000,
      idleMs: 2000,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "MODEL_RESOLUTION_FAILED",
        retry: "new_operation",
        recovery: "refresh_ref",
      },
    });
    expect(harness.buildCounts()).toBe(1);
    expect(harness.writeCounts()).toBe(1);
    expect(harness.compileCounts()).toBe(0);
    const parsed = await harness.parse.parse({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 10,
      }),
      sessionRef: LEGAL_BEGIN.sessionRef,
      attemptRef: fenced.attemptRef,
      expectedContentDigest: sha256Digest(COMPILED.value.canonicalBytes),
    });
    expect(parsed.status).toBe("ok");
    if (parsed.status !== "ok") return;
    expect(parsed.value.stage).toBe("prompt_persisted");
    expect(parsed.value.messages).toEqual(MESSAGES);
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
    expect(harness.compileCounts()).toBe(0);
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionRunPreparedAttemptRecord");
    expect(SOURCE).toContain("createProductFunctionRunPreparedAttemptReady");
    expect(SOURCE).toContain("recordProductFunctionPreparedAttempt");
    expect(SOURCE).toContain("existing_attempt");
    expect(SOURCE).toContain("prepare");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("promptBuilder(");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
