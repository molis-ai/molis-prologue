import type { ExactRef } from "../../../kernel/identity.js";
import type {
  ResultResourcePublishedManifestV1,
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "../domain/result-resource.js";

type ResultResourceAcceptedClock = Readonly<{
  wallTimeMs: number;
  monotonicMs: number;
  clockFingerprint: string;
}>;

declare const resultResourceStageBrand: unique symbol;
export type ResultResourceStageRef = string & { readonly [resultResourceStageBrand]: true };

export interface ResultResourceStoreCapabilities {
  readonly schemaVersion: 1;
  readonly maxResourceBytes: number;
  readonly maxOpenStages: number;
}

export type ResultResourceWriteInspection =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
    kind: "staging";
    commandFingerprint: Sha256Digest;
    stageRef: ResultResourceStageRef;
    nextChunkIndex: number;
    durableBytes: number;
    acceptedClock: ResultResourceAcceptedClock;
  }>
  | Readonly<{
    kind: "published";
    commandFingerprint: Sha256Digest;
    manifest: ResultResourcePublishedManifestV1;
    replayed: true;
  }>;

export interface ResultResourceStorePort {
  capabilities(): Promise<ResultResourceStoreCapabilities>;
  inspectWrite(input: Readonly<{ idempotencyKey: string; commandFingerprint: Sha256Digest }>): Promise<ResultResourceWriteInspection>;
  beginStage(input: Readonly<{
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    resourceId: string;
    sessionRef: ExactRef<"session">;
    expectedHeadRevision: number;
    maxBytes: number;
    clockReading: ResultResourceAcceptedClock;
    sessionFenceDigest: Sha256Digest;
    attemptFenceDigest?: Sha256Digest;
  }>): Promise<Readonly<{ stageRef: ResultResourceStageRef; nextChunkIndex: 0; acceptedClock: ResultResourceAcceptedClock; replayed: boolean }>>;
  appendChunk(input: Readonly<{
    stageRef: ResultResourceStageRef;
    commandFingerprint: Sha256Digest;
    chunkIndex: number;
    expectedDurableBytes: number;
    bytes: Uint8Array;
  }>): Promise<Readonly<{ chunkIndex: number; chunkDigest: Sha256Digest; durableBytes: number; replayed: boolean }>>;
  finalizeIndex(input: Readonly<{
    stageRef: ResultResourceStageRef;
    commandFingerprint: Sha256Digest;
    chunkCount: number;
    byteLength: number;
  }>): Promise<Readonly<{ chunkIndexRootDigest: Sha256Digest; contentDigest: Sha256Digest; indexPageCount: number; replayed: boolean }>>;
  publish(input: Readonly<{
    stageRef: ResultResourceStageRef;
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    expectedHeadRevision: number;
    expectedByteLength: number;
    expectedContentDigest: Sha256Digest;
    manifest: Omit<ResultResourcePublishedManifestV1, "manifestDigest">;
  }>): Promise<Readonly<{ manifest: ResultResourcePublishedManifestV1; replayed: boolean }>>;
  getPublished(ref: ExactRef<"result-resource">): Promise<ResultResourcePublishedManifestV1 | null>;
  getControl(ref: ExactRef<"result-resource">): Promise<ResultResourceRetentionControlV1 | null>;
  listPublished(input: Readonly<{
    sessionRef: ExactRef<"session">;
    kinds?: readonly ResultResourcePublishedManifestV1["kind"][];
    retentionKinds?: readonly ResultResourceRetention["kind"][];
    limit: number;
    cursor?: string;
    snapshotWallTimeMs: number;
  }>): Promise<Readonly<{ manifests: readonly ResultResourcePublishedManifestV1[]; nextCursor?: string }>>;
  openVerifiedRead(input: Readonly<{
    manifest: ResultResourcePublishedManifestV1;
    offset: number;
    length: number;
    signal?: AbortSignal;
  }>): AsyncIterableIterator<Readonly<{
    chunkIndex: number;
    absoluteOffset: number;
    bytes: Uint8Array;
    chunkDigest: Sha256Digest;
    chunkIndexRootDigest: Sha256Digest;
  }>>;
}
