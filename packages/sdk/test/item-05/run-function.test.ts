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
import { validateExactRef } from "../../src/admin/core/domain/exact-ref.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createProductFunctionRunBegin } from "../../src/function/core/application/run-product-function-begin.js";
import { createProductFunctionRunFence } from "../../src/function/core/application/run-product-function-fence.js";
import { createProductFunctionRunPromptParse } from "../../src/function/core/application/run-product-function-prompt-parse.js";
import { createProductFunctionRunPreparedAttemptSeal } from "../../src/function/core/application/run-product-function-prepared-attempt-seal.js";
import { createProductFunctionRunPreparedAttemptAttest } from "../../src/function/core/application/run-product-function-prepared-attempt-attest.js";
import { createProductFunctionRunPreparedAttemptBound } from "../../src/function/core/application/run-product-function-prepared-attempt-bound.js";
import { createProductFunctionRunPreparedAttemptRead } from "../../src/function/core/application/run-product-function-prepared-attempt-read.js";
import { createProductFunctionRun } from "../../src/function/core/application/run-function.js";
import { PRODUCT_FUNCTION_RUN_EXECUTE_KEYS } from "../../src/function/core/domain/function-run.js";
import { compilePreparedAttemptExecuteIntentV1 } from "../../src/model/core/domain/prepared-attempt-execute-intent.js";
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
  new URL("../../src/function/core/application/run-function.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../src/function/core/ports/run-function.ts", import.meta.url),
  "utf8",
);
const DOMAIN_SOURCE = readFileSync(
  new URL("../../src/function/core/domain/function-run.ts", import.meta.url),
  "utf8",
);
const HASH = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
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
  stageIdempotencyKey: "pfp:stage-function:008-apply",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-apply",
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
  stageIdempotencyKey: "pfp:stage-input:008-apply",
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
  stageIdempotencyKey: "pfp:stage-model:008-apply",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-apply",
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
  idempotencyKey: "pfr:run:008-apply",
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
  writeIdempotencyKey: "pfr:prompt-write:008-apply",
  stageIdempotencyKey: "pfp:prompt:008-apply",
  structuredMode: Object.freeze({ kind: "none" as const }),
  connectMs: 1000,
  idleMs: 2000,
  totalMs: 30000,
  attemptIdempotencyKey: "pfp:attempt:008-apply",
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
  callId: "call-008-apply",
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
  appId: "prologue.prompt.apply.008",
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
  const hostExecuteInputs: unknown[] = [];
  let hostOpen: Readonly<{
    schemaVersion: 1;
    status: "known_not_dispatched" | "dispatched" | "unknown";
    dispatchReceiptRef?: { kind: "model-network-dispatch"; id: string; revision: number };
  }> = Object.freeze({
    schemaVersion: 1 as const,
    status: "dispatched" as const,
    dispatchReceiptRef: Object.freeze({
      kind: "model-network-dispatch" as const,
      id: "mndisp:planted",
      revision: 1,
    }),
  });
  let innerHostCalls = 0;
  let outerHostCalls = 0;
  let innerCompileCalls = 0;
  let outerCompileCalls = 0;
  let executeIntentCalls = 0;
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
  const modelNetwork = Object.freeze({
    async execute(input: unknown) {
      hostExecuteInputs.push(input);
      return hostOpen;
    },
    async prepare() { throw Object.freeze({ code: "MODEL_INPUT_INVALID" }); },
    async inspect() { throw Object.freeze({ code: "MODEL_INPUT_INVALID" }); },
    async cancel() { throw Object.freeze({ code: "MODEL_INPUT_INVALID" }); },
  });
  const makeRunner = (operation: unknown) => createProductFunctionRun({
    operation,
    modelNetwork,
  });
  return Object.freeze({
    begin: createProductFunctionRunBegin({ operation: operations }),
    fence: createProductFunctionRunFence({ operation: operations }),
    attest: createProductFunctionRunPreparedAttemptAttest({
      operation: operations,
      intentProfilePrepare,
    }),
    apply: createProductFunctionRunPreparedAttemptBound({
      operation: operations,
      intentProfilePrepare,
      executeIntent: Object.freeze({
        compilePreparedAttemptExecuteIntent: (input: unknown) => {
          executeIntentCalls += 1;
          return compilePreparedAttemptExecuteIntentV1(input);
        },
      }),
    }),
    anotherApply: () => createProductFunctionRunPreparedAttemptBound({
      operation: operations,
      intentProfilePrepare,
      executeIntent: Object.freeze({
        compilePreparedAttemptExecuteIntent: compilePreparedAttemptExecuteIntentV1,
      }),
    }),
    read: createProductFunctionRunPreparedAttemptRead({
      operation: operations,
    }),
    anotherRead: () => createProductFunctionRunPreparedAttemptRead({
      operation: operations,
    }),
    runner: makeRunner(operations),
    makeRunner,
    setHostOpen: (value: typeof hostOpen) => {
      hostOpen = value;
    },
    hostExecuteInputs: () => hostExecuteInputs,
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
    executeIntentCounts: () => executeIntentCalls,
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
    stageIdempotencyKey: "pfp:fence-builder:008-apply",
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
    requestIdempotencyKey: "pfp:request:008-apply",
    prepareIdempotencyKey: "pfp:dispatch-prepare:008-apply",
    routeIdempotencyKey: "pfp:dispatch-route:008-apply",
    authIdempotencyKey: "pfp:dispatch-auth:008-apply",
    headerIdempotencyKey: "pfp:dispatch-header:008-apply",
    profileIdempotencyKey: "pfp:dispatch-profile:008-apply",
    executeIntentIdempotencyKey: "pfp:execute-intent:008-bound",
    ...extra,
  });
}

function legalExecute(attemptRef: { kind: "attempt"; id: string; revision: number }) {
  return Object.freeze({
    schemaVersion: 1 as const,
    attemptRef,
    ref: Object.freeze({ kind: "model-network-preparation" as const, id: "mnprep:1", revision: 1 }),
    networkRequestDigest: HASH,
    guardDigest: HASH,
    receiptDigest: HASH,
    dispatchFingerprint: HASH,
    useTokenRef: "tok:legal-1",
    credentialRef: Object.freeze({ kind: "credential" as const, id: "cred:1", revision: 1 }),
    sandboxLeaseRef: Object.freeze({ kind: "sandbox-lease" as const, id: "sbl:1", revision: 1 }),
    policyReceiptRef: Object.freeze({ kind: "policy-receipt" as const, id: "pr:1", revision: 1 }),
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
    dispatchFenceRef: Object.freeze({ kind: "dispatch-fence" as const, id: "fence:1", revision: 1 }),
    targetFingerprint: HASH,
    connectTimeoutMs: 1000,
    idleTimeoutMs: 2000,
    totalTimeoutMs: 30000,
    requestBodyDigest: HASH,
    body: "e30=",
  });
}

function hostileExactRefs(kind: string, id: string, revision: number): readonly (readonly [string, unknown])[] {
  const extra = { kind, id, revision, extra: true };
  const symbol = { kind, id, revision };
  Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
  const accessor = { kind, revision } as Record<string, unknown>;
  Object.defineProperty(accessor, "id", { enumerable: true, get: () => id });
  const hidden = { kind, id, revision };
  Object.defineProperty(hidden, "revision", { enumerable: false, value: revision });
  return Object.freeze([
    ["wrong-kind", { kind: `${kind}-wrong`, id, revision }],
    ["extra", extra],
    ["symbol", symbol],
    ["accessor", accessor],
    ["hidden", hidden],
    ["empty", { kind, id: "", revision }],
    ["illegal", { kind, id: " bad", revision }],
    ["overlong", { kind, id: "a".repeat(257), revision }],
    ["surrogate", { kind, id: "bad\ud800", revision }],
    ["revision-zero", { kind, id, revision: 0 }],
    ["revision-fraction", { kind, id, revision: 1.5 }],
  ]);
}

function readOwnData(input: unknown, key: string): unknown {
  if (typeof input !== "object" || input === null) {
    throw new Error(`expected object containing ${key}`);
  }
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (!descriptor || !("value" in descriptor)) {
    throw new Error(`expected data property ${key}`);
  }
  return descriptor.value;
}

function readBoundRunRefs(input: unknown): Readonly<{
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
}> {
  const value = readOwnData(input, "value");
  const executeIntent = readOwnData(value, "executeIntent");
  return Object.freeze({
    operationRef: validateExactRef(readOwnData(value, "operationRef"), "operation"),
    attemptRef: validateExactRef(readOwnData(executeIntent, "attemptRef"), "attempt"),
  });
}

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-05/function-run.v1.json", import.meta.url),
    "utf8",
  ),
) as {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-171";
  contractVersion: 1;
  cases: readonly { id: string }[];
};

describe("WO-ITEM-05-008 createProductFunctionRun Host execute", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-171");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-nineteen-key-dispatched",
      "legal-nineteen-key-known-not-dispatched",
      "extra-origin",
      "unbound-reconcile",
      "timeout-mismatch",
    ]);
  });

  it("own keys are run", () => {
    const harness = makeHarness();
    expect(Reflect.ownKeys(harness.runner)).toEqual(["run"]);
  });

  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero Host execute", async () => {
    const harness = makeHarness();
    const operationRef = Object.freeze({
      kind: "operation" as const,
      id: LEGAL_BEGIN.operationId,
      revision: 18,
    });
    const execute = legalExecute(Object.freeze({
      kind: "attempt" as const,
      id: LEGAL_BEGIN.attemptId,
      revision: 16,
    }));
    expect(await harness.runner.run({ schemaVersion: 1, operationRef, execute, origin: "x" })).toEqual(NOT_EXECUTABLE);
    expect(await harness.runner.run({ schemaVersion: 1, operationRef, execute, path: "/v1" })).toEqual(NOT_EXECUTABLE);
    expect(await harness.runner.run({ schemaVersion: 1, operationRef, execute, fetch: true })).toEqual(NOT_EXECUTABLE);
    expect(harness.hostExecuteInputs()).toHaveLength(0);
  });

  it("legal nineteen-key after bound persist is dispatched and Host execute=1", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const bound = await harness.apply.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const execute = legalExecute(bound.value.executeIntent.attemptRef);
    const result = await harness.runner.run({
      schemaVersion: 1,
      operationRef: bound.value.operationRef,
      execute,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.open.status).toBe("dispatched");
    expect(result.value.open.dispatchReceiptRef?.kind).toBe("model-network-dispatch");
    expect(result.value.executeIntent.phase).toBe("execute");
    expect(harness.hostExecuteInputs()).toHaveLength(1);
    expect(harness.hostExecuteInputs()[0]).toEqual(execute);
  });

  it("detaches and freezes all nineteen execute fields before the inspection await", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const bound = await harness.apply.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const boundRefs = readBoundRunRefs(bound);

    let releaseInspection!: () => void;
    const inspectionGate = new Promise<void>((resolve) => {
      releaseInspection = resolve;
    });
    let markInspectionStarted!: () => void;
    const inspectionStarted = new Promise<void>((resolve) => {
      markInspectionStarted = resolve;
    });
    let blocked = false;
    const inspectInputs: unknown[] = [];
    const operation = Object.freeze({
      ...harness.operations,
      async inspectProductFunctionPreparation(
        input: Parameters<typeof harness.operations.inspectProductFunctionPreparation>[0],
      ) {
        inspectInputs.push(input);
        if (!blocked) {
          blocked = true;
          markInspectionStarted();
          await inspectionGate;
        }
        return harness.operations.inspectProductFunctionPreparation(input);
      },
    });
    const callerOperationRef = { ...boundRefs.operationRef };
    const attemptRef = {
      kind: "attempt" as const,
      id: boundRefs.attemptRef.id,
      revision: boundRefs.attemptRef.revision,
    };
    const initialBody: string = "e30=";
    const legal = legalExecute(attemptRef);
    const execute = {
      ...legal,
      attemptRef,
      ref: { ...legal.ref },
      credentialRef: { ...legal.credentialRef },
      sandboxLeaseRef: { ...legal.sandboxLeaseRef },
      policyReceiptRef: { ...legal.policyReceiptRef },
      effectRef: { ...legal.effectRef },
      dispatchFenceRef: { ...legal.dispatchFenceRef },
      body: initialBody,
    };
    const expected = {
      ...execute,
      attemptRef: { ...attemptRef },
    };
    const callerRefs = [
      execute.attemptRef,
      execute.ref,
      execute.credentialRef,
      execute.sandboxLeaseRef,
      execute.policyReceiptRef,
      execute.effectRef,
      execute.dispatchFenceRef,
    ];

    const pending = harness.makeRunner(operation).run({
      schemaVersion: 1,
      operationRef: callerOperationRef,
      execute,
    });
    await inspectionStarted;
    expect(harness.hostExecuteInputs()).toHaveLength(0);
    execute.attemptRef.revision += 1;
    execute.body = "e31=";
    Object.defineProperty(execute, "origin", {
      configurable: true,
      enumerable: true,
      value: "https://mutated.invalid",
    });
    releaseInspection();

    const result = await pending;
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.operationRef).not.toBe(callerOperationRef);
    expect(Object.isFrozen(result.value.operationRef)).toBe(true);
    const inspectedOperationRef = readOwnData(inspectInputs[0], "operationRef");
    expect(inspectedOperationRef).not.toBe(callerOperationRef);
    expect(Object.isFrozen(inspectedOperationRef)).toBe(true);
    expect(harness.hostExecuteInputs()).toHaveLength(1);
    const hostInput = harness.hostExecuteInputs()[0];
    if (typeof hostInput !== "object" || hostInput === null) {
      throw new Error("expected detached execute object");
    }
    expect(hostInput).not.toBe(execute);
    expect(Reflect.ownKeys(hostInput)).toEqual([
      "schemaVersion",
      "attemptRef",
      "ref",
      "networkRequestDigest",
      "guardDigest",
      "receiptDigest",
      "dispatchFingerprint",
      "useTokenRef",
      "credentialRef",
      "sandboxLeaseRef",
      "policyReceiptRef",
      "effectRef",
      "dispatchFenceRef",
      "targetFingerprint",
      "connectTimeoutMs",
      "idleTimeoutMs",
      "totalTimeoutMs",
      "requestBodyDigest",
      "body",
    ]);
    expect(hostInput).toEqual(expected);
    expect(Object.isFrozen(hostInput)).toBe(true);
    expect(typeof Reflect.get(hostInput, "body")).toBe("string");
    const refKeys = [
      "attemptRef",
      "ref",
      "credentialRef",
      "sandboxLeaseRef",
      "policyReceiptRef",
      "effectRef",
      "dispatchFenceRef",
    ] as const;
    const hostRefs = refKeys.map((key) => Reflect.get(hostInput, key));
    expect(hostRefs.every((ref) => Object.isFrozen(ref))).toBe(true);
    for (let index = 0; index < hostRefs.length; index += 1) {
      expect(hostRefs[index]).not.toBe(callerRefs[index]);
    }
  });

  it("rejects canonical-invalid execute groups before Host execution", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const bound = await harness.apply.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const boundRefs = readBoundRunRefs(bound);
    const legal = legalExecute(boundRefs.attemptRef);
    const symbolExecute = { ...legal };
    Object.defineProperty(symbolExecute, Symbol("extra"), { enumerable: true, value: true });
    const inheritedExecute = Object.assign(Object.create({ inherited: true }), legal);
    const accessorExecute = { ...legal };
    Object.defineProperty(accessorExecute, "body", { enumerable: true, get: () => "e30=" });
    const trappedExecute = new Proxy({ ...legal }, {
      ownKeys() {
        throw new Error("caller trap");
      },
    });
    const cases: readonly (readonly [string, unknown])[] = [
      ["schema version", { ...legal, schemaVersion: 2 }],
      ["execute extra", { ...legal, origin: "https://invalid" }],
      ["execute path", { ...legal, path: "/v1" }],
      ["symbol extra", symbolExecute],
      ["inherited object", inheritedExecute],
      ["accessor field", accessorExecute],
      ["proxy trap", trappedExecute],
      ["wrong ref kind", { ...legal, credentialRef: { kind: "effect", id: "cred:1", revision: 1 } }],
      ["non-closed ref", { ...legal, effectRef: { ...legal.effectRef, extra: true } }],
      ["preparation revision", { ...legal, ref: { ...legal.ref, revision: 2 } }],
      ["preparation prefix", { ...legal, ref: { ...legal.ref, id: "other:1" } }],
      ["bad digest", { ...legal, targetFingerprint: "sha256:ABC" }],
      ["bad token", { ...legal, useTokenRef: " bad-token" }],
      ["oversize token", { ...legal, useTokenRef: `a${"b".repeat(256)}` }],
      ["connect below minimum", { ...legal, connectTimeoutMs: 99 }],
      ["connect above maximum", { ...legal, connectTimeoutMs: 120001 }],
      ["idle below minimum", { ...legal, idleTimeoutMs: 99 }],
      ["idle above maximum", { ...legal, idleTimeoutMs: 300001 }],
      ["total below minimum", { ...legal, totalTimeoutMs: 99 }],
      ["total above maximum", { ...legal, totalTimeoutMs: 1800001 }],
      ["connect exceeds total", { ...legal, connectTimeoutMs: 30001 }],
      ["idle exceeds total", { ...legal, idleTimeoutMs: 30001 }],
      ["empty body", { ...legal, body: "" }],
      ["non-string body", { ...legal, body: Object.freeze({}) }],
    ];
    for (const [caseId, execute] of cases) {
      expect(
        await harness.runner.run({
          schemaVersion: 1,
          operationRef: boundRefs.operationRef,
          execute,
        }),
        caseId,
      ).toEqual(NOT_EXECUTABLE);
      expect(harness.hostExecuteInputs(), caseId).toHaveLength(0);
    }
  });

  it("rejects hostile ExactRefs at all eight pre-read sites with read=0 and execute=0", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({ operationRef: fenced.operationRef, ...ASSEMBLE });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const bound = await harness.apply.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const legal = legalExecute(bound.value.executeIntent.attemptRef);
    let readCalls = 0;
    const operation = Object.freeze({
      inspectProductFunctionPreparation(input: unknown) {
        readCalls += 1;
        return harness.operations.inspectProductFunctionPreparation(input as never);
      },
    });
    const runner = harness.makeRunner(operation);
    const sites = Object.freeze([
      ["operationRef", "operation", bound.value.operationRef],
      ["attemptRef", "attempt", legal.attemptRef],
      ["ref", "model-network-preparation", legal.ref],
      ["credentialRef", "credential", legal.credentialRef],
      ["sandboxLeaseRef", "sandbox-lease", legal.sandboxLeaseRef],
      ["policyReceiptRef", "policy-receipt", legal.policyReceiptRef],
      ["effectRef", "effect", legal.effectRef],
      ["dispatchFenceRef", "dispatch-fence", legal.dispatchFenceRef],
    ] as const);
    for (const [site, kind, base] of sites) {
      for (const [variant, hostile] of hostileExactRefs(kind, base.id, base.revision)) {
        const operationRef = site === "operationRef" ? hostile : bound.value.operationRef;
        const execute = site === "operationRef" ? legal : { ...legal, [site]: hostile };
        expect(await runner.run({ schemaVersion: 1, operationRef, execute }), `${site}:${variant}`)
          .toEqual(NOT_EXECUTABLE);
        expect(readCalls, `${site}:${variant}:read`).toBe(0);
        expect(harness.hostExecuteInputs(), `${site}:${variant}:execute`).toHaveLength(0);
      }
    }
  });

  it("executes once then reconciles every hostile returned receipt without replay", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({ operationRef: fenced.operationRef, ...ASSEMBLE });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const bound = await harness.apply.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const execute = legalExecute(bound.value.executeIntent.attemptRef);
    let expectedCalls = 0;
    for (const [variant, hostile] of hostileExactRefs("model-network-dispatch", "mndisp:1", 1)) {
      harness.setHostOpen({ schemaVersion: 1, status: "dispatched", dispatchReceiptRef: hostile } as never);
      expect(await harness.runner.run({ schemaVersion: 1, operationRef: bound.value.operationRef, execute }), variant)
        .toEqual(RECONCILE);
      expectedCalls += 1;
      expect(harness.hostExecuteInputs(), `${variant}:one-call`).toHaveLength(expectedCalls);
    }
    const unfrozen = { kind: "model-network-dispatch" as const, id: "mndisp:valid", revision: 1 };
    harness.setHostOpen({ schemaVersion: 1, status: "dispatched", dispatchReceiptRef: unfrozen });
    const valid = await harness.runner.run({ schemaVersion: 1, operationRef: bound.value.operationRef, execute });
    expect(valid.status).toBe("ok");
    if (valid.status !== "ok") return;
    expect(valid.value.open.dispatchReceiptRef).not.toBe(unfrozen);
    expect(Object.isFrozen(valid.value.open.dispatchReceiptRef)).toBe(true);
    expect(harness.hostExecuteInputs()).toHaveLength(expectedCalls + 1);
  });

  it("accepts inherited/accessor Model execute, preserves receiver/payload, and maps sync/async faults", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({ operationRef: fenced.operationRef, ...ASSEMBLE });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const bound = await harness.apply.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const execute = legalExecute(bound.value.executeIntent.attemptRef);
    const runInput = { schemaVersion: 1, operationRef: bound.value.operationRef, execute };
    for (const grammar of ["inherited", "accessor"] as const) {
      let calls = 0;
      let receiver: unknown;
      let payload: unknown;
      const method = function (this: unknown, input: unknown) {
        calls += 1;
        receiver = this;
        payload = input;
        return { schemaVersion: 1, status: "known_not_dispatched" };
      };
      const modelNetwork = grammar === "inherited"
        ? Object.create({ execute: method })
        : Object.defineProperty({}, "execute", { configurable: true, get: () => method });
      const result = await createProductFunctionRun({ operation: harness.operations, modelNetwork } as never).run(runInput);
      expect(result.status, grammar).toBe("ok");
      expect(calls, grammar).toBe(1);
      expect(receiver, grammar).toBe(modelNetwork);
      expect(Reflect.ownKeys(payload as object), grammar).toEqual(PRODUCT_FUNCTION_RUN_EXECUTE_KEYS);
      expect(payload, grammar).toEqual(execute);
      expect(Object.isFrozen(payload), grammar).toBe(true);
    }
    const faults = Object.freeze([
      ["coded-sync", () => { throw Object.freeze({ code: "MODEL_NETWORK_UNAVAILABLE" }); }, "FUNCTION_PREPARE_UNAVAILABLE"],
      ["uncoded-sync", () => { throw new Error("secret"); }, "RECONCILIATION_REQUIRED"],
      ["coded-reject", () => Promise.reject(Object.freeze({ code: "HOST_TRANSPORT_UNAVAILABLE" })), "FUNCTION_PREPARE_UNAVAILABLE"],
      ["uncoded-reject", () => Promise.reject(new Error("secret")), "RECONCILIATION_REQUIRED"],
    ] as const);
    for (const [caseId, executeMethod, code] of faults) {
      const result = await createProductFunctionRun({
        operation: harness.operations,
        modelNetwork: Object.freeze({ execute: executeMethod }),
      } as never).run(runInput);
      expect(result, caseId).toMatchObject({ status: "error", error: { code } });
    }
    expect(() => createProductFunctionRun({ operation: harness.operations, modelNetwork: {} } as never))
      .toThrowError(expect.objectContaining({ code: "FUNCTION_NOT_EXECUTABLE" }));
  });

  it("known_not_dispatched is a legal three-state and not SEND_CLOSED", async () => {
    const harness = makeHarness();
    harness.setHostOpen(Object.freeze({ schemaVersion: 1 as const, status: "known_not_dispatched" as const }));
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const bound = await harness.apply.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const result = await harness.runner.run({
      schemaVersion: 1,
      operationRef: bound.value.operationRef,
      execute: legalExecute(bound.value.executeIntent.attemptRef),
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.open.status).toBe("known_not_dispatched");
    expect(result.value.open).not.toHaveProperty("dispatchReceiptRef");
    expect(JSON.stringify(result)).not.toContain("SEND_CLOSED");
    expect(harness.hostExecuteInputs()).toHaveLength(1);
  });

  it("without bound persist is RECONCILIATION_REQUIRED and Host execute=0", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    expect(await harness.runner.run({
      schemaVersion: 1,
      operationRef: sealed.value.operationRef,
      execute: legalExecute(Object.freeze({
        kind: "attempt" as const,
        id: LEGAL_BEGIN.attemptId,
        revision: 16,
      })),
    })).toEqual(RECONCILE);
    expect(harness.hostExecuteInputs()).toHaveLength(0);
  });

  it("timeout mismatch is FUNCTION_NOT_EXECUTABLE with Host execute=0", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    const bound = await harness.apply.persist(attestInput(sealed.value.operationRef, OPENAI));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(await harness.runner.run({
      schemaVersion: 1,
      operationRef: bound.value.operationRef,
      execute: Object.freeze({
        ...legalExecute(bound.value.executeIntent.attemptRef),
        connectTimeoutMs: 9,
      }),
    })).toEqual(NOT_EXECUTABLE);
    expect(harness.hostExecuteInputs()).toHaveLength(0);
  });

  it("source stays off Host fetch and maps three-state", () => {
    expect(SOURCE).toContain("createProductFunctionRun");
    expect(SOURCE).toContain("createProductFunctionRunPreparedAttemptRead");
    expect(SOURCE).toContain("modelNetwork.execute");
    expect(DOMAIN_SOURCE).toContain("known_not_dispatched");
    expect(DOMAIN_SOURCE).toContain("dispatched");
    expect(PORT_SOURCE).toContain("run(");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("host/tauri");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
