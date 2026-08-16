import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { type ExactRef, type OwnerScope } from "../../src/kernel/identity.js";
import {
  createPreparedInputResourceWriter,
  type PreparedInputRecoverInput,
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

type FixtureCase = Readonly<{
  id: string;
  operation: "prepared-input-recover";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-040";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/prepared-input-recover.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/application/resource-service.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const OWNER = Object.freeze({
  appId: "prologue.prepared.input.recover",
  ownerSubjectId: "owner-007-i",
}) satisfies OwnerScope;
const SESSION = Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 });
const FENCE = sha256Digest(new TextEncoder().encode("prepare-attempt-fact"));
const CLOCK = Object.freeze({
  wallTimeMs: 1700000001000,
  monotonicMs: 1000,
  clockFingerprint: "clock-007-i",
});
const CONTENT = "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a" as const;
const WRITE = Object.freeze({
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
  const stages = new Map<string, { fingerprint: Sha256Digest; chunks: Uint8Array[] }>();
  const published = new Map<string, ResultResourcePublishedManifestV1>();
  const controls = new Map<string, ResultResourceRetentionControlV1>();
  const commands = new Map<string, ResultResourceWriteInspection>();
  const counts = { getPublished: 0, publish: 0, clock: 0 };
  const store: ResultResourceStorePort = Object.freeze({
    async capabilities() {
      return Object.freeze({ schemaVersion: 1 as const, maxResourceBytes: 16777216, maxOpenStages: 8 });
    },
    async inspectWrite(input) {
      return commands.get(input.idempotencyKey) ?? Object.freeze({ kind: "absent" as const });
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
      counts.publish += 1;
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
      counts.getPublished += 1;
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
  return Object.freeze({ store, counts });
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

function makeWriter(store = makeStore()) {
  const writer = createPreparedInputResourceWriter({
    store: store.store,
    sessionBindings: sessionBindings(),
    preparedAttemptBindings: preparedBindings(),
    clock: {
      sampleClock: () => {
        store.counts.clock += 1;
        return CLOCK;
      },
    },
    ownerScope: OWNER,
  });
  return Object.freeze({ writer, store });
}

describe("WO-ITEM-04-007-I recoverPreparedInput", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-040");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is RESOURCE_INVALID with zero getPublished", async () => {
    const { writer, store } = makeWriter();
    const error = await captureError(() =>
      writer.recoverPreparedInput(FIXTURE.cases[0]?.input as unknown as PreparedInputRecoverInput),
    );
    expect(error).toMatchObject({ code: "RESOURCE_INVALID" });
    expect(store.counts.getPublished).toBe(0);
    expect(store.counts.publish).toBe(0);
    expect(store.counts.clock).toBe(0);
  });

  it("recovers refs and contentDigest after write without publishing again", async () => {
    const { writer, store } = makeWriter();
    const written = await writer.writePreparedInput(WRITE);
    store.counts.publish = 0;
    store.counts.clock = 0;
    store.counts.getPublished = 0;
    const recovered = await writer.recoverPreparedInput({
      sessionRef: SESSION,
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      resourceRef: written.resourceRef,
      expectedContentDigest: CONTENT,
    });
    expect(recovered).toEqual({
      resourceRef: written.resourceRef,
      sessionRef: SESSION,
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      role: "preparation_input",
      mediaType: "application/json",
      canonicalJsonUtf8Bytes: 2,
      contentDigest: CONTENT,
    });
    expect(Object.keys(recovered)).not.toContain("valueFingerprint");
    expect(store.counts.publish).toBe(0);
    expect(store.counts.clock).toBe(0);
    expect(store.counts.getPublished).toBe(1);
    expect(Object.isFrozen(recovered)).toBe(true);
  });

  it("rejects a digest mismatch as IDEMPOTENCY_CONFLICT", async () => {
    const { writer, store } = makeWriter();
    const written = await writer.writePreparedInput(WRITE);
    store.counts.publish = 0;
    store.counts.clock = 0;
    const error = await captureError(() =>
      writer.recoverPreparedInput({
        sessionRef: SESSION,
        operationRef: OPERATION,
        attemptRef: ATTEMPT,
        resourceRef: written.resourceRef,
        expectedContentDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
      }),
    );
    expect(error).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(store.counts.publish).toBe(0);
    expect(store.counts.clock).toBe(0);
  });

  it("maps absent and foreign session to the same RESOURCE_NOT_FOUND", async () => {
    const { writer, store } = makeWriter();
    const written = await writer.writePreparedInput(WRITE);
    store.counts.publish = 0;
    const absent = await captureError(() =>
      writer.recoverPreparedInput({
        sessionRef: SESSION,
        operationRef: OPERATION,
        attemptRef: ATTEMPT,
        resourceRef: { kind: "result-resource", id: "pfin:missing", revision: 1 },
        expectedContentDigest: CONTENT,
      }),
    );
    const foreign = await captureError(() =>
      writer.recoverPreparedInput({
        sessionRef: { kind: "session", id: "other", revision: 1 },
        operationRef: OPERATION,
        attemptRef: ATTEMPT,
        resourceRef: written.resourceRef,
        expectedContentDigest: CONTENT,
      }),
    );
    expect(absent).toMatchObject({ code: "RESOURCE_NOT_FOUND" });
    expect(foreign).toMatchObject({ code: "RESOURCE_NOT_FOUND" });
    expect(store.counts.publish).toBe(0);
  });

  it("source only rereads published truth", () => {
    expect(SOURCE).toContain("recoverPreparedInput");
    expect(SOURCE).toContain("getPublished");
    expect(SOURCE).toContain("expectedContentDigest");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
  });
});
