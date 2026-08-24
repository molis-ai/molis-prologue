import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../host/errors.js";
import type { ClockPort, ClockReading } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { ResultResourceClockPort } from "../../session/ports/resource-prerequisites.js";
import type {
  ResultResourcePublishedManifestV1,
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "../../session/domain/result-resource.js";
import {
  RESULT_RESOURCE_CHUNK_BYTES,
  computeResultResourceManifestDigest,
  validateResultResourcePublishedManifest,
  validateResultResourceRetentionControl,
} from "../../session/domain/result-resource.js";
import {
  acceptResultResourceCleanup,
  acceptResultResourceKeyDestruction,
} from "../../session/domain/result-resource-retention.js";
import type {
  ResultResourceStageRef,
  ResultResourceStoreCapabilities,
  ResultResourceStorePort,
  ResultResourceWriteInspection,
} from "../../session/ports/resource-store.js";
import type {
  ResultResourceDestroyedProof,
  ResultResourceDestructionInspection,
  ResultResourceGcCandidate,
  ResultResourceGcLeasePort,
  ResultResourceGcLeaseToken,
  ResultResourceGcScope,
  ResultResourceOrphanDestroyedProof,
  ResultResourceOrphanStageRef,
  ResultResourcePurgeEffectsPort,
  ResultResourceRetentionStorePort,
  RetentionCommandInspection,
  StoredResourcePurgeReceiptV1,
  StoredRetentionMutationReceiptV1,
} from "../../session/ports/resource-retention.js";
import {
  brandResultResourceGcCursor,
  brandResultResourceGcLeaseToken,
  brandResultResourceOrphanStageRef,
} from "../../session/ports/resource-retention.js";
import type { ResourceReferenceTxnPort } from "../../storage/resource-reference-txn.js";
import {
  ITEM04_MEMORY_MAX_RESOURCE_BYTES,
  ITEM04_MEMORY_MAX_RESOURCE_RECORDS,
  type MemoryCoordinator,
} from "./coordinator.js";

export interface MemoryResourcePorts {
  readonly store: ResultResourceStorePort;
  readonly retentionStore: ResultResourceRetentionStorePort;
  readonly purgeEffects: ResultResourcePurgeEffectsPort;
  readonly gcLease: ResultResourceGcLeasePort;
  readonly clockPort: ResultResourceClockPort;
}

export interface CreateMemoryResourceInput {
  readonly coordinator: MemoryCoordinator;
  readonly clock: ClockPort;
  readonly txn: ResourceReferenceTxnPort;
  readonly reuse?: {
    readonly maps: MemoryResourceMaps;
  } | undefined;
}

export interface MemoryResourceMaps {
  readonly stages: Map<string, StageRow>;
  readonly published: Map<string, PublishedRow>;
  readonly controls: Map<string, ResultResourceRetentionControlV1>;
  readonly writeCommands: Map<string, ResultResourceWriteInspection>;
  readonly retentionCommands: Map<string, RetentionCommandInspection>;
  readonly destructions: Map<string, ResultResourceDestroyedProof>;
  readonly orphanDestructions: Map<string, ResultResourceOrphanDestroyedProof>;
  readonly orphans: Map<string, OrphanRow>;
}

interface StageRow {
  resourceId: string;
  sessionRef: ExactRef<"session">;
  fingerprint: Sha256Digest;
  expectedHeadRevision: number;
  maxBytes: number;
  clock: ClockReading;
  sessionFenceDigest: Sha256Digest;
  chunks: Uint8Array[];
  finalized: boolean;
}

interface PublishedRow {
  manifest: ResultResourcePublishedManifestV1;
  bytes: Uint8Array;
}

interface OrphanRow {
  stageRef: ResultResourceOrphanStageRef;
  sessionRef: ExactRef<"session">;
  fingerprint: Sha256Digest;
  producerFenceDigest: Sha256Digest;
}

const ENCODER = new TextEncoder();

function digestUtf8(value: string): Sha256Digest {
  return sha256Digest(ENCODER.encode(value));
}

function chunkDigest(index: number, bytes: Uint8Array): Sha256Digest {
  const prefix = ENCODER.encode("prologue.resource.chunk.v1\0");
  const indexBytes = new Uint8Array(8);
  const view = new DataView(indexBytes.buffer);
  view.setBigUint64(0, BigInt(index), false);
  const input = new Uint8Array(prefix.byteLength + indexBytes.byteLength + bytes.byteLength);
  input.set(prefix);
  input.set(indexBytes, prefix.byteLength);
  input.set(bytes, prefix.byteLength + indexBytes.byteLength);
  return sha256Digest(input);
}

function storeError(
  code: "RESOURCE_TOO_LARGE" | "RESOURCE_NOT_FOUND" | "IDEMPOTENCY_CONFLICT" | "REVISION_CONFLICT",
  currentRevision?: number,
): never {
  if (code === "REVISION_CONFLICT" && currentRevision !== undefined) {
    throw Object.freeze({
      code,
      retry: "new_operation",
      recovery: "refresh_ref",
      currentRevision,
    });
  }
  throw Object.freeze({
    code,
    retry: "never",
    recovery: "fix_input",
  });
}

function resourceKey(ref: ExactRef<"result-resource">): string {
  return `${ref.id}\0${ref.revision}`;
}

export function createMemoryResourceMaps(): MemoryResourceMaps {
  return {
    stages: new Map(),
    published: new Map(),
    controls: new Map(),
    writeCommands: new Map(),
    retentionCommands: new Map(),
    destructions: new Map(),
    orphanDestructions: new Map(),
    orphans: new Map(),
  };
}

export function createMemoryResourcePorts(input: CreateMemoryResourceInput): MemoryResourcePorts {
  const coordinator = input.coordinator;
  const maps = input.reuse?.maps ?? createMemoryResourceMaps();
  const gcTokens = new Map<string, ResultResourceGcLeaseToken>();

  function currentPublishedCount(): number {
    return maps.published.size;
  }

  function currentStagedCount(): number {
    return maps.stages.size;
  }

  function currentBytes(): number {
    let total = 0;
    for (const row of maps.published.values()) total += row.bytes.byteLength;
    for (const row of maps.stages.values()) {
      for (const chunk of row.chunks) total += chunk.byteLength;
    }
    return total;
  }

  function refreshCleanup(): void {
    let pending = 0;
    for (const control of maps.controls.values()) {
      if (control.state === "purged" && control.cleanup === "pending") pending += 1;
    }
    coordinator.setCleanupPendingCount(pending);
  }

  const store: ResultResourceStorePort = Object.freeze({
    async capabilities(): Promise<ResultResourceStoreCapabilities> {
      return Object.freeze({
        schemaVersion: 1 as const,
        maxResourceBytes: ITEM04_MEMORY_MAX_RESOURCE_BYTES,
        maxOpenStages: ITEM04_MEMORY_MAX_RESOURCE_RECORDS,
      });
    },
    async inspectWrite(request: Parameters<ResultResourceStorePort["inspectWrite"]>[0]) {
      const retained = maps.writeCommands.get(request.idempotencyKey);
      if (retained) {
        if (retained.kind !== "absent" && retained.commandFingerprint !== request.commandFingerprint) {
          return storeError("IDEMPOTENCY_CONFLICT");
        }
        return retained;
      }
      return Object.freeze({ kind: "absent" as const });
    },
    async beginStage(request: Parameters<ResultResourceStorePort["beginStage"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("resource.store.begin-stage", "before_call", async () =>
          coordinator.runPoint("resource.store.begin-stage", "after_commit_before_receipt", async () => {
            const retained = maps.writeCommands.get(request.idempotencyKey);
            if (retained?.kind === "published") {
              if (retained.commandFingerprint !== request.commandFingerprint) return storeError("IDEMPOTENCY_CONFLICT");
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            if (retained?.kind === "staging") {
              if (retained.commandFingerprint !== request.commandFingerprint) return storeError("IDEMPOTENCY_CONFLICT");
              return Object.freeze({
                stageRef: retained.stageRef,
                nextChunkIndex: 0 as const,
                acceptedClock: retained.acceptedClock,
                replayed: true,
              });
            }
            if (currentPublishedCount() + currentStagedCount() >= ITEM04_MEMORY_MAX_RESOURCE_RECORDS) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            if (request.maxBytes > ITEM04_MEMORY_MAX_RESOURCE_BYTES) {
              return storeError("RESOURCE_TOO_LARGE");
            }
            const stageRef = `stage-${request.resourceId}-${request.idempotencyKey}` as ResultResourceStageRef;
            maps.stages.set(stageRef, {
              resourceId: request.resourceId,
              sessionRef: request.sessionRef,
              fingerprint: request.commandFingerprint,
              expectedHeadRevision: request.expectedHeadRevision,
              maxBytes: request.maxBytes,
              clock: request.clockReading,
              sessionFenceDigest: request.sessionFenceDigest,
              chunks: [],
              finalized: false,
            });
            const inspection = Object.freeze({
              kind: "staging" as const,
              commandFingerprint: request.commandFingerprint,
              stageRef,
              nextChunkIndex: 0,
              durableBytes: 0,
              acceptedClock: Object.freeze({ ...request.clockReading }),
            });
            maps.writeCommands.set(request.idempotencyKey, inspection);
            coordinator.recordStagedResource({ key: stageRef, byteLength: 0, add: true });
            coordinator.incrementGeneration();
            return Object.freeze({
              stageRef,
              nextChunkIndex: 0 as const,
              acceptedClock: Object.freeze({ ...request.clockReading }),
              replayed: false,
            });
          }),
        ),
      );
    },
    async appendChunk(request: Parameters<ResultResourceStorePort["appendChunk"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("resource.store.append-chunk", "before_call", async () =>
          coordinator.runPoint("resource.store.append-chunk", "after_commit_before_receipt", async () => {
            const stage = maps.stages.get(request.stageRef);
            if (!stage || stage.fingerprint !== request.commandFingerprint) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            if (request.chunkIndex < stage.chunks.length) {
              const existing = stage.chunks[request.chunkIndex];
              if (!existing || existing.byteLength !== request.bytes.byteLength) {
                return storeError("IDEMPOTENCY_CONFLICT");
              }
              const durable = stage.chunks.slice(0, request.chunkIndex + 1).reduce((sum, chunk) => sum + chunk.byteLength, 0);
              return Object.freeze({
                chunkIndex: request.chunkIndex,
                chunkDigest: chunkDigest(request.chunkIndex, existing),
                durableBytes: durable,
                replayed: true,
              });
            }
            if (request.chunkIndex !== stage.chunks.length) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            const before = stage.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
            if (before !== request.expectedDurableBytes) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            const copy = new Uint8Array(request.bytes);
            if (before + copy.byteLength > ITEM04_MEMORY_MAX_RESOURCE_BYTES) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            stage.chunks.push(copy);
            const durableBytes = before + copy.byteLength;
            coordinator.incrementGeneration();
            return Object.freeze({
              chunkIndex: request.chunkIndex,
              chunkDigest: chunkDigest(request.chunkIndex, copy),
              durableBytes,
              replayed: false,
            });
          }),
        ),
      );
    },
    async finalizeIndex(request: Parameters<ResultResourceStorePort["finalizeIndex"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("resource.store.finalize-stage", "before_call", async () =>
          coordinator.runPoint("resource.store.finalize-stage", "after_commit_before_receipt", async () => {
            const stage = maps.stages.get(request.stageRef);
            if (!stage || stage.fingerprint !== request.commandFingerprint) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            const body = concatChunks(stage.chunks);
            if (body.byteLength !== request.byteLength || stage.chunks.length !== request.chunkCount) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            stage.finalized = true;
            const digests = stage.chunks.map((chunk, index) => chunkDigest(index, chunk));
            const chunkIndexRootDigest = digestUtf8(`prologue.resource.index.v1:${digests.join(":")}`);
            coordinator.incrementGeneration();
            return Object.freeze({
              chunkIndexRootDigest,
              contentDigest: sha256Digest(body),
              indexPageCount: request.chunkCount === 0 ? 0 : Math.ceil(request.chunkCount / 512),
              replayed: false,
            });
          }),
        ),
      );
    },
    async publish(request: Parameters<ResultResourceStorePort["publish"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("resource.store.publish", "before_call", async () =>
          coordinator.runPoint("resource.store.publish", "after_commit_before_receipt", async () => {
            const retained = maps.writeCommands.get(request.idempotencyKey);
            if (retained?.kind === "published") {
              if (retained.commandFingerprint !== request.commandFingerprint) return storeError("IDEMPOTENCY_CONFLICT");
              return Object.freeze({ manifest: retained.manifest, replayed: true });
            }
            const stage = maps.stages.get(request.stageRef);
            if (!stage || stage.fingerprint !== request.commandFingerprint) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            const body = concatChunks(stage.chunks);
            if (body.byteLength !== request.expectedByteLength) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            let head = 0;
            for (const row of maps.published.values()) {
              if (row.manifest.ref.id === request.manifest.ref.id) {
                head = Math.max(head, row.manifest.ref.revision);
              }
            }
            if (head !== request.expectedHeadRevision) {
              return storeError("REVISION_CONFLICT", head === 0 ? 1 : head);
            }
            if (currentPublishedCount() >= ITEM04_MEMORY_MAX_RESOURCE_RECORDS && request.expectedHeadRevision === 0) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            const manifestWithoutDigest = request.manifest;
            const manifestDigest = computeResultResourceManifestDigest(manifestWithoutDigest);
            const manifest = validateResultResourcePublishedManifest(Object.freeze({
              ...manifestWithoutDigest,
              manifestDigest,
            }));
            if (manifest.contentDigest !== request.expectedContentDigest) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            const key = resourceKey(manifest.ref);
            maps.published.set(key, { manifest, bytes: body });
            const control: ResultResourceRetentionControlV1 = Object.freeze({
              schemaVersion: 1 as const,
              ref: manifest.ref,
              sessionRef: manifest.sessionRef,
              manifestDigest: manifest.manifestDigest,
              retentionRevision: 1,
              retention: manifest.retention,
              updatedAtMs: stage.clock.wallTimeMs,
              state: "available" as const,
            });
            maps.controls.set(key, validateResultResourceRetentionControl(control));
            maps.writeCommands.set(request.idempotencyKey, Object.freeze({
              kind: "published" as const,
              commandFingerprint: request.commandFingerprint,
              manifest,
              replayed: true as const,
            }));
            maps.stages.delete(request.stageRef);
            coordinator.recordStagedResource({ key: request.stageRef, byteLength: 0, add: false });
            coordinator.recordPublishedResource({
              key,
              manifest,
              byteLength: body.byteLength,
            });
            await input.txn.putPublishedHead(Object.freeze({
              ref: manifest.ref,
              sessionRef: manifest.sessionRef,
              retention: manifest.retention,
              manifestDigest: manifest.manifestDigest,
              expectedRevision: request.expectedHeadRevision,
              idempotencyKey: `item04-head:${request.idempotencyKey}`,
              inputFingerprint: request.commandFingerprint,
              acceptedClock: Object.freeze({ ...stage.clock }),
            }));
            coordinator.incrementGeneration();
            return Object.freeze({ manifest, replayed: false });
          }),
        ),
      );
    },
    async getPublished(ref: ExactRef<"result-resource">) {
      return maps.published.get(resourceKey(ref))?.manifest ?? null;
    },
    async getControl(ref: ExactRef<"result-resource">) {
      return maps.controls.get(resourceKey(ref)) ?? null;
    },
    async listPublished(request: Parameters<ResultResourceStorePort["listPublished"]>[0]) {
      const items = [...maps.published.values()]
        .map((row) => row.manifest)
        .filter((manifest) => {
          const control = maps.controls.get(resourceKey(manifest.ref));
          return manifest.sessionRef.id === request.sessionRef.id &&
            manifest.sessionRef.revision === request.sessionRef.revision &&
            (!request.kinds || request.kinds.includes(manifest.kind)) &&
            control?.state === "available" &&
            control.ref.id === manifest.ref.id &&
            control.ref.revision === manifest.ref.revision &&
            control.sessionRef.id === manifest.sessionRef.id &&
            control.sessionRef.revision === manifest.sessionRef.revision &&
            control.manifestDigest === manifest.manifestDigest &&
            (!request.retentionKinds || request.retentionKinds.includes(control.retention.kind)) &&
            (control.retention.kind !== "until" || control.retention.expiresAtMs > request.snapshotWallTimeMs);
        });
      items.sort((left, right) =>
        left.createdAtMs - right.createdAtMs ||
        (left.ref.id < right.ref.id ? -1 : left.ref.id > right.ref.id ? 1 : left.ref.revision - right.ref.revision)
      );
      const page = items.slice(0, request.limit);
      return Object.freeze({
        manifests: Object.freeze(page),
        ...(items.length > request.limit ? { nextCursor: "item04-resource-page-1" } : {}),
      });
    },
    openVerifiedRead(request: Parameters<ResultResourceStorePort["openVerifiedRead"]>[0]) {
      const stored = maps.published.get(resourceKey(request.manifest.ref));
      const selected = stored
        ? stored.bytes.slice(request.offset, request.offset + request.length)
        : new Uint8Array(0);
      let offset = 0;
      const chunks: Uint8Array[] = [];
      while (offset < selected.byteLength) {
        const end = Math.min(selected.byteLength, offset + RESULT_RESOURCE_CHUNK_BYTES);
        chunks.push(selected.slice(offset, end));
        offset = end;
      }
      let index = 0;
      let absolute = request.offset;
      const iterator = {
        async next() {
          if (request.signal?.aborted === true) {
            return Object.freeze({ done: true as const, value: undefined });
          }
          const chunk = chunks[index];
          if (!chunk) return Object.freeze({ done: true as const, value: undefined });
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
              chunkDigest: chunkDigest(current, chunk),
              chunkIndexRootDigest: request.manifest.chunkIndexRootDigest,
            }),
          });
        },
        async return() {
          index = chunks.length;
          return Object.freeze({ done: true as const, value: undefined });
        },
        [Symbol.asyncIterator]() {
          return iterator;
        },
      };
      return iterator;
    },
  });

  const retentionStore: ResultResourceRetentionStorePort = Object.freeze({
    async inspectCommand(request: Parameters<ResultResourceRetentionStorePort["inspectCommand"]>[0]) {
      return maps.retentionCommands.get(`${request.operation}\0${request.idempotencyKey}`) ??
        Object.freeze({ kind: "absent" as const });
    },
    async getControl(ref: ExactRef<"result-resource">) {
      return maps.controls.get(resourceKey(ref)) ?? null;
    },
    async commitRetention(request: Parameters<ResultResourceRetentionStorePort["commitRetention"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("retention.store.commit", "before_call", async () =>
          coordinator.runPoint("retention.store.commit", "after_commit_before_receipt", async () => {
            const key = `${request.receipt.ref.id}\0${request.receipt.ref.revision}`;
            const current = maps.controls.get(key);
            if (!current) return storeError("RESOURCE_NOT_FOUND");
            if (current.retentionRevision !== request.expectedRetentionRevision) {
              return storeError("REVISION_CONFLICT", current.retentionRevision);
            }
            const next = validateResultResourceRetentionControl(request.proposal);
            maps.controls.set(key, next);
            const inspection: RetentionCommandInspection = Object.freeze({
              kind: "retention-receipt",
              commandFingerprint: request.commandFingerprint,
              receipt: request.receipt,
            });
            maps.retentionCommands.set(`set-retention\0${request.idempotencyKey}`, inspection);
            coordinator.incrementGeneration();
            return Object.freeze({ receipt: request.receipt, replayed: false });
          }),
        ),
      );
    },
    async preparePublishedPurge(request: Parameters<ResultResourceRetentionStorePort["preparePublishedPurge"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("retention.store.commit", "before_call", async () =>
          coordinator.runPoint("retention.store.commit", "after_commit_before_receipt", async () => {
            const key = resourceKey(request.ref);
            const current = maps.controls.get(key);
            const published = maps.published.get(key);
            if (!current || !published) return storeError("RESOURCE_NOT_FOUND");
            if (current.retentionRevision !== request.expectedRetentionRevision) {
              return storeError("REVISION_CONFLICT", current.retentionRevision);
            }
            const open = await input.txn.inspectOpen(Object.freeze({ ref: request.ref }));
            if (open.status === "ok" && open.state === "in-use") {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            const purgeGuardDigest = digestUtf8(`item04-purge-guard:${key}:${request.commandFingerprint}`);
            const next: ResultResourceRetentionControlV1 = Object.freeze({
              schemaVersion: 1 as const,
              ref: current.ref,
              sessionRef: current.sessionRef,
              manifestDigest: current.manifestDigest,
              retentionRevision: current.retentionRevision + 1,
              retention: current.retention,
              updatedAtMs: request.preparedAtMs,
              state: "purging" as const,
              purgeCommandFingerprint: request.commandFingerprint,
              purgeGuardDigest,
              preparedAtMs: request.preparedAtMs,
              keyDestruction: "pending" as const,
            });
            const validated = validateResultResourceRetentionControl(next);
            maps.controls.set(key, validated);
            maps.retentionCommands.set(`purge\0${request.idempotencyKey}`, Object.freeze({
              kind: "purge-prepared",
              commandFingerprint: request.commandFingerprint,
              control: validated,
            }));
            await input.txn.preparePublishedPurge(Object.freeze({
              ref: request.ref,
              idempotencyKey: request.idempotencyKey,
              inputFingerprint: request.commandFingerprint,
              acceptedClock: Object.freeze({
                wallTimeMs: request.preparedAtMs,
                monotonicMs: request.preparedAtMs,
                clockFingerprint: "item04-memory-purge",
              }),
            }));
            coordinator.incrementGeneration();
            return Object.freeze({
              control: validated,
              manifestDigest: published.manifest.manifestDigest,
              purgeGuardDigest,
              replayed: false,
            });
          }),
        ),
      );
    },
    async prepareOrphanPurge(request: Parameters<ResultResourceRetentionStorePort["prepareOrphanPurge"]>[0]) {
      const orphan = maps.orphans.get(request.stageRef);
      if (!orphan) throw createRuntimeHostError("STORAGE_UNAVAILABLE");
      return Object.freeze({
        stageRef: request.stageRef,
        authorityDigest: orphan.producerFenceDigest,
        purgeGuardDigest: digestUtf8(`item04-orphan-guard:${request.stageRef}`),
        replayed: false,
      });
    },
    async recordDestruction(request: Parameters<ResultResourceRetentionStorePort["recordDestruction"]>[0]) {
      const key = resourceKey(request.proof.ref);
      const current = maps.controls.get(key);
      if (!current) return storeError("RESOURCE_NOT_FOUND");
      const next = acceptResultResourceKeyDestruction({
        current,
        proof: request.proof,
        acceptedAtMs: request.purgedAtMs,
      });
      maps.controls.set(key, next);
      const receipt: StoredResourcePurgeReceiptV1 = Object.freeze({
        schemaVersion: 1 as const,
        ref: request.proof.ref,
        previousRetentionRevision: current.retentionRevision,
        retentionRevision: next.retentionRevision,
        keyDestroyed: true as const,
        cleanup: "pending" as const,
        purgedAtMs: request.purgedAtMs,
      });
      refreshCleanup();
      coordinator.incrementGeneration();
      return Object.freeze({ receipt, replayed: false });
    },
    async recordDestructionUnknown(request: Parameters<ResultResourceRetentionStorePort["recordDestructionUnknown"]>[0]) {
      const key = resourceKey(request.ref);
      const current = maps.controls.get(key);
      if (!current || current.state !== "purging") return storeError("RESOURCE_NOT_FOUND");
      const next = validateResultResourceRetentionControl(Object.freeze({
        ...current,
        keyDestruction: "unknown" as const,
      }));
      maps.controls.set(key, next);
      return Object.freeze({ control: next, replayed: false });
    },
    async recordOrphanDestruction(request: Parameters<ResultResourceRetentionStorePort["recordOrphanDestruction"]>[0]) {
      maps.orphans.delete(request.stageRef);
      return Object.freeze({ cleanup: "complete" as const, replayed: false });
    },
    async recordOrphanDestructionUnknown(request: Parameters<ResultResourceRetentionStorePort["recordOrphanDestructionUnknown"]>[0]) {
      void request;
      return Object.freeze({ state: "destruction-unknown" as const, replayed: false });
    },
    async recordCleanup(request: Parameters<ResultResourceRetentionStorePort["recordCleanup"]>[0]) {
      if (request.target.kind === "published") {
        const key = resourceKey(request.target.ref);
        const current = maps.controls.get(key);
        if (current && current.state === "purged") {
          maps.controls.set(key, acceptResultResourceCleanup({ current, cleanup: "complete" }));
        }
      }
      refreshCleanup();
      coordinator.incrementGeneration();
      return Object.freeze({ cleanup: "complete" as const, replayed: false });
    },
    async listGcCandidates(request: Parameters<ResultResourceRetentionStorePort["listGcCandidates"]>[0]) {
      const candidates: ResultResourceGcCandidate[] = [];
      for (const [key, control] of maps.controls) {
        if (request.scope.kind === "session" && control.sessionRef.id !== request.scope.sessionRef.id) {
          continue;
        }
        if (control.state === "purged" && control.cleanup === "pending") {
          candidates.push(Object.freeze({
            kind: "cleanup-pending" as const,
            ref: control.ref,
            manifestDigest: control.manifestDigest,
            retentionRevision: control.retentionRevision,
            eligibleAtMs: control.purgedAtMs,
            eligibilityDigest: digestUtf8(`cleanup:${key}`),
          }));
        }
        if (
          control.state === "available" &&
          control.retention.kind === "until" &&
          control.retention.expiresAtMs <= request.scanAtMs
        ) {
          candidates.push(Object.freeze({
            kind: "expired-published" as const,
            ref: control.ref,
            manifestDigest: control.manifestDigest,
            retentionRevision: control.retentionRevision,
            expiresAtMs: control.retention.expiresAtMs,
            eligibleAtMs: control.retention.expiresAtMs,
            eligibilityDigest: digestUtf8(`expired:${key}`),
          }));
        }
      }
      return Object.freeze({
        candidates: Object.freeze(candidates.slice(0, request.limit)),
      });
    },
  });

  const purgeEffects: ResultResourcePurgeEffectsPort = Object.freeze({
    async destroyContentAuthority(request: Parameters<ResultResourcePurgeEffectsPort["destroyContentAuthority"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("retention.effects.destroy-authority", "before_call", async () =>
          coordinator.runPoint("retention.effects.destroy-authority", "after_commit_before_receipt", async () => {
            const proof: ResultResourceDestroyedProof = Object.freeze({
              kind: "destroyed" as const,
              ref: request.ref,
              manifestDigest: request.manifestDigest,
              purgeGuardDigest: request.purgeGuardDigest,
              keyDestroyed: true as const,
              destructionReceiptDigest: digestUtf8(`item04-destroy:${request.ref.id}:${request.commandFingerprint}`),
              cleanup: "pending" as const,
            });
            maps.destructions.set(resourceKey(request.ref), proof);
            coordinator.incrementGeneration();
            return proof;
          }),
        ),
      );
    },
    async inspectContentDestruction(request: Parameters<ResultResourcePurgeEffectsPort["inspectContentDestruction"]>[0]) {
      return maps.destructions.get(resourceKey(request.ref)) ?? Object.freeze({ kind: "active" as const });
    },
    async destroyOrphanAuthority(request: Parameters<ResultResourcePurgeEffectsPort["destroyOrphanAuthority"]>[0]) {
      const proof: ResultResourceOrphanDestroyedProof = Object.freeze({
        kind: "destroyed" as const,
        stageRef: request.stageRef,
        purgeGuardDigest: request.purgeGuardDigest,
        keyDestroyed: true as const,
        destructionReceiptDigest: digestUtf8(`item04-orphan-destroy:${request.stageRef}`),
        cleanup: "complete" as const,
      });
      maps.orphanDestructions.set(request.stageRef, proof);
      return proof;
    },
    async inspectOrphanDestruction(request: Parameters<ResultResourcePurgeEffectsPort["inspectOrphanDestruction"]>[0]) {
      return maps.orphanDestructions.get(request.stageRef) ?? Object.freeze({ kind: "active" as const });
    },
    async cleanupCiphertext(request: Parameters<ResultResourcePurgeEffectsPort["cleanupCiphertext"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("retention.effects.cleanup", "before_call", async () =>
          coordinator.runPoint("retention.effects.cleanup", "after_commit_before_receipt", async () =>
            Object.freeze({
              cleanup: "complete" as const,
              cleanupReceiptDigest: digestUtf8(`item04-cleanup:${request.commandFingerprint}`),
            }),
          ),
        ),
      );
    },
  });

  const gcLease: ResultResourceGcLeasePort = Object.freeze({
    async acquire(request: Parameters<ResultResourceGcLeasePort["acquire"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("retention.gc-lease.acquire", "before_call", async () =>
          coordinator.runPoint("retention.gc-lease.acquire", "after_commit_before_receipt", async () => {
            const reading = input.clock.now();
            const token = brandResultResourceGcLeaseToken({
              scopeDigest: request.scopeDigest,
              expiresAtMonotonicMs: reading.monotonicMs + request.ttlMs,
            });
            gcTokens.set(request.scopeDigest, token);
            coordinator.incrementGeneration();
            return token;
          }),
        ),
      );
    },
    async renew(request: Parameters<ResultResourceGcLeasePort["renew"]>[0]) {
      const reading = input.clock.now();
      const token = brandResultResourceGcLeaseToken({
        scopeDigest: request.token.scopeDigest,
        expiresAtMonotonicMs: reading.monotonicMs + request.ttlMs,
      });
      gcTokens.set(request.token.scopeDigest, token);
      return token;
    },
    async assertCurrent(token: ResultResourceGcLeaseToken) {
      const current = gcTokens.get(token.scopeDigest);
      if (!current || current.expiresAtMonotonicMs !== token.expiresAtMonotonicMs) {
        throw createRuntimeHostError("LEASE_LOST");
      }
    },
    async release(token: ResultResourceGcLeaseToken) {
      gcTokens.delete(token.scopeDigest);
    },
  });

  void brandResultResourceGcCursor;
  void brandResultResourceOrphanStageRef;
  void currentBytes;
  void currentStagedCount;

  return Object.freeze({
    store,
    retentionStore,
    purgeEffects,
    gcLease,
    clockPort: Object.freeze({
      sampleClock() {
        return input.clock.now();
      },
    }),
  });
}

function concatChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
