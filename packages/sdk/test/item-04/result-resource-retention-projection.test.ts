import { expect, test } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createResultResourceApplicationService } from "../../src/session/application/resource-service.js";
import {
  computeResultResourceManifestDigest,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetention,
  type ResultResourceRetentionControlV1,
  type Sha256Digest,
} from "../../src/session/domain/result-resource.js";
import type { ResultResourceStorePort } from "../../src/session/ports/resource-store.js";
import type { ResultResourceSessionBindingPort } from "../../src/session/ports/resource-prerequisites.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import { createSessionOperationResourceMemory } from "../../src/testing/session-operation-resource.js";

const SEED = `sha256:${"71".repeat(32)}` as const;
const OWNER = Object.freeze({ appId: "prologue.retention.test", ownerSubjectId: "owner-retention" });
const IDENTITY: RuntimeIdentity = Object.freeze({
  app: Object.freeze({ appId: OWNER.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
  ownerSubjectId: OWNER.ownerSubjectId,
  runtimeInstanceId: "runtime-retention",
  namespaceDigest: deriveOwnerNamespaceDigest(OWNER),
});
const OWNER_SCOPE = Object.freeze({ appId: OWNER.appId, ownerSubjectId: OWNER.ownerSubjectId });
const SESSION_REF: ExactRef<"session"> = Object.freeze({ kind: "session", id: "session-source", revision: 1 });
const SESSION_FENCE = `sha256:${"31".repeat(32)}` as Sha256Digest;
const INDEX_ROOT = `sha256:${"32".repeat(32)}` as Sha256Digest;
const GUARD_LIMITS_LITERAL = Object.freeze({
  maxDepth: 8,
  maxNodes: 256,
  maxObjectProperties: 16,
  maxArrayItems: 32,
  maxStringUtf8Bytes: 512,
  maxCanonicalBytes: 16_384,
});
const MEMORY_MANIFEST_DIGEST = "sha256:3232670a750da12f2bfbe2c64f1cf38287d88ffa4263f13d76bfdcec3d6b6d80";
const MEMORY_UNTIL_USE_GUARD_DIGEST = "sha256:553f088d7e04b821124af350e47e29b7f2f06dd463204132530f9cf2c63a2575";

function independentGuardDigest(value: unknown): Sha256Digest {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value,
    limits: GUARD_LIMITS_LITERAL,
  }));
  if (encoded.status !== "valid") throw new Error(encoded.issue.code);
  return sha256Digest(encoded.bytes);
}

function sourceManifest(
  id: string,
  initialRetention: ResultResourceRetention = Object.freeze({ kind: "session" }),
  createdAtMs = 100,
): ResultResourcePublishedManifestV1 {
  const body = Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "result-resource" as const, id, revision: 1 }),
    sessionRef: SESSION_REF,
    kind: "binary" as const,
    mediaType: "application/octet-stream",
    byteLength: 1,
    contentDigest: sha256Digest(new Uint8Array([65])),
    chunkSize: 262_144 as const,
    chunkCount: 1,
    chunkIndexRootDigest: INDEX_ROOT,
    lineage: Object.freeze([]),
    retention: initialRetention,
    createdAtMs,
    updatedAtMs: createdAtMs,
    sessionFenceDigest: SESSION_FENCE,
  });
  return Object.freeze({ ...body, manifestDigest: computeResultResourceManifestDigest(body) });
}

function availableControl(
  manifest: ResultResourcePublishedManifestV1,
  retention: ResultResourceRetention,
  retentionRevision = 2,
): ResultResourceRetentionControlV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: manifest.ref,
    sessionRef: manifest.sessionRef,
    manifestDigest: manifest.manifestDigest,
    retentionRevision,
    retention,
    updatedAtMs: 900,
    state: "available" as const,
  });
}

function stableErrorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
}

function sourceService(input: Readonly<{
  manifests: readonly ResultResourcePublishedManifestV1[];
  controlFor: (manifest: ResultResourcePublishedManifestV1, ordinal: number) => unknown;
  events: string[];
  nextCursor?: string;
}>) {
  const byKey = new Map(input.manifests.map((manifest) => [`${manifest.ref.id}\0${manifest.ref.revision}`, manifest]));
  let controlOrdinal = 0;
  const store = Object.freeze({
    async capabilities() { throw new Error("unused"); },
    async inspectWrite() { throw new Error("unused"); },
    async beginStage() { throw new Error("unused"); },
    async appendChunk() { throw new Error("unused"); },
    async finalizeIndex() { throw new Error("unused"); },
    async publish() { throw new Error("unused"); },
    async getPublished(ref: ExactRef<"result-resource">) {
      input.events.push(`published:${ref.id}`);
      return byKey.get(`${ref.id}\0${ref.revision}`) ?? null;
    },
    async getControl(ref: ExactRef<"result-resource">) {
      input.events.push(`control:${ref.id}`);
      const manifest = byKey.get(`${ref.id}\0${ref.revision}`);
      if (!manifest) return null;
      return input.controlFor(manifest, controlOrdinal++);
    },
    async listPublished() {
      input.events.push("listPublished");
      return Object.freeze({
        manifests: Object.freeze([...input.manifests]),
        ...(input.nextCursor ? { nextCursor: input.nextCursor } : {}),
      });
    },
    openVerifiedRead() {
      input.events.push("openVerifiedRead");
      throw new Error("body must not open in these source-control tests");
    },
  }) as ResultResourceStorePort;
  return createResultResourceApplicationService({
    store,
    sessionBindings: Object.freeze({
      async bindForResource(request: Parameters<ResultResourceSessionBindingPort["bindForResource"]>[0]) {
        input.events.push("session");
        return Object.freeze({
          sessionRef: request.sessionRef,
          stateAtFence: "active" as const,
          resourceFenceDigest: SESSION_FENCE,
        });
      },
    }),
    attemptBindings: Object.freeze({
      async bindDispatchedAttempt() { throw new Error("unused"); },
    }),
    clock: Object.freeze({
      sampleClock() {
        input.events.push("clock");
        return Object.freeze({ wallTimeMs: 1_000, monotonicMs: 100, clockFingerprint: `sha256:${"33".repeat(32)}` });
      },
    }),
    ownerScope: OWNER_SCOPE,
  });
}

function replayService(
  manifest: ResultResourcePublishedManifestV1,
  controlFailure: unknown,
  events: string[],
) {
  const store = Object.freeze({
    async capabilities() { events.push("capabilities"); throw new Error("unreachable"); },
    async inspectWrite(request: Parameters<ResultResourceStorePort["inspectWrite"]>[0]) {
      events.push("inspectWrite");
      return Object.freeze({
        kind: "published" as const,
        commandFingerprint: request.commandFingerprint,
        manifest,
        replayed: true as const,
      });
    },
    async beginStage() { events.push("beginStage"); throw new Error("unreachable"); },
    async appendChunk() { events.push("appendChunk"); throw new Error("unreachable"); },
    async finalizeIndex() { events.push("finalizeIndex"); throw new Error("unreachable"); },
    async publish() { events.push("publish"); throw new Error("unreachable"); },
    async getPublished(ref: ExactRef<"result-resource">) {
      events.push(`published:${ref.id}`);
      throw new Error("successor/published read must stay unreachable");
    },
    async getControl() {
      events.push("control");
      throw controlFailure;
    },
    async listPublished() { events.push("listPublished"); throw new Error("unreachable"); },
    openVerifiedRead() { events.push("openVerifiedRead"); throw new Error("unreachable"); },
  }) as ResultResourceStorePort;
  return createResultResourceApplicationService({
    store,
    sessionBindings: Object.freeze({
      async bindForResource(request: Parameters<ResultResourceSessionBindingPort["bindForResource"]>[0]) {
        events.push("session");
        return Object.freeze({
          sessionRef: request.sessionRef,
          stateAtFence: "active" as const,
          resourceFenceDigest: SESSION_FENCE,
        });
      },
    }),
    attemptBindings: Object.freeze({ async bindDispatchedAttempt() { throw new Error("unreachable"); } }),
    clock: Object.freeze({
      sampleClock() {
        events.push("clock");
        return Object.freeze({ wallTimeMs: 1_000, monotonicMs: 100, clockFingerprint: `sha256:${"61".repeat(32)}` });
      },
    }),
    ownerScope: OWNER_SCOPE,
  });
}

test("Memory composition projects current retention through get and list", async () => {
  const clock = createVirtualClock({
    schemaVersion: 1,
    seed: SEED,
    wallTimeMs: 10_000,
    monotonicMs: 1_000,
  });
  const kit = createSessionOperationResourceMemory(Object.freeze({
    schemaVersion: 1,
    seed: SEED,
    runtimeIdentity: IDENTITY,
    clock,
    faultPlan: null,
  }));
  const session = await kit.apis.sessions.create({
    sessionId: "session-retention",
    persistence: "ephemeral",
    idempotencyKey: "session-retention:create",
  });
  const bytes = new Uint8Array([65, 66, 67]);
  const created = await kit.apis.resultResources.create({
    resourceId: "resource-retention",
    sessionRef: session.ref,
    kind: "binary",
    mediaType: "application/octet-stream",
    chunks: (async function* () { yield bytes; })(),
    declaredBytes: bytes.byteLength,
    maxBytes: 1024,
    expectedContentDigest: sha256Digest(bytes),
    lineage: Object.freeze([]),
    retention: Object.freeze({ kind: "session" }),
    idempotencyKey: "resource-retention:create",
  });

  await kit.apis.resourceRetention.setRetention({
    ref: created.ref,
    expectedRetentionRevision: created.retentionRevision,
    retention: Object.freeze({ kind: "pinned" }),
    idempotencyKey: "resource-retention:pin",
  });

  await expect(kit.apis.resultResources.get(created.ref)).resolves.toMatchObject({
    retention: { kind: "pinned" },
    retentionRevision: 2,
  });
  await expect(kit.apis.resultResources.list({
    sessionRef: session.ref,
    retentionKinds: Object.freeze(["session"]),
    limit: 10,
  })).resolves.toMatchObject({ items: [] });
  await expect(kit.apis.resultResources.list({
    sessionRef: session.ref,
    retentionKinds: Object.freeze(["pinned"]),
    limit: 10,
  })).resolves.toMatchObject({
    items: [{ ref: created.ref, retention: { kind: "pinned" }, retentionRevision: 2 }],
  });
});

test("Memory composition uses current until retention for read, bind guard, expiry, and reopen", async () => {
  const clock = createVirtualClock({ schemaVersion: 1, seed: SEED, wallTimeMs: 20_000, monotonicMs: 2_000 });
  let kit = createSessionOperationResourceMemory(Object.freeze({
    schemaVersion: 1,
    seed: SEED,
    runtimeIdentity: IDENTITY,
    clock,
    faultPlan: null,
  }));
  const session = await kit.apis.sessions.create({
    sessionId: "session-until",
    persistence: "ephemeral",
    idempotencyKey: "session-until:create",
  });
  const bytes = new Uint8Array([65]);
  const createInput = Object.freeze({
    resourceId: "resource-until",
    sessionRef: session.ref,
    kind: "binary" as const,
    mediaType: "application/octet-stream",
    declaredBytes: 1,
    maxBytes: 1024,
    expectedContentDigest: sha256Digest(bytes),
    lineage: Object.freeze([]),
    retention: Object.freeze({ kind: "session" as const }),
    idempotencyKey: "resource-until:create",
  });
  const created = await kit.apis.resultResources.create({
    ...createInput,
    chunks: (async function* () { yield bytes; })(),
  });
  const currentRetention = Object.freeze({ kind: "until" as const, expiresAtMs: 21_000 });
  await kit.apis.resourceRetention.setRetention({
    ref: created.ref,
    expectedRetentionRevision: 1,
    retention: currentRetention,
    idempotencyKey: "resource-until:set",
  });

  const replay = await kit.apis.resultResources.create({
    ...createInput,
    chunks: (async function* () { yield bytes; })(),
  });
  expect(replay).toMatchObject({ retention: currentRetention, retentionRevision: 2 });
  const firstRead = await kit.apis.resultResources.read({ ref: created.ref }).next();
  expect(firstRead).toMatchObject({ done: false, value: bytes });
  const bound = await kit.apis.resultResources.bindForUse({
    sessionRef: session.ref,
    refs: Object.freeze([created.ref]),
    purpose: "model-input",
  });
  expect(bound.bindings[0]?.manifestDigest).toBe(MEMORY_MANIFEST_DIGEST);
  const independentlyComputedGuard = independentGuardDigest(Object.freeze({
    domain: "prologue.result-resource.use-guard.v1",
    manifestDigest: MEMORY_MANIFEST_DIGEST,
    ownerScopeDigest: deriveOwnerNamespaceDigest(OWNER_SCOPE),
    ref: created.ref,
    retention: currentRetention,
    schemaVersion: 1,
    sessionRef: session.ref,
  }));
  expect(independentlyComputedGuard).toBe(MEMORY_UNTIL_USE_GUARD_DIGEST);
  expect(bound.bindings[0]?.useGuardDigest).toBe(MEMORY_UNTIL_USE_GUARD_DIGEST);

  kit = await kit.controller.crashAndReopen(Object.freeze({
    schemaVersion: 1,
    mode: "same_runtime",
    runtimeIdentity: IDENTITY,
    clock,
  }));
  await expect(kit.apis.resultResources.get(created.ref)).resolves.toMatchObject({
    retention: currentRetention,
    retentionRevision: 2,
  });

  clock.advanceBy(1_000);
  await expect(kit.apis.resultResources.read({ ref: created.ref }).next()).rejects.toMatchObject({ code: "RESOURCE_EXPIRED" });
  await expect(kit.apis.resultResources.bindForUse({
    sessionRef: session.ref,
    refs: Object.freeze([created.ref]),
    purpose: "model-input",
  })).rejects.toMatchObject({ code: "RESOURCE_EXPIRED" });
  await expect(kit.apis.resultResources.list({ sessionRef: session.ref, limit: 10 })).resolves.toMatchObject({ items: [] });
});

test("source-local get/read/bind obey current-control order and fail closed before body access", async () => {
  const manifest = sourceManifest("resource-order");
  for (const method of ["get", "read", "bind"] as const) {
    const events: string[] = [];
    const api = sourceService({ manifests: Object.freeze([manifest]), events, controlFor: () => null });
    let observed: unknown;
    try {
      if (method === "get") await api.get(manifest.ref);
      else if (method === "read") await api.read({ ref: manifest.ref }).next();
      else await api.bindForUse({ sessionRef: SESSION_REF, refs: Object.freeze([manifest.ref]), purpose: "model-input" });
    } catch (error) {
      observed = error;
    }
    expect(stableErrorCode(observed), method).toBe("RECONCILIATION_REQUIRED");
    expect(events, method).toEqual(method === "bind"
      ? ["session", "clock", "published:resource-order", "control:resource-order"]
      : ["clock", "published:resource-order", "session", "control:resource-order"]);
    expect(events).not.toContain("openVerifiedRead");
    expect(Object.keys(observed as object).sort(), method).toEqual(method === "bind"
      ? ["code", "recovery", "resourceRef", "retry", "sessionRef"]
      : ["code", "recovery", "resourceRef", "retry"]);
  }
});

test("source-local current control maps purging/purged and list late states without reading ahead", async () => {
  const first = sourceManifest("resource-a", Object.freeze({ kind: "session" }), 100);
  const second = sourceManifest("resource-b", Object.freeze({ kind: "session" }), 200);
  const purgeFields = Object.freeze({
    purgeCommandFingerprint: `sha256:${"41".repeat(32)}` as Sha256Digest,
    purgeGuardDigest: `sha256:${"42".repeat(32)}` as Sha256Digest,
  });
  const purging = Object.freeze({
    ...availableControl(first, Object.freeze({ kind: "pinned" })),
    state: "purging" as const,
    ...purgeFields,
    preparedAtMs: 900,
    keyDestruction: "pending" as const,
  });
  const purged = Object.freeze({
    ...availableControl(first, Object.freeze({ kind: "pinned" })),
    state: "purged" as const,
    ...purgeFields,
    keyDestroyed: true as const,
    cleanup: "complete" as const,
    purgedAtMs: 950,
  });
  for (const [control, code] of [[purging, "RESOURCE_UNAVAILABLE"], [purged, "RESOURCE_NOT_FOUND"]] as const) {
    for (const method of ["get", "read", "bind"] as const) {
      const api = sourceService({ manifests: Object.freeze([first]), events: [], controlFor: () => control });
      const operation = method === "get"
        ? api.get(first.ref)
        : method === "read"
          ? api.read({ ref: first.ref }).next()
          : api.bindForUse({ sessionRef: SESSION_REF, refs: Object.freeze([first.ref]), purpose: "model-input" });
      await expect(operation, `${method}:${control.state}`).rejects.toMatchObject({ code });
    }
  }

  const events: string[] = [];
  const api = sourceService({
    manifests: Object.freeze([first, second]),
    events,
    nextCursor: "cursor-next",
    controlFor: (manifest) => manifest.ref.id === first.ref.id
      ? purging
      : availableControl(second, Object.freeze({ kind: "pinned" }), 4),
  });
  await expect(api.list({ sessionRef: SESSION_REF, retentionKinds: Object.freeze(["pinned"]), limit: 2 })).resolves.toMatchObject({
    items: [{ ref: second.ref, retention: { kind: "pinned" }, retentionRevision: 4 }],
    nextCursor: "cursor-next",
  });
  expect(events).toEqual(["session", "clock", "listPublished", "control:resource-a", "control:resource-b"]);

  const corruptEvents: string[] = [];
  const corrupt = sourceService({
    manifests: Object.freeze([first, second]),
    events: corruptEvents,
    controlFor: (manifest) => manifest.ref.id === first.ref.id ? Object.freeze({ bad: true }) : availableControl(second, { kind: "pinned" }),
  });
  await expect(corrupt.list({ sessionRef: SESSION_REF, limit: 2 })).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
  expect(corruptEvents).toEqual(["session", "clock", "listPublished", "control:resource-a"]);
});

test("source-local control corruption, relation drift, and Store throws use the stable closed mapping", async () => {
  const manifest = sourceManifest("resource-corrupt");
  const definiteUnavailable = Object.freeze({
    code: "RESOURCE_UNAVAILABLE",
    retry: "same_input",
    recovery: "repair_storage",
  });
  const cases: readonly Readonly<{ label: string; control: () => unknown; code: string }>[] = Object.freeze([
    Object.freeze({ label: "absent", control: () => null, code: "RECONCILIATION_REQUIRED" }),
    Object.freeze({ label: "malformed", control: () => Object.freeze({ bad: true }), code: "RECONCILIATION_REQUIRED" }),
    Object.freeze({
      label: "ref drift",
      control: () => Object.freeze({
        ...availableControl(manifest, Object.freeze({ kind: "pinned" })),
        ref: Object.freeze({ ...manifest.ref, id: "foreign-resource" }),
      }),
      code: "RECONCILIATION_REQUIRED",
    }),
    Object.freeze({
      label: "session drift",
      control: () => Object.freeze({
        ...availableControl(manifest, Object.freeze({ kind: "pinned" })),
        sessionRef: Object.freeze({ ...SESSION_REF, id: "foreign-session" }),
      }),
      code: "RECONCILIATION_REQUIRED",
    }),
    Object.freeze({
      label: "manifest digest drift",
      control: () => Object.freeze({
        ...availableControl(manifest, Object.freeze({ kind: "pinned" })),
        manifestDigest: `sha256:${"51".repeat(32)}`,
      }),
      code: "RECONCILIATION_REQUIRED",
    }),
    Object.freeze({ label: "definite unavailable", control: () => { throw definiteUnavailable; }, code: "RESOURCE_UNAVAILABLE" }),
    Object.freeze({ label: "unknown throw", control: () => { throw new Error("secret raw cause"); }, code: "RECONCILIATION_REQUIRED" }),
  ]);
  for (const row of cases) {
    const events: string[] = [];
    const api = sourceService({ manifests: Object.freeze([manifest]), events, controlFor: row.control });
    let observed: unknown;
    try { await api.get(manifest.ref); } catch (error) { observed = error; }
    expect(stableErrorCode(observed), row.label).toBe(row.code);
    expect(events, row.label).toEqual(["clock", "published:resource-corrupt", "session", "control:resource-corrupt"]);
    expect(`${JSON.stringify(observed)}:${String(observed)}`, row.label).not.toContain("secret raw cause");
  }
});

test("get/read/list/bind remap definite, unknown, and captured Application errors with call-site safe keys", async () => {
  const first = sourceManifest("resource-failure-a", Object.freeze({ kind: "session" }), 100);
  const second = sourceManifest("resource-failure-b", Object.freeze({ kind: "session" }), 200);
  const captureEvents: string[] = [];
  const captureApi = sourceService({ manifests: Object.freeze([]), events: captureEvents, controlFor: () => null });
  let capturedApplicationError: unknown;
  try { await captureApi.get(first.ref); } catch (error) { capturedApplicationError = error; }
  expect(stableErrorCode(capturedApplicationError)).toBe("RESOURCE_NOT_FOUND");

  const failures = Object.freeze([
    Object.freeze({
      label: "definite unavailable",
      error: Object.freeze({ code: "RESOURCE_UNAVAILABLE", retry: "same_input", recovery: "repair_storage" }),
      expectedCode: "RESOURCE_UNAVAILABLE",
    }),
    Object.freeze({ label: "unknown throw", error: new Error("raw secret cause"), expectedCode: "RECONCILIATION_REQUIRED" }),
    Object.freeze({ label: "captured ResultResourceError", error: capturedApplicationError, expectedCode: "RECONCILIATION_REQUIRED" }),
  ]);
  for (const failure of failures) {
    for (const method of ["get", "read", "list", "bind"] as const) {
      const events: string[] = [];
      const api = sourceService({
        manifests: Object.freeze([first, second]),
        events,
        controlFor: () => { throw failure.error; },
      });
      let observed: unknown;
      try {
        if (method === "get") await api.get(first.ref);
        else if (method === "read") await api.read({ ref: first.ref }).next();
        else if (method === "list") await api.list({ sessionRef: SESSION_REF, limit: 2 });
        else await api.bindForUse({ sessionRef: SESSION_REF, refs: Object.freeze([first.ref, second.ref]), purpose: "model-input" });
      } catch (error) {
        observed = error;
      }
      expect(stableErrorCode(observed), `${failure.label}:${method}`).toBe(failure.expectedCode);
      const expectedEvents = method === "list"
        ? ["session", "clock", "listPublished", "control:resource-failure-a"]
        : method === "bind"
          ? ["session", "clock", "published:resource-failure-a", "control:resource-failure-a"]
          : ["clock", "published:resource-failure-a", "session", "control:resource-failure-a"];
      expect(events, `${failure.label}:${method}`).toEqual(expectedEvents);
      expect(events).not.toContain("openVerifiedRead");
      const expectedKeys = method === "list"
        ? ["code", "recovery", "retry", "sessionRef"]
        : method === "bind"
          ? ["code", "recovery", "resourceRef", "retry", "sessionRef"]
          : ["code", "recovery", "resourceRef", "retry"];
      expect(Object.keys(observed as object).sort(), `${failure.label}:${method}`).toEqual(expectedKeys);
      expect(`${JSON.stringify(observed)}:${String(observed)}`).not.toContain("raw secret cause");
    }
  }
});

test("published replay remaps control throws and stops before successor/body/write paths", async () => {
  const manifest = sourceManifest("resource-replay");
  const captureApi = sourceService({ manifests: Object.freeze([]), events: [], controlFor: () => null });
  let capturedApplicationError: unknown;
  try { await captureApi.get(manifest.ref); } catch (error) { capturedApplicationError = error; }
  const failures = Object.freeze([
    Object.freeze({
      label: "definite unavailable",
      error: Object.freeze({ code: "RESOURCE_UNAVAILABLE", retry: "same_input", recovery: "repair_storage" }),
      expectedCode: "RESOURCE_UNAVAILABLE",
    }),
    Object.freeze({ label: "unknown throw", error: new Error("replay raw cause"), expectedCode: "RECONCILIATION_REQUIRED" }),
    Object.freeze({ label: "captured ResultResourceError", error: capturedApplicationError, expectedCode: "RECONCILIATION_REQUIRED" }),
  ]);
  for (const failure of failures) {
    const events: string[] = [];
    const api = replayService(manifest, failure.error, events);
    let observed: unknown;
    try {
      await api.create({
        resourceId: manifest.ref.id,
        sessionRef: SESSION_REF,
        kind: manifest.kind,
        mediaType: manifest.mediaType,
        chunks: (async function* () { yield new Uint8Array([65]); })(),
        declaredBytes: manifest.byteLength,
        maxBytes: 1024,
        expectedContentDigest: manifest.contentDigest,
        lineage: Object.freeze([]),
        retention: manifest.retention,
        idempotencyKey: "resource-replay:create",
      });
    } catch (error) {
      observed = error;
    }
    expect(stableErrorCode(observed), failure.label).toBe(failure.expectedCode);
    expect(events, failure.label).toEqual(["session", "inspectWrite", "clock", "control"]);
    expect(Object.keys(observed as object).sort(), failure.label).toEqual([
      "code", "recovery", "resourceRef", "retry", "sessionRef",
    ]);
    expect(`${JSON.stringify(observed)}:${String(observed)}`).not.toContain("replay raw cause");
  }
});

test("source-local list hides late retention mismatch and expiry while preserving the Store cursor", async () => {
  const mismatch = sourceManifest("resource-mismatch", Object.freeze({ kind: "session" }), 100);
  const expired = sourceManifest("resource-expired", Object.freeze({ kind: "session" }), 200);
  const events: string[] = [];
  const api = sourceService({
    manifests: Object.freeze([mismatch, expired]),
    events,
    nextCursor: "cursor-under-filled",
    controlFor: (manifest) => manifest.ref.id === mismatch.ref.id
      ? availableControl(manifest, Object.freeze({ kind: "pinned" }), 2)
      : availableControl(manifest, Object.freeze({ kind: "until", expiresAtMs: 1_000 }), 3),
  });
  await expect(api.list({
    sessionRef: SESSION_REF,
    retentionKinds: Object.freeze(["session"]),
    limit: 2,
  })).resolves.toEqual(Object.freeze({ items: Object.freeze([]), nextCursor: "cursor-under-filled" }));
  expect(events).toEqual(["session", "clock", "listPublished", "control:resource-mismatch", "control:resource-expired"]);
});
