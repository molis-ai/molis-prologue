import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
} from "../../src/model/adapters/m2-model-call-source.js";
import {
  computeM2ModelCallSettlementIntentFingerprintV1,
  createProviderProtocolError,
} from "../../src/model/core/index.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-03/model-call-start-classification-v1.json", import.meta.url), "utf8")) as {
  publicUnassembledCode: string;
  unassembledCodes: readonly string[];
  passthroughCodes: readonly string[];
  inspectDamageCode: string;
  pairBeforeCode: string;
  authorityUnavailableCode: string;
  authorityDeniedCode: string;
  authorityUnavailableReason: string;
  authorityDenyReason: string;
  authorityAskReason: string;
  authorityErrorReason: string;
  callCounts: Readonly<Record<string, Readonly<Record<string, number>>>>;
};
const RUNTIME = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
const CALL_SOURCE = readFileSync(new URL("../../src/model/adapters/m2-model-call-source.ts", import.meta.url), "utf8");
const D = `sha256:${"1".repeat(64)}`;
const SESSION = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const OPERATION_ATTEMPT = Object.freeze({ ...OPERATION, revision: 2 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 });
const MODEL = Object.freeze({ kind: "model" as const, id: "model-1", revision: 1 });
const CREDENTIAL = Object.freeze({ kind: "credential" as const, id: "credential-1", revision: 1 });
const ADAPTER_REF = Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"2".repeat(64)}`, revision: 1 });
const BUNDLE = Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle-1", revision: 1 });
const LEASE = Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 });
const POLICY = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const EFFECT = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const FENCE = Object.freeze({ kind: "dispatch-fence" as const, id: "fence-1", revision: 1 });

type Mode =
  | "resolution-error"
  | "model-input-error"
  | "inspect-damage"
  | "already-dispatched"
  | "prepare-error";

function domainError(code: string) {
  return Object.freeze(Object.assign(new Error(code), { code }));
}

function startInput() {
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: SESSION,
    operationId: OPERATION.id,
    attemptId: ATTEMPT.id,
    selection: Object.freeze({ kind: "purpose" as const, purpose: "chat" }),
    requiredCapabilities: Object.freeze({
      schemaVersion: 1,
      input: Object.freeze(["text"]),
      toolCalls: false,
      nativeStructuredOutput: false,
      reasoning: "none",
      options: Object.freeze({ seed: false, parallelToolCalls: false }),
    }),
    messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]),
    options: Object.freeze({}),
    structuredMode: Object.freeze({ kind: "none" as const }),
    timeouts: Object.freeze({ connectMs: 1000, idleMs: 1000, totalMs: 5000 }),
    idempotencyKey: "call-chat-1",
  });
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

function operation(ref: object, attempts: readonly object[], state = "running") {
  return Object.freeze({
    ref, kind: "model_call", sessionRef: SESSION, state, inputFingerprint: D,
    attemptRefs: Object.freeze(attempts), createdAtMs: 1, updatedAtMs: 2,
  });
}

function mutation(commandKind: string, ref: object, attempts: readonly object[], changed?: object, disposition = "applied") {
  return Object.freeze({
    disposition, commandKind, commandFingerprint: D, committedOperationRef: ref,
    ...(changed ? { changedAttemptRef: changed } : {}),
    operation: operation(ref, attempts),
  });
}

function resolutionReceipt() {
  return Object.freeze({
    schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION_ATTEMPT, source: "purpose_binding", modelRef: MODEL,
    modelFingerprint: D, providerId: "openai", credentialRef: CREDENTIAL, adapterRef: ADAPTER_REF,
    adapterDescriptorDigest: D, providerModelName: "model-1", capabilityRequirementDigest: D,
    capabilityFingerprint: D, frozenBundleRef: BUNDLE, frozenBundleReceiptDigest: D, receiptDigest: D,
  });
}

function classificationHarness(mode: Mode, resolveCode?: string) {
  const calls: string[] = [];
  const failCommands: unknown[] = [];
  const count = (name: string) => calls.filter((call) => call === name).length;
  const operations = Object.freeze({
    async prepare() {
      calls.push("operation.prepare");
      if (mode === "prepare-error") throw domainError(resolveCode ?? FIXTURE.pairBeforeCode);
      return mutation("prepare-operation", OPERATION, Object.freeze([]));
    },
    async prepareAttempt() {
      calls.push("operation.prepareAttempt");
      return mutation("prepare-attempt", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
    },
    async markDispatched() {
      calls.push("operation.markDispatched");
      if (mode === "already-dispatched") return mutation("mark-dispatched", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
      throw new Error("unexpected mark");
    },
    async settleAttempt() {
      calls.push("operation.settleAttempt");
      throw new Error("unexpected settle");
    },
    async markAttemptUnknown() { calls.push("operation.markAttemptUnknown"); throw new Error("unexpected unknown"); },
    async cancel() { calls.push("operation.cancel"); throw new Error("unexpected cancel"); },
    async replayTerminal() {
      calls.push("operation.replayTerminal");
      throw domainError("INVALID_TRANSITION");
    },
    async failAttemptPreparation(input: unknown) {
      calls.push("operation.failAttemptPreparation");
      failCommands.push(input);
      return mutation("fail-preparation", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
    },
    async inspectRetryableAttemptFailure() {
      calls.push("operation.inspectRetryable");
      throw domainError("INVALID_TRANSITION");
    },
  });
  const resolution = Object.freeze({
    async resolve() {
      calls.push("resolution.resolve");
      if (mode === "resolution-error" && resolveCode) throw domainError(resolveCode);
      return resolutionReceipt();
    },
    async prepareUse(receipt: unknown) {
      calls.push("resolution.prepareUse");
      return Object.freeze({ schemaVersion: 1, receipt, frozenModel: Object.freeze({}), modelUseDigest: D, providerLeaseDigest: D });
    },
  });
  const runtimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1",
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }),
  });
  const unexpected = (name: string) => async () => { calls.push(name); throw new Error(`unexpected ${name}`); };
  const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
    schemaVersion: 1, runtimeIdentity,
    verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1", hostInstanceId: "host-1", proofRef: "proof-1" }),
    modelNetworkHost: Object.freeze({
      prepare: unexpected("host.prepare"), execute: unexpected("host.execute"),
      inspect: unexpected("host.inspect"), cancel: unexpected("host.cancel"),
    }),
    authorityPreparation: Object.freeze({
      prepare: unexpected("authority.prepare"),
      inspectBinding: async () => {
        calls.push("authority.inspectBinding");
        if (mode === "inspect-damage") throw domainError(FIXTURE.inspectDamageCode);
        if (mode === "already-dispatched") {
          return Object.freeze({
            schemaVersion: 1, kind: "binding",
            authorityBindingRef: authorityRef(startInput().idempotencyKey),
            authorityBindingDigest: D, attemptRef: ATTEMPT, sandboxLeaseRef: LEASE, policyReceiptRef: POLICY,
            originalPreparedEffectRef: EFFECT, dispatchFenceRef: FENCE, dispatchFingerprint: D,
            phase: "unknown", receiptDigest: D, storeRevision: 1,
          });
        }
        throw domainError("MODEL_NETWORK_NOT_FOUND");
      },
      recoverPrepared: unexpected("authority.recoverPrepared"), complete: unexpected("authority.complete"),
    }),
    effectLineage: Object.freeze({ inspectCurrent: unexpected("lineage.inspectCurrent") }),
  }));
  const source = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1, runtimeBinding: binding, operations, resolution,
    modelInput: Object.freeze({
      async resolve() {
        calls.push("input.resolve");
        if (mode === "model-input-error" && resolveCode) throw domainError(resolveCode);
        return Object.freeze({
          schemaVersion: 1, sessionRef: SESSION,
          messages: startInput().messages, resourceBindings: Object.freeze([]),
          batchGuardDigest: D, messageIntentFingerprint: D, messagesFingerprint: D,
        });
      },
    }),
    toolSchemas: Object.freeze({ resolve: unexpected("toolSchemas.resolve") }),
    contractSchemas: Object.freeze({ resolve: unexpected("contractSchemas.resolve") }),
    credential: Object.freeze({ authorizeUse: unexpected("credential.authorizeUse") }),
    resultResources: Object.freeze({ create: unexpected("resource.create") }),
    usage: Object.freeze({ commit: unexpected("usage.commit") }),
    structuredOutput: Object.freeze({ finalize: unexpected("structured.finalize") }),
  }));
  return { source, calls, count, failCommands };
}

function expectClassifiedFailed(h: ReturnType<typeof classificationHarness>, code: string) {
  expect(h.count("operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.classified["operation.failAttemptPreparation"]);
  expect(h.count("operation.settleAttempt")).toBe(FIXTURE.callCounts.classified["operation.settleAttempt"]);
  expect(h.count("host.execute")).toBe(FIXTURE.callCounts.classified["host.execute"]);
  expect(h.failCommands).toHaveLength(1);
  const command = h.failCommands[0] as { errorCode: string; retryEligible: boolean; final: boolean; terminalFingerprint: string; operationRef: unknown; attemptRef: unknown };
  expect(command.errorCode).toBe(code);
  expect(command.retryEligible).toBe(false);
  expect(command.final).toBe(true);
  expect(command.terminalFingerprint).toBe(computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([
    1, "settle-attempt", "failed", OPERATION_ATTEMPT, ATTEMPT, code, false, true, Object.freeze([]), Object.freeze([]), Object.freeze([]),
  ])));
}

describe("WO-ITEM-03-041 public Model start pre-dispatch classification", () => {
  it("passthroughs only failAttemptPreparation on the composition operations object", () => {
    expect(RUNTIME).toContain("failAttemptPreparation: kit.operations.failAttemptPreparation.bind(kit.operations)");
    expect(RUNTIME).toContain("createModelResolutionService");
    expect(RUNTIME).not.toContain('async prepareUse() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); }');
  });

  it.each(FIXTURE.unassembledCodes)("classifies unassembled %s as ATTACHMENT_MISSING without settle or execute", async (code) => {
    const h = classificationHarness("resolution-error", code);
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ schemaVersion: 1, kind: "failed", code: FIXTURE.publicUnassembledCode, operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT });
    expectClassifiedFailed(h, FIXTURE.publicUnassembledCode);
    expect(h.count("resolution.resolve")).toBe(1);
  });

  it.each(FIXTURE.passthroughCodes)("passthroughs real resolve %s as kind=failed without execute", async (code) => {
    const h = classificationHarness("resolution-error", code);
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ schemaVersion: 1, kind: "failed", code, operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT });
    expectClassifiedFailed(h, code);
    expect(h.count("resolution.resolve")).toBe(1);
  });

  it("classifies unassembled modelInput in the same pre-dispatch window", async () => {
    const h = classificationHarness("model-input-error", "RUNTIME_CAPABILITY_UNAVAILABLE");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "failed", code: FIXTURE.publicUnassembledCode });
    expectClassifiedFailed(h, FIXTURE.publicUnassembledCode);
    expect(h.count("resolution.resolve")).toBe(1);
    expect(h.count("input.resolve")).toBe(1);
  });

  it("keeps inspectBinding damage as reconciliation and does not rewrite it to ATTACHMENT_MISSING", async () => {
    const h = classificationHarness("inspect-damage");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "reconciliation_required", stage: "dispatch_prepare" });
    expect(h.count("operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.inspectDamage["operation.failAttemptPreparation"]);
    expect(h.count("operation.settleAttempt")).toBe(FIXTURE.callCounts.inspectDamage["operation.settleAttempt"]);
    expect(h.count("resolution.resolve")).toBe(FIXTURE.callCounts.inspectDamage["resolution.resolve"]);
    expect(h.count("host.execute")).toBe(FIXTURE.callCounts.inspectDamage["host.execute"]);
  });

  it("keeps already-dispatched unknown as reconciliation after markDispatched applied", async () => {
    const h = classificationHarness("already-dispatched");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "reconciliation_required" });
    expect(result.kind === "reconciliation_required" ? result.stage : undefined).toMatch(/dispatch_mark|network_execute/);
    expect(h.count("operation.markDispatched")).toBe(1);
    expect(h.count("operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.alreadyDispatched["operation.failAttemptPreparation"]);
    expect(h.count("operation.settleAttempt")).toBe(FIXTURE.callCounts.alreadyDispatched["operation.settleAttempt"]);
    expect(h.count("resolution.resolve")).toBe(FIXTURE.callCounts.alreadyDispatched["resolution.resolve"]);
    expect(h.count("host.execute")).toBe(FIXTURE.callCounts.alreadyDispatched["host.execute"]);
  });

  it("classifies createRuntimeHostError RUNTIME_CAPABILITY_UNAVAILABLE the same as a domain error", async () => {
    const calls: string[] = [];
    const failCommands: unknown[] = [];
    const operations = Object.freeze({
      async prepare() {
        calls.push("operation.prepare");
        return mutation("prepare-operation", OPERATION, Object.freeze([]));
      },
      async prepareAttempt() {
        calls.push("operation.prepareAttempt");
        return mutation("prepare-attempt", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
      },
      async markDispatched() { throw new Error("unexpected mark"); },
      async settleAttempt() { calls.push("operation.settleAttempt"); throw new Error("unexpected settle"); },
      async markAttemptUnknown() { throw new Error("unexpected unknown"); },
      async cancel() { throw new Error("unexpected cancel"); },
      async replayTerminal() { throw domainError("INVALID_TRANSITION"); },
      async failAttemptPreparation(input: unknown) {
        calls.push("operation.failAttemptPreparation");
        failCommands.push(input);
        return mutation("fail-preparation", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
      },
      async inspectRetryableAttemptFailure() { throw domainError("INVALID_TRANSITION"); },
    });
    const runtimeIdentity = Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1",
      namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }),
    });
    const unexpected = (name: string) => async () => { throw new Error(`unexpected ${name}`); };
    const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
      schemaVersion: 1, runtimeIdentity,
      verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1", hostInstanceId: "host-1", proofRef: "proof-1" }),
      modelNetworkHost: Object.freeze({ prepare: unexpected("host.prepare"), execute: unexpected("host.execute"), inspect: unexpected("host.inspect"), cancel: unexpected("host.cancel") }),
      authorityPreparation: Object.freeze({
        prepare: unexpected("authority.prepare"),
        inspectBinding: async () => { throw domainError("MODEL_NETWORK_NOT_FOUND"); },
        recoverPrepared: unexpected("authority.recoverPrepared"), complete: unexpected("authority.complete"),
      }),
      effectLineage: Object.freeze({ inspectCurrent: unexpected("lineage.inspectCurrent") }),
    }));
    const source = createM2ModelCallSourceV1(Object.freeze({
      schemaVersion: 1, runtimeBinding: binding, operations,
      resolution: Object.freeze({
        async resolve() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
        async prepareUse() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
      }),
      modelInput: Object.freeze({ async resolve() { return Object.freeze({ schemaVersion: 1, sessionRef: SESSION, messages: startInput().messages, resourceBindings: Object.freeze([]), batchGuardDigest: D, messageIntentFingerprint: D, messagesFingerprint: D }); } }),
      toolSchemas: Object.freeze({ resolve: unexpected("toolSchemas.resolve") }),
      contractSchemas: Object.freeze({ resolve: unexpected("contractSchemas.resolve") }),
      credential: Object.freeze({ authorizeUse: unexpected("credential.authorizeUse") }),
      resultResources: Object.freeze({ create: unexpected("resource.create") }),
      usage: Object.freeze({ commit: unexpected("usage.commit") }),
      structuredOutput: Object.freeze({ finalize: unexpected("structured.finalize") }),
    }));
    const result = await source.start(startInput());
    expect(result).toMatchObject({ kind: "failed", code: "ATTACHMENT_MISSING" });
    expect(calls.filter((call) => call === "operation.failAttemptPreparation")).toHaveLength(1);
    expect(calls.filter((call) => call === "operation.settleAttempt")).toHaveLength(0);
    expect((failCommands[0] as { errorCode: string }).errorCode).toBe("ATTACHMENT_MISSING");
  });

  it("classifies JSC-stamped prepareUse ATTACHMENT_MISSING without settle or execute", async () => {
    const calls: string[] = [];
    const failCommands: unknown[] = [];
    const frozenData = (value: unknown, enumerable: boolean): PropertyDescriptor => ({
      configurable: false, enumerable, value, writable: false,
    });
    const cloneAcceptedError = (
      source: Error,
      extras: readonly (readonly [PropertyKey, PropertyDescriptor])[],
    ): Error => {
      const clone = new Error(source.message);
      Object.defineProperties(clone, Object.getOwnPropertyDescriptors(source));
      for (const [key, descriptor] of extras) Object.defineProperty(clone, key, descriptor);
      return Object.freeze(clone);
    };
    const stamped = cloneAcceptedError(createProviderProtocolError("ATTACHMENT_MISSING"), [
      ["line", frozenData(2, false)],
      ["column", frozenData(7770, false)],
      ["sourceURL", frozenData("tauri://localhost/assets/main.js", false)],
    ]);
    const operations = Object.freeze({
      async prepare() {
        calls.push("operation.prepare");
        return mutation("prepare-operation", OPERATION, Object.freeze([]));
      },
      async prepareAttempt() {
        calls.push("operation.prepareAttempt");
        return mutation("prepare-attempt", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
      },
      async markDispatched() { throw new Error("unexpected mark"); },
      async settleAttempt() { calls.push("operation.settleAttempt"); throw new Error("unexpected settle"); },
      async markAttemptUnknown() { throw new Error("unexpected unknown"); },
      async cancel() { throw new Error("unexpected cancel"); },
      async replayTerminal() { throw domainError("INVALID_TRANSITION"); },
      async failAttemptPreparation(input: unknown) {
        calls.push("operation.failAttemptPreparation");
        failCommands.push(input);
        return mutation("fail-preparation", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
      },
      async inspectRetryableAttemptFailure() { throw domainError("INVALID_TRANSITION"); },
    });
    const runtimeIdentity = Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1",
      namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }),
    });
    const unexpected = (name: string) => async () => { throw new Error(`unexpected ${name}`); };
    const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
      schemaVersion: 1, runtimeIdentity,
      verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1", hostInstanceId: "host-1", proofRef: "proof-1" }),
      modelNetworkHost: Object.freeze({ prepare: unexpected("host.prepare"), execute: unexpected("host.execute"), inspect: unexpected("host.inspect"), cancel: unexpected("host.cancel") }),
      authorityPreparation: Object.freeze({
        prepare: unexpected("authority.prepare"),
        inspectBinding: async () => { throw domainError("MODEL_NETWORK_NOT_FOUND"); },
        recoverPrepared: unexpected("authority.recoverPrepared"), complete: unexpected("authority.complete"),
      }),
      effectLineage: Object.freeze({ inspectCurrent: unexpected("lineage.inspectCurrent") }),
    }));
    const source = createM2ModelCallSourceV1(Object.freeze({
      schemaVersion: 1, runtimeBinding: binding, operations,
      resolution: Object.freeze({
        async resolve() { return resolutionReceipt(); },
        async prepareUse() { throw stamped; },
      }),
      modelInput: Object.freeze({ async resolve() { return Object.freeze({ schemaVersion: 1, sessionRef: SESSION, messages: startInput().messages, resourceBindings: Object.freeze([]), batchGuardDigest: D, messageIntentFingerprint: D, messagesFingerprint: D }); } }),
      toolSchemas: Object.freeze({ resolve: unexpected("toolSchemas.resolve") }),
      contractSchemas: Object.freeze({ resolve: unexpected("contractSchemas.resolve") }),
      credential: Object.freeze({ authorizeUse: unexpected("credential.authorizeUse") }),
      resultResources: Object.freeze({ create: unexpected("resource.create") }),
      usage: Object.freeze({ commit: unexpected("usage.commit") }),
      structuredOutput: Object.freeze({ finalize: unexpected("structured.finalize") }),
    }));
    const result = await source.start(startInput());
    expect(result).toMatchObject({ kind: "failed", code: "ATTACHMENT_MISSING" });
    expect(calls.filter((call) => call === "operation.failAttemptPreparation")).toHaveLength(1);
    expect(calls.filter((call) => call === "operation.settleAttempt")).toHaveLength(0);
    expect((failCommands[0] as { errorCode: string }).errorCode).toBe("ATTACHMENT_MISSING");
  });

  it("does not let operations.prepare eat the Resolution unassembled table", async () => {
    const h = classificationHarness("prepare-error", FIXTURE.pairBeforeCode);
    await expect(h.source.start(startInput())).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(h.count("operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.pairBefore["operation.failAttemptPreparation"]);
    expect(h.count("operation.settleAttempt")).toBe(FIXTURE.callCounts.pairBefore["operation.settleAttempt"]);
    expect(h.count("resolution.resolve")).toBe(FIXTURE.callCounts.pairBefore["resolution.resolve"]);
    expect(h.count("host.execute")).toBe(FIXTURE.callCounts.pairBefore["host.execute"]);
  });
});

type AuthorityMode = "unavailable" | "deny" | "ask" | "throw" | "error" | "malformed";

function authorityHarness(mode: AuthorityMode) {
  const calls: string[] = [];
  const failCommands: unknown[] = [];
  const count = (name: string) => calls.filter((call) => call === name).length;
  const body = new TextEncoder().encode("{}");
  const adapter = Object.freeze({
    descriptor: Object.freeze({ providerId: "openai" }),
    prepare() {
      calls.push("provider.prepare");
      return Object.freeze({
        request: Object.freeze({
          routeKey: "openai.chat-completions.v1",
          method: "POST",
          publicHeaders: Object.freeze([Object.freeze({ name: "content-type", value: "application/json" })]),
          body,
          bodyDigest: D,
        }),
        state: Object.freeze({ step: 0 }),
      });
    },
    consume() { throw new Error("unexpected consume"); },
    cancel() { throw new Error("unexpected cancel"); },
    finalize() { throw new Error("unexpected finalize"); },
    classify() { return Object.freeze({ code: "UNKNOWN", retryEligible: false, dispatchKnown: true }); },
  });
  const operations = Object.freeze({
    async prepare() {
      calls.push("operation.prepare");
      return mutation("prepare-operation", OPERATION, Object.freeze([]));
    },
    async prepareAttempt() {
      calls.push("operation.prepareAttempt");
      return mutation("prepare-attempt", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
    },
    async markDispatched() { calls.push("operation.markDispatched"); throw new Error("unexpected mark"); },
    async settleAttempt() { calls.push("operation.settleAttempt"); throw new Error("unexpected settle"); },
    async markAttemptUnknown() { calls.push("operation.markAttemptUnknown"); throw new Error("unexpected unknown"); },
    async cancel() { calls.push("operation.cancel"); throw new Error("unexpected cancel"); },
    async replayTerminal() {
      calls.push("operation.replayTerminal");
      throw domainError("INVALID_TRANSITION");
    },
    async failAttemptPreparation(input: unknown) {
      calls.push("operation.failAttemptPreparation");
      failCommands.push(input);
      return mutation("fail-preparation", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
    },
    async inspectRetryableAttemptFailure() {
      calls.push("operation.inspectRetryable");
      throw domainError("INVALID_TRANSITION");
    },
  });
  const unexpected = (name: string) => async () => { calls.push(name); throw new Error(`unexpected ${name}`); };
  const runtimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1",
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }),
  });
  const authorityResult = () => {
    if (mode === "throw") throw new Error("authority-throw");
    if (mode === "malformed") return Object.freeze({ schemaVersion: 1, kind: "unavailable" });
    const reasonCode = mode === "deny" ? FIXTURE.authorityDenyReason
      : mode === "ask" ? FIXTURE.authorityAskReason
      : mode === "error" ? FIXTURE.authorityErrorReason
      : FIXTURE.authorityUnavailableReason;
    const kind = mode === "deny" ? "deny" : mode === "ask" ? "ask" : mode === "error" ? "error" : "unavailable";
    return Object.freeze({ schemaVersion: 1, kind, reasonCode, targetFingerprint: D, authorityDigest: D });
  };
  const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
    schemaVersion: 1, runtimeIdentity,
    verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1", hostInstanceId: "host-1", proofRef: "proof-1" }),
    modelNetworkHost: Object.freeze({
      prepare: unexpected("host.prepare"), execute: unexpected("host.execute"),
      inspect: unexpected("host.inspect"), cancel: unexpected("host.cancel"),
    }),
    authorityPreparation: Object.freeze({
      async prepare() {
        calls.push("authority.prepare");
        return authorityResult();
      },
      inspectBinding: async () => {
        calls.push("authority.inspectBinding");
        throw domainError("MODEL_NETWORK_NOT_FOUND");
      },
      recoverPrepared: unexpected("authority.recoverPrepared"), complete: unexpected("authority.complete"),
    }),
    effectLineage: Object.freeze({ inspectCurrent: unexpected("lineage.inspectCurrent") }),
  }));
  const source = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1, runtimeBinding: binding, operations,
    resolution: Object.freeze({
      async resolve() {
        calls.push("resolution.resolve");
        return resolutionReceipt();
      },
      async prepareUse(receipt: unknown) {
        calls.push("resolution.prepareUse");
        return Object.freeze({
          schemaVersion: 1, receipt, frozenModel: Object.freeze({}), modelUseDigest: D, providerLeaseDigest: D,
          providerUseLease: Object.freeze({
            schemaVersion: 1, ref: ADAPTER_REF, runtimeInstanceId: "runtime-1",
            descriptorDigest: D, implementationFingerprint: D, attachmentReceiptDigest: D, leaseDigest: D, adapter,
          }),
        });
      },
    }),
    modelInput: Object.freeze({
      async resolve() {
        calls.push("input.resolve");
        return Object.freeze({
          schemaVersion: 1, sessionRef: SESSION,
          messages: startInput().messages, resourceBindings: Object.freeze([]),
          batchGuardDigest: D, messageIntentFingerprint: D, messagesFingerprint: D,
        });
      },
    }),
    toolSchemas: Object.freeze({ resolve: unexpected("toolSchemas.resolve") }),
    contractSchemas: Object.freeze({ resolve: unexpected("contractSchemas.resolve") }),
    credential: Object.freeze({
      async authorizeUse() {
        calls.push("credential.authorizeUse");
        return Object.freeze({
          credentialRef: CREDENTIAL, credentialUseTokenRef: "tok:legal-1", expiresAtMs: 100, receiptDigest: D,
        });
      },
    }),
    resultResources: Object.freeze({ create: unexpected("resource.create") }),
    usage: Object.freeze({ commit: unexpected("usage.commit") }),
    structuredOutput: Object.freeze({ finalize: unexpected("structured.finalize") }),
  }));
  return { source, calls, count, failCommands };
}

describe("WO-ITEM-03-051 pre-dispatch authority failAttemptPreparation leftover-pin", () => {
  it("deletes pre-dispatch authority settleFailed and keeps post-mark known_not_dispatched", () => {
    expect(CALL_SOURCE).not.toMatch(
      /if \(authority\.kind === "deny" \|\| authority\.kind === "ask"\) return settleFailed\("NETWORK_DENIED"\)/,
    );
    expect(CALL_SOURCE).not.toMatch(
      /if \(authority\.kind === "unavailable"\) return settleFailed\("NETWORK_ENFORCEMENT_UNAVAILABLE"\)/,
    );
    expect(CALL_SOURCE).toContain('if (authority.kind === "deny" || authority.kind === "ask") return failPreparedStart("NETWORK_DENIED")');
    expect(CALL_SOURCE).toContain('if (authority.kind === "unavailable") return failPreparedStart("NETWORK_ENFORCEMENT_UNAVAILABLE")');
    expect(CALL_SOURCE).toContain('if (authority.kind === "deny" || authority.kind === "ask") return failPreparedResume("NETWORK_DENIED")');
    expect(CALL_SOURCE).toContain('if (authority.kind === "unavailable") return failPreparedResume("NETWORK_ENFORCEMENT_UNAVAILABLE")');
    expect(CALL_SOURCE).toContain('return settleFailed("NETWORK_ENFORCEMENT_UNAVAILABLE")');
    expect(CALL_SOURCE).toContain("failPreparation: preparedOperationKey(\"fail-preparation\", idempotencyKey, attemptId)");
    expect(CALL_SOURCE).toContain("const failPreparedResume = async (code: M2ModelCallFailureCodeV1): Promise<M2ModelCallTerminalV1> => {");
    expect(CALL_SOURCE).toMatch(
      /const failPreparedResume = async \(code: M2ModelCallFailureCodeV1\): Promise<M2ModelCallTerminalV1> => \{[\s\S]{0,500}attemptId, resolutionBinding, terminalBinding/,
    );
  });

  it("classifies authority unavailable as NETWORK_ENFORCEMENT_UNAVAILABLE without settle or execute", async () => {
    const h = authorityHarness("unavailable");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({
      schemaVersion: 1, kind: "failed", code: FIXTURE.authorityUnavailableCode,
      operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
    });
    expect(h.count("authority.prepare")).toBe(1);
    expect(h.count("credential.authorizeUse")).toBe(1);
    expect(h.count("provider.prepare")).toBe(1);
    expect(h.count("operation.failAttemptPreparation")).toBe(1);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.count("host.prepare")).toBe(0);
    expect(h.count("host.execute")).toBe(0);
    const command = h.failCommands[0] as { errorCode: string; retryEligible: boolean; final: boolean };
    expect(command.errorCode).toBe(FIXTURE.authorityUnavailableCode);
    expect(command.retryEligible).toBe(false);
    expect(command.final).toBe(true);
  });

  it.each(["deny", "ask"] as const)("classifies authority %s as NETWORK_DENIED without settle or execute", async (mode) => {
    const h = authorityHarness(mode);
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "failed", code: FIXTURE.authorityDeniedCode });
    expect(h.count("authority.prepare")).toBe(1);
    expect(h.count("operation.failAttemptPreparation")).toBe(1);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.count("host.execute")).toBe(0);
    expect((h.failCommands[0] as { errorCode: string }).errorCode).toBe(FIXTURE.authorityDeniedCode);
  });

  it("keeps authority throw as dispatch_prepare reconciliation", async () => {
    const h = authorityHarness("throw");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "reconciliation_required", stage: "dispatch_prepare" });
    expect(h.count("authority.prepare")).toBe(2);
    expect(h.count("operation.failAttemptPreparation")).toBe(0);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.count("host.execute")).toBe(0);
  });

  it("keeps authority kind=error as dispatch_prepare reconciliation", async () => {
    const h = authorityHarness("error");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "reconciliation_required", stage: "dispatch_prepare" });
    expect(h.count("authority.prepare")).toBe(1);
    expect(h.count("operation.failAttemptPreparation")).toBe(0);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.count("host.execute")).toBe(0);
  });

  it("keeps malformed authority as dispatch_prepare reconciliation", async () => {
    const h = authorityHarness("malformed");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "reconciliation_required", stage: "dispatch_prepare" });
    expect(h.count("authority.prepare")).toBe(1);
    expect(h.count("operation.failAttemptPreparation")).toBe(0);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.count("host.execute")).toBe(0);
  });
});
