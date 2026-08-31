import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AtomicStorePort, CanonicalStoreData, LeaseStorePort, StoreCommit, StoreCommitReceipt, StoreGet, StoreList, StoredEnvelope } from "../../src/host/contract.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  projectM2ModelReplayTerminalRefV1,
} from "../../src/composition/m2-runtime.js";
import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
} from "../../src/model/adapters/m2-model-call-source.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createOperationApplicationService } from "../../src/session/core/application/operation-service.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-03/model-call-production-start-gap-v1.json", import.meta.url), "utf8")) as {
  publicUnassembledCode: string;
  unassembledCode: string;
  missingBindingCode: string;
  inspectDamageCode: string;
  directStage: string;
  inspectDamageStage: string;
  malformedCode: string;
  callCounts: Readonly<Record<string, Readonly<Record<string, number>>>>;
};
const RUNTIME = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
const D = `sha256:${"1".repeat(64)}`;
const SESSION = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION_ID = "operation.m2.observe";
const ATTEMPT_ID = "attempt.m2.observe";

function startInput() {
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: SESSION,
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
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
    idempotencyKey: "model.m2.observe",
  });
}

function actualOperations(label: string) {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: `owner-${label}`,
    runtimeInstanceId: `runtime-${label}`,
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: `owner-${label}` }),
  });
  let leaseTime = 100;
  let operationTime = 200;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({ now: () => {
      leaseTime += 1;
      return Object.freeze({ wallTimeMs: leaseTime, monotonicMs: leaseTime, clockFingerprint: `clock-lease-${label}` });
    } }),
  });
  const atomicKernel = createAtomicStoreKernel({ cursorEpoch: D, assertCurrentFence: leaseKernel.assertCurrentFence });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => atomicKernel.get(input),
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => atomicKernel.commit(input),
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: (input) => leaseKernel.acquire(input),
    renew: (input) => leaseKernel.renew(input),
    release: (input) => leaseKernel.release(input),
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects: Object.freeze({ sampleClock: () => {
      operationTime += 1;
      return Object.freeze({ wallTimeMs: operationTime, monotonicMs: operationTime, clockFingerprint: `clock-operation-${label}` });
    } }),
  });
  return { runtimeIdentity, service };
}

type InspectMode = "missing" | "damage";
type ReplayMode = "production-helper" | "direct";

function productionLikeSource(label: string, replay: ReplayMode, inspect: InspectMode) {
  const calls: string[] = [];
  const { runtimeIdentity, service } = actualOperations(label);
  const item04Replay = async (input: unknown) => {
    calls.push("item04.replayTerminal");
    return service.replayTerminal(input as ExactRef<"operation">);
  };
  const operations = Object.freeze({
    prepare: async (input: unknown) => { calls.push("operation.prepare"); return service.prepare(input as never); },
    prepareAttempt: async (input: unknown) => { calls.push("operation.prepareAttempt"); return service.prepareAttempt(input as never); },
    markDispatched: async (input: unknown) => { calls.push("operation.markDispatched"); return service.markDispatched(input as never); },
    settleAttempt: async (input: unknown) => { calls.push("operation.settleAttempt"); return service.settleAttempt(input as never); },
    markAttemptUnknown: async (input: unknown) => { calls.push("operation.markAttemptUnknown"); return service.markAttemptUnknown(input as never); },
    cancel: async (input: unknown) => { calls.push("operation.cancel"); return service.cancel(input as never); },
    replayTerminal: async (input: unknown) => {
      calls.push("operation.replayTerminal");
      return replay === "production-helper"
        ? item04Replay(projectM2ModelReplayTerminalRefV1(input))
        : item04Replay(input);
    },
    failAttemptPreparation: async (input: unknown) => { calls.push("operation.failAttemptPreparation"); return service.failAttemptPreparation(input as never); },
  });
  const unexpected = (name: string) => async () => { calls.push(name); throw new Error(`unexpected ${name}`); };
  const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
    schemaVersion: 1,
    runtimeIdentity,
    verifiedHostIdentity: Object.freeze({
      ownerSubjectId: runtimeIdentity.ownerSubjectId,
      runtimeInstanceId: runtimeIdentity.runtimeInstanceId,
      hostInstanceId: "host-1",
      proofRef: "proof-1",
    }),
    modelNetworkHost: Object.freeze({
      prepare: unexpected("host.prepare"),
      execute: unexpected("host.execute"),
      inspect: unexpected("host.inspect"),
      cancel: unexpected("host.cancel"),
    }),
    authorityPreparation: Object.freeze({
      prepare: unexpected("authority.prepare"),
      inspectBinding: async () => {
        calls.push("authority.inspectBinding");
        if (inspect === "damage") throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        throw Object.freeze({
          code: "MODEL_NETWORK_NOT_FOUND",
          retry: "never",
          recovery: "fix_input",
          operation: "inspect",
        });
      },
      recoverPrepared: unexpected("authority.recoverPrepared"),
      complete: unexpected("authority.complete"),
    }),
    effectLineage: Object.freeze({ inspectCurrent: unexpected("lineage.inspectCurrent") }),
  }));
  const source = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1,
    runtimeBinding: binding,
    operations,
    resolution: Object.freeze({
      async resolve() { calls.push("resolution.resolve"); throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
      async prepareUse() { calls.push("resolution.prepareUse"); throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
    }),
    modelInput: Object.freeze({
      async resolve() { calls.push("input.resolve"); throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
    }),
    toolSchemas: Object.freeze({ resolve: unexpected("toolSchemas.resolve") }),
    contractSchemas: Object.freeze({ resolve: unexpected("contractSchemas.resolve") }),
    credential: Object.freeze({ authorizeUse: unexpected("credential.authorizeUse") }),
    resultResources: Object.freeze({ create: unexpected("resource.create") }),
    usage: Object.freeze({ commit: unexpected("usage.commit") }),
    structuredOutput: Object.freeze({ finalize: unexpected("structured.finalize") }),
  }));
  return { source, calls };
}

function count(calls: readonly string[], name: string) {
  return calls.filter((call) => call === name).length;
}

describe("WO-ITEM-03-042 production replayTerminal ExactRef seam", () => {
  it("wires the production helper on the composition operations object", () => {
    expect(RUNTIME).not.toContain("replayTerminal: kit.operations.replayTerminal");
    expect(RUNTIME).toContain("export function projectM2ModelReplayTerminalRefV1");
    expect(RUNTIME).toContain("replayTerminal: (raw: unknown) => kit.operations.replayTerminal(projectM2ModelReplayTerminalRefV1(raw))");
  });

  it("classifies unassembled Resolution through the production helper and real Operation pair", async () => {
    const h = productionLikeSource("classified", "production-helper", "missing");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ schemaVersion: 1, kind: "failed", code: FIXTURE.publicUnassembledCode });
    expect(count(h.calls, "operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.classified["operation.failAttemptPreparation"]);
    expect(count(h.calls, "operation.settleAttempt")).toBe(FIXTURE.callCounts.classified["operation.settleAttempt"]);
    expect(count(h.calls, "resolution.resolve")).toBe(FIXTURE.callCounts.classified["resolution.resolve"]);
    expect(count(h.calls, "host.execute")).toBe(FIXTURE.callCounts.classified["host.execute"]);
    expect(count(h.calls, "item04.replayTerminal")).toBe(FIXTURE.callCounts.classified["item04.replayTerminal"]);
  });

  it("keeps direct ITEM-04 wrapper as attempt_prepare without reaching resolution", async () => {
    const h = productionLikeSource("direct", "direct", "missing");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "reconciliation_required", stage: FIXTURE.directStage });
    expect(count(h.calls, "resolution.resolve")).toBe(FIXTURE.callCounts.direct["resolution.resolve"]);
    expect(count(h.calls, "item04.replayTerminal")).toBe(FIXTURE.callCounts.direct["item04.replayTerminal"]);
  });

  it("keeps inspectBinding HOST_RESPONSE_INVALID as dispatch_prepare after the helper", async () => {
    const h = productionLikeSource("inspect-damage", "production-helper", "damage");
    const result = await h.source.start(startInput());
    expect(result).toMatchObject({ kind: "reconciliation_required", stage: FIXTURE.inspectDamageStage });
    expect(count(h.calls, "resolution.resolve")).toBe(FIXTURE.callCounts.inspectDamage["resolution.resolve"]);
    expect(count(h.calls, "operation.failAttemptPreparation")).toBe(FIXTURE.callCounts.inspectDamage["operation.failAttemptPreparation"]);
    expect(count(h.calls, "host.execute")).toBe(FIXTURE.callCounts.inspectDamage["host.execute"]);
  });

  it.each([
    Object.freeze({
      schemaVersion: 1,
      operationRef: Object.freeze({ kind: "operation", id: OPERATION_ID, revision: 1 }),
      extra: true,
    }),
    Object.freeze({ schemaVersion: 1, operationRef: SESSION, extra: true }),
    Object.freeze({ schemaVersion: 2, operationRef: Object.freeze({ kind: "operation", id: OPERATION_ID, revision: 1 }) }),
    Object.freeze({ schemaVersion: 1, operationRef: SESSION }),
  ])("rejects malformed wrapper without calling ITEM-04 replayTerminal %#", (raw) => {
    const calls: string[] = [];
    expect(() => {
      calls.push("helper");
      projectM2ModelReplayTerminalRefV1(raw);
      calls.push("item04.replayTerminal");
    }).toThrowError(expect.objectContaining({ code: FIXTURE.malformedCode }));
    expect(count(calls, "item04.replayTerminal")).toBe(FIXTURE.callCounts.malformed["item04.replayTerminal"]);
  });
});
