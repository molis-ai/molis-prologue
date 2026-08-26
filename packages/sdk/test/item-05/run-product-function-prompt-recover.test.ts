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
import { createProductFunctionRunPromptWrite } from "../../src/function/core/application/run-product-function-prompt-write.js";
import { createProductFunctionRunPromptRecover } from "../../src/function/core/application/run-product-function-prompt-recover.js";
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
  new URL("../../src/function/core/application/run-product-function-prompt-recover.ts", import.meta.url),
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
  stageIdempotencyKey: "pfp:stage-function:008-recover",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-recover",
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
  stageIdempotencyKey: "pfp:stage-input:008-recover",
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
  stageIdempotencyKey: "pfp:stage-model:008-recover",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-recover",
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
  idempotencyKey: "pfr:run:008-recover",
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
const WRITE = Object.freeze({
  expectedStage: "builder_invocation_fenced" as const,
  sessionRef: LEGAL_BEGIN.sessionRef,
  resourceId: "pfprompt:c4edcfa52c3cf6ecaf695409a6c5e45c1140d21a83b97e0c149e3fc2b4b3b2b0",
  sourceHex: "7b7d",
  canonicalUtf8Bytes: 2,
  messageIntentFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
  promptFactDigest: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
  writeIdempotencyKey: "pfr:prompt-write:008-recover",
  stageIdempotencyKey: "pfp:prompt:008-recover",
});
const CONTENT = "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a" as const;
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
    recoverPromptIntent: writer.recoverPromptIntent,
    readPromptIntent: async (input: unknown) => {
      readCalls += 1;
      return writer.readPromptIntent(input as never);
    },
  });
  return Object.freeze({
    begin: createProductFunctionRunBegin({ operation: operations }),
    fence: createProductFunctionRunFence({ operation: operations }),
    persist: createProductFunctionRunPromptWrite({
      operation: operations,
      resource: counted,
    }),
    recover: createProductFunctionRunPromptRecover({
      operation: operations,
      resource: counted,
    }),
    operations,
    writer: counted,
    writeCounts: () => writeCalls,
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
    stageIdempotencyKey: "pfp:fence-builder:008-recover",
  });
  if (fenced.status !== "ok") {
    throw new Error("expected fence ok");
  }
  return fenced.value;
}

type RecoverProbeMode = "sync" | "promise" | "throw" | "reject";
type RecoverRefSite = "inspected-operation" | "inspected-attempt" | "caller-attempt" | "prompt-resource";

const RECOVER_PROBE_REFS = Object.freeze({
  operation: { kind: "operation", id: "operation-recover-probe", revision: 2 },
  attempt: { kind: "attempt", id: "attempt-recover-probe", revision: 1 },
  resource: { kind: "result-resource", id: "resource-recover-probe", revision: 1 },
  session: { kind: "session", id: "session-recover-probe", revision: 1 },
});
const RECOVER_PROBE_BYTES = new Uint8Array([123, 125]);

function hostileRecoverRefs(kind: string): readonly Readonly<{ readonly label: string; readonly value: unknown }>[] {
  const symbol = { kind, id: "ref-1", revision: 1 } as Record<PropertyKey, unknown>;
  symbol[Symbol("extra")] = true;
  const accessor = { kind, revision: 1 } as Record<PropertyKey, unknown>;
  Object.defineProperty(accessor, "id", { enumerable: true, get: () => "ref-1" });
  const hidden = { kind, id: "ref-1" } as Record<PropertyKey, unknown>;
  Object.defineProperty(hidden, "revision", { enumerable: false, value: 1 });
  return Object.freeze([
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
  ]);
}

function makeRecoverProbe(options: Readonly<{
  readonly recoverMode?: RecoverProbeMode;
  readonly readMode?: RecoverProbeMode;
  readonly hostileSite?: RecoverRefSite;
  readonly hostileRef?: unknown;
  readonly uncodedError?: boolean;
}> = {}) {
  const counts = { inspect: 0, recover: 0, read: 0 };
  const payloads: { recover?: unknown; read?: unknown } = {};
  const receivers: { recover?: unknown; read?: unknown } = {};
  const operation = {
    async inspectProductFunctionPreparation() {
      counts.inspect += 1;
      return {
        operationRef: options.hostileSite === "inspected-operation" ? options.hostileRef : RECOVER_PROBE_REFS.operation,
        attemptRef: options.hostileSite === "inspected-attempt" ? options.hostileRef : RECOVER_PROBE_REFS.attempt,
        run: {
          stage: "prompt_persisted",
          prompt: {
            expectedStage: "builder_invocation_fenced",
            resourceRef: options.hostileSite === "prompt-resource" ? options.hostileRef : RECOVER_PROBE_REFS.resource,
            contentDigest: CONTENT,
            messageIntentFingerprint: WRITE.messageIntentFingerprint,
            promptFactDigest: WRITE.promptFactDigest,
          },
        },
      };
    },
  };
  const recoveredValue = Object.freeze({ recovered: true });
  const resource = {
    recoverPromptIntent(this: unknown, input: unknown) {
      counts.recover += 1;
      receivers.recover = this;
      payloads.recover = input;
      const mode = options.recoverMode ?? "sync";
      const error = options.uncodedError
        ? Object.freeze({ reason: "opaque" })
        : Object.freeze({ code: "FUNCTION_TIMEOUT" });
      if (mode === "throw") throw error;
      if (mode === "reject") return Promise.reject(error);
      return mode === "promise" ? Promise.resolve(recoveredValue) : recoveredValue;
    },
    readPromptIntent(this: unknown, input: unknown) {
      counts.read += 1;
      receivers.read = this;
      payloads.read = input;
      const mode = options.readMode ?? "sync";
      const error = options.uncodedError
        ? Object.freeze({ reason: "opaque" })
        : Object.freeze({ code: "FUNCTION_TIMEOUT" });
      if (mode === "throw") throw error;
      if (mode === "reject") return Promise.reject(error);
      return mode === "promise" ? Promise.resolve(RECOVER_PROBE_BYTES) : RECOVER_PROBE_BYTES;
    },
  };
  const input = Object.freeze({
    operationRef: RECOVER_PROBE_REFS.operation,
    sessionRef: RECOVER_PROBE_REFS.session,
    attemptRef: options.hostileSite === "caller-attempt" ? options.hostileRef : RECOVER_PROBE_REFS.attempt,
    expectedContentDigest: CONTENT,
  });
  return { operation, resource, input, counts, payloads, receivers, recoveredValue };
}

describe("WO-ITEM-05-008-RECOVER createProductFunctionRunPromptRecover", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero read", async () => {
    const harness = makeHarness();
    const result = await harness.recover.recover({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 10,
      }),
      sessionRef: LEGAL_BEGIN.sessionRef,
      attemptRef: Object.freeze({
        kind: "attempt" as const,
        id: LEGAL_BEGIN.attemptId,
        revision: 8,
      }),
      expectedContentDigest: CONTENT,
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
    expect(harness.readCounts()).toBe(0);
  });

  it("recovers the same bytes after 008-WRITE", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const written = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...WRITE,
    });
    expect(written.status).toBe("ok");
    if (written.status !== "ok") return;
    const result = await harness.recover.recover({
      operationRef: written.value.operationRef,
      sessionRef: LEGAL_BEGIN.sessionRef,
      attemptRef: fenced.attemptRef,
      expectedContentDigest: CONTENT,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.stage).toBe("prompt_persisted");
    expect(result.value.prompt.contentDigest).toBe(CONTENT);
    expect(Array.from(result.value.bytes)).toEqual([123, 125]);
    expect(harness.readCounts()).toBe(1);
  });

  it.each([
    ["recoverPromptIntent", "sync"],
    ["recoverPromptIntent", "promise"],
    ["readPromptIntent", "sync"],
    ["readPromptIntent", "promise"],
  ] as const)("preserves %s receiver, shared payload, count and fulfilment for %s delivery", async (method, mode) => {
    const probe = makeRecoverProbe({
      recoverMode: method === "recoverPromptIntent" ? mode : "sync",
      readMode: method === "readPromptIntent" ? mode : "sync",
    });
    const result = await createProductFunctionRunPromptRecover({
      operation: probe.operation,
      resource: probe.resource,
    }).recover(probe.input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(probe.counts).toEqual({ inspect: 1, recover: 1, read: 1 });
    expect(probe.receivers.recover).toBe(probe.resource);
    expect(probe.receivers.read).toBe(probe.resource);
    expect(probe.payloads.read).toBe(probe.payloads.recover);
    expect(Object.isFrozen(probe.payloads.read)).toBe(true);
    expect(result.value.bytes).toBe(RECOVER_PROBE_BYTES);
    expect(result.value.operationRef).not.toBe(RECOVER_PROBE_REFS.operation);
    expect(result.value.attemptRef).not.toBe(RECOVER_PROBE_REFS.attempt);
    expect(result.value.prompt.resourceRef).not.toBe(RECOVER_PROBE_REFS.resource);
    expect(Object.isFrozen(result.value.operationRef)).toBe(true);
    expect(Object.isFrozen(result.value.attemptRef)).toBe(true);
    expect(Object.isFrozen(result.value.prompt.resourceRef)).toBe(true);
  });

  it.each([
    ["recoverPromptIntent", "throw"],
    ["recoverPromptIntent", "reject"],
    ["readPromptIntent", "throw"],
    ["readPromptIntent", "reject"],
  ] as const)("maps %s %s and freezes later call counts", async (method, mode) => {
    const probe = makeRecoverProbe({
      recoverMode: method === "recoverPromptIntent" ? mode : "sync",
      readMode: method === "readPromptIntent" ? mode : "sync",
    });
    const result = await createProductFunctionRunPromptRecover({
      operation: probe.operation,
      resource: probe.resource,
    }).recover(probe.input);
    expect(result).toEqual({
      status: "error",
      error: { code: "FUNCTION_TIMEOUT", retry: "new_operation", recovery: "retry_as_new" },
    });
    expect(probe.counts).toEqual(method === "recoverPromptIntent"
      ? { inspect: 1, recover: 1, read: 0 }
      : { inspect: 1, recover: 1, read: 1 });
  });

  it.each([
    ["recoverPromptIntent", "throw"],
    ["recoverPromptIntent", "reject"],
    ["readPromptIntent", "throw"],
    ["readPromptIntent", "reject"],
  ] as const)("maps uncoded %s %s to reconciliation and freezes later call counts", async (method, mode) => {
    const probe = makeRecoverProbe({
      recoverMode: method === "recoverPromptIntent" ? mode : "sync",
      readMode: method === "readPromptIntent" ? mode : "sync",
      uncodedError: true,
    });
    const result = await createProductFunctionRunPromptRecover({
      operation: probe.operation,
      resource: probe.resource,
    }).recover(probe.input);
    expect(result).toEqual({
      status: "error",
      error: { code: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" },
    });
    expect(probe.counts).toEqual(method === "recoverPromptIntent"
      ? { inspect: 1, recover: 1, read: 0 }
      : { inspect: 1, recover: 1, read: 1 });
  });

  it.each(([
    ["inspected-operation", "operation"],
    ["inspected-attempt", "attempt"],
    ["caller-attempt", "attempt"],
    ["prompt-resource", "result-resource"],
  ] as const).flatMap(([site, kind]) => hostileRecoverRefs(kind).map(({ label, value }) => [site, label, value] as const)))(
    "rejects hostile ExactRef at recover site %s (%s) before resource I/O",
    async (site, _label, hostileRef) => {
      const probe = makeRecoverProbe({ hostileSite: site, hostileRef });
      const result = await createProductFunctionRunPromptRecover({
        operation: probe.operation,
        resource: probe.resource,
      }).recover(probe.input);
      expect(result).toEqual({
        status: "error",
        error: { code: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" },
      });
      expect(probe.counts).toEqual({ inspect: 1, recover: 0, read: 0 });
    },
  );

  it("not-persisted recover is RECONCILIATION_REQUIRED with zero read", async () => {
    const harness = makeHarness();
    await seedReady(harness.operations);
    const result = await harness.recover.recover({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 7,
      }),
      sessionRef: LEGAL_BEGIN.sessionRef,
      attemptRef: Object.freeze({
        kind: "attempt" as const,
        id: LEGAL_BEGIN.attemptId,
        revision: 6,
      }),
      expectedContentDigest: CONTENT,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      },
    });
    expect(harness.readCounts()).toBe(0);
  });

  it("source stays in function/kernel and does not import session application", () => {
    expect(SOURCE).toContain("createProductFunctionRunPromptRecover");
    expect(SOURCE).toContain("prompt_persisted");
    expect(SOURCE).toContain("readPromptIntent");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("promptBuilder(");
    expect(SOURCE).not.toContain("JSON.parse");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
