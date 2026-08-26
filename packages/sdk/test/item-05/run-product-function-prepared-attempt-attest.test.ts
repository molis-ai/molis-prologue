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
import { createProductFunctionRunPreparedAttemptSeal } from "../../src/function/core/application/run-product-function-prepared-attempt-seal.js";
import { createProductFunctionRunPreparedAttemptAttest } from "../../src/function/core/application/run-product-function-prepared-attempt-attest.js";
import { createPreparedAttemptRequestPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-request-prepare.js";
import { createPreparedAttemptNetworkHostPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-network-host-prepare.js";
import { createPreparedAttemptIntentNetworkPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-intent-network-prepare.js";
import { createPreparedAttemptIntentProfilePrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-intent-profile-prepare.js";
import { createModelDispatchRouteProfilePrepare } from "../../src/model/adapters/network-preparation/dispatch-route-profile-prepare.js";
import { compileModelDispatchRouteProfileIntentV1 } from "../../src/model/core/domain/dispatch-route-profile-intent.js";
import { createModelNetworkHostPrepare } from "../../src/model/adapters/network-preparation/host-prepare.js";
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
  new URL("../../src/function/core/application/run-product-function-prepared-attempt-attest.ts", import.meta.url),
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
  stageIdempotencyKey: "pfp:stage-function:008-attest",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-attest",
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
  stageIdempotencyKey: "pfp:stage-input:008-attest",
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
  stageIdempotencyKey: "pfp:stage-model:008-attest",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-attest",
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
  idempotencyKey: "pfr:run:008-attest",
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
  writeIdempotencyKey: "pfr:prompt-write:008-attest",
  stageIdempotencyKey: "pfp:prompt:008-attest",
  structuredMode: Object.freeze({ kind: "none" as const }),
  connectMs: 1000,
  idleMs: 2000,
  totalMs: 30000,
  attemptIdempotencyKey: "pfp:attempt:008-attest",
});
const COMPILE = Object.freeze({
  schemaVersion: 1 as const,
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_BEGIN.attemptId,
    revision: 8,
  }),
  sessionRef: LEGAL_BEGIN.sessionRef,
  promptContentDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555",
  messageIntentFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666",
  messagesFingerprint: "sha256:7777777777777777777777777777777777777777777777777777777777777777",
  policy: Object.freeze({
    connectTimeoutMs: 1000,
    idleTimeoutMs: 2000,
    totalTimeoutMs: 30000,
    tools: Object.freeze([]),
    toolChoice: "none" as const,
    parallelToolCalls: false as const,
  }),
});
const REQUEST = Object.freeze({
  schemaVersion: 1 as const,
  callId: "call-008-attest",
  adapterRef: Object.freeze({ kind: "provider-adapter" as const, id: "pad:1", revision: 1 }),
  adapterDescriptorDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  providerModelName: "scripted-model-1",
  messages: Object.freeze([
    Object.freeze({
      role: "user" as const,
      parts: Object.freeze([
        Object.freeze({ kind: "text" as const, text: "hello" }),
      ]),
    }),
  ]),
  toolDefinitions: Object.freeze([]),
  structuredOutput: Object.freeze({ kind: "none" as const }),
  options: Object.freeze({
    toolChoice: Object.freeze({ kind: "none" as const }),
    parallelToolCalls: false,
  }),
  modelCapabilityFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  optionResolutionFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
});
const RESOURCE_OWNER = Object.freeze({
  appId: "prologue.prompt.attest.008",
  ownerSubjectId: "owner-008-write",
}) satisfies OwnerScope;
const RESOURCE_CLOCK = Object.freeze({
  wallTimeMs: 1700000001000,
  monotonicMs: 1000,
  clockFingerprint: "clock-008-write-resource",
});
const RESOURCE_FENCE = sha256Digest(new TextEncoder().encode("prepare-attempt-fact"));

function ownDigest(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(input, "bodyDigest");
  return typeof descriptor?.value === "string" ? descriptor.value : undefined;
}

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
  let prepareCalls = 0;
  let requestRecords = 0;
  let prepareRecords = 0;
  let routeRecords = 0;
  let authRecords = 0;
  let headerRecords = 0;
  let profileRecords = 0;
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
  const rawOperations = createOperationApplicationService({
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
  const operations = Object.freeze({
    ...rawOperations,
    recordProductFunctionPreparedRequest: async (
      input: Parameters<typeof rawOperations.recordProductFunctionPreparedRequest>[0],
    ) => {
      requestRecords += 1;
      return rawOperations.recordProductFunctionPreparedRequest(input);
    },
    recordProductFunctionDispatchPrepare: async (
      input: Parameters<typeof rawOperations.recordProductFunctionDispatchPrepare>[0],
    ) => {
      prepareRecords += 1;
      return rawOperations.recordProductFunctionDispatchPrepare(input);
    },
    recordProductFunctionDispatchRoute: async (
      input: Parameters<typeof rawOperations.recordProductFunctionDispatchRoute>[0],
    ) => {
      routeRecords += 1;
      return rawOperations.recordProductFunctionDispatchRoute(input);
    },
    recordProductFunctionDispatchAuth: async (
      input: Parameters<typeof rawOperations.recordProductFunctionDispatchAuth>[0],
    ) => {
      authRecords += 1;
      return rawOperations.recordProductFunctionDispatchAuth(input);
    },
    recordProductFunctionDispatchHeader: async (
      input: Parameters<typeof rawOperations.recordProductFunctionDispatchHeader>[0],
    ) => {
      headerRecords += 1;
      return rawOperations.recordProductFunctionDispatchHeader(input);
    },
    recordProductFunctionDispatchProfile: async (
      input: Parameters<typeof rawOperations.recordProductFunctionDispatchProfile>[0],
    ) => {
      profileRecords += 1;
      return rawOperations.recordProductFunctionDispatchProfile(input);
    },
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
  let executeCalls = 0;
  let innerHostCalls = 0;
  let outerHostCalls = 0;
  let innerCompileCalls = 0;
  let outerCompileCalls = 0;
  const body = new TextEncoder().encode("{\"ok\":true}");
  const prefix = new TextEncoder().encode("prologue-provider-wire-body-v1\0");
  const digestInput = new Uint8Array(prefix.byteLength + body.byteLength);
  digestInput.set(prefix);
  digestInput.set(body, prefix.byteLength);
  const bodyDigest = sha256Digest(digestInput);
  const adapter = Object.freeze({
    prepare: (input: unknown) => {
      prepareCalls += 1;
      void input;
      return Object.freeze({
        request: Object.freeze({
          routeKey: "scripted.route",
          method: "POST" as const,
          publicHeaders: Object.freeze([]),
          body,
          bodyDigest,
        }),
        state: Object.freeze({ phase: "awaiting_response" }),
      });
    },
    execute: () => {
      executeCalls += 1;
      throw new Error("execute must not run");
    },
  });
  const countedHost = (onCompile: () => void, onExecute: () => void) => createModelNetworkHostPrepare({
    profilePrepare: Object.freeze({
      prepare: (input: unknown) => createModelDispatchRouteProfilePrepare({
        compile: Object.freeze({
          compileModelDispatchRouteProfile: (inner: unknown) => {
            onCompile();
            return compileModelDispatchRouteProfileIntentV1(inner);
          },
        }),
      }).prepare(input),
      execute: () => {
        onExecute();
        throw new Error("inner execute must not run");
      },
    }),
  });
  const intentProfilePrepare = createPreparedAttemptIntentProfilePrepare({
    intentNetworkPrepare: createPreparedAttemptIntentNetworkPrepare({
      requestNetworkPrepare: createPreparedAttemptNetworkHostPrepare({
        requestPrepare: createPreparedAttemptRequestPrepare({ adapter }),
        networkHost: countedHost(
          () => {
            innerCompileCalls += 1;
          },
          () => {
            innerHostCalls += 1;
          },
        ),
      }),
    }),
    networkHost: countedHost(
      () => {
        outerCompileCalls += 1;
      },
      () => {
        outerHostCalls += 1;
      },
    ),
  });
  return Object.freeze({
    begin: createProductFunctionRunBegin({ operation: operations }),
    fence: createProductFunctionRunFence({ operation: operations }),
    attest: createProductFunctionRunPreparedAttemptAttest({
      operation: operations,
      intentProfilePrepare,
    }),
    anotherAttest: () => createProductFunctionRunPreparedAttemptAttest({
      operation: operations,
      intentProfilePrepare,
    }),
    intentProfilePrepare,
    persist: createProductFunctionRunPreparedAttemptSeal({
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
    prepareCounts: () => prepareCalls,
    executeCounts: () => executeCalls,
    innerHostCounts: () => innerHostCalls,
    outerHostCounts: () => outerHostCalls,
    innerCompileCounts: () => innerCompileCalls,
    outerCompileCounts: () => outerCompileCalls,
    requestRecords: () => requestRecords,
    prepareRecords: () => prepareRecords,
    routeRecords: () => routeRecords,
    authRecords: () => authRecords,
    headerRecords: () => headerRecords,
    profileRecords: () => profileRecords,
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
    stageIdempotencyKey: "pfp:fence-builder:008-attest",
  });
  if (fenced.status !== "ok") {
    throw new Error("expected fence ok");
  }
  return fenced.value;
}

const OPENAI = "openai.chat-completions.v1" as const;
const ANTHROPIC = "anthropic.messages.v1" as const;
const NOT_EXECUTABLE = Object.freeze({
  status: "error" as const,
  error: Object.freeze({
    code: "FUNCTION_NOT_EXECUTABLE" as const,
    retry: "never" as const,
    recovery: "refresh_ref" as const,
  }),
});
const RECONCILE = Object.freeze({
  status: "error" as const,
  error: Object.freeze({
    code: "RECONCILIATION_REQUIRED" as const,
    retry: "never" as const,
    recovery: "reconcile" as const,
  }),
});
const RESOLUTION_FAILED = Object.freeze({
  status: "error" as const,
  error: Object.freeze({
    code: "MODEL_RESOLUTION_FAILED" as const,
    retry: "new_operation" as const,
    recovery: "refresh_ref" as const,
  }),
});

function attestInput(operationRef: unknown, routeKey: string, extra: Record<string, unknown> = {}) {
  return Object.freeze({
    ...COMPILE,
    operationRef,
    request: REQUEST,
    routeKey,
    requestIdempotencyKey: "pfp:request:008-attest",
    prepareIdempotencyKey: "pfp:dispatch-prepare:008-attest",
    routeIdempotencyKey: "pfp:dispatch-route:008-attest",
    authIdempotencyKey: "pfp:dispatch-auth:008-attest",
    headerIdempotencyKey: "pfp:dispatch-header:008-attest",
    profileIdempotencyKey: "pfp:dispatch-profile:008-attest",
    ...extra,
  });
}

describe("WO-ITEM-05-008-ATTEST createProductFunctionRunPreparedAttemptAttest", () => {
  it("own keys are persist, project and execute", () => {
    const harness = makeHarness();
    expect(Reflect.ownKeys(harness.attest)).toEqual(["persist", "project", "execute"]);
  });

  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero prepare and record", async () => {
    const harness = makeHarness();
    const operationRef = Object.freeze({
      kind: "operation" as const,
      id: LEGAL_BEGIN.operationId,
      revision: 11,
    });
    expect(await harness.attest.persist(attestInput(operationRef, OPENAI, { execute: true }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.attest.persist(attestInput(operationRef, OPENAI, { origin: "x" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.attest.persist(attestInput(operationRef, OPENAI, { path: "/v1" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.attest.persist(attestInput(operationRef, OPENAI, { url: "x" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.attest.persist(attestInput(operationRef, OPENAI, { authorization: "Bearer x" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.attest.persist(attestInput(operationRef, OPENAI, { operationId: "pfop:new" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.attest.persist(attestInput(operationRef, OPENAI, { method: "POST" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.attest.persist(attestInput(operationRef, OPENAI, { requestBodyDigest: "sha256:x" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.attest.persist(Object.freeze({
      ...COMPILE,
      operationRef,
      request: REQUEST,
      routeKey: OPENAI,
    }))).toEqual(NOT_EXECUTABLE);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.requestRecords()).toBe(0);
    expect(harness.profileRecords()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
  });

  it("persists openai after seal from official 010-I write source", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const live = await harness.intentProfilePrepare.prepare(Object.freeze({
      ...COMPILE,
      operationRef: sealed.value.operationRef,
      request: REQUEST,
      routeKey: OPENAI,
    }));
    expect(live.status).toBe("ok");
    if (live.status !== "ok") return;
    const persisted = await harness.attest.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(persisted.status).toBe("ok");
    if (persisted.status !== "ok") return;
    expect(persisted.value.operationRef.revision).toBe(17);
    expect(persisted.value.attemptRef.revision).toBe(16);
    expect(persisted.value.runStage).toBe("prompt_persisted");
    expect(persisted.value.providerEffect).toBe(0);
    expect(persisted.value.requestBodyDigest).toBe(live.value.requestBodyDigest);
    expect(ownDigest(persisted.value.request)).toBe(persisted.value.requestBodyDigest);
    expect(persisted.value.profile).toEqual(live.value.profile);
    expect(persisted.value.profileRef).toEqual({
      kind: "model-network-route-profile",
      id: "mnrp:openai.chat-completions.v1",
      revision: 1,
    });
    const inspected = await harness.operations.inspectProductFunctionPreparation({
      operationRef: persisted.value.operationRef,
    });
    expect(inspected).toMatchObject({
      outcome: "resume",
      stage: "ready",
      run: {
        stage: "prompt_persisted",
        request: {
          requestBodyDigest: live.value.requestBodyDigest,
          providerEffect: 0,
        },
        profile: {
          phase: "prepare",
          routeKey: "openai.chat-completions.v1",
          method: "POST",
          authScheme: "bearer",
          headerName: "content-type",
          headerValue: "application/json",
          providerEffect: 0,
        },
      },
    });
    expect(Object.getOwnPropertyDescriptor(inspected.run, "profileRef")).toBeUndefined();
    expect(harness.prepareCounts()).toBe(2);
    expect(harness.requestRecords()).toBe(1);
    expect(harness.prepareRecords()).toBe(1);
    expect(harness.routeRecords()).toBe(1);
    expect(harness.authRecords()).toBe(1);
    expect(harness.headerRecords()).toBe(1);
    expect(harness.profileRecords()).toBe(1);
    expect(harness.innerCompileCounts()).toBe(2);
    expect(harness.outerCompileCounts()).toBe(2);
    expect(harness.executeCounts()).toBe(0);
    const replayed = await harness.attest.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(replayed.status).toBe("ok");
    if (replayed.status !== "ok") return;
    expect(replayed.value.operationRef).toEqual(persisted.value.operationRef);
    expect(replayed.value.requestBodyDigest).toBe(persisted.value.requestBodyDigest);
    expect(replayed.value.profile).toEqual(persisted.value.profile);
    expect(harness.prepareCounts()).toBe(2);
    expect(harness.profileRecords()).toBe(2);
    expect(harness.requestRecords()).toBe(1);
    const projected = await harness.attest.project({
      operationRef: persisted.value.operationRef,
    });
    expect(projected.status).toBe("ok");
    if (projected.status !== "ok") return;
    expect(projected.value.requestBodyDigest).toBe(persisted.value.requestBodyDigest);
    expect(projected.value.profile).toEqual(persisted.value.profile);
    expect(harness.prepareCounts()).toBe(2);
    const fresh = harness.anotherAttest();
    expect(await fresh.persist(attestInput(sealed.value.operationRef, OPENAI))).toEqual(RECONCILE);
    const freshProject = await fresh.project({
      operationRef: persisted.value.operationRef,
    });
    expect(freshProject.status).toBe("ok");
    if (freshProject.status !== "ok") return;
    expect(freshProject.value.requestBodyDigest).toBe(persisted.value.requestBodyDigest);
    expect(harness.prepareCounts()).toBe(2);
  });

  it("project after seal only is RECONCILIATION_REQUIRED", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    expect(await harness.attest.project({
      operationRef: sealed.value.operationRef,
    })).toEqual(RECONCILE);
    expect(harness.prepareCounts()).toBe(0);
  });

  it("project extra-key is FUNCTION_NOT_EXECUTABLE", async () => {
    const harness = makeHarness();
    expect(await harness.attest.project({
      operationRef: Object.freeze({
        kind: "operation" as const,
        id: LEGAL_BEGIN.operationId,
        revision: 17,
      }),
      execute: true,
    })).toEqual(NOT_EXECUTABLE);
    expect(harness.prepareCounts()).toBe(0);
  });

  it("persists anthropic after seal with matching seven keys", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const persisted = await harness.attest.persist(attestInput(sealed.value.operationRef, ANTHROPIC));
    expect(persisted.status).toBe("ok");
    if (persisted.status !== "ok") return;
    expect(persisted.value.operationRef.revision).toBe(17);
    expect(persisted.value.profile).toEqual({
      phase: "prepare",
      routeKey: "anthropic.messages.v1",
      method: "POST",
      authScheme: "x-api-key",
      headerName: "content-type",
      headerValue: "application/json",
      providerEffect: 0,
    });
    expect(harness.prepareCounts()).toBe(1);
    expect(harness.requestRecords()).toBe(1);
    expect(harness.profileRecords()).toBe(1);
    expect(harness.executeCounts()).toBe(0);
  });

  it("unsealed persist is RECONCILIATION_REQUIRED with zero prepare", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    expect(await harness.attest.persist(attestInput(fenced.operationRef, OPENAI))).toEqual(RECONCILE);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.requestRecords()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
  });

  it("010-D failure maps MODEL_INPUT_INVALID after seal with zero record", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    expect(await harness.attest.persist(Object.freeze({
      ...COMPILE,
      operationRef: sealed.value.operationRef,
      policy: Object.freeze({
        ...COMPILE.policy,
        tools: Object.freeze([{ name: "search" }]),
      }),
      request: REQUEST,
      routeKey: OPENAI,
      requestIdempotencyKey: "pfp:request:008-attest",
      prepareIdempotencyKey: "pfp:dispatch-prepare:008-attest",
      routeIdempotencyKey: "pfp:dispatch-route:008-attest",
      authIdempotencyKey: "pfp:dispatch-auth:008-attest",
      headerIdempotencyKey: "pfp:dispatch-header:008-attest",
      profileIdempotencyKey: "pfp:dispatch-profile:008-attest",
    }))).toEqual(RESOLUTION_FAILED);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.requestRecords()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
  });

  it("compatible routeKey maps MODEL_INPUT_INVALID after seal with zero later record", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    expect(await harness.attest.persist(
      attestInput(sealed.value.operationRef, "openai-compatible.chat-completions.v1"),
    )).toEqual(RESOLUTION_FAILED);
    expect(harness.prepareCounts()).toBe(1);
    expect(harness.requestRecords()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
  });

  it("already stored request cannot belay", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    await harness.operations.recordProductFunctionPreparedRequest({
      operationRef: sealed.value.operationRef,
      expectedStage: "prompt_persisted",
      requestBodyDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      providerEffect: 0,
      stageIdempotencyKey: "pfp:request:already-store",
    });
    expect(await harness.attest.persist(attestInput(sealed.value.operationRef, OPENAI))).toEqual(RECONCILE);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.prepareRecords()).toBe(0);
    expect(harness.profileRecords()).toBe(0);
  });

  it("execute maps MODEL_INPUT_INVALID and leaves 010-I execute unreachable", async () => {
    const harness = makeHarness();
    expect(await harness.attest.execute(attestInput(Object.freeze({
      kind: "operation",
      id: LEGAL_BEGIN.operationId,
      revision: 11,
    }), OPENAI))).toEqual(RESOLUTION_FAILED);
    expect(harness.intentProfilePrepare.execute(Object.freeze({}))).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.requestRecords()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("source stays in function/kernel and wraps belay and peek", () => {
    expect(SOURCE).toContain("createProductFunctionRunPreparedAttemptAttest");
    expect(SOURCE).toContain("createProductFunctionRunPreparedAttemptBelay");
    expect(SOURCE).toContain("createProductFunctionRunPreparedAttemptPeek");
    expect(SOURCE).toContain("intentProfilePrepare");
    expect(SOURCE).toContain("requestBodyDigest");
    expect(SOURCE).toContain("profileRef");
    expect(SOURCE).not.toContain("createProductFunctionRunPreparedAttemptCite");
    expect(SOURCE).not.toContain("createProductFunctionRunPreparedAttemptStore");
    expect(SOURCE).not.toContain("createProductFunctionRunPreparedAttemptWrap");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("model/application");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("known_not_dispatched");
    expect(SOURCE).not.toContain("dispatched");
  });
});
