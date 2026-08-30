import type { ExactRef, OwnerScope } from "./identity.js";

export type CanonicalStoreData =
  | boolean
  | string
  | number
  | Readonly<object>;

export interface AtomicStorePort {
  get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null>;
  list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>>;
  commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt>;
}

export type AtomicDigest = `sha256:${string}`;

export const ATOMIC_BATCH_STORE: unique symbol = Symbol(
  "prologue.atomic-batch-store",
);

export type AtomicBatchCommitItem<T extends CanonicalStoreData> = Readonly<{
  id: string;
  expectedRevision: number;
  value: Readonly<T>;
  inputFingerprint: AtomicDigest;
}>;

export type AtomicBatchCommitInput<T extends CanonicalStoreData> = Readonly<{
  owner: OwnerScope;
  kind: string;
  codec: CanonicalStoreCodec<T>;
  items: readonly AtomicBatchCommitItem<T>[];
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;
}>;

export type AtomicBatchInspectInput = Readonly<{
  owner: OwnerScope;
  kind: string;
  codecId: string;
  codecVersion: number;
  items: readonly Readonly<{
    id: string;
    expectedRevision: number;
    valueDigest: AtomicDigest;
    inputFingerprint: AtomicDigest;
  }>[];
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;
}>;

export type AtomicBatchItemReceipt = Readonly<{
  ref: ExactRef<string>;
  previousRevision: number;
  revision: number;
  inputFingerprint: AtomicDigest;
  valueDigest: AtomicDigest;
}>;

export type AtomicBatchReceipt = Readonly<{
  schemaVersion: 1;
  inputFingerprint: AtomicDigest;
  items: readonly AtomicBatchItemReceipt[];
}>;

export type AtomicBatchCommitResult =
  | Readonly<{ kind: "committed"; receipt: AtomicBatchReceipt }>
  | Readonly<{ kind: "revision_conflict"; id: string; currentRevision: number }>;

export type AtomicBatchInspection =
  | Readonly<{
    kind: "absent";
    current: readonly Readonly<{ id: string; fact: AtomicTargetFact }>[];
  }>
  | Readonly<{ kind: "committed"; receipt: AtomicBatchReceipt }>
  | Readonly<{ kind: "conflict" }>;

export interface AtomicBatchStorePort {
  commitBatch<T extends CanonicalStoreData>(
    input: AtomicBatchCommitInput<T>,
  ): Promise<AtomicBatchCommitResult>;
  inspectBatch(input: AtomicBatchInspectInput): Promise<AtomicBatchInspection>;
}

export type AtomicBatchCapableStore = AtomicStorePort & Readonly<{
  [ATOMIC_BATCH_STORE]: AtomicBatchStorePort;
}>;

export interface StoreGet<T extends CanonicalStoreData> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly codec: CanonicalStoreCodec<T>;
}

export interface StoreList<T extends CanonicalStoreData> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly queryFingerprint: string;
  readonly limit: number;
  readonly cursor?: string;
  readonly codec: CanonicalStoreCodec<T>;
}

export type StoreCommit<T extends CanonicalStoreData> = Readonly<{
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly expectedRevision: number;
  readonly value: Readonly<T> | null;
  readonly codec: CanonicalStoreCodec<T>;
  readonly idempotencyKey: string;
  readonly inputFingerprint: string;
} & (
  | { readonly leaseKey?: never; readonly leaseFence?: never }
  | { readonly leaseKey: string; readonly leaseFence: bigint }
)>;

export interface CanonicalStoreCodec<T extends CanonicalStoreData> {
  readonly codecId: string;
  readonly codecVersion: number;
  encode(value: Readonly<T>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<T>;
}

export interface StoredEnvelope<T extends CanonicalStoreData> {
  readonly ref: ExactRef<string>;
  readonly ownerDigest: string;
  readonly codecVersion: number;
  readonly value: Readonly<T>;
  readonly valueDigest: string;
}

export interface StoreCommitReceipt {
  readonly ref: ExactRef<string>;
  readonly previousRevision: number;
  readonly revision: number;
  readonly inputFingerprint: string;
  readonly valueDigest: `sha256:${string}` | null;
  readonly leaseFence?: bigint;
}

export interface StablePage<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string;
  readonly snapshotDigest: string;
}

export interface JournalAppendReceipt {
  readonly streamKey: string;
  readonly physicalOffset: bigint;
  readonly digest: string;
  readonly leaseFence?: bigint;
}

export interface JournalAppendIdentity {
  readonly idempotencyKey: string;
  readonly inputFingerprint: `sha256:${string}`;
}

export type JournalAppendInspection =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "committed"; receipt: JournalAppendReceipt }>
  | Readonly<{ kind: "conflict" }>;

export interface JournalStorePort {
  append(input: Readonly<{
    owner: OwnerScope;
    streamKey: string;
    expectedPhysicalOffset: bigint;
    bytes: Uint8Array;
    leaseFence?: bigint;
    identity?: JournalAppendIdentity;
  }>): Promise<JournalAppendReceipt>;
  inspectAppend(input: Readonly<{
    owner: OwnerScope;
    streamKey: string;
    identity: JournalAppendIdentity;
  }>): Promise<JournalAppendInspection>;
  read(input: Readonly<{
    owner: OwnerScope;
    streamKey: string;
    afterPhysicalOffset?: bigint;
    limit: number;
  }>): Promise<Readonly<{
    entries: readonly Readonly<{
      physicalOffset: bigint;
      bytes: Uint8Array;
      digest: string;
    }>[];
    end: boolean;
  }>>;
}

export interface LeaseSnapshot {
  readonly key: string;
  readonly holder: string;
  readonly fence: bigint;
  readonly expiresAtMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly clockFingerprint: string;
}

export interface LeaseStorePort {
  acquire(input: {
    owner: OwnerScope;
    key: string;
    holder: string;
    ttlMs: number;
  }): Promise<LeaseSnapshot>;
  renew(input: {
    owner: OwnerScope;
    key: string;
    holder: string;
    fence: bigint;
    ttlMs: number;
  }): Promise<LeaseSnapshot>;
  release(input: {
    owner: OwnerScope;
    key: string;
    holder: string;
    fence: bigint;
  }): Promise<Readonly<{
    key: string;
    holder: string;
    fence: bigint;
    released: true;
  }>>;
}

export interface SchemaMigrationHostPort {
  inspect(input: Readonly<{
    owner: OwnerScope;
    namespace: string;
  }>): Promise<Readonly<{
    currentVersion: number;
    integrityDigest: string;
  }>>;
  apply(input: Readonly<{
    owner: OwnerScope;
    namespace: string;
    currentVersion: number;
    targetVersion: number;
    stepIds: readonly string[];
    leaseFence: bigint;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    currentVersion: number;
    targetVersion: number;
    stepReceipts: readonly Readonly<{
      stepId: string;
      state: "prepared" | "applied" | "verified";
      digest: string;
    }>[];
  }>>;
}

export const ATOMIC_COMMIT_RECOVERY_INSPECTION: unique symbol = Symbol(
  "prologue.atomic-commit-recovery-inspection",
);

export type AtomicCommitRecoveryInput = Readonly<{
  owner: OwnerScope;
  kind: string;
  id: string;
  expectedRevision: number;
  codecId: string;
  codecVersion: number;
  valueDigest: `sha256:${string}` | null;
  leaseKey?: string;
  leaseFence?: bigint;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;

export type AtomicTargetFact =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
    kind: "live";
    revision: number;
    codecId: string;
    codecVersion: number;
    valueDigest: `sha256:${string}`;
  }>
  | Readonly<{
    kind: "tombstone";
    revision: number;
    codecId: string;
    codecVersion: number;
  }>;

export type AtomicRecoveryReceipt = Readonly<{
  ref: ExactRef<string>;
  previousRevision: number;
  revision: number;
  inputFingerprint: `sha256:${string}`;
  valueDigest: `sha256:${string}` | null;
}>;

export type AtomicCommitRecoveryInspection =
  | Readonly<{ kind: "absent"; current: AtomicTargetFact }>
  | Readonly<{ kind: "committed"; receipt: AtomicRecoveryReceipt }>
  | Readonly<{ kind: "conflict" }>;

export type RecoveryInspectableAtomicStore = AtomicStorePort & Readonly<{
  [ATOMIC_COMMIT_RECOVERY_INSPECTION]: (
    input: AtomicCommitRecoveryInput,
  ) => Promise<AtomicCommitRecoveryInspection>;
}>;
