import type {
  AppIdentity,
  ExactRef,
  OwnerScope,
} from "../kernel/identity.js";
import type { AuthorizedRootPort } from "../agent/ports/authorized-root-port.js";
import type { FileWritePort } from "../agent/ports/file-port.js";
import type { CommandPort } from "../agent/ports/command-port.js";
import type { AuthorizationGrantPort } from "../agent/ports/authorization-grant-port.js";
import type { DispatchFencePort } from "../agent/ports/dispatch-fence-port.js";
import type { PolicyReceiptPort } from "../policy/ports/policy-receipt-port.js";
import type { HostSandboxPort } from "../policy/ports/host-sandbox-port.js";
import type { ModelNetworkHostPort } from "../model/ports/model-network-host-port.js";

export type { AuthorizationGrantPort };
export type { DispatchFencePort };
export type { FileWritePort };
export type { CommandPort };
export type { HostSandboxPort };
export type { ModelNetworkHostPort };

export type { ExactRef, OwnerScope } from "../kernel/identity.js";

export interface HostCapabilityRequest {
  readonly id: string;
  readonly minMajor: number;
  readonly minMinor: number;
  readonly required: boolean;
}

export interface HostCapabilityManifest {
  readonly schemaVersion: 1;
  readonly protocol: Readonly<{ major: 1; minor: number }>;
  readonly hostInstanceId: string;
  readonly platform: "macos" | "windows" | "linux";
  readonly capabilities: readonly Readonly<{
    id: string;
    major: number;
    minor: number;
    commandIds: readonly string[];
  }>[];
  readonly attestationRef: string;
  readonly manifestDigest: string;
}

export interface HostHandshakeRequest {
  readonly clientProtocol: Readonly<{
    min: Readonly<{ major: 1; minor: 0 }>;
    max: Readonly<{ major: 1; minor: number }>;
  }>;
  readonly app: AppIdentity;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  readonly optionalCapabilities: readonly HostCapabilityRequest[];
}

export interface HostHandshakeReceipt {
  readonly identityProof: Readonly<{
    clientHandshakeNonce: string;
    ownerSubjectId: string;
    runtimeInstanceId: string;
    proofRef: string;
  }>;
  readonly manifest: HostCapabilityManifest;
  readonly clockBaseline: ClockReading;
  readonly negotiatedDigest: string;
}

export interface ClockReading {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
  readonly clockFingerprint: string;
}

export interface ClockPort {
  now(): ClockReading;
}

export interface PrologueHost {
  handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt>;
  readonly authorizedRoot: AuthorizedRootPort;
  readonly policyReceipt: PolicyReceiptPort;
  readonly clock: ClockPort;
  readonly atomicStore: AtomicStorePort;
  readonly journalStore: JournalStorePort;
  readonly leaseStore: LeaseStorePort;
  readonly secureContent: SecureContentHostPort;
  readonly schema: SchemaMigrationHostPort;
}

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

export interface SecretIngress {
  readonly plaintext: Uint8Array;
}

export interface SecureContentDestroyReceipt {
  readonly ref: ExactRef<"secure-content">;
  readonly keyDestroyed: boolean;
  readonly cleanup: "pending" | "complete";
  readonly idempotencyKey: string;
}

export interface SecureContentHostPort {
  provisionKeyScope(input: {
    readonly owner: OwnerScope;
    readonly aad: string;
    readonly purpose: "session";
    readonly idempotencyKey: string;
  }): Promise<{
    readonly ref: ExactRef<"secure-content">;
    readonly digest: string;
  }>;
  write(input: {
    owner: OwnerScope;
    aad: string;
    secret: SecretIngress;
    idempotencyKey: string;
  }): Promise<{
    ref: ExactRef<"secure-content">;
    digest: string;
  }>;
  authorizeUse(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    purpose: "provider_auth" | "resource_decrypt";
    requestDigest: string;
  }): Promise<{
    useTokenRef: string;
    expiresAtMs: number;
  }>;
  destroy(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<SecureContentDestroyReceipt>;
  beginStage(input: {
    owner: OwnerScope;
    aad: string;
    secret: SecretIngress;
    idempotencyKey: string;
  }): Promise<{
    ref: ExactRef<"secure-content">;
    digest: string;
  }>;
  inspectStage(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
  }): Promise<SecureContentStageInspection>;
  publish(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<{
    ref: ExactRef<"secure-content">;
    digest: string;
  }>;
  listUnpublished(input: {
    owner: OwnerScope;
    limit: number;
  }): Promise<SecureContentUnpublishedList>;
}

export type SecureContentStageState = "unpublished" | "active" | "destroyed" | "unknown";

export interface SecureContentStageInspection {
  readonly schemaVersion: 1;
  readonly state: SecureContentStageState;
  readonly ref: ExactRef<"secure-content">;
}

export interface SecureContentUnpublishedList {
  readonly schemaVersion: 1;
  readonly refs: readonly ExactRef<"secure-content">[];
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
