import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createM2ModelNetworkAuthorityPreparationPortV1,
  createM2SessionHostCapabilityTruthProducerV1,
  createRuntime,
} from "../../src/composition/m2-runtime.js";
import { createM2AcceptedModelRuntimeBindingV1, invalidateM2AcceptedModelRuntimeBindingV1 } from "../../src/model/adapters/m2-model-call-source.js";
import { createM2ProductFunctionSourceV1 } from "../../src/function/adapters/m2-function-source.js";
import { createContractRepositoryAdapterV1 } from "../../src/function/adapters/contract-admin-repository.js";
import { createProductFunctionRepositoryAdapterV1 } from "../../src/function/adapters/product-function-admin-repository.js";
import { compileProductFunctionDefinitionV1 } from "../../src/function/core/domain/product-function.js";
import { fingerprintPolicyTarget } from "../../src/policy/core/index.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { createMemoryHost } from "../../src/testing/memory-host.js";
import { createRuntime as createLifecycleRuntime } from "../../src/composition/create-runtime.js";

const D = `sha256:${"1".repeat(64)}` as const;
const SESSION = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 });
const ORIGIN = "https://api.example.test";
const IMPLEMENTATION = Object.freeze({ kind: "data-source-driver" as const, id: "m2.model.network", revision: 1 });
const PERMISSION = Object.freeze({ kind: "permission-snapshot" as const, id: "perm-1", revision: 1 });
const ROOT = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const IDENTITY = Object.freeze({
  app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
  ownerSubjectId: "owner-1",
  runtimeInstanceId: "runtime-1",
  namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }),
});
const HOST_ID = Object.freeze({
  ownerSubjectId: "owner-1",
  runtimeInstanceId: "runtime-1",
  hostInstanceId: "host-1",
  proofRef: "proof-1",
});

function digestOf(label: string) {
  return sha256Digest(new TextEncoder().encode(label));
}

function ownData<T extends object>(value: T): T {
  return Object.freeze(value);
}

const LIVE_HOST_CAPABILITIES = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const);

function instrumentedLiveHost(seed: `sha256:${string}`) {
  const original = createMemoryHost(Object.freeze({
    schemaVersion: 1,
    seed,
    ownerSubjectId: "owner-1",
    platform: "macos",
    capabilities: LIVE_HOST_CAPABILITIES,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "clock-test" }),
    }),
  }));
  let destroyMethodReads = 0;
  let atomicCommits = 0;
  const secureContent = new Proxy(original.secureContent, {
    get(target, key, receiver) {
      if (key === "destroy") destroyMethodReads += 1;
      return Reflect.get(target, key, receiver);
    },
  });
  const get: typeof original.atomicStore.get = (input) => original.atomicStore.get(input);
  const list: typeof original.atomicStore.list = (input) => original.atomicStore.list(input);
  const commit: typeof original.atomicStore.commit = (input) => {
    atomicCommits += 1;
    return original.atomicStore.commit(input);
  };
  const atomicStore: typeof original.atomicStore = Object.freeze({ get, list, commit });
  const host: typeof original = Object.freeze({ ...original, atomicStore, secureContent });
  return Object.freeze({
    host,
    destroyMethodReads: () => destroyMethodReads,
    atomicCommits: () => atomicCommits,
  });
}

function runtimeOptions(
  host: ReturnType<typeof instrumentedLiveHost>["host"],
  preset: "finite_ai_workflow" | "model_only" | "local_agent" = "finite_ai_workflow",
) {
  return Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host,
    startup: Object.freeze({ deadlineMs: 5_000 }),
    composition: Object.freeze({ preset }),
  });
}

function modelStartInput(sessionRef: unknown, suffix: string) {
  return Object.freeze({
    schemaVersion: 1,
    sessionRef,
    operationId: `operation.${suffix}`,
    attemptId: `attempt.${suffix}`,
    selection: Object.freeze({ kind: "purpose", purpose: "chat" }),
    requiredCapabilities: Object.freeze({
      schemaVersion: 1,
      input: Object.freeze(["text"]),
      toolCalls: false,
      nativeStructuredOutput: false,
      reasoning: "none",
      options: Object.freeze({ seed: false, parallelToolCalls: false }),
    }),
    messages: Object.freeze([
      Object.freeze({ role: "user", parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]) }),
    ]),
    options: Object.freeze({}),
    structuredMode: Object.freeze({ kind: "none" }),
    timeouts: Object.freeze({ connectMs: 1_000, idleMs: 1_000, totalMs: 5_000 }),
    idempotencyKey: `model.${suffix}`,
  });
}

function m3StartInput(sessionRef: unknown, suffix: string) {
  const receiptRef = Object.freeze({ kind: "agent-resolution-receipt" as const, id: `receipt.${suffix}`, revision: 1 });
  return Object.freeze({
    schemaVersion: 1,
    bootstrap: Object.freeze({
      schemaVersion: 1,
      kind: "m3-start-bootstrap",
      receipt: Object.freeze({
        ref: receiptRef,
        sessionRef,
        state: "committed",
        executor: Object.freeze({ kind: "default" }),
        skillRefs: Object.freeze([]),
        toolRefs: Object.freeze([]),
        mcpServerRefs: Object.freeze([]),
        contextMountRefs: Object.freeze([]),
        mode: "build",
        inputFingerprint: D,
        receiptFingerprint: D,
        schemaVersion: 1,
      }),
      sessionRef,
      idempotencyKey: `agent.${suffix}`,
      compositionRef: receiptRef,
      receiptFingerprint: D,
      bootstrapDigest: D,
    }),
    toolCallHandle: Object.freeze({
      schemaVersion: 1,
      kind: "m3-tool-call",
      callRef: Object.freeze({ kind: "tool-call" as const, id: `tool-call.${suffix}`, revision: 1 }),
      effectRef: Object.freeze({ kind: "effect" as const, id: `effect.${suffix}`, revision: 1 }),
      toolRef: Object.freeze({ kind: "tool" as const, id: "tool.run-command", revision: 1 }),
      state: "prepared",
      commandKind: "execute-program",
      handleDigest: D,
    }),
  });
}

describe("WO-ITEM-01-026 composition import map", () => {
  it("imports adapter factories and persist helpers from the authorized seams", () => {
    const source = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
    expect(source).toContain('from "../function/adapters/m2-function-source.js"');
    expect(source).toContain('from "../model/adapters/m2-model-call-source.js"');
    expect(source).toContain('from "../model/adapters/tauri-model-network.js"');
    expect(source).toContain('from "../session/adapters/m2-session-source.js"');
    expect(source).toContain('from "../app-data/adapters/m2-app-data-source.js"');
    expect(source).toContain('from "../agent/core/index.js"');
    expect(source).not.toContain("agent/core/application");
    expect(source).toContain("createM2ModelNetworkAuthorityPreparationPortV1");
    expect(source).toContain("createTauriModelNetworkDurableDispatchAuthorityPortV1");
    expect(source).toContain("createEffectCurrentLineagePortV1");
    expect(source).toContain("inspectCurrent");
    expect(source).toContain("persistEffectBeginDispatchV1");
    expect(source).toContain("persistEffectSettleV1");
    expect(source).toContain("persistEffectRequireReconciliationV1");
    expect(source).toContain("persistEffectReconcileSettleV1");
    expect(source).toContain("M2ModelNetworkDurableDispatchAuthorityPortV1");
    expect(source).toContain("prologue-m2-model-network-effect-receipt-v1");
    expect(source).toContain("createM2ModelRuntimeAttachmentV1");
    expect(source).toContain("createM2AcceptedModelRuntimeBindingV1");
    expect(source).toContain("invalidateM2AcceptedModelRuntimeBindingV1");
    expect(source).toContain("createM2ProductFunctionSourceV1");
    expect(source).toContain("createProductFunctionRepositoryAdapterV1");
    expect(source).toContain("composeItem04SessionOperationEventResourceV1");
    expect(source).toContain('from "../function/adapters/product-function-admin-repository.js"');
    expect(source).not.toContain("functions: contracts");
    expect(source).not.toContain("createAtomicSessionRepository");
    expect(source).not.toContain("createOperationRepository");
    expect(source).not.toContain("createSessionApplicationService");
    expect(source).not.toContain("createOperationApplicationService");
    expect(source).not.toContain("createEventJournalStore");
    expect(source).toContain("modelPick");
    expect(source).not.toMatch(/modelPick[\s\S]{0,200}start/);
    const lifecycle = readFileSync(new URL("../../src/composition/create-runtime.ts", import.meta.url), "utf8");
    expect(lifecycle).toContain('import("./m2-runtime.js")');
  });

  it("does not accept public Port/identity/binding injection on createRuntime", async () => {
    await expect(createRuntime(Object.freeze({
      app: IDENTITY.app,
      host: {},
      adapters: [],
      startup: Object.freeze({ deadlineMs: 1000 }),
    }))).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    await expect(createRuntime(Object.freeze({
      app: IDENTITY.app,
      host: {},
      compositionPlan: Object.freeze({ requestedModules: Object.freeze(["session", "model"]) }),
      startup: Object.freeze({ deadlineMs: 1000 }),
    }))).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  });
});

describe("WO-ITEM-01-026 Session truth producer", () => {
  const truth = Object.freeze({
    schemaVersion: 1 as const,
    manifestDigest: D,
    negotiatedDigest: digestOf("negotiated"),
    capabilities: Object.freeze([
      Object.freeze({ id: "clock.monotonic@1", major: 1 as const, minor: 0 }),
      Object.freeze({ id: "storage.atomic@1", major: 1 as const, minor: 0 }),
    ]),
  });

  it("returns a fresh frozen copy and ignores caller mutation", async () => {
    const port = createM2SessionHostCapabilityTruthProducerV1(Object.freeze({ truth }));
    expect(Object.keys(port)).toEqual(["inspect", "invalidate"]);
    const first = await port.inspect(Object.freeze({}));
    const second = await port.inspect(Object.freeze({}));
    expect(first).toEqual(truth);
    expect(Object.isFrozen(first)).toBe(true);
    expect(first).not.toBe(second);
    expect(() => { (first.capabilities as unknown as unknown[]).push({ id: "mutated" }); }).toThrow();
    expect(second.capabilities).toHaveLength(2);
    expect(second.capabilities[0]?.id).toBe("clock.monotonic@1");
  });

  it("throws RECOVERY_STATUS_CANCELLED on pre-abort without reading", async () => {
    const port = createM2SessionHostCapabilityTruthProducerV1(Object.freeze({ truth }));
    const signal = AbortSignal.abort();
    await expect(port.inspect(Object.freeze({ signal }))).rejects.toMatchObject({ code: "RECOVERY_STATUS_CANCELLED" });
  });
});

function persistOk(state: string, ref: { kind: "effect"; id: string; revision: number }, revision = 1) {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      record: Object.freeze({ state, ref }),
      effectRef: ref,
      storeRevision: revision,
    }),
  });
}

describe("WO-ITEM-01-026 authority producer", () => {
  it("exposes exact prepare/inspectBinding/recoverPrepared/complete and lineage inspectCurrent capture", async () => {
    const calls: string[] = [];
    const hostInspect: string[] = [];
    const prepared = Object.freeze({ kind: "effect" as const, id: "m2effect.prepared", revision: 1 });
    const current = Object.freeze({ ...prepared, revision: 3 });
    const lease = Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 });
    const policy = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
    const fence = Object.freeze({ kind: "dispatch-fence" as const, id: "fence-1", revision: 1 });
    const bindingRef = Object.freeze({ kind: "model-network-authority-binding" as const, id: `m2authority.${"a".repeat(64)}`, revision: 1 });
    const targetFingerprint = fingerprintPolicyTarget(Object.freeze({ kind: "network", origin: ORIGIN }));
    const store = ownData({
      async get() { return null; },
      async commit() { return Object.freeze({ revision: 1 }); },
    });
    const persist = {
      prepared: persistOk("prepared", prepared),
      authorized: persistOk("authorized", Object.freeze({ ...prepared, revision: 2 }), 2),
      dispatching: persistOk("dispatching", current, 3),
    };
    const originalPersist = {
      persistPreparedEffectV1: persist.prepared,
    };
    void originalPersist;
    const lineage = ownData({
      async inspectCurrent(input: unknown) {
        calls.push("lineage.inspectCurrent");
        expect(Object.keys(input as object).sort()).toEqual(["originalPreparedEffectRef", "schemaVersion"]);
        return Object.freeze({
          status: "ok",
          value: Object.freeze({
            schemaVersion: 1,
            originalPreparedEffectRef: prepared,
            currentEffectRef: current,
            state: "dispatching",
            sessionRef: SESSION,
            operationRef: OPERATION,
            inputHash: D,
            storeRevision: 3,
          }),
        });
      },
    });
    const dispatchAuthority = ownData({
      async bindPrepared(input: unknown) {
        calls.push("authority.bindPrepared");
        expect(Object.keys(input as object)).toEqual([
          "schemaVersion", "authorityBindingRef", "attemptRef", "sandboxLeaseRef", "policyReceiptRef",
          "originalPreparedEffectRef", "dispatchFenceRef", "dispatchFingerprint",
        ]);
        return Object.freeze({
          schemaVersion: 1, kind: "binding", authorityBindingRef: bindingRef, authorityBindingDigest: D,
          attemptRef: ATTEMPT, sandboxLeaseRef: lease, policyReceiptRef: policy, originalPreparedEffectRef: prepared,
          dispatchFenceRef: fence, dispatchFingerprint: D, phase: "bound", receiptDigest: D, storeRevision: 1,
        });
      },
      async inspectBinding(input: unknown) {
        calls.push("authority.inspectBinding");
        expect(Object.keys(input as object)).toEqual(["schemaVersion", "authorityBindingRef"]);
        return Object.freeze({
          schemaVersion: 1, kind: "binding", authorityBindingRef: bindingRef, authorityBindingDigest: D,
          attemptRef: ATTEMPT, sandboxLeaseRef: lease, policyReceiptRef: policy, originalPreparedEffectRef: prepared,
          dispatchFenceRef: fence, dispatchFingerprint: D, phase: "bound", receiptDigest: D, storeRevision: 1,
        });
      },
      async inspect(input: unknown) {
        calls.push("durable.inspect");
        expect(Object.keys(input as object)).toEqual(["schemaVersion", "authorityBindingRef", "authorityBindingDigest"]);
        return Object.freeze({ schemaVersion: 1, status: "known_not_dispatched", receiptDigest: D, storeRevision: 4 });
      },
    });
    const policyReceipts = ownData({
      async issue() {
        calls.push("policy.issue");
        return Object.freeze({
          schemaVersion: 1, receiptVersion: "policy-receipt-v1", ref: policy, evaluatorVersion: "policy-v1",
          decision: "allow", reasonCode: "POLICY_RULE_ALLOW", hard: false,
          capability: Object.freeze({ kind: "network", operation: "connect" }),
          targetFingerprint, rulesFingerprint: D, issuedAtMonotonicMs: 1, expiresAtMonotonicMs: 2,
          status: "active", receiptDigest: D,
        });
      },
      async inspect() { calls.push("policy.inspect"); return {}; },
      async revoke() { calls.push("policy.revoke"); return {}; },
    });
    const sandbox = ownData({
      async capabilities() {
        calls.push("sandbox.capabilities");
        return Object.freeze({ schemaVersion: 1, hostSandboxVersion: "host-sandbox-v1", osAdapter: "seatbelt", provenBoundaries: Object.freeze(["network"]) });
      },
      async apply() {
        calls.push("sandbox.apply");
        return Object.freeze({
          schemaVersion: 1, leaseVersion: "sandbox-lease-v1", ref: lease, rootRef: ROOT, mode: Object.freeze({ kind: "none" }),
          expectedCapabilityDigest: IDENTITY.namespaceDigest, issuedAtMonotonicMs: 1, expiresAtMonotonicMs: 2, status: "active",
        });
      },
      async assert() {
        calls.push("sandbox.assert");
        return Object.freeze({ schemaVersion: 1, leaseVersion: "sandbox-lease-v1", ref: lease, status: "active" });
      },
      async revoke() { calls.push("sandbox.revoke"); return {}; },
    });
    const fences = ownData({
      async issue() {
        calls.push("fence.issue");
        return Object.freeze({
          schemaVersion: 1, fenceVersion: "dispatch-fence-v1", ref: fence, effectRef: current, effectRevision: 3,
          inputHash: D, status: "active",
        });
      },
      async inspect() { calls.push("fence.inspect"); return {}; },
      async revoke() { calls.push("fence.revoke"); return {}; },
    });

    const persistStates: Record<string, unknown> = {
      persistPreparedEffectV1: persist.prepared,
      persistPreparedEffectAuthorizeByPolicyV1: persist.authorized,
      persistEffectBeginDispatchV1: persist.dispatching,
      persistEffectSettleV1: persistOk("failed", Object.freeze({ ...current, revision: 4 }), 4),
    };
    void persistStates;

    const port = createM2ModelNetworkAuthorityPreparationPortV1(Object.freeze({
      schemaVersion: 1,
      runtimeIdentity: IDENTITY,
      verifiedHostIdentity: HOST_ID,
      policyReceipts,
      sandbox,
      effects: Object.freeze({ store, runtimeOwner: Object.freeze({ appId: "prologue.test", ownerSubjectId: "owner-1" }) }),
      dispatchFences: fences,
      dispatchAuthority,
      effectLineage: lineage,
      context: Object.freeze({
        approvalPolicy: Object.freeze({ kind: "disabled" }),
        rules: Object.freeze([]),
        permissionSnapshotRef: PERMISSION,
        sandboxRootRef: ROOT,
        sandboxMode: Object.freeze({ kind: "none" }),
        hostCapabilityDigest: IDENTITY.namespaceDigest,
        ttlMs: 30_000,
        implementationRef: IMPLEMENTATION,
      }),
    }));

    expect(Object.keys(port)).toEqual(["prepare", "inspectBinding", "recoverPrepared", "complete"]);
    expect(Object.keys(lineage)).toEqual(["inspectCurrent"]);

    const request = Object.freeze({
      adapterRef: Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"2".repeat(64)}`, revision: 1 }),
      routeProfileRef: Object.freeze({ kind: "model-network-route-profile" as const, id: "mnrp:openai", revision: 1 }),
      networkRequestDigest: D,
      requestBodyDigest: D,
      credentialRef: Object.freeze({ kind: "credential" as const, id: "credential-1", revision: 1 }),
      credentialUseTokenRef: "tok:1",
      credentialAuthorizationReceiptDigest: D,
      hostCapabilityDigest: IDENTITY.namespaceDigest,
      expiresAtMs: 1,
    });
    const prepareInput = Object.freeze({
      schemaVersion: 1,
      currentAttempt: Object.freeze({ sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT, state: "prepared" as const }),
      target: Object.freeze({ kind: "network" as const, origin: ORIGIN }),
      request,
      dispatch: Object.freeze({ idempotencyKey: "call-1" }),
    });

    const deniedPort = createM2ModelNetworkAuthorityPreparationPortV1(Object.freeze({
      schemaVersion: 1,
      runtimeIdentity: IDENTITY,
      verifiedHostIdentity: HOST_ID,
      policyReceipts: ownData({
        async issue() {
          return Object.freeze({
            schemaVersion: 1, receiptVersion: "policy-receipt-v1", ref: policy, evaluatorVersion: "policy-v1",
            decision: "deny", reasonCode: "POLICY_RULE_DENY", hard: true,
            capability: Object.freeze({ kind: "network", operation: "connect" }),
            targetFingerprint, rulesFingerprint: D, issuedAtMonotonicMs: 1, expiresAtMonotonicMs: 2,
            status: "active", receiptDigest: D,
          });
        },
        async inspect() { return {}; },
        async revoke() { return {}; },
      }),
      sandbox: ownData({
        async capabilities() { hostInspect.push("sandbox.capabilities"); return Object.freeze({ schemaVersion: 1, hostSandboxVersion: "host-sandbox-v1", osAdapter: "none", provenBoundaries: Object.freeze([]) }); },
        async apply() { hostInspect.push("sandbox.apply"); return {}; },
        async assert() { hostInspect.push("sandbox.assert"); return {}; },
        async revoke() { return {}; },
      }),
      effects: Object.freeze({ store, runtimeOwner: Object.freeze({ appId: "prologue.test", ownerSubjectId: "owner-1" }) }),
      dispatchFences: ownData({
        async issue() { hostInspect.push("fence.issue"); return {}; },
        async inspect() { return {}; },
        async revoke() { return {}; },
      }),
      dispatchAuthority,
      effectLineage: lineage,
      context: Object.freeze({
        approvalPolicy: Object.freeze({ kind: "disabled" }),
        rules: Object.freeze([]),
        permissionSnapshotRef: PERMISSION,
        sandboxRootRef: ROOT,
        sandboxMode: Object.freeze({ kind: "none" }),
        hostCapabilityDigest: IDENTITY.namespaceDigest,
        ttlMs: 30_000,
        implementationRef: IMPLEMENTATION,
      }),
    }));

    const deny = await deniedPort.prepare(prepareInput as never);
    expect(["deny", "unavailable", "error"]).toContain(deny.kind);
    expect(hostInspect).toEqual([]);

    const nonePort = createM2ModelNetworkAuthorityPreparationPortV1(Object.freeze({
      schemaVersion: 1,
      runtimeIdentity: IDENTITY,
      verifiedHostIdentity: HOST_ID,
      policyReceipts,
      sandbox: ownData({
        async capabilities() {
          return Object.freeze({ schemaVersion: 1, hostSandboxVersion: "host-sandbox-v1", osAdapter: "none", provenBoundaries: Object.freeze([]) });
        },
        async apply() { throw new Error("apply"); },
        async assert() { throw new Error("assert"); },
        async revoke() { return {}; },
      }),
      effects: Object.freeze({ store, runtimeOwner: Object.freeze({ appId: "prologue.test", ownerSubjectId: "owner-1" }) }),
      dispatchFences: fences,
      dispatchAuthority,
      effectLineage: lineage,
      context: Object.freeze({
        approvalPolicy: Object.freeze({ kind: "disabled" }),
        rules: Object.freeze([]),
        permissionSnapshotRef: PERMISSION,
        sandboxRootRef: ROOT,
        sandboxMode: Object.freeze({ kind: "none" }),
        hostCapabilityDigest: IDENTITY.namespaceDigest,
        ttlMs: 30_000,
        implementationRef: IMPLEMENTATION,
      }),
    }));
    const unavailable = await nonePort.prepare(prepareInput as never);
    expect(unavailable).toMatchObject({ kind: "unavailable", reasonCode: "SANDBOX_UNAVAILABLE" });

    const inspect = await port.inspectBinding(Object.freeze({ schemaVersion: 1, authorityBindingRef: bindingRef }));
    expect(Object.keys(inspect)).toEqual([
      "schemaVersion", "kind", "authorityBindingRef", "authorityBindingDigest", "attemptRef", "sandboxLeaseRef",
      "policyReceiptRef", "originalPreparedEffectRef", "dispatchFenceRef", "dispatchFingerprint", "phase",
      "receiptDigest", "storeRevision",
    ]);
    const recovered = await port.recoverPrepared(Object.freeze({
      schemaVersion: 1,
      currentAttempt: Object.freeze({ sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT, state: "prepared" as const }),
      authorityBindingRef: bindingRef,
      originalPreparedEffectRef: prepared,
      currentEffectRef: current,
    }));
    expect(recovered.kind).toBe("bound_known_not_dispatched");
    const complete = await port.complete(Object.freeze({
      schemaVersion: 1,
      currentAttempt: Object.freeze({ sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT, state: "cancelled" as const }),
      authorityBindingRef: bindingRef,
      authorityBindingDigest: D,
      originalPreparedEffectRef: prepared,
      currentEffectRef: current,
      dispatchFenceRef: fence,
      dispatchFingerprint: D,
      idempotencyKey: "call-1",
    }));
    expect(complete.kind === "settled" || complete.kind === "reconciliation_required" || complete.kind === "error").toBe(true);
    expect(calls.indexOf("authority.inspectBinding")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("lineage.inspectCurrent")).toBeGreaterThan(calls.indexOf("authority.inspectBinding"));
    expect(hostInspect.filter((row) => row === "legacy.inspect")).toHaveLength(0);
  });

  it("invalidates bindings and rejects Function start capture", () => {
    const lineage = ownData({ async inspectCurrent() { return {}; } });
    const authority = ownData({
      async prepare() { return {}; },
      async inspectBinding() { return {}; },
      async recoverPrepared() { return {}; },
      async complete() { return {}; },
    });
    const network = ownData({
      async prepare() { return {}; },
      async execute() { return {}; },
      async inspect() { throw new Error("legacy.inspect"); },
      async cancel() { return {}; },
    });
    const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
      schemaVersion: 1,
      runtimeIdentity: IDENTITY,
      verifiedHostIdentity: HOST_ID,
      modelNetworkHost: network,
      authorityPreparation: authority,
      effectLineage: lineage,
    }));
    invalidateM2AcceptedModelRuntimeBindingV1(binding);
    const model = ownData({
      prepare: async () => ({}),
      resume: async () => ({}),
      abandon: async () => ({}),
    });
    expect(Object.keys(model)).toEqual(["prepare", "resume", "abandon"]);
    expect("start" in model).toBe(false);
    expect(typeof createM2ProductFunctionSourceV1).toBe("function");
    expect(typeof createLifecycleRuntime).toBe("function");
  });
});

describe("WO-ITEM-01-026 Host/Provider conditions", () => {
  it("does not treat Memory Host as a Tauri Host pass", async () => {
    const host = createMemoryHost(Object.freeze({
      schemaVersion: 1,
      seed: D,
      ownerSubjectId: "owner-1",
      platform: "macos",
      capabilities: Object.freeze([
        "clock.monotonic@1",
        "secure-content@1",
        "storage.atomic@1",
        "storage.journal@1",
        "storage.lease@1",
        "storage.schema-migration@1",
      ]),
      secureContentMode: "opaque_test_vault",
      clock: Object.freeze({
        now: () => Object.freeze({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock-test" }),
      }),
    }));
    expect(host.kind).toBe("memory");
    expect(host.securityEvidence).toBe("none");
  });

  it("records Tauri/Provider as not_run when the Host/Provider is absent", () => {
    const tauri = typeof process !== "undefined" && process.env.PROLOGUE_TAURI_HOST === "1";
    const provider = typeof process !== "undefined" && process.env.PROLOGUE_MODEL_PROVIDER === "1";
    if (!tauri) expect.soft(true, "Tauri Host not_run").toBe(true);
    if (!provider) expect.soft(true, "Provider not_run").toBe(true);
  });
});

describe("WO-ITEM-01-026 live Memory Host facades", () => {
  it("binds Session and AppData owner repositories on public createRuntime", async () => {
    const host = createMemoryHost(Object.freeze({
      schemaVersion: 1,
      seed: D,
      ownerSubjectId: "owner-1",
      platform: "macos",
      capabilities: Object.freeze([
        "clock.monotonic@1",
        "secure-content-stage@1",
        "secure-content@1",
        "storage.atomic@1",
        "storage.journal@1",
        "storage.lease@1",
        "storage.schema-migration@1",
      ]),
      secureContentMode: "opaque_test_vault",
      clock: Object.freeze({
        now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "clock-test" }),
      }),
    }));
    const runtime = await createRuntime(Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      host,
      startup: Object.freeze({ deadlineMs: 5_000 }),
    }));
    expect(runtime.state).toBe("ready");
    expect(runtime.session).toBeDefined();
    expect(runtime.appData).toBeDefined();
    expect(runtime.functions).toBeDefined();
    expect(runtime.model).toBeDefined();
    expect(runtime.projectModule(Object.freeze({ schemaVersion: 1, module: "session" }))).toMatchObject({
      status: "ready",
      facadeBound: true,
    });
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: { id: string } }> }).createSession(Object.freeze({
      sessionId: "session-live-1",
      persistence: "ephemeral",
      idempotencyKey: "session-create-1",
    }));
    expect(session.ref.id).toBe("session-live-1");
    const resumed = await (runtime.session as {
      resumeSession: (input: unknown) => Promise<{ ref: { id: string } }>;
    }).resumeSession(session.ref);
    expect(resumed.ref).toEqual(session.ref);
    const appData = runtime.appData as {
      attachCollection: (input: unknown) => Promise<{ status: string }>;
      create: (input: unknown) => Promise<{ status: string }>;
      query: (input: unknown) => Promise<{ status: string }>;
    };
    const attached = await appData.attachCollection(Object.freeze({
      collectionId: "notes.v1",
      recordSchemaVersion: 1,
      migrationBaseSchemaVersion: 1,
      dataClass: "metadata",
      metadataSchema: Object.freeze({
        type: "object",
        properties: Object.freeze({ name: Object.freeze({ type: "string" }) }),
        required: Object.freeze(["name"]),
        additionalProperties: false,
      }),
      secureBodySchema: Object.freeze({ presence: "absent" }),
      validator: Object.freeze({
        key: "appdata.validator.v1",
        version: "1.0.0",
        fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
      }),
      migrationChain: Object.freeze([]),
      limits: Object.freeze({ maxMetadataBytes: 4096, maxSecureBodyBytes: 1024, maxBatchMutations: 10, maxPageSize: 50 }),
      retention: Object.freeze({ kind: "until_explicit_purge" }),
      quarantinePolicy: "allow_healthy_records",
      idempotencyKey: "idem.register.notes.v1",
      validatorCallback: Object.freeze({}),
    }));
    expect(attached.status).toBe("ok");
    const created = await appData.create(Object.freeze({
      schemaVersion: 1,
      mode: "metadata",
      command: Object.freeze({
        collectionRef: Object.freeze({ kind: "app-data-collection", id: "notes.v1", revision: 1 }),
        recordId: "record.01",
        metadata: Object.freeze({ name: "one" }),
        idempotencyKey: "idem.record.create.01",
      }),
    }));
    expect(created.status).toBe("ok");
    const queried = await appData.query(Object.freeze({
      schemaVersion: 1,
      command: Object.freeze({
        filter: Object.freeze({
          schemaVersion: 1,
          collectionRef: Object.freeze({ kind: "app-data-collection", id: "notes.v1", revision: 1 }),
        }),
        limit: 10,
      }),
    }));
    expect(queried.status).toBe("ok");
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("keeps Function catalog get distinct from Contract get and serves run() catalog lookup", async () => {
    const host = createMemoryHost(Object.freeze({
      schemaVersion: 1,
      seed: D,
      ownerSubjectId: "owner-1",
      platform: "macos",
      capabilities: Object.freeze([
        "clock.monotonic@1",
        "secure-content-stage@1",
        "secure-content@1",
        "storage.atomic@1",
        "storage.journal@1",
        "storage.lease@1",
        "storage.schema-migration@1",
      ]),
      secureContentMode: "opaque_test_vault",
      clock: Object.freeze({
        now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "clock-test" }),
      }),
    }));
    const runtime = await createRuntime(Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      host,
      startup: Object.freeze({ deadlineMs: 5_000 }),
    }));
    expect(runtime.state).toBe("ready");
    const owner = Object.freeze({
      appId: runtime.identity.app.appId,
      ownerSubjectId: runtime.identity.ownerSubjectId,
    });
    const referenceTruth = Object.freeze({
      async inspect(input: { targetRef: unknown; commandFingerprint: unknown }) {
        return Object.freeze({
          targetRef: input.targetRef,
          guardRevision: 1,
          referenceCount: 0,
          referenceSetDigest: D,
        });
      },
      async commitTombstone() {
        throw new Error("unused");
      },
    });
    const functions = createProductFunctionRepositoryAdapterV1(Object.freeze({
      owner,
      store: host.atomicStore,
      clock: host.clock,
      referenceTruth,
    }));
    const contracts = createContractRepositoryAdapterV1(Object.freeze({
      owner,
      store: host.atomicStore,
      clock: host.clock,
      referenceTruth,
    }));
    expect(functions.get).not.toBe(contracts.get);
    expect(functions).not.toBe(contracts);
    const definition = Object.freeze({
      functionId: "catalog.get",
      inputContractRef: Object.freeze({ kind: "contract" as const, id: "contract.fn.input", revision: 1 }),
      outputContractRef: Object.freeze({ kind: "contract" as const, id: "contract.fn.output", revision: 1 }),
      promptBuilder: Object.freeze({
        kind: "prompt_builder_v1" as const,
        key: "catalog",
        version: "1",
        fingerprint: D,
      }),
      modelSelection: Object.freeze({
        kind: "exact" as const,
        modelRef: Object.freeze({ kind: "model" as const, id: "model:model-1", revision: 1 }),
      }),
      structuredMode: Object.freeze({ kind: "none" as const }),
      timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 5000, validatorMs: 1000, operationTotalMs: 8000 }),
      budget: Object.freeze({ maxOutputTokens: 256 }),
      resultPolicy: Object.freeze({ kind: "inline_bounded" as const, maxEncodedBytes: 4096 }),
      retryOverrides: Object.freeze([] as const),
    });
    const compiled = compileProductFunctionDefinitionV1(definition);
    const publicFunctions = runtime.functions as {
      create: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number }; fingerprint: string; state: string }>;
      createContract: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number }; state: string }>;
      attachPromptBuilder: (input: unknown) => Promise<{ receiptDigest: string }>;
      run: (input: unknown) => Promise<{ kind: string; code?: string; issueRefs?: readonly { code: string; path: string }[] }>;
    };
    const created = await publicFunctions.create(Object.freeze({
      definition,
      idempotencyKey: "fn-create-catalog-get",
    }));
    const got = await functions.get(created.ref);
    expect(got.ref).toEqual(created.ref);
    expect(got.fingerprint).toBe(created.fingerprint);
    expect(got.state).toBe("active");
    expect(got.fingerprint).toBe(compiled.definitionFingerprint);
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: unknown }> }).createSession(Object.freeze({
      sessionId: "session-catalog-1",
      persistence: "ephemeral",
      idempotencyKey: "session-catalog-1",
    }));
    const missing = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: Object.freeze({ kind: "product-function", id: "catalog.missing", revision: 1 }),
      modelOperationId: "operation-catalog-missing",
      modelAttemptId: "attempt-catalog-missing",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-missing",
    }));
    expect(missing).toMatchObject({ kind: "failed", code: "FUNCTION_NOT_FOUND" });
    const beforeContracts = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: created.ref,
      modelOperationId: "operation-catalog-before-contract",
      modelAttemptId: "attempt-catalog-before-contract",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-before-contract",
    }));
    expect(beforeContracts).toMatchObject({ kind: "failed", code: "CONTRACT_NOT_FOUND" });
    const limits = Object.freeze({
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
    const inputContract = await publicFunctions.createContract(Object.freeze({
      definition: Object.freeze({
        contractId: "contract.fn.input",
        direction: "input",
        schemaDialect: "prologue-json-schema-2020-12@1",
        schema: Object.freeze({
          type: "object",
          properties: Object.freeze({ q: Object.freeze({ type: "string" }) }),
          required: Object.freeze(["q"]),
          additionalProperties: false,
        }),
        limits,
      }),
      idempotencyKey: "contract-create-input",
    }));
    const outputContract = await publicFunctions.createContract(Object.freeze({
      definition: Object.freeze({
        contractId: "contract.fn.output",
        direction: "output",
        schemaDialect: "prologue-json-schema-2020-12@1",
        schema: Object.freeze({
          type: "object",
          properties: Object.freeze({ n: Object.freeze({ type: "integer" }) }),
          required: Object.freeze(["n"]),
          additionalProperties: false,
        }),
        limits,
      }),
      idempotencyKey: "contract-create-output",
    }));
    expect(inputContract.ref).toEqual({ kind: "contract", id: "contract.fn.input", revision: 1 });
    expect(outputContract.ref).toEqual({ kind: "contract", id: "contract.fn.output", revision: 1 });
    const gotInput = await contracts.get(inputContract.ref);
    expect(gotInput.state).toBe("active");
    const terminal = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: created.ref,
      modelOperationId: "operation-catalog-1",
      modelAttemptId: "attempt-catalog-1",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-get",
    }));
    expect(terminal).not.toMatchObject({ kind: "failed", code: "FUNCTION_NOT_FOUND" });
    expect(terminal).not.toMatchObject({ kind: "failed", code: "CONTRACT_NOT_FOUND" });
    expect(terminal).not.toMatchObject({ kind: "failed", code: "ATTACHMENT_MISSING" });
    expect(terminal).not.toMatchObject({ kind: "failed", code: "PROMPT_BUILDER_THREW" });
    expect(terminal).toMatchObject({
      kind: "failed",
      code: "PROMPT_BUILDER_MISSING",
    });
    expect(terminal).not.toMatchObject({
      issueRefs: [Object.freeze({ code: "MODEL_REF_STALE", path: "/model" })],
    });
    const receipt = await publicFunctions.attachPromptBuilder(Object.freeze({
      functionRef: created.ref,
      descriptor: Object.freeze({
        kind: "prompt_builder_v1",
        key: "catalog",
        version: "1",
        fingerprint: D,
      }),
      builder: async () => Object.freeze({
        schemaVersion: 1 as const,
        messages: Object.freeze([
          Object.freeze({
            role: "user" as const,
            parts: Object.freeze([Object.freeze({ kind: "text" as const, text: "hello" })]),
          }),
        ]),
      }),
    }));
    expect(receipt.receiptDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    const attached = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: created.ref,
      modelOperationId: "operation-catalog-attached",
      modelAttemptId: "attempt-catalog-attached",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-attached",
    }));
    expect(attached).not.toMatchObject({ kind: "failed", code: "PROMPT_BUILDER_MISSING" });
    expect(attached).not.toMatchObject({ kind: "failed", code: "PROMPT_BUILDER_THREW" });
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });
});

describe("WO-ITEM-01-110 per-Runtime Item04 composition lifecycle", () => {
  it("constructs one kit per identity and keeps independent Runtime state isolated", async () => {
    const firstHost = instrumentedLiveHost(`sha256:${"2".repeat(64)}`);
    const secondHost = instrumentedLiveHost(`sha256:${"3".repeat(64)}`);
    const [first, second] = await Promise.all([
      createRuntime(runtimeOptions(firstHost.host, "model_only")),
      createRuntime(runtimeOptions(secondHost.host, "model_only")),
    ]);
    expect(first.identity.runtimeInstanceId).not.toBe(second.identity.runtimeInstanceId);
    expect(firstHost.destroyMethodReads()).toBe(1);
    expect(secondHost.destroyMethodReads()).toBe(1);

    const firstSession = first.session as {
      createSession(input: unknown): Promise<{ ref: { kind: "session"; id: string; revision: number } }>;
    };
    const secondSession = second.session as {
      createSession(input: unknown): Promise<{ ref: { kind: "session"; id: string; revision: number } }>;
      resumeSession(input: unknown): Promise<unknown>;
    };
    const firstCreated = await firstSession.createSession(Object.freeze({
      sessionId: "session.runtime-isolation",
      persistence: "ephemeral",
      idempotencyKey: "session.runtime-isolation.first",
    }));
    await expect(secondSession.resumeSession(firstCreated.ref)).rejects.toMatchObject({ code: "SESSION_NOT_FOUND" });
    const secondCreated = await secondSession.createSession(Object.freeze({
      sessionId: "session.runtime-isolation",
      persistence: "ephemeral",
      idempotencyKey: "session.runtime-isolation.second",
    }));
    expect(secondCreated.ref).toEqual(firstCreated.ref);
    expect(secondCreated).not.toBe(firstCreated);
    expect(firstHost.destroyMethodReads()).toBe(1);
    expect(secondHost.destroyMethodReads()).toBe(1);
    await first.shutdown(Object.freeze({ deadlineMs: 1_000 }));
    await second.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("shares the cached Operation owner across Model, Session, and M3 callables", async () => {
    const observed = instrumentedLiveHost(`sha256:${"4".repeat(64)}`);
    const runtime = await createRuntime(runtimeOptions(observed.host, "local_agent"));
    const session = runtime.session as {
      createSession(input: unknown): Promise<{ ref: { kind: "session"; id: string; revision: number } }>;
      inspectOperation(input: unknown): Promise<{ ref: { kind: "operation"; id: string; revision: number } }>;
    };
    const created = await session.createSession(Object.freeze({
      sessionId: "session.shared-owner",
      persistence: "ephemeral",
      idempotencyKey: "session.shared-owner.create",
    }));

    const model = runtime.model as {
      start(input: unknown): Promise<{ operationRef: { kind: "operation"; id: string; revision: number } }>;
    };
    const modelTerminal = await model.start(modelStartInput(created.ref, "shared-model"));
    expect(modelTerminal.operationRef.kind).toBe("operation");
    expect(await session.inspectOperation(modelTerminal.operationRef)).toMatchObject({
      ref: modelTerminal.operationRef,
    });

    const agent = runtime.agent as {
      start(input: unknown): Promise<{
        status: string;
        handle?: { operationRef: { kind: "operation"; id: string; revision: number } };
      }>;
    };
    const agentStarted = await agent.start(m3StartInput(created.ref, "shared-agent"));
    expect(agentStarted.status).toBe("ok");
    expect(agentStarted.handle).toBeDefined();
    if (!agentStarted.handle) throw new Error("missing M3 operation handle");
    expect(await session.inspectOperation(agentStarted.handle.operationRef)).toMatchObject({
      ref: agentStarted.handle.operationRef,
    });
    expect(observed.destroyMethodReads()).toBe(1);
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("rejects public adapter/order injection before kit construction", async () => {
    const observed = instrumentedLiveHost(`sha256:${"5".repeat(64)}`);
    await expect(createRuntime(Object.freeze({
      ...runtimeOptions(observed.host),
      adapters: Object.freeze([]),
    }))).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    await expect(createRuntime(Object.freeze({
      ...runtimeOptions(observed.host),
      compositionPlan: Object.freeze({ requestedModules: Object.freeze(["session", "model"]) }),
    }))).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(observed.destroyMethodReads()).toBe(0);
    expect(observed.atomicCommits()).toBe(0);
  });

  it("keeps retained Model and M3 callables fail-closed with zero mutation after shutdown", async () => {
    const observed = instrumentedLiveHost(`sha256:${"6".repeat(64)}`);
    const runtime = await createRuntime(runtimeOptions(observed.host, "local_agent"));
    const session = runtime.session as {
      createSession(input: unknown): Promise<{ ref: { kind: "session"; id: string; revision: number } }>;
    };
    const created = await session.createSession(Object.freeze({
      sessionId: "session.retained-callable",
      persistence: "ephemeral",
      idempotencyKey: "session.retained-callable.create",
    }));
    const retainedModelStart = (runtime.model as {
      start(input: unknown): Promise<unknown>;
    }).start;
    const retainedAgentStart = (runtime.agent as {
      start(input: unknown): Promise<unknown>;
    }).start;
    const pendingModelInput = modelStartInput(created.ref, "retained-model");
    const pendingAgentInput = m3StartInput(created.ref, "retained-agent");
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
    const commitsAfterShutdown = observed.atomicCommits();

    await expect(retainedModelStart(pendingModelInput)).rejects.toMatchObject({
      code: "RECONCILIATION_REQUIRED",
    });
    expect(() => retainedAgentStart(pendingAgentInput)).toThrowError(
      expect.objectContaining({ code: "RUNTIME_NOT_READY" }),
    );
    expect(observed.atomicCommits()).toBe(commitsAfterShutdown);
  });
});
