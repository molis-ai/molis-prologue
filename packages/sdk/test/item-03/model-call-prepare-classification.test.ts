import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
} from "../../src/model/adapters/m2-model-call-source.js";
import {
  computeM2ModelCallPreparedCommandFingerprintV1,
  computeM2ModelCallPreparedTerminalProofV1,
} from "../../src/model/core/index.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-03/model-call-prepare-classification-v1.json", import.meta.url), "utf8")) as {
  publicUnassembledCode: string;
  unassembledCodes: readonly string[];
  passthroughCodes: readonly string[];
  unclassifiedCode: string;
  pairBeforeCode: string;
  tags: Readonly<{ command: string; proof: string }>;
  callCounts: Readonly<Record<string, Readonly<Record<string, number>>>>;
};
const RUNTIME = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
const ITEM04 = readFileSync(new URL("../../src/composition/item04-result-resource-application.ts", import.meta.url), "utf8");
const D = `sha256:${"1".repeat(64)}`;
const SESSION = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const OPERATION_ATTEMPT = Object.freeze({ ...OPERATION, revision: 2 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 });
const MODEL = Object.freeze({ kind: "model" as const, id: "model-1", revision: 1 });
const CREDENTIAL = Object.freeze({ kind: "credential" as const, id: "credential-1", revision: 1 });
const ADAPTER_REF = Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"2".repeat(64)}`, revision: 1 });
const BUNDLE = Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle-1", revision: 1 });
const LIMITS = Object.freeze({
  maxDepth: 16, maxNodes: 16384, maxObjectProperties: 64, maxArrayItems: 4096,
  maxStringUtf8Bytes: 262144, maxCanonicalBytes: 1048576,
});
const TEXT = new TextEncoder();

type Mode = "resolution-error" | "missing-inspect";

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

function domainError(code: string) {
  return Object.freeze(Object.assign(new Error(code), { code }));
}

function preparedInput() {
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
    options: Object.freeze({}),
    structuredMode: Object.freeze({ kind: "none" as const }),
    timeouts: Object.freeze({ connectMs: 1000, idleMs: 1000, totalMs: 5000 }),
    idempotencyKey: "prepared-call-1",
    callerInputFingerprint: D,
  });
}

function commandPreimage(input = preparedInput()) {
  return Object.freeze([
    input.schemaVersion, input.sessionRef, input.operationId, input.selection, input.requiredCapabilities,
    input.options, input.structuredMode, input.timeouts, input.idempotencyKey, input.callerInputFingerprint, null,
  ]);
}

function failedBinding(code: string) {
  return Object.freeze({
    kind: "failed",
    errorCode: code,
    resultResourceRefs: Object.freeze([]),
    usageReceiptRefs: Object.freeze([]),
    usageReceiptDigests: Object.freeze([]),
  });
}

function proofPreimage(code: string) {
  const input = preparedInput();
  return Object.freeze([
    independentDigest(FIXTURE.tags.command, commandPreimage(input)),
    input.callerInputFingerprint,
    input.sessionRef,
    input.operationId,
    input.attemptId,
    null,
    failedBinding(code),
  ]);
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

function classificationHarness(mode: Mode, resolveCode?: string, resolveFactory?: () => never) {
  const calls: string[] = [];
  const failCommands: unknown[] = [];
  const count = (name: string) => calls.filter((call) => call === name).length;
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
    ...(mode === "missing-inspect" ? {} : {
      async inspectRetryableAttemptFailure() {
        calls.push("operation.inspectRetryable");
        throw domainError("INVALID_TRANSITION");
      },
    }),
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
      inspectBinding: unexpected("authority.inspectBinding"),
      recoverPrepared: unexpected("authority.recoverPrepared"), complete: unexpected("authority.complete"),
    }),
    effectLineage: Object.freeze({ inspectCurrent: unexpected("lineage.inspectCurrent") }),
  }));
  const source = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1, runtimeBinding: binding, operations,
    resolution: Object.freeze({
      async resolve() {
        calls.push("resolution.resolve");
        if (resolveFactory) return resolveFactory();
        if (mode === "resolution-error" && resolveCode) throw domainError(resolveCode);
        return Object.freeze({
          schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION_ATTEMPT, source: "purpose_binding",
          modelRef: MODEL, modelFingerprint: D, providerId: "openai", credentialRef: CREDENTIAL, adapterRef: ADAPTER_REF,
          adapterDescriptorDigest: D, providerModelName: "model-1", capabilityRequirementDigest: D,
          capabilityFingerprint: D, frozenBundleRef: BUNDLE, frozenBundleReceiptDigest: D, receiptDigest: D,
        });
      },
      async prepareUse() { calls.push("resolution.prepareUse"); throw new Error("unexpected prepareUse"); },
    }),
    modelInput: Object.freeze({ async resolve() { calls.push("input.resolve"); throw new Error("unexpected input"); } }),
    toolSchemas: Object.freeze({ resolve: unexpected("toolSchemas.resolve") }),
    contractSchemas: Object.freeze({ resolve: unexpected("contractSchemas.resolve") }),
    credential: Object.freeze({ authorizeUse: unexpected("credential.authorizeUse") }),
    resultResources: Object.freeze({ create: unexpected("resource.create") }),
    usage: Object.freeze({ commit: unexpected("usage.commit") }),
    structuredOutput: Object.freeze({ finalize: unexpected("structured.finalize") }),
  }));
  return { source, calls, count, failCommands };
}

describe("WO-ITEM-03-043 public Model prepare unassembled Resolution leftover-pin", () => {
  it("projects inspectRetryableAttemptFailure on ITEM-04 Pick and m2-runtime passthrough", () => {
    expect(ITEM04).toContain("| \"inspectRetryableAttemptFailure\"");
    expect(ITEM04).toContain("inspectRetryableAttemptFailure: Function.prototype.bind.call(operationService.inspectRetryableAttemptFailure, operationService)");
    expect(RUNTIME).toContain("inspectRetryableAttemptFailure: kit.operations.inspectRetryableAttemptFailure.bind(kit.operations)");
    expect(RUNTIME).toContain("failAttemptPreparation: kit.operations.failAttemptPreparation.bind(kit.operations)");
    expect(RUNTIME).toContain('async resolve() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); }');
    expect(RUNTIME).not.toContain("inspectRetryableAttemptFailure: (raw");
  });

  it.each(FIXTURE.unassembledCodes)("classifies unassembled prepare %s as ATTACHMENT_MISSING without settle or execute", async (code) => {
    const h = classificationHarness("resolution-error", code);
    const result = await h.source.prepare(preparedInput());
    expect(result).toMatchObject({
      schemaVersion: 1, kind: "terminal_without_context",
      code: FIXTURE.publicUnassembledCode, operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
    });
    expect(h.count("operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.classified["operation.failAttemptPreparation"]);
    expect(h.count("operation.settleAttempt")).toBe(FIXTURE.callCounts.classified["operation.settleAttempt"]);
    expect(h.count("host.execute")).toBe(FIXTURE.callCounts.classified["host.execute"]);
    expect(h.count("resolution.resolve")).toBe(FIXTURE.callCounts.classified["resolution.resolve"]);
    expect(h.failCommands).toHaveLength(1);
    const command = h.failCommands[0] as { errorCode: string; retryEligible: boolean; final: boolean; terminalFingerprint: string };
    expect(command.errorCode).toBe(FIXTURE.publicUnassembledCode);
    expect(command.retryEligible).toBe(false);
    expect(command.final).toBe(true);
    const oracle = independentDigest(FIXTURE.tags.proof, proofPreimage(FIXTURE.publicUnassembledCode));
    expect(command.terminalFingerprint).toBe(oracle);
    expect(computeM2ModelCallPreparedTerminalProofV1(proofPreimage(FIXTURE.publicUnassembledCode))).toBe(oracle);
    expect(computeM2ModelCallPreparedCommandFingerprintV1(commandPreimage())).toBe(independentDigest(FIXTURE.tags.command, commandPreimage()));
  });

  it.each(FIXTURE.passthroughCodes)("passthroughs real prepare resolve %s as terminal_without_context without execute", async (code) => {
    const h = classificationHarness("resolution-error", code);
    const result = await h.source.prepare(preparedInput());
    expect(result).toMatchObject({ kind: "terminal_without_context", code, operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT });
    expect(h.count("operation.failAttemptPreparation")).toBe(1);
    expect(h.count("operation.settleAttempt")).toBe(0);
    expect(h.count("host.execute")).toBe(0);
    expect((h.failCommands[0] as { errorCode: string }).errorCode).toBe(code);
  });

  it("classifies createRuntimeHostError RUNTIME_CAPABILITY_UNAVAILABLE the same as a domain error", async () => {
    const h = classificationHarness("resolution-error", undefined, () => {
      throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
    });
    const result = await h.source.prepare(preparedInput());
    expect(result).toMatchObject({ kind: "terminal_without_context", code: "ATTACHMENT_MISSING" });
    expect(h.count("operation.failAttemptPreparation")).toBe(1);
    expect(h.count("operation.settleAttempt")).toBe(0);
  });

  it("throws RECONCILIATION_REQUIRED before pair when inspectRetryableAttemptFailure is missing", async () => {
    const h = classificationHarness("missing-inspect");
    await expect(h.source.prepare(preparedInput())).rejects.toMatchObject({ code: FIXTURE.pairBeforeCode });
    expect(h.count("operation.prepare")).toBe(FIXTURE.callCounts.missingInspect["operation.prepare"]);
    expect(h.count("operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.missingInspect["operation.failAttemptPreparation"]);
    expect(h.count("resolution.resolve")).toBe(FIXTURE.callCounts.missingInspect["resolution.resolve"]);
    expect(h.count("host.execute")).toBe(FIXTURE.callCounts.missingInspect["host.execute"]);
  });

  it("keeps unclassified HOST_RESPONSE_INVALID as resolution reconciliation", async () => {
    const h = classificationHarness("resolution-error", FIXTURE.unclassifiedCode);
    const result = await h.source.prepare(preparedInput());
    expect(result).toMatchObject({ kind: "reconciliation_required", stage: "resolution" });
    expect(h.count("operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.unclassified["operation.failAttemptPreparation"]);
    expect(h.count("operation.settleAttempt")).toBe(FIXTURE.callCounts.unclassified["operation.settleAttempt"]);
    expect(h.count("resolution.resolve")).toBe(FIXTURE.callCounts.unclassified["resolution.resolve"]);
    expect(h.count("host.execute")).toBe(FIXTURE.callCounts.unclassified["host.execute"]);
  });
});
