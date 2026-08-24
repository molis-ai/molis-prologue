import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../src/kernel/identity.js";
import {
  createPreparedInputResourceWriter,
  type PreparedInputWriteInput,
} from "../../src/session/application/resource-service.js";
import {
  computeResultResourceManifestDigest,
  validateResultResourcePublishedManifest,
  validateResultResourceRetentionControl,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetentionControlV1,
  type Sha256Digest,
} from "../../src/session/domain/result-resource.js";
import type {
  PreparedAttemptBindingPort,
  ResultResourceSessionBindingPort,
} from "../../src/session/ports/resource-prerequisites.js";
import type {
  ResultResourceStageRef,
  ResultResourceStorePort,
  ResultResourceWriteInspection,
} from "../../src/session/ports/resource-store.js";

type Expected = Readonly<{ result: "error"; code: string }>;
type FixtureCase = Readonly<{
  id: string;
  operation: "prepared-input-write";
  input: Record<string, unknown>;
  expected: Expected;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-039";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/prepared-input-write.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/application/resource-service.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const OWNER = Object.freeze({
  appId: "prologue.prepared.input.write",
  ownerSubjectId: "owner-007-h",
}) satisfies OwnerScope;
const SESSION = Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 });
const FENCE = sha256Digest(new TextEncoder().encode("prepare-attempt-fact"));
const CLOCK = Object.freeze({
  wallTimeMs: 1700000001000,
  monotonicMs: 1000,
  clockFingerprint: "clock-007-h",
});
const LEGAL = Object.freeze({
  sessionRef: SESSION,
  operationRef: OPERATION,
  attemptRef: ATTEMPT,
  resourceId: "pfin:c4edcfa52c3cf6ecaf695409a6c5e45c1140d21a83b97e0c149e3fc2b4b3b2b0",
  sourceHex: "7b7d",
  canonicalJsonUtf8Bytes: 2,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  idempotencyKey: "pfp:input:legal",
}) satisfies PreparedInputWriteInput;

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

function makeStore() {
  const stages = new Map<string, { fingerprint: Sha256Digest; chunks: Uint8Array[]; clock: typeof CLOCK }>();
  const published = new Map<string, ResultResourcePublishedManifestV1>();
  const controls = new Map<string, ResultResourceRetentionControlV1>();
  const commands = new Map<string, ResultResourceWriteInspection>();
  const counts = { begin: 0, append: 0, publish: 0, dispatched: 0, prepared: 0 };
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
      counts.begin += 1;
      const retained = commands.get(input.idempotencyKey);
      if (retained?.kind === "published") {
        throw Object.freeze({ code: "STORAGE_UNAVAILABLE" });
      }
      const stageRef = `stage:${input.resourceId}` as ResultResourceStageRef;
      stages.set(stageRef, { fingerprint: input.commandFingerprint, chunks: [], clock: CLOCK });
      commands.set(input.idempotencyKey, Object.freeze({
        kind: "staging" as const,
        commandFingerprint: input.commandFingerprint,
        stageRef,
        nextChunkIndex: 0,
        durableBytes: 0,
        acceptedClock: CLOCK,
      }));
      return Object.freeze({
        stageRef,
        nextChunkIndex: 0 as const,
        acceptedClock: CLOCK,
        replayed: false,
      });
    },
    async appendChunk(input) {
      counts.append += 1;
      const stage = stages.get(input.stageRef);
      if (!stage) throw Object.freeze({ code: "STORAGE_UNAVAILABLE" });
      stage.chunks.push(new Uint8Array(input.bytes));
      const durableBytes = stage.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
      return Object.freeze({
        chunkIndex: input.chunkIndex,
        chunkDigest: digestBytes("prologue.resource.chunk.v1", input.chunkIndex, input.bytes),
        durableBytes,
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
      counts.publish += 1;
      const retained = commands.get(input.idempotencyKey);
      if (retained?.kind === "published") {
        return Object.freeze({ manifest: retained.manifest, replayed: true });
      }
      const manifestDigest = computeResultResourceManifestDigest(input.manifest);
      const manifest = validateResultResourcePublishedManifest(Object.freeze({
        ...input.manifest,
        manifestDigest,
      }));
      published.set(manifest.ref.id, manifest);
      controls.set(manifest.ref.id, validateResultResourceRetentionControl(Object.freeze({
        schemaVersion: 1 as const,
        ref: manifest.ref,
        sessionRef: manifest.sessionRef,
        manifestDigest: manifest.manifestDigest,
        retentionRevision: 1,
        retention: manifest.retention,
        updatedAtMs: CLOCK.wallTimeMs,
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
      return published.get(ref.id) ?? null;
    },
    async getControl(ref: ExactRef<"result-resource">) {
      return controls.get(ref.id) ?? null;
    },
    async listPublished() {
      return Object.freeze({ manifests: Object.freeze([]), snapshotDigest: sha256Digest(new Uint8Array()) });
    },
    openVerifiedRead() {
      throw Object.freeze({ code: "RESOURCE_NOT_FOUND" });
    },
  });
  return Object.freeze({ store, counts, published, controls });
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

function preparedBindings(counts: { prepared: number }): PreparedAttemptBindingPort {
  return Object.freeze({
    async bindPreparedAttempt(input) {
      counts.prepared += 1;
      return Object.freeze({
        attemptRef: input.attemptRef,
        operationRef: input.operationRef,
        sessionRef: input.sessionRef,
        preparationFenceDigest: FENCE,
      });
    },
  });
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

function makeService(counts: { dispatched: number; prepared: number }, store = makeStore()) {
  const api = createPreparedInputResourceWriter({
    store: store.store,
    sessionBindings: sessionBindings(),
    preparedAttemptBindings: preparedBindings(counts),
    clock: { sampleClock: () => CLOCK },
    ownerScope: OWNER,
  });
  return Object.freeze({ api, store });
}

describe("WO-ITEM-04-007-H writePreparedInput", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-039");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is RESOURCE_INVALID with zero dispatch bind", async () => {
    const counts = { dispatched: 0, prepared: 0 };
    const { api, store } = makeService(counts);
    const error = await captureError(() =>
      api.writePreparedInput(FIXTURE.cases[0]?.input as unknown as PreparedInputWriteInput),
    );
    expect(error).toMatchObject({ code: "RESOURCE_INVALID" });
    expect(counts.prepared).toBe(0);
    expect(store.counts.publish).toBe(0);
  });

  it("publishes preparation_input without bindDispatchedAttempt", async () => {
    const counts = { dispatched: 0, prepared: 0 };
    const { api, store } = makeService(counts);
    const receipt = await api.writePreparedInput(LEGAL);
    expect(counts.prepared).toBe(1);
    expect(store.counts.publish).toBe(1);
    expect(receipt).toEqual({
      resourceRef: { kind: "result-resource", id: LEGAL.resourceId, revision: 1 },
      sessionRef: SESSION,
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      role: "preparation_input",
      mediaType: "application/json",
      canonicalJsonUtf8Bytes: 2,
      valueFingerprint: LEGAL.valueFingerprint,
      contentDigest: "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a",
    });
    const published = store.published.get(LEGAL.resourceId);
    expect(published?.kind).toBe("json");
    expect(published?.producedByAttemptRef).toEqual(ATTEMPT);
    expect(published?.attemptFenceDigest).toBe(FENCE);
    expect(published?.lineage).toEqual([]);
    expect(published?.retention).toEqual({ kind: "session" });
    expect(Object.isFrozen(receipt)).toBe(true);
  });

  it("same-key replay returns the original receipt", async () => {
    const counts = { dispatched: 0, prepared: 0 };
    const { api, store } = makeService(counts);
    const first = await api.writePreparedInput(LEGAL);
    const second = await api.writePreparedInput(LEGAL);
    expect(second).toEqual(first);
    expect(store.counts.publish).toBe(1);
  });

  it("published replay observes the current purging control", async () => {
    const counts = { dispatched: 0, prepared: 0 };
    const { api, store } = makeService(counts);
    await api.writePreparedInput(LEGAL);
    const current = store.controls.get(LEGAL.resourceId);
    if (!current || current.state !== "available") throw new Error("missing current control");
    store.controls.set(LEGAL.resourceId, validateResultResourceRetentionControl(Object.freeze({
      ...current,
      state: "purging" as const,
      purgeCommandFingerprint: sha256Digest(new TextEncoder().encode("prepared-replay-purge")),
      purgeGuardDigest: sha256Digest(new TextEncoder().encode("prepared-replay-guard")),
      preparedAtMs: CLOCK.wallTimeMs,
      keyDestruction: "pending" as const,
    })));
    const error = await captureError(() => api.writePreparedInput(LEGAL));
    expect(error).toMatchObject({ code: "RESOURCE_UNAVAILABLE" });
    expect(store.counts.publish).toBe(1);
  });

  it("keeps ResultResourceApi at the accepted five methods", () => {
    expect(SOURCE).toContain("return Object.freeze({ create, regenerate, get, list, read, bindForUse });");
    expect(SOURCE).toContain("return Object.freeze({ writePreparedInput, recoverPreparedInput, readPreparedInput });");
  });

  it("source stays on the existing store write path", () => {
    expect(SOURCE).toContain("createPreparedInputResourceWriter");
    expect(SOURCE).toContain("writePreparedInput");
    expect(SOURCE).toContain("bindPreparedAttempt");
    expect(SOURCE).toContain("compilePreparedInputResourcePersistRecordV1");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
    expect(deriveOwnerNamespaceDigest({
      appId: OWNER.appId,
      ownerSubjectId: OWNER.ownerSubjectId,
    }).startsWith("sha256:")).toBe(true);
  });
});
