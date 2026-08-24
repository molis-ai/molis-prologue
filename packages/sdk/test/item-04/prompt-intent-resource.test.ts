import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { type ExactRef, type OwnerScope } from "../../src/kernel/identity.js";
import {
  createPromptIntentResourceWriter,
  type PromptIntentRecoverInput,
  type PromptIntentWriteInput,
} from "../../src/session/application/resource-service.js";
import {
  RESULT_RESOURCE_CHUNK_BYTES,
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
  operation: "prompt-intent-write";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-071";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/prompt-intent-resource.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/application/resource-service.ts", import.meta.url),
  "utf8",
);
const DOMAIN_SOURCE = readFileSync(
  new URL("../../src/session/domain/prompt-intent-resource.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const OWNER = Object.freeze({
  appId: "prologue.prompt.intent.resource",
  ownerSubjectId: "owner-007-k",
}) satisfies OwnerScope;
const SESSION = Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 });
const FENCE = sha256Digest(new TextEncoder().encode("prepare-attempt-fact"));
const CLOCK = Object.freeze({
  wallTimeMs: 1700000001000,
  monotonicMs: 1000,
  clockFingerprint: "clock-007-k",
});
const CONTENT = "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a" as const;
const LEGAL = Object.freeze({
  sessionRef: SESSION,
  operationRef: OPERATION,
  attemptRef: ATTEMPT,
  resourceId: "pfprompt:c4edcfa52c3cf6ecaf695409a6c5e45c1140d21a83b97e0c149e3fc2b4b3b2b0",
  sourceHex: "7b7d",
  canonicalUtf8Bytes: 2,
  messageIntentFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666",
  idempotencyKey: "pfr:prompt-write:legal",
}) satisfies PromptIntentWriteInput;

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
  const published = new Map<string, { manifest: ResultResourcePublishedManifestV1; bytes: Uint8Array }>();
  const controls = new Map<string, ResultResourceRetentionControlV1>();
  const commands = new Map<string, ResultResourceWriteInspection>();
  const counts = { begin: 0, append: 0, publish: 0, getPublished: 0, read: 0, dispatched: 0, prepared: 0 };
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
      counts.append += 1;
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
      const retained = commands.get(input.idempotencyKey);
      if (retained?.kind === "published") {
        return Object.freeze({ manifest: retained.manifest, replayed: true });
      }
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
      return published.get(ref.id)?.manifest ?? null;
    },
    async getControl(ref: ExactRef<"result-resource">) {
      return controls.get(ref.id) ?? null;
    },
    async listPublished() {
      return Object.freeze({ manifests: Object.freeze([]), snapshotDigest: sha256Digest(new Uint8Array()) });
    },
    openVerifiedRead(request) {
      counts.read += 1;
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

function makeWriter() {
  const counts = { prepared: 0 };
  const store = makeStore();
  const writer = createPromptIntentResourceWriter({
    store: store.store,
    sessionBindings: sessionBindings(),
    preparedAttemptBindings: preparedBindings(counts),
    clock: { sampleClock: () => CLOCK },
    ownerScope: OWNER,
  });
  return Object.freeze({ writer, store, counts });
}

describe("WO-ITEM-04-007-K createPromptIntentResourceWriter", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-071");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is RESOURCE_INVALID with zero publish", async () => {
    const harness = makeWriter();
    const error = await captureError(() =>
      harness.writer.writePromptIntent(FIXTURE.cases[0]?.input as unknown as PromptIntentWriteInput),
    );
    expect(error).toMatchObject({ code: "RESOURCE_INVALID" });
    expect(harness.counts.prepared).toBe(0);
    expect(harness.store.counts.publish).toBe(0);
  });

  it("writes prompt intent and reads the same opaque bytes", async () => {
    const harness = makeWriter();
    const receipt = await harness.writer.writePromptIntent(LEGAL);
    expect(harness.counts.prepared).toBe(1);
    expect(harness.store.counts.publish).toBe(1);
    expect(receipt).toEqual({
      resourceRef: { kind: "result-resource", id: LEGAL.resourceId, revision: 1 },
      sessionRef: SESSION,
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      role: "product_function_prompt_intent",
      mediaType: "application/vnd.prologue.model-input-intent-v1+json",
      canonicalUtf8Bytes: 2,
      messageIntentFingerprint: LEGAL.messageIntentFingerprint,
      contentDigest: CONTENT,
    });
    const published = harness.store.published.get(LEGAL.resourceId);
    expect(published?.manifest.kind).toBe("json");
    expect(published?.manifest.mediaType).toBe("application/vnd.prologue.model-input-intent-v1+json");
    expect(published?.manifest.producedByAttemptRef).toEqual(ATTEMPT);
    expect(published?.manifest.attemptFenceDigest).toBe(FENCE);
    expect(published?.manifest.lineage).toEqual([]);
    expect(Object.isFrozen(receipt)).toBe(true);
    const recoverInput = Object.freeze({
      sessionRef: SESSION,
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      resourceRef: receipt.resourceRef,
      expectedContentDigest: CONTENT,
    }) satisfies PromptIntentRecoverInput;
    const recovered = await harness.writer.recoverPromptIntent(recoverInput);
    expect(recovered).toEqual({
      resourceRef: receipt.resourceRef,
      sessionRef: SESSION,
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      role: "product_function_prompt_intent",
      mediaType: "application/vnd.prologue.model-input-intent-v1+json",
      canonicalUtf8Bytes: 2,
      contentDigest: CONTENT,
    });
    const body = await harness.writer.readPromptIntent(recoverInput);
    expect(Array.from(body)).toEqual([123, 125]);
    expect(harness.store.counts.publish).toBe(1);
  });

  it("replays the same prompt-intent key", async () => {
    const harness = makeWriter();
    const first = await harness.writer.writePromptIntent(LEGAL);
    const second = await harness.writer.writePromptIntent(LEGAL);
    expect(second).toEqual(first);
    expect(harness.store.counts.publish).toBe(1);
  });

  it("published prompt-intent replay observes the current purging control", async () => {
    const harness = makeWriter();
    await harness.writer.writePromptIntent(LEGAL);
    const current = harness.store.controls.get(LEGAL.resourceId);
    if (!current || current.state !== "available") throw new Error("missing current control");
    harness.store.controls.set(LEGAL.resourceId, validateResultResourceRetentionControl(Object.freeze({
      ...current,
      state: "purging" as const,
      purgeCommandFingerprint: sha256Digest(new TextEncoder().encode("prompt-replay-purge")),
      purgeGuardDigest: sha256Digest(new TextEncoder().encode("prompt-replay-guard")),
      preparedAtMs: CLOCK.wallTimeMs,
      keyDestruction: "pending" as const,
    })));
    const error = await captureError(() => harness.writer.writePromptIntent(LEGAL));
    expect(error).toMatchObject({ code: "RESOURCE_UNAVAILABLE" });
    expect(harness.store.counts.publish).toBe(1);
  });

  it("conflicts when recover expects a different digest", async () => {
    const harness = makeWriter();
    const receipt = await harness.writer.writePromptIntent(LEGAL);
    const error = await captureError(() =>
      harness.writer.recoverPromptIntent({
        sessionRef: SESSION,
        operationRef: OPERATION,
        attemptRef: ATTEMPT,
        resourceRef: receipt.resourceRef,
        expectedContentDigest: "sha256:8888888888888888888888888888888888888888888888888888888888888888",
      }),
    );
    expect(error).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("keeps ResultResourceApi at the accepted five methods", () => {
    expect(SERVICE_SOURCE).toContain("return Object.freeze({ create, regenerate, get, list, read, bindForUse });");
    expect(SERVICE_SOURCE).toContain("return Object.freeze({ writePreparedInput, recoverPreparedInput, readPreparedInput });");
    expect(SERVICE_SOURCE).toContain("return Object.freeze({ writePromptIntent, recoverPromptIntent, readPromptIntent });");
  });

  it("source stays in session/kernel and does not invent a codec", () => {
    expect(SERVICE_SOURCE).toContain("createPromptIntentResourceWriter");
    expect(SERVICE_SOURCE).toContain("product_function_prompt_intent");
    expect(DOMAIN_SOURCE).toContain("compilePromptIntentResourcePersistRecordV1");
    expect(SERVICE_SOURCE).not.toContain("function/domain");
    expect(SERVICE_SOURCE).not.toContain("promptBuilder(");
    expect(DOMAIN_SOURCE).not.toContain("JSON.parse");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
    expect(SERVICE_SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
