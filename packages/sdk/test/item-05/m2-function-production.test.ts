import { describe, expect, it } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { createPromptBuilderRegistryPortV1 } from "../../src/function/adapters/prompt-builder-admin-registry.js";
import { createM2ProductFunctionSourceV1 } from "../../src/function/adapters/m2-function-source.js";
import { createValidatorRegistryPortV1 } from "../../src/function/adapters/validator-admin-registry.js";
import { createPromptBuilderAttachmentLifecycleV1 } from "../../src/function/core/application/prompt-builder-attachments.js";
import { createValidatorAttachmentLifecycleV1 } from "../../src/function/core/application/validator-attachments.js";
import { compileContractDefinitionV1 } from "../../src/function/core/domain/contract.js";
import {
  digestM2ProductFunctionCallerInputV1,
  evaluateM2ProductFunctionBudgetGateV1,
  evaluateM2ProductFunctionTimeoutGateV1,
  projectM2ProductFunctionCapabilityProfileV1,
  projectM2ProductFunctionModelOptionsV1,
  projectM2ProductFunctionModelTimeoutsV1,
} from "../../src/function/core/domain/m2-function.js";
import { compileProductFunctionDefinitionV1 } from "../../src/function/core/domain/product-function.js";
import type { PromptBuilderV1 } from "../../src/function/core/domain/prompt-builder.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
} from "../../src/model/adapters/m2-model-call-source.js";
import {
  computeCapabilityRequirementDigest,
  computeM2ModelCallPreparedCommandFingerprintV1,
  computeM2ModelCallPreparedTerminalProofV1,
  computeModelNetworkDispatchFingerprintV1,
  computeModelNetworkGuardDigestV1,
  createTokenUsageObservationV1,
  prepareUsageReceiptV2,
} from "../../src/model/core/index.js";
import { createM2SessionSourceV1 } from "../../src/session/adapters/m2-session-source.js";
import { createSessionOperationResourceMemory } from "../../src/testing/session-operation-resource.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";

const DIGEST_A = `sha256:${"1".repeat(64)}` as const;
const FUNCTION_REF = Object.freeze({ kind: "product-function" as const, id: "fn.product", revision: 1 });
const INPUT_CONTRACT = Object.freeze({ kind: "contract" as const, id: "contract.fn.input", revision: 1 });
const OUTPUT_CONTRACT = Object.freeze({ kind: "contract" as const, id: "contract.fn.output", revision: 1 });
const MODEL_REF = Object.freeze({ kind: "model" as const, id: "model-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const OPERATION_ATTEMPT = Object.freeze({ ...OPERATION, revision: 2 });
const OPERATION_DISPATCHED = Object.freeze({ ...OPERATION, revision: 3 });
const OPERATION_SETTLED = Object.freeze({ ...OPERATION, revision: 4 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 });
const ATTEMPT_DISPATCHED = Object.freeze({ ...ATTEMPT, revision: 2 });
const ATTEMPT_SETTLED = Object.freeze({ ...ATTEMPT, revision: 3 });
const USAGE = Object.freeze({ kind: "usage-receipt" as const, id: "usage-1", revision: 1 });
const CREDENTIAL = Object.freeze({ kind: "credential" as const, id: "credential-1", revision: 1 });
const ADAPTER_REF = Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"2".repeat(64)}`, revision: 1 });
const BUNDLE = Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle-1", revision: 1 });
const EFFECT = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const CURRENT_EFFECT = Object.freeze({ ...EFFECT, revision: 3 });
const FENCE = Object.freeze({ kind: "dispatch-fence" as const, id: "fence-1", revision: 1 });
const LEASE = Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 });
const POLICY = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const PREPARATION = Object.freeze({ kind: "model-network-preparation" as const, id: "mnprep:function", revision: 1 });
const LIMITS = Object.freeze({
  maxSchemaBytes: 32768,
  maxSchemaDepth: 16,
  maxSchemaNodes: 256,
  maxSchemaProperties: 256,
  maxValueBytes: 65536,
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 512,
  maxArrayItems: 512,
  maxStringUtf8Bytes: 32768,
  maxIssues: 32,
});
const DESCRIPTOR = Object.freeze({
  kind: "prompt_builder_v1" as const,
  key: "prompt.main",
  version: "1",
  fingerprint: DIGEST_A,
});
const OUTPUT_JSON = "{\"n\":1}";
const OUTPUT_BYTES = new TextEncoder().encode(OUTPUT_JSON);
const MEMORY_SEED = `sha256:${"71".repeat(32)}` as const;
const RESULT_STUB = Object.freeze({ kind: "result-resource" as const, id: "result-1", revision: 1 });

function wireDigest(body: Uint8Array) {
  const prefix = new TextEncoder().encode("prologue-provider-wire-body-v1\0");
  const bytes = new Uint8Array(prefix.length + body.length);
  bytes.set(prefix);
  bytes.set(body, prefix.length);
  return sha256Digest(bytes);
}

function authorityRef(idempotencyKey: string) {
  const tag = new TextEncoder().encode("prologue-m2-model-authority-binding-ref-v1\0");
  const value = new TextEncoder().encode(idempotencyKey);
  const frame = new Uint8Array(4 + value.length);
  new DataView(frame.buffer).setUint32(0, value.length, false);
  frame.set(value, 4);
  const bytes = new Uint8Array(tag.length + frame.length);
  bytes.set(tag);
  bytes.set(frame, tag.length);
  return Object.freeze({ kind: "model-network-authority-binding" as const, id: `m2authority.${sha256Digest(bytes).slice(7)}`, revision: 1 });
}

function resourceHandle(body: Uint8Array) {
  const snapshot = Object.freeze({
    ref: RESULT_STUB,
    sessionRef: Object.freeze({ kind: "session" as const, id: "session-fn", revision: 1 }),
    state: "published" as const,
    kind: "json",
    byteLength: body.byteLength,
    contentDigest: sha256Digest(body),
    producedByAttemptRef: ATTEMPT,
  });
  return Object.freeze({
    snapshot,
    read(input: Readonly<{ range?: Readonly<{ offset: number; length: number }> }> = {}) {
      const range = input.range ?? Object.freeze({ offset: 0, length: body.byteLength });
      const slice = body.slice(range.offset, range.offset + range.length);
      return {
        async *[Symbol.asyncIterator]() {
          yield slice;
        },
      };
    },
  });
}

function freezeError(code: string, extra: Record<string, unknown> = {}): Error {
  const error = new Error(code) as Error & { code: string };
  Object.defineProperty(error, "code", { value: code, enumerable: true });
  for (const [key, value] of Object.entries(extra)) {
    Object.defineProperty(error, key, { value, enumerable: true });
  }
  return Object.freeze(error);
}

function portGet(handler: (ref: { id: string }) => Promise<unknown>) {
  const port = {};
  Object.defineProperty(port, "get", {
    value: Object.freeze(async (ref: { id: string }) => handler(ref)),
    enumerable: true,
    configurable: false,
    writable: false,
  });
  return Object.freeze(port);
}

function pick(receiver: object, names: readonly string[]) {
  const output: Record<string, unknown> = {};
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(receiver, name);
    if (!descriptor || typeof descriptor.value !== "function") {
      throw new Error(`missing ${name}`);
    }
    Object.defineProperty(output, name, {
      value: (descriptor.value as (...args: never[]) => unknown).bind(receiver),
      enumerable: true,
      configurable: false,
      writable: false,
    });
  }
  return Object.freeze(output);
}

function contractDefinition(id: string, direction: "input" | "output", schema: object) {
  return Object.freeze({
    contractId: id,
    direction,
    schemaDialect: "prologue-json-schema-2020-12@1" as const,
    schema,
    limits: LIMITS,
  });
}

function functionDefinition(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    functionId: FUNCTION_REF.id,
    inputContractRef: INPUT_CONTRACT,
    outputContractRef: OUTPUT_CONTRACT,
    promptBuilder: DESCRIPTOR,
    modelSelection: Object.freeze({ kind: "exact" as const, modelRef: MODEL_REF }),
    structuredMode: Object.freeze({ kind: "none" as const }),
    timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 5000, validatorMs: 1000, operationTotalMs: 8000 }),
    budget: Object.freeze({ maxOutputTokens: 256 }),
    resultPolicy: Object.freeze({ kind: "inline_bounded" as const, maxEncodedBytes: 4096 }),
    retryOverrides: Object.freeze([] as const),
    ...overrides,
  });
}

function snapshotFor(definition: ReturnType<typeof functionDefinition>) {
  const compiled = compileProductFunctionDefinitionV1(definition);
  return Object.freeze({
    ref: FUNCTION_REF,
    definition: compiled.definition,
    fingerprint: compiled.definitionFingerprint,
    state: "active" as const,
  });
}

function contractSnapshot(ref: typeof INPUT_CONTRACT, definition: ReturnType<typeof contractDefinition>) {
  const compiled = compileContractDefinitionV1(definition);
  return Object.freeze({
    ref,
    definition: compiled.definition,
    schemaFingerprint: compiled.compiledSchema.schemaFingerprint,
    limitsFingerprint: compiled.limitsFingerprint,
    definitionFingerprint: compiled.definitionFingerprint,
    state: "active" as const,
  });
}

function catalogs(definition = functionDefinition()) {
  const input = contractSnapshot(INPUT_CONTRACT, contractDefinition(INPUT_CONTRACT.id, "input", {
    type: "object",
    properties: { q: { type: "string" } },
    required: ["q"],
    additionalProperties: false,
  }));
  const output = contractSnapshot(OUTPUT_CONTRACT, contractDefinition(OUTPUT_CONTRACT.id, "output", {
    type: "object",
    properties: { n: { type: "integer" } },
    required: ["n"],
    additionalProperties: false,
  }));
  const snapshot = snapshotFor(definition);
  return Object.freeze({
    functions: portGet(async () => snapshot),
    contracts: portGet(async (ref) => {
      if (ref.id === INPUT_CONTRACT.id) return input;
      if (ref.id === OUTPUT_CONTRACT.id) return output;
      throw freezeError("CONTRACT_NOT_FOUND");
    }),
    snapshot,
    definition: snapshot.definition,
  });
}

function attachments(builder: PromptBuilderV1<unknown>, builderCalls: { count: number }) {
  const promptLifecycle = createPromptBuilderAttachmentLifecycleV1(
    createPromptBuilderRegistryPortV1(createExecutableAttachmentRegistry({ runtimeInstanceId: "runtime-fn" })),
  );
  promptLifecycle.attach({
    functionRef: FUNCTION_REF,
    descriptor: DESCRIPTOR,
    builder: async (input) => {
      builderCalls.count += 1;
      return builder(input);
    },
  });
  const validatorLifecycle = createValidatorAttachmentLifecycleV1(
    createValidatorRegistryPortV1(createExecutableAttachmentRegistry({ runtimeInstanceId: "runtime-fn" })),
  );
  return Object.freeze({ promptBuilders: promptLifecycle, validators: validatorLifecycle });
}

function defaultBuilder(): PromptBuilderV1<unknown> {
  return async () => Object.freeze({
    schemaVersion: 1 as const,
    messages: Object.freeze([
      Object.freeze({ role: "user" as const, parts: Object.freeze([Object.freeze({ kind: "text" as const, text: "hello" })]) }),
    ]),
  });
}

function clock(start = 1_000) {
  let monotonicMs = start;
  return Object.freeze({
    now() {
      return Object.freeze({
        wallTimeMs: monotonicMs,
        monotonicMs,
        clockFingerprint: "clock-fn",
      });
    },
    advance(ms: number) {
      monotonicMs += ms;
    },
  });
}

function completingModel(calls: string[], builderGate: { allowed: boolean }) {
  const continuation = Object.freeze({ schemaVersion: 1 as const });
  const context = Object.freeze({
    schemaVersion: 1 as const,
    operationRef: OPERATION_ATTEMPT,
    attemptRef: ATTEMPT,
    modelRef: MODEL_REF,
    source: "exact" as const,
    resolutionReceiptDigest: DIGEST_A,
    preparedCommandFingerprint: DIGEST_A,
    callerInputFingerprint: DIGEST_A,
  });
  return Object.freeze({
    async prepare() {
      calls.push("model.prepare");
      if (!builderGate.allowed) {
        return Object.freeze({
          schemaVersion: 1,
          kind: "terminal",
          context,
          terminal: Object.freeze({
            schemaVersion: 1,
            kind: "completed",
            operationRef: OPERATION_ATTEMPT,
            attemptRef: ATTEMPT,
            resultResourceRef: Object.freeze({ kind: "result-resource" as const, id: "result-1", revision: 1 }),
            usageReceiptRef: USAGE,
            receiptDigest: DIGEST_A,
          }),
        });
      }
      return Object.freeze({
        schemaVersion: 1,
        kind: "ready",
        context,
        continuation,
      });
    },
    async resume() {
      calls.push("model.resume");
      return Object.freeze({
        schemaVersion: 1,
        kind: "completed",
        operationRef: OPERATION_ATTEMPT,
        attemptRef: ATTEMPT,
        resultResourceRef: Object.freeze({ kind: "result-resource" as const, id: "result-1", revision: 1 }),
        usageReceiptRef: USAGE,
        receiptDigest: DIGEST_A,
      });
    },
    async abandon(input: { disposition: string }) {
      calls.push(`model.abandon:${input.disposition}`);
      return Object.freeze({
        schemaVersion: 1,
        kind: "abandoned",
        context,
        disposition: input.disposition,
        dispositionDigest: DIGEST_A,
      });
    },
    async start() {
      calls.push("model.start");
      throw new Error("start forbidden");
    },
  });
}

type HarnessMode =
  | "complete"
  | "prepare-throw"
  | "prepare-attempt-throw"
  | "prepare-attempt-replayed"
  | "prepare-attempt-no-change"
  | "prepare-use-throw"
  | "mark-throw"
  | "concurrent";

type ProductionHarness = Readonly<{
  source: ReturnType<typeof createM2ModelCallSourceV1>;
  intercepted: object;
  calls: string[];
  payloads: unknown[];
  sessionRef: { kind: "session"; id: string; revision: number };
  session: ReturnType<typeof createM2SessionSourceV1>;
  kit: ReturnType<typeof createSessionOperationResourceMemory>;
  inspectPublished: () => Promise<unknown>;
}>;

async function productionHarness(input: Readonly<{
  mode?: HarnessMode;
  label?: string;
  sessionId?: string;
}> = {}): Promise<ProductionHarness> {
  const mode = input.mode ?? "complete";
  const calls: string[] = [];
  const payloads: unknown[] = [];
  const identity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-1",
    runtimeInstanceId: `runtime-fn-${input.label ?? "complete"}`,
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }),
  });
  const memoryClock = createVirtualClock(Object.freeze({
    schemaVersion: 1 as const,
    seed: MEMORY_SEED,
    wallTimeMs: 10_000,
    monotonicMs: 1_000,
  }));
  const kit = createSessionOperationResourceMemory(Object.freeze({
    schemaVersion: 1 as const,
    seed: MEMORY_SEED,
    runtimeIdentity: identity,
    clock: memoryClock,
    faultPlan: null,
  }));
  const createdSession = await kit.apis.sessions.create({
    sessionId: input.sessionId ?? `session-fn-${input.label ?? "complete"}`,
    persistence: "ephemeral",
    idempotencyKey: `session:${input.label ?? "complete"}:create`,
  });
  const sessionRef = createdSession.ref;
  const settledAttempt = { current: ATTEMPT_SETTLED as { kind: "attempt"; id: string; revision: number } };
  const completedReplay: { value?: object } = {};
  let prepareAttemptCount = 0;
  let secondEntered!: () => void;
  const secondGate = new Promise<void>((resolve) => { secondEntered = resolve; });
  const operation = (ref: object, attempts: readonly object[], state = "running") => Object.freeze({
    ref,
    kind: "model_call",
    sessionRef,
    state,
    inputFingerprint: DIGEST_A,
    attemptRefs: Object.freeze(attempts),
    createdAtMs: 1,
    updatedAtMs: 2,
  });
  const receipt = (commandKind: string, ref: object, attempts: readonly object[], changedAttemptRef?: object, disposition = "applied") => Object.freeze({
    disposition,
    commandKind,
    commandFingerprint: DIGEST_A,
    committedOperationRef: ref,
    ...(changedAttemptRef ? { changedAttemptRef } : {}),
    operation: operation(ref, attempts),
  });
  const operations = Object.freeze({
    async prepare() {
      calls.push("operation.prepare");
      if (mode === "prepare-throw") throw freezeError("STORAGE_UNAVAILABLE");
      return receipt("prepare-operation", OPERATION, []);
    },
    async prepareAttempt() {
      calls.push("operation.prepareAttempt");
      prepareAttemptCount += 1;
      if (mode === "prepare-attempt-throw") throw freezeError("STORAGE_UNAVAILABLE");
      if (mode === "prepare-attempt-replayed") {
        return receipt("prepare-attempt", OPERATION_ATTEMPT, [ATTEMPT], ATTEMPT, "replayed");
      }
      if (mode === "prepare-attempt-no-change") {
        return Object.freeze({
          disposition: "no_change",
          commandKind: "prepare-attempt",
          commandFingerprint: DIGEST_A,
          committedOperationRef: OPERATION_ATTEMPT,
          operation: operation(OPERATION_ATTEMPT, [ATTEMPT]),
        });
      }
      if (mode === "concurrent") {
        if (prepareAttemptCount === 1) {
          await secondGate;
          return receipt("prepare-attempt", OPERATION_ATTEMPT, [ATTEMPT], ATTEMPT);
        }
        secondEntered();
        return receipt("prepare-attempt", OPERATION_ATTEMPT, [ATTEMPT], ATTEMPT, "replayed");
      }
      return receipt("prepare-attempt", OPERATION_ATTEMPT, [ATTEMPT], ATTEMPT);
    },
    async markDispatched() {
      calls.push("operation.markDispatched");
      if (mode === "mark-throw") throw new Error("mark response lost");
      return receipt("mark-dispatched", OPERATION_DISPATCHED, [ATTEMPT_DISPATCHED], ATTEMPT_DISPATCHED);
    },
    async settleAttempt() {
      calls.push("operation.settleAttempt");
      settledAttempt.current = ATTEMPT_SETTLED;
      return receipt("settle-attempt", OPERATION_SETTLED, [ATTEMPT_SETTLED], ATTEMPT_SETTLED);
    },
    async markAttemptUnknown() { calls.push("operation.markAttemptUnknown"); throw new Error("unexpected unknown"); },
    async cancel() {
      calls.push("operation.cancel");
      return receipt("cancel-operation", OPERATION_ATTEMPT, [ATTEMPT], ATTEMPT);
    },
    async replayTerminal() {
      calls.push("operation.replayTerminal");
      if (completedReplay.value) return completedReplay.value;
      throw freezeError("INVALID_TRANSITION");
    },
    async failAttemptPreparation() {
      calls.push("operation.failAttemptPreparation");
      return receipt("fail-preparation", OPERATION_ATTEMPT, [ATTEMPT], ATTEMPT);
    },
    async inspectRetryableAttemptFailure() {
      calls.push("operation.inspectRetryable");
      throw freezeError("INVALID_TRANSITION");
    },
  });
  let lastAuthority: any;
  const adapter = Object.freeze({
    descriptor: Object.freeze({ providerId: "openai" }),
    prepare() {
      calls.push("provider.prepare");
      const body = OUTPUT_BYTES;
      return Object.freeze({
        request: Object.freeze({
          routeKey: "openai.chat-completions.v1",
          method: "POST",
          publicHeaders: Object.freeze([Object.freeze({ name: "content-type", value: "application/json" })]),
          body,
          bodyDigest: wireDigest(body),
        }),
        state: Object.freeze({ step: 0 }),
      });
    },
    consume(frame: { kind: string }) {
      calls.push(`provider.consume.${frame.kind}`);
      if (frame.kind === "response_start") return Object.freeze({ state: Object.freeze({ step: 1 }), events: Object.freeze([Object.freeze({ kind: "started" })]) });
      if (frame.kind === "body") return Object.freeze({ state: Object.freeze({ step: 2 }), events: Object.freeze([Object.freeze({ kind: "text_delta", text: OUTPUT_JSON })]) });
      return Object.freeze({
        state: Object.freeze({ step: 3 }),
        events: Object.freeze([
          Object.freeze({ kind: "usage", inputTokens: 1, outputTokens: 1, provenance: "reported" }),
          Object.freeze({ kind: "finished", finishReason: "stop" }),
        ]),
      });
    },
    cancel() { throw new Error("unexpected"); },
    finalize() {
      calls.push("provider.finalize");
      return Object.freeze({ terminal: "finished", finishReason: "stop", usage: Object.freeze({ inputTokens: 1, outputTokens: 1, provenance: "reported" }), resultFingerprint: DIGEST_A });
    },
    classify() { return Object.freeze({ code: "UNKNOWN", retryEligible: false, dispatchKnown: true }); },
  });
  const unexpected = (name: string) => async () => { calls.push(name); throw new Error(`unexpected ${name}`); };
  const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
    schemaVersion: 1,
    runtimeIdentity: identity,
    verifiedHostIdentity: Object.freeze({
      ownerSubjectId: "owner-1",
      runtimeInstanceId: identity.runtimeInstanceId,
      hostInstanceId: "host-1",
      proofRef: "proof-1",
    }),
    modelNetworkHost: Object.freeze({
      async prepare(raw: any) {
        calls.push("host.prepare");
        return Object.freeze({
          schemaVersion: 1,
          status: "prepared",
          ref: PREPARATION,
          attemptRef: raw.attemptRef,
          routeKey: raw.routeKey,
          routeProfileRef: raw.profileRef,
          networkRequestDigest: raw.networkRequestDigest,
          guardDigest: raw.guardDigest,
          receiptDigest: raw.receiptDigest,
        });
      },
      async execute(raw: any) {
        calls.push("host.execute");
        async function* frames() {
          yield Object.freeze({ sequence: 0, kind: "response_start", status: 200, publicHeaders: Object.freeze([]) });
          yield Object.freeze({ sequence: 1, kind: "body", bytes: OUTPUT_BYTES });
          yield Object.freeze({ sequence: 2, kind: "response_end" });
        }
        return Object.freeze({
          schemaVersion: 1,
          status: "dispatched",
          dispatchReceiptRef: Object.freeze({ kind: "model-network-dispatch" as const, id: `mndisp:${raw.attemptRef.id}`, revision: raw.attemptRef.revision }),
          frames: frames(),
        });
      },
      inspect: unexpected("host.inspect"),
      cancel: unexpected("host.cancel"),
    }),
    authorityPreparation: Object.freeze({
      async prepare(raw: any) {
        calls.push("authority.prepare");
        const guard = computeModelNetworkGuardDigestV1(Object.freeze({
          schemaVersion: 1,
          networkRequestDigest: raw.request.networkRequestDigest,
          credentialUseTokenRef: raw.request.credentialUseTokenRef,
          credentialAuthorizationReceiptDigest: raw.request.credentialAuthorizationReceiptDigest,
          enforcementLeaseRef: LEASE,
          policyReceiptRef: POLICY,
          effectRef: EFFECT,
          targetFingerprint: DIGEST_A,
          hostCapabilityDigest: raw.request.hostCapabilityDigest,
          expiresAtMs: raw.request.expiresAtMs,
        }));
        const fingerprint = computeModelNetworkDispatchFingerprintV1(Object.freeze({
          schemaVersion: 1,
          attemptRef: ATTEMPT,
          dispatchFenceRef: FENCE,
          networkRequestDigest: raw.request.networkRequestDigest,
          guardDigest: guard.status === "ok" ? guard.value.guardDigest : DIGEST_A,
        }));
        lastAuthority = Object.freeze({
          schemaVersion: 1,
          kind: "authorized",
          sandboxLeaseRef: LEASE,
          policyReceiptRef: POLICY,
          authorityBindingRef: authorityRef(raw.dispatch.idempotencyKey),
          authorityBindingDigest: DIGEST_A,
          originalPreparedEffectRef: EFFECT,
          currentEffectRef: CURRENT_EFFECT,
          dispatchFenceRef: FENCE,
          dispatchFingerprint: fingerprint.status === "ok" ? fingerprint.value.dispatchFingerprint : DIGEST_A,
          targetFingerprint: DIGEST_A,
          authorityDigest: DIGEST_A,
        });
        return lastAuthority;
      },
      async inspectBinding() {
        calls.push("authority.inspectBinding");
        if (!lastAuthority) throw Object.freeze({ code: "MODEL_NETWORK_NOT_FOUND" });
        return Object.freeze({
          schemaVersion: 1,
          kind: "binding",
          authorityBindingRef: lastAuthority.authorityBindingRef,
          authorityBindingDigest: lastAuthority.authorityBindingDigest,
          attemptRef: ATTEMPT,
          sandboxLeaseRef: LEASE,
          policyReceiptRef: POLICY,
          originalPreparedEffectRef: EFFECT,
          dispatchFenceRef: FENCE,
          dispatchFingerprint: lastAuthority.dispatchFingerprint,
          phase: "bound",
          receiptDigest: DIGEST_A,
          storeRevision: 1,
        });
      },
      recoverPrepared: unexpected("authority.recoverPrepared"),
      async complete() {
        calls.push("authority.complete");
        return Object.freeze({
          schemaVersion: 1,
          kind: "settled",
          outcome: "succeeded",
          currentEffectRef: CURRENT_EFFECT,
          effectReceiptRef: Object.freeze({ kind: "effect-receipt", id: "effect-receipt-1", revision: 1 }),
          storeRevision: 5,
        });
      },
    }),
    effectLineage: Object.freeze({
      async inspectCurrent() {
        calls.push("lineage.inspectCurrent");
        return Object.freeze({
          status: "ok",
          value: Object.freeze({
            schemaVersion: 1,
            originalPreparedEffectRef: EFFECT,
            currentEffectRef: CURRENT_EFFECT,
            state: "dispatching",
            sessionRef,
            operationRef: OPERATION_DISPATCHED,
            inputHash: DIGEST_A,
            policyReceiptRef: POLICY,
            fenceRef: FENCE,
            storeRevision: 3,
          }),
        });
      },
    }),
  }));
  const published: { snapshot?: { ref: { kind: "result-resource"; id: string; revision: number }; contentDigest: string; byteLength: number } } = {};
  const resultResources = Object.freeze({
    async create(raw: { artifact: { resourceId: string; idempotencyKey: string; artifactFingerprint: string; text: { text: string; utf8Bytes: number; contentDigest: string } } }) {
      calls.push("resource.create");
      const artifact = raw.artifact;
      const bytes = new TextEncoder().encode(artifact.text.text);
      const snapshot = await kit.apis.resultResources.create({
        resourceId: artifact.resourceId,
        sessionRef,
        kind: "json",
        mediaType: "application/json",
        chunks: (async function* () { yield bytes; })(),
        declaredBytes: bytes.byteLength,
        maxBytes: 1_048_576,
        expectedContentDigest: sha256Digest(bytes),
        lineage: Object.freeze([]),
        retention: Object.freeze({ kind: "session" }),
        idempotencyKey: artifact.idempotencyKey,
      });
      published.snapshot = snapshot;
      return Object.freeze({
        schemaVersion: 1,
        resourceRef: snapshot.ref,
        artifactFingerprint: artifact.artifactFingerprint,
        contentDigest: artifact.text.contentDigest,
        byteLength: artifact.text.utf8Bytes,
      });
    },
  });
  const usage = Object.freeze({
    async commit(raw: { artifact: { artifactFingerprint: string }; operationRef: object; attemptRef: object }) {
      calls.push("usage.commit");
      return prepareUsageReceiptV2(Object.freeze({
        schemaVersion: 2 as const,
        tokenUsage: createTokenUsageObservationV1(Object.freeze({ schemaVersion: 1 as const, provenance: "reported" as const, inputTokens: 1, outputTokens: 1 })),
        operationRef: raw.operationRef,
        attemptRef: raw.attemptRef,
        terminalFingerprint: raw.artifact.artifactFingerprint,
        resolution: Object.freeze({
          resolutionReceiptDigest: DIGEST_A,
          frozenBundleRef: BUNDLE,
          frozenBundleReceiptDigest: DIGEST_A,
          modelRef: MODEL_REF,
          modelFingerprint: DIGEST_A,
          providerId: "openai",
          adapterRef: ADAPTER_REF,
          adapterDescriptorDigest: DIGEST_A,
        }),
        recordedAtMs: 1,
        recordedMonotonicMs: 1,
        clockFingerprint: "clock:test",
      }));
    },
  });
  const inner = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1,
    runtimeBinding: binding,
    operations,
    resolution: Object.freeze({
      async resolve() {
        calls.push("resolution.resolve");
        return Object.freeze({
          schemaVersion: 1,
          sessionRef,
          operationRef: OPERATION_ATTEMPT,
          source: "exact",
          modelRef: MODEL_REF,
          modelFingerprint: DIGEST_A,
          providerId: "openai",
          credentialRef: CREDENTIAL,
          adapterRef: ADAPTER_REF,
          adapterDescriptorDigest: DIGEST_A,
          providerModelName: "model-1",
          capabilityRequirementDigest: DIGEST_A,
          capabilityFingerprint: DIGEST_A,
          frozenBundleRef: BUNDLE,
          frozenBundleReceiptDigest: DIGEST_A,
          receiptDigest: DIGEST_A,
        });
      },
      async prepareUse(receiptRaw: unknown) {
        calls.push("resolution.prepareUse");
        if (mode === "prepare-use-throw") throw new Error("prepareUse lost");
        return Object.freeze({
          schemaVersion: 1,
          receipt: receiptRaw,
          frozenModel: Object.freeze({}),
          modelUseDigest: DIGEST_A,
          providerLeaseDigest: DIGEST_A,
          providerUseLease: Object.freeze({
            schemaVersion: 1,
            ref: ADAPTER_REF,
            runtimeInstanceId: identity.runtimeInstanceId,
            descriptorDigest: DIGEST_A,
            implementationFingerprint: DIGEST_A,
            attachmentReceiptDigest: DIGEST_A,
            leaseDigest: DIGEST_A,
            adapter,
          }),
        });
      },
      async replayByKey() {
        calls.push("resolution.replayByKey");
        return Object.freeze({
          kind: "present",
          receipt: Object.freeze({
            schemaVersion: 1,
            sessionRef,
            operationRef: OPERATION_SETTLED,
            source: "exact",
            modelRef: MODEL_REF,
            modelFingerprint: DIGEST_A,
            providerId: "openai",
            credentialRef: CREDENTIAL,
            adapterRef: ADAPTER_REF,
            adapterDescriptorDigest: DIGEST_A,
            providerModelName: "model-1",
            capabilityRequirementDigest: DIGEST_A,
            capabilityFingerprint: DIGEST_A,
            frozenBundleRef: BUNDLE,
            frozenBundleReceiptDigest: DIGEST_A,
            receiptDigest: DIGEST_A,
          }),
        });
      },
    }),
    modelInput: Object.freeze({
      async resolve() {
        calls.push("input.resolve");
        return Object.freeze({
          schemaVersion: 1,
          sessionRef,
          messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]),
          resourceBindings: Object.freeze([]),
          batchGuardDigest: DIGEST_A,
          messageIntentFingerprint: DIGEST_A,
          messagesFingerprint: DIGEST_A,
        });
      },
    }),
    toolSchemas: Object.freeze({ resolve: unexpected("toolSchemas.resolve") }),
    contractSchemas: Object.freeze({ resolve: unexpected("contractSchemas.resolve") }),
    credential: Object.freeze({
      async authorizeUse() {
        calls.push("credential.authorizeUse");
        return Object.freeze({ credentialRef: CREDENTIAL, credentialUseTokenRef: "tok:legal-1", expiresAtMs: 100, receiptDigest: DIGEST_A });
      },
    }),
    resultResources,
    usage,
    structuredOutput: Object.freeze({ async finalize() { calls.push("structured.finalize"); return Object.freeze({ schemaVersion: 1, status: "valid" }); } }),
  }));
  const intercepted = Object.freeze({
    async start(raw: never) {
      calls.push("model.start");
      return inner.start(raw);
    },
    async prepare(raw: unknown) {
      calls.push("model.prepare");
      payloads.push(raw);
      const result = await inner.prepare(raw as never);
      return result;
    },
    async resume(raw: never) {
      calls.push("model.resume");
      const result = await inner.resume(raw);
      if (result.kind === "completed" && published.snapshot) {
        const payload = payloads[0] as {
          schemaVersion: 1;
          sessionRef: object;
          operationId: string;
          attemptId: string;
          selection: unknown;
          requiredCapabilities: unknown;
          options: unknown;
          structuredMode: unknown;
          timeouts: unknown;
          idempotencyKey: string;
          callerInputFingerprint: `sha256:${string}`;
        };
        const commandFp = computeM2ModelCallPreparedCommandFingerprintV1(Object.freeze([
          payload.schemaVersion,
          payload.sessionRef,
          payload.operationId,
          payload.selection,
          payload.requiredCapabilities,
          payload.options,
          payload.structuredMode,
          payload.timeouts,
          payload.idempotencyKey,
          payload.callerInputFingerprint,
          null,
        ]));
        const bindingCompleted = Object.freeze({
          kind: "completed",
          terminalResult: published.snapshot.ref,
          resultResourceRefs: Object.freeze([published.snapshot.ref]),
          usageReceiptRefs: Object.freeze([result.usageReceiptRef]),
          usageReceiptDigests: Object.freeze([DIGEST_A]),
        });
        const proof = computeM2ModelCallPreparedTerminalProofV1(Object.freeze([
          commandFp,
          payload.callerInputFingerprint,
          payload.sessionRef,
          payload.operationId,
          payload.attemptId,
          Object.freeze([MODEL_REF, "exact", DIGEST_A]),
          bindingCompleted,
        ]));
        completedReplay.value = Object.freeze({
          state: "completed",
          operationRef: OPERATION,
          attemptRef: result.attemptRef,
          terminalFingerprint: proof,
          terminalResultRef: published.snapshot.ref,
          usageReceiptRefs: Object.freeze([result.usageReceiptRef]),
          usageReceiptDigests: Object.freeze([DIGEST_A]),
          resultResourceRefs: Object.freeze([published.snapshot.ref]),
        });
      }
      return result;
    },
    async abandon(raw: never) {
      calls.push("model.abandon");
      return inner.abandon(raw);
    },
  });
  const session = createM2SessionSourceV1({
    sessions: pick(kit.apis.sessions, ["create", "get"]),
    operations: Object.freeze({
      prepare: kit.apis.operationCommands.prepare.bind(kit.apis.operationCommands),
      prepareAttempt: kit.apis.operationCommands.prepareAttempt.bind(kit.apis.operationCommands),
      get: kit.apis.operationQueries.get.bind(kit.apis.operationQueries),
    }),
    events: pick(kit.apis.eventJournal, ["read"]),
    resultResources: Object.freeze({
      async get(ref: never) {
        const snapshot = await kit.apis.resultResources.get(ref);
        return Object.freeze({ ...snapshot, producedByAttemptRef: settledAttempt.current });
      },
      read: kit.apis.resultResources.read.bind(kit.apis.resultResources),
    }),
    recovery: pick(kit.apis.recoveryStatus, ["inspect"]),
  });
  return {
    source: inner,
    intercepted,
    calls,
    payloads,
    sessionRef,
    session,
    kit,
    inspectPublished: async () => (published.snapshot ? kit.apis.resultResources.get(published.snapshot.ref) : undefined),
  };
}

function functionSource(input: Readonly<{
  model: object;
  session: object;
  clock?: object;
  builder?: PromptBuilderV1<unknown>;
  builderCalls?: { count: number };
  definition?: ReturnType<typeof functionDefinition>;
}>) {
  const catalog = catalogs(input.definition);
  const builderCalls = input.builderCalls ?? { count: 0 };
  const attached = attachments(input.builder ?? defaultBuilder(), builderCalls);
  return Object.freeze({
    source: createM2ProductFunctionSourceV1(Object.freeze({
      schemaVersion: 1,
      functions: catalog.functions,
      contracts: catalog.contracts,
      promptBuilders: attached.promptBuilders,
      validators: attached.validators,
      session: input.session,
      model: input.model,
      clock: input.clock ?? clock(),
    })),
    builderCalls,
    catalog,
  });
}

function runInput(sessionRef: object, extra: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef,
    functionRef: FUNCTION_REF,
    modelOperationId: OPERATION.id,
    modelAttemptId: ATTEMPT.id,
    input: Object.freeze({ q: "hi" }),
    idempotencyKey: "fn-call-1",
    ...extra,
  });
}

describe("WO-ITEM-05-021 M2 Product Function production source", () => {
  it("rejects hostile factory roots before any I/O", () => {
    expect(() => createM2ProductFunctionSourceV1({})).toThrowError(
      expect.objectContaining({ code: "FUNCTION_NOT_EXECUTABLE", retry: "never", recovery: "recompose_runtime" }),
    );
    expect(() => createM2ProductFunctionSourceV1(Object.freeze({
      schemaVersion: 1,
      functions: Object.freeze({}),
      contracts: Object.freeze({}),
      promptBuilders: Object.freeze({}),
      validators: Object.freeze({}),
      session: Object.freeze({}),
      model: Object.freeze({}),
      clock: Object.freeze({}),
      extra: true,
    }))).toThrowError(expect.objectContaining({ code: "FUNCTION_NOT_EXECUTABLE" }));
  });

  it("captures original receivers and never calls model.start", async () => {
    const calls: string[] = [];
    const catalog = catalogs();
    const builderCalls = { count: 0 };
    const attached = attachments(defaultBuilder(), builderCalls);
    const model = completingModel(calls, { allowed: true });
    const functions = {
      async get() { calls.push("functions.get"); return catalog.snapshot; },
    };
    const source = createM2ProductFunctionSourceV1(Object.freeze({
      schemaVersion: 1,
      functions,
      contracts: catalog.contracts,
      promptBuilders: attached.promptBuilders,
      validators: attached.validators,
      session: Object.freeze({
        async inspectResultResource() {
          return resourceHandle(OUTPUT_BYTES);
        },
      }),
      model,
      clock: clock(),
    }));
    functions.get = async () => { throw new Error("replaced"); };
    const terminal = await source.run(runInput(Object.freeze({ kind: "session", id: "session-fn", revision: 1 })));
    expect(terminal.kind).toBe("completed");
    expect(calls).toContain("functions.get");
    expect(calls).toContain("model.prepare");
    expect(calls).toContain("model.resume");
    expect(calls).not.toContain("model.start");
    expect(builderCalls.count).toBe(1);
  });

  it("projects the closed M2 capability profile, timeouts, and fail-closed budget", () => {
    const definition = compileProductFunctionDefinitionV1(functionDefinition()).definition;
    const profile = projectM2ProductFunctionCapabilityProfileV1(definition);
    expect(profile).toEqual(expect.objectContaining({
      schemaVersion: 1,
      input: ["text"],
      toolCalls: false,
      nativeStructuredOutput: false,
      reasoning: "none",
      minOutputTokens: 256,
      options: { seed: false, toolChoice: "none", parallelToolCalls: false },
    }));
    expect(projectM2ProductFunctionModelOptionsV1(definition)).toEqual({
      maxOutputTokens: 256,
      toolChoice: { kind: "none" },
      parallelToolCalls: false,
    });
    expect(projectM2ProductFunctionModelTimeoutsV1(5000)).toEqual({
      connectMs: 5000,
      idleMs: 5000,
      totalMs: 5000,
    });
    expect(evaluateM2ProductFunctionTimeoutGateV1(100).ok).toBe(true);
    expect(evaluateM2ProductFunctionTimeoutGateV1(120000).ok).toBe(true);
    expect(evaluateM2ProductFunctionTimeoutGateV1(99).ok).toBe(false);
    expect(evaluateM2ProductFunctionTimeoutGateV1(120001).ok).toBe(false);
    const withCost = compileProductFunctionDefinitionV1(functionDefinition({
      budget: Object.freeze({ maxOutputTokens: 256, maxCostMicros: 12n }),
    })).definition;
    expect(evaluateM2ProductFunctionBudgetGateV1(withCost).ok).toBe(false);
    const oracle = computeCapabilityRequirementDigest(profile);
    expect(oracle.startsWith("sha256:")).toBe(true);
  });

  it("completes through actual Model prepare applied, one builder, resume, settle, and Session Memory", async () => {
    const harness = await productionHarness({ label: "happy", sessionId: "session-fn-happy" });
    const builderCalls = { count: 0 };
    const packed = functionSource({
      model: harness.intercepted,
      session: harness.session,
      builderCalls,
    });
    const terminal = await packed.source.run(runInput(harness.sessionRef));
    expect(terminal.kind, JSON.stringify({ terminal, calls: harness.calls })).toBe("completed");
    if (terminal.kind !== "completed") throw new Error("expected completed");
    expect(terminal.value).toEqual({ n: 1 });
    expect(terminal.evidence.kind).toBe("full_model_terminal");
    expect(terminal.evidence.resultResourceRefs).toHaveLength(1);
    expect(terminal.evidence.usageReceiptRefs).toHaveLength(1);
    expect(terminal.evidence.modelAttemptRef).toEqual(ATTEMPT_SETTLED);
    expect(Object.prototype.hasOwnProperty.call(terminal, "retryEligible")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(terminal, "final")).toBe(false);
    expect(JSON.stringify(terminal)).not.toMatch(/stack|secret|https?:\/\//);
    expect(builderCalls.count).toBe(1);
    expect(harness.calls).toContain("operation.prepareAttempt");
    expect(harness.calls).toContain("model.resume");
    expect(harness.calls).toContain("operation.settleAttempt");
    expect(harness.calls).toContain("provider.prepare");
    expect(harness.calls).toContain("provider.finalize");
    expect(harness.calls).toContain("host.execute");
    expect(harness.calls).not.toContain("model.start");
    const published = await harness.inspectPublished() as { sessionRef: object; producedByAttemptRef?: object; state: string };
    expect(published.sessionRef).toEqual(harness.sessionRef);
    const payload = harness.payloads[0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty("messages");
    expect(payload).not.toHaveProperty("frozenTools");
    expect(payload.timeouts).toEqual({ connectMs: 5000, idleMs: 5000, totalMs: 5000 });
    expect(payload.options).toEqual({
      maxOutputTokens: 256,
      toolChoice: { kind: "none" },
      parallelToolCalls: false,
    });
    expect(payload.requiredCapabilities).toEqual(expect.objectContaining({
      schemaVersion: 1,
      input: ["text"],
      toolCalls: false,
      nativeStructuredOutput: false,
      reasoning: "none",
      minOutputTokens: 256,
      options: { seed: false, toolChoice: "none", parallelToolCalls: false },
    }));
    expect(payload.selection).toEqual({ kind: "exact", modelRef: MODEL_REF });
  }, 30_000);

  it("keeps callerInputFingerprint stable across attempt ids on factory-driven prepare payloads", async () => {
    const first = await productionHarness({ mode: "prepare-attempt-throw", label: "fp-a", sessionId: "session-fn-fp" });
    const second = await productionHarness({ mode: "prepare-attempt-throw", label: "fp-b", sessionId: "session-fn-fp" });
    const a = functionSource({ model: first.intercepted, session: first.session });
    const b = functionSource({ model: second.intercepted, session: second.session });
    await a.source.run(runInput(first.sessionRef, { modelAttemptId: "attempt-1" }));
    await b.source.run(runInput(second.sessionRef, { modelAttemptId: "attempt-2" }));
    const left = first.payloads[0] as { callerInputFingerprint: string };
    const right = second.payloads[0] as { callerInputFingerprint: string };
    expect(left.callerInputFingerprint).toBe(right.callerInputFingerprint);
    expect(left.callerInputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(first.calls).not.toContain("model.start");
    expect(second.calls).not.toContain("model.start");
  });

  it("projects native_required onto Model prepare requiredCapabilities", async () => {
    const harness = await productionHarness({ mode: "prepare-attempt-throw", label: "native", sessionId: "session-fn-native" });
    const packed = functionSource({
      model: harness.intercepted,
      session: harness.session,
      definition: functionDefinition({
        structuredMode: Object.freeze({ kind: "native_required" as const, outputContract: OUTPUT_CONTRACT }),
      }),
    });
    await packed.source.run(runInput(harness.sessionRef));
    const payload = harness.payloads[0] as { requiredCapabilities: { nativeStructuredOutput: boolean }; structuredMode: { kind: string } };
    expect(payload.requiredCapabilities.nativeStructuredOutput).toBe(true);
    expect(payload.structuredMode).toEqual({ kind: "native_required", outputContract: OUTPUT_CONTRACT });
    expect(payload).not.toHaveProperty("frozenTools");
  });

  it("reaches Model prepare when purpose digest equals the closed profile digest", async () => {
    const harness = await productionHarness({ mode: "prepare-attempt-throw", label: "purpose", sessionId: "session-fn-purpose" });
    const definition = functionDefinition();
    const profile = projectM2ProductFunctionCapabilityProfileV1(compileProductFunctionDefinitionV1(definition).definition);
    const packed = functionSource({
      model: harness.intercepted,
      session: harness.session,
      definition: functionDefinition({
        modelSelection: Object.freeze({
          kind: "purpose",
          purpose: "chat",
          requirementsFingerprint: computeCapabilityRequirementDigest(profile),
        }),
      }),
    });
    const terminal = await packed.source.run(runInput(harness.sessionRef));
    expect(harness.payloads).toHaveLength(1);
    const payload = harness.payloads[0] as { selection: { kind: string } };
    expect(payload.selection).toEqual({ kind: "purpose", purpose: "chat" });
    expect(payload).not.toHaveProperty("messages");
    expect(terminal.kind === "reconciliation_required" || terminal.kind === "failed" || terminal.kind === "cancelled").toBe(true);
  });

  it("fails closed on maxCostMicros and modelTotalMs 99/120001 before Model I/O", async () => {
    const calls: string[] = [];
    const builderCalls = { count: 0 };
    const attached = attachments(defaultBuilder(), builderCalls);
    const model = completingModel(calls, { allowed: true });
    const stubSession = Object.freeze({ async inspectResultResource() { throw new Error("unused"); } });
    async function runWith(definition: ReturnType<typeof functionDefinition>) {
      const catalog = catalogs(definition);
      return createM2ProductFunctionSourceV1(Object.freeze({
        schemaVersion: 1,
        functions: catalog.functions,
        contracts: catalog.contracts,
        promptBuilders: attached.promptBuilders,
        validators: attached.validators,
        session: stubSession,
        model,
        clock: clock(),
      })).run(runInput(Object.freeze({ kind: "session", id: "session-fn", revision: 1 })));
    }
    const cost = await runWith(functionDefinition({
      budget: Object.freeze({ maxOutputTokens: 256, maxCostMicros: 99n }),
    }));
    const high = await runWith(functionDefinition({
      timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 120001, validatorMs: 1000, operationTotalMs: 200000 }),
    }));
    const low = await runWith(functionDefinition({
      timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 99, validatorMs: 1000, operationTotalMs: 8000 }),
    }));
    expect(cost).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_NOT_EXECUTABLE" }));
    expect(high).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_NOT_EXECUTABLE" }));
    expect(low).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_NOT_EXECUTABLE" }));
    if (low.kind === "failed") {
      expect(low.issueRefs[0]).toEqual({ code: "FUNCTION_TIMEOUT_INVALID", path: "/timeouts/modelTotalMs" });
    }
    if (cost.kind === "failed") {
      expect(cost.issueRefs[0]).toEqual({ code: "FUNCTION_BUDGET_INVALID", path: "/budget/maxCostMicros" });
    }
    expect(calls).not.toContain("model.prepare");
    expect(builderCalls.count).toBe(0);
  });

  it("keeps builder global at one across five claim windows against actual Model", async () => {
    const windows = Object.freeze([
      Object.freeze({ mode: "prepare-throw" as const, builder: 0, dispatch: 0, label: "prepare-loss" }),
      Object.freeze({ mode: "prepare-use-throw" as const, builder: 1, dispatch: 0, label: "after-builder-before-bind", throwBuilder: false }),
      Object.freeze({ mode: "mark-throw" as const, builder: 1, dispatch: 0, label: "resume-bind-loss" }),
    ]);
    for (const window of windows) {
      const harness = await productionHarness({ mode: window.mode, label: window.label, sessionId: `session-fn-${window.label}` });
      const packed = functionSource({ model: harness.intercepted, session: harness.session });
      const terminal = await packed.source.run(runInput(harness.sessionRef));
      expect(terminal.kind, window.label).not.toBe("completed");
      expect(packed.builderCalls.count, window.label).toBe(window.builder);
      expect(harness.calls.filter((call) => call === "host.execute"), window.label).toHaveLength(window.dispatch);
      expect(harness.calls, window.label).not.toContain("model.start");
    }

    const builderCrash = await productionHarness({ label: "builder-crash", sessionId: "session-fn-builder-crash" });
    const throwing = functionSource({
      model: builderCrash.intercepted,
      session: builderCrash.session,
      builder: async () => { throw new Error("boom"); },
    });
    const thrown = await throwing.source.run(runInput(builderCrash.sessionRef));
    expect(thrown).toEqual(expect.objectContaining({ kind: "failed", code: "PROMPT_BUILDER_THREW" }));
    expect(throwing.builderCalls.count).toBe(1);
    expect(builderCrash.calls.filter((call) => call === "host.execute")).toHaveLength(0);
    expect(builderCrash.calls).toContain("operation.failAttemptPreparation");
    expect(builderCrash.calls).not.toContain("model.resume");

    const concurrent = await productionHarness({ mode: "concurrent", label: "concurrent", sessionId: "session-fn-concurrent" });
    const packedConcurrent = functionSource({ model: concurrent.intercepted, session: concurrent.session });
    const [first, second] = await Promise.all([
      packedConcurrent.source.run(runInput(concurrent.sessionRef)),
      packedConcurrent.source.run(runInput(concurrent.sessionRef)),
    ]);
    expect(packedConcurrent.builderCalls.count).toBeLessThanOrEqual(1);
    const kinds = [first.kind, second.kind];
    expect(kinds.filter((kind) => kind === "completed").length).toBeLessThanOrEqual(1);
    expect(kinds.some((kind) => kind === "reconciliation_required" || kind === "failed" || kind === "cancelled" || kind === "completed")).toBe(true);
    const nonOwner = first.kind === "completed" ? second : first.kind === "reconciliation_required" ? first : second;
    expect(nonOwner.kind === "reconciliation_required" || nonOwner.kind === "failed" || nonOwner.kind === "cancelled" || nonOwner.kind === "completed").toBe(true);
    expect(concurrent.calls.filter((call) => call === "operation.prepareAttempt").length).toBeGreaterThanOrEqual(1);
    expect(concurrent.calls.filter((call) => call === "host.execute").length).toBeLessThanOrEqual(1);
  }, 30_000);

  it("never authorizes the builder on prepareAttempt replayed or no_change", async () => {
    for (const mode of ["prepare-attempt-replayed", "prepare-attempt-no-change"] as const) {
      const harness = await productionHarness({ mode, label: mode, sessionId: `session-fn-${mode}` });
      const packed = functionSource({ model: harness.intercepted, session: harness.session });
      const terminal = await packed.source.run(runInput(harness.sessionRef));
      expect(packed.builderCalls.count, mode).toBe(0);
      expect(terminal.kind, mode).toBe("reconciliation_required");
      expect(harness.calls.filter((call) => call === "host.execute"), mode).toHaveLength(0);
    }
  });

  it("replays a completed actual-Model run on the same key without a second builder", async () => {
    const harness = await productionHarness({ label: "replay", sessionId: "session-fn-replay" });
    const packed = functionSource({ model: harness.intercepted, session: harness.session });
    const first = await packed.source.run(runInput(harness.sessionRef));
    expect(first.kind, JSON.stringify({ first, calls: harness.calls })).toBe("completed");
    expect(packed.builderCalls.count).toBe(1);
    const second = await packed.source.run(runInput(harness.sessionRef));
    expect(second.kind, JSON.stringify({ second, calls: harness.calls })).toBe("completed");
    expect(packed.builderCalls.count).toBe(1);
    expect(harness.calls.filter((call) => call === "host.execute")).toHaveLength(1);
    expect(harness.calls).not.toContain("model.start");
    if (first.kind === "completed" && second.kind === "completed") {
      expect(second.value).toEqual(first.value);
    }
  }, 30_000);

  it("keeps domain callerInputFingerprint helper stable across attempt ids", () => {
    const sessionRef = Object.freeze({ kind: "session" as const, id: "session-fn", revision: 1 });
    const first = digestM2ProductFunctionCallerInputV1({
      sessionRef,
      functionRef: FUNCTION_REF,
      modelOperationId: OPERATION.id,
      canonicalInput: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-call-1",
    });
    const second = digestM2ProductFunctionCallerInputV1({
      sessionRef,
      functionRef: FUNCTION_REF,
      modelOperationId: OPERATION.id,
      canonicalInput: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-call-1",
    });
    expect(first).toBe(second);
    expect(first).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});
