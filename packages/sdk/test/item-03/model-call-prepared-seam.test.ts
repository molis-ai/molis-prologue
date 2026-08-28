import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
  invalidateM2AcceptedModelRuntimeBindingV1,
} from "../../src/model/adapters/m2-model-call-source.js";
import {
  computeM2ModelCallPreparedCommandFingerprintV1,
  computeM2ModelCallPreparedSafeRetryFingerprintV1,
  computeM2ModelCallPreparedTerminalProofV1,
} from "../../src/model/core/index.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-03/model-call-prepared-seam.v1.json", import.meta.url), "utf8")) as any;
const D = `sha256:${"1".repeat(64)}`;
const SESSION = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const OPERATION_ATTEMPT = Object.freeze({ ...OPERATION, revision: 2 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 });
const ATTEMPT_TWO = Object.freeze({ kind: "attempt" as const, id: "attempt-2", revision: 1 });
const MODEL = Object.freeze({ kind: "model" as const, id: "model-1", revision: 1 });
const CREDENTIAL = Object.freeze({ kind: "credential" as const, id: "credential-1", revision: 1 });
const ADAPTER_REF = Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"2".repeat(64)}`, revision: 1 });
const BUNDLE = Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle-1", revision: 1 });
const LIMITS = Object.freeze({
  maxDepth: 16, maxNodes: 16384, maxObjectProperties: 64, maxArrayItems: 4096,
  maxStringUtf8Bytes: 262144, maxCanonicalBytes: 1048576,
});
const TEXT = new TextEncoder();

function independentDigest(tag: string, value: unknown): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({ schemaVersion: 1, value, limits: LIMITS }));
  if (encoded.status !== "valid") throw new Error(`oracle:${encoded.status}`);
  const frame = new Uint8Array(4 + encoded.bytes.byteLength);
  new DataView(frame.buffer).setUint32(0, encoded.bytes.byteLength, false);
  frame.set(encoded.bytes, 4);
  const tagBytes = TEXT.encode(tag);
  const input = new Uint8Array(tagBytes.byteLength + frame.byteLength);
  input.set(tagBytes); input.set(frame, tagBytes.byteLength);
  return sha256Digest(input);
}

function callerFp(): `sha256:${string}` {
  return D;
}

function preparedInput(attemptId = ATTEMPT.id, extra: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: SESSION,
    operationId: OPERATION.id,
    attemptId,
    selection: Object.freeze({ kind: "purpose", purpose: "chat" }),
    requiredCapabilities: Object.freeze({
      schemaVersion: 1, input: Object.freeze(["text"]), toolCalls: false, nativeStructuredOutput: false,
      reasoning: "none", options: Object.freeze({ seed: false, parallelToolCalls: false }),
    }),
    options: Object.freeze({}),
    structuredMode: Object.freeze({ kind: "none" }),
    timeouts: Object.freeze({ connectMs: 1000, idleMs: 1000, totalMs: 5000 }),
    idempotencyKey: "prepared-call-1",
    callerInputFingerprint: callerFp(),
    ...extra,
  });
}

function commandPreimage(input = preparedInput()) {
  return Object.freeze([
    input.schemaVersion, input.sessionRef, input.operationId, input.selection, input.requiredCapabilities,
    input.options, input.structuredMode, input.timeouts, input.idempotencyKey, input.callerInputFingerprint, null,
  ]);
}

function failedBinding(code: string, causeRef?: string) {
  return Object.freeze({
    kind: "failed",
    errorCode: code,
    ...(causeRef ? { causeRef } : {}),
    resultResourceRefs: Object.freeze([]),
    usageReceiptRefs: Object.freeze([]),
    usageReceiptDigests: Object.freeze([]),
  });
}

function retryBinding(code: string) {
  return Object.freeze({
    kind: "retryable_preparation_failure",
    errorCode: code,
    retryEligible: true as const,
    final: false as const,
    resultResourceRefs: Object.freeze([]),
    usageReceiptRefs: Object.freeze([]),
    usageReceiptDigests: Object.freeze([]),
  });
}

function proofPreimage(binding: object, attemptId = ATTEMPT.id, resolutionBinding: unknown = null) {
  const input = preparedInput(attemptId);
  return Object.freeze([
    independentDigest(FIXTURE.tags.command, commandPreimage(input)),
    input.callerInputFingerprint,
    input.sessionRef,
    input.operationId,
    attemptId,
    resolutionBinding,
    binding,
  ]);
}

function resolutionReceipt(operationRef = OPERATION_ATTEMPT) {
  return Object.freeze({
    schemaVersion: 1, sessionRef: SESSION, operationRef, source: "purpose_binding", modelRef: MODEL,
    modelFingerprint: D, providerId: "openai", credentialRef: CREDENTIAL, adapterRef: ADAPTER_REF,
    adapterDescriptorDigest: D, providerModelName: "model-1", capabilityRequirementDigest: D,
    capabilityFingerprint: D, frozenBundleRef: BUNDLE, frozenBundleReceiptDigest: D, receiptDigest: D,
  });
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
    operation: operation(ref, attempts, commandKind === "fail-preparation" && attempts.length ? "running" : "running"),
  });
}

function domainError(code: string) {
  return Object.freeze(Object.assign(new Error(code), { code }));
}

type SeamMode = "fresh" | "same-retry" | "fresh-retry" | "final-replay" | "ongoing" | "retry-proof-mismatch";

function seamHarness(mode: SeamMode, resolveCode?: string, replayCode = "MODEL_RESOLUTION_DENIED") {
  const calls: string[] = [];
  let retryable = mode === "same-retry" || mode === "fresh-retry" || mode === "retry-proof-mismatch";
  let lastFailCode = (mode === "same-retry" || mode === "fresh-retry" || mode === "retry-proof-mismatch") && resolveCode
    ? resolveCode
    : "REAUTH_REQUIRED";
  let lastFailFingerprint: `sha256:${string}` | undefined;
  let terminalProjection: unknown;
  if (mode === "final-replay") {
    const binding = failedBinding(replayCode);
    const fingerprint = independentDigest(FIXTURE.tags.proof, proofPreimage(binding));
    terminalProjection = Object.freeze({
      state: "failed", operationRef: OPERATION, attemptRef: ATTEMPT, terminalFingerprint: fingerprint,
      errorCode: replayCode, usageReceiptRefs: Object.freeze([]), usageReceiptDigests: Object.freeze([]),
      resultResourceRefs: Object.freeze([]),
    });
  }
  const inspectRow = () => Object.freeze({
    operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, errorCode: lastFailCode,
    terminalFingerprint: mode === "retry-proof-mismatch"
      ? D
      : lastFailFingerprint ?? independentDigest(FIXTURE.tags.proof, proofPreimage(retryBinding(lastFailCode))),
    retryEligible: true as const, final: false as const,
    usageReceiptRefs: Object.freeze([]), usageReceiptDigests: Object.freeze([]), resultResourceRefs: Object.freeze([]),
  });
  const operations = Object.freeze({
    async prepare() {
      calls.push("operation.prepare");
      return mutation("prepare-operation", OPERATION, Object.freeze([]));
    },
    async prepareAttempt(input: any) {
      calls.push("operation.prepareAttempt");
      if (mode === "ongoing") return Object.freeze({
        disposition: "replayed", commandKind: "prepare-attempt", commandFingerprint: D,
        committedOperationRef: OPERATION, changedAttemptRef: ATTEMPT,
        operation: operation(OPERATION_ATTEMPT, Object.freeze([ATTEMPT])),
      });
      const attempt = input.attemptId === ATTEMPT_TWO.id ? ATTEMPT_TWO : ATTEMPT;
      return mutation("prepare-attempt", OPERATION_ATTEMPT, Object.freeze([attempt]), attempt);
    },
    async markDispatched() { calls.push("operation.markDispatched"); throw new Error("unexpected mark"); },
    async settleAttempt() { calls.push("operation.settleAttempt"); throw new Error("unexpected settle"); },
    async markAttemptUnknown() { calls.push("operation.markAttemptUnknown"); throw new Error("unexpected unknown"); },
    async cancel(input: any) { calls.push("operation.cancel"); return mutation("cancel-operation", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT); void input; },
    async replayTerminal() {
      calls.push("operation.replayTerminal");
      if (terminalProjection !== undefined) return terminalProjection;
      throw domainError("INVALID_TRANSITION");
    },
    async failAttemptPreparation(input: any) {
      calls.push("operation.failAttemptPreparation");
      lastFailCode = input.errorCode;
      lastFailFingerprint = input.terminalFingerprint;
      retryable = input.retryEligible === true;
      if (input.final === true) {
        const binding = failedBinding(input.errorCode, input.causeRef);
        terminalProjection = Object.freeze({
          state: "failed", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, terminalFingerprint: input.terminalFingerprint,
          errorCode: input.errorCode, ...(input.causeRef ? { causeRef: input.causeRef } : {}),
          usageReceiptRefs: Object.freeze([]), usageReceiptDigests: Object.freeze([]), resultResourceRefs: Object.freeze([]),
        });
        void binding;
      }
      return mutation("fail-preparation", OPERATION_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
    },
    async inspectRetryableAttemptFailure() {
      calls.push("operation.inspectRetryable");
      if (!retryable) throw domainError("INVALID_TRANSITION");
      return inspectRow();
    },
  });
  const resolution = Object.freeze({
    async resolve() {
      calls.push("resolution.resolve");
      if (resolveCode) throw domainError(resolveCode);
      return resolutionReceipt();
    },
    async replayByKey() {
      calls.push("resolution.replayByKey");
      return Object.freeze({ kind: "present", receipt: resolutionReceipt() });
    },
    async prepareUse(receipt: any) {
      calls.push("resolution.prepareUse");
      return Object.freeze({
        schemaVersion: 1, receipt, frozenModel: Object.freeze({}), modelUseDigest: D, providerLeaseDigest: D,
        providerUseLease: Object.freeze({
          schemaVersion: 1, ref: ADAPTER_REF, runtimeInstanceId: "runtime-1", descriptorDigest: D,
          implementationFingerprint: D, attachmentReceiptDigest: D, leaseDigest: D,
          adapter: Object.freeze({
            descriptor: Object.freeze({ providerId: "openai" }),
            prepare() { throw new Error("builder path must not prepare provider during prepare()"); },
            consume() { throw new Error("unexpected"); },
            cancel() { throw new Error("unexpected"); },
            finalize() { throw new Error("unexpected"); },
            classify() { return Object.freeze({ code: "UNKNOWN", retryEligible: false, dispatchKnown: true }); },
          }),
        }),
      });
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
      prepare: unexpected("authority.prepare"), inspectBinding: unexpected("authority.inspectBinding"),
      recoverPrepared: unexpected("authority.recoverPrepared"), complete: unexpected("authority.complete"),
    }),
    effectLineage: Object.freeze({ inspectCurrent: unexpected("lineage.inspectCurrent") }),
  }));
  const source = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1, runtimeBinding: binding, operations, resolution,
    modelInput: Object.freeze({ async resolve() { calls.push("input.resolve"); return Object.freeze({ schemaVersion: 1, sessionRef: SESSION, messages: Object.freeze([]), resourceBindings: Object.freeze([]), batchGuardDigest: D, messageIntentFingerprint: D, messagesFingerprint: D }); } }),
    toolSchemas: Object.freeze({ resolve: unexpected("toolSchemas.resolve") }),
    contractSchemas: Object.freeze({ resolve: unexpected("contractSchemas.resolve") }),
    credential: Object.freeze({ authorizeUse: unexpected("credential.authorizeUse") }),
    resultResources: Object.freeze({ create: unexpected("resource.create") }),
    usage: Object.freeze({ commit: unexpected("usage.commit") }),
    structuredOutput: Object.freeze({ finalize: unexpected("structured.finalize") }),
  }));
  return Object.freeze({ source, calls, binding, count: (name: string) => calls.filter((call) => call === name).length });
}

describe("WO-ITEM-03-037 prepared-call seam", () => {
  it("keeps Operation terminal binding keys free of hidden flags", () => {
    expect(FIXTURE.forbiddenTerminalBindingKeys).toEqual(["terminalFingerprint", "retryEligible", "final"]);
    for (const [kind, keys] of Object.entries(FIXTURE.operationTerminalBindingKeys) as readonly [string, readonly string[]][]) {
      expect(keys, kind).not.toEqual(expect.arrayContaining(FIXTURE.forbiddenTerminalBindingKeys));
      for (const forbidden of FIXTURE.forbiddenTerminalBindingKeys) expect(keys).not.toContain(forbidden);
    }
    expect(FIXTURE.retryPreparationBindingKeys).toEqual(expect.arrayContaining(["retryEligible", "final"]));
    expect(FIXTURE.retryFlags).toEqual({ retryEligible: true, final: false });
  });

  it("exposes start,prepare,resume,abandon on one frozen source", () => {
    const h = seamHarness("fresh");
    expect(Object.isFrozen(h.source)).toBe(true);
    expect(Object.keys(h.source)).toEqual(["start", "prepare", "resume", "abandon"]);
  });

  it("matches independent command fingerprint oracles", () => {
    const preimage = commandPreimage();
    const shipped = computeM2ModelCallPreparedCommandFingerprintV1(preimage);
    expect(shipped).toBe(independentDigest(FIXTURE.tags.command, preimage));
    expect(shipped).not.toBe(independentDigest(FIXTURE.tags.legacyInput, preimage));
  });

  it("mints one continuation on a fresh applied Attempt with exact call counts", async () => {
    const h = seamHarness("fresh");
    const result = await h.source.prepare(preparedInput());
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") throw new Error("expected ready");
    expect(Object.keys(result.continuation)).toEqual(["schemaVersion"]);
    expect(result.context.callerInputFingerprint).toBe(D);
    expect(h.count("operation.prepare")).toBe(FIXTURE.callCounts.freshApplied["operation.prepare"]);
    expect(h.count("operation.replayTerminal")).toBe(FIXTURE.callCounts.freshApplied["operation.replayTerminal"]);
    expect(h.count("operation.inspectRetryable")).toBe(FIXTURE.callCounts.freshApplied["operation.inspectRetryable"]);
    expect(h.count("operation.prepareAttempt")).toBe(FIXTURE.callCounts.freshApplied["operation.prepareAttempt"]);
    expect(h.count("resolution.resolve")).toBe(FIXTURE.callCounts.freshApplied["resolution.resolve"]);
    expect(h.count("resolution.replayByKey")).toBe(FIXTURE.callCounts.freshApplied["resolution.replayByKey"]);
    expect(h.calls).not.toContain("host.execute");
  });

  it("projects same-retry inspect flags without prepareAttempt, resolve, or 038", async () => {
    const h = seamHarness("same-retry");
    const result = await h.source.prepare(preparedInput());
    expect(result).toMatchObject({
      kind: "retry_required_without_context",
      retryEligible: true,
      final: false,
      code: "REAUTH_REQUIRED",
    });
    expect(result).not.toHaveProperty("context");
    expect(h.count("operation.prepare")).toBe(1);
    expect(h.count("operation.replayTerminal")).toBe(1);
    expect(h.count("operation.inspectRetryable")).toBe(1);
    expect(h.count("operation.prepareAttempt")).toBe(0);
    expect(h.count("resolution.resolve")).toBe(0);
    expect(h.count("resolution.replayByKey")).toBe(0);
  });

  it("creates a fresh retry successor with Model-computed safeRetryFingerprint", async () => {
    const h = seamHarness("fresh-retry");
    const result = await h.source.prepare(preparedInput(ATTEMPT_TWO.id));
    expect(result.kind).toBe("ready");
    expect(h.count("operation.prepareAttempt")).toBe(1);
    expect(h.count("resolution.resolve")).toBe(1);
    const inspect = Object.freeze({
      operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, errorCode: "REAUTH_REQUIRED",
      terminalFingerprint: independentDigest(FIXTURE.tags.proof, proofPreimage(retryBinding("REAUTH_REQUIRED"))),
    });
    const expected = independentDigest(FIXTURE.tags.safeRetry, Object.freeze([
      independentDigest(FIXTURE.tags.command, commandPreimage(preparedInput(ATTEMPT_TWO.id))),
      inspect.operationRef, inspect.attemptRef, inspect.terminalFingerprint, inspect.errorCode, ATTEMPT_TWO.id,
    ]));
    expect(computeM2ModelCallPreparedSafeRetryFingerprintV1(Object.freeze([
      independentDigest(FIXTURE.tags.command, commandPreimage(preparedInput(ATTEMPT_TWO.id))),
      inspect.operationRef, inspect.attemptRef, inspect.terminalFingerprint, inspect.errorCode, ATTEMPT_TWO.id,
    ]))).toBe(expected);
  });

  it.each(FIXTURE.finalResolutionCodes as readonly string[])("terminals %s without retryEligible/final and uses null-proof replay", async (code) => {
    const first = seamHarness("fresh", code);
    const written = await first.source.prepare(preparedInput());
    expect(written.kind).toBe("terminal_without_context");
    if (written.kind !== "terminal_without_context") throw new Error("expected terminal_without_context");
    expect(Object.keys(written).sort()).toEqual(["attemptRef", "code", "kind", "operationRef", "schemaVersion", "terminalFingerprint"].sort());
    expect(written).not.toHaveProperty("retryEligible");
    expect(written).not.toHaveProperty("final");
    expect(written).not.toHaveProperty("context");
    const oracle = independentDigest(FIXTURE.tags.proof, proofPreimage(failedBinding(code)));
    expect(written.terminalFingerprint).toBe(oracle);
    expect(computeM2ModelCallPreparedTerminalProofV1(proofPreimage(failedBinding(code)))).toBe(oracle);
    expect(first.count("resolution.replayByKey")).toBe(0);
    const replay = seamHarness("final-replay", undefined, code);
    const replayed = await replay.source.prepare(preparedInput());
    expect(replayed.kind).toBe("terminal_without_context");
    if (replayed.kind !== "terminal_without_context") throw new Error("expected replay terminal_without_context");
    expect(replayed.terminalFingerprint).toBe(oracle);
    expect(replayed).not.toHaveProperty("retryEligible");
    expect(replay.count("resolution.replayByKey")).toBe(0);
    expect(replay.count("resolution.resolve")).toBe(0);
  });

  it.each(FIXTURE.retryResolutionCodes as readonly string[])("copies inspect true/false for first-write %s and same-attempt replay", async (code) => {
    const oracle = independentDigest(FIXTURE.tags.proof, proofPreimage(retryBinding(code)));
    const first = seamHarness("fresh", code);
    const written = await first.source.prepare(preparedInput());
    expect(written).toMatchObject({ kind: "retry_required_without_context", retryEligible: true, final: false, code });
    expect(written.retryEligible).toBe(FIXTURE.retryFlags.retryEligible);
    expect(written.final).toBe(FIXTURE.retryFlags.final);
    expect(written.terminalFingerprint).toBe(oracle);
    expect(computeM2ModelCallPreparedTerminalProofV1(proofPreimage(retryBinding(code)))).toBe(oracle);
    expect(first.count("resolution.replayByKey")).toBe(0);
    const replay = seamHarness("same-retry", code);
    const replayed = await replay.source.prepare(preparedInput());
    expect(replayed).toMatchObject({ kind: "retry_required_without_context", retryEligible: true, final: false });
    expect(replayed.terminalFingerprint).toBe(oracle);
    expect(replay.count("operation.prepareAttempt")).toBe(0);
    expect(replay.count("resolution.resolve")).toBe(0);
    expect(replay.count("resolution.replayByKey")).toBe(0);
  });

  it("reconciles when inspect-visible retry proof does not match stored terminalFingerprint", async () => {
    const h = seamHarness("retry-proof-mismatch");
    const result = await h.source.prepare(preparedInput());
    expect(result).toMatchObject({ kind: "reconciliation_required" });
    expect(h.count("operation.prepareAttempt")).toBe(0);
    expect(h.count("resolution.resolve")).toBe(0);
  });

  it.each(FIXTURE.reconciliationResolutionCodes as readonly string[])("keeps %s as resolution reconciliation without fail/settle/cancel/038", async (code) => {
    const h = seamHarness("fresh", code);
    const result = await h.source.prepare(preparedInput());
    expect(result).toMatchObject({ kind: "reconciliation_required", stage: "resolution" });
    expect(h.count("operation.failAttemptPreparation")).toBe(0);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.count("operation.cancel")).toBe(0);
    expect(h.count("resolution.replayByKey")).toBe(0);
  });

  it("does not mint a second builder after prepareAttempt replayed claim loss", async () => {
    const h = seamHarness("ongoing");
    const result = await h.source.prepare(preparedInput());
    expect(result.kind).toBe("reconciliation_required");
    expect(h.count("resolution.resolve")).toBe(0);
    expect(h.calls).not.toContain("host.execute");
  });

  it("rejects copied, consumed, and revoked continuations before any dependency", async () => {
    const h = seamHarness("fresh");
    const ready = await h.source.prepare(preparedInput());
    if (ready.kind !== "ready") throw new Error("expected ready");
    const copy = Object.freeze({ ...ready.continuation });
    await expect(h.source.resume(Object.freeze({
      schemaVersion: 1, continuation: copy, context: ready.context, callerInputFingerprint: D,
      messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]),
    }))).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    expect(h.calls).not.toContain("resolution.prepareUse");
    expect(h.calls).not.toContain("host.execute");
    const abandoned = await h.source.abandon(Object.freeze({
      schemaVersion: 1, continuation: ready.continuation, context: ready.context, callerInputFingerprint: D,
      disposition: "input_source_failed", reasonDigest: D,
    }));
    expect(abandoned.kind).toBe("abandoned");
    expect(h.count("operation.failAttemptPreparation")).toBe(1);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.count("operation.cancel")).toBe(0);
    await expect(h.source.resume(Object.freeze({
      schemaVersion: 1, continuation: ready.continuation, context: ready.context, callerInputFingerprint: D,
      messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]),
    }))).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
  });

  it("abandons cancelled dispositions through cancel only", async () => {
    const h = seamHarness("fresh");
    const ready = await h.source.prepare(preparedInput());
    if (ready.kind !== "ready") throw new Error("expected ready");
    const result = await h.source.abandon(Object.freeze({
      schemaVersion: 1, continuation: ready.continuation, context: ready.context, callerInputFingerprint: D,
      disposition: "input_source_cancelled", reasonDigest: D,
    }));
    expect(result.kind).toBe("abandoned");
    expect(h.count("operation.cancel")).toBe(1);
    expect(h.count("operation.failAttemptPreparation")).toBe(0);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.calls).not.toContain("host.execute");
  });

  it("lets only one of concurrent resume/abandon consume the continuation", async () => {
    const h = seamHarness("fresh");
    const ready = await h.source.prepare(preparedInput());
    if (ready.kind !== "ready") throw new Error("expected ready");
    const resumeInput = Object.freeze({
      schemaVersion: 1 as const, continuation: ready.continuation, context: ready.context, callerInputFingerprint: D,
      messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]),
    });
    const abandonInput = Object.freeze({
      schemaVersion: 1 as const, continuation: ready.continuation, context: ready.context, callerInputFingerprint: D,
      disposition: "input_source_invalid" as const, reasonDigest: D,
    });
    const settled = await Promise.allSettled([h.source.resume(resumeInput), h.source.abandon(abandonInput)]);
    const wins = settled.filter((row) => row.status === "fulfilled").length;
    expect(wins).toBe(1);
  });

  it("does not route legacy start through the prepared path", async () => {
    const h = seamHarness("fresh");
    const prepared = preparedInput() as Record<string, unknown>;
    const { callerInputFingerprint, ...legacy } = prepared;
    void callerInputFingerprint;
    await expect(h.source.start(Object.freeze({
      ...legacy,
      messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]),
    }) as any)).resolves.toMatchObject({ kind: "reconciliation_required" });
    expect(h.count("operation.inspectRetryable")).toBe(0);
    expect(h.calls[0]).toBe("operation.prepare");
  });

  it("table-drives the five crash windows with builder<=1 and dispatch=0", async () => {
    expect(FIXTURE.windows).toHaveLength(5);
    for (const window of FIXTURE.windows) {
      const h = seamHarness(window.id === "prepare-claim-loss" ? "ongoing" : "fresh");
      const first = await h.source.prepare(preparedInput());
      const builder = first.kind === "ready" ? 1 : 0;
      expect(builder).toBeLessThanOrEqual(window.builderMax);
      expect(h.calls.filter((call) => call === "host.execute")).toHaveLength(window.dispatchUntilBound);
      if (first.kind === "ready") {
        invalidateM2AcceptedModelRuntimeBindingV1(h.binding);
        await expect(h.source.resume(Object.freeze({
          schemaVersion: 1, continuation: first.continuation, context: first.context, callerInputFingerprint: D,
          messages: Object.freeze([Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) })]),
        }))).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
        expect(h.calls).not.toContain("host.execute");
      }
    }
  });

  it("rejects replayTerminal DTOs that inject hidden flags instead of faking retry", async () => {
    const h = seamHarness("fresh");
    const operations = (h as any);
    void operations;
    const hostile = seamHarness("final-replay");
    (hostile as any);
    const injected = Object.freeze({
      state: "failed", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, terminalFingerprint: D,
      errorCode: "REAUTH_REQUIRED", retryEligible: true, final: false,
      usageReceiptRefs: Object.freeze([]), usageReceiptDigests: Object.freeze([]), resultResourceRefs: Object.freeze([]),
    });
    const calls: string[] = [];
    const runtimeIdentity = Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      ownerSubjectId: "owner-flag", runtimeInstanceId: "runtime-flag",
      namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-flag" }),
    });
    const unexpected = async () => { throw new Error("unexpected"); };
    const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
      schemaVersion: 1, runtimeIdentity,
      verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-flag", runtimeInstanceId: "runtime-flag", hostInstanceId: "host-flag", proofRef: "proof-flag" }),
      modelNetworkHost: Object.freeze({ prepare: unexpected, execute: unexpected, inspect: unexpected, cancel: unexpected }),
      authorityPreparation: Object.freeze({ prepare: unexpected, inspectBinding: unexpected, recoverPrepared: unexpected, complete: unexpected }),
      effectLineage: Object.freeze({ inspectCurrent: unexpected }),
    }));
    const source = createM2ModelCallSourceV1(Object.freeze({
      schemaVersion: 1, runtimeBinding: binding,
      operations: Object.freeze({
        async prepare() { calls.push("operation.prepare"); return mutation("prepare-operation", OPERATION, Object.freeze([])); },
        async prepareAttempt() { calls.push("operation.prepareAttempt"); throw new Error("must not prepareAttempt"); },
        async markDispatched() { throw new Error("unexpected"); },
        async settleAttempt() { throw new Error("unexpected"); },
        async markAttemptUnknown() { throw new Error("unexpected"); },
        async cancel() { throw new Error("unexpected"); },
        async replayTerminal() { calls.push("operation.replayTerminal"); return injected; },
        async failAttemptPreparation() { throw new Error("unexpected"); },
        async inspectRetryableAttemptFailure() { calls.push("operation.inspectRetryable"); throw new Error("must not inspect after injected flags"); },
      }),
      resolution: Object.freeze({ resolve: unexpected, prepareUse: unexpected, replayByKey: unexpected }),
      modelInput: Object.freeze({ resolve: unexpected }),
      toolSchemas: Object.freeze({ resolve: unexpected }),
      contractSchemas: Object.freeze({ resolve: unexpected }),
      credential: Object.freeze({ authorizeUse: unexpected }),
      resultResources: Object.freeze({ create: unexpected }),
      usage: Object.freeze({ commit: unexpected }),
      structuredOutput: Object.freeze({ finalize: unexpected }),
    }));
    const result = await source.prepare(preparedInput());
    expect(result.kind).toBe("reconciliation_required");
    expect(result).not.toMatchObject({ kind: "retry_required_without_context" });
    expect(calls).toEqual(["operation.prepare", "operation.replayTerminal"]);
  });
});
