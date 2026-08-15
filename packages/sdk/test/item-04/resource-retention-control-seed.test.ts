import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { ClockReading } from "../../src/host/contract.js";
import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createResultResourceApplicationService,
  type ResultResourceApi,
} from "../../src/session/application/resource-service.js";
import {
  computeResultResourceManifestDigest,
  validateResultResourcePublishedManifest,
  validateResultResourceRetentionControl,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetention,
  type ResultResourceRetentionControlV1,
  type Sha256Digest,
} from "../../src/session/domain/result-resource.js";
import type {
  ResultResourceStageRef,
  ResultResourceStorePort,
  ResultResourceWriteInspection,
} from "../../src/session/ports/resource-store.js";

const FIXTURE_PATH = new URL("../fixtures/item-04/resource-retention-control-seed-v1.json", import.meta.url);
const ROOT_KEYS = ["schemaVersion", "fixtureId", "cases"] as const;
const CASE_IDS = [
  "seed-on-publish",
  "replay-keeps-revision-1",
  "control-not-in-manifest",
  "missing-control-reconcile",
] as const;
const OWNER_SCOPE: OwnerScope = Object.freeze({
  appId: "prologue.fixture",
  ownerSubjectId: "fixture-owner",
});
const CLOCK: ClockReading = Object.freeze({
  wallTimeMs: 1000,
  monotonicMs: 1000,
  clockFingerprint: "clock-seed",
});
const SESSION_REF: ExactRef<"session"> = Object.freeze({ kind: "session", id: "session-seed", revision: 1 });
const RESOURCE_ID = "resource-seed";
const IDEMPOTENCY_KEY = "seed-publish";
const BODY = new Uint8Array([65]);
const ENCODER = new TextEncoder();
const SESSION_FENCE = sha256Digest(ENCODER.encode("session-fence-seed"));
const CONTENT_DIGEST = sha256Digest(BODY);

type FixtureExpected = Readonly<{
  code: string | null;
  state?: "available";
  schemaVersion?: 1;
  retentionRevision?: number;
  snapshotRetentionRevision?: number;
  contentRevision?: number;
  publishCalls?: number;
  forbiddenManifestKeys?: readonly string[];
}>;
type FixtureCase = Readonly<{ id: string; expected: FixtureExpected }>;
type FixtureRoot = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-025";
  cases: readonly FixtureCase[];
}>;

const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8")) as FixtureRoot;

function copyRetention(input: ResultResourceRetention): ResultResourceRetention {
  if (input.kind === "until") return Object.freeze({ kind: "until", expiresAtMs: input.expiresAtMs });
  return Object.freeze({ kind: input.kind });
}

function seedControl(manifest: ResultResourcePublishedManifestV1, updatedAtMs: number): ResultResourceRetentionControlV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "result-resource" as const, id: manifest.ref.id, revision: manifest.ref.revision }),
    sessionRef: Object.freeze({ kind: "session" as const, id: manifest.sessionRef.id, revision: manifest.sessionRef.revision }),
    manifestDigest: manifest.manifestDigest,
    retentionRevision: 1,
    retention: copyRetention(manifest.retention),
    updatedAtMs,
    state: "available" as const,
  });
}

function chunkDigest(index: number, bytes: Uint8Array): Sha256Digest {
  const prefix = ENCODER.encode("prologue.resource.chunk.v1\0");
  const indexBytes = new Uint8Array(8);
  new DataView(indexBytes.buffer).setBigUint64(0, BigInt(index), false);
  const input = new Uint8Array(prefix.byteLength + 8 + bytes.byteLength);
  input.set(prefix);
  input.set(indexBytes, prefix.byteLength);
  input.set(bytes, prefix.byteLength + 8);
  return sha256Digest(input);
}

function chunksOf(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  return Object.freeze({
    [Symbol.asyncIterator]() {
      let sent = false;
      return {
        async next() {
          if (sent) return Object.freeze({ done: true as const, value: undefined });
          sent = true;
          return Object.freeze({ done: false as const, value: new Uint8Array(bytes) });
        },
      };
    },
  });
}

class SeedStore implements ResultResourceStorePort {
  readonly resources = new Map<string, Readonly<{ manifest: ResultResourcePublishedManifestV1; bytes: Uint8Array }>>();
  readonly controls = new Map<string, ResultResourceRetentionControlV1>();
  readonly stages = new Map<string, Readonly<{ fingerprint: Sha256Digest; acceptedClock: ClockReading; chunks: readonly Uint8Array[] }>>();
  readonly commands = new Map<string, ResultResourceWriteInspection>();
  publishCalls = 0;
  lastPublishWroteGenerationAndControl = false;

  #key(ref: ExactRef<"result-resource">): string {
    return `${ref.id}\0${ref.revision}`;
  }

  async capabilities() {
    return Object.freeze({ schemaVersion: 1 as const, maxResourceBytes: 8_388_608, maxOpenStages: 16 });
  }

  async inspectWrite(input: Readonly<{ idempotencyKey: string; commandFingerprint: Sha256Digest }>): Promise<ResultResourceWriteInspection> {
    const retained = this.commands.get(input.idempotencyKey);
    if (!retained) return Object.freeze({ kind: "absent" as const });
    if (retained.kind !== "absent" && retained.commandFingerprint !== input.commandFingerprint) {
      throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
    }
    return retained;
  }

  async beginStage(input: Parameters<ResultResourceStorePort["beginStage"]>[0]) {
    const retained = this.commands.get(input.idempotencyKey);
    if (retained?.kind === "published") throw new Error("published replay must inspect");
    if (retained?.kind === "staging") {
      return Object.freeze({ stageRef: retained.stageRef, nextChunkIndex: 0 as const, acceptedClock: retained.acceptedClock, replayed: true });
    }
    const acceptedClock = Object.freeze({ ...input.clockReading });
    const stageRef = `stage-${input.resourceId}` as ResultResourceStageRef;
    this.stages.set(stageRef, Object.freeze({ fingerprint: input.commandFingerprint, acceptedClock, chunks: Object.freeze([]) }));
    this.commands.set(input.idempotencyKey, Object.freeze({
      kind: "staging" as const,
      commandFingerprint: input.commandFingerprint,
      stageRef,
      nextChunkIndex: 0,
      durableBytes: 0,
      acceptedClock,
    }));
    return Object.freeze({ stageRef, nextChunkIndex: 0 as const, acceptedClock, replayed: false });
  }

  async appendChunk(input: Parameters<ResultResourceStorePort["appendChunk"]>[0]) {
    const stage = this.stages.get(input.stageRef);
    if (!stage || stage.fingerprint !== input.commandFingerprint) throw new Error("stage");
    const chunks = Object.freeze([...stage.chunks, new Uint8Array(input.bytes)]);
    this.stages.set(input.stageRef, Object.freeze({ ...stage, chunks }));
    const durableBytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
    return Object.freeze({
      chunkIndex: input.chunkIndex,
      chunkDigest: chunkDigest(input.chunkIndex, input.bytes),
      durableBytes,
      replayed: false,
    });
  }

  async finalizeIndex(input: Parameters<ResultResourceStorePort["finalizeIndex"]>[0]) {
    const stage = this.stages.get(input.stageRef);
    if (!stage) throw new Error("stage");
    const body = new Uint8Array(stage.chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
    let offset = 0;
    for (const chunk of stage.chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    return Object.freeze({
      chunkIndexRootDigest: sha256Digest(ENCODER.encode(`index:${input.chunkCount}:${input.byteLength}`)),
      contentDigest: sha256Digest(body),
      indexPageCount: input.chunkCount === 0 ? 0 : 1,
      replayed: false,
    });
  }

  async publish(input: Parameters<ResultResourceStorePort["publish"]>[0]) {
    this.publishCalls += 1;
    this.lastPublishWroteGenerationAndControl = false;
    const retained = this.commands.get(input.idempotencyKey);
    if (retained?.kind === "published") {
      const key = this.#key(retained.manifest.ref);
      if (!this.controls.has(key)) this.controls.set(key, seedControl(retained.manifest, retained.manifest.updatedAtMs));
      this.lastPublishWroteGenerationAndControl = this.resources.has(key) && this.controls.has(key);
      return Object.freeze({ manifest: retained.manifest, replayed: true });
    }
    const stage = this.stages.get(input.stageRef);
    if (!stage) throw new Error("stage");
    const body = new Uint8Array(stage.chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
    let offset = 0;
    for (const chunk of stage.chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    const manifest = Object.freeze({ ...input.manifest, manifestDigest: computeResultResourceManifestDigest(input.manifest) });
    const key = this.#key(manifest.ref);
    const control = seedControl(manifest, stage.acceptedClock.wallTimeMs);
    this.resources.set(key, Object.freeze({ manifest, bytes: body }));
    this.controls.set(key, control);
    this.commands.set(input.idempotencyKey, Object.freeze({
      kind: "published" as const,
      commandFingerprint: input.commandFingerprint,
      manifest,
      replayed: true as const,
    }));
    this.lastPublishWroteGenerationAndControl = this.resources.has(key) && this.controls.has(key);
    return Object.freeze({ manifest, replayed: false });
  }

  async getPublished(ref: ExactRef<"result-resource">) {
    return this.resources.get(this.#key(ref))?.manifest ?? null;
  }

  async getControl(ref: ExactRef<"result-resource">) {
    return this.controls.get(this.#key(ref)) ?? null;
  }

  async listPublished() {
    return Object.freeze({ manifests: Object.freeze([...this.resources.values()].map((item) => item.manifest)) });
  }

  openVerifiedRead(): AsyncIterableIterator<never> {
    throw new Error("openVerifiedRead");
  }

  dropControl(ref: ExactRef<"result-resource">): void {
    this.controls.delete(this.#key(ref));
  }
}

function createHarness(): Readonly<{ api: ResultResourceApi; store: SeedStore }> {
  const store = new SeedStore();
  const api = createResultResourceApplicationService({
    store,
    sessionBindings: {
      async bindForResource(input) {
        return Object.freeze({
          sessionRef: Object.freeze({ ...input.sessionRef }),
          stateAtFence: "active" as const,
          resourceFenceDigest: SESSION_FENCE,
        });
      },
    },
    attemptBindings: {
      async bindDispatchedAttempt() { throw new Error("attempt"); },
    },
    clock: { sampleClock() { return Object.freeze({ ...CLOCK }); } },
    ownerScope: OWNER_SCOPE,
  });
  return Object.freeze({ api, store });
}

function createInput(): Parameters<ResultResourceApi["create"]>[0] {
  return Object.freeze({
    resourceId: RESOURCE_ID,
    sessionRef: SESSION_REF,
    kind: "binary" as const,
    mediaType: "application/octet-stream",
    chunks: chunksOf(BODY),
    declaredBytes: BODY.byteLength,
    maxBytes: 1024,
    expectedContentDigest: CONTENT_DIGEST,
    lineage: Object.freeze([]),
    retention: Object.freeze({ kind: "session" as const }),
    idempotencyKey: IDEMPOTENCY_KEY,
  });
}

function expectAvailableControl(
  control: ResultResourceRetentionControlV1 | null,
  manifest: ResultResourcePublishedManifestV1,
  expected: FixtureExpected,
): void {
  expect(control).not.toBeNull();
  const validated = validateResultResourceRetentionControl(control);
  expect(validated.state).toBe(expected.state);
  expect(validated.schemaVersion).toBe(1);
  expect(validated.retentionRevision).toBe(expected.retentionRevision);
  expect(validated.ref).toEqual(manifest.ref);
  expect(validated.sessionRef).toEqual(manifest.sessionRef);
  expect(validated.manifestDigest).toBe(manifest.manifestDigest);
  expect(validated.retention).toEqual(manifest.retention);
  expect(validated.retention).not.toBe(manifest.retention);
  expect(validated.updatedAtMs).toBe(CLOCK.wallTimeMs);
}

describe("FX-ITEM-04-025 ResultResource retention control seed", () => {
  it("loads the closed four-case fixture", () => {
    expect(Object.keys(fixture)).toEqual([...ROOT_KEYS]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-04-025");
    expect(fixture.cases.map((item) => item.id)).toEqual([...CASE_IDS]);
  });

  it("seed-on-publish", async () => {
    const row = fixture.cases.find((item) => item.id === "seed-on-publish");
    if (!row) throw new Error("missing case");
    const { api, store } = createHarness();
    const snapshot = await api.create(createInput());
    const manifest = store.resources.get(`${RESOURCE_ID}\0${row.expected.contentRevision}`)?.manifest;
    if (!manifest) throw new Error("missing published generation");
    expect(store.publishCalls).toBe(row.expected.publishCalls);
    expect(store.lastPublishWroteGenerationAndControl).toBe(true);
    expect(snapshot.retentionRevision).toBe(row.expected.snapshotRetentionRevision);
    expect(snapshot.ref.revision).toBe(row.expected.contentRevision);
    expectAvailableControl(await store.getControl(manifest.ref), manifest, row.expected);
  });

  it("replay-keeps-revision-1", async () => {
    const row = fixture.cases.find((item) => item.id === "replay-keeps-revision-1");
    if (!row) throw new Error("missing case");
    const { api, store } = createHarness();
    const first = await api.create(createInput());
    const replayed = await api.create(createInput());
    const control = await store.getControl(first.ref);
    expect(store.publishCalls).toBe(row.expected.publishCalls);
    expect(replayed.ref).toEqual(first.ref);
    expect(replayed.ref.revision).toBe(row.expected.contentRevision);
    expect(replayed.retentionRevision).toBe(row.expected.snapshotRetentionRevision);
    expect(control?.retentionRevision).toBe(row.expected.retentionRevision);
    expect(control?.state).toBe(row.expected.state);
  });

  it("control-not-in-manifest", async () => {
    const row = fixture.cases.find((item) => item.id === "control-not-in-manifest");
    if (!row) throw new Error("missing case");
    const { api, store } = createHarness();
    const snapshot = await api.create(createInput());
    const raw = await store.getPublished(snapshot.ref);
    expect(raw).not.toBeNull();
    const manifest = validateResultResourcePublishedManifest(raw);
    const keys = Object.keys(manifest);
    const encoded = JSON.stringify(manifest);
    for (const forbidden of row.expected.forbiddenManifestKeys ?? []) {
      expect(keys, forbidden).not.toContain(forbidden);
      expect(encoded, forbidden).not.toContain(`"${forbidden}"`);
    }
    expect(manifest.manifestDigest).toBe(computeResultResourceManifestDigest({
      schemaVersion: manifest.schemaVersion,
      ref: manifest.ref,
      sessionRef: manifest.sessionRef,
      kind: manifest.kind,
      mediaType: manifest.mediaType,
      byteLength: manifest.byteLength,
      contentDigest: manifest.contentDigest,
      chunkSize: manifest.chunkSize,
      chunkCount: manifest.chunkCount,
      chunkIndexRootDigest: manifest.chunkIndexRootDigest,
      lineage: manifest.lineage,
      retention: manifest.retention,
      createdAtMs: manifest.createdAtMs,
      updatedAtMs: manifest.updatedAtMs,
      sessionFenceDigest: manifest.sessionFenceDigest,
    }));
  });

  it("missing-control-reconcile", async () => {
    const row = fixture.cases.find((item) => item.id === "missing-control-reconcile");
    if (!row) throw new Error("missing case");
    const { api, store } = createHarness();
    const snapshot = await api.create(createInput());
    store.dropControl(snapshot.ref);
    expect(await store.getControl(snapshot.ref)).toBeNull();
    let observed: unknown;
    try {
      observed = await api.get(snapshot.ref);
    } catch (error) {
      observed = error;
    }
    expect((observed as { code?: unknown }).code).toBe(row.expected.code);
    expect((observed as { message?: unknown }).message).toBe(row.expected.code);
  });
});
