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
import { createProductFunctionRunPreparedAttemptSeal } from "../../src/function/core/application/run-product-function-prepared-attempt-seal.js";
import { createProductFunctionRunPreparedAttemptCite } from "../../src/function/core/application/run-product-function-prepared-attempt-cite.js";
import { createProductFunctionRunPreparedAttemptSeize } from "../../src/function/core/application/run-product-function-prepared-attempt-seize.js";
import { createProviderWireRequestValidationAdapterV1 } from "../../src/function/adapters/provider-wire-request-validation.js";
import { createPreparedAttemptRequestPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-request-prepare.js";
import { createPreparedAttemptNetworkHostPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-network-host-prepare.js";
import { createPreparedAttemptIntentNetworkPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-intent-network-prepare.js";
import { createPreparedAttemptIntentProfilePrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-intent-profile-prepare.js";
import { createModelDispatchRouteProfilePrepare } from "../../src/model/adapters/network-preparation/dispatch-route-profile-prepare.js";
import { compileModelDispatchRouteProfileIntentV1 } from "../../src/model/core/domain/dispatch-route-profile-intent.js";
import { createModelDispatchRoutePrepare } from "../../src/model/adapters/network-preparation/dispatch-route-prepare.js";
import { compileModelDispatchRouteIntentV1 } from "../../src/model/core/domain/dispatch-route-intent.js";
import { compileModelDispatchPrepareIntentV1 } from "../../src/model/core/domain/dispatch-prepare-intent.js";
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

type ModelPortMode =
  | "sync"
  | "thenable"
  | "coded-throw"
  | "uncoded-throw"
  | "coded-reject"
  | "uncoded-reject";

type ModelPortProbe = {
  readonly method: string;
  readonly mode: ModelPortMode;
  count: number;
  receiver?: unknown;
  expectedReceiver?: unknown;
  payload?: unknown;
  returned?: unknown;
  actual?: unknown;
  fulfilled?: unknown;
};

const MODEL_PORT_MODES = Object.freeze([
  "sync",
  "thenable",
  "coded-throw",
  "uncoded-throw",
  "coded-reject",
  "uncoded-reject",
] as const);

function createModelPortProbe(method: string, mode: ModelPortMode): ModelPortProbe {
  return { method, mode, count: 0 };
}

function instrumentModelPort<T extends object>(
  receiver: T,
  method: string,
  probe?: ModelPortProbe,
): T {
  if (!probe || probe.method !== method) return receiver;
  const original = Object.getOwnPropertyDescriptor(receiver, method)?.value;
  if (typeof original !== "function") throw new Error(`missing Model Port method: ${method}`);
  const wrapped = { ...receiver } as Record<string, unknown>;
  wrapped[method] = function (payload: unknown): unknown {
    probe.count += 1;
    probe.receiver = this;
    probe.payload = payload;
    if (probe.mode === "coded-throw") throw Object.freeze({ code: "MODEL_INPUT_INVALID" });
    if (probe.mode === "uncoded-throw") throw new Error("model port sync failure");
    if (probe.mode === "coded-reject") {
      return Promise.reject(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    if (probe.mode === "uncoded-reject") {
      return Promise.reject(new Error("model port async failure"));
    }
    const actual = Reflect.apply(original, receiver, [payload]);
    probe.actual = actual;
    if (probe.mode === "sync") {
      probe.returned = actual;
      probe.fulfilled = actual;
      return actual;
    }
    const thenable = Object.freeze({
      then: (
        onfulfilled?: (value: unknown) => unknown,
        onrejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(actual).then((value) => {
        probe.actual = value;
        probe.fulfilled = value;
        return onfulfilled ? onfulfilled(value) : value;
      }, onrejected),
    });
    probe.returned = thenable;
    return thenable;
  };
  const frozen = Object.freeze(wrapped) as T;
  probe.expectedReceiver = frozen;
  return frozen;
}

function expectModelPortProbe(probe: ModelPortProbe): void {
  expect(probe.count).toBe(1);
  expect(probe.receiver).toBe(probe.expectedReceiver);
  expect(Object.isFrozen(probe.payload)).toBe(true);
  if (probe.mode === "sync") {
    expect(probe.returned).toBe(probe.actual);
    expect(probe.fulfilled).toBe(probe.actual);
  } else if (probe.mode === "thenable") {
    expect(probe.returned).not.toBeInstanceOf(Promise);
    expect(typeof (probe.returned as { readonly then?: unknown } | undefined)?.then).toBe("function");
    expect(probe.fulfilled).toBe(probe.actual);
  }
}

function expectModelPortOutcome(
  result: unknown,
  mode: ModelPortMode,
  successfulStatus: "ok" | "model-input-invalid" = "ok",
): void {
  if (mode === "sync" || mode === "thenable") {
    if (successfulStatus === "ok") {
      expect(result).toMatchObject({ status: "ok" });
    } else {
      expect(result).toEqual({
        status: "error",
        error: {
          code: "MODEL_RESOLUTION_FAILED",
          retry: "new_operation",
          recovery: "refresh_ref",
        },
      });
    }
    return;
  }
  const code = mode === "coded-throw" || mode === "coded-reject"
    ? "MODEL_RESOLUTION_FAILED"
    : "RECONCILIATION_REQUIRED";
  expect(result).toEqual({
    status: "error",
    error: {
      code,
      retry: code === "MODEL_RESOLUTION_FAILED" ? "new_operation" : "never",
      recovery: code === "MODEL_RESOLUTION_FAILED" ? "refresh_ref" : "reconcile",
    },
  });
}

const SOURCE = readFileSync(
  new URL("../../src/function/core/application/run-product-function-prepared-attempt-seize.ts", import.meta.url),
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
  stageIdempotencyKey: "pfp:stage-function:008-seize",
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
  stageIdempotencyKey: "pfp:stage-contracts:008-seize",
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
  stageIdempotencyKey: "pfp:stage-input:008-seize",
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
  stageIdempotencyKey: "pfp:stage-model:008-seize",
}) satisfies RecordProductFunctionPreparationStageInput;
const BINDING_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const PREPARED_FINGERPRINT = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  bindingDigest: BINDING_DIGEST,
  preparedFingerprint: PREPARED_FINGERPRINT,
  stageIdempotencyKey: "pfp:finalize:008-seize",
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
  idempotencyKey: "pfr:run:008-seize",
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
  writeIdempotencyKey: "pfr:prompt-write:008-seize",
  stageIdempotencyKey: "pfp:prompt:008-seize",
  structuredMode: Object.freeze({ kind: "none" as const }),
  connectMs: 1000,
  idleMs: 2000,
  totalMs: 30000,
  attemptIdempotencyKey: "pfp:attempt:008-seize",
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
const INTENT = Object.freeze({
  disposition: "existing_attempt" as const,
  newOperationCount: 0 as const,
  newAttemptCount: 0 as const,
});
const REQUEST = Object.freeze({
  schemaVersion: 1 as const,
  callId: "call-008-seize",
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
const DRIFT_REQUEST = Object.freeze({
  ...REQUEST,
  callId: "call-008-seize-drift",
});
const RESOURCE_OWNER = Object.freeze({
  appId: "prologue.prompt.seize.008",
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

function wireFromBody(label: string) {
  const body = new TextEncoder().encode(label);
  const prefix = new TextEncoder().encode("prologue-provider-wire-body-v1\0");
  const digestInput = new Uint8Array(prefix.byteLength + body.byteLength);
  digestInput.set(prefix);
  digestInput.set(body, prefix.byteLength);
  const bodyDigest = sha256Digest(digestInput);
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

type HarnessOptions = Readonly<{
  readonly transformPrepared?: (input: unknown) => unknown;
  readonly validateWire?: (input: unknown) => unknown;
}>;

function objectRecord(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected object fixture");
  }
  return value as Readonly<Record<string, unknown>>;
}

function transformPreparedValue(
  input: unknown,
  transform: (value: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>,
): unknown {
  const envelope = objectRecord(input);
  if (envelope.status !== "ok") return input;
  return Object.freeze({
    ...envelope,
    value: Object.freeze(transform(objectRecord(envelope.value))),
  });
}

function makeHarness(modelProbe?: ModelPortProbe, options: HarnessOptions = {}) {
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
  let citePrepareCalls = 0;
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
  let executeCalls = 0;
  let innerHostCalls = 0;
  let outerHostCalls = 0;
  let innerCompileCalls = 0;
  let outerCompileCalls = 0;
  const citeAdapter = Object.freeze({
    prepare: (input: unknown) => {
      citePrepareCalls += 1;
      void input;
      return wireFromBody("{\"ok\":true}");
    },
    execute: () => {
      executeCalls += 1;
      throw new Error("execute must not run");
    },
  });
  const adapter = Object.freeze({
    prepare: (input: unknown) => {
      prepareCalls += 1;
      const callId = typeof input === "object" && input !== null
        ? Object.getOwnPropertyDescriptor(input, "callId")?.value
        : undefined;
      return wireFromBody(callId === "call-008-seize-drift" ? "{\"ok\":false}" : "{\"ok\":true}");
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
  const probedIntentProfilePrepare = modelProbe
    ? instrumentModelPort(intentProfilePrepare, modelProbe.method, modelProbe)
    : intentProfilePrepare;
  const consumedIntentProfilePrepare = options.transformPrepared
    ? Object.freeze({
        async prepare(input: unknown) {
          return options.transformPrepared?.(
            await probedIntentProfilePrepare.prepare.call(probedIntentProfilePrepare, input),
          );
        },
        execute(input: unknown) {
          return probedIntentProfilePrepare.execute.call(probedIntentProfilePrepare, input);
        },
      })
    : probedIntentProfilePrepare;
  const ownerWireValidation = createProviderWireRequestValidationAdapterV1();
  let validationCalls = 0;
  let validationReceiverMatches = true;
  const providerWireRequestValidation = Object.freeze({
    validate(input: unknown) {
      validationCalls += 1;
      validationReceiverMatches = validationReceiverMatches && this === providerWireRequestValidation;
      return options.validateWire
        ? options.validateWire.call(providerWireRequestValidation, input)
        : ownerWireValidation.validate(input);
    },
  });
  return Object.freeze({
    begin: createProductFunctionRunBegin({ operation: operations }),
    fence: createProductFunctionRunFence({ operation: operations }),
    seize: createProductFunctionRunPreparedAttemptSeize({
      operation: operations,
      intentProfilePrepare: consumedIntentProfilePrepare,
      providerWireRequestValidation,
    }),
    intentProfilePrepare: probedIntentProfilePrepare,
    cite: createProductFunctionRunPreparedAttemptCite({
      operation: operations,
      requestPrepare: createPreparedAttemptRequestPrepare({ adapter: citeAdapter }),
      dispatchIntent: Object.freeze({
        compileModelDispatchPrepare: compileModelDispatchPrepareIntentV1,
      }),
      dispatchRoute: createModelDispatchRoutePrepare({
        compile: Object.freeze({
          compileModelDispatchRoute: compileModelDispatchRouteIntentV1,
        }),
      }),
    }),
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
    anotherPersist: () => createProductFunctionRunPreparedAttemptSeal({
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
    citePrepareCounts: () => citePrepareCalls,
    executeCounts: () => executeCalls,
    innerHostCounts: () => innerHostCalls,
    outerHostCounts: () => outerHostCalls,
    innerCompileCounts: () => innerCompileCalls,
    outerCompileCounts: () => outerCompileCalls,
    validationCounts: () => validationCalls,
    validationReceiverMatches: () => validationReceiverMatches,
    providerWireRequestValidation,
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
    stageIdempotencyKey: "pfp:fence-builder:008-seize",
  });
  if (fenced.status !== "ok") {
    throw new Error("expected fence ok");
  }
  return fenced.value;
}

async function seedCited(
  harness: ReturnType<typeof makeHarness>,
  routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1",
  authScheme: "bearer" | "x-api-key",
) {
  const fenced = await seedFenced(harness);
  const sealed = await harness.persist.persist({
    operationRef: fenced.operationRef,
    ...ASSEMBLE,
  });
  if (sealed.status !== "ok") {
    throw new Error("expected seal ok");
  }
  const cited = await harness.cite.persist({
    operationRef: sealed.value.operationRef,
    intent: INTENT,
    request: REQUEST,
    stageIdempotencyKey: "pfp:request:008-seize",
    prepareIdempotencyKey: "pfp:dispatch-prepare:008-seize",
    routeKey,
    routeIdempotencyKey: "pfp:dispatch-route:008-seize",
    method: "POST",
    authScheme,
    authIdempotencyKey: "pfp:dispatch-auth:008-seize",
    headerIdempotencyKey: "pfp:dispatch-header:008-seize",
    profileIdempotencyKey: "pfp:dispatch-profile:008-seize",
  });
  if (cited.status !== "ok") {
    throw new Error("expected cite ok");
  }
  return cited.value;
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

function seizeInput(operationRef: unknown, routeKey: string, extra: Record<string, unknown> = {}) {
  return Object.freeze({
    ...COMPILE,
    operationRef,
    request: REQUEST,
    routeKey,
    ...extra,
  });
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

function hostileRef(kind: string, variant: string, original: unknown): unknown {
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
  if (variant === "route-id") return Object.freeze({ ...base, id: "mnrp:wrong-route" });
  if (variant === "route-revision") {
    const id = typeof original === "object" && original !== null
      ? Object.getOwnPropertyDescriptor(original, "id")?.value
      : undefined;
    return Object.freeze({ ...base, id, revision: 2 });
  }
  throw new Error(`unknown ref variant ${variant}`);
}

vi.mock("../../src/kernel/core/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/kernel/core/index.js")>();
  return {
    ...actual,
    decodeExactRefV1(input: unknown, kind: string) {
      const immediateCaller = (new Error().stack ?? "").split("\n")[2] ?? "";
      const directOwner = immediateCaller
        .match(/src\/function\/core\/application\/run-product-function-prepared-attempt-([a-z]+)\.ts/)?.[1];
      if (!REF_FAULT.active || directOwner !== "seize") return actual.decodeExactRefV1(input, kind);
      REF_FAULT.calls += 1;
      if (REF_FAULT.calls !== REF_FAULT.site) return actual.decodeExactRefV1(input, kind);
      if (REF_FAULT.variant === "capture") {
        const result = actual.decodeExactRefV1(input, kind);
        REF_FAULT.capturedInput = input;
        REF_FAULT.capturedValue = result.status === "ok" ? result.value : undefined;
        return result;
      }
      REF_FAULT.injected += 1;
      return actual.decodeExactRefV1(hostileRef(kind, REF_FAULT.variant, input), kind);
    },
  };
});

const HOSTILE_REF_VARIANTS = Object.freeze([
  "wrong-kind", "extra", "symbol", "accessor", "hidden", "empty", "illegal", "overlong",
  "surrogate", "revision-zero", "revision-fraction",
] as const);
const REF_SITE_CASES = Object.freeze(Array.from({ length: 1 }, (_unused, index) => index + 1)
  .flatMap((site) => [...HOSTILE_REF_VARIANTS, "route-id", "route-revision"].map((variant) => Object.freeze({ site, variant }))));

async function invokeRefOwner(harness: ReturnType<typeof makeHarness>) {
  const cited = await seedCited(harness, OPENAI, "bearer");
  return harness.seize.prepare(seizeInput(cited.operationRef, OPENAI));
}

describe("WO-ITEM-05-008-SEIZE createProductFunctionRunPreparedAttemptSeize", () => {
  it.each(MODEL_PORT_MODES)("Model Port intentProfilePrepare.prepare parity: %s", async (mode) => {
    const probe = createModelPortProbe("prepare", mode);
    const harness = makeHarness(probe);
    expectModelPortOutcome(await invokeRefOwner(harness), mode);
    expectModelPortProbe(probe);
    expect(harness.prepareCounts()).toBe(mode === "sync" || mode === "thenable" ? 1 : 0);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it.each(MODEL_PORT_MODES)("Model Port intentProfilePrepare.execute parity: %s", async (mode) => {
    const probe = createModelPortProbe("execute", mode);
    const harness = makeHarness(probe);
    const result = await harness.seize.execute(seizeInput(Object.freeze({
      kind: "operation",
      id: LEGAL_BEGIN.operationId,
      revision: 17,
    }), OPENAI));
    expectModelPortOutcome(result, mode, "model-input-invalid");
    expectModelPortProbe(probe);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it.each(REF_SITE_CASES)("rejects runtime hostile profile ref: $variant", async ({ site, variant }) => {
    Object.assign(REF_FAULT, { active: true, site, calls: 0, injected: 0, variant });
    const harness = makeHarness();
    expect(await invokeRefOwner(harness)).toEqual(RECONCILE);
    expect(REF_FAULT.calls).toBe(1);
    expect(REF_FAULT.injected).toBe(1);
    expect(harness.prepareCounts()).toBe(1);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
    REF_FAULT.active = false;
  });

  it("own keys are prepare and execute", () => {
    const harness = makeHarness();
    expect(Reflect.ownKeys(harness.seize)).toEqual(["prepare", "execute"]);
  });

  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero prepare and compile", async () => {
    const harness = makeHarness();
    const operationRef = Object.freeze({
      kind: "operation" as const,
      id: LEGAL_BEGIN.operationId,
      revision: 17,
    });
    expect(await harness.seize.prepare(seizeInput(operationRef, OPENAI, { execute: true }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.seize.prepare(seizeInput(operationRef, OPENAI, { origin: "x" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.seize.prepare(seizeInput(operationRef, OPENAI, { path: "/v1" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.seize.prepare(seizeInput(operationRef, OPENAI, { url: "x" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.seize.prepare(seizeInput(operationRef, OPENAI, { authorization: "Bearer x" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.seize.prepare(seizeInput(operationRef, OPENAI, { operationId: "pfop:new" }))).toEqual(NOT_EXECUTABLE);
    expect(await harness.seize.prepare(Object.freeze({
      ...COMPILE,
      operationRef,
      request: REQUEST,
    }))).toEqual(NOT_EXECUTABLE);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("prepares openai and anthropic after cite with live profile matching durable", async () => {
    const openaiHarness = makeHarness();
    const citedOpenai = await seedCited(openaiHarness, OPENAI, "bearer");
    const openai = await openaiHarness.seize.prepare(seizeInput(citedOpenai.operationRef, OPENAI));
    expect(openai.status).toBe("ok");
    if (openai.status !== "ok") return;
    expect(openai.value.runStage).toBe("prompt_persisted");
    expect(openai.value.phase).toBe("prepare");
    expect(openai.value.attempt).toEqual({
      disposition: "existing_attempt",
      newOperationCount: 0,
      newAttemptCount: 0,
    });
    expect(openai.value.intent).toEqual({
      disposition: "existing_attempt",
      newOperationCount: 0,
      newAttemptCount: 0,
    });
    expect(openai.value.providerEffect).toBe(0);
    expect(openai.value.requestBodyDigest).toBe(citedOpenai.request.requestBodyDigest);
    expect(ownDigest(openai.value.request)).toBe(openai.value.requestBodyDigest);
    expect(openai.value.profileRef).toEqual({
      kind: "model-network-route-profile",
      id: "mnrp:openai.chat-completions.v1",
      revision: 1,
    });
    expect(openai.value.profile).toEqual({
      phase: "prepare",
      routeKey: "openai.chat-completions.v1",
      method: "POST",
      authScheme: "bearer",
      headerName: "content-type",
      headerValue: "application/json",
      providerEffect: 0,
    });
    expect(openai.value.routeKey).toBe(openai.value.profile.routeKey);
    expect(openai.value.headerName).toBe("content-type");
    expect(openai.value.headerValue).toBe("application/json");
    expect(openaiHarness.prepareCounts()).toBe(1);
    expect(openaiHarness.innerCompileCounts()).toBe(1);
    expect(openaiHarness.outerCompileCounts()).toBe(1);
    expect(openaiHarness.validationCounts()).toBe(1);
    expect(openaiHarness.validationReceiverMatches()).toBe(true);
    expect(openaiHarness.executeCounts()).toBe(0);
    expect(openaiHarness.innerHostCounts()).toBe(0);
    expect(openaiHarness.outerHostCounts()).toBe(0);

    const anthropicHarness = makeHarness();
    const citedAnthropic = await seedCited(anthropicHarness, ANTHROPIC, "x-api-key");
    const anthropic = await anthropicHarness.seize.prepare(seizeInput(citedAnthropic.operationRef, ANTHROPIC));
    expect(anthropic.status).toBe("ok");
    if (anthropic.status !== "ok") return;
    expect(anthropic.value.requestBodyDigest).toBe(citedAnthropic.request.requestBodyDigest);
    expect(anthropic.value.profileRef.id).toBe("mnrp:anthropic.messages.v1");
    expect(anthropic.value.profile).toEqual({
      phase: "prepare",
      routeKey: "anthropic.messages.v1",
      method: "POST",
      authScheme: "x-api-key",
      headerName: "content-type",
      headerValue: "application/json",
      providerEffect: 0,
    });
    expect(anthropicHarness.prepareCounts()).toBe(1);
    expect(anthropicHarness.innerCompileCounts()).toBe(1);
    expect(anthropicHarness.outerCompileCounts()).toBe(1);
    expect(anthropicHarness.validationCounts()).toBe(1);
    expect(anthropicHarness.executeCounts()).toBe(0);
  });

  it("sealed without cite is RECONCILIATION_REQUIRED with zero prepare", async () => {
    const harness = makeHarness();
    const fenced = await seedFenced(harness);
    const sealed = await harness.persist.persist({
      operationRef: fenced.operationRef,
      ...ASSEMBLE,
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") return;
    expect(await harness.seize.prepare(seizeInput(sealed.value.operationRef, OPENAI))).toEqual(RECONCILE);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.validationCounts()).toBe(0);
  });

  it("routeKey drift after cite is RECONCILIATION_REQUIRED with zero prepare", async () => {
    const harness = makeHarness();
    const cited = await seedCited(harness, OPENAI, "bearer");
    expect(await harness.seize.prepare(seizeInput(cited.operationRef, ANTHROPIC))).toEqual(RECONCILE);
    expect(await harness.seize.prepare(
      seizeInput(cited.operationRef, "openai-compatible.chat-completions.v1"),
    )).toEqual(RECONCILE);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.validationCounts()).toBe(0);
  });

  it("digest drift after cite is RECONCILIATION_REQUIRED after one prepare", async () => {
    const harness = makeHarness();
    const cited = await seedCited(harness, OPENAI, "bearer");
    expect(await harness.seize.prepare(Object.freeze({
      ...COMPILE,
      operationRef: cited.operationRef,
      request: DRIFT_REQUEST,
      routeKey: OPENAI,
    }))).toEqual(RECONCILE);
    expect(harness.prepareCounts()).toBe(1);
    expect(harness.innerCompileCounts()).toBe(1);
    expect(harness.outerCompileCounts()).toBe(1);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
    expect(harness.validationCounts()).toBe(1);
  });

  it.each([
    ["null", () => null],
    ["empty", () => Object.freeze({})],
    ["accessor", (request: unknown) => Object.defineProperty({ ...objectRecord(request) }, "body", {
      enumerable: true,
      get: () => {
        throw new Error("wire accessor must not run");
      },
    })],
    ["throwing-proxy", (request: unknown) => new Proxy(objectRecord(request), {
      ownKeys() {
        throw new Error("wire ownKeys trap");
      },
    })],
    ["revoked-proxy", (request: unknown) => {
      const revocable = Proxy.revocable(objectRecord(request), {});
      revocable.revoke();
      return revocable.proxy;
    }],
    ["descriptor-proxy", () => {
      const target = Object.defineProperty({}, "locked", {
        configurable: false,
        enumerable: true,
        value: true,
      });
      return new Proxy(target, { ownKeys: () => [] });
    }],
    ["unknown-key", (request: unknown) => Object.freeze({ ...objectRecord(request), unknown: true })],
  ] as const)("rejects foreign success wire request %s through the real Model owner adapter", async (_name, mutate) => {
    const harness = makeHarness(undefined, {
      transformPrepared: (input) => transformPreparedValue(input, (value) => Object.freeze({
        ...value,
        request: mutate(value.request),
      })),
    });
    const cited = await seedCited(harness, OPENAI, "bearer");
    expect(await harness.seize.prepare(seizeInput(cited.operationRef, OPENAI))).toEqual(RECONCILE);
    expect(harness.prepareCounts()).toBe(1);
    expect(harness.validationCounts()).toBe(1);
    expect(harness.validationReceiverMatches()).toBe(true);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("binds adapter, foreign, and durable body digests as two independent equalities", async () => {
    const adapterDrift = wireFromBody("{\"adapter\":\"drift\"}").request;
    const caseA = makeHarness(undefined, {
      transformPrepared: (input) => transformPreparedValue(input, (value) => Object.freeze({
        ...value,
        request: adapterDrift,
      })),
    });
    const citedA = await seedCited(caseA, OPENAI, "bearer");
    expect(await caseA.seize.prepare(seizeInput(citedA.operationRef, OPENAI))).toEqual(RECONCILE);
    expect(caseA.validationCounts()).toBe(1);

    const sharedDrift = wireFromBody("{\"foreign\":\"drift\"}").request;
    const caseB = makeHarness(undefined, {
      transformPrepared: (input) => transformPreparedValue(input, (value) => Object.freeze({
        ...value,
        request: sharedDrift,
        requestBodyDigest: sharedDrift.bodyDigest,
      })),
    });
    const citedB = await seedCited(caseB, OPENAI, "bearer");
    expect(await caseB.seize.prepare(seizeInput(citedB.operationRef, OPENAI))).toEqual(RECONCILE);
    expect(caseB.validationCounts()).toBe(1);
    for (const harness of [caseA, caseB]) {
      expect(harness.prepareCounts()).toBe(1);
      expect(harness.executeCounts()).toBe(0);
      expect(harness.innerHostCounts()).toBe(0);
      expect(harness.outerHostCounts()).toBe(0);
    }
  });

  it.each([
    ["error", () => Object.freeze({ status: "error" as const })],
    ["extra", (input: unknown) => Object.freeze({ status: "ok" as const, value: input, bodyDigest: ownDigest(input), extra: true })],
    ["missing", (input: unknown) => Object.freeze({ status: "ok" as const, value: input })],
    ["symbol", (input: unknown) => {
      const result = { status: "ok" as const, value: input, bodyDigest: ownDigest(input) };
      Object.defineProperty(result, Symbol("extra"), { enumerable: true, value: true });
      return result;
    }],
    ["accessor", () => Object.defineProperty({}, "status", {
      enumerable: true,
      get: () => {
        throw new Error("adapter accessor must not run");
      },
    })],
    ["throwing-proxy", () => new Proxy({}, {
      getOwnPropertyDescriptor() {
        throw new Error("adapter descriptor trap");
      },
    })],
    ["invalid-status", (input: unknown) => Object.freeze({ status: "maybe", value: input, bodyDigest: ownDigest(input) })],
    ["invalid-digest", (input: unknown) => Object.freeze({ status: "ok" as const, value: input, bodyDigest: "sha256:x" })],
  ] as const)("fail-closes malformed narrow validation envelope %s", async (_name, validateWire) => {
    const harness = makeHarness(undefined, { validateWire });
    const cited = await seedCited(harness, OPENAI, "bearer");
    expect(await harness.seize.prepare(seizeInput(cited.operationRef, OPENAI))).toEqual(RECONCILE);
    expect(harness.prepareCounts()).toBe(1);
    expect(harness.validationCounts()).toBe(1);
    expect(harness.executeCounts()).toBe(0);
  });

  it("never reads inside the adapter-owned opaque success value", async () => {
    const opaque = new Proxy(Object.freeze({}), {
      get() {
        throw new Error("opaque value must not be read");
      },
      ownKeys() {
        throw new Error("opaque value must not be reflected");
      },
    });
    const harness = makeHarness(undefined, {
      validateWire: (input) => Object.freeze({
        status: "ok" as const,
        value: opaque,
        bodyDigest: ownDigest(input),
      }),
    });
    const cited = await seedCited(harness, OPENAI, "bearer");
    const result = await harness.seize.prepare(seizeInput(cited.operationRef, OPENAI));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.request).toBe(opaque);
    expect(harness.validationCounts()).toBe(1);
  });

  it("requires the exact three-key factory and keeps invalid dependencies side-effect free", () => {
    const harness = makeHarness();
    const valid = Object.freeze({
      operation: harness.operations,
      intentProfilePrepare: harness.intentProfilePrepare,
      providerWireRequestValidation: harness.providerWireRequestValidation,
    });
    const symbol = { ...valid };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const accessor = { ...valid };
    Object.defineProperty(accessor, "providerWireRequestValidation", {
      enumerable: true,
      get: () => {
        throw new Error("factory accessor must not run");
      },
    });
    const hostile = new Proxy(valid, {
      ownKeys() {
        throw new Error("factory ownKeys trap");
      },
    });
    for (const candidate of [
      Object.freeze({ operation: valid.operation, intentProfilePrepare: valid.intentProfilePrepare }),
      Object.freeze({ ...valid, extra: true }),
      symbol,
      accessor,
      hostile,
      Object.freeze({ ...valid, providerWireRequestValidation: Object.freeze({ validate: false }) }),
    ]) {
      expect(() => createProductFunctionRunPreparedAttemptSeize(candidate)).toThrowError(
        expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }),
      );
    }
    expect(harness.validationCounts()).toBe(0);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
  });

  it("010-D failure maps MODEL_INPUT_INVALID after cite with zero compile", async () => {
    const harness = makeHarness();
    const cited = await seedCited(harness, OPENAI, "bearer");
    expect(await harness.seize.prepare(Object.freeze({
      ...COMPILE,
      operationRef: cited.operationRef,
      policy: Object.freeze({
        ...COMPILE.policy,
        tools: Object.freeze([{ name: "search" }]),
      }),
      request: REQUEST,
      routeKey: OPENAI,
    }))).toEqual(RESOLUTION_FAILED);
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
  });

  it("execute maps MODEL_INPUT_INVALID and leaves 010-I execute unreachable", async () => {
    const harness = makeHarness();
    expect(await harness.seize.execute(seizeInput(Object.freeze({
      kind: "operation",
      id: LEGAL_BEGIN.operationId,
      revision: 17,
    }), OPENAI))).toEqual(RESOLUTION_FAILED);
    expect(harness.intentProfilePrepare.execute(Object.freeze({}))).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.prepareCounts()).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("source stays in function/kernel and does not wrap weld", () => {
    expect(SOURCE).toContain("createProductFunctionRunPreparedAttemptSeize");
    expect(SOURCE).toContain("createProductFunctionRunPreparedAttemptPeek");
    expect(SOURCE).toContain("intentProfilePrepare");
    expect(SOURCE).toContain("existing_attempt");
    expect(SOURCE).toContain("providerEffect");
    expect(SOURCE).toContain("profileRef");
    expect(SOURCE).toContain("headerName");
    expect(SOURCE).toContain("headerValue");
    expect(SOURCE).toContain("requestBodyDigest");
    expect(SOURCE).not.toContain("createProductFunctionRunPreparedAttemptWeld");
    expect(SOURCE).not.toContain("createProductFunctionRunPreparedAttemptConfirm");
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
